import { createHash, timingSafeEqual } from "node:crypto";
import { BlockList, isIP } from "node:net";
import type { Request } from "express";

/** Private networks, and Cloudflare's machines, which pass requests on to Render. https://www.cloudflare.com/ips/ */
const PROXIES = `10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 ::1/128 fc00::/7 fe80::/10
  173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20
  197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22
  2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32`;

const proxies = new BlockList();

for (const range of PROXIES.split(/\s+/)) {
  const [network, prefix] = range.split("/");

  proxies.addSubnet(network, Number(prefix), family(network));
}

/**
 * For Express's "trust proxy". Every machine on the way adds the address it was asked from, so the visitor is the last
 * one that isn't a machine of the host. Whatever a visitor writes there themselves comes before that and never counts.
 */
export function isProxy(address: string, hop: number) {
  return hop === 0 || (isIP(address) !== 0 && proxies.check(address, family(address)));
}

/** Our web server asks for things too, for whoever opened one of its pages. Only it knows the key, so nobody else can say whom to count. */
export function createVisitorReader(webServerKey?: string) {
  const known = webServerKey ? digest(webServerKey) : null;

  return (request: Request) => {
    const address = request.get("X-Visitor-Address") ?? "";

    if (known && isIP(address) && timingSafeEqual(digest(request.get("X-Web-Server-Key") ?? ""), known)) {
      return address;
    }

    return request.ip || "unknown";
  };
}

function digest(text: string) {
  return createHash("sha256").update(text).digest();
}

function family(address: string) {
  return isIP(address) === 6 ? "ipv6" : "ipv4";
}
