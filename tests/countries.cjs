// Finding and picking a country by typing, as people really write them.
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const { launch } = require("./browser.cjs");
async function run() {
  const browser = await launch();
  try {
    const p = await browser.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.setViewport({ width: 390, height: 820, hasTouch: true, isMobile: true });
    await p.evaluateOnNewDocument(() => {
      window.Invite = { post(s) { if (JSON.parse(s).action === "load") setTimeout(() => receive("loaded", null), 1); } };
    });
    await p.goto(pathToFileURL(path.resolve(__dirname, "../web/index.html")).href);
    await p.waitForFunction("ready");
    const shown = () => p.evaluate(() => [...document.querySelectorAll("[data-region]")]
      .filter((n) => n.getClientRects().length).map((n) => n.dataset.region));
    const first = {
      India: "IN", "india ": "IN", ind: "IN", IN: "IN", Inida: "IN", UAE: "AE", "u.a.e": "AE", dubai: "AE", "united arab": "AE", emirates: "AE",
      USA: "US", us: "US", america: "US", UK: "GB", england: "GB", "united k": "GB", turkey: "TR", "Türkiye": "TR", saudi: "SA", saudia: "SA", KSA: "SA",
      "cote d'ivoire": "CI", "ivory coast": "CI", philipines: "PH", malasia: "MY", singapor: "SG", oman: "OM", niger: "NE", nigeria: "NG",
      "+91": "IN", "0091": "IN", 971: "AE", "٩٧١": "AE", "+1": "US", 44: "GB", "+ 966": "SA",
      "الهند": "IN", "الامارات": "AE", "الإمارات": "AE", "السعودية": "SA", "السعوديه": "SA", "أمريكا": "US", "امريكا": "US", "بريطانيا": "GB", "مصر": "EG", "هند": "IN", "سعودية": "SA",
    };
    for (const arabic of [false, true]) {
      await p.evaluate((a) => { closeSheet(); ar = a; prefs(); }, arabic);
      const all = await shown();
      assert.ok(all.length > 200);
      for (const [query, code] of Object.entries(first)) {
        await p.evaluate((q) => searchCountries(q), query);
        assert.equal((await shown())[0], code, query + (arabic ? " in Arabic" : ""));
      }
      // Exact searches stay short, and nonsense finds nothing.
      await p.evaluate(() => searchCountries("oman"));
      assert.ok((await shown()).length < 4);
      for (const query of ["zzzz", "+999", "!!"]) {
        await p.evaluate((q) => searchCountries(q), query);
        assert.deepEqual(await shown(), [], query);
        assert.equal(await p.evaluate("el('noCountries').hidden"), false);
      }
      await p.evaluate(() => searchCountries(""));
      assert.deepEqual(await shown(), all, "clearing the search restores the list");
    }
    // Type and tap, then type and press Enter, from every place that asks.
    for (const [after, end] of [["", "setup"], ["continue", "privacy"], ["sync", "setup"]])
      for (const [query, code, enter] of [["uae", "AE", false], ["united kingdom", "GB", true]]) {
        await p.evaluate((a) => { closeSheet(); ar = false; state.country = state.code = ""; go("setup"); prefs(a); }, after);
        await new Promise((r) => setTimeout(r, 400));
        await p.tap("#countryQ");
        await p.keyboard.type(query);
        if (enter) await p.keyboard.press("Enter");
        else await p.tap(`[data-region=${code}]`);
        assert.deepEqual(await p.evaluate("[state.country, state.code, page]"), [code, code === "AE" ? "+971" : "+44", end]);
        assert.equal(await p.evaluate("!!el('countryQ')"), false);
        if (after === "sync") assert.match(await p.$eval("#modal", (e) => e.textContent), /Import contacts/);
      }
    // Enter with nothing typed must not choose a country.
    await p.evaluate(() => { closeSheet(); prefs(); });
    await p.focus("#countryQ");
    await p.keyboard.press("Enter");
    assert.equal(await p.evaluate("!!el('countryQ')"), true);
    assert.deepEqual(errors, []);
    console.log("Country search and selection checks passed");
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
