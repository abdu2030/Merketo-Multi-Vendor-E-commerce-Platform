"use client";

import { useEffect, useId, useRef } from "react";
import type { useDiscount } from "@/components/checkout/use-discount";
import { describeDiscount } from "@/lib/discounts";

/** One line to type a code in, or the code that is taking something off right now. */
export function DiscountField({ discount, isLocked = false }: { discount: ReturnType<typeof useDiscount>; isLocked?: boolean }) {
  const { applied, apply, change, isChecking, problem, remove, typed } = discount;
  const id = useId();
  const field = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  /** What someone just pressed goes away when the field changes, so the keyboard has to move along. */
  const hasPressed = useRef(false);

  useEffect(() => {
    if (hasPressed.current && !isChecking) {
      hasPressed.current = false;

      // Someone who is already typing somewhere else stays there.
      if (document.activeElement === document.body || field.current?.contains(document.activeElement)) {
        (applied ? removeButton : input).current?.focus();
      }
    }
  }, [applied, isChecking, problem]);

  const press = (act: () => void) => {
    hasPressed.current = true;
    act();
  };

  return (
    <div className="mb-5" ref={field}>
      <div role="status">
        {applied ? (
          <p className="break-words">
            <span className="font-semibold">{applied.code}</span> {describeDiscount(applied)}
            {applied.storeName ? ` at ${applied.storeName}` : ""}
          </p>
        ) : null}
      </div>
      {applied ? (
        <button className="link text-sm" disabled={isLocked} onClick={() => press(remove)} ref={removeButton} type="button">
          Remove<span className="sr-only"> the discount code</span>
        </button>
      ) : (
        <>
          <label className="mb-1.5 block text-sm font-medium" htmlFor={id}>
            Discount code
          </label>
          <div className="flex gap-2.5">
            <input
              aria-describedby={problem ? `${id}-problem` : undefined}
              aria-invalid={Boolean(problem)}
              autoCapitalize="characters"
              autoComplete="off"
              className="field min-w-0 flex-1"
              disabled={isLocked}
              id={id}
              maxLength={60}
              name="discountCode"
              onChange={(event) => change(event.target.value)}
              onKeyDown={(event) => {
                // Enter would send the whole order on its way.
                if (event.key === "Enter") {
                  event.preventDefault();
                  press(apply);
                }
              }}
              ref={input}
              spellCheck={false}
              value={typed}
            />
            <button className="btn btn-outline h-[50px]" disabled={isLocked || isChecking} onClick={() => press(apply)} type="button">
              {isChecking ? "Checking" : "Apply"}
            </button>
          </div>
          {problem ? (
            <p className="mt-1.5 text-sm text-tomato" id={`${id}-problem`} role="alert">
              {problem}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
