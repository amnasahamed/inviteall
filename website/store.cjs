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
    CREATE TABLE IF NOT EXISTS admin_sessions (
      digest TEXT PRIMARY KEY, mode TEXT NOT NULL, email TEXT NOT NULL, until INTEGER NOT NULL);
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
    CREATE TABLE IF NOT EXISTS issued_plans (
      fingerprint TEXT PRIMARY KEY, grant_id INTEGER NOT NULL);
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
  if (!db.prepare("PRAGMA table_info(grants)").all().some(c => c.name === "revoked_at"))
    db.exec("ALTER TABLE grants ADD COLUMN revoked_at INTEGER");
  db.exec("CREATE INDEX IF NOT EXISTS grants_owner ON grants(mode, account, device)");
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
  function bestGrant(account) {
    const active = db
      .prepare(
        `SELECT id, plan, expires FROM grants WHERE account = ? AND mode = ? AND revoked_at IS NULL AND refunded = 0
         AND (expires = 0 OR expires > ?) ORDER BY expires = 0 DESC, expires DESC LIMIT 1`,
      )
      .get(account, mode, now());
    return active || null;
  }
  function current(account) {
    const g = bestGrant(account);
    return g && { plan:g.plan, expires:g.expires };
  }
  // Old apps accept the same v2 code. Keep the grant association separately
  // so identical lifetime terms on different accounts stay distinguishable.
  const fingerprint = (device, code) => crypto.createHash("sha256")
    .update([mode,device,code].join(":")).digest("hex");
  function issue(device, grant) {
    const code = sign(device, grant.plan, grant.expires);
    db.prepare("INSERT OR IGNORE INTO issued_plans VALUES (?,?)")
      .run(fingerprint(device,code),grant.id);
    return code;
  }
  let publicKey;
  function planStatus({ device, code, nonce }) {
    if (!validDevice(device) || typeof nonce !== "string" || !/^[a-f0-9]{32}$/.test(nonce)
        || typeof code !== "string") return null;
    const parts = /^(pass|lifetime)\.(\d{1,12})\.([A-Za-z0-9+/]{86}==)$/.exec(code);
    if (!parts) return null;
    const [,plan,expires,signature] = parts;
    publicKey ||= crypto.createPublicKey(key).export({type:"spki", format:"pem"});
    if (!crypto.verify("sha256", Buffer.from(["InviteAll",mode,"v2",device,plan,expires].join(":")),
      { key:publicKey, dsaEncoding:"ieee-p1363" },Buffer.from(signature,"base64"))) return null;
    const digest = fingerprint(device,code);
    let g = db.prepare(`SELECT g.* FROM issued_plans i JOIN grants g ON g.id=i.grant_id
      WHERE i.fingerprint=? AND g.mode=?`).get(digest,mode);
    if (!g) {
      // Direct codes are stored exactly. Older account codes only identify
      // the phone and terms. Never guess between multiple possible owners.
      g = db.prepare("SELECT * FROM grants WHERE mode=? AND device=? AND code=?").get(mode,device,code);
      if (!g) {
        const candidates = db.prepare(`SELECT g.* FROM grants g JOIN phones p ON p.account=g.account
          WHERE g.mode=? AND p.device=? AND g.plan=? AND g.expires=? LIMIT 2`)
          .all(mode,device,plan,Number(expires));
        if (candidates.length === 1) g=candidates[0];
      }
      if (g) db.prepare("INSERT OR IGNORE INTO issued_plans VALUES (?,?)").run(digest,g.id);
    }
    if (!g || g.source !== "admin" || g.revoked_at == null) return { status:"unchanged" };
    // Only restore another entitlement for this same account on a linked phone.
    let replacement = "";
    if (g.account && g.account !== "deleted" &&
        db.prepare("SELECT 1 FROM phones WHERE account=? AND device=?").get(g.account,device)) {
      const next = bestGrant(g.account);
      if (next) replacement = issue(device,next);
    }
    const message = ["InviteAll",mode,"revoked",device,nonce,code,replacement].join(":");
    const proof = crypto.sign("sha256",Buffer.from(message),{key,dsaEncoding:"ieee-p1363"}).toString("base64");
    return {status:"revoked",replacement,proof};
  }
  return {
    current, planStatus,
    // Store only a digest. Signing out invalidates even a copied session cookie.
    adminLogin(email, digest, ttl) {
      db.prepare("DELETE FROM admin_sessions WHERE until <= ?").run(now());
      db.prepare("INSERT INTO admin_sessions VALUES (?, ?, ?, ?)").run(digest, mode, email, now() + ttl);
    },
    adminExpiry(email, digest) {
      return db.prepare("SELECT until FROM admin_sessions WHERE digest = ? AND mode = ? AND email = ? AND until > ?")
        .get(digest, mode, email, now())?.until;
    },
    adminLogout(digest) {
      db.prepare("DELETE FROM admin_sessions WHERE digest = ?").run(digest);
    },
    revoke(id) {
      return db.prepare(`UPDATE grants SET revoked_at = ? WHERE id = ? AND mode = ?
        AND source = 'admin' AND refunded = 0 AND revoked_at IS NULL AND account != 'deleted'
        AND (expires = 0 OR expires > ?) RETURNING id, revoked_at`).get(now(), id, mode, now());
    },
    // Only real Google accounts and email gifts are searchable here.
    // Passkey identifiers and installation IDs remain in activation history.
    users({ search = "", page = 1 }) {
      const s = String(search).trim().toLowerCase(), size = 20;
      const view = `WITH recipients AS (
        SELECT account FROM accounts WHERE instr(account, '@') > 0
        UNION SELECT account FROM grants WHERE mode=? AND instr(account, '@') > 0
      )`;
      const match = " FROM recipients WHERE instr(account, ?) > 0";
      const { total } = db.prepare(view+" SELECT count(*) total"+match).get(mode,s);
      page = Math.max(1, Math.min(page, Math.ceil(total / size)));
      const users = db.prepare(view + " SELECT account" + match + " ORDER BY account LIMIT ? OFFSET ?")
        .all(mode, s, size, (page-1)*size).map(({ account }) => ({ account, current:current(account) }));
      return { users, page, size, total };
    },
    dashboard({ search = "", status = "all", page = 1 }) {
      const term = String(search).trim().toLowerCase();
      const stamp = now(), size = 20;
      const view = `WITH history AS (
        SELECT id, device, account, source, plan, note, order_id, payment_id, expires,
          created_at, revoked_at, CASE
            WHEN account='deleted' THEN 'deleted'
            WHEN refunded != 0 THEN 'refunded'
            WHEN revoked_at IS NOT NULL THEN 'revoked'
            WHEN expires != 0 AND expires <= ? THEN 'expired'
            ELSE 'active' END AS status
        FROM grants WHERE mode = ?
      )`;
      const filter = ` FROM history WHERE (? = 'all' OR status = ? OR
          (? = 'lifetime' AND plan = 'lifetime' AND status = 'active'))
          AND (? = '' OR instr(lower(account), ?) OR instr(device, ?) OR
            instr(lower(payment_id), ?) OR instr(lower(order_id), ?) OR instr(lower(note), ?))`;
      const args = [stamp, mode, status, status, status, term, term, term, term, term, term];
      const counts = db.prepare(view + ` SELECT count(*) total,
        count(CASE WHEN status='active' THEN 1 END) active,
        count(CASE WHEN status='active' AND plan='lifetime' THEN 1 END) lifetime,
        count(CASE WHEN status='expired' THEN 1 END) expired FROM history`).get(stamp, mode);
      const { total } = db.prepare(view + " SELECT count(*) total" + filter).get(...args);
      page = Math.max(1, Math.min(page, Math.ceil(total / size)));
      const grants = db.prepare(view + " SELECT *" + filter + " ORDER BY id DESC LIMIT ? OFFSET ?")
        .all(...args, size, (page - 1) * size);
      return { grants, total, counts, page, size };
    },
    deviceCode(id) {
      return db.prepare(`SELECT code FROM grants WHERE id=? AND mode=? AND source='admin'
        AND account='' AND refunded=0 AND revoked_at IS NULL AND (expires=0 OR expires>?)`).get(id, mode, now());
    },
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
        `SELECT order_id, payment_id FROM grants WHERE account = ? AND mode = ? AND revoked_at IS NULL AND refunded = 0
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
      const plan = bestGrant(account);
      if (!plan) return { error: "none" };
      const phones = db.prepare("SELECT device FROM phones WHERE account = ?").all(account);
      if (!phones.some((p) => p.device === device)) {
        if (phones.length >= maxPhones) return { error: "limit" };
        db.prepare("INSERT INTO phones VALUES (?, ?, ?)").run(account, device, now());
      }
      return { plan:plan.plan, expires:plan.expires, code:issue(device,plan) };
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
    grant({ device = "", account: email = "", plan, days, until, source, orderId, paymentId, note }) {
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
      // Keep the existing paid renewal rule. A gift has its own fixed end
      // date so it can be revoked without rewriting other grants.
      const start = now();
      let expires = 0;
      if (length) {
        let base = start;
        if (source === "payment") {
          const { latest } = db.prepare(
            `SELECT MAX(expires) latest FROM grants WHERE device = ? AND account = ? AND mode = ?
             AND refunded = 0 AND revoked_at IS NULL`
          ).get(device, account, mode);
          base = Math.max(start, latest || 0);
        }
        expires = base + length * 86400;
      }
      if (until !== undefined) {
        if (source !== "admin" || !length || days !== undefined || !Number.isSafeInteger(until)
          || until <= start || until > start + 3650 * 86400)
          throw Error("Choose an expiry within the next 3,650 days.");
        expires = until;
      }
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
