import { renderDatabaseAwayEmail, renderMoneyAlertEmail, renderProblemAlertEmail } from "./alert-templates";

const to = { to: "admin@example.invalid", recipientName: "Abeba" };
const workUrl = "https://shop.example.invalid/dashboard/admin?show=money";
const problemsUrl = "https://shop.example.invalid/dashboard/admin/problems";

describe("emails for administrators", () => {
  it("says which money doesn't get to a buyer, and why", () => {
    const refused = { amountCents: 2000, currency: "USD", orderNumber: "VB-7", isRefused: true };
    const email = renderMoneyAlertEmail({ ...to, kind: "money-alert", stuck: [refused], unpaid: [], workUrl });

    expect(email.subject).toBe("A refund of $20.00 needs you");
    expect(email.text).toContain("$20.00 for order VB-7: their bank refused the refund.");
    expect(email.text).toContain(`See what to do: ${workUrl}`);
    expect(email.html).toContain("because you are an administrator");

    const both = renderMoneyAlertEmail({ ...to, kind: "money-alert", stuck: [refused, { amountCents: 500, currency: "USD", isRefused: false }], unpaid: [{ amountCents: 4200, currency: "USD" }], workUrl });
    expect(both.subject).toBe("2 refunds need you");
    expect(both.text).toContain("$5.00 for someone who paid, and whose order we couldn’t make: Stripe hasn’t taken the refund, and we asked a few times.");
    expect(both.text).toContain("Also, a payment of $42.00 didn’t arrive.");
  });

  it("says that a payment didn't arrive, and that there is nothing to do", () => {
    const { subject, text } = renderMoneyAlertEmail({ ...to, kind: "money-alert", stuck: [], unpaid: [{ amountCents: 4200, currency: "USD" }], workUrl });

    expect(subject).toBe("A payment of $42.00 didn’t arrive");
    expect(text).toContain("you don’t have to do anything");
    expect(text).not.toContain("The buyer doesn’t get this money");
  });

  it("says what went wrong in plain words, and only the first ten", () => {
    const one = { kind: "REQUEST", place: "POST /api/checkout/sessions", count: 3 } as const;
    const { subject, text } = renderProblemAlertEmail({ ...to, kind: "problem-alert", problems: [one], problemsUrl });

    expect(subject).toBe("Something went wrong in the shop");
    expect(text).toContain("We couldn’t do what someone asked (POST /api/checkout/sessions), 3 times.");

    const many = renderProblemAlertEmail({ ...to, kind: "problem-alert", problems: Array.from({ length: 13 }, () => ({ ...one, count: 1 })), problemsUrl });
    expect(many.subject).toBe("13 things went wrong in the shop");
    expect(many.text.match(/, once\./g)).toHaveLength(10);
    expect(many.text).toContain("And 3 more.");
  });

  it("doesn't repeat what someone says about a page, because anyone can", () => {
    const page = { kind: "PAGE", place: "/call-us-now", count: 2 } as const;
    const { html, subject, text } = renderProblemAlertEmail({ ...to, kind: "problem-alert", problems: [page, { ...page, place: "/win-a-prize" }], problemsUrl });

    expect(subject).toBe("2 things went wrong in the shop");
    expect(text).toContain("A page didn’t work, 4 times.");
    expect(html + text).not.toMatch(/call-us|win-a/);
  });

  it("says since when the shop can't reach its database", () => {
    const { text } = renderDatabaseAwayEmail({ ...to, kind: "database-away", since: "2026-12-28T14:05:00.000Z", shopUrl: "https://shop.example.invalid" });

    expect(text).toContain("since 28 December 2026 at 14:05 (UTC)");
  });
});
