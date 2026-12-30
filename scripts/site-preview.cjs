// Capture the bundled UI offline with fictional guests and reserved example numbers.
const { launch } = require("../tests/browser.cjs");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const fs = require("node:fs");

async function capture() {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setOfflineMode(true);
    await page.setViewport({ width: 390, height: 768, deviceScaleFactor: 3 });
    await page.evaluateOnNewDocument(() => { window.Invite = { post() {} }; });
    await page.goto(pathToFileURL(path.resolve(__dirname, "../web/index.html")).href);
    await page.evaluate(() => {
      receive("loaded", null);
      selectCountry("US");
      const people = ["Amal Noor","Daniel Lee","Hana Ali","Maya James","Evelyn Rose","Zara Ahmed",
        "Sam Cole","Grace Lin","Aisha Khan","Alex Stone","Mira Noor","Sarah Wells"];
      state.guests = people.map((en, i) => ({
        en, id: i+1, phone: "+120255501"+(10+i), group: i%3,
        avatar: [4,2,1,6,7,8,5,0,9,10,11,3][i],
      }));
      state.events = [{
        id: 1, name: "Lana & Adam", date: "2027-05-22", url: "https://example.com/lana-adam",
        msg: "Dear {first_name},\n\nWe’d love to have you with us on our wedding day, {date}.\n\n{link}",
        status: {9:{s:1},10:{s:1},11:{s:1},12:{s:2}}, type: 0,
      }];
      state.reduceMotion = state.onboarded = state.sentTip = true;
      migrate();
    });
    for (const [i, screen] of ["quick","guests","home"].entries()) {
      await page.evaluate(async name => {
        go(name, 1);
        await document.fonts.ready;
        await Promise.all(Array.from(document.images, image => image.decode()));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }, screen);
      await page.screenshot({
        path: path.resolve(__dirname, "../public/inviteall", (i+1)+".webp"),
        type: "webp", quality: 95,
      });
    }
    for (const name of ["engraving","portraits","wax"]) {
      fs.copyFileSync(path.resolve(__dirname, "../web/art", name+".svg"),
        path.resolve(__dirname, "../public/inviteall", name+".svg"));
    }
  } finally { await browser.close(); }
}
capture().catch(error => {console.error(error); process.exitCode = 1;});
