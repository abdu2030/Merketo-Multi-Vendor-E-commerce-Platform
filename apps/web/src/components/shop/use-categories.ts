"use client";

import { useEffect, useState } from "react";
import { Category, getCategories } from "@/lib/categories";

let known: Promise<Category[]> | null = null;

/** Pages built on the server pass their categories in. Other pages ask for them once per visit. */
export function useCategories(initial?: Category[]) {
  const [categories, setCategories] = useState<Category[]>(initial ?? []);

  useEffect(() => {
    if (initial?.length) {
      setCategories(initial);
      return;
    }

    let stopped = false;

    known ??= getCategories();
    known
      .then((result) => {
        if (!stopped) {
          setCategories(result);
        }
      })
      .catch(() => {
        // The menu still works without them, and the next page asks again.
        known = null;
      });

    return () => {
      stopped = true;
    };
  }, [initial]);

  return categories;
}
