const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const site = require("../website/server.cjs");
const { openStore } = require("../website/store.cjs");
const { privateKey: key, publicKey } = crypto.generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
});
const secret = "mock",
  webhookSecret = "hook",
  adminToken = "a-long-admin-token-for-tests",
  device = "a1".repeat(12),
  day = 86400;
const hmac = (s, text) =>
  crypto.createHmac("sha256", s).update(text).digest("hex");
function genuine(code, id, mode = "test") {
  const [plan, expires, sig] = code.split(".");
  return crypto.verify(
    "sha256",
    Buffer.from(["InviteAll", mode, "v2", id, plan, expires].join(":")),
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(sig, "base64"),
  );
}
async function run() {
  // Unsafe configurations refuse to start.
  const live = {
    mode: "live",
    id: "rzp_live_1",
    secret,
    webhookSecret,
    key,
    origin: "https://pay.example.com",
  };
  assert.doesNotThrow(() => site(live));
  for (const diff of [
    { id: "rzp_test_1" },
    { mode: "test" },
    { origin: undefined },
    { origin: "http://pay.example.com" },
    { origin: "https://pay.example.com/" },
    { webhookSecret: undefined },
    { adminToken: "short" },
  ])
    assert.throws(() => site({ ...live, ...diff }), JSON.stringify(diff));

  const payments = {};
  let count = 0;
  const store = openStore({ key, mode: "test" });
  const server = site({
    id: "rzp_test_123",
    secret,
    webhookSecret,
    adminToken,
    key,
    store,
    request: async (endpoint, data) => {
      if (endpoint === "orders") {
        assert.deepEqual(Object.keys(data).sort(), [
          "amount",
          "currency",
          "receipt",
        ]);
        return { id: "order_" + ++count, ...data };
      }
      const [, order] = /^orders\/(.+)\/payments$/.exec(endpoint) || [];
      if (order)
        return {
          items: Object.values(payments).filter((p) => p.order_id === order),
        };
      return payments[endpoint.replace("payments/", "")];
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = "http://127.0.0.1:" + server.address().port;
    const post = async (route, data, headers = {}) => {
      const r = await fetch(origin + route, {
        method: "POST",
        headers: { origin, "Content-Type": "application/json", ...headers },
        body: typeof data === "string" ? data : JSON.stringify(data),
      });
      return { status: r.status, ...(await r.json()) };
    };
    const hook = (payment, sign = webhookSecret) => {
      const raw = JSON.stringify({ payload: { payment: { entity: payment } } });
      return post("/webhook", raw, {
        origin: "",
        "x-razorpay-signature": hmac(sign, raw),
      });
    };
    const buy = async (plan, extra = {}) => {
      const order = await post("/order", { device, plan, ...extra });
      const pid = "pay_" + count;
      payments[pid] = {
        id: pid,
        order_id: order.order_id,
        amount: order.amount,
        currency: "INR",
        status: "captured",
        amount_refunded: 0,
      };
      return {
        order,
        pid,
        receipt: {
          token: order.token,
          razorpay_order_id: order.order_id,
          razorpay_payment_id: pid,
          razorpay_signature: hmac(secret, order.order_id + "|" + pid),
        },
      };
    };

    assert.equal((await post("/order", { device: "bad", plan: "pass" })).status, 400);
    for (const plan of ["free", "toString", undefined])
      assert.equal((await post("/order", { device, plan })).status, 400);
    assert.equal((await post("/order", "null")).status, 400);
    assert.equal(
      (await post("/order", { device, plan: "pass" }, { origin: "https://evil.test" })).status,
      403,
    );

    // The browser cannot choose its own price.
    const a = await buy("pass", { amount: 1, days: 3650 });
    assert.equal(a.order.amount, 19900);
    assert.equal((await buy("lifetime")).order.amount, 49900);
    assert.equal(
      (await post("/verify", { ...a.receipt, razorpay_signature: "0".repeat(64) })).status,
      403,
    );
    assert.equal(
      (await post("/verify", { ...a.receipt, razorpay_order_id: "order_2" })).status,
      400,
    );
    for (const diff of [
      { status: "authorized" },
      { amount: 1 },
      { currency: "USD" },
      { amount_refunded: 100 },
      { order_id: "order_2" },
    ]) {
      const original = payments[a.pid];
      payments[a.pid] = { ...original, ...diff };
      assert.equal((await post("/verify", a.receipt)).status, 409);
      payments[a.pid] = original;
    }

    // Browser and webhook racing produce one activation, not two.
    const [first] = await Promise.all([
      post("/verify", a.receipt),
      hook(payments[a.pid]),
      hook(payments[a.pid]),
    ]);
    assert.equal(first.status, 200);
    assert.ok(genuine(first.code, device));
    assert.ok(!genuine(first.code, device, "live"));
    assert.ok(!genuine(first.code, "b".repeat(24)));
    assert.equal(store.list(a.pid).length, 1);
    const now = Date.now() / 1000;
    assert.ok(Math.abs(first.expires - now - 90 * day) < 60);

    // A second pass extends the first.
    const b = await buy("pass");
    assert.equal((await post("/verify", b.receipt)).expires, first.expires + 90 * day);

    // Closed tab: recovered by token, with or without the webhook.
    const c = await buy("lifetime");
    const recovered = await post("/status", { token: c.order.token });
    assert.equal(recovered.expires, 0);
    assert.ok(genuine(recovered.code, device));
    const d = await buy("lifetime");
    payments[d.pid].status = "failed";
    assert.equal((await post("/status", { token: d.order.token })).status, 202);
    assert.equal((await post("/status", { token: "guess" })).status, 400);

    // Webhooks need Razorpay's signature. Refunded codes are not shown again.
    assert.equal((await hook(payments[c.pid], "wrong")).status, 403);
    payments[c.pid] = { ...payments[c.pid], status: "refunded", amount_refunded: 49900 };
    assert.equal((await hook(payments[c.pid])).status, 200);
    assert.equal((await post("/status", { token: c.order.token })).status, 409);
    payments.pay_other = { id: "pay_other", order_id: "order_other" };
    assert.equal((await hook(payments.pay_other)).status, 200);
    // A refund event that carries only the refund itself.
    payments[a.pid] = { ...payments[a.pid], status: "refunded", amount_refunded: 19900 };
    const raw = JSON.stringify({ payload: { refund: { entity: { payment_id: a.pid } } } });
    const signature = { "x-razorpay-signature": hmac(webhookSecret, raw) };
    assert.equal((await post("/webhook", raw, signature)).status, 200);
    assert.equal(store.list(a.pid)[0].refunded, 1);

    // Manual activation.
    const auth = { authorization: "Bearer " + adminToken };
    const grant = { device: "c3".repeat(12), plan: "pass", days: 30, note: "Hana" };
    assert.equal((await post("/admin/grant", grant)).status, 401);
    assert.equal(
      (await post("/admin/grant", grant, { authorization: "Bearer nope" })).status,
      401,
    );
    const manual = await post("/admin/grant", grant, auth);
    assert.ok(genuine(manual.grant.code, grant.device));
    assert.ok(Math.abs(manual.grant.expires - now - 30 * day) < 60);
    for (const bad of [{ device: "x" }, { plan: "gold" }, { days: 0 }, { days: 1.5 }, { days: "9" }])
      assert.equal((await post("/admin/grant", { ...grant, ...bad }, auth)).status, 400);
    assert.equal((await post("/admin/list", { search: "hana" }, auth)).grants.length, 1);
    assert.equal((await post("/admin/list", {})).status, 401);
    for (const page of ["/admin", "/?utm_source=instagram"])
      assert.match(await (await fetch(origin + page)).text(), /<!doctype html>/);
    console.log("Checkout, webhook, recovery, refund and activation checks passed");
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
