import { apiRequest, CANT_REACH } from "./api";

const LONGEST_MESSAGE = 1000;
const TELL_AGAIN_AFTER_MS = 10 * 60_000;
const told = new Set<string>();
let toldSince = 0;

/**
 * Tells the administrators that a page didn't work, and nothing about who was looking at it.
 * `page` is what Next.js calls it, such as "/products/[slug]". It never throws, because something already went wrong.
 */
export async function reportProblem(error: unknown, page: string) {
  const { message, name, stack } = error instanceof Error ? error : { message: String(error), name: "Error", stack: "" };

  // A web server runs for days, and what goes on may not look solved.
  if (Date.now() - toldSince > TELL_AGAIN_AFTER_MS) {
    told.clear();
    toldSince = Date.now();
  }

  if (process.env.NODE_ENV !== "production" || isKnownOrPassing(error, name, message) || told.has(page + message)) {
    return;
  }

  told.add(page + message);

  try {
    await apiRequest("/problems", {
      body: JSON.stringify({ page, message: `${name}: ${message}${whereIn(stack)}`.slice(0, LONGEST_MESSAGE) }),
      // Cookies could tell who it is.
      credentials: "omit",
      // People leave a page that doesn't work, and this still has to go out.
      keepalive: true,
      method: "POST"
    });
  } catch {
    // When the API can't be reached, its own alerts say so.
  }
}

/** The API tells about its own mistakes, and nobody can repair a connection that was gone for a moment, or stops someone who asks too much. */
function isKnownOrPassing(error: unknown, name: string, message: string) {
  // By its name, because the part of Next.js that hears of mistakes on the web server has its own copy of the class.
  const { status = 0 } = error as { status?: number };
  const isFromApi = name === "ApiError" && (status >= 500 || status === 429);

  return isFromApi || message === CANT_REACH || name === "ChunkLoadError" || /load(ing)? (css )?chunk|dynamically imported module/i.test(message);
}

/** The first place in our own code, such as " (in 1a2b.js:1:2345)". */
function whereIn(stack = "") {
  const [, place] = /\/([\w.~-]+\.js:\d+:\d+)/.exec(stack) ?? [];

  return place ? ` (in ${place})` : "";
}
