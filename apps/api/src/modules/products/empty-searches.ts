import { Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type { ListProductsQueryDto } from "./dto/list-products-query.dto";
import { toSearchWords } from "./search-text";

const HOUR_MS = 3_600_000;
/** More than people look for in vain in an hour. A program that makes up words can't make the list endless. */
export const MOST_IN_AN_HOUR = 100;
const MOST_SIGNS = 80;
const DIGITS_OF_A_NUMBER = 7;
const logger = new Logger("EmptySearches");

/** A search of the whole shop, from its own search page. With a filter, it may be the filter that hides everything. */
export function isPlainSearch({ deliverTo: _deliverTo, limit: _limit, page, q, sort: _sort, withChoices, ...filters }: ListProductsQueryDto) {
  // Nothing costs 0 at most, so that is a filter as well.
  return Boolean(q?.trim() && withChoices && page === 1) && Object.values(filters).every((filter) => !filter && filter !== 0);
}

/** The words as we keep them, or undefined when they look like someone's email address or phone number, or like nothing at all. */
export function wordsToKeep(text: string) {
  // The same letters and digits can be written in other ways, such as wider ones.
  const words = text.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  const isPersonal = words.includes("@") || (words.match(/\p{Nd}/gu) ?? []).length >= DIGITS_OF_A_NUMBER;

  return isPersonal || words.length > MOST_SIGNS || !toSearchWords(words).length ? undefined : words;
}

/** Counts a search that found nothing, for the reports. The shopper never notices when that goes wrong. */
export async function noteEmptySearch(prisma: PrismaService, text: string, now = Date.now()) {
  const words = wordsToKeep(text);

  if (!words) {
    return;
  }

  const hour = new Date(Math.floor(now / HOUR_MS) * HOUR_MS);

  try {
    if ((await prisma.emptySearch.count({ where: { hour } })) >= MOST_IN_AN_HOUR) {
      await prisma.emptySearch.updateMany({ where: { hour, words }, data: { count: { increment: 1 } } });
    } else {
      await prisma.emptySearch.upsert({ where: { hour_words: { hour, words } }, create: { hour, words }, update: { count: { increment: 1 } } });
    }
  } catch {
    logger.warn("A search without results could not be counted.");
  }
}
