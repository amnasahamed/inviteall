// Runs website/server.cjs on Cloudflare. One Durable Object holds the server and
// its database, so orders and activations stay in order, exactly as on Node.
import { DurableObject } from "cloudflare:workers";
import { handleAsNodeRequest } from "cloudflare:node";
import server from "../website/server.cjs";
import { settings } from "../website/settings.cjs";
import { openStore } from "../website/store.cjs";
import index from "../website/index.html";
import admin from "../website/admin.html";
import privateLogin from "../website/private.html";
import connected from "../website/connected.html";
import css from "../website/site.css";
import icon from "../web/art/icon.png";
import logo from "../web/art/Signature.svg";
import sans from "../web/fonts/nunito-latin-700-normal.woff2";
import serif from "../web/fonts/cormorant-garamond-latin-600-normal.woff2";
const files = {
  "index.html": index,
  "admin.html": admin,
  "connected.html": connected,
  "private.html": privateLogin,
  "site.css": css,
  "../web/art/icon.png": icon,
  "../web/art/Signature.svg": logo,
  "../web/fonts/nunito-latin-700-normal.woff2": sans,
  "../web/fonts/cormorant-garamond-latin-600-normal.woff2": serif,
};
// The few node:sqlite calls store.cjs makes.
const database = (sql) => ({
  exec: (text) => void sql.exec(text),
  prepare: (text) => ({
    all: (...values) => sql.exec(text, ...values).toArray(),
    get: (...values) => sql.exec(text, ...values).toArray()[0],
    run: (...values) => void sql.exec(text, ...values),
  }),
  close() {},
});
let port = 1024; // A restarted object can share memory with the one before it.
export class Plans extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const config = settings();
    if (!config.origin) throw Error("Set PUBLIC_ORIGIN");
    this.port = ++port;
    server({
      ...config,
      store: openStore({ ...config, db: database(ctx.storage.sql) }),
      read: (name) => Buffer.from(files[name]),
    }).listen(this.port);
  }
  fetch(request) {
    return handleAsNodeRequest(this.port, request);
  }
}
export default {
  fetch(request, env) {
    const known = new Request(request);
    known.headers.set("Host", new URL(request.url).host);
    known.headers.set("CF-IPCountry", request.cf?.country || "XX");
    return env.PLANS.get(env.PLANS.idFromName("plans")).fetch(known);
  },
};
