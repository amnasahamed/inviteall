// Exercise the bundled interface with no network or real address book.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const { launch } = require("./browser.cjs");

async function test() {
  const browser = await launch();
  const issues = [];
  const screens = {
    welcome: () => {},
    setup: () => go("setup"),
    privacy: () => { selectCountry("US"); go("privacy"); },
    home: () => go("home"),
    contacts: () => go("contacts"),
    add: () => contactForm(),
    settings: () => { closeSheet(); go("settings"); },
    plan: () => showPlan(),
    event: () => { closeSheet(); go("home"); eventForm(); },
    review: () => {
      go("contacts");
      receive("contacts", [{ name: "Test Guest", phones: ["+14155550123"] }]);
    },
    list: () => { commitImport(); go("contacts"); },
    message: () => {
      go("home");
      eventForm();
      el("en").value = "Lana & Adam";
      el("url").value = "https://example.org/invite";
      changeStage(1);
      el("text").value = "Hello {first_name}, please join us! {link}";
    },
    audience: () => saveEvent(),
    dashboard: () => { pickPeople(-1); commitSelection(); go("home"); },
    guests: () => go("guests", eid),
    quick: () => go("quick", eid),
  };
  try {
    for (const theme of ["light", "dark"]) for (const lang of ["en", "ar"]) {
      const page = await browser.newPage();
      page.on("pageerror", error => issues.push(error.message));
      await page.setOfflineMode(true);
      await page.setViewport({ width: 375, height: 735 });
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: theme }, { name: "prefers-reduced-motion", value: "reduce" }]);
      await page.evaluateOnNewDocument(() => { window.Invite = { post() {} }; });
      await page.goto(pathToFileURL(require.resolve("../web/index.html")).href);
      await page.evaluate(fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"));
      await page.evaluate(lang => { receive("loaded", null); setLang(lang === "ar" ? 1 : 0); }, lang);
      for (const [name, open] of Object.entries(screens)) {
        await page.evaluate(open);
        const result = await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
          const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
          const { violations } = await axe.run(document, { runOnly: { type: "tag", values: tags } });
          const findings = violations.map(v => v.id + " " + v.nodes.map(n => n.target.join(" ")).join(", "));
          for (const el of document.querySelectorAll("button, a, summary, select, input, textarea")) {
            if (el.closest("[inert]") || !el.getClientRects().length) continue;
            const target = el.matches("[type=checkbox],[type=radio]") ? el.closest("label") || el : el;
            const { width, height } = target.getBoundingClientRect();
            if (Math.min(width, height) < 47.99)
              findings.push("Small target " + (el.id || el.className || el.tagName) + " " + Math.round(width) + "x" + Math.round(height));
          }
          return findings;
        });
        if (result.length) issues.push({ theme, lang, name, result });
      }
      await page.close();
    }
    assert.deepEqual(issues, []);
    console.log("Light and dark English and Arabic accessibility and touch targets passed on " + Object.keys(screens).length + " screens");
  } finally {
    await browser.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
