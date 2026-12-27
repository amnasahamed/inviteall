// Backup and restore: contents, encryption, hostile files, and the device lock.
const assert = require("node:assert/strict");
const crypto = require("node:crypto"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { pathToFileURL } = require("node:url");
const { launch } = require("./browser.cjs");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "inviteall-backup-"));
const secret = "maryam's wedding ٢٠٢٧";
// Every field the app saves about guests, events and preferences.
const guests = [
  { id: 1, en: "Dr. Ahmed Khan", arab: "د. أحمد خان", salute: "Ahmed", saluteAR: "أحمد", phone: "+971501234567", alt: "+971501234568", group: 4, avatar: 3, edited: true },
  { id: 5, en: "Sara <b>Ali</b>", arab: "", salute: "", saluteAR: "", phone: "+919876543210", alt: "", group: 0, avatar: null, edited: false },
];
const event = {
  name: "Amna & Omar", arab: "آمنة وعمر", type: 1, theme: 2, lang: 1, date: "2027-05-22", url: "https://example.com/a?b=1&c=2",
  msg: "Dear {first_name}\n{link}", msgAR: "أهلًا {first_name}\n{link}", photo: "data:image/jpeg;base64,/9j/AAAA", pos: 20, arch: false,
  milestones: [25], ids: [5, 1], status: { 1: { s: 1, at: 1790000000000 }, 5: { s: 2, at: 1790000000001 } },
  languages: { 1: 1 }, numbers: { 1: "+971501234568" }, personal: { 5: { 0: "Only you {link}" } }, stale: { "5-0": true },
};
const content = {
  guests, events: [{ id: 1790000000000, ...event }], custom: ["College"], country: "AE", code: "+971", channel: 1, languageChosen: true,
  templates: ["Hi {name} {link}"], next: 9, active: 1790000000000, haptics: false, reduceMotion: true, sentTip: true, onboarded: true,
  work: { ...event, name: "Draft", id: 1790000000000, stage: 1, editLang: 1 },
};
const phoneOnly = { installId: "ab".repeat(12), planCode: "pass.1.x", usage: { day: "2027-1-1", count: 4 }, lock: true, lastBackup: 5,
  interrupted: { id: 1, eid: 1790000000000 }, lastImport: { at: 1, added: 1, updates: 0, duplicates: [], invalid: [] } };
