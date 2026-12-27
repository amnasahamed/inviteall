const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const site = require("../website/server.cjs");
const { openStore } = require("../website/store.cjs");
const { google } = require("../website/google.cjs");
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
const signIn = { googleId: "g", googleSecret: "gs" };
// The cookie Google sign-in leaves behind.
const session = (account) =>
  google({ id: "g", secret: "gs", origin: () => "http://127.0.0.1" }).session(account)[0].split(";")[0];
function genuine(code, id, mode = "test") {
  const [plan, expires, sig] = code.split(".");
  return crypto.verify(
    "sha256",
    Buffer.from(["InviteAll", mode, "v2", id, plan, expires].join(":")),
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(sig, "base64"),
  );
}
// Google sign-in, with Google's token endpoint replaced.
async function accounts() {
  const people = {},
    payments = {};
  let count = 0,
    nonce;
  const store = openStore({ key, mode: "test" });
  assert.throws(() => site({ key, store, googleId: "g" }));
  const server = site({
    id: "rzp_test_123",
    secret,
    adminToken,
    key,
    store,
    googleId: "g",
    googleSecret: "gs",
    exchange: async (code) =>
      "h." +
      Buffer.from(
        JSON.stringify({
          iss: "https://accounts.google.com",
          aud: "g",
          exp: Date.now() / 1000 + 60,
          nonce,
          email_verified: true,
          ...people[code],
        }),
      ).toString("base64url") +
      ".s",
    request: async (endpoint, data) =>
      data ? { id: "order_g" + ++count, ...data } : payments[endpoint.split("/")[1]],
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = "http://127.0.0.1:" + server.address().port;
    const get = (route, cookie = "") =>
      fetch(origin + route, { redirect: "manual", headers: { cookie } });
    const post = async (route, data, cookie = "", headers = {}) => {
      const r = await fetch(origin + route, {
        method: "POST",
        headers: { origin, cookie, "Content-Type": "application/json", ...headers },
        body: JSON.stringify(data),
      });
      return { status: r.status, ...(await r.json()) };
    };
    const jar = (r) =>
      r.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");
    async function signIn(who, start = "/signin", tamper = {}) {
      const begin = await get(start);
      const url = new URL(begin.headers.get("location"));
      assert.equal(url.origin, "https://accounts.google.com");
      nonce = tamper.nonce || url.searchParams.get("nonce");
      const end = await get(
        "/auth/callback?code=" + who + "&state=" + (tamper.state || url.searchParams.get("state")),
        tamper.cookie ?? jar(begin),
      );
      return { to: end.headers.get("location"), cookie: jar(end) };
    }
    people.hana = { sub: "1", email: "Hana@Example.com" };
    const phone = (n) => String(n).padStart(24, "0");
    const connect = "/connect?device=" + phone(1);

    // Bad sign-ins get no session, and never fall through to the checkout.
    for (const [who, start, tamper, to] of [
      ["hana", connect, { state: "x" }, "/account?error=signin"],
      ["hana", connect, { cookie: "" }, "/account?error=signin"],
      ["hana", connect, { nonce: "x" }, "/connected?device=" + phone(1) + "&error=signin"],
      ["hana", "/signin", { nonce: "x" }, "/?error=signin"],
    ]) {
      const r = await signIn(who, start, tamper);
      assert.deepEqual(r, { to, cookie: "" });
    }
    for (const diff of [
      { aud: "other" },
      { iss: "https://evil.test" },
      { exp: 1 },
      { email_verified: false },
      { sub: undefined },
    ]) {
      people.bad = { ...people.hana, ...diff };
      assert.equal((await signIn("bad")).cookie, "", JSON.stringify(diff));
    }
    assert.equal((await get("/connect?device=bad")).status, 400);
    assert.notEqual((await get("//")).status, 200);

    assert.equal((await get(connect+"&ios=1")).headers.get("location"), "/connected?device="+phone(1)+"&ios=1");
    const ios = await signIn("hana", connect+"&ios=1&switch=1");
    assert.equal(ios.to, "/connected?device="+phone(1)+"&ios=1");
    assert.equal((await post("/activate", { device: phone(1) }, ios.cookie)).error, "none");
    const hana = await signIn("hana", connect);
    assert.equal(hana.to, "/connected?device=" + phone(1));
    assert.equal((await post("/activate", { device: phone(1) })).status, 401);
    assert.equal((await post("/activate", { device: phone(1) }, hana.cookie + "x")).status, 401);
    assert.equal((await post("/activate", { device: phone(1) }, hana.cookie)).error, "none");

    // Buy on the website, then use the plan on up to three phones.
    assert.equal((await post("/order", { plan: "pass" })).status, 401);
    const order = await post("/order", { plan: "pass", device: phone(9) }, hana.cookie);
    payments.pay_g1 = {
      id: "pay_g1",
      order_id: order.order_id,
      amount: 19900,
      currency: "INR",
      status: "captured",
      amount_refunded: 0,
    };
    const paid = await post("/verify", {
      token: order.token,
      razorpay_order_id: order.order_id,
      razorpay_payment_id: "pay_g1",
      razorpay_signature: hmac(secret, order.order_id + "|pay_g1"),
    });
    assert.equal(paid.account, "hana@example.com");
    assert.equal(paid.code, undefined);
    for (const n of [1, 2, 3, 1]) {
      const r = await post("/activate", { device: phone(n) }, hana.cookie);
      assert.equal(r.expires, paid.expires, "restoring never extends a pass");
      assert.ok(genuine(r.code, phone(n)));
    }
    assert.equal((await post("/activate", { device: phone(4) }, hana.cookie)).error, "limit");
    const auth = { authorization: "Bearer " + adminToken };
    await post("/admin/reset-phones", { account: "hana@example.com" }, "", auth);
    assert.equal((await post("/activate", { device: phone(4) }, hana.cookie)).status, 200);

    // Changing the address keeps the account. Reusing it does not steal it.
    people.moved = { sub: "1", email: "new@example.com" };
    assert.equal((await post("/activate", { device: phone(4) }, (await signIn("moved")).cookie)).status, 200);
    people.thief = { sub: "2", email: "hana@example.com" };
    assert.equal((await signIn("thief")).cookie, "");

    // Activated by email before the person ever signed in.
    const grant = { account: " Ali@example.com", plan: "lifetime" };
    assert.equal((await post("/admin/grant", grant, "", auth)).grant.code, "");
    assert.equal((await post("/admin/grant", { ...grant, device: phone(5) }, "", auth)).status, 400);
    assert.equal((await post("/admin/grant", { ...grant, account: "bad@" }, "", auth)).status, 400);
    people.ali = { sub: "3", email: "ali@example.com" };
    const ali = await signIn("ali");
    assert.equal((await post("/activate", { device: phone(5) }, ali.cookie)).plan, "lifetime");
    assert.equal((await post("/order", { plan: "pass" }, ali.cookie)).status, 409);

    // Already signed in after paying: no second trip to Google, unless asked.
    assert.equal((await get(connect, hana.cookie)).headers.get("location"), "/connected?device=" + phone(1));
    assert.match((await get(connect + "&switch=1", hana.cookie)).headers.get("location"), /^https:\/\/accounts\.google\.com/);
    // Reloading the paid page finds the order again.
    const again = await post("/status", { token: order.token });
    assert.equal(again.status, 200);
    assert.equal(again.account, "hana@example.com");

    // A refunded plan is not restored.
    store.refund("pay_g1");
    assert.equal((await post("/activate", { device: phone(4) }, hana.cookie)).error, "none");

    // Deleting removes the person and keeps the payment record.
    assert.equal((await post("/account/delete", {}, hana.cookie)).status, 200);
    assert.equal(store.list("hana@example.com").length, 0);
    assert.equal(store.list("pay_g1").length, 1);

    // Store rules: the page the app opens never leads to a payment.
    for (const page of ["/account", "/connected"]) {
      const html = (await (await get(page)).text()).replace(/<!--[^]*?-->/g, "");
      assert.doesNotMatch(html, /₹|href="\/"|\bbuy\b|price|razorpay|checkout/i);
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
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
    { googleId: "g" },
    { googleSecret: "gs" },
  ])
    assert.throws(() => site({ ...live, ...diff }), JSON.stringify(diff));

  // Razorpay keys without Google sign-in: the page says opening soon.
  const closed = site({ id: "rzp_test_1", secret, key, adminToken });
  await new Promise((resolve) => closed.listen(0, "127.0.0.1", resolve));
  const at = "http://127.0.0.1:" + closed.address().port;
  assert.equal((await (await fetch(at + "/config")).json()).enabled, false);
  const refused = await fetch(at + "/order", {
    method: "POST",
    headers: { origin: at, "Content-Type": "application/json" },
    body: JSON.stringify({ device, plan: "pass" }),
  });
  assert.equal(refused.status, 403);
  closed.close();
  closed.closeAllConnections();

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
    ...signIn,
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
    const buy = async (plan, extra = {}, who) => {
      const cookie = session(who || `buyer${count}@example.com`);
      const order = await post("/order", { plan, ...extra }, { cookie });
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

    // A phone ID is never enough to buy: that led to copying codes by hand.
    assert.equal((await post("/order", { device, plan: "pass" })).status, 401);
    const cookie = session("hana@example.com");
    for (const plan of ["free", "toString", undefined])
      assert.equal((await post("/order", { plan }, { cookie })).status, 400);
    assert.equal((await post("/order", "null", { cookie })).status, 400);
    assert.equal(
      (await post("/order", { plan: "pass" }, { cookie, origin: "https://evil.test" })).status,
      403,
    );

    // The browser cannot choose its own price.
    const a = await buy("pass", { amount: 1, days: 3650 }, "hana@example.com");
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
    const { code } = await post("/activate", { device }, { cookie });
    assert.ok(genuine(code, device));
    assert.ok(!genuine(code, device, "live"));
    assert.ok(!genuine(code, "b".repeat(24)));
    assert.equal(store.list(a.pid).length, 1);
    const now = Date.now() / 1000;
    assert.ok(Math.abs(first.expires - now - 90 * day) < 60);

    // A second pass extends the first.
    const b = await buy("pass", {}, "hana@example.com");
    assert.equal((await post("/verify", b.receipt)).expires, first.expires + 90 * day);

    // Closed tab: recovered by token, with or without the webhook.
    const c = await buy("lifetime");
    const recovered = await post("/status", { token: c.order.token });
    assert.equal(recovered.expires, 0);
    assert.match(recovered.account, /^buyer/);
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
    const checkout = await (await fetch(origin + "/")).text();
    assert.doesNotMatch(checkout, /installation id|activation code|copy/i);
    for (const page of ["/admin", "/?utm_source=instagram"])
      assert.match(await (await fetch(origin + page)).text(), /<!doctype html>/);
    console.log("Checkout, Google accounts, webhook, recovery, refund and activation checks passed");
    await accounts();
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
// Local prices: each order keeps the currency it was sold in.
async function abroad() {
  const payments = {};
  let count = 0;
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");
  // A database from before local prices, with one rupee order in it.
  db.exec(`CREATE TABLE orders (token TEXT PRIMARY KEY, order_id TEXT UNIQUE NOT NULL, mode TEXT NOT NULL,
    device TEXT NOT NULL, plan TEXT NOT NULL, amount INTEGER NOT NULL, created_at INTEGER NOT NULL);
    INSERT INTO orders VALUES ('old', 'order_old', 'test', '${device}', 'pass', 19900, 1)`);
  const store = openStore({ key, mode: "test", db });
  assert.equal(store.orderByToken("old").currency, "INR");
  const server = site({
    id: "rzp_test_123", secret, key, store, regional: true, ...signIn,
    request: async (endpoint, data) =>
      data ? { id: "order_r" + ++count, ...data } : payments[endpoint.split("/")[1]],
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = "http://127.0.0.1:" + server.address().port;
    const from = (country) => (country ? { "cf-ipcountry": country } : {});
    const post = async (route, data, country) => {
      const r = await fetch(origin + route, {
        method: "POST",
        headers: { origin, "Content-Type": "application/json", cookie: session("abroad@example.com"), ...from(country) },
        body: JSON.stringify(data),
      });
      return { status: r.status, ...(await r.json()) };
    };
    for (const [country, amount, currency] of [
      ["IN", 19900, "INR"], ["AE", 2499, "AED"], ["KW", 1990, "KWD"], ["US", 999, "USD"],
      ["XX", 999, "USD"], ["T1", 999, "USD"], ["constructor", 999, "USD"], [undefined, 999, "USD"],
    ]) {
      const shown = (await (await fetch(origin + "/config", { headers: from(country) })).json()).plans.pass;
      // Whatever the page sends, the server sets the price.
      const order = await post("/order", { plan: "pass", amount: 1, currency: "INR", country: "IN" }, country);
      for (const p of [shown, order]) assert.deepEqual([p.amount, p.currency], [amount, currency], country);
    }
    const verify = (order, payment) => {
      const id = "pay_" + order.order_id.slice(6);
      payments[id] = { id, order_id: order.order_id, status: "captured", amount_refunded: 0, ...payment };
      return post("/verify", {
        token: order.token, razorpay_order_id: order.order_id, razorpay_payment_id: id,
        razorpay_signature: hmac(secret, order.order_id + "|" + id),
      });
    };
    const order = await post("/order", { plan: "pass" }, "AE");
    assert.equal((await verify(order, { amount: 2499, currency: "INR" })).status, 409);
    assert.equal((await verify(order, { amount: 2499, currency: "AED" })).status, 200);
    assert.equal((await verify({ token: "old", order_id: "order_old" }, { amount: 19900, currency: "INR" })).status, 200);
    console.log("Local price checks passed");
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
// Razorpay is down when a buyer activates. What we already know must still work.
async function outage() {
  const mode = "live", origin = "https://pay.example.com", account = "hana@example.com";
  const store = openStore({ key, mode });
  const order = (id, plan) => store.addOrder({ token: id, orderId: id, account, plan, amount: 1, currency: "INR" });
  let answer = () => { throw Error("fetch failed"); };
  const server = site({
    id: "rzp_live_1", secret, webhookSecret, key, mode, origin, store, adminToken, ...signIn,
    request: async (endpoint) => answer(endpoint),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  // fetch cannot send another Host header.
  const send = (path, data) => new Promise((resolve, reject) => {
    const cookie = google({ id: "g", secret: "gs", origin: () => origin }).session(account)[0].split(";")[0];
    const req = require("node:http").request({
      port: server.address().port, path, method: data ? "POST" : "GET", agent: false,
      headers: { host: "pay.example.com", origin, "content-type": "application/json", cookie },
    }, async (res) => {
      let body = "";
      for await (const part of res) body += part;
      resolve({ status: res.statusCode, headers: res.headers, body });
    });
    req.on("error", reject).end(data && JSON.stringify(data));
  });
  const activate = async () => {
    const { status, body } = await send("/activate", { device });
    return { status, ...JSON.parse(body) };
  };
  const logged = console.error;
  console.error = () => {};
  try {
    // Paid, but we have not heard yet: say so instead of "no plan".
    order("order_1", "pass");
    assert.deepEqual(await activate(), { status: 503, error: "busy" });
    store.grant({ account, plan: "pass", source: "payment", orderId: "order_1", paymentId: "pay_1" });
    for (const status of [undefined, 429, 500, 503]) {
      answer = () => { throw Object.assign(Error("Razorpay"), { status }); };
      const active = await activate();
      assert.equal(active.plan, "pass", String(status));
      assert.ok(genuine(active.code, device, mode));
    }
    // A refund we were told about still counts, and a payment Razorpay
    // does not recognise is not an outage.
    answer = () => { throw Object.assign(Error("Razorpay 400"), { status: 400 }); };
    assert.equal((await activate()).status, 502);
    answer = () => ({ id: "pay_1", order_id: "order_other", status: "captured", amount: 1, amount_refunded: 0 });
    assert.equal((await activate()).status, 502);
    answer = () => { throw Error("fetch failed"); };
    store.refund("pay_1");
    assert.equal((await activate()).error, "none");

    for (const page of ["/", "/admin", "/connected", "/private"]) {
      const { headers, body } = await send(page);
      const policy = headers["content-security-policy"];
      assert.match(headers["strict-transport-security"], /^max-age=\d{8}$/);
      assert.match(policy, /default-src 'none'.*base-uri 'none'; frame-ancestors 'none'/);
      assert.doesNotMatch(policy.match(/script-src[^;]*/)[0], /unsafe/);
      const [, script] = body.match(/<script>([^]*?)<\/script>/);
      assert.ok(policy.includes(crypto.createHash("sha256").update(script).digest("base64")), page);
      // Only the checkout talks to Razorpay.
      assert.equal(policy.includes("razorpay"), page === "/", page);
    }
    console.log("Payment outage and page protection checks passed");
  } finally {
    console.error = logged;
    server.close();
    server.closeAllConnections();
    store.close();
  }
}
run().then(abroad).then(outage).catch((e) => {
  console.error(e);
  process.exit(1);
});
