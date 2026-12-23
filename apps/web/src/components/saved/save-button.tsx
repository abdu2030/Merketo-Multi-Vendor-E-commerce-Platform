"use client";

import { useSaved } from "@/components/saved/saved-provider";
import { Heart } from "@/components/ui/icons";

const shapes = {
  /** On a photo. */
  round: "flex h-11 w-11 items-center justify-center rounded-full bg-paper hover:bg-linen",
  /** Beside a large button. */
  square: "btn btn-outline h-[58px] w-[58px] flex-none px-0"
};

export function SaveButton({ className = "", product, shape = "round" }: { className?: string; product: { id: string; title: string }; shape?: keyof typeof shapes }) {
  const { ids, toggle } = useSaved();
  const isSaved = ids.includes(product.id);

  return (
    <button aria-label={`Save ${product.title}`} aria-pressed={isSaved} className={`${shapes[shape]} ${className}`} onClick={() => toggle(product.id)} type="button">
      <Heart className={isSaved ? "text-tomato" : ""} filled={isSaved} />
    </button>
  );
}
