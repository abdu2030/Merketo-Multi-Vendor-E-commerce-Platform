"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { StaffReturn } from "@/components/orders/staff-return";
import { useStallOrders } from "@/components/sellers/use-stall-orders";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import { ApiError } from "@/lib/api";
import { RETURN_DAYS } from "@/lib/brand";
import { formatMoney } from "@/lib/format";
import { giveBackAsSeller } from "@/lib/refunds";
import { answerReturn, isWithUs, needsAnswer, SellerReturns as Returns } from "@/lib/returns";

type Return = Returns["returns"][number];

const groups: { has: (one: Return) => boolean; title: string }[] = [
  { has: needsAnswer, title: "Waiting for you" },
  { has: ({ status }) => status === "ACCEPTED", title: "Waiting for the buyer" },
  { has: isWithUs, title: "Velabro is deciding" },
  { has: (one) => (one.status === "REFUNDED" || one.status === "REFUSED" || one.status === "WITHDRAWN") && !isWithUs(one), title: "Done" }
];

export function SellerReturns() {
  const { accessToken } = useAuth();
  const { error, isLoading, orders, refresh, returns } = useStallOrders();
  const [news, setNews] = useState<{ text: string; tone: "good" | "problem" } | null>(null);

  /** Shows how things are now, also when the buyer or an administrator was first. */
  async function change(request: Promise<void>, text: string) {
    setNews(null);

    try {
      await request;
      setNews({ text, tone: "good" });
    } catch (caught) {
      if (!(caught instanceof ApiError) || caught.status !== 409) {
        throw caught;
      }

      setNews({ text: caught.message, tone: "problem" });
    }

    await refresh();
  }

  if (!orders || !returns) {
    return (
      <>
        <PageHead title="Returns" />
        {isLoading ? (
          <Loading>Loading your returns...</Loading>
        ) : (
          <Notice className="mt-6">
            {error}{" "}
            <button className="link" onClick={() => void refresh()} type="button">
              Try again
            </button>
          </Notice>
        )}
      </>
    );
  }

  function show(one: Return) {
    const items = orders!.items.filter(({ order }) => order.id === one.orderId);
    const [first] = items;
    const currency = first?.payment?.currency ?? "USD";

    return (
      <StaffReturn
        about={first ? `${first.order.orderNumber}, ${first.buyer.fullName}` : undefined}
        currency={currency}
        key={one.id}
        left={first?.left}
        onAnswer={(answer) =>
          change(answerReturn("seller", accessToken!, one.id, answer), answer.how === "SEND_BACK" ? "Saved. We told the buyer where to send it." : "Saved. We told the buyer why.")
        }
        onGiveBack={(choice) => {
          const cents = choice.items.reduce((total, { amountCents }) => total + amountCents, choice.deliveryCents);

          return change(giveBackAsSeller(accessToken!, one.orderId, choice), `The buyer gets ${formatMoney(cents, currency)} back.`);
        }}
        one={one}
        sendBackTo={returns!.sendBackTo}
        things={items.map(({ id, optionLabel, productTitle, quantity, sellerFulfillmentStatus }) => ({
          id,
          name: quantity > 1 ? `${productTitle} × ${quantity}` : productTitle,
          optionLabel,
          productTitle,
          status: sellerFulfillmentStatus
        }))}
      />
    );
  }

  return (
    <>
      <PageHead title="Returns">
        <p>Buyers can return something for {RETURN_DAYS} days after it arrives. They can also say that something never came. You have 3 days to answer. After that, Velabro looks at it, and reads what you and the buyer wrote to each other about the order.</p>
      </PageHead>
      {error ? <Notice className="mt-6">{error}</Notice> : null}
      {news ? (
        <Notice className="mt-6" tone={news.tone}>
          {news.text}
        </Notice>
      ) : null}
      {returns.returns.length ? (
        groups.map(({ has, title }) => {
          const inGroup = returns.returns.filter(has);

          return inGroup.length ? (
            <section aria-label={title} className="mt-9" key={title}>
              <h2 className="text-2xl">{title}</h2>
              <div className="mt-3 grid gap-5">{inGroup.map(show)}</div>
            </section>
          ) : null;
        })
      ) : (
        <div className="mt-6">
          <Empty title="No returns">When a buyer wants to give something back, you answer it here.</Empty>
        </div>
      )}
    </>
  );
}
