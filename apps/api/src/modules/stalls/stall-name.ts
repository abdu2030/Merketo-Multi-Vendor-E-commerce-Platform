import type { Prisma } from "@prisma/client";

/** What a page needs to name a stall. Its awning is next to its name everywhere, so the two stay together. */
export const stallNameSelect = { name: true, slug: true, awningColor: true } as const satisfies Prisma.StoreSelect;

export type StallName = Prisma.StoreGetPayload<{ select: typeof stallNameSelect }>;
