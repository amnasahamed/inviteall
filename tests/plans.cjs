const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const puppeteer = require("puppeteer-core");
const { openStore } = require("../website/store.cjs");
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
      r.url().endsWith("/activation.js")
        ? r.respond({
            contentType: "application/javascript",
            body:
              "const activation=" +
              JSON.stringify({
                mode: "live",
                ios: false,
                site: "https://pay.example.com",
                key: publicKey.export({ format: "jwk" }),
              }),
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
    {
      await ev("activationSheet()");
      const id = await ev("state.installId");
      assert.match(id, /^[a-f0-9]{24}$/);
      const live = openStore({ key: privateKey, mode: "live" }),
        test = openStore({ key: privateKey, mode: "test" });
      const code = (store, plan, device = id, days) =>
        store.grant({ device, plan, days, source: "admin" }).code;
      const enter = async (value) => {
        await ev("activationSheet()");
        await p.$eval("#planCode", (x, v) => (x.value = v), value);
        await ev("applyCode()");
      };
      const pass = code(live, "pass");
      for (const bad of [
        "",
        "bad",
        code(test, "lifetime"),
        code(live, "lifetime", "a".repeat(24)),
        pass.replace(/^pass\.\d+/, "pass.99999999999"),
        pass.replace(/^pass\.\d+/, "lifetime.0"),
      ]) {
        await enter(bad);
        assert.equal(await ev("unlimited()"), false, bad);
        assert.notEqual(await ev("el('planError').textContent"), "");
      }
      // Pasted out of a chat with a line break in the middle.
      await enter(" " + pass.slice(0, 40) + "\n" + pass.slice(40) + " ");
      assert.equal(await ev("unlimited()"), true);
      await new Promise((resolve) => setTimeout(resolve, 700));
      if (process.env.SHOT_PASS)
        await p.screenshot({ path: process.env.SHOT_PASS });
      await ev("closeSheet();state.usage.count=10;handoff(1,0,true)");
      assert.equal(await ev("!!pending"), true);
      await ev("receive('foreground')");
      assert.equal(await ev("state.usage.count"), 10);
      const settled = () => new Promise((resolve) => setTimeout(resolve, 100));
      await ev("save();receive('loaded',lastSave)");
      await settled();
      assert.equal(await ev("unlimited()"), true, "survives a restart");
      // The pass stops on its own, without a restart.
      await ev("window.realNow=Date.now;Date.now=()=>realNow()+91*86400000");
      assert.equal(await ev("unlimited()"), false);
      await ev("showPlan()");
      assert.match(await ev("el('modal').textContent"), /Wedding Pass ended/);
      await ev("Date.now=realNow");
      await enter(code(live, "lifetime"));
      assert.equal(await ev("access.plan"), "lifetime");
      await enter(pass);
      assert.equal(await ev("access.plan"), "lifetime", "never downgrades");
      await ev("resetAll()");
      await settled();
      assert.equal(await ev("state.guests.length"), 0);
      assert.equal(await ev("unlimited()"), true, "survives a data reset");
      // Google sign-in returns through a link, possibly while the app is locked.
      await ev("showPlan()");
      assert.match(await ev("el('modal').textContent"), /delete account/);
      await ev("googleSignIn()");
      assert.deepEqual(await ev("outbox.at(-1)"), {
        action: "signin",
        url: "https://pay.example.com/connect?device=" + id,
      });
      // The paid page's "Open InviteAll" button goes straight to the last step.
      await ev("outbox.length=0;receive('activation','signin')");
      assert.equal(await ev("outbox.at(-1).action"), "signin");
      await ev("access=null;state.planCode=null;closeSheet();receive('activation','bad')");
      await settled();
      assert.equal(await ev("unlimited()"), false);
      const lifetime = code(live, "lifetime");
      await ev("showPlan()");
      await new Promise((resolve) => setTimeout(resolve, 700));
      if (process.env.SHOT_FREE)
        await p.screenshot({ path: process.env.SHOT_FREE });
      await ev("ar=true;render();showPlan()");
      await new Promise((resolve) => setTimeout(resolve, 700));
      if (process.env.SHOT_FREE)
        await p.screenshot({ path: process.env.SHOT_FREE.replace(".png", "-ar.png") });
      await ev("ar=false;render();closeSheet()");
      await ev("state.lock=true;receive('background')");
      await ev("receive('activation'," + JSON.stringify(lifetime) + ")");
      await settled();
      assert.equal(await ev("unlimited()"), false, "waits for the lock");
      assert.equal(await ev("el('app').dataset.p"), "locked");
      await ev("receive('foreground');receive('auth',true)");
      await settled();
      assert.equal(await ev("unlimited()"), true);
      await ev("state.lock=false;save()");
      // Store rules: nothing in the app may mention a price or where to buy.
      await ev("activationSheet()");
      assert.doesNotMatch(
        await ev("el('modal').textContent"),
        /₹|\$|https?:|\.in\b|buy|pay|price|website/i,
      );
      await ev(
        "shop={offers:[],owned:[]};window.webkit={messageHandlers:{invite:{postMessage(){}}}};showPlan()",
      );
      assert.equal(await ev("unlimited()"), false, "off on iPhone by default");
      assert.doesNotMatch(await ev("el('modal').textContent"), /code/i);
      await ev("activation.ios=true");
      assert.equal(await ev("unlimited()"), true);
      assert.equal(await ev("canPaste()"), false, "never a typed code on iPhone");
      await ev("showPlan()");
      assert.doesNotMatch(await ev("el('modal').textContent"), /activation code/i);
      // A StoreKit pass can overlap with a new lifetime web plan.
      await ev("access=null;state.planCode=null;shop.owned=[{id:storeIds.pass,time:Date.now()}]");
      assert.equal(await ev("plan().plan"), "pass");
      assert.equal(await ev("acceptCode(" + JSON.stringify(lifetime) + ")"), "");
      assert.equal(await ev("plan().plan"), "lifetime");
      await ev("shop.owned=[];delete window.webkit;closeSheet()");

      // Store purchases work alone, with website plans switched off.
      await ev("access=null;state.planCode=null;activation.key=null;activation.site=null");
      const now = Date.now();
      const shop = (owned, offers = true) =>
        ev(
          "receive('store'," +
            JSON.stringify({
              offers: offers
                ? [
                    { id: "app.inviteall.mobile.pass", price: "₹199.00" },
                    { id: "app.inviteall.mobile.lifetime", price: "₹499.00<b>" },
                  ]
                : [],
              owned: owned.map(([name, time]) => ({
                id: "app.inviteall.mobile." + name,
                time,
              })),
            }) +
            ")",
        );
      const modal = () => ev("el('modal').textContent");
      await shop([], false);
      await ev("showPlan()");
      assert.doesNotMatch(await modal(), /₹|Lifetime/, "hidden until the store answers");
      await shop([]);
      assert.match(await modal(), /90 days · ₹199\.00[^]*Lifetime · ₹499\.00<b>/);
      await new Promise((resolve) => setTimeout(resolve, 700));
      if (process.env.SHOT_SHOP)
        await p.screenshot({ path: process.env.SHOT_SHOP });
      await ev("buyPlan('pass')");
      assert.deepEqual(await ev("outbox.at(-1)"), {
        action: "buy",
        id: "app.inviteall.mobile.pass",
        again: true,
      });
      for (const result of ["cancelled", "pending", "failed", "done"])
        await ev("receive('purchase','" + result + "')");
      assert.equal(await ev("unlimited()"), false, "only a store record unlocks");
      await shop([["pass", now]]);
      assert.equal(await ev("unlimited()"), true);
      assert.doesNotMatch(await modal(), /90 days/, "no second pass while one runs");
      assert.match(await modal(), /Lifetime · /);
      await shop([["pass", now - 91 * 86400000]]);
      assert.equal(await ev("unlimited()"), false);
      assert.match(await modal(), /Wedding Pass ended/);
      await shop([["pass", now], ["lifetime", now], ["unknown", now]]);
      assert.equal(await ev("plan().plan"), "lifetime");
      await ev("save();receive('loaded',lastSave)");
      assert.equal(await ev("outbox.some(m=>m.action==='store')"), true);
      await shop([]);
      assert.equal(await ev("unlimited()"), false, "a store refund takes effect");
    }
    assert.deepEqual(errors, []);
    console.log("Daily limit, recovery, rollover and plan checks passed");
  } finally {
    await browser.close();
  }
}
run();
