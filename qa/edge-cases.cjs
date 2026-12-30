// Run with node qa/edge-cases.cjs after npm ci. Offline, synthetic data only.
// Each check starts with a fresh copy of the same two-guest event.
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { isDeepStrictEqual } = require("node:util");
const { launch } = require("../tests/browser.cjs");
const url = file => pathToFileURL(path.resolve(__dirname, "..", file)).href;
async function run() {
  const browser = await launch();
  let passed = 0, failed = 0;
  try {
    const p = await browser.newPage();
    const errors = [];
    p.on("pageerror", error => errors.push(error.message));
    await p.setOfflineMode(true);
    await p.setViewport({ width: 375, height: 730 });
    await p.evaluateOnNewDocument(() => {
      window.outbox = [];
      window.Invite = { post: raw => outbox.push(JSON.parse(raw)) };
    });
    const test = async (label, expected, fn) => {
      errors.length = 0;
      let actual;
      try {
        actual = await fn();
        if (errors.length) actual = { errors: errors.slice(), actual };
      } catch (error) {
        actual = { error: error.message };
      }
      if (isDeepStrictEqual(actual, expected)) {
        passed++;
        console.log("PASS", label);
      } else {
        failed++;
        console.log("FAIL", label, JSON.stringify({ expected, actual }));
      }
    };
    const app = (label, expected, body) => test(label, expected, async () => {
      await p.goto(url("web/index.html"));
      await p.evaluate(() => {
        receive("loaded", null);
        selectCountry("US");
        state.sentTip = state.reduceMotion = true;
        go("home");
        receive("contacts", [
          { name: "Sara Lee", phones: ["+14155550111", "+14155550112"] },
          { name: "Omar Shah", phones: ["+14155550113"] }
        ]);
        commitImport();
        go("home");
        eventForm();
        el("en").value = "Lana & Adam";
        el("url").value = "https://example.org/wedding";
        changeStage(1);
        el("text").value = "Hello {first_name}, please join us! {link}";
        saveEvent();
        pickPeople(-1);
        commitSelection();
        closeSheet();
        window.editContact = (id, fields) => {
          contactForm(id);
          for (const [key, value] of Object.entries(fields)) el(key).value = value;
          document.querySelector("dialog form").requestSubmit();
        };
        window.lastDraft = () => outbox.filter(m => m.action === "open").at(-1);
      });
      return p.evaluate(body);
    });
    await test("Older WebView APIs allow onboarding and contact review without motion", [true, "US", 1, true], async () => {
      const legacy = await browser.newPage();
      try {
        legacy.on("pageerror", error => errors.push(error.message));
        await legacy.setOfflineMode(true);
        await legacy.evaluateOnNewDocument(() => {
          window.Invite = { post() {} };
          String.prototype.replaceAll = undefined;
          Element.prototype.replaceChildren = undefined;
          document.getAnimations = undefined;
          Element.prototype.getAnimations = undefined;
          Element.prototype.animate = () => { throw Error("unsupported animation"); };
        });
        await legacy.goto(url("web/index.html"));
        return legacy.evaluate(() => {
          receive("loaded", null);
          document.querySelector(".welcome .cta").click();
          document.querySelector(".setup .cta").click();
          document.querySelector("[data-region=US]").click();
          receive("contacts", [{name:"Hana & Ali", phones:["+14155550121", "+14155550122"]}]);
          commitImport();
          return [motion.reduced(), state.country, state.guests.length, state.guests[0]?.alt === "+14155550122"];
        });
      } finally {
        await legacy.close();
      }
    });
    await test("Cold dashboard starts with the saved event and no entrance animations", [true, 0, 2], async () => {
      await p.goto(url("web/index.html"));
      return p.evaluate(() => {
        const loaded = fresh();
        loaded.onboarded = true;
        loaded.guests = [1, 2].map(id => ({id, en: "Guest " + id, phone: "+1415555011" + id}));
        loaded.events = [{id: 1, type: 0, name: "Lana & Adam", status: {}}];
        receive("loaded", JSON.stringify({state: loaded, ar: false, eid: 1}));
        return [el("app").textContent.includes("Lana & Adam"), document.getAnimations().length, state.guests.length];
      });
    });
    await app("A locked cold start conceals guest data through a cancelled unlock", [true, false, 2], () => {
      const snapshot = JSON.parse(lastSave);
      snapshot.state.lock = true;
      receive("loaded", JSON.stringify(snapshot));
      receive("auth", false);
      const concealed = [blocked, /Sara|Lana/.test(el("app").textContent)];
      authenticate("unlock");
      receive("auth", true);
      return [...concealed, state.guests.length];
    });
    await app("Revoked contacts access preserves existing guests and offers manual entry", [false, true, 2], () => {
      go("contacts");
      syncNow();
      receive("denied");
      return [waiting, el("modal").innerText.includes("Add manually"), state.guests.length];
    });
    await app("Interrupted import cannot commit the preview on restart", [2, false], () => {
      syncNow();
      receive("contacts", [{name:"New Guest", phones:["+14155550144"]}]);
      receive("background");
      const saved = JSON.parse(lastSave);
      return [saved.state.guests.length, JSON.stringify(saved).includes("New Guest")];
    });
    await app("An unsaved change retries after storage recovers", [true, true, true], () => {
      receive("saveError");
      const warned = !persist;
      outbox.length = 0;
      save();
      const retried = outbox.some(m => m.action === "save" && JSON.parse(m.json).state.guests.length === 2);
      receive("saved");
      return [warned, retried, persist];
    });
    await app("Cancelling contact selection keeps guests and permits retry", [2, false, false, true], () => {
      go("contacts");
      syncNow();
      receive("contactsCancelled");
      const result = [state.guests.length, waiting, !!el("shade")];
      syncNow();
      return [...result, waiting];
    });
    await app("Unavailable system picker suggests manual entry without requesting permission", [false, true, false], () => {
      syncNow();
      receive("pickerFailed");
      return [waiting, el("toast").innerText.includes("manually"), !!el("shade")];
    });
    await app("Contact picker results stay private until unlock", [false, true, 2], () => {
      state.lock = true;
      syncNow();
      receive("background");
      receive("contacts", [{name: "Private Test", phones: ["+14155550124"]}]);
      const exposed = !!el("shade") || document.body.innerText.includes("Private Test");
      receive("foreground");
      receive("auth", true);
      return [exposed, !!el("shade") && el("sheetName").innerText === "Review changes", state.guests.length];
    });
    await app("Alternate number is passed to WhatsApp", "14155550112", () => {
      handoff(1); setNumber(1, 1, true);
      return lastDraft().number;
    });
    await app("List shows remembered destination before sending", ["0112", "0112"], () => {
      pickNumber(1); setNumber(1, 1, false);
      const shown = document.querySelector('[data-guest="1"] .grow strong').textContent;
      handoff(1);
      return [shown, lastDraft().number.slice(-4)];
    });
    await app("Removed alternate disappears from CSV", true, () => {
      pickNumber(1); setNumber(1, 1, false);
      editContact(1, { ca: "" });
      const file = statusFile(ev());
      return !file.includes("0112") && file.includes("0111");
    });
    await app("Removed alternate cannot be used on a new draft", "14155550111", () => {
      pickNumber(1); setNumber(1, 1, false);
      editContact(1, { ca: "" });
      handoff(1);
      return lastDraft().number;
    });
    await app("Changing name updates default greeting", true, () => {
      editContact(2, { cn: "Sam Lee" });
      handoff(2);
      return lastDraft().text.includes("Hello Sam,");
    });
    await app("Changed greeting does not silently send outdated personal salutation", true, () => {
      editOne(2); el("one").value += " See you soon."; saveOne(2);
      editContact(2, { salute: "Uncle Ali" });
      handoff(2);
      return !lastDraft() || !lastDraft().text.includes("Hello Omar,");
    });
    await app("Changed event URL prompts review of personal message", true, () => {
      editOne(2); saveOne(2); go("home"); eventForm(eid);
      el("url").value = "https://example.org/new"; changeStage(1); saveEvent();
      go("guests", eid); handoff(2);
      return !!el("one") && !lastDraft();
    });
    await app("A different URL sharing a prefix does not suppress the event URL", true, () => {
      eventForm(eid); changeStage(1);
      el("text").value = "Map https://example.org/wedding-map"; saveEvent();
      handoff(2);
      return lastDraft().text.split(/\s+/).includes(ev().url);
    });
    await app("Same-name import counts two changed records", [2, 2], () => {
      go("contacts");
      receive("contacts", ["+14155550111", "+14155550113"].map(phone => ({ name: "Sam", phones: [phone] })));
      commitImport();
      return [state.lastImport.updates, state.guests.filter(g => g.en === "Sam").length];
    });
    await app("Repeated import with no changes adds nobody", 0, () => {
      receive("contacts", [{ name: "Sara Lee", phones: ["+14155550112"] }]);
      return importPlan.added.length;
    });
    await app("Paste preserves two formatted US numbers separated by a space", 2, () => {
      const rows = parseList("Mira 415 555 0114 415 555 0115");
      return rows[0].phones.filter(normalizePhone).length;
    });
    await app("Paste preserves comma-separated numbers", 2, () => {
      return parseList("Mira, 415 555 0114, 415 555 0115")[0].phones.filter(normalizePhone).length;
    });
    await app("Invalid pasted rows appear in review", true, () => {
      reviewImport(parseList("Amy +14155550114\nBob, 123"));
      return importPlan.invalid.some(v => v.includes("Bob"));
    });
    await app("Cancel import leaves data intact", 2, () => {
      receive("contacts", [{ name: "Amy", phones: ["+14155550114"] }]);
      closeSheet();
      return state.guests.length;
    });
    await app("Re-adding removed guest retains status", 2, () => {
      mark(1, 2); dropPerson(1, false); chooseAudience(eid); pickPeople(-1); commitSelection();
      return stat(guest(1));
    });
    await app("Delete contact removes status and preferences for both events", true, () => {
      mark(1, 2); pickNumber(1); setNumber(1, 1, false); duplicate(eid);
      go("contacts"); dropPerson(1, true);
      return state.events.every(e => !e.status[1] && !e.numbers?.[1] && !e.ids.includes(1));
    });
    await app("Draft recovery retains changes made to membership", [2], () => {
      eventForm(eid); el("en").value = "Revised"; leaveEditor(); exitEditor(false);
      dropPerson(1, false); eventForm(null, true); changeStage(1); saveEvent();
      return ev().ids;
    });
    await app("Backup preserves long accepted message including final link", [20011, 20011], async () => {
      eventForm(eid); changeStage(1);
      el("text").value = "a".repeat(20000) + " END {link}"; saveEvent();
      const raw = await backup.seal({state, ar, eid}, "sample-pass");
      const decoded = await backup.open(backup.read(raw), "sample-pass");
      return [ev().msg.length, decoded.state.events[0].msg.length];
    });
    await app("Unsaved manual entry survives app lock and unlock", "Mira", () => {
      go("contacts"); state.lock = true; contactForm(); el("cn").value = "Mira";
      el("cn").dispatchEvent(new Event("input", {bubbles:true}));
      receive("background"); receive("foreground"); receive("auth", true);
      return el("cn")?.value ?? null;
    });
    await app("Event editor retains unsaved fields across lock", "Revised", () => {
      state.lock = true; eventForm(eid); el("en").value = "Revised";
      receive("background"); receive("foreground"); receive("auth", true);
      return el("en").value;
    });
    await app("Archive and restore preserve progress", [1, 0, 1], () => {
      mark(2, 2); archiveEvent(eid); archiveEvent(eid);
      return count();
    });
    await app("Failed draft on both clients leaves quota and status unchanged", [10, 0], () => {
      handoff(2); receive("failed"); document.querySelector("dialog .outline").click(); receive("failed");
      return [remaining(), stat(guest(2))];
    });
    await app("Repeated foreground counts one draft", [9, 1], () => {
      handoff(2); receive("background"); receive("foreground"); receive("foreground");
      return [remaining(), stat(guest(2))];
    });
    await app("Lifetime owner is not prompted to buy Lifetime again", ["Lifetime", 0], () => {
      receive("store", { offers: [{id: storeIds.lifetime, price: "₹499"}],
        owned: [{id: storeIds.lifetime, time: Date.now()}] });
      showPlan();
      document.querySelector("dialog .lifetime")?.click();
      return [el("sheetName").textContent, outbox.filter(m => m.action === "buy").length];
    });
    await app("Active pass owner can upgrade to Lifetime", true, () => {
      receive("store", { offers: [{id: storeIds.lifetime, price: "₹499"}],
        owned: [{id: storeIds.pass, time: Date.now()}] });
      showPlan();
      return !!document.querySelector("dialog .lifetime");
    });
    await app("iPhone restore remains available without product prices", true, () => {
      window.webkit = {messageHandlers: {invite: {postMessage: raw => outbox.push(JSON.parse(raw))}}};
      receive("store", { offers: [], owned: [] });
      showPlan();
      return el("modal").textContent.includes("Restore purchases");
    });
    await app("iPhone restore button sends correct bridge action with offers", "restore", () => {
      window.webkit = {messageHandlers: {invite: {postMessage: raw => outbox.push(JSON.parse(raw))}}};
      receive("store", { offers: [{id: storeIds.pass, price: "₹199"}], owned: [] });
      showPlan();
      [...document.querySelectorAll("dialog button")].find(b => b.textContent.includes("Restore purchases")).click();
      return outbox.at(-1).action;
    });
    await app("Export uses the selected event even when another event is open", [true, true], () => {
      pickNumber(1); setNumber(1, 1, false);
      const original = ev();
      duplicate(eid); go("guests", state.events[0].id);
      return [statusFile(original).includes("0112"), statusFile(ev()).includes("0111")];
    });
    await app("Legacy preferences are cleaned on load and backup", [false, false], () => {
      ev().numbers = {1: "+14155550119"};
      const copy = backup.clean({state, ar, eid});
      migrate();
      return [!!ev().numbers[1], !!copy.state.events[0].numbers[1]];
    });
    await app("Cancelled sync never invalidates messages, committed rename does", [false, true], () => {
      editOne(2); saveOne(2);
      const rows = [{name:"Omar Jr", phones:["+14155550113"]}];
      reviewImport(rows); closeSheet();
      const staleBefore = !!ev().stale?.["2-0"];
      reviewImport(rows); commitImport();
      return [staleBefore, !!ev().stale?.["2-0"]];
    });
    await app("Correct URL with punctuation appears only once", 1, () => {
      const url = ev().url;
      return compose(guest(1), ev(), 0, "Join us (" + url + ").").text.split(url).length - 1;
    });
    await app("A cancelled unlock keeps the contact draft private and recoverable", [false, false, "Mira"], () => {
      go("contacts"); state.lock = true; contactForm(2);
      el("cn").value = "Mira"; el("cn").dispatchEvent(new Event("input", {bubbles:true}));
      receive("background"); receive("foreground"); receive("auth", false);
      const locked = [!!el("cn"), lastSave.includes("Mira")];
      authenticate("unlock"); receive("auth", true);
      document.querySelector("dialog form").requestSubmit();
      return [...locked, guest(2).en];
    });
    await app("Lifetime rejects a stale purchase tap", 0, () => {
      receive("store", {offers: [], owned: [{id:storeIds.lifetime, time: Date.now()}]});
      buyPlan("pass"); buyPlan("lifetime");
      return outbox.filter(m => m.action === "buy").length;
    });
    await app("Restoring expired passes never claims paid access", [false, true, true], () => {
      const past = Date.now() - 91 * 86400000;
      receive("store", {offers: [], owned: [{id: storeIds.pass, time: past}]});
      receive("purchase", "restored");
      return [unlimited(), el("toast").textContent.includes("expired"), canBuyPlan("pass")];
    });
    await app("Restoring active and expired purchases chooses the active one", [true, true], () => {
      const pass = time => ({id: storeIds.pass, time});
      receive("store", {offers: [], owned: [pass(Date.now() - 100 * 86400000), pass(Date.now())]});
      receive("purchase", "restored");
      return [unlimited(), el("toast").textContent.includes("Purchases restored")];
    });
    await app("Pending payment and duplicate callbacks do not grant a plan", [1, false, true, false], () => {
      buyPlan("pass"); buyPlan("pass");
      receive("purchase", "pending"); receive("purchase", "done"); receive("purchase", "done");
      const pendingAccess = unlimited();
      const bought = {offers: [], owned: [{id: storeIds.pass, time: Date.now()}]};
      receive("store", bought); receive("store", bought);
      const paidAccess = unlimited();
      receive("store", {offers: [], owned: []});
      return [outbox.filter(m => m.action === "buy").length, pendingAccess, paidAccess, unlimited()];
    });
    await app("iPhone restore distinguishes errors from no purchases", true, () => {
      receive("purchase", "restoreFailed");
      return el("toast").textContent.includes("Couldn’t restore purchases");
    });
    await app("Crest is embedded and decodes without file access", true, async () => {
      go("home");
      const mask = getComputedStyle(document.querySelector(".station .monogram"), "::before").maskImage;
      const src = mask.match(/^url\("(data:image\/svg\+xml,[^"]+)"\)$/)?.[1];
      if (!src) return false;
      const image = new Image();
      image.src = src; await image.decode();
      return image.naturalWidth > 0;
    });
    for (const [width, height] of [[375,730],[820,375]]) {
      await p.setViewport({width,height});
      await app("English and Arabic main screens fit " + width + "x" + height, [], () => {
        const overflows = [];
        for (const rtl of [false, true]) {
          if (ar !== rtl) toggleLang();
          for (const view of ["home", "contacts", "guests", "quick", "settings"]) {
            go(view);
            const main = document.querySelector("main");
            if (main.scrollWidth > innerWidth + 1) overflows.push([rtl,view]);
          }
        }
        return overflows;
      });
    }
    for (const width of [320, 390, 1280]) {
      await p.setViewport({width, height: 720});
      await test("Site demo, screen selector and local links at " + width, [], async () => {
        await p.goto(url("public/inviteall/index.html"));
        return p.evaluate(async () => {
          const failures = [];
          for (const a of document.querySelectorAll('a[href^="#"]'))
            if (!document.getElementById(a.hash.slice(1))) failures.push(a.hash);
          for (const button of document.querySelectorAll("[data-screen]")) {
            button.click();
            await document.getElementById("screen").decode();
          }
          document.querySelector("[data-demo]").click();
          for (const action of ["preview","back","skip","undo","preview","sent","skip","skip","restart"])
            document.querySelector('[data-act="' + action + '"]').click();
          if (!document.querySelector("#sample").textContent.includes("3 left")) failures.push("restart");
          document.querySelector(".close").click();
          if (document.documentElement.scrollWidth > innerWidth + 1) failures.push("overflow");
          return failures;
        });
      });
    }
  } finally { await browser.close(); }
  console.log({passed, failed});
  if (failed) process.exitCode = 1;
}
run().catch(err => { console.error(err); process.exitCode = 1; });
