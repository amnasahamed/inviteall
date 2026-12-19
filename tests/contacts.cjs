const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");

async function run() {
  const webkit = process.env.WEBKIT === "1";
  const browser = webkit
    ? await require("playwright-core").webkit.launch()
    : await require("puppeteer-core").launch({
        executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        args: ["--allow-file-access-from-files"],
      });
  try {
    const p = await browser.newPage({ isMobile: true, hasTouch: true });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.stack));
    const setup = () => {
      window.Invite = { post(raw) {
        const msg = JSON.parse(raw);
        if (msg.action === "save") window.saved = msg.json;
      }};
    };
    const viewport = { width: 390, height: 800 };
    if (webkit) {
      await p.setViewportSize(viewport);
      await p.addInitScript(setup);
    } else {
      await p.setViewport({ ...viewport, isMobile: true, hasTouch: true });
      await p.evaluateOnNewDocument(setup);
    }
    const ev = (s) => p.evaluate(s);
    await p.goto(pathToFileURL(path.resolve(__dirname, "../web/index.html")).href);
    await ev(`receive("loaded", null); selectCountry("US"); firstSync = true;
      receive("contacts", Array.from({length:5000}, (_, i) => ({
        name: i === 0 ? "🌸 ضيف" : String.fromCharCode(65 + i % 26) + " Guest " + i,
        phones: ["+1415" + (5550000 + i)]
      })))`);
    assert.equal(await ev("document.querySelectorAll('.importRows > *').length"), 0);
    await p.click("details summary");
    await p.waitForSelector(".importRows [dir=auto]");
    assert.ok(await ev("document.querySelectorAll('.importRows [dir=auto]').length <= 72"));
    await ev("commitImport()");
    const saved = await ev("window.saved");
    await p.reload();
    await p.evaluate((s) => receive("loaded", s), saved);
    assert.equal(await ev("state.guests.length"), 5000);
    for (let i = 0; i < 4; i++) {
      await p.click("nav button:nth-child(2)");
      assert.equal(await ev("page"), "contacts");
      assert.ok(await ev("document.querySelectorAll('#list .item').length <= 72"));
      if (i < 3) await p.click("nav button:first-child");
    }
    await ev("el('list').scrollTop=el('list').scrollHeight");
    await p.waitForSelector("#list > :last-child [data-guest]");
    assert.equal(await ev("Number([...document.querySelectorAll('#list .item')].at(-1).dataset.guest)"), await ev("listData().at(-1).id"));
    await p.click("#alphabet span:nth-child(14)");
    await p.waitForSelector("#list .label");
    assert.ok(await ev("el('list').scrollTop > 0 && el('list').scrollTop < el('list').scrollHeight * 0.8"));
    await ev("el('search').value='5554999'; el('search').dispatchEvent(new Event('input'))");
    assert.equal(await ev("document.querySelectorAll('#list .item').length"), 1);
    await p.click("#list .grow");
    assert.equal(await ev("el('cp').value"), "+14155554999");
    await ev("closeSheet(); chooseAudience(null, false, true); pickPeople(-1)");
    assert.equal(await ev("selection.ids.size"), 5000);
    assert.ok(await ev("document.querySelectorAll('#choices input').length <= 72"));
    await ev("closeSheet(); go('home'); ar=true; go('contacts')");
    assert.equal(await ev("el('phone').dir"), "rtl");
    assert.ok(await ev("document.querySelectorAll('#list .item').length <= 72"));
    // Simulate WKWebView shrinking its visual viewport while the layout stays tall.
    await ev(`state.sentTip=true;
      state.events=[{id:1,name:"Wedding",status:{}}];go("guests",1);
      el("search").focus();
      Object.defineProperty(visualViewport,"height",{configurable:true,value:494});
      visualViewport.dispatchEvent(new Event("resize"))`);
    assert.equal(await ev("el('phone').getBoundingClientRect().top"), 0);
    assert.ok(await ev("el('list').clientHeight > 250"));
    assert.equal(await ev("el('alphabet').offsetHeight"), 0);
    await ev(`el("search").blur(); delete visualViewport.height;
      visualViewport.dispatchEvent(new Event("resize"))`);
    assert.ok(await ev("el('alphabet').offsetTop >= 0 && el('alphabet').offsetHeight > 0 && el('alphabet').offsetHeight < el('list').clientHeight"));
    // A filtered bulk action must never change contacts outside the results.
    await ev("ar=false;go('contacts');chooseAudience(null,false,true);el('pickQ').value='5554999';paintPicker();pickPeople(-1)");
    assert.deepEqual(await ev("[...selection.ids]"), [5000]);
    assert.ok(await ev("el('pickCount').disabled"));
    await ev("el('pickQ').value='5554998';paintPicker();pickPeople(-1);pickPeople(-2)");
    assert.deepEqual(await ev("[...selection.ids]"), [5000]);
    assert.ok(await ev("guestMatcher('jose')({en:'José'}) && guestMatcher('امل')({arab:'أَمل'})"));
    await ev("closeSheet();state.events=[];go('home');eventForm();el('en').value='Test';el('url').value='example.org/rsvp';changeStage(1)");
    assert.equal(await ev("draft.url"), "https://example.org/rsvp");
    assert.ok(await ev("document.querySelectorAll('#evForm option').length < 30"));
    await ev("chooseSample();el('sampleQuery').value='5554999';paintSamples()");
    await p.click("#choices button");
    assert.equal(await ev("sampleGuest().id"), 5000);
    await ev("saveEvent();pickPeople(-1);commitSelection();closeSheet()");
    assert.equal(await ev("members().length"), 5000);
    await ev("el('list').scrollTop=120000;el('list').onscroll()");
    const anchor = await ev("listPosition()");
    assert.ok(anchor?.id);
    await ev("window.beforeSkip=listPosition();mark(beforeSkip.id,2);undo()");
    const restored = await ev("listPosition()");
    assert.equal(restored?.id, anchor.id);
    assert.ok(Math.abs(restored.offset - anchor.offset) < 2);
    await ev("mark(5000,2);q='5554999';render()");
    await p.click(".emptySearch .outline");
    assert.deepEqual(await ev("[tab,q,listData()[0].id]"), [2, "5554999", 5000]);
    await ev("ev().ids=ev().ids.filter(id=>id!==4999);changeTab(0);q='5554998';paintList()");
    await p.click(".emptySearch .outline");
    assert.equal(await ev("selection.matches[0].id"), 4999);
    await ev("pickPeople(-1);commitSelection()");
    assert.equal(await ev("listData()[0].id"), 4999);
    await ev("ev().ids=[5000];go('guests',eid)");
    assert.ok(await ev("!document.querySelector('#app .foot .cta')"));
    await ev("ev().ids.push(4999);go('home');openQuick(eid);handoff(4999);receive('background');receive('foreground')");
    assert.deepEqual(await ev("count()"), [0,1,1]);
    await ev("undo()");
    assert.equal(await ev("listData()[0].id"), 4999);
    assert.deepEqual(errors, []);
    console.log("Large import, reload, navigation, scrolling, search and selection passed");
  } finally {
    await browser.close();
  }
}
run().catch((e) => { console.error(e); process.exitCode = 1; });
