import { nameOf, readLog, shorten } from "./describe-problem";

const prismaMistake = `
Invalid \`this.prisma.user.create()\` invocation in
/app/apps/api/dist/modules/auth/auth.service.js:61:44

  60 const user = await this.prisma.user.create({ data: { email: "bethel@example.invalid", fullName: "Bethel Buyer" } })
Unique constraint failed on the fields: (\`email\`)`;
const stack = `PrismaClientKnownRequestError: ${prismaMistake}
    at throwError (/app/node_modules/@prisma/client/runtime/library.js:121:7)
    at async AuthService.register (/app/apps/api/dist/modules/auth/auth.service.js:61:20)`;

describe("What we keep of a mistake", () => {
  it("says what happened and where in our code, and not to whom", () => {
    expect(readLog(JSON.stringify({ event: "HTTP_EXCEPTION", method: "POST", route: "/api/auth/register", path: "/api/auth/register", errorName: "PrismaClientKnownRequestError", errorMessage: prismaMistake, stack }))).toEqual({
      kind: "REQUEST",
      place: "POST /api/auth/register",
      message: "PrismaClientKnownRequestError: … Unique constraint failed on the fields: (`email`) (in AuthService.register, modules/auth/auth.service.js:61)"
    });
  });

  it("leaves out whatever could tell who it was", () => {
    expect(shorten("Refund cmjq1x2y30000abcd1234efgh of +251911234567 or +251 91 123 4567 from 203.0.113.9 or 2001:db8::7:1 for selam@example.invalid, see https://a.example/orders?key=abc")).toBe(
      "Refund […] of […] or […] from […] or […] for […], see https://a.example/orders?[…]"
    );
    expect(readLog(JSON.stringify({ event: "HTTP_EXCEPTION", method: "GET", path: "/api/x/cmjq1x2y30000abcd1234efgh" }))?.place).toBe("GET /api/x/[…]");
  });

  it("reads the lines of our own log, and skips the one that only says that a request failed", () => {
    expect(readLog("Refunds could not be sent.", "RefundSweeper")).toEqual({ kind: "BACKGROUND", place: "RefundSweeper", message: "Refunds could not be sent." });
    expect(readLog(JSON.stringify({ event: "PAYMENT_REFUND_FAILED", refundId: "abc", reason: "No such charge" }), "Security")).toEqual({ kind: "BACKGROUND", place: "PAYMENT_REFUND_FAILED", message: "No such charge" });
    expect(readLog(JSON.stringify({ event: "HTTP_REQUEST", statusCode: 500 }), "HTTP")).toBeUndefined();
    expect(readLog("{not really json", "Any")?.message).toBe("{not really json");
    expect(readLog(new Error("Boom"))).toMatchObject({ kind: "BACKGROUND", place: "The API", message: expect.stringMatching(/^Error: Boom/) });
  });

  it("sees the same mistake again, also after our code has moved", () => {
    const mistake = (message: string) => nameOf({ kind: "REQUEST", place: "GET /api/cart", message });

    expect(mistake("Error: took 31 s (in A.b, c.js:10)")).toBe(mistake("Error: took 9 s (in A.b, c.js:12)"));
    expect(mistake("Error: took 31 s")).not.toBe(mistake("Error: broke after 31 s"));
  });

  it("never becomes a long story", () => {
    expect(shorten("word ".repeat(500)).length).toBeLessThanOrEqual(400);
  });
});
