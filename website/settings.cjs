const os = require("node:os"),
  path = require("node:path");
const { loadKey } = require("./key.cjs");
function settings(env = process.env) {
  const mode = env.PLAN_MODE || "test";
  if (!["test", "live"].includes(mode))
    throw Error("PLAN_MODE must be test or live");
  return {
    mode,
    key: loadKey(mode),
    file: env.PLAN_DB || path.join(os.homedir(), ".inviteall-plans.db"),
    id: env.RAZORPAY_KEY_ID,
    secret: env.RAZORPAY_KEY_SECRET,
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
    adminToken: env.ADMIN_TOKEN,
    origin: env.PUBLIC_ORIGIN,
  };
}
module.exports = { settings };
