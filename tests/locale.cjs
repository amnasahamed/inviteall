const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const { launch } = require("./browser.cjs");
async function run() {
  const browser = await launch();
  try {
    const p = await browser.newPage();
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    p.on("console", (msg) => {
      if (msg.type() === "error") console.log(msg.text());
    });
    await p.setOfflineMode(true);
    await p.setViewport({ width: 390, height: 820 });
    await p.evaluateOnNewDocument(() => {
      window.outbox = [];
      window.Invite = {
        post: (s) => {
          let m = JSON.parse(s);
          outbox.push(m);
          if (m.action === "load") setTimeout(() => receive("loaded", null), 1);
        },
      };
    });
    await p.goto(
      pathToFileURL(path.resolve(__dirname, "../web/index.html")).href,
    );
    const ev = (s) => p.evaluate(s);
    await p.waitForSelector(".welcome .cta", { timeout: 3000 });
    const text = () => ev("el('app').innerText");
    const noArabic = async () =>
      assert.doesNotMatch(await text(), /[\u0600-\u06ff]|Arabic/);
    await noArabic();
    assert.equal(await ev("document.getAnimations().length"), 0,
      "show the complete welcome screen immediately at launch");
    assert.equal(await ev("document.querySelectorAll('.satellite .face').length"), 8);
    await p.click(".welcome .cta");
    await ev("go('welcome')");
    assert.equal(await ev("getComputedStyle(document.querySelector('.portraitRing')).animationName"), "guestDrift",
      "navigation back to welcome retains its animation");
    assert.equal(await ev("document.getAnimations().some(a => !isFinite(a.effect.getTiming().iterations))"), false,
      "decorative motion must stop when the welcome screen is idle");
    await p.click(".welcome .cta");
    await noArabic();
    await p.click(".setup .cta");
    assert.equal(await ev("!!el('countryQ')"), true);
    await p.type("#countryQ", "Canada");
    await p.click("[data-region=CA]");
    await p.click(".privacyCard .plain");
    assert.equal(await ev("outbox.some(m=>m.action==='contacts')"), false);
    assert.deepEqual(await ev("[page,state.country,state.code]"), [
      "home",
      "CA",
      "+1",
    ]);
    await ev("go('settings')");
    await noArabic();
    await p.click(".box .item");
    await p.type("#countryQ", "United States");
    await p.click("[data-region=US]");
    assert.deepEqual(await ev("[state.country,state.code]"), ["US", "+1"]);
    await ev("eventForm()");
    await noArabic();
    await ev(
      "el('en').value='A & B';el('url').value='https://example.com';changeStage(1)",
    );
    await noArabic();
    await ev("exitEditor(true);go('contacts');contactForm()");
    assert.equal(await ev("!!el('cnAr')"), false);
    await ev("closeSheet();go('settings')");
    await p.click(".box .item:nth-child(2)");
    await p.click("dialog .item:nth-last-child(1)");
    assert.equal(await ev("ar&&el('phone').dir==='rtl'"), true);
    await ev(
      "go('contacts');contactForm();el('cn').value='Hana';el('cnAr').value='هناء';el('cp').value='+14155550110';document.querySelector('dialog form').requestSubmit();go('settings');selectCountry('AE');setLang(0);go('contacts');contactForm(1)",
    );
    assert.equal(await ev("!!el('cnAr')"), false);
    await ev("document.querySelector('dialog form').requestSubmit()");
    assert.equal(await ev("guest(1).arab"), "هناء");
    const saved = await ev("lastSave");
    await p.reload();
    await p.waitForSelector(".welcome .cta");
    await p.evaluate((s) => receive("loaded", s), saved);
    assert.deepEqual(await ev("[ar,state.country,state.code,arabicTools()]"), [
      false,
      "AE",
      "+971",
      false,
    ]);
    await ev(
      "for(let i=2;i<=6;i++)state.guests.push({id:i,en:'Guest '+i,phone:'+1415555011'+i});state.events=[{id:1,name:'A & B',status:{},type:0}];migrate();go('home')",
    );
    const orig = await ev("document.querySelector('.faces').innerText");
    await p.waitForFunction(
      (s) => document.querySelector(".faces").innerText !== s,
      { timeout: 6500 },
      orig,
    );
    assert.deepEqual(await ev("members().map(g=>g.id)"), [1, 2, 3, 4, 5, 6]);
    await p.emulateMediaFeatures([
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);
    await ev("go('welcome')");
    assert.equal(await ev("document.getAnimations().length"), 0);
    assert.deepEqual(errors, []);
    console.log("Country, language, persistence and rotation checks passed");
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
