import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { Prisma, ProblemKind } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { Mistake, nameOf } from "./describe-problem";

const SAVE_AFTER_MS = 2_000;
/** Of different ones. Pages that broke have less room, because anyone can tell us about one. */
const MOST: Record<ProblemKind, number> = { REQUEST: 300, BACKGROUND: 300, PAGE: 50 };

type Waiting = Mistake & { count: number; firstAt: Date; lastAt: Date };

/** What went wrong in the shop. */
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
      // Then it waits for the next one.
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
