const { randomUUID } = require("node:crypto");
const { api, web, database, webhookSecret, accessSecret, webServerKey, coupons, totalOf } = require("./fixture.cjs");
const Stripe = require("stripe");

// Keep Stripe's real signature verifier. Only the external session service is simulated.
const sessions = new Map();
class FixtureStripe extends Stripe {
  constructor(key) {
    super(key);
    this.checkout.sessions.create = async (params) => {
      const id = "cs_test_" + randomUUID();
      const session = { id, amount_total: totalOf(params), client_reference_id: params.client_reference_id, metadata: params.metadata,
        url: web + "/checkout/success?session_id=" + id, status: "complete", payment_status: "paid", payment_intent: "pi_" + id };
      sessions.set(id, session);
      return session;
    };
    this.checkout.sessions.retrieve = async (id) => {
      // Orders that a test puts in the database itself are paid with these.
      if (id.startsWith("cs_paid_")) return { id, payment_intent: "pi_" + id };
      if (!sessions.has(id)) throw new Error("Unknown fixture checkout session");
      return sessions.get(id);
    };
    this.checkout.sessions.expire = async (id) => Object.assign(sessions.get(id), { status: "expired" });
    this.coupons.create = coupons.create;
    // A bank refuses the first refund of a payment with "refused" in its name.
    const refunds = [];
    this.refunds.create = async ({ payment_intent, amount, metadata }) => {
      const isRefused = payment_intent.includes("refused") && !refunds.some((refund) => refund.payment_intent === payment_intent);
      const refund = { id: "re_" + randomUUID(), payment_intent, amount, metadata, status: isRefused ? "failed" : "succeeded" };
      refunds.push(refund);
      return refund;
    };
    this.refunds.list = async ({ payment_intent }) => ({ data: refunds.filter((refund) => refund.payment_intent === payment_intent) });
  }
}
require.cache[require.resolve("stripe")].exports = FixtureStripe;
// Photos aren't kept anywhere either. Each upload becomes one of the shop's own photos.
const realFetch = globalThis.fetch;
globalThis.fetch = async (address, options) => String(address).startsWith("https://api.cloudinary.com/")
  ? Response.json({ public_id: options.body.get("public_id"), secure_url: web + "/images/catalog-collection.webp", resource_type: "image", width: 1440, height: 960 })
  : realFetch(address, options);
// Every test shares one address, and a fast computer sends over 1000 requests a minute. tests/shared-limit.cjs checks the limit itself.
Object.assign(process.env, {
  RATE_LIMIT_MAX: "10000",
  NODE_ENV: "test", BIND_HOST: "127.0.0.1", PORT: new URL(api).port, FRONTEND_URL: web,
  CORS_ORIGIN: web, DATABASE_URL: database, REDIS_URL: "redis://127.0.0.1:16387",
  QUEUE_PREFIX: "marketobrowser", WEB_SERVER_KEY: webServerKey, JWT_ACCESS_SECRET: accessSecret, JWT_REFRESH_SECRET: "browser-local-refresh-only",
  STRIPE_SECRET_KEY: "sk_test_fixture", STRIPE_WEBHOOK_SECRET: webhookSecret,
  CLOUDINARY_CLOUD_NAME: "fixture", CLOUDINARY_API_KEY: "fixture", CLOUDINARY_API_SECRET: "fixture",
  GMAIL_USER: "", GMAIL_APP_PASSWORD: "", ADMIN_TOTP_SECRETS: JSON.stringify({ [process.env.MARKETO_E2E_ADMIN_ID]: process.env.MARKETO_E2E_ADMIN_KEY })
});
require("../../apps/api/dist/main.js");
