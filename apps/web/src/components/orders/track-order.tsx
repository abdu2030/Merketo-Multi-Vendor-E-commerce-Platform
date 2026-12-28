"use client";

import Link from "@/components/ui/link";
import { EmailLinkCard } from "@/components/auth/email-link-card";
import { sendOrderLinks } from "@/lib/orders";

/** For someone who bought without an account and lost our email. The link goes to their address, so nobody else can ask for their order. */
export function TrackOrder() {
  return (
    <EmailLinkCard
      buttonLabel="Send me the link"
      foot={
        <>
          Did you buy it with an account?{" "}
          <Link className="link" href="/dashboard/orders">
            See your orders
          </Link>
        </>
      }
      send={sendOrderLinks}
      sentText=" was used to buy something without an account, we’ve sent the link to that order. You can follow each parcel there."
      text="Did you buy it without an account? Enter the email address you used, and we’ll send you the link to your order again."
      title="Track an order"
    />
  );
}
