// Activate a user from the terminal, using the same database as the server.
//   node website/admin.cjs grant <Google email or installation ID> <pass|lifetime> [--days 30] [--note "Name"]
//   node website/admin.cjs list [search]
//   node website/admin.cjs reset-phones <email>   free up all three phone slots
//   node website/admin.cjs forget <email>         delete the account
const { parseArgs } = require("node:util");
const { settings } = require("./settings.cjs");
const { openStore } = require("./store.cjs");
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { days: { type: "string" }, note: { type: "string" } },
});
const [action, who = "", plan] = positionals;
const { key, mode, file } = settings();
const day = (s) => (s ? new Date(s * 1000).toISOString().slice(0, 10) : "never");
const open = () => openStore({ file, key, mode });
if (action === "grant") {
  if (!key) throw Error("No signing key. Run node website/key.cjs --" + mode);
  const g = open().grant({
    [who.includes("@") ? "account" : "device"]: who,
    plan,
    days: values.days === undefined ? undefined : Number(values.days),
    note: values.note,
    source: "admin",
  });
  console.log(
    `${mode} · ${g.plan} · expires ${day(g.expires)}\n\n` +
      (g.code ||
        `Ask ${g.account} to open Settings → Your plan → Sign in with Google.`),
  );
} else if (action === "list")
  console.table(
    open()
      .list(who)
      .map((g) => ({
        created: day(g.created_at),
        owner: g.account || g.device,
        plan: g.plan,
        expires: day(g.expires),
        source: g.source,
        payment: g.payment_id,
        note: g.note,
        refunded: !!g.refunded,
      })),
  );
else if (["reset-phones", "forget"].includes(action) && who.includes("@")) {
  open()[action === "forget" ? "forget" : "resetPhones"](who.toLowerCase());
  console.log(`Done: ${action} ${who}`);
} else
  console.log(
    "Usage: admin.cjs grant <email or installation ID> <pass|lifetime> [--days n] [--note text] | list [search] | reset-phones <email> | forget <email>",
  );
