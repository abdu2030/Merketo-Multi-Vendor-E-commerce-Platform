import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

const HOUR_MS = 3_600_000;
/** More than send people here in an hour. A program that makes up sites can't make the list endless. */
export const MOST_SOURCES_IN_AN_HOUR = 100;

/** Counts how often someone comes to the shop. */
@Injectable()
export class VisitsService {
  constructor(private readonly prisma: PrismaService) {}

  async note(source: string, now = Date.now()) {
    const hour = new Date(Math.floor(now / HOUR_MS) * HOUR_MS);
    const isKnown = !source || (await this.prisma.visit.count({ where: { hour } })) < MOST_SOURCES_IN_AN_HOUR;
    const countAs = (name: string) =>
      this.prisma.visit.upsert({ where: { hour_source: { hour, source: name } }, create: { hour, source: name }, update: { count: { increment: 1 } } });

    if (isKnown) {
      await countAs(source);
      return;
    }

    const { count } = await this.prisma.visit.updateMany({ where: { hour, source }, data: { count: { increment: 1 } } });

    if (!count) {
      await countAs("");
    }
  }
}
