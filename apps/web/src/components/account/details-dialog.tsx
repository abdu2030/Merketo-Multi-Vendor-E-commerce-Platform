"use client";

import { FormEvent, ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Details, type DetailsForm, emptyDetails, type Problems, readProblems } from "@/components/checkout/details";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/states";
import { messageFrom } from "@/lib/format";

/** Changes some details at once, with anything that is wrong right below its field. Whoever opens it closes it after saving. */
export function DetailsDialog({
  children,
  findProblems,
  onClose,
  onSave,
  start,
  title
}: {
  children: (form: DetailsForm) => ReactNode;
  findProblems: (details: Details) => Problems;
  onClose: () => void;
  onSave: (details: Details) => Promise<void>;
  start: Partial<Details>;
  title: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [details, setDetails] = useState({ ...emptyDetails, ...start });
  const [problems, setProblems] = useState<Problems>({});
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const showProblems = (found: Problems) => {
    flushSync(() => setProblems(found));
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = findProblems(details);
    setError("");

    if (Object.keys(found).length) {
      showProblems(found);
      return;
    }

    setIsSaving(true);

    try {
      await onSave(details);
    } catch (caught) {
      const refused = readProblems(caught);
      setIsSaving(false);

      if (Object.keys(refused).length) {
        showProblems(refused);
      } else {
        setError(messageFrom(caught, "We couldn’t save that. Please try again."));
      }
    }
  }

  return (
    <Dialog isBusy={isSaving} onClose={onClose} title={title}>
      <form noValidate onSubmit={submit} ref={formRef}>
        <fieldset className="min-w-0" disabled={isSaving}>
          {children({
            change: (name, value) => {
              setDetails((current) => ({ ...current, [name]: value }));
              setProblems((current) => ({ ...current, [name]: undefined }));
            },
            details,
            problems
          })}
          {error ? <Notice className="mt-5">{error}</Notice> : null}
          <div className="mt-6 flex flex-wrap items-center gap-6">
            <button className="btn" type="submit">
              {isSaving ? "Saving..." : "Save"}
            </button>
            <button className="link" onClick={onClose} type="button">
              Cancel
            </button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}
