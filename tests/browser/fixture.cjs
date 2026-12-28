// All services and identities in this suite belong to the disposable local database.
const { randomUUID } = require("node:crypto");
const api = "http://127.0.0.1:15131/api";
const web = "http://127.0.0.1:15130";
const database = "postgresql://postgres:local_day13_fixture@127.0.0.1:15438/marketotest?sslmode=disable";
const webhookSecret = "whsec_local_browser_fixture";
const accessSecret = "browser-local-access-only";
const webServerKey = "browser-local-web-server-key-only";

// The parts of Stripe that decide what a payment page asks for: every line together, minus the coupon.
const amountsOff = new Map();
const coupons = {
  async create({ amount_off, currency, name }) {
    if (!Number.isInteger(amount_off) || amount_off < 1 || !currency || name.length > 40) throw new Error("Stripe refuses this coupon.");
    const id = "coupon_" + randomUUID();
    amountsOff.set(id, amount_off);
    return { id };
  }
};
const totalOf = ({ discounts = [], line_items = [] }) =>
  line_items.reduce((total, { price_data, quantity }) => total + price_data.unit_amount * quantity, 0) -
  discounts.reduce((total, { coupon }) => total + amountsOff.get(coupon), 0);
module.exports = { api, web, database, webhookSecret, accessSecret, webServerKey, coupons, totalOf };
