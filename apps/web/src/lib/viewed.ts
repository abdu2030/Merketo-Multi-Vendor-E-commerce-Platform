import { readDeviceList, writeDeviceList } from "./device-list";

const KEY = "velabro.viewed";
// A few more than a page shows, because some may no longer be on sale.
const MOST_KEPT = 12;

/** What someone looked at in this browser, the latest first. It is never sent to their account. */
export function readViewed() {
  return readDeviceList(KEY, MOST_KEPT);
}

export function addViewed(productId: string) {
  writeDeviceList(KEY, [productId, ...readViewed().filter((id) => id !== productId)].slice(0, MOST_KEPT));
}

export function forgetViewed() {
  writeDeviceList(KEY, []);
}
