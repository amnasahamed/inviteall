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
    await ev("go('setup');practice();demoResult(true);demoResult(false)");
    assert.equal(await ev("outbox.some(m=>m.action==='open')"), false);
    await ev("prefs();el('countryQ').value='971';searchCountries('971')");
    assert.equal(
      await ev(
        "document.querySelectorAll('#choices button:not([hidden])').length",
      ),
      1,
    );
    await ev(
      "selectCountry('AE');syncInfo(true);syncNow();receive('contacts',[{name:'Hana Saeed',phones:['+14155550113','+14155550114']},{name:'Omar',phones:['+14155550115']},{name:'No phone',phones:['junk']}])",
    );
    assert.equal(await ev("state.guests.length"), 0);
    assert.equal(await ev("importPlan.invalid.length"), 1);
    await ev(
      "commitImport();eventForm();el('en').value='Hana & Ali';el('url').value='https://example.org/wedding';el('arabName').value='هنا وعلي';keepDraft();leaveEditor();exitEditor(false);eventForm(null,true)",
    );
    assert.equal(await ev("el('en').value"), "Hana & Ali");
    await ev(
      "changeStage(1);setEditLang(1);el('text').value='أهلًا {first_name}';preview(true);saveEvent()",
    );
    assert.equal(await ev("members().length"), 0);
    await p.click("#choices input");
    await p.click("#pickCount");
    assert.equal(await ev("members().length"), 1);
    await ev(
      "closeSheet();go('contacts');syncInfo();syncNow();receive('contacts',[{name:'Laila',phones:['+14155550116']}]);commitImport()",
    );
    assert.equal(await ev("members().length"), 1);
    await ev(
      "chooseAudience(null,false,true);pickPeople(-1);el('batchAction').value=1;commitSelection()",
    );
    assert.equal(await ev("state.guests[0].group"), 1);
    await ev("undoBulk()");
    assert.equal(await ev("state.guests[0].group"), 3);
    await ev(
      "chooseAudience(eid);pickPeople(-1);commitSelection();go('guests',eid);q='hana';paintList();startQueue()",
    );
    await p.click("dialog .cta");
    assert.deepEqual(await ev("listData().map(x=>x.id)"), [1]);
    await ev("go('home');resume(eid)");
    assert.deepEqual(await ev("[page,q,listData().length]"), [
      "quick",
      "hana",
      1,
    ]);
    await ev("pickLang(1)");
    await p.click("dialog .item:last-child");
    assert.match(await ev("personal(guest(1))"), /^أهلًا Hana/);
    await ev("handoff(1);el('remember').checked=true;setNumber(1,1,true)");
    assert.equal(await ev("outbox.at(-1).number"), "14155550114");
    assert.equal(await ev("outbox.at(-1).text===personal(guest(1))"), true);
    const stored = await ev("lastSave");
    await p.reload();
    await p.waitForSelector(".welcome .cta");
    await p.evaluate((v) => receive("loaded", v), stored);
    assert.match(await ev("el('modal').innerText"), /Did you send/);
    assert.equal(await ev("outbox.some(m=>m.action==='open')"), false);
    await ev("resolveReturn(1);handoff(1)");
    assert.match(await ev("el('modal').innerText"), /Send again/);
    await ev(
      "closeSheet();mark(1,0);editOne(1);el('one').value='Custom {name}';saveOne(1);go('home');eventForm(eid);el('url').value='https://example.org/new';leaveEditor();exitEditor(false);go('guests',eid);mark(2,2);go('home');eventForm(null,true);changeStage(1);saveEvent();go('guests',eid);handoff(1)",
    );
    assert.equal(await ev("stat(guest(2))"), 2);
    assert.match(await ev("el('modal').innerText"), /Event details changed/);
    await ev("saveOne(1,true);handoff(1)");
    assert.match(await ev("outbox.at(-1).text"), /example.org\/new/);
    await ev("receive('failed')");
    assert.equal(await ev("stat(guest(1))"), 0);
    await p.click("dialog .plain");
    assert.equal(await ev("outbox.at(-1).action"), "copy");
    await ev(
      "go('contacts');contactForm(1);el('cnAr').value='هناء';el('saluteAR').value='أختي';document.querySelector('dialog form').requestSubmit()",
    );
    assert.equal(await ev("guest(1).en"), "Hana Saeed");
    assert.match(await ev("personal(guest(1))"), /أختي/);
    await ev("go('guests',eid);dropPerson(2,false)");
    assert.equal(await ev("members().length"), 2);
    assert.equal(await ev("state.guests.length"), 3);
    await ev(
      "go('contacts');dropPerson(2,true);for(let i=0;i<35;i++)state.guests.push({id:100+i,en:String.fromCharCode(65+i%26)+' name',phone:'+14155550000',group:1});render()",
    );
    assert.ok(await ev("!!el('alphabet')"));
    await ev("go('settings')");
    await p.click("[role=switch]");
    assert.equal(await ev("state.haptics"), false);
    await ev("go('home');delete ev().ids;delete ev().lang;migrate()");
    assert.equal(await ev("members().length"), 37);
    assert.deepEqual(errors, []);
    console.log(
      "Upgrade, audience, studio, interruption and recovery tests passed",
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
