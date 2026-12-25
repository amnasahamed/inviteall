// Durable orders and grants, plus the one function that issues codes.
const { DatabaseSync } = require("node:sqlite"),
  crypto = require("node:crypto");
const { plans } = require("./plans.cjs");
const validDevice = (id) => typeof id === "string" && /^[a-f0-9]{24}$/.test(id);
function openStore({ file = ":memory:", key, mode }) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS orders (
      token TEXT PRIMARY KEY, order_id TEXT UNIQUE NOT NULL, mode TEXT NOT NULL,
      device TEXT NOT NULL, plan TEXT NOT NULL, amount INTEGER NOT NULL,
      created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS grants (
      id INTEGER PRIMARY KEY, mode TEXT NOT NULL, device TEXT NOT NULL,
      plan TEXT NOT NULL, expires INTEGER NOT NULL, code TEXT NOT NULL,
      source TEXT NOT NULL, order_id TEXT UNIQUE, payment_id TEXT, note TEXT,
      refunded INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  `);
  const now = () => Math.floor(Date.now() / 1000);
  function sign(device, plan, expires) {
    const sig = crypto
      .sign(
        "sha256",
        Buffer.from(["InviteAll", mode, "v2", device, plan, expires].join(":")),
        { key, dsaEncoding: "ieee-p1363" },
      )
      .toString("base64");
    return [plan, expires, sig].join(".");
  }
  const byOrder = (id) =>
    db.prepare("SELECT * FROM grants WHERE order_id = ?").get(id);
  return {
    close: () => db.close(),
    addOrder: (o) =>
      db
        .prepare("INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(o.token, o.orderId, mode, o.device, o.plan, o.amount, now()),
    orderByToken: (token) =>
      db
        .prepare("SELECT * FROM orders WHERE token = ? AND mode = ?")
        .get(String(token), mode),
    orderById: (id) =>
      db
        .prepare("SELECT * FROM orders WHERE order_id = ? AND mode = ?")
        .get(String(id), mode),
    byOrder,
    // Synchronous, so a webhook and a browser finishing together share one grant.
    grant({ device, plan, days, source, orderId, paymentId, note }) {
      if (!validDevice(device) || !Object.hasOwn(plans, plan))
        throw Error("Invalid installation ID or plan");
      if (orderId && byOrder(orderId)) return byOrder(orderId);
      const length = plan === "lifetime" ? 0 : (days ?? plans[plan].days);
      if (!Number.isInteger(length) || length < 0 || length > 3650)
        throw Error("Days must be a whole number up to 3650");
      if (plan !== "lifetime" && length < 1) throw Error("Days must be at least 1");
      // Buying another pass early adds to the time left.
      const { latest } = db
        .prepare(
          "SELECT MAX(expires) latest FROM grants WHERE device = ? AND mode = ? AND refunded = 0",
        )
        .get(device, mode);
      const expires = length
        ? Math.max(now(), latest || 0) + length * 86400
        : 0;
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO grants (mode, device, plan, expires, code, source, order_id, payment_id, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          mode,
          device,
          plan,
          expires,
          sign(device, plan, expires),
          source,
          orderId ?? null,
          paymentId ?? null,
          note ? String(note).slice(0, 200) : null,
          now(),
        );
      return db.prepare("SELECT * FROM grants WHERE id = ?").get(lastInsertRowid);
    },
    refund: (paymentId) =>
      db
        .prepare("UPDATE grants SET refunded = 1 WHERE payment_id = ? AND mode = ?")
        .run(paymentId, mode),
    list(search = "") {
      const s = String(search).trim();
      return db
        .prepare(
          `SELECT * FROM grants WHERE mode = ? AND
             (? = '' OR device = ? OR payment_id = ? OR order_id = ? OR instr(lower(coalesce(note, '')), lower(?)))
           ORDER BY id DESC LIMIT 50`,
        )
        .all(mode, s, s, s, s, s);
    },
  };
}
module.exports = { openStore, validDevice };
