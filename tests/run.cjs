// Runs every suite, a few at a time. Name some to run only those:
// npm test -- flows plans
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const helpers = ["run", "browser"];
const all = fs.readdirSync(__dirname).filter((f) => f.endsWith(".cjs"))
  .map((f) => f.slice(0, -4)).filter((name) => !helpers.includes(name));
const names = process.argv.slice(2);
const unknown = names.filter((name) => !all.includes(name));
if (unknown.length) {
  console.error("No such suite: " + unknown.join(", ") + ". Choose from " + all.join(", "));
  process.exit(1);
}
const queue = names.length ? names : all;
const failed = [];
function suite(name) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [
      "--disable-warning=ExperimentalWarning", path.join(__dirname, name + ".cjs"),
    ]);
    let output = "", late = false;
    // A suite that stops responding must fail, not hold up a release.
    const timer = setTimeout(() => {
      late = true;
      child.kill("SIGKILL");
    }, 120000);
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) failed.push(name);
      console.log(`${code === 0 ? "ok  " : "FAIL"} ${name}${late ? " (timed out)" : ""}\n${output.trim().replace(/^/gm, "     ")}`);
      resolve();
    });
  });
}
async function work() {
  while (queue.length) await suite(queue.shift());
}
const workers = Math.max(1, Math.min(4, os.availableParallelism()));
Promise.all(Array.from({ length: workers }, work)).then(() => {
  console.log(failed.length ? "\nFailed: " + failed.join(", ") : "\nAll suites passed");
  process.exitCode = failed.length ? 1 : 0;
});
