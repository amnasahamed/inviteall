// Creates the signing key and writes the matching public key into the app.
//   node website/key.cjs --live        store builds, activation on Android only
//   node website/key.cjs --live --ios  also enable activation on iPhone (see README)
//   add --site https://pay.example.com to offer Google sign-in in the Android app
//   node website/key.cjs --test        private testing with Razorpay test keys
//   node website/key.cjs               turn activation off
const fs = require("node:fs"),
  crypto = require("node:crypto"),
  os = require("node:os"),
  path = require("node:path");
const keyFile = (mode) => path.join(os.homedir(), `.inviteall-plan-${mode}.pem`);
function loadKey(mode) {
  if (process.env.PLAN_SIGNING_KEY)
    return process.env.PLAN_SIGNING_KEY.replaceAll("\\n", "\n");
  return fs.existsSync(keyFile(mode))
    ? fs.readFileSync(keyFile(mode), "utf8")
    : null;
}
module.exports = { keyFile, loadKey };
if (require.main === module) {
  const mode = process.argv.includes("--live")
    ? "live"
    : process.argv.includes("--test")
      ? "test"
      : null;
  const output = path.join(__dirname, "../web/activation.js");
  const before = /^const activation = (.*);$/m.exec(
    fs.readFileSync(output, "utf8"),
  );
  const previous = before && JSON.parse(before[1]);
  let config = null;
  if (mode) {
    const file = keyFile(mode);
    if (!fs.existsSync(file)) {
      // A replacement key would reject every code already sold.
      if (mode === "live" && previous?.mode === "live")
        throw Error(
          `The app already has a live key. Restore ${file} from your backup.`,
        );
      fs.writeFileSync(
        file,
        crypto
          .generateKeyPairSync("ec", { namedCurve: "prime256v1" })
          .privateKey.export({ format: "pem", type: "pkcs8" }),
        { flag: "wx", mode: 0o600 },
      );
      console.log("Created " + file);
    }
    const { kty, crv, x, y } = crypto
      .createPublicKey(fs.readFileSync(file))
      .export({ format: "jwk" });
    const at = process.argv.indexOf("--site");
    const site =
      at > 0 ? process.argv[at + 1] : previous?.mode === mode && previous.site;
    if (site && (!site.startsWith("https://") || new URL(site).origin !== site))
      throw Error("--site must look like https://pay.example.com");
    // scripts/play.sh expects mode first.
    config = {
      mode,
      ios: process.argv.includes("--ios"),
      ...(site ? { site } : {}),
      key: { kty, crv, x, y },
    };
    console.log("Google sign-in in the app: " + (site || "off"));
    console.log(
      "Back up " + file + ". Without it, no new codes will work in this build.",
    );
  }
  fs.writeFileSync(
    output,
    "const activation = " + JSON.stringify(config) + ";\n",
  );
  console.log("Activation: " + (mode || "off"));
}
