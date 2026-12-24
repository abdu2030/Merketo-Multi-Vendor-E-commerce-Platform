import { headers } from "next/headers";
import { setServerHeaders } from "./api";

/**
 * Pages made on this server are asked for by a visitor. The API limits how much each visitor may ask for, and believes
 * whom this server names because both know WEB_SERVER_KEY. Without the key, all visitors' pages count together.
 */
setServerHeaders(async (): Promise<Record<string, string>> => {
  const key = process.env.WEB_SERVER_KEY;
  // Vercel writes the visitor's address here, over anything the visitor sent.
  const address = key ? (await headers()).get("x-real-ip") : null;

  return key && address ? { "X-Visitor-Address": address, "X-Web-Server-Key": key } : {};
});
