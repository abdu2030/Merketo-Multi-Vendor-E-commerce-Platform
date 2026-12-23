import { ConflictException, NotFoundException, ValidationPipe } from "@nestjs/common";
import { ProductStatus } from "@prisma/client";
import { AskForStockAlertDto } from "./dto/ask-for-stock-alert.dto";
import { StockAlertsModule } from "./stock-alerts.module";
import { StockAlertsService } from "./stock-alerts.service";

const email = "hana@example.invalid";
const productId = "cproduct01";
const variantId = "cvariant01";

const due = (id: string, optionValues?: string[]) => ({
  id,
  email,
  product: { title: "Tumbler", slug: "tumbler", optionNames: optionValues ? ["Colour"] : [], store: { name: "Fern & Clay" } },
  variant: optionValues ? { optionValues } : null
});

function setUp() {
  const prisma = {
    product: { findFirst: jest.fn().mockResolvedValue({ stockQuantity: 0, variants: [] }) },
    stockAlert: { count: jest.fn().mockResolvedValue(0), createMany: jest.fn(), deleteMany: jest.fn(), findMany: jest.fn().mockResolvedValue([]) }
  };
  const emails = { enqueue: jest.fn().mockResolvedValue(true) };
  const mail = { isConfigured: jest.fn().mockReturnValue(true) };

  return { emails, mail, prisma, alerts: new StockAlertsService(prisma as never, emails as never, mail as never) };
}

describe("asking for an email when something is back", () => {
  it("works for a sold-out product that shoppers can see, once", async () => {
    const { alerts, prisma } = setUp();

    expect(await alerts.ask({ email, productId })).toEqual({ isWaiting: true });
    expect(prisma.product.findFirst.mock.calls[0][0].where).toMatchObject({ id: productId, status: ProductStatus.APPROVED });
    expect(prisma.stockAlert.createMany).toHaveBeenCalledWith({ data: { email, productId, variantId: undefined }, skipDuplicates: true });
  });

  it("works for one sold-out choice while the others are in stock", async () => {
    const { alerts, prisma } = setUp();
    prisma.product.findFirst.mockResolvedValue({ stockQuantity: 5, variants: [{ stockQuantity: 0 }] });

    expect(await alerts.ask({ email, productId, variantId })).toEqual({ isWaiting: true });
  });

  it("is refused when it's in stock, unknown, or another product's choice", async () => {
    const { alerts, prisma } = setUp();

    await expect(alerts.ask({ email, productId, variantId })).rejects.toBeInstanceOf(NotFoundException);
    prisma.product.findFirst.mockResolvedValue({ stockQuantity: 1, variants: [] });
    await expect(alerts.ask({ email, productId })).rejects.toBeInstanceOf(ConflictException);
    prisma.product.findFirst.mockResolvedValue(null);
    await expect(alerts.ask({ email, productId })).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.stockAlert.createMany).not.toHaveBeenCalled();
  });

  it("can't line up a flood of emails for one address", async () => {
    const { alerts, prisma } = setUp();
    prisma.stockAlert.count.mockResolvedValue(20);

    await expect(alerts.ask({ email, productId })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.stockAlert.createMany).not.toHaveBeenCalled();
  });

  it("only lets one connection ask 30 times an hour", async () => {
    const apply = jest.fn().mockReturnValue({ forRoutes: jest.fn() });
    new StockAlertsModule({ configured: false } as never).configure({ apply } as never);
    const [limit] = apply.mock.calls[0];
    const isLetThrough = async (ip: string) => {
      const next = jest.fn();
      await limit({ ip, originalUrl: "/api/stock-alerts" }, { json: jest.fn(), setHeader: jest.fn(), status: jest.fn().mockReturnThis() }, next);

      return next.mock.calls.length === 1;
    };

    for (let count = 0; count < 30; count += 1) {
      expect(await isLetThrough("192.0.2.1")).toBe(true);
    }

    expect(await isLetThrough("192.0.2.1")).toBe(false);
    expect(await isLetThrough("192.0.2.2")).toBe(true);
  });

  it("needs a real address, and treats capital letters as the same one", async () => {
    const check = (body: object) => new ValidationPipe({ whitelist: true, transform: true }).transform(body, { type: "body", metatype: AskForStockAlertDto });

    await expect(check({ email: " Hana@Example.invalid ", productId })).resolves.toMatchObject({ email });
    await expect(check({ email: "hana", productId })).rejects.toThrow();
    await expect(check({ email: [email], productId })).rejects.toThrow();
  });
});

describe("emailing people when something is back", () => {
  it("sends each one once, and names the choice", async () => {
    const { alerts, emails, prisma } = setUp();
    prisma.stockAlert.findMany.mockResolvedValue([due("calert0001", ["Blue"]), due("calert0002")]);

    await alerts.sendDue();

    expect(emails.enqueue.mock.calls).toEqual([
      ["stock-alert-calert0001", { kind: "back-in-stock", to: email, recipientName: "", productTitle: "Tumbler (Colour: Blue)", productSlug: "tumbler", storeName: "Fern & Clay" }],
      ["stock-alert-calert0002", expect.objectContaining({ productTitle: "Tumbler" })]
    ]);
    expect(prisma.stockAlert.deleteMany).toHaveBeenCalledWith({ where: { id: "calert0001" } });
    expect(prisma.stockAlert.deleteMany).toHaveBeenCalledWith({ where: { id: "calert0002" } });
  });

  it("keeps what couldn't be sent for the next run, and goes on with the others", async () => {
    const { alerts, emails, prisma } = setUp();
    prisma.stockAlert.findMany.mockResolvedValue([due("calert0001"), due("calert0002"), due("calert0003")]);
    emails.enqueue.mockRejectedValueOnce(new Error("bad address")).mockResolvedValueOnce(false);

    await alerts.sendDue();

    expect(prisma.stockAlert.deleteMany.mock.calls.map(([{ where }]) => where.id).filter(Boolean)).toEqual(["calert0003"]);
  });

  it("waits while there is no way to send email", async () => {
    const { alerts, emails, mail, prisma } = setUp();
    mail.isConfigured.mockReturnValue(false);

    await alerts.sendDue();

    expect(prisma.stockAlert.findMany).not.toHaveBeenCalled();
    expect(emails.enqueue).not.toHaveBeenCalled();
  });
});
