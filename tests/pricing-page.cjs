// Local browser checks. Intercept every provider request and simulate checkout.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { generateKeyPairSync } = require("node:crypto");
const { launch } = require("./browser.cjs");
const site = require("../website/server.cjs");

async function run() {
  const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
  const server = site({
    googleId: "g", googleSecret: "gs", id: "rzp_test_example", secret: "s", key, iphone: true,
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  const browser = await launch();
  try {
    const page = await browser.newPage();
    const base = await (await fetch(origin + "/config")).json();
    let config = { ...base }, verify = false;
    const errors = [], orders = [];
    const receipt = { account: "guest@example.com", plan: "lifetime", payment: "pay_sample" };
    const script = `window.Razorpay = class {
      constructor(options) { this.options = options; }
      open() { window.checkoutOptions = this.options; }
    }`;
    page.on("pageerror", e => errors.push(e.message));
    await page.evaluateOnNewDocument(fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"));
    await page.setRequestInterception(true);
    page.on("request", request => {
      const url = new URL(request.url());
      const reply = (body, status = 200) => request.respond({
        status, contentType: "application/json", body: JSON.stringify(body),
      });
      if (url.href === "https://checkout.razorpay.com/v1/checkout.js")
        return request.respond({ contentType: "application/javascript", body: script });
      if (url.origin !== origin) {
        errors.push("Unexpected request to " + url.host);
        return request.abort();
      }
      switch (url.pathname) {
        case "/config": return reply(config, config ? 200 : 503);
        case "/signin":
        case "/private":
          config.account = url.pathname === "/signin" ? receipt.account : "private-" + "a".repeat(32);
          return request.respond({ status: 302, headers: { location: "/" } });
        case "/order":
          orders.push(JSON.parse(request.postData()).plan);
          return reply({token: "sample", order_id: "order_test", ...config.plans[orders.at(-1)]});
        case "/verify": return verify ? reply(receipt) : reply({}, 502);
        case "/status": return reply(receipt);
        default: return request.continue();
      }
    });
    const load = async () => {
      await page.goto(origin);
      await page.waitForSelector("#loading", {hidden:true});
      await page.evaluate(() => document.fonts.ready);
    };
    const fits = () => page.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll("label, label span, strong, .action, #who, #options")].every(e =>
        e.scrollWidth <= e.clientWidth + 1));
    const audit = async () => {
      const issues = await page.evaluate(async () => (await axe.run({
        runOnly: {type:"tag", values:["wcag2a","wcag2aa","wcag21aa","wcag22aa"]},
      })).violations.map(v => [v.id,v.nodes.map(n=>n.target)]));
      assert.deepEqual(issues, []);
    };
    const price = () => page.$eval("#pay", e => e.textContent);
    const signIn = async id => {
      await page.click('[value="lifetime"]');
      await Promise.all([page.waitForNavigation(), page.click(id)]);
      await page.waitForSelector("#pay:enabled");
      assert.equal(await price(), "Pay ₹499");
      assert(await fits());
    };

    for (const width of [1360, 1024, 881, 768, 390, 320]) {
      await page.setViewport({width, height: width === 320 ? 568 : 844});
      await load();
      assert(await fits(), "overflow at " + width);
      assert.equal(await price(), "Pay ₹199");
      await page.focus("[value=pass]");
      await page.keyboard.press("ArrowDown");
      assert.equal(await price(), "Pay ₹499");
      if (width === 320 || width === 1360) await audit();
    }
    await signIn("#private");
    assert.match(await page.$eval("#email", e => e.textContent), /InviteAll aaaaaaaa/);
    config = { ...base };
    await load();
    await signIn("#google");
    await audit();
    await page.click("#pay");
    await page.waitForFunction(() => window.checkoutOptions);
    assert.equal(await page.evaluate(() => checkoutOptions.amount), 49900);
    await page.evaluate(() => checkoutOptions.handler({ razorpay_payment_id: "pay_sample" }));
    await page.waitForFunction(() => document.querySelector("#pay").textContent === "Check again");
    verify = true;
    await page.click("#pay");
    await page.waitForSelector("#done", {visible: true});
    assert.deepEqual(orders, ["lifetime"]);
    assert.equal(await page.$eval("#summary", e => e.textContent), "Lifetime never expires.");
    assert(await fits());
    await audit();
    await load();
    await page.waitForSelector("#done", {visible: true});
    await Promise.all([page.waitForNavigation(), page.click("#another")]);
    await page.waitForSelector("#pay:enabled");
    assert.equal(await price(), "Pay ₹199");

    config = { ...base, account: "a".repeat(64) + "@example.com", iphone: false };
    await load();
    assert(await fits());
    assert.doesNotMatch(await page.$eval("#android", e=>e.textContent), /iPhone/);
    config = { ...base, plans: {
      pass: {...base.plans.pass, amount: 130000, digits: 0, currency:"IDR"},
      lifetime: {...base.plans.lifetime, amount: 1000000, digits: 0, currency:"IDR"},
    }};
    await load();
    assert(await fits());
    assert.equal(await page.$eval("#methods", e => e.textContent), "by card");
    for (const google of [true, false]) {
      config = { ...base, google, enabled:false };
      await load();
      assert(await page.$eval("#soon", e => !e.hidden));
      assert.equal(await page.$("#pay:enabled"), null);
      assert(await fits());
    }
    config = null;
    await load();
    assert.match(await page.$eval("#feedback", e => e.textContent), /reload/i);
    assert.deepEqual(errors, []);
    console.log("Pricing page layouts, accessibility, sign-in, payment retry, receipt and disabled states passed");
  } finally {
    await browser.close();
    server.close();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
