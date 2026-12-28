import { ConfigService } from "@nestjs/config";
import { closedAddress } from "../users/closed-account";
import { MailService } from "./mail.service";

describe("MailService SMTP security", () => {
  it("rejects recipient header injection before Nodemailer receives the message", async () => {
    const { service, sendMail } = createMailService();

    await expect(service.sendQueuedEmail({
      kind: "welcome",
      to: "victim@example.com\r\nBcc: attacker@example.com",
      recipientName: "Buyer"
    }, { throwOnError: true })).rejects.toThrow("Invalid email recipient address");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("sends nothing to someone who closed their account", async () => {
    const { service, sendMail } = createMailService();

    expect(await service.sendQueuedEmail({ kind: "welcome", to: closedAddress("buyer_1"), recipientName: "Closed account" }, { throwOnError: true })).toBe(false);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("rejects subject header injection from user-controlled template content", async () => {
    const { service, sendMail } = createMailService();

    await expect(service.sendQueuedEmail({
      kind: "notification",
      to: "buyer@example.com",
      recipientName: "Buyer",
      title: "Order update\r\nBcc: attacker@example.com",
      message: "Your order changed."
    }, { throwOnError: true })).rejects.toThrow("Invalid email subject");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("sends someone without an account to their order, never to a dashboard", async () => {
    const { service, sendMail } = createMailService();
    const order = { to: "visitor@example.com", recipientName: "Vera", orderId: "order_1", orderNumber: "ORD-1" };
    const sent = async (job: Parameters<MailService["sendQueuedEmail"]>[0]) => {
      await service.sendQueuedEmail(job);
      const { html, text } = sendMail.mock.lastCall[0];

      return html + text;
    };
    const confirmation = { ...order, kind: "order-confirmation", itemCount: 1, totalCents: 1250, currency: "USD" } as const;
    const update = { ...order, kind: "shipping-update" as const, storeName: "Fern", items: ["1 × Mug"], status: "SHIPPED" as const };
    const refund = { ...order, kind: "notification", title: "Your payment was refunded", message: "It takes a few days." } as const;

    for (const email of [await sent({ ...confirmation, linkKey: "secret-key" }), await sent({ ...update, linkKey: "secret-key" })]) {
      expect(email).toContain("https://marketo.example/orders/secret-key");
      expect(email).not.toMatch(/dashboard|you have a Velabro account/);
    }

    expect(await sent({ ...refund, forVisitor: true })).not.toMatch(/dashboard|you have a Velabro account/);
    expect(await sent(confirmation)).toContain("https://marketo.example/dashboard/orders/order_1");
    expect(await sent(update)).toContain("https://marketo.example/dashboard/orders/order_1");
    // It was queued before a parcel had one email.
    expect(await sent({ ...order, kind: "shipping-update", productTitle: "Old mug", status: "SHIPPED" })).toContain("Old mug");
    expect(await sent(refund)).toContain("https://marketo.example/dashboard");
  });

  it("sends the link of each order to someone without an account", async () => {
    const { service, sendMail } = createMailService();
    const order = (number: number) => ({ linkKey: `key-${number}`, orderNumber: `ORD-${number}`, placedAt: `2026-12-0${number}T10:00:00.000Z` });
    const sent = async (orders: ReturnType<typeof order>[]) => {
      await service.sendQueuedEmail({ kind: "order-links", to: "visitor@example.com", recipientName: "Vera", orders });

      return sendMail.mock.lastCall[0];
    };
    const [one, two] = [await sent([order(1)]), await sent([order(2), order(1)])];

    expect([one.subject, two.subject]).toEqual(["The link to your order", "The links to your orders"]);
    expect(one.text).toContain("See your order: https://marketo.example/orders/key-1\n");
    expect(two.text).toContain("See your order: https://marketo.example/orders/key-2\nOrder ORD-1, 1 December 2026: https://marketo.example/orders/key-1\n");
    expect(two.html).toMatch(/href="https:\/\/marketo\.example\/orders\/key-1"[^>]*>Order ORD-1, 1 December 2026</);
    expect(one.html + two.html).not.toMatch(/dashboard|you have a Velabro account/);
  });

  it("tells the buyer what the tax was", async () => {
    const { service, sendMail } = createMailService();

    sendMail.mockResolvedValue({ messageId: "sent" });
    await service.sendQueuedEmail({ kind: "order-confirmation", to: "buyer@example.com", recipientName: "Buyer", orderId: "order_1", orderNumber: "ORD-1",
      itemCount: 1, taxCents: 150, totalCents: 1400, currency: "USD" });

    expect(sendMail.mock.lastCall[0].text).toContain("1 item, plus $1.50 for tax, $14.00");
  });

  it("does not include SMTP provider errors or credentials in logs", async () => {
    const { service, sendMail, logger } = createMailService();

    sendMail.mockRejectedValue(new Error("535 auth failed for super-secret-app-password"));

    await expect(service.sendQueuedEmail({
      kind: "welcome",
      to: "buyer@example.com",
      recipientName: "Buyer"
    })).resolves.toBe(false);

    const logged = JSON.stringify(logger.error.mock.calls);

    expect(logged).toContain("Email delivery to bu***@example.com failed.");
    expect(logged).not.toContain("super-secret-app-password");
    expect(logged).not.toContain("535 auth failed");
  });
});

function createMailService() {
  const config = {
    get: jest.fn((key: string) => {
      const values: Record<string, string | number | boolean> = {
        GMAIL_USER: "sender@example.com",
        GMAIL_APP_PASSWORD: "super-secret-app-password",
        GMAIL_FROM_NAME: "Marketo",
        FRONTEND_URL: "https://marketo.example",
        GMAIL_SMTP_PORT: 465,
        GMAIL_SMTP_SECURE: true
      };

      return values[key];
    })
  } as unknown as ConfigService;
  const service = new MailService(config);
  const sendMail = jest.fn().mockResolvedValue({ messageId: "message_1" });
  const logger = {
    error: jest.fn(),
    log: jest.fn(),
    warn: jest.fn()
  };

  (service as unknown as { transporter: { sendMail: typeof sendMail } }).transporter = { sendMail };
  (service as unknown as { logger: typeof logger }).logger = logger;

  return { service, sendMail, logger };
}
