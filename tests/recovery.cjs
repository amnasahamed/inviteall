// Greetings, storage warnings and cover photos picked behind the device lock.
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
    await p.setOfflineMode(true);
    await p.evaluateOnNewDocument(() => {
      window.outbox = [];
      const guests = [{ id: 1, en: "Dr. Ahmed Khan", arab: "د. أحمد خان", phone: "+971501234567", alt: "", group: 0 }];
      const events = [{ id: 1, name: "Amna & Omar", date: "2027-05-22", url: "https://example.com/a", status: {},
        lang: 0, msg: "Dear {first_name}, {link}", msgAR: "أهلًا {first_name} {link}", theme: 0, ids: [1] }];
      const saved = { ar: false, eid: 1, state: { guests, events, custom: [], channel: 0, country: "AE", code: "+971",
        languageChosen: true, lock: true, templates: [], next: 2, onboarded: true, sentTip: true } };
      window.Invite = { post(s) {
        const m = JSON.parse(s);
        outbox.push(m);
        if (m.action === "load") setTimeout(() => receive("loaded", JSON.stringify(saved)), 1);
      } };
    });
    await p.goto(pathToFileURL(path.resolve(__dirname, "../web/index.html")).href);
    await p.waitForFunction("ready && authReason === 'unlock'");
    await p.evaluate(() => receive("auth", true));

    const greetings = {
      "Sara Ali": "Sara",
      Hana: "Hana",
      "Dr. Ahmed Khan": "Dr. Ahmed",
      "Dr.Ahmed Khan": "Dr.Ahmed",
      "Prof. Dr. Lina Saleh": "Prof. Dr. Lina",
      "Mr Thomas": "Mr Thomas",
      "Mr & Mrs Thomas": "Mr & Mrs Thomas",
      "Mr. and Mrs. John Thomas": "Mr. and Mrs. John Thomas",
      "Ahmed & Fatima Khan": "Ahmed & Fatima",
      "Ahmed Khan and Sara Ali": "Ahmed and Sara",
      "Omar + family": "Omar + family",
      "Andy Sand": "Andy",
      "K Muhammed": "K Muhammed",
      "Abdul Rahman Ali": "Abdul Rahman",
      Dr: "Dr",
      "": "",
      "د. أحمد خان": "د. أحمد",
      "الدكتورة ليلى حسن": "الدكتورة ليلى",
      "عبد الله المنصوري": "عبد الله",
      "أبو محمد": "أبو محمد",
      "أحمد و سارة": "أحمد و سارة",
      "سارة علي": "سارة",
    };
    assert.deepEqual(await p.evaluate((all) => Object.fromEntries(all.map((n) => [n, firstName(n)])), Object.keys(greetings)), greetings);
    assert.match(await p.evaluate("personal(guest(1))"), /^Dear Dr\. Ahmed,/);
    assert.match(await p.evaluate("formatted(guest(1), ev(), 1).text"), /^أهلًا د\. أحمد /);
    // The guest's own greeting name still wins.
    assert.match(await p.evaluate("guest(1).salute = 'Doctor'; personal(guest(1))"), /^Dear Doctor,/);

    // The warning goes away only once a save works again.
    const storage = () => p.$eval("#storage", (e) => e.textContent);
    await p.evaluate(() => receive("saveError"));
    assert.match(await storage(), /Session only/);
    await p.evaluate(() => { outbox.length = 0; save(); });
    assert.equal(await p.evaluate("outbox.filter((m) => m.action === 'save').length"), 1, "a failed save is retried");
    assert.match(await storage(), /Session only/);
    await p.evaluate(() => receive("saved"));
    assert.match(await storage(), /Stored locally/);

    // Android opens the picker as another app, which locks InviteAll first.
    await p.evaluate(() => { eventForm(1); el("url").value = "https://example.com/changed"; });
    const [picker] = await Promise.all([p.waitForFileChooser(), p.evaluate(() => choosePhoto())]);
    await p.evaluate(() => receive("background"));
    assert.equal(await p.evaluate("!!el('evForm')"), false);
    await picker.accept([path.resolve(__dirname, "../web/art/icon.png")]);
    await p.waitForFunction("!!draft.photo");
    assert.equal(await p.evaluate("el('app').dataset.p"), "locked", "a photo must not open the locked app");
    await p.evaluate(() => { outbox.length = 0; receive("foreground"); receive("auth", true); });
    assert.equal(await p.evaluate("!!el('paper').querySelector('img')"), true);
    assert.equal(await p.evaluate("el('url').value"), "https://example.com/changed");
    assert.match(await p.evaluate("JSON.parse(outbox.findLast((m) => m.action === 'save').json).state.work.photo"), /^data:image\/jpeg/);

    // A photo that arrives after the draft was discarded changes nothing.
    const [late] = await Promise.all([p.waitForFileChooser(), p.evaluate(() => choosePhoto())]);
    await p.evaluate(() => exitEditor(true));
    await late.accept([path.resolve(__dirname, "../web/art/icon.png")]);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await p.evaluate("!!state.work || !!ev().photo"), false);
    assert.deepEqual(errors, []);
    console.log("Greeting, storage warning and locked photo checks passed");
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