async function run() {
  const browser = await launch();
  const errors = [];
  async function phone(saved) {
    const p = await browser.newPage();
    p.setDefaultTimeout(10000);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => { errors.push("dialog"); d.dismiss(); });
    await p.setOfflineMode(true);
    await p.setViewport({ width: 390, height: 820 });
    await p.evaluateOnNewDocument((saved) => {
      window.outbox = [];
      window.Invite = { post(s) {
        const m = JSON.parse(s);
        outbox.push(m);
        if (m.action === "load") setTimeout(() => receive("loaded", saved && JSON.stringify(saved)), 1);
      } };
    }, saved);
    await p.goto(pathToFileURL(path.resolve(__dirname, "../web/index.html")).href);
    await p.waitForFunction("ready");
    return p;
  }
  const sheetText = (p) => p.$eval("#modal", (e) => e.textContent);
  const type = async (p, id, value) => { await p.$eval("#" + id, (e, v) => (e.value = v), value); };
  async function choose(p, file, click = () => p.evaluate(() => backup.choose())) {
    const [picker] = await Promise.all([p.waitForFileChooser(), click()]);
    return () => picker.accept([file]);
  }
  try {
    // Save from an old phone.
    const old = await phone({ state: { ...content, ...phoneOnly, interrupted: undefined, lock: false }, ar: true, eid: 1790000000000 });
    await old.evaluate(() => { go("settings"); setLang(0); });
    assert.match(await old.$eval("main", (e) => e.textContent), /Back up guest listNot backed up yet|Back up guest listLast backup/);
    await old.evaluate(() => backup.start());
    for (const [a, b, problem] of [["short", "short", /at least 8/], [secret, secret + "x", /don’t match/]]) {
      await type(old, "bp", a);
      await type(old, "bp2", b);
      await old.click("#backupGo");
      assert.match(await old.$eval("#issue", (e) => e.textContent), problem);
    }
    await type(old, "bp2", secret);
    await old.click("#backupGo");
    await old.waitForFunction("outbox.some((m) => m.action === 'backup')");
    const sent = await old.evaluate("outbox.find((m) => m.action === 'backup')");
    assert.match(sent.name, /^InviteAll-backup-\d{4}-\d\d-\d\d\.json$/);
    assert.doesNotMatch(sent.text, /Ahmed|Amna|9715/);
    // Cancelling changes nothing. Only a written file counts as a backup.
    await old.evaluate(() => receive("backup", "cancelled"));
    assert.ok(await old.$("#backupGo"));
    assert.equal(await old.evaluate("state.lastBackup"), 5);
    await old.evaluate(() => receive("backup", "failed"));
    assert.match(await old.$eval("#toast", (e) => e.textContent), /Couldn’t save/);
    await old.evaluate(() => receive("backup", "saved"));
    assert.ok((await old.evaluate("state.lastBackup")) > 5);
    assert.match(await old.$eval("main", (e) => e.textContent), /Last backup \d/);

    // Decrypt it without the app, following the README.
    const open = (raw) => {
      const f = JSON.parse(raw), box = Buffer.from(f.data, "base64");
      assert.deepEqual([f.format, f.version, f.iterations], ["InviteAll backup", 1, 600000]);
      const key = crypto.pbkdf2Sync(secret.normalize("NFKC"), Buffer.from(f.salt, "base64"), f.iterations, 32, "sha256");
      const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(f.iv, "base64")).setAuthTag(box.subarray(-16));
      return JSON.parse(Buffer.concat([d.update(box.subarray(0, -16)), d.final()]));
    };
    const inside = open(sent.text);
    assert.deepEqual(inside.state, content, "every saved field is in the backup, and nothing about this phone");
    const file = path.join(temp, sent.name);
    fs.writeFileSync(file, sent.text);

    // Restore on a new phone from the welcome screen.
    const fresh = await phone(null);
    const button = await fresh.evaluateHandle(() => [...document.querySelectorAll(".welcomeCard button")].at(-1));
    await (await choose(fresh, file, () => button.click()))();
    await fresh.waitForSelector("#backupGo");
    await type(fresh, "bp", "not the password");
    await fresh.click("#backupGo");
    await fresh.waitForFunction("el('issue').textContent");
    assert.match(await fresh.$eval("#issue", (e) => e.textContent), /Wrong password/);
    await type(fresh, "bp", secret);
    await fresh.click("#backupGo");
    await fresh.waitForSelector("#modal .box");
    assert.match(await sheetText(fresh), /Contacts: 2 · Events: 1/);
    assert.doesNotMatch(await sheetText(fresh), /replaces everything/);
    assert.equal(await fresh.evaluate("state.guests.length"), 0, "nothing changes before confirming");
    await fresh.click("#modal .cta");
    assert.equal(await fresh.evaluate("page"), "home");
    const restored = await fresh.evaluate(() => JSON.parse(JSON.stringify({ ...state, active: state.active })));
    for (const [key, value] of Object.entries(content)) assert.deepEqual(restored[key], value, key);
    assert.deepEqual([restored.lock, restored.installId, restored.usage], [false, undefined, undefined]);
    for (const go of ["go('guests')", "go('quick')", "go('contacts')", "go('settings')", "eventForm(null,true)"]) await fresh.evaluate(go);
    assert.equal(await fresh.evaluate("el('text').value"), event.msgAR);

    // Replace a guest list on a locked phone. The plan, usage and lock stay with the phone.
    const mine = { ...content, guests: [guests[1]], events: [], work: undefined, active: undefined, ...phoneOnly, interrupted: undefined };
    const locked = await phone({ state: mine, ar: false, eid: 1 });
    await locked.evaluate(() => { receive("auth", true); go("settings"); });
    const accept = await choose(locked, file);
    await locked.evaluate(() => receive("background"));
    await accept();
    await locked.waitForFunction("onUnlock");
    assert.equal(await locked.evaluate("el('modal').innerHTML"), "", "the locked screen shows nothing");
    await locked.evaluate(() => { receive("foreground"); receive("auth", true); });
    await type(locked, "bp", secret);
    await locked.click("#backupGo");
    await locked.waitForSelector("#modal .danger");
    assert.match(await sheetText(locked), /replaces everything now in InviteAll on this phone: Contacts: 1 · Events: 0/);
    await locked.click("#modal .danger");
    const kept = await locked.evaluate("({ ...state })");
    for (const key of ["installId", "planCode", "usage", "lock"]) assert.deepEqual(kept[key], phoneOnly[key], key);
    assert.equal(kept.guests.length, 2);

    // Files that are not backups, or come from a newer app.
    for (const [text, problem] of [["hello", /isn’t an InviteAll backup/], ["null", /isn’t an InviteAll backup/],
      [JSON.stringify({ ...JSON.parse(sent.text), version: 2 }), /Update InviteAll/]]) {
      const other = path.join(temp, "other.json");
      fs.writeFileSync(other, text);
      await locked.evaluate(() => clearToast());
      await (await choose(locked, other))();
      await locked.waitForFunction("el('toast').textContent");
      assert.match(await locked.$eval("#toast", (e) => e.textContent), problem);
    }

    // A backup someone else made must not be able to run anything.
    const bad = `1);window.hacked=1;("'><img src=x onerror=window.hacked=1>`;
    const hostile = {
      guests: [{ ...guests[0], group: bad, avatar: bad, en: bad, arab: bad, salute: bad }, { ...guests[1], id: bad }, { ...guests[1], phone: bad }, null, 4],
      events: [{ ...event, id: 7, theme: bad, type: bad, pos: bad, date: bad, photo: bad, url: bad, name: bad, arab: bad, ids: [1, bad],
        status: { 1: { s: bad, at: bad }, [bad]: { s: 1, at: 1 } }, numbers: { 1: bad }, languages: { 1: bad }, stale: { [bad]: true },
        session: { page: bad, group: bad, tab: bad } }, { ...event, id: bad }, "x"],
      custom: [bad, 3], templates: [bad, {}], channel: bad, country: bad, code: bad, next: bad, active: bad, installId: bad, planCode: bad,
      usage: { day: bad, count: -999 }, lock: bad, interrupted: { id: bad }, work: { ...event, id: bad, theme: bad, photo: bad, stage: bad },
      lastImport: { added: bad }, __proto__: { polluted: 1 },
    };
    await locked.evaluate(async (data, secret) => {
      // Seal it as an attacker would, without the check on the way out.
      const parse = JSON.stringify;
      JSON.stringify = (v, ...rest) => parse(v?.made ? { ...data, made: 1 } : v, ...rest);
      try { window.evil = await backup.seal({}, secret); } finally { JSON.stringify = parse; }
      window.hacked = undefined;
    }, { state: hostile, ar: bad, eid: bad }, secret);
    const evil = path.join(temp, "evil.json");
    fs.writeFileSync(evil, await locked.evaluate("evil"));
    await (await choose(locked, evil))();
    await locked.waitForSelector("#backupGo");
    await type(locked, "bp", secret);
    await locked.click("#backupGo");
    await locked.waitForSelector("#modal .danger");
    await locked.click("#modal .danger");
    const now = await locked.evaluate("({ ...state })");
    assert.deepEqual([now.guests.length, now.events.length, now.next, now.channel, now.country], [1, 1, 2, 0, ""]);
    assert.deepEqual(now.events[0].status, {});
    for (const key of ["installId", "planCode", "usage", "lock"]) assert.deepEqual(now[key], phoneOnly[key], key);
    for (const go of ["go('guests',7)", "guestMenu(1)", "go('quick',7)", "contactForm(1)", "go('contacts')", "filterMenu()", "templateMenu()", "go('settings')", "previewLetter(7)", "chooseAudience(7)", "eventForm(null,true)", "changeStage(1)"]) {
      await locked.evaluate(go);
      // Press everything that does not leave the screen.
      await locked.evaluate(() => document.querySelectorAll("#app [onclick], #modal [onclick]").forEach((b) => new Function(b.getAttribute("onclick"))));
    }
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(await locked.evaluate("window.hacked"), undefined);
    assert.equal(await locked.evaluate("document.querySelectorAll('[onerror]').length"), 0);

    // Files saved by released versions must open forever. Never regenerate this one.
    const first = fs.readFileSync(path.join(__dirname, "fixtures/backup-v1.json"), "utf8");
    assert.deepEqual((await old.evaluate((raw, s) => backup.open(backup.read(raw), s), first, secret)).state, content);
    assert.deepEqual(errors, []);
    console.log("Backup contents, encryption, restore, lock and hostile file checks passed");
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
}).finally(() => fs.rmSync(temp, { recursive: true, force: true }));
