import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { EmailActionRateLimitService } from "../auth/email-action-rate-limit.service";
import { SendOrderLinksDto } from "./dto/send-order-links.dto";
import { VisitorOrderLinksService } from "./visitor-order-links.service";

describe("VisitorOrderLinksService", () => {
  function build(orders: object[]) {
    const findMany = jest.fn().mockResolvedValue(orders);
    const enqueue = jest.fn().mockResolvedValue(true);

    return { enqueue, findMany, service: new VisitorOrderLinksService({ order: { findMany } } as never, { enqueue } as never, new EmailActionRateLimitService()) };
  }

  it("emails the links to the address they belong to, and answers the same when there are none", async () => {
    const known = build([{ linkKey: "secret", orderNumber: "ORD-1", placedAt: new Date("2026-12-20T10:00:00.000Z") }]);
    const unknown = build([]);
    const answer = await known.service.send("vera@example.com");

    expect(await unknown.service.send("vera@example.com")).toEqual(answer);
    expect(JSON.stringify(answer)).not.toContain("secret");
    expect(unknown.enqueue).not.toHaveBeenCalled();
    expect(known.findMany.mock.lastCall[0].where).toEqual({ contactEmail: "vera@example.com", linkKey: { not: null } });
    expect(known.enqueue).toHaveBeenCalledWith(expect.stringMatching(/^order-links-/), {
      kind: "order-links",
      to: "vera@example.com",
      recipientName: "",
      orders: [{ linkKey: "secret", orderNumber: "ORD-1", placedAt: "2026-12-20T10:00:00.000Z" }]
    });
  });

  it("stops someone from filling another person's mailbox", async () => {
    const { enqueue, service } = build([{ linkKey: "secret", orderNumber: "ORD-1", placedAt: new Date() }]);

    for (let time = 0; time < 3; time += 1) await service.send("vera@example.com");
    await expect(service.send("vera@example.com")).rejects.toMatchObject({ status: 429 });
    expect(enqueue).toHaveBeenCalledTimes(3);
    await expect(service.send("other@example.com")).resolves.toEqual({ accepted: true });
  });

  it("finds the orders however the address is typed", () => {
    const dto = plainToInstance(SendOrderLinksDto, { email: " Vera@Example.COM " });

    expect([validateSync(dto), dto.email]).toEqual([[], "vera@example.com"]);
    expect(validateSync(plainToInstance(SendOrderLinksDto, { email: { contains: "@" } }))).toHaveLength(1);
  });
});
