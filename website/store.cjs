// Durable orders and grants, plus the one function that issues codes.
const crypto = require("node:crypto");
const { plans } = require("./plans.cjs");
const maxPhones = 3;
const cleanEmail = (email) => {
  const e = typeof email === "string" ? email.trim().toLowerCase() : "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254 ? e : null;
};
const validDevice = (id) => typeof id === "string" && /^[a-f0-9]{24}$/.test(id);
// Loaded on use, because Cloudflare supplies its own database instead.
function openFile(file) {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const db = new DatabaseSync(file);
  db.exec("PRAGMA busy_timeout = 5000");
  return db;
}
function openStore({ file = ":memory:", key, mode, db = openFile(file) }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      token TEXT PRIMARY KEY, order_id TEXT UNIQUE NOT NULL, mode TEXT NOT NULL,
      device TEXT NOT NULL, plan TEXT NOT NULL, amount INTEGER NOT NULL,
      created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS grants (
      id INTEGER PRIMARY KEY, mode TEXT NOT NULL, device TEXT NOT NULL,
      plan TEXT NOT NULL, expires INTEGER NOT NULL, code TEXT NOT NULL,
      source TEXT NOT NULL, order_id TEXT UNIQUE, payment_id TEXT, note TEXT,
      refunded INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    -- An account is the email at first sign-in, pinned to Google's permanent ID.
    CREATE TABLE IF NOT EXISTS accounts (
      account TEXT PRIMARY KEY, sub TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS passkeys (
      id TEXT PRIMARY KEY, account TEXT UNIQUE NOT NULL, publickey BLOB NOT NULL, counter INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS challenges (
      nonce TEXT PRIMARY KEY, account TEXT NOT NULL, challenge TEXT NOT NULL, until INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS phones (
      account TEXT NOT NULL, device TEXT NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY (account, device));
  `);
  // A plan belongs to a Google account, or to one phone when account is empty.
  for (const table of ["orders", "grants"])
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === "account"))
      db.exec(`ALTER TABLE ${table} ADD COLUMN account TEXT NOT NULL DEFAULT ''`);
  if (!db.prepare("PRAGMA table_info(orders)").all().some((c) => c.name === "currency"))
    db.exec("ALTER TABLE orders ADD COLUMN currency TEXT NOT NULL DEFAULT 'INR'");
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
  function current(account) {
    const active = db
      .prepare(
        `SELECT plan, expires FROM grants WHERE account = ? AND mode = ? AND refunded = 0
         AND (expires = 0 OR expires > ?) ORDER BY expires = 0 DESC, expires DESC LIMIT 1`,
      )
      .get(account, mode, now());
    return active || null;
  }
  return {
    current,
    addPasskey(account, {id, publicKey, counter}) {
      db.prepare("INSERT INTO passkeys VALUES (?, ?, ?, ?)").run(id, account, Buffer.from(publicKey), counter);
    },
    // Kept here because Cloudflare can restart the server while someone is
    // confirming their passkey. account is empty when signing in.
    addChallenge(nonce, { account, challenge, until }) {
      db.prepare("DELETE FROM challenges WHERE until < ?").run(Date.now());
      db.prepare(
        "DELETE FROM challenges WHERE rowid <= (SELECT MAX(rowid) FROM challenges) - 2047",
      ).run();
      db.prepare("INSERT INTO challenges VALUES (?, ?, ?, ?)").run(nonce, account, challenge, until);
    },
    // Each challenge works once.
    takeChallenge(nonce) {
      const found = db.prepare("SELECT * FROM challenges WHERE nonce = ?").get(nonce);
      db.prepare("DELETE FROM challenges WHERE nonce = ?").run(nonce);
      return found && found.until >= Date.now() ? found : null;
    },
    passkey: id => db.prepare("SELECT * FROM passkeys WHERE id = ?").get(id),
    advance(id, old, next) {
      if (db.prepare("SELECT counter FROM passkeys WHERE id = ?").get(id)?.counter !== old) return false;
      db.prepare("UPDATE passkeys SET counter = ? WHERE id = ?").run(next, id);
      return true;
    },
    pendingOrders(account) {
      return db.prepare(
        `SELECT o.* FROM orders o LEFT JOIN grants g ON g.order_id = o.order_id
         WHERE o.account = ? AND o.mode = ? AND g.order_id IS NULL
         ORDER BY o.created_at DESC, o.rowid DESC LIMIT 3`
      ).all(account, mode);
    },
    currentPayment(account) {
      return db.prepare(
        `SELECT order_id, payment_id FROM grants WHERE account = ? AND mode = ? AND refunded = 0
         AND (expires = 0 OR expires > ?) ORDER BY expires = 0 DESC, expires DESC LIMIT 1`
      ).get(account, mode, now());
    },
    // Returns the account name, or null if the email belongs to another Google ID.
    signIn(sub, address) {
      const known = db.prepare("SELECT account FROM accounts WHERE sub = ?").get(sub);
      if (known) return known.account;
      const email = cleanEmail(address);
      if (!email || db.prepare("SELECT 1 FROM accounts WHERE account = ?").get(email))
        return null;
      db.prepare("INSERT INTO accounts VALUES (?, ?, ?)").run(email, sub, now());
      return email;
    },
    // Copies the account's plan to a phone. Never extends it.
    activate(account, device) {
      if (!validDevice(device)) return { error: "device" };
      const plan = current(account);
      if (!plan) return { error: "none" };
      const phones = db.prepare("SELECT device FROM phones WHERE account = ?").all(account);
      if (!phones.some((p) => p.device === device)) {
        if (phones.length >= maxPhones) return { error: "limit" };
        db.prepare("INSERT INTO phones VALUES (?, ?, ?)").run(account, device, now());
      }
      return { ...plan, code: sign(device, plan.plan, plan.expires) };
    },
    resetPhones: (account) =>
      db.prepare("DELETE FROM phones WHERE account = ?").run(String(account)),
    // Keeps payment records for accounting, without the person.
    forget(account) {
      if (!account) return;
      for (const table of ["phones", "accounts", "passkeys"])
        db.prepare(`DELETE FROM ${table} WHERE account = ?`).run(account);
      db.prepare("UPDATE grants SET account = 'deleted', note = NULL WHERE account = ?").run(account);
      db.prepare("UPDATE orders SET account = 'deleted' WHERE account = ?").run(account);
    },
    close: () => db.close(),
    addOrder: (o) =>
      db
        .prepare(
          `INSERT INTO orders (token, order_id, mode, device, account, plan, amount, currency, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          o.token,
          o.orderId,
          mode,
          o.device || "",
          o.account || "",
          o.plan,
          o.amount,
          o.currency,
          now(),
        ),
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
    grant({ device = "", account: email = "", plan, days, source, orderId, paymentId, note }) {
      const account = email && email !== "deleted" && !/^private-[a-f0-9]{32}$/.test(email) ? cleanEmail(email) : email;
      if (
        (account ? !!device : account === null || !validDevice(device)) ||
        !Object.hasOwn(plans, plan)
      )
        throw Error("Enter a valid email or installation ID, and a plan");
      if (orderId && byOrder(orderId)) return byOrder(orderId);
      const length = plan === "lifetime" ? 0 : (days ?? plans[plan].days);
      if (!Number.isInteger(length) || length < 0 || length > 3650)
        throw Error("Days must be a whole number up to 3650");
      if (plan !== "lifetime" && length < 1) throw Error("Days must be at least 1");
      // Buying another pass early adds to the time left.
      const { latest } = db
        .prepare(
          "SELECT MAX(expires) latest FROM grants WHERE device = ? AND account = ? AND mode = ? AND refunded = 0",
        )
        .get(device, account, mode);
      const expires = length
        ? Math.max(now(), latest || 0) + length * 86400
        : 0;
      return db
        .prepare(
          `INSERT INTO grants (mode, device, account, plan, expires, code, source, order_id, payment_id, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
        )
        .get(
          mode,
          device,
          account,
          plan,
          expires,
          account ? "" : sign(device, plan, expires),
          source,
          orderId ?? null,
          paymentId ?? null,
          note ? String(note).slice(0, 200) : null,
          now(),
        );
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
             (? = '' OR device = ? OR account = lower(?) OR payment_id = ? OR order_id = ? OR instr(lower(coalesce(note, '')), lower(?)))
           ORDER BY id DESC LIMIT 50`,
        )
        .all(mode, s, s, s, s, s, s);
    },
  };
}
module.exports = { openStore, validDevice };
