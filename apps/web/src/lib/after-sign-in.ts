/** Where signing in can bring someone back to. Nothing else, so that a link can't send them anywhere. */
const PLACES = /^(cart|checkout|products\/[a-z0-9-]+|dashboard\/(seller\/)?messages\/[a-z0-9]+)$/;

export type Place = "cart" | "checkout" | `products/${string}` | `dashboard/${string}`;

/** Reads what a sign-in page was opened with, as in /login?to=checkout. */
export function readPlace(value: unknown) {
  return typeof value === "string" && PLACES.test(value) ? (value as Place) : undefined;
}

export function pathAfterSignIn(place?: Place) {
  return `/${place ?? "dashboard"}`;
}

export function signInPath(place?: Place) {
  return place ? `/login?to=${place}` : "/login";
}

export function registerPath(place?: Place) {
  return place ? `/register?to=${place}` : "/register";
}
