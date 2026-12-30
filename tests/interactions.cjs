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
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await ev("go('home')");
    assert.equal(await p.evaluate(() => document.getAnimations().some(
      a => a.effect.getTiming().iterations === Infinity)), false, "empty dashboard must stop drawing");
    await ev("go('setup');selectCountry('GB');prefs()");
    async function drag(dy) {
      const { x, y, width } = await (await p.$(".sheetTop")).boundingBox();
      await p.mouse.move(x + width / 2, y + 12);
      await p.mouse.down();
      await p.mouse.move(x + width / 2, y + 12 + dy, { steps: 5 });
      await p.mouse.up();
    }
    await wait(380);
    await drag(25);
    assert.equal(await ev("!!el('shade')"), true);
    await wait(380);
    await drag(135);
    assert.equal(await ev("!!el('shade')"), false);
    assert.equal(
      await ev("!!document.querySelector('.outShade[inert]')"),
      true,
    );
    await wait(300);
    assert.equal(await ev("!!document.querySelector('.outShade')"), false);
    await ev("syncNow()");
    assert.equal(await ev("!!document.querySelector('.loadingRows')"), true);
    await ev(
      "receive('contacts',Array.from({length:8},(_,i)=>({name:'Guest '+i,phones:['+1415555010'+i]})));commitImport();go('home');eventForm();el('en').value='Amal & Omar';el('url').value='https://example.com';changeStage(1)",
    );
    assert.ok(await ev("el('evForm').getAnimations().length>0"));
    await ev("changeStage(0);changeStage(1);saveEvent();pickPeople(-1)");
    assert.ok(await ev("!!el('pickCount').querySelector('.reel')"));
    await ev(
      "commitSelection();closeSheet();go('quick');mark(1,2);handoff(2);receive('background');receive('foreground')",
    );
    assert.deepEqual(await ev("count()"), [6, 1, 1]);
    assert.match(await ev("el('toast').innerText"), /25% reviewed/);
    assert.ok(await ev("el('toast').querySelector('.av')!==null"));
    assert.ok(await ev("!!document.querySelector('.milestone')"));
    await ev("undo();mark(2,2)");
    assert.doesNotMatch(await ev("el('toast').innerText"), /25%/);
    await ev(
      "go('contacts');contactForm();el('cn').value='Example';el('cp').value='12';document.querySelector('dialog form').requestSubmit()",
    );
    assert.equal(await ev("el('cp').getAttribute('aria-invalid')"), "true");
    await ev("closeSheet();state.lock=true;receive('background')");
    assert.equal(
      await ev("document.querySelectorAll('.outShade,.depart,.fleck').length"),
      0,
    );
    await ev(
      "receive('foreground');receive('auth',true);go('settings');motion.toggle('reduceMotion');prefs();closeSheet()",
    );
    assert.equal(await ev("document.getAnimations().length"), 0);
    assert.deepEqual(errors, []);
    console.log(
      "Sheet drag, editor, selection, milestone, validation and reduced-motion checks passed",
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
