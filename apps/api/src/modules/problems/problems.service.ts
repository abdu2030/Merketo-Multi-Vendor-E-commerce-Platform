import { Injectable, NotFoundException, OnModuleDestroy } from "@nestjs/common";
import { Prisma, ProblemKind } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { Mistake, nameOf } from "./describe-problem";

const PROBLEMS_ON_A_PAGE = 20;
const SAVE_AFTER_MS = 2_000;
/** Of different ones. Anyone can tell us about a page, so made-up ones may not keep our own mistakes out of the list. */
const MOST: Record<ProblemKind, number> = { REQUEST: 300, BACKGROUND: 300, PAGE: 50 };

type Waiting = Mistake & { count: number; firstAt: Date; lastAt: Date };

/** What went wrong in the shop, until an administrator says that it is solved. */
@Injectable()
export class ProblemsService implements OnModuleDestroy {
  private readonly waiting = new Map<string, Waiting>();
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  /** Never throws and never waits, because it is called in the middle of something that already goes wrong. */
  note(mistake: Mistake, now = new Date()) {
    const { kind, message, place } = mistake;
    const kept = { kind, message: withoutUnseen(message), place: withoutUnseen(place) };
    const key = createHash("sha256").update(nameOf(kept)).digest("hex");

    this.wait(key, { ...kept, count: 1, firstAt: now, lastAt: now });
    this.timer ??= setTimeout(() => {
      // Whoever sends the alerts tries again every minute, and tells when the database stays away.
      this.save().catch(() => undefined);
    }, SAVE_AFTER_MS).unref();
  }

  /** Writes down what happened since the last time. When the database can't be reached, it all waits for the next time. */
  async save() {
    clearTimeout(this.timer);
    this.timer = undefined;

    for (const [key, problem] of [...this.waiting]) {
      this.waiting.delete(key);

      try {
        await this.keep(key, problem);
      } catch (error) {
        this.wait(key, problem);
        throw error;
      }
    }
  }

  onModuleDestroy() {
    clearTimeout(this.timer);
  }

  /** The one that happened last comes first. */
  async list(page = 1) {
    const problems = await this.prisma.problem.findMany({
      orderBy: [{ lastAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * PROBLEMS_ON_A_PAGE,
      // One more than fits, to know whether there is another page.
      take: PROBLEMS_ON_A_PAGE + 1,
      select: { id: true, kind: true, place: true, message: true, count: true, firstAt: true, lastAt: true }
    });

    return { items: problems.slice(0, PROBLEMS_ON_A_PAGE), hasMore: problems.length > PROBLEMS_ON_A_PAGE };
  }

  /** When it happens again, it is new again, and there is a new email. */
  async solve(id: string) {
    const { count } = await this.prisma.problem.deleteMany({ where: { id } });

    if (!count) {
      throw new NotFoundException("Someone has already said that this is solved.");
    }
  }

  private wait(key: string, problem: Waiting) {
    const earlier = this.waiting.get(key);

    if (earlier) {
      earlier.count += problem.count;
      earlier.lastAt = new Date(Math.max(+earlier.lastAt, +problem.lastAt));
      earlier.firstAt = new Date(Math.min(+earlier.firstAt, +problem.firstAt));
    } else if ([...this.waiting.values()].filter(({ kind }) => kind === problem.kind).length < MOST[problem.kind]) {
      this.waiting.set(key, problem);
    }
  }

  private async keep(key: string, { count, firstAt, kind, lastAt, message, place }: Waiting) {
    const again = { count: { increment: count }, lastAt } satisfies Prisma.ProblemUpdateInput;

    await this.prisma.problem.upsert({ where: { key }, create: { key, kind, place, message, count, firstAt, lastAt }, update: again });
    // What goes on stays, and what hasn't happened for longest makes room.
    const tooMany = await this.prisma.problem.findMany({ where: { kind }, orderBy: [{ lastAt: "desc" }, { id: "asc" }], skip: MOST[kind], select: { id: true } });

    if (tooMany.length) {
      await this.prisma.problem.deleteMany({ where: { id: { in: tooMany.map(({ id }) => id) } } });
    }
  }
}

/** PostgreSQL can't keep some of the signs that nobody can see, and then nothing after it would be saved either. */
const withoutUnseen = (text: string) => text.replace(/[\p{Cc}\p{Cs}]/gu, "");
