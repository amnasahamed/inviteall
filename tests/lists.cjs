// Groups, pasted lists, guest status files and protection against lost edits.
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { launch } = require("./browser.cjs");
async function run() {
  const browser = await launch();
  const errors = [];
  async function phone(saved, language = "en-GB") {
    const p = await browser.newPage();
    p.setDefaultTimeout(10000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.setViewport({ width: 390, height: 820, hasTouch: true, isMobile: true });
    await p.evaluateOnNewDocument((saved, language) => {
      Object.defineProperty(navigator, "language", { get: () => language });
      window.outbox = [];
      window.Invite = { post(s) {
        const m = JSON.parse(s);
        outbox.push(m);
        if (m.action === "load") setTimeout(() => receive("loaded", saved && JSON.stringify(saved)), 1);
      } };
    }, saved, language);
    await p.goto(pathToFileURL(path.resolve(__dirname, "../web/index.html")).href);
    await p.waitForFunction("ready");
    return p;
  }
  const text = (p, s) => p.$eval(s, (e) => e.textContent);
  const set = (p, id, v) => p.$eval("#" + id, (e, v) => { e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }, v);
  const g = (id, en, group = 0, more = {}) => ({ id, en, arab: "", salute: "", saluteAR: "", phone: "+97150123456" + id, alt: "", group, avatar: null, edited: false, ...more });
  const event = { id: 7, name: "Amna & Omar", arab: "", type: 0, theme: 0, lang: 0, date: "2027-05-22", url: "https://example.com/a", msg: "Dear {first_name},\n\nJoin us on {date}.\n{link}", msgAR: "", ids: [1, 2, 3], status: { 2: { s: 1, at: new Date(2027, 0, 5, 9, 7).getTime() } }, session: { page: "guests", q: "", group: 6, tab: 0 } };
  const saved = { ar: false, eid: 7, state: { guests: [g(1, "=SUM(A1)", 4), g(2, 'Sara "Su" Ali', 5), g(3, "Omar", 6)], events: [event], custom: ["College", "Gym", "Neighbours"], channel: 0, country: "AE", code: "+971", languageChosen: true, lock: false, templates: ["Hello {name} {link}"], next: 4, onboarded: true, sentTip: true } };
  try {
    // Restoring the last reviewed guest must not strand Continue on an empty tab.
    const resuming = await phone(saved);
    for (const reviewed of [1, 2]) {
      await resuming.evaluate((reviewed) => {
        go("guests", 7);
        ev().status[2] = { s: reviewed, at: Date.now() };
        tab = reviewed;
        group = 5;
        q = "Sara";
        go("home");
        resume(7);
      }, reviewed);
      assert.equal(await resuming.evaluate("tab"), reviewed, "keep a nonempty reviewed list");
      await resuming.evaluate(() => { mark(2, 0); go("home"); });
      assert.match(await text(resuming, ".wedding .cta"), /Continue.*Sara.*1/);
      await resuming.click(".wedding .cta");
      assert.deepEqual(await resuming.evaluate("[tab, group, q, listData().map(g => g.id)]"),
        [0, 5, "Sara", [2]], "show Pending and retain the audience");
    }
    await resuming.close();
    const p = await phone(saved);
    // Deleting a middle group must not move anyone into the wrong one.
    await p.evaluate(() => { go("contacts"); groupMenu(); editGroup(1); askDeleteGroup(1); deleteGroup(1); });
    assert.deepEqual(await p.evaluate("[state.custom, state.guests.map((g) => groupNames()[g.group]), state.events[0].session.group]"),
      [["College", "Neighbours"], ["College", "Other", "Neighbours"], 5]);
    // Rename, and refuse a name that exists, built-in ones included.
    await p.evaluate(() => editGroup(0));
    await set(p, "ng", " family ");
    await p.click("#modal form .cta");
    assert.match(await text(p, "#issue"), /already exists/);
    await set(p, "ng", "University");
    await p.click("#modal form .cta");
    assert.equal(await p.evaluate("groupNames()[state.guests[0].group]"), "University");
    // A new group can be made while adding a contact.
    await p.evaluate(() => { closeSheet(); contactForm(); });
    assert.equal(await text(p, "#greet"), "", "no greeting without a name");
    await set(p, "cn", "Huda Saleh");
    await set(p, "cp", "050 765 4321");
    await p.select("#cg", "new");
    await set(p, "ng", "Aunties");
    await p.click("#modal form .cta");
    assert.deepEqual(await p.evaluate("[state.guests.at(-1).phone, groupNames()[state.guests.at(-1).group]]"), ["+971507654321", "Aunties"]);

    // Typed details survive one accidental tap outside, back press or drag.
    await p.evaluate(() => contactForm(3));
    await p.evaluate(() => receive("back"));
    assert.equal(await p.$("#cn"), null, "an untouched form closes at once");
    for (const act of [() => el("shade").click(), () => receive("back"), () => dismissSheet()]) {
      await p.evaluate(() => contactForm(3));
      await set(p, "cn", "Omar Farooq");
      await p.evaluate(act);
      assert.equal(await p.$eval("#cn", (e) => e.value), "Omar Farooq");
      assert.match(await text(p, "#toast"), /Not saved yet/);
      await p.evaluate(act);
      assert.equal(await p.$("#cn"), null);
    }
    assert.equal(await p.evaluate("guest(3).en"), "Omar");

    // Pasted lists, as people really write them.
    const rows = await p.evaluate((s) => parseList(s), [
      "Name, Phone", "Sara Ali, 050 123 4567", "1. Omar Farooq - +44 7700 900123", "Noor\t0501112222\tnoor@example.com\tFamily",
      "‪+971 50 333 4444‬ Layla Hassan", '"Khan","Bilal",0504445555', "• فاطمة ٠٥٠٦٦٦٧٧٧٧", "Yusuf 0501234560 0501234561", "No number here", "", "Table 5 Zainab (050) 888-9999",
    ].join("\r\n"));
    assert.deepEqual(rows.map((r) => r.name), ["Sara Ali", "Omar Farooq", "Noor", "Layla Hassan", "Khan Bilal", "فاطمة", "Yusuf", "No number here", "Table 5 Zainab"]);
    const phones = await p.evaluate((r) => r.map((x) => x.phones.map(normalizePhone)), rows);
    assert.deepEqual(phones, [["+971501234567"], ["+447700900123"], ["+971501112222"], ["+971503334444"], ["+971504445555"], ["+971506667777"], ["+971501234560", "+971501234561"], [], ["+971508889999"]]);
    await p.evaluate(() => { go("contacts"); pasteList(); });
    await set(p, "pasted", "just some names\nand no numbers");
    await p.click("#modal form .cta");
    assert.match(await text(p, "#issue"), /No phone numbers/);
    await set(p, "pasted", "Mona Said, 0509990000\nSomeone");
    await p.click("#modal form .cta");
    assert.match(await text(p, "#modal"), /New · 1.*Unusable numbers · 1/s);
    assert.equal(await p.evaluate("state.guests.length"), 4, "nothing is saved before confirming");
    await p.evaluate(() => commitImport());
    assert.equal(await p.evaluate("state.guests.at(-1).en"), "Mona Said");
    assert.match(await text(p, "#toast"), /1 contact added/);

    // Guest status file.
    await p.evaluate(() => { exportMenu(7); exportStatus(7); });
    const sent = await p.evaluate("outbox.filter((m) => m.action === 'backup').at(-1)");
    assert.match(sent.name, /^InviteAll-guests-\d{4}-\d\d-\d\d\.csv$/);
    const lines = sent.text.split("\r\n");
    assert.equal(lines[0], '\ufeff"Name","Number","Group","Status","Updated"');
    assert.ok(lines.includes(`"'=SUM(A1)","+971 50 123 4561","University","Pending",""`), sent.text);
    assert.ok(lines.includes('"Sara ""Su"" Ali","+971 50 123 4562","Other","Sent","2027-01-05 09:07"'), sent.text);
    await p.evaluate(() => receive("export", "saved"));
    assert.match(await text(p, "#toast"), /Guest status saved/);
    assert.equal(await p.evaluate("state.lastBackup"), undefined, "a status file is not a backup");

    // Looking at an event changes nothing, so leaving asks nothing.
    await p.evaluate(() => { go("home"); eventForm(7); leaveEditor(); });
    assert.deepEqual(await p.evaluate("[page, !!state.work, el('modal').innerHTML]"), ["home", false, ""]);
    await p.evaluate(() => eventForm(7));
    await set(p, "en", "Amna and Omar");
    await p.evaluate(() => leaveEditor());
    assert.match(await text(p, "#modal"), /Leave the editor/);
    await p.evaluate(() => { closeSheet(); changeStage(1); });
    // Trying a template must not lose the message already written.
    for (const n of ["1", "2", "0"]) await p.select("#temp", n);
    assert.equal(await p.$eval("#text", (e) => e.value), event.msg);
    await p.select("#temp", "1");
    await set(p, "text", "My own words {link}");
    assert.equal(await p.$eval("#temp", (e) => e.value), "0");
    for (const [from, to] of [[event.msg, "Join us on {date}.\n{link}"], ["Hi {name}, please join us ♥", "Please join us ♥"], ["أهلًا {first_name}،\n\nيسعدنا حضورك", "يسعدنا حضورك"]]) {
      await set(p, "text", from);
      await p.evaluate(() => dropNames());
      assert.equal(await p.$eval("#text", (e) => e.value), to);
    }
    await p.evaluate(() => exitEditor(true));

    // Opening a template shows it. Only its own button deletes it.
    await p.evaluate(() => { go("settings"); templateMenu(); });
    await p.$eval("#modal .item", (b) => b.click());
    assert.equal(await p.evaluate("state.templates.length"), 1);
    await p.$eval("#modal .danger", (b) => b.click());
    assert.equal(await p.evaluate("state.templates.length"), 0);

    // A phone with no screen lock gets a useful answer, and stays unlocked.
    await p.evaluate(() => { closeSheet(); requestLock(); receive("auth", "none"); });
    assert.match(await text(p, "#toast"), /Set a screen lock/);
    assert.equal(await p.evaluate("state.lock"), false);

    // One tap on a plan starts one purchase.
    await p.evaluate(() => { receive("store", { offers: [{ id: "app.inviteall.mobile.pass", price: "₹1" }], owned: [] }); showPlan(); buyPlan("pass"); buyPlan("pass"); });
    assert.equal(await p.evaluate("outbox.filter((m) => m.action === 'buy').length"), 1);
    await p.evaluate(() => receive("purchase", "cancelled"));
    assert.equal(await p.$eval("#modal .offer", (e) => e.disabled), false);

    // The iPhone edge swipe follows the reading direction. A HEIC photo arrives converted.
    await p.evaluate(() => { closeSheet(); go("settings"); receive("edge", "right"); });
    assert.equal(await p.evaluate("page"), "settings");
    await p.evaluate(() => receive("edge", "left"));
    assert.equal(await p.evaluate("page"), "home");
    await p.evaluate(() => {
      eventForm(7);
      const c = document.createElement("canvas");
      c.width = c.height = 4;
      c.getContext("2d");
      receive("photo", c.toDataURL("image/jpeg").split(",")[1]);
    });
    await p.waitForFunction("draft.photo");

    // First start follows the phone's language and puts its country first.
    const arabic = await phone(null, "ar-SA");
    assert.equal(await arabic.evaluate("el('phone').dir"), "rtl");
    await arabic.evaluate(() => { go("setup"); prefs(); });
    assert.equal(await arabic.$eval("#choices button", (e) => e.dataset.region), "SA");
    assert.equal(await arabic.evaluate("state.country"), "", "suggested, not chosen");
    // If saved data cannot be read yet, the user can try again.
    await arabic.evaluate(() => { closeSheet(); receive("loadError"); outbox.length = 0; });
    await arabic.click("#app .cta");
    assert.ok(await arabic.evaluate("outbox.some((m) => m.action === 'load')"));
    assert.deepEqual(errors, []);
    console.log("Groups, pasted lists, status file and unsaved edit checks passed");
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
