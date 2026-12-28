import Link from "@/components/ui/link";

/** Under the button that makes a deal. The pages open beside this one, so nobody loses what they typed. */
export function Agree({ by }: { by: string }) {
  return (
    <p className="text-sm text-muted">
      By {by}, you agree to our{" "}
      <Link className="text-ink underline underline-offset-4" href="/terms" target="_blank">
        terms<span className="sr-only"> (in a new tab)</span>
      </Link>
      . See also{" "}
      <Link className="text-ink underline underline-offset-4" href="/privacy" target="_blank">
        what we keep about you<span className="sr-only"> (in a new tab)</span>
      </Link>
      .
    </p>
  );
}
