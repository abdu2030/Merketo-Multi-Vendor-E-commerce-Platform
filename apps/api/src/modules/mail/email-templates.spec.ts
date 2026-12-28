import {
  renderAccountClosedEmail,
  renderBackInStockEmail,
  renderChatEmail,
  renderEmailVerificationEmail,
  renderJoinedTeamEmail,
  renderNotificationEmail,
  renderOrderConfirmationEmail,
  renderOrderReturnEmail,
  renderPasswordResetEmail,
  renderPayoutAccountEmail,
  renderPayoutEmail,
  renderReviewNewsEmail,
  renderSellerDecisionEmail,
  renderSellerNewOrderEmail,
  renderSellerOrderReturnEmail,
  renderShippingUpdateEmail,
  renderSignInCodeEmail,
  renderStallOpenEmail,
  renderWelcomeEmail
} from "./email-templates";

describe("email templates", () => {
  it("renders a multipart welcome email with a marketplace link", () => {
    const email = renderWelcomeEmail({
      recipientName: "Amina",
      marketplaceUrl: "https://marketo.example"
    });

    expect(email.subject).toBe("Welcome to Velabro");
    expect(email.text).toContain("Hi Amina,");
    expect(email.text).toContain("https://marketo.example");
    expect(email.html).toContain("Explore Velabro");
    expect(email.html).toContain("https://marketo.example");
  });

  it("tells someone without an account that something is back", () => {
    const email = renderBackInStockEmail({
      recipientName: "",
      productTitle: "Speckled\r\nTumbler (Colour: Blue)",
      storeName: "Fern & Clay",
      productUrl: "https://marketo.example/products/speckled-tumbler"
    });

    expect(email.subject).toBe("Back in stock: Speckled Tumbler (Colour: Blue)");
    expect(email.text).toContain("Hi there,");
    expect(email.text).toContain("https://marketo.example/products/speckled-tumbler");
    expect(email.html).toContain("Fern &amp; Clay");
    expect(email.html).not.toContain("because you have a Velabro account");
  });

  it("tells a seller that shoppers can visit their stall", () => {
    const email = renderStallOpenEmail({ kind: "stall-open", to: "selam@example.invalid", recipientName: "Selam", storeName: "Fern & Clay", storeSlug: "fern-clay", stallUrl: "https://marketo.example/stalls/fern-clay" });

    expect(email.subject).toBe("Your stall is open");
    expect(email.text).toContain("Shoppers can visit Fern & Clay now");
    expect(email.text).toContain("See your stall: https://marketo.example/stalls/fern-clay");
    expect(email.html).toContain("Fern &amp; Clay");
  });

  it("tells a seller that their money goes somewhere else now, and what to do if they didn't ask for it", () => {
    const email = renderPayoutAccountEmail({
      kind: "payout-account",
      to: "selam@example.invalid",
      recipientName: "Selam",
      bank: "Bank <of> Test",
      ending: "5678",
      payoutsUrl: "https://marketo.example/dashboard/seller/payouts",
      resetUrl: "https://marketo.example/password-reset"
    });

    expect(email.subject).toBe("Your payout details have changed");
    expect(email.text).toContain("Bank <of> Test, to the account that ends in 5678.");
    expect(email.text).toContain("Choose a new password: https://marketo.example/password-reset");
    expect(email.html).toContain("Bank &lt;of&gt; Test");
  });

  it("tells a seller that their payout is on its way, or that it didn't get through", () => {
    const payout = {
      kind: "payout" as const, to: "selam@example.invalid", recipientName: "Selam", payoutId: "cpayout1", day: "2027-01-01", amountCents: 158400, currency: "USD",
      bank: "Telebirr", ending: "5678", payoutsUrl: "https://marketo.example/dashboard/seller/payouts"
    };
    const sent = renderPayoutEmail({ ...payout, news: "SENT", reference: "FT-42" });
    const failed = renderPayoutEmail({ ...payout, news: "FAILED", reason: "The name on the account is another one." });

    expect(sent.subject).toBe("We sent you $1,584.00");
    expect(sent.text).toContain("Your payout of Friday 1 January is on its way to Telebirr, to the account that ends in 5678.\nThe reference is FT-42.");
    expect(sent.text).toContain("See what is in it: https://marketo.example/dashboard/seller/payouts/cpayout1");
    expect(failed.subject).toBe("Your payout of $1,584.00 didn’t get through");
    expect(failed.text).toContain("Reason: The name on the account is another one.");
    expect(failed.text).toContain("Check your details: https://marketo.example/dashboard/seller/payouts\n");
  });

  it("escapes user-controlled notification content in HTML", () => {
    const email = renderNotificationEmail({
      recipientName: '<script>alert("name")</script>',
      title: "Review <approved>",
      message: "Great & ready",
      dashboardUrl: "https://marketo.example/dashboard"
    });

    expect(email.subject).toBe("Review <approved>");
    expect(email.text).toContain("Great & ready");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).toContain("Review &lt;approved&gt;");
    expect(email.html).toContain("Great &amp; ready");
  });

  it("renders short-lived reset and verification links", () => {
    const reset = renderPasswordResetEmail({
      recipientName: "Buyer One",
      resetUrl: "https://marketo.example/password-reset?token=abc",
      expiresInMinutes: 30
    });
    const verification = renderEmailVerificationEmail({
      recipientName: "Buyer One",
      verificationUrl: "https://marketo.example/verify-email?token=abc",
      expiresInHours: 24
    });

    expect(reset.subject).toBe("Reset your Velabro password");
    expect(reset.text).toContain("expires in 30 minutes");
    expect(reset.html).toContain("https://marketo.example/password-reset?token=abc");
    expect(verification.subject).toBe("Verify your Velabro email");
    expect(verification.text).toContain("expires in 24 hours");
    expect(verification.html).toContain("https://marketo.example/verify-email?token=abc");
  });

  it("renders each queued marketplace lifecycle template", () => {
    const sellerDecision = renderSellerDecisionEmail({
      recipientName: "Seller One",
      storeName: "Seller Store",
      decision: "rejected",
      reason: "Document needs renewal",
      sellerDashboardUrl: "https://marketo.example/dashboard/seller/status"
    });
    const orderConfirmation = renderOrderConfirmationEmail({
      recipientName: "Buyer One",
      orderNumber: "ORD-TEST",
      itemCount: 2,
      totalCents: 4000,
      currency: "USD",
      orderUrl: "https://marketo.example/dashboard/orders/order_1"
    });
    const sellerNewOrder = renderSellerNewOrderEmail({
      recipientName: "Seller One",
      storeName: "Seller Store",
      orderNumber: "ORD-TEST",
      itemCount: 2,
      totalCents: 4000,
      currency: "USD",
      orderUrl: "https://marketo.example/dashboard/seller/orders"
    });
    const shippingUpdate = renderShippingUpdateEmail({
      recipientName: "Buyer One",
      orderNumber: "ORD-TEST",
      items: ["1 × Seller Product"],
      status: "SHIPPED",
      trackingNumber: "TRACK123",
      orderUrl: "https://marketo.example/dashboard/orders/order_1"
    });

    expect(sellerDecision.text).toContain("Document needs renewal");
    expect(orderConfirmation.text).toContain("$40.00");
    expect(sellerNewOrder.subject).toContain("Seller Store");
    expect(shippingUpdate.text).toContain("TRACK123");
  });

  it("tells who brings a parcel, and links to the courier's page until it has arrived", () => {
    const update = { recipientName: "Buyer", orderNumber: "ORD-1", storeName: "Fern & Clay", items: ["2 × Mug (Colour: Blue)", "1 × Bowl"], courier: "Smith & Sons", trackingNumber: "JD1", trackingPage: "https://courier.example/?a=1&b=2", orderUrl: "https://marketo.example/order" };
    const sent = renderShippingUpdateEmail({ ...update, status: "SHIPPED" });

    expect(sent.subject).toBe("Your parcel from Fern & Clay is on the way");
    expect(sent.text).toContain("\nFern & Clay sent this:\n2 × Mug (Colour: Blue)\n1 × Bowl\nSmith & Sons, tracking number JD1\n\nView order: https://marketo.example/order\nTrack parcel: https://courier.example/?a=1&b=2\n");
    expect(sent.html).toContain("Smith &amp; Sons, tracking number JD1");
    expect(sent.html).toMatch(/<a href="https:\/\/courier\.example\/\?a=1&amp;b=2"[^>]*>Track parcel<\/a>/);
    const arrived = renderShippingUpdateEmail({ ...update, status: "DELIVERED" });
    expect(arrived.subject).toBe("Your parcel from Fern & Clay has arrived");
    expect(arrived.html).not.toMatch(/Track parcel|JD1/);
    expect(renderShippingUpdateEmail({ ...update, isCorrection: true, status: "SHIPPED" }).subject).toBe("New tracking details for order ORD-1");
    expect(renderShippingUpdateEmail({ ...update, status: "SHIPPED", trackingPage: "javascript:alert(1)" }).html).not.toContain("javascript:");
  });

  it("lists what was bought, with the options, and the total", () => {
    const order = { recipientName: "Buyer", orderNumber: "ORD-1", items: ["2 × Shoes (Colour: Blue, Size: 42)", "1 × Mug"], itemCount: 3, totalCents: 21400, currency: "usd", orderUrl: "https://marketo.example/order" };
    for (const email of [renderOrderConfirmationEmail(order), renderSellerNewOrderEmail({ ...order, storeName: "Fern" })]) {
      expect(email.text).toContain("\n2 × Shoes (Colour: Blue, Size: 42)\n1 × Mug\n3 items, $214.00\n");
      expect(email.html).toContain(">2 × Shoes (Colour: Blue, Size: 42)<");
      expect(email.html).toContain(">3 items, $214.00<");
    }
  });

  it("says what delivery cost, and when to expect or send the order", () => {
    const order = { recipientName: "Buyer", orderNumber: "ORD-1", items: ["1 × Mug"], itemCount: 1, deliveryCents: 600, totalCents: 3600, currency: "usd", orderUrl: "https://marketo.example/order" };

    expect(renderOrderConfirmationEmail({ ...order, days: ["Fern & Clay: arrives 28 to 30 December"] }).text)
      .toContain("\n1 × Mug\n1 item and $6.00 for delivery, $36.00\nFern & Clay: arrives 28 to 30 December\n");
    expect(renderSellerNewOrderEmail({ ...order, storeName: "Fern & Clay", days: ["Send it by 28 December."] }).text)
      .toContain("\n1 item and $6.00 for delivery, $36.00\nSend it by 28 December.\n");
  });

  it("says what a discount code took off", () => {
    const order = { recipientName: "Buyer", orderNumber: "ORD-1", itemCount: 1, deliveryCents: 600, discount: { cents: 300, code: "FERN10" }, totalCents: 3300, currency: "usd", orderUrl: "https://marketo.example/order" };

    for (const email of [renderOrderConfirmationEmail(order), renderSellerNewOrderEmail({ ...order, storeName: "Fern" })]) {
      expect(email.text).toContain("\n1 item and $6.00 for delivery, minus $3.00 with the code FERN10, $33.00\n");
    }
  });

  it("tells the stall what a buyer wants to return, and why", () => {
    const { subject, text } = renderSellerOrderReturnEmail({ kind: "seller-order-return", news: "ASKED", to: "seller@marketo.example", recipientName: "Seller", orderId: "order", orderNumber: "ORD-1", storeName: "Fern", stallPays: true,
      items: ["2 × Mug (Colour: Blue)"], why: "it’s damaged or doesn’t work", note: "A <b>crack</b>", returnsUrl: "https://marketo.example/returns" });

    expect(subject).toBe("Return for order ORD-1");
    expect(text).toContain("\nThe buyer wants to return this:\n2 × Mug (Colour: Blue)\nWhy: it’s damaged or doesn’t work.\nIn their words: A <b>crack</b>\nPlease answer within 3 days.");
    expect(text).toContain("\nAnswer the buyer: https://marketo.example/returns\n");
  });

  it("tells the stall that something never came, that it did after all, and that the buyer wants us to decide", () => {
    const textOf = (news: "ASKED" | "WITHDRAWN" | "HELP_ASKED", stillMissing?: string[]) => renderSellerOrderReturnEmail({ kind: "seller-order-return", news, to: "seller@marketo.example", recipientName: "Seller", orderId: "order", orderNumber: "ORD-1", storeName: "Fern",
      items: ["1 × Mug"], why: "it hasn’t arrived", note: "The courier lost it", isMissing: true, stillMissing, stallPays: true, returnsUrl: "https://marketo.example/returns" }).text;

    expect(textOf("ASKED")).toContain("\nThe buyer says that this never came:\n1 × Mug\nIn their words: The courier lost it\nPlease find out where it is, and answer within 3 days.");
    expect(textOf("WITHDRAWN")).toContain("\nThe buyer has this now:\n1 × Mug\nYou don’t have to do anything.");
    expect(textOf("WITHDRAWN", ["1 × Bowl"])).toContain("\nThe buyer has this now:\n1 × Mug\nThis hasn’t arrived yet, so the buyer still waits for it:\n1 × Bowl\n");
    expect(textOf("HELP_ASKED")).toContain("\nThe buyer doesn’t agree with what you answered about this:\n1 × Mug\nWe’re going to look at it, and read what you wrote to each other about this order.");
  });

  it("tells the stall what the marketplace decided", () => {
    const textOf = (news: "ACCEPTED" | "REFUSED" | "NO_MORE") => renderSellerOrderReturnEmail({ kind: "seller-order-return", news, to: "seller@marketo.example", recipientName: "Seller", orderId: "order", orderNumber: "ORD-1", storeName: "Fern",
      items: ["1 × Mug"], why: "it doesn’t fit", answer: "Bole Road 14", stallPays: false, returnsUrl: "https://marketo.example/returns" }).text;

    expect(textOf("ACCEPTED")).toContain("send this back to you:\n1 × Mug\nWhere they send it: Bole Road 14\nThe buyer pays the postage.\nWhen you have it, give the buyer their money back.\n");
    expect(textOf("REFUSED")).toContain("you don’t have to take this back:\n1 × Mug\nWhat we told the buyer: Bole Road 14\n");
    expect(textOf("NO_MORE")).toContain("you gave enough back for this:\n1 × Mug\n");
  });

  it("tells the buyer where to send it, who pays for that, and what they get back", () => {
    const answer = { kind: "order-return", by: "SELLER", news: "ACCEPTED", to: "buyer@marketo.example", recipientName: "Buyer", orderId: "order", orderNumber: "ORD-1", storeName: "Fern", items: ["1 × Mug"],
      answer: "Bole Road 14, Addis Ababa", stallPays: true, amountCents: 3690, currency: "usd", orderUrl: "https://marketo.example/order" } as const;
    const textOf = (changed: object) => renderOrderReturnEmail({ ...answer, items: [...answer.items], ...changed }).text;

    expect(textOf({})).toContain("\nFern takes this back:\n1 × Mug\nWhere to send it: Bole Road 14, Addis Ababa\nFern pays the postage.\nSend it within 14 days, and then say so on your order, so that they expect it. You get $36.90 back when the stall has it.");
    expect(textOf({ stallPays: false })).toContain("\nYou pay the postage.\n");
    expect(textOf({ news: "REFUSED", answer: "It was used" })).toContain("\nFern doesn’t take this back:\n1 × Mug\nReason: It was used\nIf you don’t agree, you can ask us");
    expect(textOf({ news: "REFUSED", by: "ADMIN" })).not.toContain("If you don’t agree");
    expect(textOf({ news: "REFUSED", answer: "The courier has it", isMissing: true })).toContain("\nFern doesn’t give you money back for this:\n1 × Mug\nReason: The courier has it\nIf you don’t agree");
    expect(textOf({ news: "REFUSED", by: "ADMIN", isMissing: true })).toContain("\nWe looked at it, and we don’t give you money back for this:\n");
    expect(textOf({ news: "NO_MORE", by: "ADMIN", answer: "It came back used" })).toContain("\nWe looked at your return, and you don’t get more money back for this:\n1 × Mug\nReason: It came back used\n");
  });

  it("tells whoever wrote a review what the stall said, or why it is gone", () => {
    const news = { kind: "review-news", news: "REPLIED", to: "buyer@marketo.example", recipientName: "Buyer", productTitle: "Mug\nBcc: x", storeName: "Fern", text: "Thank <b>you</b>", orderUrl: "https://marketo.example/order" } as const;
    const replied = renderReviewNewsEmail(news);

    expect(replied.subject).toBe("Fern replied to your review of Mug Bcc: x");
    expect(replied.text).toContain("\nFern replied to you\nYou reviewed Mug Bcc: x, and this is what they say:\nThank <b>you</b>\n\nSee your review: https://marketo.example/order\n");
    expect(replied.html).toContain("Thank &lt;b&gt;you&lt;/b&gt;");
    expect(replied.html).toContain("because you have a Velabro account");
    expect(renderReviewNewsEmail({ ...news, forVisitor: true }).html).toContain("because you bought something");
    expect(renderReviewNewsEmail({ ...news, news: "TAKEN_DOWN", text: "It names someone" }).text).toContain("can’t see your review of Mug Bcc: x any more.\nReason: It names someone\n");
  });

  it("brings a message with a link to answer it", () => {
    const job = { kind: "chat-message", to: "seller@marketo.example", recipientName: "Liya", chatId: "chat", forStall: true, from: "Sara K.", about: "Mug\nBcc: x", text: "Hello <b>you</b>\n\nIs it big?", chatUrl: "https://marketo.example/chat" } as const;
    const { html, subject, text } = renderChatEmail(job);

    expect(subject).toBe("Sara K. wrote to you about Mug Bcc: x");
    expect(text).toContain("\nHello <b>you</b>\nIs it big?\nPlease answer on Velabro.");
    expect(text).toContain("\nRead and answer: https://marketo.example/chat\n");
    expect(html).toContain("Hello &lt;b&gt;you&lt;/b&gt;</p>");
    expect(html).toContain("because you have a Velabro account");
    expect(renderChatEmail({ ...job, forVisitor: true }).html).toContain("because you bought something");

    const closed = renderChatEmail({ ...job, kind: "chat-closed", reason: "Asked for money elsewhere" });
    expect(closed.subject).toBe("We closed your conversation with Sara K. about Mug Bcc: x");
    expect(closed.text).toContain("\nReason: Asked for money elsewhere\n");
  });

  it("brings support staff their code, and says what to do when they didn't ask for one", () => {
    const { html, subject, text } = renderSignInCodeEmail({ kind: "sign-in-code", to: "meron@marketo.example", recipientName: "<b>Meron</b>", code: "012345", expiresInMinutes: 10, resetUrl: "https://marketo.example/password-reset" });

    // A code in the subject shows on a locked phone.
    expect(subject).toBe("Your code to sign in to Velabro");
    expect(text).toContain("Your code is 012345. It works once, for 10 minutes.");
    expect(text).toContain("Choose a new password: https://marketo.example/password-reset");
    expect(html).toContain("Hi &lt;b&gt;Meron&lt;/b&gt;,");
    expect(renderJoinedTeamEmail({ kind: "joined-team", to: "meron@marketo.example", recipientName: "Meron", signInUrl: "https://marketo.example/login" }).text).toContain("Each time you sign in, we email you a code");
  });

  it("says goodbye, and what to do when somebody else closed the account", () => {
    const { html, subject, text } = renderAccountClosedEmail({ kind: "account-closed", to: "hana@marketo.example", recipientName: "Hana", marketplaceUrl: "https://marketo.example" });

    expect(subject).toBe("Your Velabro account is closed");
    expect(text).toContain("If you didn’t do this, somebody else knows your password.");
    expect(html).toContain("because you had a Velabro account.");
  });

  it("tells the buyer what the tax was", () => {
    const order = { recipientName: "Buyer", orderNumber: "ORD-1", itemCount: 2, taxCents: 450, totalCents: 3450, currency: "usd", orderUrl: "https://marketo.example/order" };

    expect(renderOrderConfirmationEmail(order).text).toContain("\n2 items, plus $4.50 for tax, $34.50\n");
  });
});
