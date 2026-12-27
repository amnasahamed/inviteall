// Finds Chrome on a Mac, on Linux and in CI. Set CHROME to use another one.
const fs = require("node:fs");
const places = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/opt/pw-browsers/chromium",
];
exports.launch = () => {
  const executablePath = process.env.CHROME || places.find((p) => fs.existsSync(p));
  if (!executablePath) throw Error("Install Google Chrome, or set CHROME to its path.");
  // Chrome refuses to start as root, as in most containers, with its sandbox on.
  const root = process.getuid?.() === 0;
  return require("puppeteer-core").launch({
    executablePath,
    args: ["--allow-file-access-from-files", ...(root ? ["--no-sandbox"] : [])],
  });
};
