const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { openStore } = require("../website/store.cjs");
const { launch } = require("./browser.cjs");
const { privateKey:key, publicKey } = crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
const db=new DatabaseSync(":memory:"), mode="live";
const store=openStore({db,mode,key});
const device="c1".repeat(12), account="synthetic@example.com";
const gift=(recipient={device})=>store.grant({...recipient,source:"admin",plan:"lifetime"});
const status=code=>store.planStatus({code,device,nonce:"7".repeat(32)});

// Exercise an old code with no issuance fingerprint, then a slot reset.
const legacy=gift({account});
const prior=store.activate(account,device);
db.exec("DELETE FROM issued_plans");
assert.equal(status(prior.code).status,"unchanged");
store.resetPhones(account);
assert.ok(store.revoke(legacy.id));
assert.equal(status(prior.code).status,"revoked");
const stamped=gift({account});
const activated=store.activate(account,device);
store.revoke(stamped.id);
assert.equal(status(activated.code).status,"revoked");
assert.equal(status(activated.code.replace("lifetime.0","pass.123")),null);
const paid=store.grant({source:"payment",account,plan:"pass",days:30});
const premium=gift({account});
const both=store.activate(account,device);

async function run() {
  const browser=await launch();
  try {
    const p=await browser.newPage(), errors=[];
    p.on("pageerror",e=>errors.push(String(e)));
    await p.setOfflineMode(true);
    await p.evaluateOnNewDocument((device)=>{
      window.outbox=[];
      window.Invite={post(s) {
        const m=JSON.parse(s);
        outbox.push(m);
        if(m.action==="load") setTimeout(()=>receive("loaded",null),1);
      }};
    },device);
    await p.setRequestInterception(true);
    p.on("request",r=>r.url().endsWith("/activation.js") ? r.respond({
      contentType:"application/javascript",body:"const activation="+JSON.stringify({
        mode,ios:true,site:"https://pay.inviteall.app",key:publicKey.export({format:"jwk"})
      })
    }) : r.continue());
    await p.goto(pathToFileURL(path.resolve(__dirname,"../web/index.html")).href);
    await p.waitForFunction("ready");
    const ev=s=>p.evaluate(s);
    const accept=code=>p.evaluate(code=>acceptCode(code),code);
    const reply=(q,body)=>p.evaluate(value=>receive("planStatus",value),{nonce:q.nonce,...body});
    const last=()=>ev("outbox.filter(m=>m.action==='checkPlan').at(-1)");
    await p.evaluate(device=>{state.installId=device;state.usage={day:localDay(),count:4};},device);
    assert.equal(await last(),undefined);
    const offline=gift();
    assert.equal(await accept(offline.code),"");
    const q=await last();
    assert.deepEqual(Object.keys(q).sort(),["action","code","device","nonce"]);
    assert.equal(store.planStatus(q).status,"unchanged");
    store.revoke(offline.id);
    await reply(q,{});
    assert.equal(await ev("unlimited()"),true,"offline failures preserve access");
    await ev("receive('planOnline')");
    const retry=await last();
    assert.notEqual(q.nonce,retry.nonce);
    await reply(retry,store.planStatus(q));
    assert.equal(await ev("unlimited()"),true,"a response for a previous nonce is ignored");
    await ev("receive('foreground');showPlan()");
    const now=await last();
    await reply(now,store.planStatus(now));
    assert.equal(await ev("unlimited()"),false);
    assert.equal(await ev("remaining()"),6);
    assert.equal(await ev("JSON.parse(lastSave).state.planCode"),undefined);
    assert.ok(await accept(offline.code),"cannot paste a revoked code offline");
    await ev("receive('loaded',lastSave)");
    assert.ok(await accept(offline.code),"cannot replay after restart");
    await ev("resetAll()");
    assert.ok(await accept(offline.code),"guest reset preserves revocations");
    const first=gift(),second=gift();
    await accept(first.code);
    const old=await last();
    store.revoke(first.id);
    await ev("receive('planOnline')");
    const current=await last();
    await reply(old,store.planStatus(old));
    assert.equal(await ev("unlimited()"),true);
    await reply(current,store.planStatus(current));
    assert.equal(await ev("unlimited()"),false);
    await accept(second.code);
    const manual=await last();
    store.revoke(second.id);
    await ev("receive('store',{owned:[{id:storeIds.lifetime,time:Date.now()}],offers:[]})");
    await reply(manual,store.planStatus(manual));
    assert.equal(await ev("unlimited() && !state.planCode"),true,"store plan survives");
    await ev("shop.owned=[];window.webkit={messageHandlers:{invite:{postMessage:window.Invite.post}}}");
    assert.equal(await accept(both.code),"");
    const iphone=await last();
    store.revoke(premium.id);
    await reply(iphone,store.planStatus(iphone));
    assert.deepEqual(await ev("[plan().plan,plan().expires]"),["pass",paid.expires]);
    assert.equal(status(await ev("state.planCode")).status,"unchanged");
    await ev("closeSheet();state.lock=true;receive('background');outbox.length=0;receive('foreground');receive('planOnline')");
    assert.equal(await last(),undefined);
    await ev("receive('auth',true)");
    assert.equal((await last()).device,device);
    assert.deepEqual(errors,[]);
    console.log("Offline retry, signed revocation, replay, recovery, legacy grants, Apple/Play and paid fallback passed");
  } finally { await browser.close(); store.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1});
