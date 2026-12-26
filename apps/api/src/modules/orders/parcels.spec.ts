import { OrderStatus } from "@prisma/client";
import { courierNames, readCourier, trackingPage } from "./couriers";
import { validateSync } from "class-validator";
import { plainToInstance } from "class-transformer";
import { UpdateParcelDto } from "../seller-orders/dto/update-parcel.dto";
import { moveParcel, StepDates } from "./parcel-steps";

describe("the steps of a parcel", () => {
  const none: StepDates = { packingAt: null, sentAt: null, deliveredAt: null };
  const [monday, tuesday, friday] = ["2026-12-21", "2026-12-22", "2026-12-25"].map((day) => new Date(day));
  const { CANCELLED, DELIVERED, PAID, PROCESSING, SHIPPED } = OrderStatus;
  /** What is kept after a move. Prisma leaves out what is undefined. */
  const after = (known: StepDates, from: OrderStatus, to: OrderStatus, now?: Date) => {
    const { deliveredAt, packingAt, sentAt }: Partial<StepDates> = moveParcel(from, to, known, now);

    return { packingAt: packingAt === undefined ? known.packingAt : packingAt, sentAt: sentAt === undefined ? known.sentAt : sentAt, deliveredAt: deliveredAt === undefined ? known.deliveredAt : deliveredAt };
  };

  it("keeps when each step began", () => {
    const packing = after(none, PAID, PROCESSING, monday);
    const sent = after(packing, PROCESSING, SHIPPED, tuesday);

    expect(sent).toEqual({ packingAt: monday, sentAt: tuesday, deliveredAt: null });
    // Correcting the tracking number later doesn't change the day it was sent.
    expect(after(sent, SHIPPED, SHIPPED, friday)).toEqual(sent);
    expect(after(sent, SHIPPED, DELIVERED, friday)).toEqual({ packingAt: monday, sentAt: tuesday, deliveredAt: friday });
  });

  it("has no date for a step that was skipped", () => {
    expect(after(none, PAID, SHIPPED, monday)).toEqual({ ...none, sentAt: monday });
    expect(after(none, PAID, DELIVERED, monday)).toEqual({ ...none, deliveredAt: monday });
  });

  it("doesn't make up a date for what happened before we kept them", () => {
    expect(after(none, SHIPPED, SHIPPED)).toEqual(none);
    expect(after(none, DELIVERED, DELIVERED)).toEqual(none);
    expect(after({ ...none, deliveredAt: friday }, DELIVERED, SHIPPED)).toEqual(none);
  });

  it("forgets the later steps when someone goes back", () => {
    const delivered = { packingAt: monday, sentAt: tuesday, deliveredAt: friday };

    expect(after(delivered, DELIVERED, SHIPPED)).toEqual({ ...delivered, deliveredAt: null });
    expect(after(delivered, DELIVERED, PROCESSING)).toEqual({ ...none, packingAt: monday });
    expect(after(delivered, DELIVERED, PAID)).toEqual(none);
    expect(moveParcel(DELIVERED, PROCESSING, delivered)).toMatchObject({ courier: null, trackingNumber: null });
    expect(moveParcel(DELIVERED, CANCELLED, delivered)).toEqual({});
  });

  it("only writes the date that changes, so two people who save at once don't erase each other's", () => {
    expect(moveParcel(PAID, DELIVERED, none, friday)).toEqual({ packingAt: undefined, sentAt: undefined, deliveredAt: friday });
  });
});

describe("following a parcel", () => {
  it("opens the courier's own page, for every courier in the list", () => {
    for (const name of courierNames) expect([name, new URL(trackingPage(name, "AB 123", "FR")!).protocol]).toEqual([name, "https:"]);
    expect(trackingPage("DHL", "AB 123", "FR")).toBe("https://www.dhl.com/global-en/home/tracking.html?tracking-id=AB123&submit=1");
  });

  it("uses the page of the post office that knows the parcel", () => {
    expect(trackingPage("Ethiopian Post", "EE1ET", "Ethiopia")).toContain("domestictrack.ethio.post");
    expect(trackingPage("Ethiopian Post", "EE1ET", "US")).toContain("globaltracktrace.ptc.post");
  });

  it("never lets a seller choose the address", () => {
    expect(trackingPage("UPS", "1&next=https://evil.example/#", "US")).toBe("https://www.ups.com/track?tracknum=1%26next%3Dhttps%3A%2F%2Fevil.example%2F%23");
    expect(trackingPage("https://evil.example", "1", "US")).toBeNull();
    expect(trackingPage(null, "1", "US")).toBeNull();
    expect(trackingPage("DHL", " ", "US")).toBeNull();
    expect(trackingPage("DHL", null, "US")).toBeNull();
  });

  it("knows a courier however its name is typed", () => {
    expect([" dhl ", "ETHIOPIAN  post", "Zemen\r\nExpress", "  ", undefined].map(readCourier)).toEqual(["DHL", "Ethiopian Post", "Zemen Express", null, null]);
  });

  it("refuses a web address as the courier or the number, because mail apps make links of them", () => {
    const isAccepted = (input: object) => validateSync(plainToInstance(UpdateParcelDto, { itemIds: ["cthing00001"], status: "SHIPPED", ...input })).length === 0;

    for (const text of ["https://evil.example", "evil.example/track", "evil.example", "me@evil.example", "DHL\nwww.evil.example"]) {
      expect([text, isAccepted({ courier: text }), isAccepted({ trackingNumber: text })]).toEqual([text, false, false]);
    }

    for (const text of ["J.P. Ali & Sons (Addis)", "የኢትዮጵያ ፖስታ", "1Z 999-AA1.0", ""]) {
      expect([text, isAccepted({ courier: text }), isAccepted({ trackingNumber: text })]).toEqual([text, true, true]);
    }

    for (const itemIds of [undefined, "cthing00001", [], ["cthing00001", "cthing00001"], ["../users"], [null]]) {
      expect([itemIds, isAccepted({ itemIds })]).toEqual([itemIds, false]);
    }
  });
});
