import { apiRequest } from "./api";
import { readDeviceList, writeDeviceList } from "./device-list";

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
export function readSavedHere() {
  return readDeviceList(DEVICE_KEY, MOST_ON_DEVICE);
}

/** False when the browser doesn't let this site keep anything. */
export function writeSavedHere(productIds: string[]) {
  return writeDeviceList(DEVICE_KEY, productIds);
}

/** Calls back when another tab saves something on this device. */
export function watchSavedHere(onChange: () => void) {
  const check = ({ key }: StorageEvent) => key === DEVICE_KEY && onChange();

  window.addEventListener("storage", check);

  return () => window.removeEventListener("storage", check);
}
