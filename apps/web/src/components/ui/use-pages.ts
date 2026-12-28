"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { messageFrom } from "@/lib/format";

type AnyPage = { items: { id: string }[]; hasMore: boolean };

/**
 * The first pages of a long list. It starts again when `getPage` changes, so keep that the same between renders.
 * With another `name` it is another list, and nothing of the one before it stays on the page.
 */
export function usePages<Page extends AnyPage>(getPage: (page: number) => Promise<Page>, problem: string, name = "") {
  const [latestShown, setShown] = useState<(Page & { name: string; pages: number }) | null>(null);
  const shown = latestShown?.name === name ? latestShown : null;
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
          // When a new one came in between, the last of a page is also the first of the next.
          setShown({ ...all[pages - 1], items: items.filter(({ id }, index) => items.findIndex((other) => other.id === id) === index), name, pages });
        }
      } catch (caught) {
        if (turn === latest.current) {
          setError(messageFrom(caught, problem));
        }
      } finally {
        if (turn === latest.current) {
          setIsLoading(false);
        }
      }
    },
    [getPage, name, problem]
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
