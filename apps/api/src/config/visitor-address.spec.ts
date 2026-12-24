import express from "express";
import type { Request } from "express";
import { isProxy } from "./visitor-address";

/** What Express takes for the visitor's address. The last machine is the one that connects to us. */
function readAddress(forwardedFor: string, lastMachine = "10.204.1.7") {
  const app = express();
  app.set("trust proxy", isProxy);

  return (Object.assign(Object.create(app.request), { app, connection: { remoteAddress: lastMachine }, headers: { "x-forwarded-for": forwardedFor }, socket: { remoteAddress: lastMachine } }) as Request).ip;
}

describe("the address of a visitor", () => {
  it.each([
    ["Render alone", "203.0.113.7"],
    ["Cloudflare, then Render", "203.0.113.7, 172.68.10.4"],
    ["Cloudflare, then two machines of Render", "203.0.113.7, 172.68.10.4, 10.17.3.2"],
    ["Cloudflare over IPv6", "203.0.113.7, 2400:cb00:12::1, ::ffff:10.17.3.2"]
  ])("is found behind %s", (_way, forwardedFor) => {
    expect(readAddress(forwardedFor)).toBe("203.0.113.7");
  });

  it("can't be made up by the visitor", () => {
    expect(readAddress("198.51.100.1, 10.0.0.1, 203.0.113.7, 172.68.10.4")).toBe("203.0.113.7");
    expect(readAddress("not an address, 203.0.113.7, 172.68.10.4")).toBe("203.0.113.7");
  });

  it("is the last machine's when nothing else is known", () => {
    expect(readAddress("")).toBe("10.204.1.7");
  });
});
