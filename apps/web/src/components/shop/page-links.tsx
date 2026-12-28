import Link from "@/components/ui/link";

/** Previous and next, under a list that has more than one page. */
export function PageLinks({ hrefFor, page, totalPages }: { hrefFor: (page: number) => string; page: number; totalPages: number }) {
  if (totalPages < 2) {
    return null;
  }

  return (
    <nav aria-label="Pages" className="mt-12 flex items-center justify-between gap-4 border-t border-line pt-6">
      {page > 1 ? (
        <Link className="btn btn-outline btn-small" href={hrefFor(page - 1)} rel="prev">
          Previous
        </Link>
      ) : (
        <span className="w-24" />
      )}
      <span className="text-muted">
        Page {page} of {totalPages}
      </span>
      {page < totalPages ? (
        <Link className="btn btn-outline btn-small" href={hrefFor(page + 1)} rel="next">
          Next
        </Link>
      ) : (
        <span className="w-24" />
      )}
    </nav>
  );
}
