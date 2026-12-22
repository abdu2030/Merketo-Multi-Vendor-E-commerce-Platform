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
  }
}

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api";

type RequestOptions = RequestInit & {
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

  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }

  const response = await fetch(`${API_URL}${path}`, {
    credentials: options.credentials ?? "include",
    cache: options.cache ?? "no-store",
    next: options.next ?? { revalidate: 0 },
    ...options,
    headers
  }).catch(() => {
    throw new Error("Couldn’t reach the marketplace. Check your connection and try again.");
  });
  const payload = (await response.json().catch(() => ({}))) as ApiResult<T>;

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
