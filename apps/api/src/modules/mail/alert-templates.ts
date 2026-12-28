import { formatMoney } from "../../common/format-money";
import { buildText, emailLayout, EmailTemplate } from "./email-templates";
import type { QueuedEmailJob } from "./mail.types";

type Job<Kind extends QueuedEmailJob["kind"]> = Extract<QueuedEmailJob, { kind: Kind }>;

const MOST_LINES = 10;
const REASON = "You received this email because you are an administrator of Velabro.";

export function renderMoneyAlertEmail({ recipientName, stuck, unpaid, workUrl }: Job<"money-alert"> & { workUrl: string }): EmailTemplate {
  const amount = ({ amountCents, currency }: { amountCents: number; currency: string }) => formatMoney(amountCents, currency);
  const heading = stuck.length
    ? stuck.length === 1 ? `A refund of ${amount(stuck[0])} needs you` : `${stuck.length} refunds need you`
    : unpaid.length === 1 ? `A payment of ${amount(unpaid[0])} didn’t arrive` : `${unpaid.length} payments didn’t arrive`;
  const body = [
    ...shortList(stuck.map((refund) => {
      const forWhat = refund.orderNumber ? `for order ${refund.orderNumber}` : "for someone who paid, and whose order we couldn’t make";

      return `${amount(refund)} ${forWhat}: ${refund.isRefused ? "their bank refused the refund." : "Stripe hasn’t taken the refund, and we asked a few times."}`;
    })),
    ...(stuck.length ? ["The buyer doesn’t get this money unless you do something."] : []),
    ...(stuck.length && unpaid.length ? [`Also, ${unpaid.length === 1 ? `a payment of ${amount(unpaid[0])}` : `${unpaid.length} payments`} didn’t arrive.`] : []),
    ...(unpaid.length ? ["A buyer chose a way to pay that takes a few days, and their bank refused it. There is no order, and the things are for sale again, so you don’t have to do anything."] : [])
  ];

  return render({ recipientName, heading, body, label: stuck.length ? "See what to do" : "See what is waiting", url: workUrl });
}

const whatHappened = {
  REQUEST: "We couldn’t do what someone asked",
  BACKGROUND: "Something that the shop does by itself didn’t work"
};
const times = (count: number) => (count === 1 ? "once" : `${count} times`);

export function renderProblemAlertEmail({ problems, problemsUrl, recipientName }: Job<"problem-alert"> & { problemsUrl: string }): EmailTemplate {
  const heading = problems.length === 1 ? "Something went wrong in the shop" : `${problems.length} things went wrong in the shop`;
  // Anyone can tell us that a page broke, and may not write in our emails.
  const pages = problems.reduce((sum, { count, kind }) => (kind === "PAGE" ? sum + count : sum), 0);
  const body = [
    ...(pages ? [`A page didn’t work, ${times(pages)}.`] : []),
    ...shortList(problems.flatMap(({ count, kind, place }) => (kind === "PAGE" ? [] : [`${whatHappened[kind]} (${place}), ${times(count)}.`]))),
    "We send this at most once an hour. If one of these goes on, you hear about it again after a day."
  ];

  return render({ recipientName, heading, body, label: "See what went wrong", url: problemsUrl });
}

export function renderDatabaseAwayEmail({ recipientName, shopUrl, since }: Job<"database-away"> & { shopUrl: string }): EmailTemplate {
  const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" }).format(new Date(since));
  const body = [
    `The shop hasn’t reached its database since ${time} (UTC), so nobody can look around or buy.`,
    "We try again every minute, and most of the time it comes back by itself. If it doesn’t, look at the website of the company that keeps the database, or ask whoever looks after it."
  ];

  return render({ recipientName, heading: "The shop can’t reach its database", body, label: "Look at the shop", url: shopUrl });
}

function render({ body, heading, label, recipientName, url }: { body: string[]; heading: string; label: string; recipientName: string; url: string }): EmailTemplate {
  const name = recipientName.trim() || "there";

  return {
    subject: heading,
    text: buildText(name, heading, body, label, url),
    html: emailLayout({ preheader: body[0], heading, greeting: `Hi ${name},`, body, actionLabel: label, actionUrl: url, reason: REASON })
  };
}

const shortList = (lines: string[]) => (lines.length > MOST_LINES ? [...lines.slice(0, MOST_LINES), `And ${lines.length - MOST_LINES} more.`] : lines);
