// Google sign-in for the website. The app never talks to Google itself.
const crypto = require("node:crypto");
const same = (a, b) =>
  crypto.timingSafeEqual(
    crypto.createHash("sha256").update(String(a)).digest(),
    crypto.createHash("sha256").update(String(b)).digest(),
  );
function google({ id, secret, origin, exchange }) {
  // Sessions last an hour. The key outlives restarts, which Cloudflare does often.
  const key = crypto.createHmac("sha256", secret).update("InviteAll sessions").digest(),
    secure = origin().startsWith("https:") ? "; Secure" : "";
  const mac = (text) =>
    crypto.createHmac("sha256", key).update(text).digest("base64url");
  const seal = (kind, data, seconds) => {
    const body = Buffer.from(
      JSON.stringify({ ...data, kind, until: Date.now() + seconds * 1000 }),
    ).toString("base64url");
    return body + "." + mac(body);
  };
  const cookie = (name, value, seconds) =>
    `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure}`;
  function open(kind, req) {
    const value = (req.headers.cookie || "")
      .split("; ")
      .find((c) => c.startsWith(kind + "="))
      ?.slice(kind.length + 1);
    const [body, sig] = (value || "").split(".");
    if (!body || !sig || !same(sig, mac(body))) return null;
    const data = JSON.parse(Buffer.from(body, "base64url"));
    return data.kind === kind && data.until > Date.now() ? data : null;
  }
  exchange ||= async (code) => {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        code,
        client_id: id,
        client_secret: secret,
        redirect_uri: origin() + "/auth/callback",
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw Error("Google " + res.status);
    return (await res.json()).id_token;
  };
  return {
    // `to` is one of our own paths: where to continue after sign-in.
    start(to) {
      const state = crypto.randomBytes(24).toString("base64url"),
        nonce = crypto.randomBytes(24).toString("base64url");
      return {
        cookies: [
          cookie("signin", seal("signin", { state, nonce, to }, 600), 600),
        ],
        location:
          "https://accounts.google.com/o/oauth2/v2/auth?" +
          new URLSearchParams({
            client_id: id,
            redirect_uri: origin() + "/auth/callback",
            response_type: "code",
            scope: "openid email",
            state,
            nonce,
            prompt: "select_account",
          }),
      };
    },
    // Returns the verified person, plus where to continue.
    async finish(req, query) {
      const pending = open("signin", req);
      if (!pending || !same(pending.state, query.get("state"))) return null;
      const result = { to: pending.to };
      if (!query.get("code")) return result;
      // Received straight from Google over TLS, so the claims need checking but
      // the signature does not.
      const claims = JSON.parse(
        Buffer.from((await exchange(query.get("code"))).split(".")[1], "base64url"),
      );
      if (
        !["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) ||
        claims.aud !== id ||
        !(claims.exp * 1000 > Date.now()) ||
        claims.nonce !== pending.nonce ||
        String(claims.email_verified) !== "true" ||
        typeof claims.sub !== "string" ||
        !claims.sub ||
        typeof claims.email !== "string"
      )
        return result;
      return { ...result, sub: claims.sub, email: claims.email };
    },
    session: (account) => [
      cookie("session", seal("session", { account }, 3600), 3600),
      cookie("signin", "", 0),
    ],
    clear: () => [cookie("session", "", 0), cookie("signin", "", 0)],
    account: (req) => open("session", req)?.account,
  };
}
module.exports = { google, same };
