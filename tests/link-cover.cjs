const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const puppeteer = require("puppeteer-core");

(async () => {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    args: ["--allow-file-access-from-files"],
  });
  try {
    const p = await browser.newPage();
    await p.setOfflineMode(true);
    await p.evaluateOnNewDocument(() => {
      window.calls = [];
      window.Invite = { post(raw) {
        const m = JSON.parse(raw);
        if (m.action === "linkCover") calls.push(m);
      } };
    });
    await p.goto(pathToFileURL(path.resolve(__dirname, "../web/index.html")).href);
    const ev = code => p.evaluate(code);
    await ev(`receive("loaded", null); selectCountry("AE"); state.onboarded=true;
      state.reduceMotion=true; go("home"); eventForm();
      el("en").value="Lana & Adam"; el("url").value="https://invite.example/a?event=1#top";
      preview(true); el("url").dispatchEvent(new Event("change"))`);
    assert.equal(await ev("calls[0].url"), "https://invite.example/a?event=1");
    assert.deepEqual(await ev("Object.keys(calls[0]).sort()"), ["action","id","image","url"]);
    await ev('receive("linkCover",{id:calls[0].id, redirect:"/wedding/page"})');
    assert.equal(await ev("calls[1].url"), "https://invite.example/wedding/page");
    await ev(`receive("linkCover",{id:calls[1].id,data:'<head><script>window.unsafe=true</script><meta content="../cover.jpg?x=1&amp;y=2" property="og:image"></head>'})`);
    assert.equal(await ev("calls[2].url"), "https://invite.example/cover.jpg?x=1&y=2");
    assert.equal(await ev("calls[2].image"), true);
    assert.equal(await ev("!!window.unsafe"), false);
    await ev(`window.jpeg=document.createElement("canvas").toDataURL("image/jpeg").split(",")[1];
      receive("linkCover",{id:calls[2].id,data:jpeg})`);
    await p.waitForSelector("#paper .picture img");
    await ev('changeStage(1);saveEvent();closeSheet();go("home")');
    await p.waitForSelector(".coverButton .picture img");
    assert.equal(await ev('state.events[0].url'), "https://invite.example/a?event=1#top");
    assert.equal(await ev('state.events[0].photo'), undefined);
    await ev('receive("loaded",lastSave)');
    assert.equal(await ev('!!document.querySelector(".coverButton img")'),true);
    assert.equal(await ev("calls.length"),3);
    await ev('state.events[0].url="https://invite.example/b";render()');
    assert.equal(await ev('!!document.querySelector(".coverButton img")'),false);
    await ev('state.events[0].url="https://invite.example/c";render()');
    await ev('receive("linkCover",{id:calls[3].id,data:\'<meta property="og:image" content="/stale">\'})');
    assert.equal(await ev("calls.length"),5);
    await ev('receive("linkCover",{id:calls[4].id,data:\'<meta property="og:image" content="file:///local">\'})');
    assert.equal(await ev('!!document.querySelector(".coverButton img")'),false);
    await ev('state.events[0].photo="data:image/jpeg;base64,"+jpeg;state.events[0].url="https://invite.example/d";render()');
    assert.equal(await ev('!!document.querySelector(".coverButton img")'),true);
    assert.equal(await ev("calls.length"),5);
    console.log("Open Graph redirect, thumbnail, offline cache, stale link, fallback and manual cover checks passed");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
