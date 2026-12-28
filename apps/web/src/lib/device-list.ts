/** Lists of product ids that stay in this browser. */
export function readDeviceList(key: string, most: number): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");

    // Something else may have changed it, and the API refuses a list with anything but ids.
    return Array.isArray(list) ? list.filter((id) => typeof id === "string" && /^c[a-z0-9]{8,}$/.test(id)).slice(0, most) : [];
  } catch {
    return [];
  }
}

/** False when the browser doesn't let this site keep anything. */
export function writeDeviceList(key: string, productIds: string[]) {
  try {
    if (productIds.length) {
      localStorage.setItem(key, JSON.stringify(productIds));
    } else {
      localStorage.removeItem(key);
    }

    return true;
  } catch {
    return false;
  }
}
