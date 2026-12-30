const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { plans, currency } = require("./plans.cjs");
const prices = require("./prices.json"),
  currencies = require("./currencies.json");
const { openStore, validDevice } = require("./store.cjs");
const { google, same } = require("./google.cjs");
const assets = {
  "/": "index.html",
  "/admin": "admin.html",
  "/connected": "connected.html",
  "/private": "private.html",
  "/account": "connected.html",
  "/plans.css": "plans.css",
  "/regular.woff2": "../web/fonts/nunito-latin-400-normal.woff2",
  "/italic.woff2": "../public/inviteall/italic.woff2",
  "/seal.webp": "../public/inviteall/seal.webp",
  "/letter.webp": "../public/inviteall/letter.webp",
  "/engraving.svg": "../web/art/engraving.svg",
  "/wax.svg": "../web/art/wax.svg",
  "/site.css": "site.css",
  "/icon.png": "../web/art/icon.png",
  "/logo.svg": "../web/art/Signature.svg",
  "/sans.woff2": "../web/fonts/nunito-latin-700-normal.woff2",
  "/serif.woff2": "../web/fonts/cormorant-garamond-latin-600-normal.woff2",
};
const types = {
  html: "text/html; charset=utf-8",
  css: "text/css",
  svg: "image/svg+xml",
  png: "image/png",
  webp: "image/webp",
  woff2: "font/woff2",
};
// Scripts run only from our own pages, matched by hash, and from Razorpay on the
// checkout. Bank pages open in frames under it, so frames can be any https site.
function contentPolicy(page, html) {
  const scripts = [...String(html).matchAll(/<script>([^]*?)<\/script>/g)].map(
      ([, code]) => `'sha256-${crypto.createHash("sha256").update(code).digest("base64")}'`,
    ),
    razorpay = page === "/" ? " https://*.razorpay.com" : "";
  return [
    "default-src 'none'",
    `script-src ${scripts.join(" ")}${razorpay}`,
    "style-src 'self' 'unsafe-inline'" + razorpay,
    "font-src 'self'" + razorpay,
    "img-src 'self' data:" + razorpay,
    "connect-src 'self'" + razorpay,
    razorpay ? "frame-src https:" : "frame-src 'none'",
    "form-action 'self'" + razorpay,
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}
const hmac = (secret, text) =>
  crypto.createHmac("sha256", secret).update(text).digest("hex");
function server({
  id,
  secret,
  webhookSecret,
  adminToken,
  adminEmail = "",
  googleId,
  googleSecret,
  iphone = false,
  regional = false,
  read = (name) => fs.readFileSync(path.join(__dirname, name)),
  exchange,
  origin: publicOrigin,
  key,
  mode = "test",
  file,
  store = openStore({ file, key, mode }),
  request = async (endpoint, data) => {
    const res = await fetch("https://api.razorpay.com/v1/" + endpoint, {
      method: data ? "POST" : "GET",
      headers: {
        Authorization:
          "Basic " + Buffer.from(id + ":" + secret).toString("base64"),
        "Content-Type": "application/json",
      },
      body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw Object.assign(Error("Razorpay " + res.status), { status: res.status });
    return res.json();
  },
}) {
  // A test payment must never produce a code that a store build accepts.
  if (id && !new RegExp(`^rzp_${mode}_[a-zA-Z0-9]+$`).test(id))
    throw Error(`PLAN_MODE is ${mode} but the Razorpay key is not.`);
  if (publicOrigin && new URL(publicOrigin).origin !== publicOrigin)
    throw Error("PUBLIC_ORIGIN must look like https://pay.example.com");
  if (mode === "live" && !publicOrigin?.startsWith("https://"))
    throw Error("Live mode needs an https PUBLIC_ORIGIN.");
  if (mode === "live" && id && !webhookSecret)
    throw Error("Live payments need RAZORPAY_WEBHOOK_SECRET.");
  if (adminToken && adminToken.length < 24)
    throw Error("ADMIN_TOKEN must have at least 24 characters.");
  if (!!googleId !== !!googleSecret)
    throw Error("Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
  let origin = publicOrigin || "";
  const accounts =
    googleId && key
      ? google({ id: googleId, secret: googleSecret, exchange, origin: () => origin })
      : null;
  const passkeys = require("./passkeys.cjs")(store);
  // Without sign-in a buyer would have to copy codes by hand, so nothing is sold.
  const enabled = !!(id && secret && accounts),
    owner = adminEmail.toLowerCase().trim(),
    admin = owner ? !!accounts : !!(adminToken && key);
  // The admin session is independent of customer checkout and passkey sessions.
  const secure = origin.startsWith("https:");
  const adminName = secure ? "__Host-InviteAllAdmin" : "InviteAllAdmin";
  const sessionTTL = 1800;
  const adminCookie = (value, age) =>
    adminName + "=" + value + "; Path=/; Max-Age=" + age +
    "; HttpOnly; SameSite=Strict" + (secure ? "; Secure" : "");
  const digest = value => crypto.createHash("sha256").update(value).digest("hex");
  const adminDigest = req => digest((req.headers.cookie || "").split(/;\s*/)
    .find(v => v.startsWith(adminName + "="))?.slice(adminName.length + 1) || "");

  // Cloudflare says which country the visitor is in. Never take it from the page.
  // An unknown country pays the US price, so hiding it is not a discount.
  function price(req, plan) {
    const country = req.headers["cf-ipcountry"];
    if (!regional || country === "IN") return { amount: plans[plan].amount, currency };
    const local = Object.hasOwn(prices, country) ? prices[country] : prices.US;
    return { amount: local[plan], currency: local.currency };
  }

  // Every paid route ends here. Only Razorpay's own record can issue a code.
  function settle(order, payment) {
    if (
      !/^pay_[a-zA-Z0-9]+$/.test(payment.id) ||
      payment.order_id !== order.order_id ||
      payment.amount !== order.amount ||
      payment.currency !== order.currency ||
      payment.status !== "captured" ||
      payment.amount_refunded !== 0
    )
      return null;
    const grant = store.grant({
      device: order.device,
      account: order.account,
      plan: order.plan,
      source: "payment",
      orderId: order.order_id,
      paymentId: payment.id,
    });
    return grant.refunded ? null : grant;
  }
  const receipt = (g) => ({
    account: g.account,
    plan: g.plan,
    expires: g.expires,
    payment: g.payment_id,
  });

  // The buyer can switch phones or close Checkout before the payment callback.
  // Reconcile against Razorpay itself even when delivery of webhooks is delayed.
  async function reconcile(account) {
    const lookUp = async (endpoint) => {
      try {
        return await request(endpoint);
      } catch (e) {
        // No answer, too many requests or a fault at Razorpay, not a verdict on the payment.
        if (!e.status || e.status === 429 || e.status >= 500) e.outage = true;
        throw e;
      }
    };
    for (const pending of store.pendingOrders(account).reverse()) {
      const { items } = await lookUp("orders/" + pending.order_id + "/payments");
      const order = store.orderById(pending.order_id);
      if (order?.account !== account) continue;
      for (const payment of items) {
        if (settle(order, payment)) break;
      }
    }
    for (;;) {
      const grant = store.currentPayment(account);
      if (!grant?.payment_id) return;
      const payment = await lookUp("payments/" + grant.payment_id);
      if (payment.id !== grant.payment_id || payment.order_id !== grant.order_id)
        throw Error("Unexpected payment");
      if (payment.status === "refunded" || payment.amount_refunded >= payment.amount) {
        store.refund(grant.payment_id);
        continue;
      }
      if (payment.status !== "captured") throw Error("Payment not captured");
      return;
    }
  }

  async function webhook(raw, signature) {
    if (!webhookSecret || !enabled) return 403;
    if (!same(hmac(webhookSecret, raw), signature || "")) return 403;
    const event = JSON.parse(raw);
    const pid =
      event.payload?.payment?.entity?.id ??
      event.payload?.refund?.entity?.payment_id;
    if (!/^pay_[a-zA-Z0-9]+$/.test(pid)) return 200;
    const payment = await request("payments/" + pid);
    const order = store.orderById(payment.order_id);
    if (!order) return 200;
    if (payment.status === "refunded" || payment.amount_refunded >= order.amount)
      store.refund(pid);
    else settle(order, payment);
    return 200;
  }

  return http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (origin.startsWith("https:"))
      res.setHeader("Strict-Transport-Security", "max-age=31536000");
    const json = (status, obj = {}) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    origin ||= "http://127.0.0.1:" + req.socket.localPort;
    if (req.headers.host !== new URL(origin).host) return json(403);
    // Shared links and ads add query strings such as ?utm_source=.
    const [page, search] = req.url.split("?"),
      query = new URLSearchParams(search);
    // Keep sign-in available while payments are paused.
    if (req.method === "GET" && page === "/" && !accounts && mode === "live") {
      res.writeHead(302, { Location: "https://inviteall.app/" });
      return res.end();
    }
    if (req.method === "GET" && Object.hasOwn(assets, page)) {
      if (page === "/admin" && !admin) return json(404);
      const name = assets[page];
      res.setHeader("Content-Type", types[name.split(".").pop()]);
      const body = read(name);
      if (name.endsWith(".html"))
        res.setHeader("Content-Security-Policy", contentPolicy(page, body));
      return res.end(body);
    }
    if (req.method === "GET" && req.url === "/config")
      return json(200, {
        enabled,
        test: mode === "test",
        plans: Object.fromEntries(
          Object.entries(plans).map(([id, plan]) => {
            const local = price(req, id);
            return [id, { ...plan, ...local, digits: currencies[local.currency] }];
          }),
        ),
        google: !!accounts,
        iphone,
        account: accounts?.account(req),
      });
    if (req.method === "GET" && accounts) {
      const go = (location, cookies) => {
        res.writeHead(302, { Location: location, "Set-Cookie": cookies });
        res.end();
      };
      if (page === "/admin/signin" && owner) {
        const { location, cookies } = accounts.start("/admin");
        return go(location, cookies);
      }
      // The app opens /connect. The checkout and account page open /signin.
      if (page === "/connect" || page === "/signin") {
        const device = query.get("device");
        if (page === "/connect" && !validDevice(device)) return json(400);
        const connected = "/connected?device=" + device + (query.has("ios") ? "&ios=1" : "");
        // iOS offers a private alternative before starting a Google session.
        if (page === "/connect" && (query.has("ios") || /Android/i.test(req.headers["user-agent"])) && !query.has("switch"))
          return go(connected, []);
        // Someone who just paid is already signed in, so skip straight to the last tap.
        if (page === "/connect" && accounts.account(req) && !query.has("switch"))
          return go(connected, []);
        const { location, cookies } = accounts.start(
          page === "/connect"
            ? connected
            : query.get("to") === "account"
              ? "/account"
              : "/",
        );
        return go(location, cookies);
      }
      if (page === "/auth/callback") {
        let person;
        try {
          person = await accounts.finish(req, query);
        } catch (e) {
          console.error(page, e.message);
        }
        if (owner && person?.to === "/admin") {
          const clear = "signin=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax" + (secure ? "; Secure" : "");
          store.adminLogout(adminDigest(req));
          if (!person.sub || person.email.toLowerCase() !== owner)
            return go("/admin?error=signin", [clear, adminCookie("", 0)]);
          const token = crypto.randomBytes(32).toString("hex");
          store.adminLogin(owner, digest(token), sessionTTL);
          return go("/admin", [clear, adminCookie(token, sessionTTL)]);
        }
        const account = person?.sub && store.signIn(person.sub, person.email);
        if (account) return go(person.to, accounts.session(account));
        // When unsure where this began, avoid the checkout: the app may not lead there.
        const to = person?.to || "/account";
        return go(
          to + (to.includes("?") ? "&" : "?") + "error=signin",
          accounts.clear(),
        );
      }
    }
    if (req.method !== "POST") return json(404);
    try {
      const limit = req.url === "/webhook" ? 262144 : req.url === "/passkey/finish" ? 32768 : 2048;
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) return json(413);
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      if (req.url === "/webhook")
        return json(await webhook(raw, req.headers["x-razorpay-signature"]));
      // Native clients present a device-bound signed code. This endpoint
      // does not use or accept web sessions, cookies or a chosen account.
      if (req.url === "/plan/status" && key) {
        if (req.headers.origin || req.headers.cookie || req.headers["content-type"] !== "application/json")
          return json(403);
        let input;
        try { input = JSON.parse(raw); } catch { return json(400); }
        const status = store.planStatus(input || {});
        return status ? json(200, status) : json(400);
      }
      if (
        req.headers.origin !== origin ||
        req.headers["content-type"] !== "application/json"
      )
        return json(403);
      let data;
      try {
        data = JSON.parse(raw);
      } catch {}
      if (!data || typeof data !== "object") return json(400);

      if (accounts && ["/passkey/start", "/passkey/finish"].includes(req.url))
        return await passkeys(req, res, origin, accounts, data, json);
      if (req.url.startsWith("/admin/")) {
        if (!admin) return json(401);
        let expires;
        if (owner) {
          expires = store.adminExpiry(owner, adminDigest(req));
          if (!expires) return json(401);
        } else {
          // Local installations without an email can still use their original API.
          const [, token] = (req.headers.authorization || "").split("Bearer ");
          if (!token || !same(token, adminToken)) return json(401);
        }
        if (!data || typeof data !== "object" || Array.isArray(data)) return json(400);
        if (req.url === "/admin/logout") {
          store.adminLogout(adminDigest(req));
          res.setHeader("Set-Cookie", adminCookie("", 0));
          return json(200);
        }
        if (req.url === "/admin/list" || req.url === "/admin/users") {
          if (!owner) return json(200, { grants: store.list(data.search ?? "") });
          if (data.page !== undefined && (!Number.isSafeInteger(data.page) || data.page < 1)) return json(400);
          const results = req.url === "/admin/users" ? store.users(data) : store.dashboard(data);
          return json(200, { ...results, owner, ttl: expires - Math.floor(Date.now()/1000) });
        }
        if (req.url === "/admin/revoke" || req.url === "/admin/code") {
          if (!Number.isSafeInteger(data.id) || data.id <= 0) return json(400);
          const result = req.url === "/admin/code" ? store.deviceCode(data.id) : store.revoke(data.id);
          return result ? json(200, result) : json(409, {error: "This activation is no longer eligible. Refresh the list."});
        }
        if (req.url === "/admin/reset-phones") {
          if (typeof data.account !== "string" || !data.account || data.account === "deleted") return json(400);
          store.resetPhones(data.account);
          return json(200);
        }
        if (req.url !== "/admin/grant") return json(404);
        if (data.account !== undefined && (typeof data.account !== "string" || !data.account.includes("@") || /[;,]/.test(data.account)))
          return json(400, { error: "Enter a valid Google email." });
        if (data.plan === "lifetime" && data.days !== undefined) return json(400);
        if (data.note !== undefined && (typeof data.note !== "string" || data.note.length > 200)) return json(400);
        try {
          return json(200, {
            grant: store.grant({
              device: data.device,
              account: data.account,
              plan: data.plan,
              days: data.days,
              until: data.until,
              note: data.note,
              source: "admin",
            }),
          });
        } catch (e) {
          return json(400, { error: e.message });
        }
      }

      const account = accounts?.account(req);
      if (req.url === "/activate" || req.url === "/account/delete") {
        if (!account) return json(401);
        if (req.url === "/activate") {
          if (!validDevice(data.device)) return json(409, { error: "device" });
          let outage = false;
          if (enabled && mode === "live")
            try {
              await reconcile(account);
            } catch (e) {
              if (!e.outage) throw e;
              // Our own record still holds the plan. Refunds also arrive by webhook.
              console.error(req.url, e.message);
              outage = true;
            }
          const result = store.activate(account, data.device);
          // A payment we could not look up yet must not read as "no plan".
          if (outage && result.error === "none") return json(503, { error: "busy" });
          return json(result.error ? 409 : 200, result);
        }
        store.forget(account);
        res.setHeader("Set-Cookie", accounts.clear());
        return json(200);
      }
      if (req.url === "/signout" && accounts) {
        res.setHeader("Set-Cookie", accounts.clear());
        return json(200);
      }

      if (!enabled) return json(403);
      if (req.url === "/order") {
        if (!account) return json(401);
        if (!Object.hasOwn(plans, data.plan)) return json(400);
        if (store.current(account)?.plan === "lifetime")
          return json(409);
        const { amount, currency } = price(req, data.plan);
        const token = crypto.randomUUID();
        const order = await request("orders", {
          amount,
          currency,
          receipt: token,
        });
        if (
          !/^order_[a-zA-Z0-9]+$/.test(order.id) ||
          order.amount !== amount ||
          order.currency !== currency
        )
          throw Error("Unexpected order");
        store.addOrder({
          token,
          orderId: order.id,
          account,
          plan: data.plan,
          amount,
          currency,
        });
        return json(200, {
          token,
          key: id,
          order_id: order.id,
          amount,
          currency,
        });
      }

      const order = store.orderByToken(data.token);
      if (req.url === "/verify") {
        const {
          razorpay_order_id,
          razorpay_payment_id: pid,
          razorpay_signature: sig,
        } = data;
        if (
          !order ||
          order.order_id !== razorpay_order_id ||
          !/^pay_[a-zA-Z0-9]+$/.test(pid)
        )
          return json(400);
        if (!same(hmac(secret, order.order_id + "|" + pid), sig))
          return json(403);
        const grant = settle(order, await request("payments/" + pid));
        return grant ? json(200, receipt(grant)) : json(409);
      }
      // Recovers a payment when the page closed before Razorpay returned.
      if (req.url === "/status") {
        if (!order) return json(400);
        const done = store.byOrder(order.order_id);
        if (done) return done.refunded ? json(409) : json(200, receipt(done));
        const { items } = await request(`orders/${order.order_id}/payments`);
        for (const payment of items) {
          const grant = settle(order, payment);
          if (grant) return json(200, receipt(grant));
        }
        return json(202);
      }
      return json(404);
    } catch (e) {
      console.error(req.url, e.message);
      return json(502);
    }
  });
}
module.exports = server;
if (require.main === module) {
  const config = require("./settings.cjs").settings();
  const port = Number(process.env.PORT || 4899),
    host = process.env.HOST || "127.0.0.1";
  server(config).listen(port, host, () =>
    console.log(
      `InviteAll ${config.mode} checkout ${config.origin || `http://127.0.0.1:${port}`}`,
    ),
  );
}
