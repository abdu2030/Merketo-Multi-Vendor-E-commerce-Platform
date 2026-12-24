import type { ReactNode } from "react";
import { Photo } from "@/components/ui/photo";
import { formatDate } from "@/lib/format";
import { OrderReturn, reasons } from "@/lib/returns";

export type ReturnedThing = { id: string; productTitle: string; optionLabel: string | null };

/** One return: how far it is, what is coming back and why, and below that whatever this person can do about it. */
export function ReturnCard({
  about,
  children,
  isUrgent = false,
  one,
  things,
  title
}: {
  /** Which order it is from, when the page doesn't say so already. */
  about?: string;
  children?: ReactNode;
  /** Someone waits for whoever looks at this page. */
  isUrgent?: boolean;
  one: OrderReturn;
  things: ReturnedThing[];
  title: string;
}) {
  return (
    <article className={`border border-line px-3.5 py-5 sm:px-6 ${isUrgent ? "border-l-[3px] border-l-marigold" : ""}`}>
      <h3 className="break-words font-sans text-base font-semibold tracking-normal">{title}</h3>
      <ul className="mt-2">
        {one.items.map(({ itemId, quantity }) => {
          const thing = things.find(({ id }) => id === itemId);

          return (
            <li className="break-words" key={itemId}>
              {quantity} × {thing?.productTitle ?? "Something from this order"}
              {thing?.optionLabel ? <span className="text-muted">, {thing.optionLabel}</span> : null}
            </li>
          );
        })}
      </ul>
      {about ? <p className="mt-1 break-words text-sm text-muted">{about}</p> : null}
      <p className="mt-1 text-sm text-muted">
        Asked {formatDate(one.createdAt)}: {reasons.find(({ value }) => value === one.reason)?.label}
      </p>
      {one.note ? <p className="mt-2 max-w-2xl whitespace-pre-line break-words [overflow-wrap:anywhere]">“{one.note}”</p> : null}
      {one.photos.length ? (
        <ul className="mt-3 flex flex-wrap gap-3">
          {one.photos.map(({ id, url }, index) => (
            <li key={id}>
              <a className="block" href={url} rel="noreferrer" target="_blank">
                <Photo alt={`Photo ${index + 1} from the buyer, opens in a new tab`} className="h-[72px] w-[72px]" src={url} />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {children}
    </article>
  );
}
