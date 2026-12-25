"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { messageFrom } from "@/lib/format";
import type { ReviewPage } from "@/lib/reviews";

/** The first pages of a list of reviews. It starts again when `getPage` changes, so keep that the same between renders. */
export function useReviewPages<Page extends ReviewPage>(getPage: (page: number) => Promise<Page>) {
  const [shown, setShown] = useState<(Page & { pages: number }) | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [news, setNews] = useState<{ text: string; tone: "good" | "problem" } | null>(null);
  const latest = useRef(0);

  const load = useCallback(
    async (pages: number) => {
      const turn = ++latest.current;
      setIsLoading(true);
      setError("");

      try {
        const all = await Promise.all(Array.from({ length: pages }, (_, index) => getPage(index + 1)));
        const items = all.flatMap((page) => page.items);

        if (turn === latest.current) {
          // One that was posted in between can come back a second time.
          setShown({ ...all[pages - 1], items: items.filter(({ id }, index) => items.findIndex((other) => other.id === id) === index), pages });
        }
      } catch (caught) {
        if (turn === latest.current) {
          setError(messageFrom(caught, "We couldn’t load the reviews. Please try again."));
        }
      } finally {
        if (turn === latest.current) {
          setIsLoading(false);
        }
      }
    },
    [getPage]
  );

  useEffect(() => {
    void load(1);
  }, [load]);

  const pages = shown?.pages ?? 1;
  const reload = () => load(pages);

  /** Changes one of them and shows how things are now, also when someone else was first. */
  async function change(request: Promise<void>, text: string) {
    setNews(null);

    try {
      await request;
      setNews({ text, tone: "good" });
    } catch (caught) {
      if (!(caught instanceof ApiError) || ![404, 409].includes(caught.status)) {
        throw caught;
      }

      setNews({ text: caught.message, tone: "problem" });
    }

    await reload();
  }

  return { change, error, isLoading, news, reload, showMore: () => load(pages + 1), shown };
}
