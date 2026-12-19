const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const puppeteer = require("puppeteer-core");
async function run() {
  const browser = await puppeteer.launch({
    executablePath:
      process.env.CHROME ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    args: ["--allow-file-access-from-files"],
  });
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
    await p.click(".welcome .cta");
    assert.equal(await ev("page"), "setup");
    await p.click(".setup .item");
    await p.type("#countryQ", "971");
    await p.click("[data-region=AE]");
    assert.equal(await ev("state.country"), "AE");
    await p.click(".setup .cta");
    assert.match(
      await ev("el('privacyTitle').textContent"),
      /We respect your privacy/,
    );
    assert.match(
      await ev("el('app').innerText"),
      /never upload them to our servers/,
    );
    assert.equal(await ev("outbox.some(m=>m.action==='contacts')"), false);
    await ev("receive('back')");
    assert.equal(await ev("page"), "setup");
    await p.click(".setup .cta");
    await p.click(".privacyCard .cta");
    assert.equal(await ev("outbox.at(-1).action"), "contacts");
    await ev("receive('denied')");

    assert.equal(await ev("state.guests.length"), 0);
    assert.match(await ev("el('modal').innerText"), /Allow Contacts/);
    await ev("syncInfo(true)");
    assert.match(
      await ev("el('modal').innerText"),
      /selected guest’s phone number/,
    );
    await ev("syncNow()");
    assert.equal(await ev("outbox.at(-1).action"), "contacts");
    const contacts = [
      { name: "Amal Saeed", phones: ["0501234567", "+971 55 1234567"] },
      { name: "Amal Saeed", phones: ["+971501234567"] },
      { name: "Omar", phones: ["+1 415 555 0142"] },
      { name: "<img onerror=alert(0)>", phones: ["+442079460018"] },
    ];
    await p.evaluate((rs) => receive("contacts", rs), contacts);
    assert.equal(await ev("state.guests.length"), 0);
    await ev("commitImport()");
    assert.equal(await ev("state.guests.length"), 3);
    assert.equal(await ev("state.guests[0].phone"), "+971501234567");
    await ev("eventForm()");
    await p.type("#en", "Hana & Ali");
    await p.type("#url", "https://example.com/event?a=1&b=2");
    await p.click(".foot button[type=submit]");
    await p.waitForSelector("#text", { timeout: 2000 });
    await p.click(".foot button[type=submit]");
    await p.waitForSelector("#pickCount", { timeout: 2000 });
    await ev("pickPeople(-1);commitSelection()");
    assert.equal(await ev("page"), "guests");
    await ev("closeSheet();handoff(1,1)");
    assert.equal(await ev("outbox.at(-1).number"), "971551234567");
    assert.match(await ev("outbox.at(-1).text"), /Dear Amal,/);
    await ev("receive('failed')");
    assert.deepEqual(await ev("count()"), [3, 0, 0]);
    await ev("state.channel=1;handoff(2)");
    assert.equal(await ev("outbox.at(-1).business"), true);
    await ev(
      "receive('background');receive('foreground');receive('foreground')",
    );
    assert.deepEqual(await ev("count()"), [2, 1, 0]);
    await p.click("#toast button");
    assert.deepEqual(await ev("count()"), [3, 0, 0]);
    await ev("go('quick')");
    async function swipe(dx, cancel = false) {
      const { x, y, width, height } = await (await p.$("#swipe")).boundingBox();
      const cx = x + width / 2,
        cy = y + height / 2;
      await p.mouse.move(cx, cy);
      await p.mouse.down();
      await p.mouse.move(cx + dx, cy, { steps: 5 });
      if (cancel)
        await ev(
          "document.querySelector('#swipe .noteCard').dispatchEvent(new PointerEvent('pointercancel',{pointerId:1}))",
        );
      await p.mouse.up();
    }
    await swipe(-32);
    await swipe(-109, true);
    assert.deepEqual(await ev("count()"), [3, 0, 0]);
    await swipe(-104);
    assert.deepEqual(await ev("count()"), [2, 0, 1]);
    assert.equal(
      await ev(
        "el('toast').getBoundingClientRect().bottom<=document.querySelector('.foot').getBoundingClientRect().top",
      ),
      true,
    );
    await ev("undo();state.haptics=false;outbox.length=0");
    await p.emulateMediaFeatures([
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);
    await ev("render()");
    await swipe(105);
    assert.equal(await ev("!!pending || !!el('shade')"), true);
    await ev("if(pending)receive('failed');closeSheet()");
    await swipe(-110);
    assert.deepEqual(await ev("count()"), [2, 0, 1]);
    assert.equal(await ev("outbox.some(m=>m.action==='feedback')"), false);
    assert.equal(await ev("document.getAnimations().length"), 0);
    await ev("undo();mark(1,2);mark(2,2);mark(3,2)");
    assert.match(await ev("el('app').innerText"), /Guest list reviewed/);
    await ev("undo();undo();undo();state.haptics=true");
    await p.emulateMediaFeatures([]);
    await ev("mark(2,2);go('quick');mark(1,1);go('contacts')");
    await p.evaluate((rs) => receive("contacts", rs), contacts);
    await ev("commitImport()");
    assert.deepEqual(await ev("count()"), [1, 1, 1]);
    assert.equal(await ev('document.querySelectorAll("#list img").length'), 0);
    const stored = await ev("outbox.filter(x=>x.action==='save').at(-1).json");
    await p.reload();
    await p.waitForSelector(".welcome .cta");
    await p.evaluate((v) => receive("loaded", v), stored);
    assert.deepEqual(await ev("count()"), [1, 1, 1]);
    await ev(
      "go('settings');requestLock();receive('auth',true);receive('background');receive('foreground')",
    );
    assert.equal(await ev("blocked"), true);
    await ev("receive('auth',true);toggleLang()");
    assert.equal(await ev("blocked"), false);
    for (const width of [320, 393, 430]) {
      await p.setViewport({ width, height: 790 });
      for (const page of ["home", "guests", "quick", "contacts", "settings"]) {
        await ev("go('" + page + "')");
        assert.equal(await ev("el('phone').dir"), "rtl");
        assert.ok(
          await ev('document.querySelector("main").scrollWidth<=innerWidth+1'),
          page,
        );
      }
    }
    await ev(
      "go('contacts');contactForm();el('cn').value='لينا';el('cp').value='٠٥٠٩٨٧٦٥٤٣';document.querySelector('dialog form').requestSubmit()",
    );
    assert.equal(await ev("state.guests.at(-1).phone"), "+971509876543");
    await ev("resetAll()");
    assert.equal(await ev("state.guests.length"), 0);
    assert.deepEqual(errors, []);
    console.log("Offline UI and bridge contract tests passed");
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
