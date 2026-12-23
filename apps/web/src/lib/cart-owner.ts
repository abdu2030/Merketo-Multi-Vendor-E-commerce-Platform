import { apiRequest, type RequestOptions } from "./api";

const DEVICE_KEY = "velabro.cart";
const KEY_HEADER = "X-Cart-Key";

// For browsers that don't let this site keep anything. The cart then lasts until the page is loaded again.
let keyInMemory: string | null = null;
let merging: Promise<unknown> | null = null;

function readCartKey() {
  try {
    return localStorage.getItem(DEVICE_KEY) ?? keyInMemory;
  } catch {
    return keyInMemory;
  }
}

/** The API gives a visitor the key to their cart once, together with the first thing they add. */
export function keepCartKey(key: string | null) {
  keyInMemory = key;

  try {
    if (key) {
      localStorage.setItem(DEVICE_KEY, key);
    } else {
      localStorage.removeItem(DEVICE_KEY);
    }
  } catch {
    // It stays in memory.
  }
}

/** Whether there can be a cart to look at. Visitors have none until they add something. */
export function hasCart(accessToken: string | null) {
  return Boolean(accessToken ?? readCartKey());
}

/** Asks for something as the owner of a cart: an account, or without a token whoever holds this browser's key. */
export async function requestAsCartOwner<T>(accessToken: string | null, path: string, options: RequestOptions = {}) {
  const key = readCartKey();

  if (accessToken) {
    if (key) {
      await bringCartAlong(accessToken, key);
    }

    return apiRequest<T>(path, { ...options, token: accessToken });
  }

  return apiRequest<T>(path, { ...options, headers: key ? { [KEY_HEADER]: key } : undefined });
}

/** Puts what someone collected before they signed in into their account's cart. */
function bringCartAlong(accessToken: string, key: string) {
  merging ??= apiRequest("/cart/merge", { method: "POST", token: accessToken, headers: { [KEY_HEADER]: key } })
    .then(() => {
      if (readCartKey() === key) {
        keepCartKey(null);
      }
    })
    // The key stays here, so the next request tries again. Their account's own cart must work meanwhile.
    .catch(() => undefined)
    .finally(() => {
      merging = null;
    });

  return merging;
}
