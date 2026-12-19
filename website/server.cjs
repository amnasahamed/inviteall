const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const amount = 49900,
  currency = "INR";
const assets = {
  "/": "index.html",
  "/icon.png": "../web/art/icon.png",
  "/logo.svg": "../web/art/Signature.svg",
  "/sans.woff2": "../web/fonts/nunito-latin-700-normal.woff2",
  "/serif.woff2": "../web/fonts/cormorant-garamond-latin-600-normal.woff2",
};
function server({
  id,
  secret,
  key,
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
    if (!res.ok) throw Error();
    return res.json();
  },
}) {
  if (id && !/^rzp_test_[a-zA-Z0-9]+$/.test(id))
    throw Error("Only Razorpay test credentials are supported.");
  const enabled = !!(id && secret && key);
  const orders = new Map();
  return http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const json = (status, obj = {}) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    const origin = "http://127.0.0.1:" + req.socket.localPort;
    if ("http://" + req.headers.host !== origin) return json(403);
    if (req.method === "GET" && Object.hasOwn(assets, req.url)) {
      const file = assets[req.url];
      res.setHeader(
        "Content-Type",
        {
          html: "text/html; charset=utf-8",
          svg: "image/svg+xml",
          png: "image/png",
          woff2: "font/woff2",
        }[file.split(".").pop()],
      );
      return res.end(fs.readFileSync(path.join(__dirname, file)));
    }
    if (req.url === "/config") return json(200, { enabled });
    if (
      !enabled ||
      req.method !== "POST" ||
      req.headers.origin !== origin ||
      req.headers["content-type"] !== "application/json"
    )
      return json(403);
    try {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 2048) return json(413);
      }
      const data = JSON.parse(raw);
      if (req.url === "/order") {
        if (
          !/^[a-f0-9]{24}$/.test(data.device) ||
          typeof data.device !== "string"
        )
          return json(400);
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
          throw Error();
        for (const [k, v] of orders) if (v.until < Date.now()) orders.delete(k);
        orders.set(token, {
          order: order.id,
          device: data.device,
          until: Date.now() + 3600000,
        });
        return json(200, {
          token,
          key: id,
          order_id: order.id,
          amount,
          currency,
        });
      }
      if (req.url !== "/verify") return json(404);
      const {
        token,
        razorpay_order_id,
        razorpay_payment_id: pid,
        razorpay_signature: sig,
      } = data;
      const pending = orders.get(token);
      if (
        !pending ||
        pending.until < Date.now() ||
        pending.order !== razorpay_order_id ||
        typeof pid !== "string" ||
        !/^pay_[a-zA-Z0-9]+$/.test(pid) ||
        typeof sig !== "string" ||
        !/^[a-f0-9]{64}$/i.test(sig)
      )
        return json(400);
      const expected = crypto
        .createHmac("sha256", secret)
        .update(pending.order + "|" + pid)
        .digest();
      if (!crypto.timingSafeEqual(expected, Buffer.from(sig, "hex")))
        return json(403);
      const payment = await request("payments/" + pid);
      if (
        payment.id !== pid ||
        payment.order_id !== pending.order ||
        payment.amount !== amount ||
        payment.currency !== currency ||
        payment.status !== "captured" ||
        payment.amount_refunded !== 0
      )
        return json(409);
      const proof = crypto
        .sign("sha256", Buffer.from("InviteAll:test:v1:" + pending.device), {
          key,
          dsaEncoding: "ieee-p1363",
        })
        .toString("base64");
      return json(200, { proof });
    } catch {
      return json(502);
    }
  });
}
module.exports = server;
if (require.main === module) {
  const file = require("./key.cjs");
  const site = server({
    id: process.env.RAZORPAY_KEY_ID,
    secret: process.env.RAZORPAY_KEY_SECRET,
    key: fs.existsSync(file) ? fs.readFileSync(file) : null,
  });
  site.listen(4899, "127.0.0.1", () =>
    console.log("InviteAll test checkout http://127.0.0.1:4899"),
  );
}
