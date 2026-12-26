"use client";

import type { ReactNode } from "react";
import { Check } from "@/components/ui/icons";
import Link from "@/components/ui/link";
import { PageHead } from "@/components/ui/states";
import { plural } from "@/lib/format";
import { countLeft, listSteps, SetupStep, StallSetup as Setup } from "@/lib/stall-setup";

/** The front page of a new stall: what it still needs before shoppers can visit it. */
export function StallSetup({ notice, setup }: { notice: ReactNode; setup: Setup }) {
  const steps = listSteps(setup);
  const left = countLeft(setup);
  const next = steps.find(({ state }) => state === "TO_DO");

  return (
    <>
      <PageHead title={left ? `${plural(left, "thing")} left before your stall can open` : "We’re checking your first product"}>
        {left
          ? "Shoppers can’t see your stall yet. It opens by itself as soon as all of this is done, and we send you an email."
          : "That’s everything from you. Your stall opens by itself when we approve it, and we send you an email."}
      </PageHead>
      {notice}
      <ul className="mt-8 max-w-3xl border-b border-line">
        {steps.map((step) => (
          <StepRow isNext={step === next} key={step.title} step={step} />
        ))}
      </ul>
    </>
  );
}

function StepRow({ isNext, step: { link, state, text, title } }: { isNext: boolean; step: SetupStep }) {
  const isLeft = state === "TO_DO";

  return (
    <li className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 border-t border-line py-5 sm:items-center">
      {state === "DONE" ? (
        <span className="grid h-7 w-7 place-items-center rounded-full bg-green text-paper">
          <Check size={18} />
        </span>
      ) : (
        <span aria-hidden="true" className={`h-7 w-7 rounded-full border-2 ${isLeft ? "border-edge" : "border-marigold"}`} />
      )}
      <div className={`min-w-0 ${isLeft ? "col-span-2 sm:col-span-1" : ""}`}>
        <h2 className="text-[1.375rem]">{title}</h2>
        <p className="mt-0.5 break-words text-muted">
          {isLeft ? null : <span className="font-semibold text-ink">{state === "DONE" ? "Done." : "In review."}</span>} {text}
        </p>
      </div>
      <Link className={isLeft ? `btn btn-small col-start-2 w-fit sm:col-start-3 ${isNext ? "" : "btn-outline"}` : "link"} href={link.href}>
        {link.label}
        {isLeft ? null : <span className="sr-only"> ({title.toLowerCase()})</span>}
      </Link>
    </li>
  );
}
