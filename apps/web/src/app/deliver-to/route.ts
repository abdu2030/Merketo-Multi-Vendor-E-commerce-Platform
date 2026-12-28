import { getDeliverTo } from "@/lib/deliver-to-server";

/** Tells the browser where a new visitor seems to be. */
export async function GET() {
  return Response.json({ country: await getDeliverTo() }, { headers: { "Cache-Control": "private, no-store" } });
}
