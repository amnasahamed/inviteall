// Discoverable, user-verified credentials. No email or shared password.
const { randomBytes } = require("node:crypto");
const webauthn = require("@simplewebauthn/server");
module.exports = function passkeys(store) {
  // One server per store. Restarting invalidates pending challenges only.
  const pending = new Map();
  return async (req, res, origin, accounts, data, json) => {
    const rpID = new URL(origin).hostname;
    if (req.url === "/passkey/start") {
      const create = data.create === true;
      const account = "private-" + randomBytes(16).toString("hex");
      const options = create
        ? await webauthn.generateRegistrationOptions({
            rpID, rpName: "InviteAll", userName: "InviteAll " + account.slice(-8),
            authenticatorSelection: { residentKey: "required", userVerification: "required" },
            supportedAlgorithmIDs: [-7, -257],
          })
        : await webauthn.generateAuthenticationOptions({ rpID, userVerification: "required" });
      const nonce = randomBytes(24).toString("hex");
      if (pending.size >= 2048) pending.delete(pending.keys().next().value);
      pending.set(nonce, { create, account, challenge: options.challenge, until: Date.now()+180000 });
      res.setHeader("Set-Cookie", "passkey=" + nonce + "; HttpOnly; SameSite=Strict; Path=/passkey; Max-Age=180" + (origin.startsWith("https:") ? "; Secure" : ""));
      return json(200, options);
    }
    const nonce = req.headers.cookie?.match(/(?:^|; *)passkey=([a-f0-9]{48})(?:;|$)/)?.[1];
    const attempt = pending.get(nonce);
    pending.delete(nonce);
    if (!attempt || attempt.until < Date.now()) return json(401);
    const args = { response: data, expectedChallenge: attempt.challenge, expectedRPID: rpID,
      expectedOrigin: origin, requireUserVerification: true };
    let account;
    try {
      if (attempt.create) {
        const result = await webauthn.verifyRegistrationResponse(args);
        if (!result.verified) return json(401);
        account = attempt.account;
        store.addPasskey(account, result.registrationInfo.credential);
      } else {
        const saved = store.passkey(data.id);
        if (!saved) return json(401);
        const result = await webauthn.verifyAuthenticationResponse({
          ...args, credential: { id: data.id, publicKey: new Uint8Array(saved.publickey), counter: saved.counter },
        });
        if (!result.verified || !store.advance(data.id, saved.counter, result.authenticationInfo.newCounter))
          return json(401);
        account = saved.account;
      }
    } catch { return json(401); }
    res.setHeader("Set-Cookie", accounts.session(account));
    return json(200);
  };
};
