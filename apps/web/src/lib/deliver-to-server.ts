import { cookies, headers } from "next/headers";
import { COUNTRY_COOKIE } from "./deliver-to";
import { pickCountry } from "./places";

/** The country a shopper chose, or the one their request seems to come from. */
export async function getDeliverTo() {
  const [saved, request] = await Promise.all([cookies(), headers()]);

  // Vercel adds this header to every request.
  return pickCountry(saved.get(COUNTRY_COOKIE)?.value, request.get("x-vercel-ip-country"));
}
