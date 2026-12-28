type FieldErrorDetail = { field: string; messages: string[] };

export type ApiResult<T> = {
  success: boolean;
  data?: T;
  message?: string | string[];
  errors?: FieldErrorDetail[];
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fields: FieldErrorDetail[] = [],
    readonly retryAfterMs = 0
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Keeps the access token fresh while someone is signed in. Only the browser has one, set by AuthProvider. */
export type TokenKeeper = {
  /** The newest token of the same sign-in. Pages keep using the first one, so that a renewal doesn’t reload them. */
  latest: (token: string) => string;
  /** Gives a token to send the request again with, or throws what the person should know. */
  renew: (token: string, refused: string) => Promise<string>;
};

// The API answers with these before it does anything, so sending the request again is safe.
// Other 401 answers, such as a wrong password, are about the request itself.
const REFUSED_TOKEN_MESSAGES = ["Authentication token has expired.", "Invalid authentication token."];

let tokenKeeper: TokenKeeper | null = null;

export function setTokenKeeper(keeper: TokenKeeper | null) {
  tokenKeeper = keeper;
}

let readServerHeaders: (() => Promise<Record<string, string>>) | null = null;

/** Only for our web server, which has something to say about each request it makes. */
export function setServerHeaders(read: () => Promise<Record<string, string>>) {
  readServerHeaders = read;
}

export const CANT_REACH = "Couldn’t reach the marketplace. Check your connection and try again.";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api";

export type RequestOptions = RequestInit & {
  token?: string | null;
  next?: {
    revalidate?: number | false;
    tags?: string[];
  };
};

export async function apiRequest<T>(path: string, options: RequestOptions = {}) {
  const headers = new Headers(options.headers);

  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }

  for (const [name, value] of Object.entries((await readServerHeaders?.()) ?? {})) {
    headers.set(name, value);
  }

  const send = async (token?: string | null) => {
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const response = await fetch(`${API_URL}${path}`, {
      credentials: options.credentials ?? "include",
      // The API already tells browsers to keep no answers. Saying it here too would also make them ask for permission each time.
      cache: options.cache ?? (typeof window === "undefined" ? "no-store" : "default"),
      next: options.next ?? { revalidate: 0 },
      ...options,
      headers
    }).catch(() => {
      throw new Error(CANT_REACH);
    });

    return { payload: (await response.json().catch(() => ({}))) as ApiResult<T>, response };
  };

  const { token } = options;
  const latest = token && tokenKeeper ? tokenKeeper.latest(token) : token;
  let { payload, response } = await send(latest);

  if (token && latest && tokenKeeper && response.status === 401 && REFUSED_TOKEN_MESSAGES.includes(String(payload.message))) {
    ({ payload, response } = await send(await tokenKeeper.renew(token, latest)));
  }

  if (!response.ok || payload.success === false) {
    const message = Array.isArray(payload.message)
      ? payload.message.join(" ")
      : payload.message ?? "Something went wrong.";

    throw new ApiError(message, response.status, payload.errors, readRetryAfter(response));
  }

  return payload.data as T;
}

// The header holds seconds or a date. Browsers hide it unless the API exposes it to this site.
function readRetryAfter(response: Response) {
  const value = response.headers.get("Retry-After") ?? "";
  const wait = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();

  return wait > 0 ? wait : 0;
}

/** Null when the API says there is no such thing. Any other problem stays an error. */
export async function orNull<T>(request: Promise<T>) {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }

    throw error;
  }
}
