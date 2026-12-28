import { findCountry } from "../delivery/places";

/** Their own pages for following a parcel. */
const couriers: { name: string; page: (number: string, isInEthiopia: boolean) => string }[] = [
  { name: "DHL", page: (number) => `https://www.dhl.com/global-en/home/tracking.html?tracking-id=${number}&submit=1` },
  { name: "FedEx", page: (number) => `https://www.fedex.com/fedextrack/?trknbr=${number}` },
  { name: "UPS", page: (number) => `https://www.ups.com/track?tracknum=${number}` },
  { name: "USPS", page: (number) => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${number}` },
  { name: "Aramex", page: (number) => `https://www.aramex.com/us/en/track/results?ShipmentNumber=${number}` },
  // The post office has two pages, and people have to type the number there themselves.
  {
    name: "Ethiopian Post",
    page: (_number, isInEthiopia) =>
      isInEthiopia ? "https://domestictrack.ethio.post/PostGlobal/Track/Track.aspx" : "https://globaltracktrace.ptc.post/gtt.web/"
  }
];

export const courierNames = couriers.map(({ name }) => name);

/** A courier we know gets the name we use for it. Any other keeps the name that the seller typed. */
export function readCourier(typed?: string | null) {
  const name = typed?.replace(/\s+/g, " ").trim();

  return findCourier(name)?.name ?? (name || null);
}

/**
 * Where a buyer can follow a parcel. Null for a courier we don't know.
 * Sellers never give us an address themselves, because it could lead buyers to a page that isn't the courier's.
 */
export function trackingPage(courier: string | null, trackingNumber: string | null, deliverTo: unknown) {
  const number = trackingNumber?.replace(/\s+/g, "");

  return number ? (findCourier(courier)?.page(encodeURIComponent(number), findCountry(deliverTo)?.code === "ET") ?? null) : null;
}

function findCourier(name?: string | null) {
  return couriers.find((courier) => courier.name.toLowerCase() === name?.toLowerCase());
}
