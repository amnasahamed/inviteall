// Activate a user from the terminal, using the same database as the server.
//   node website/admin.cjs grant <installation ID> <pass|lifetime> [--days 30] [--note "Name"]
//   node website/admin.cjs list [search]
const { parseArgs } = require("node:util");
const { settings } = require("./settings.cjs");
const { openStore } = require("./store.cjs");
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { days: { type: "string" }, note: { type: "string" } },
});
const [action, device, plan] = positionals;
const { key, mode, file } = settings();
const day = (s) => (s ? new Date(s * 1000).toISOString().slice(0, 10) : "never");
if (action === "grant") {
  if (!key) throw Error("No signing key. Run node website/key.cjs --" + mode);
  const g = openStore({ file, key, mode }).grant({
    device,
    plan,
    days: values.days === undefined ? undefined : Number(values.days),
    note: values.note,
    source: "admin",
  });
  console.log(`${mode} · ${g.plan} · expires ${day(g.expires)}\n\n${g.code}`);
} else if (action === "list")
  console.table(
    openStore({ file, key, mode })
      .list(device)
      .map((g) => ({
        created: day(g.created_at),
        device: g.device,
        plan: g.plan,
        expires: day(g.expires),
        source: g.source,
        payment: g.payment_id,
        note: g.note,
        refunded: !!g.refunded,
      })),
  );
else console.log("Usage: admin.cjs grant <installation ID> <pass|lifetime> [--days n] [--note text] | list [search]");
