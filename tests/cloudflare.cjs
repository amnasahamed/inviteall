// Runs the real Cloudflare build locally, with Razorpay and Google replaced.
const assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { execFileSync } = require("node:child_process");
const { Miniflare, Response, convertV4MiniflareOptions } = require("miniflare");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "inviteall-pay-")),
  out = path.join(temp, "build");
const root = path.join(__dirname, "..");
const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const origin = "https://pay.inviteall.app",
  secret = "s",
  webhookSecret = "hook",
  adminToken = "a-long-admin-token-for-tests",
  phone = "a1".repeat(12);
const hmac = (s, text) => crypto.createHmac("sha256", s).update(text).digest("hex");
const orders = {},
  payments = {};
let nonce;
async function outside(request) {
  const url = new URL(request.url);
  if (url.host === "oauth2.googleapis.com") {
    const claims = {
      iss: "https://accounts.google.com", aud: "g", exp: Date.now() / 1000 + 60, nonce,
      email_verified: true, sub: "1", email: "hana@example.com",
    };
    return Response.json({ id_token: "h." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".s" });
  }
  assert.equal(url.host, "api.razorpay.com");
  if (request.method === "POST") {
    const order = { id: "order_" + (Object.keys(orders).length + 1), ...(await request.json()) };
    return Response.json((orders[order.id] = order));
  }
  if (url.pathname.endsWith("/payments")) {
    const id = url.pathname.split("/").at(-2);
    return Response.json({ items: Object.values(payments).filter(p => p.order_id === id) });
  }
  return Response.json(payments[url.pathname.split("/").pop()]);
}
(async () => {
  execFileSync(
    process.execPath,
    [path.join(root, "node_modules/wrangler/bin/wrangler.js"), "deploy", "--dry-run", "--outdir", out, "-c", path.join(root, "cloudflare/pay.jsonc")],
    { stdio: "pipe", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } },
  );
  const options = (extra = {}) => ({
    ...convertV4MiniflareOptions({
    name: "pay",
    modulesRoot: out,
    modules: fs.readdirSync(out).filter((f) => !/\.(map|md)$/.test(f))
      .sort((a, b) => b.endsWith(".js") - a.endsWith(".js"))
      .map((f) => ({
        type: f.endsWith(".js") ? "ESModule" : /\.(png|woff2)$/.test(f) ? "Data" : "Text",
        path: path.join(out, f),
      })),
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    durableObjects: { PLANS: { className: "Plans", useSQLite: true } },
    outboundService: outside,
    bindings: {
      PLAN_MODE: "live", PUBLIC_ORIGIN: origin, REGIONAL_PRICES: "1",
      PLAN_SIGNING_KEY: privateKey.export({ format: "pem", type: "pkcs8" }),
      RAZORPAY_KEY_ID: "rzp_live_1", RAZORPAY_KEY_SECRET: secret, RAZORPAY_WEBHOOK_SECRET: webhookSecret,
      GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "gs", ADMIN_TOKEN: adminToken, ...extra,
    },
    }),
    resourcePersistencePath: path.join(temp, "data"),
  });
  let mf = new Miniflare(options());
  const get = (route, { country = "AE", cookie = "", headers } = {}) =>
    mf.dispatchFetch(origin + route, { redirect: "manual", cf: { country }, headers: { cookie, ...headers } });
  const post = async (route, data, { country = "AE", cookie = "", headers } = {}) => {
    const r = await mf.dispatchFetch(origin + route, {
      method: "POST", cf: { country }, body: typeof data === "string" ? data : JSON.stringify(data),
      headers: { origin, cookie, "Content-Type": "application/json", ...headers },
    });
    return { status: r.status, ...(await r.json()) };
  };
  const jar = (r) => r.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");
  try {
    for (const [route, type] of [["/", "text/html"], ["/admin", "text/html"], ["/connected", "text/html"], ["/site.css", "text/css"], ["/icon.png", "image/png"], ["/logo.svg", "image/svg"], ["/sans.woff2", "font/woff2"]]) {
      const r = await get(route);
      assert.equal(r.status, 200, route);
      assert.ok(r.headers.get("content-type").startsWith(type), route);
      assert.ok((await r.arrayBuffer()).byteLength > 500, route);
    }
    // The visitor cannot choose a cheaper country by sending the header.
    const plans = async (o) => (await (await get("/config", o)).json()).plans;
    assert.equal((await plans({ headers: { "CF-IPCountry": "IN" } })).pass.currency, "AED");
    assert.equal((await plans({ country: "IN" })).pass.amount, 19900);
    assert.equal((await plans({ country: "T1" })).lifetime.amount, 2499);

    const privateOptions = await post("/passkey/start", {create:true});
    assert.equal(privateOptions.rp.id,"pay.inviteall.app");
    assert.equal(privateOptions.authenticatorSelection.userVerification,"required");
    assert.equal((await post("/passkey/finish", {})).status,401);
    const begin = await get("/signin");
    const google = new URL(begin.headers.get("location")).searchParams;
    nonce = google.get("nonce");
    assert.equal(google.get("redirect_uri"), origin + "/auth/callback");
    const end = await get("/auth/callback?code=x&state=" + google.get("state"), { cookie: jar(begin) });
    assert.equal(end.headers.get("location"), "/");
    let cookie = jar(end);

    const order = await post("/order", { plan: "pass" }, { cookie });
    assert.deepEqual([order.amount, order.currency], [2499, "AED"]);
    payments.pay_1 = { id: "pay_1", order_id: order.order_id, amount: 2499, currency: "AED", status: "captured", amount_refunded: 0 };
    const paid = {
      token: order.token, razorpay_order_id: order.order_id, razorpay_payment_id: "pay_1",
      razorpay_signature: hmac(secret, order.order_id + "|pay_1"),
    };
    const event = JSON.stringify({ payload: { payment: { entity: { id: "pay_1" } } } });
    const hook = (sig) => post("/webhook", event, { headers: { "x-razorpay-signature": sig } });
    assert.equal((await hook("bad")).status, 403);
    const [receipt, hooked] = await Promise.all([post("/verify", paid, { cookie }), hook(hmac(webhookSecret, event))]);
    assert.deepEqual([receipt.status, hooked.status], [200, 200]);
    const admin = { headers: { Authorization: "Bearer " + adminToken } };
    assert.equal((await post("/admin/list", {}, admin)).grants.length, 1);

    // Cloudflare unloads idle objects. Sign-in and plans must survive that.
    await mf.unsafeEvictDurableObject("pay", "Plans", { name: "plans" });
    assert.equal((await (await get("/config", { cookie })).json()).account, "hana@example.com");

    // A restart keeps the plan and the sign-in.
    await mf.dispose();
    mf = new Miniflare(options());
    const active = await post("/activate", { device: phone }, { cookie });
    assert.equal(active.status, 200);
    const [plan, expires, sig] = active.code.split(".");
    assert.ok(
      crypto.verify("sha256", Buffer.from(["InviteAll", "live", "v2", phone, plan, expires].join(":")),
        { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64")),
    );
    assert.equal((await post("/admin/list", {})).status, 401);
    const given = await post("/admin/grant", { account: "guest@example.com", plan: "lifetime" }, admin);
    assert.equal(given.grant.account, "guest@example.com");

    // Recover on a different device without a browser callback or a webhook.
    const lost = await post("/order", { plan: "lifetime" }, { cookie });
    payments.pay_lost = { id: "pay_lost", order_id: lost.order_id, amount: lost.amount,
      currency: lost.currency, status: "captured", amount_refunded: 0 };
    assert.equal((await post("/activate", { device: phone }, { cookie })).plan, "lifetime");
    payments.pay_lost.status = "refunded";
    payments.pay_lost.amount_refunded = lost.amount;
    assert.equal((await post("/activate", { device: phone }, { cookie })).plan, "pass");
    assert.equal((await post("/activate", { device: phone }, { cookie })).expires, active.expires);

    // Google login can run without enabling sales while the payment provider is being configured.
    await mf.dispose();
    mf = new Miniflare(options({ RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "" }));
    const paused = await (await get("/config")).json();
    assert.equal(paused.google, true);
    assert.equal(paused.enabled, false);
    assert.equal((await get("/")).status, 200);
    assert.equal((await get("/signin")).status, 302);
    assert.equal((await post("/order", { plan: "pass" })).status, 403);

    // Before the secrets are set, the site loads but sells nothing.
    await mf.dispose();
    mf = new Miniflare(options({ PLAN_SIGNING_KEY: "", RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", ADMIN_TOKEN: "" }));
    assert.equal((await (await get("/config")).json()).enabled, false);
    assert.equal((await get("/admin")).status, 404);
    const home = await get("/");
    assert.deepEqual([home.status, home.headers.get("location")], [302, "https://inviteall.app/"]);
    console.log("Cloudflare checkout, local prices, sign-in, activation and restart checks passed");
  } finally {
    await mf.dispose().catch(() => {});
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
}).finally(() => fs.rmSync(temp, { recursive: true, force: true }));
