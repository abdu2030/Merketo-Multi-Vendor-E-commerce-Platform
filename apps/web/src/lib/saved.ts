import { apiRequest } from "./api";

/** The latest first. */
type SavedList = { productIds: string[] };

const DEVICE_KEY = "velabro.saved";
export const MOST_ON_DEVICE = 100;

export function getSaved(accessToken: string) {
  return apiRequest<SavedList>("/saved", { token: accessToken });
}

export function addSaved(accessToken: string, productIds: string[]) {
  return apiRequest<SavedList>("/saved", { method: "POST", token: accessToken, body: JSON.stringify({ productIds }) });
}

export function removeSaved(accessToken: string, productId: string) {
  return apiRequest<SavedList>(`/saved/${encodeURIComponent(productId)}`, { method: "DELETE", token: accessToken });
}

/** What someone saved here without being signed in. */
export function readDeviceList(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(DEVICE_KEY) ?? "[]");

    // Something else may have changed it, and the API refuses a list with anything but ids.
    return Array.isArray(list) ? list.filter((id) => typeof id === "string" && /^c[a-z0-9]{8,}$/.test(id)).slice(0, MOST_ON_DEVICE) : [];
  } catch {
    return [];
  }
}

/** False when the browser doesn't let this site keep anything. */
export function writeDeviceList(productIds: string[]) {
  try {
    if (productIds.length) {
      localStorage.setItem(DEVICE_KEY, JSON.stringify(productIds));
    } else {
      localStorage.removeItem(DEVICE_KEY);
    }

    return true;
  } catch {
    return false;
  }
}

/** Calls back when another tab saves something on this device. */
export function watchDeviceList(onChange: () => void) {
  const check = ({ key }: StorageEvent) => key === DEVICE_KEY && onChange();

  window.addEventListener("storage", check);

  return () => window.removeEventListener("storage", check);
}
