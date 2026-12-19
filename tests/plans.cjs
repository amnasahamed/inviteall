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
    const { privateKey, publicKey } =
      require("node:crypto").generateKeyPairSync("ec", {
        namedCurve: "prime256v1",
      });
    await p.setRequestInterception(true);
    p.on("request", (r) =>
      r.url().endsWith("/pilot.js")
        ? r.respond({
            contentType: "application/javascript",
            body:
              "const pilotKey=" +
              JSON.stringify(publicKey.export({ format: "jwk" })),
          })
        : r.continue(),
    );
    await p.goto(
      pathToFileURL(path.resolve(__dirname, "../web/index.html")).href,
    );
    const ev = (s) => p.evaluate(s);
    await p.waitForSelector(".welcome .cta", { timeout: 3000 });
    await p.click(".welcome .cta");
    await ev(
      "state.guests=[{id:1,en:'Sara',phone:'+14155550101',group:1}];state.events=[{id:1,name:'Hana & Ali',url:'https://example.org',msg:message(),status:{},type:0}];state.onboarded=state.sentTip=true;migrate();go('guests',1)",
    );
    await ev("handoff(1,0,true);receive('failed');closeSheet();mark(1,2)");
    assert.equal(await ev("remaining()"), 10);
    await ev("handoff(1,0,true);receive('foreground');receive('foreground')");
    assert.equal(await ev("remaining()"), 9);
    await ev("undo()");
    assert.equal(await ev("remaining()"), 10);
    await ev(
      "for(let i=0;i<10;i++){state.channel=i%2;handoff(1,0,true);receive('foreground')}",
    );
    assert.equal(await ev("remaining()"), 0);
    const opens = await ev("outbox.filter(m=>m.action==='open').length");
    await ev("mark(1,0);handoff(1,0,true)");
    assert.equal(await ev("outbox.filter(m=>m.action==='open').length"), opens);
    await p.waitForSelector("#planMeter");
    await new Promise((resolve) => setTimeout(resolve, 700));
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
    await ev("closeSheet();receive('loaded',lastSave)");
    assert.equal(await ev("remaining()"), 0);
    await ev(
      "state.usage.day='yesterday';go('guests',1);handoff(1,0,true);pending=null;resolveReturn(1)",
    );
    assert.equal(await ev("remaining()"), 9);
    await ev("handoff(1,0,true);pending.day='yesterday';receive('foreground')");
    assert.equal(await ev("remaining()"), 9);
    assert.equal(await ev("!!pilotKey"), true);
    {
      await ev("pilotSheet()");
      const id = await ev("state.pilotId");
      const proof = await require("./checkout.cjs")(id, privateKey);
      await ev("state.pilotId='other'");
      assert.equal(await ev("verifyPilot(state,'" + proof + "')"), false);
      await ev("state.pilotId='" + id + "'");
      assert.equal(await ev("verifyPilot(state,'bad')"), false);
      await ev("el('pilotProof').value='" + proof + "';applyPilot()");
      assert.equal(await ev("lifetime()"), true);
      await ev("closeSheet();state.usage.count=10;handoff(1,0,true)");
      assert.equal(await ev("!!pending"), true);
    }
    assert.deepEqual(errors, []);
    console.log("Daily limit, recovery, rollover and plan checks passed");
  } finally {
    await browser.close();
  }
}
run();
