import { renderDatabaseAwayEmail, renderProblemAlertEmail } from "./alert-templates";

const to = { to: "admin@example.invalid", recipientName: "Abeba" };
const problemsUrl = "https://shop.example.invalid/dashboard/admin/problems";

describe("emails for administrators", () => {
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
