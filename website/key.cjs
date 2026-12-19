const fs = require("node:fs"),
  crypto = require("node:crypto"),
  path = require("node:path");
const file = path.join(
  require("node:os").homedir(),
  ".inviteall-razorpay-test.pem",
);
if (require.main === module) {
  let key = null;
  if (process.argv.includes("--pilot")) {
    if (!fs.existsSync(file))
      fs.writeFileSync(
        file,
        crypto
          .generateKeyPairSync("ec", { namedCurve: "prime256v1" })
          .privateKey.export({ format: "pem", type: "pkcs8" }),
        { flag: "wx", mode: 0o600 },
      );
    key = crypto
      .createPublicKey(fs.readFileSync(file))
      .export({ format: "jwk" });
  }
  fs.writeFileSync(
    path.join(__dirname, "../web/pilot.js"),
    "const pilotKey = " + JSON.stringify(key) + ";\n",
  );
}
module.exports = file;
