import { TrackOrder } from "@/components/orders/track-order";
import { describePage } from "@/lib/site";

export const metadata = describePage({ title: "Track an order", description: "Find out where your order is, with or without an account.", path: "/track" });

export default function TrackPage() {
  return <TrackOrder />;
}
