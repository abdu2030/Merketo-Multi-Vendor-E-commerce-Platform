import type { Metadata } from "next";
import { AccountCard, AccountText } from "@/components/auth/account-card";
import Link from "@/components/ui/link";
import { unlisted } from "@/lib/site";

export const metadata: Metadata = { title: "Your account is closed", robots: unlisted };

export default function AccountClosedPage() {
  return (
    <AccountCard title="Your account is closed">
      <AccountText>We’re sending you one last email to confirm it. Thank you for shopping here.</AccountText>
      <Link className="btn mt-8" href="/">
        Go to the shop
      </Link>
    </AccountCard>
  );
}
