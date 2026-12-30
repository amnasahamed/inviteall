const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const { openStore } = require("../website/store.cjs");
const { launch } = require("./browser.cjs");
const { privateKey: key } = crypto.generateKeyPairSync("ec", {namedCurve:"prime256v1"});
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(":memory:");
const store = openStore({key,mode:"test",db});
const owner = "owner@example.com";
let nonce;
const adminToken = "disabled-for-admin-google-test";
const server = require("../website/server.cjs")({
  key, store, adminEmail:owner, adminToken, googleId:"g", googleSecret:"test",
  exchange: async code => "h." + Buffer.from(JSON.stringify({
    aud:"g", iss:"https://accounts.google.com", nonce, sub:code,
    email:code === "other" ? "guest@example.com" : owner.toUpperCase(),
    exp:Date.now()/1000+120, email_verified:code!=="unverified"
  })).toString("base64url")+".s"
});
async function run() {
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+server.address().port;
  const get = (url,cookie="") => fetch(base+url,{redirect:"manual",headers:{cookie}});
  const post = async (route,body={},cookie="",origin=base) => {
    const r = await fetch(base+"/admin/"+route,{method:"POST",headers:{
      "content-type":"application/json",origin,cookie,authorization:"Bearer "+adminToken
    },body:JSON.stringify(body)});
    return {status:r.status,...await r.json()};
  };
  const jar = r=>r.headers.getSetCookie().map(c=>c.split(";")[0]).filter(s=>!s.endsWith("=")).join("; ");
  async function login(code,path="/admin/signin") {
    const start=await get(path);
    const q=new URL(start.headers.get("location")).searchParams;
    nonce=q.get("nonce");
    return get("/auth/callback?state="+q.get("state")+"&code="+code,jar(start));
  }
  assert.equal((await get("/admin")).status,200);
  for (const denied of ["other","unverified"]) {
    const res=await login(denied);
    assert.equal(res.headers.get("location"),"/admin?error=signin");
    assert.equal(jar(res),"");
  }
  const customer=jar(await login("owner","/signin"));
  assert.ok(customer.startsWith("session="));
  for(const route of ["users","list","grant","revoke","code","reset-phones","logout"]) {
    assert.equal((await post(route,{},customer)).status,401);
    assert.equal((await post(route)).status,401);
  }
  const admin=jar(await login("owner"));
  assert.equal((await post("list",{},admin,"https://example.net")).status,403);
  assert.equal((await post("list",{},admin)).owner,owner);
  assert.equal((await post("grant",{plan:"pass",account:"deleted"},admin)).status,400);
  const account="guest@example.com";
  const paid=store.grant({source:"payment",account,plan:"pass",paymentId:"pay_123"});
  const gift=async data=>(await post("grant",{account,plan:"pass",...data},admin)).grant;
  const long=await gift({plan:"lifetime"});
  assert.equal(store.current(account).plan,"lifetime");
  assert.equal((await post("revoke",{id:paid.id},admin)).status,409);
  assert.equal((await post("revoke",{id:long.id},admin)).status,200);
  assert.equal((await post("revoke",{id:long.id},admin)).status,409);
  assert.equal(store.current(account).expires,paid.expires);
  const stamp=Math.floor(Date.now()/1000);
  assert.equal((await gift({until:stamp+3600})).expires,stamp+3600);
  assert.equal(await gift({until:stamp-60}),undefined);
  assert.equal(await gift({until:stamp+60,days:7}),undefined);
  assert.equal(await gift({plan:"lifetime",until:stamp+60}),undefined);
  const device="ef".repeat(12);
  const manual=(await post("grant",{device,plan:"pass",days:30},admin)).grant;
  assert.equal((await post("code",{id:manual.id},admin)).code,manual.code);
  assert.equal((await post("revoke",{id:manual.id},admin)).status,200);
  assert.equal((await post("code",{id:manual.id},admin)).status,409);
  const old=await gift({account:"lost@example.com",days:2});
  db.prepare("UPDATE grants SET expires=? WHERE id=?").run(stamp-1,old.id);
  assert.equal((await post("list",{status:"expired"},admin)).total,1);
  assert.equal(store.current("lost@example.com"),null);
  assert.equal((await post("revoke",{id:old.id},admin)).status,409);
  assert.ok((await post("list",{search:"GUes"},admin)).grants.every(g=>g.account===account && !("code" in g)));
  assert.equal((await post("list",{search:"pay_12"},admin)).total,1);
  assert.equal((await post("logout",{},admin)).status,200);
  assert.equal((await post("list",{},admin)).status,401);
  const expired=jar(await login("owner"));
  db.exec("UPDATE admin_sessions SET until=0");
  assert.equal((await post("list",{},expired)).status,401);
  for(let i=0;i<19;i++)store.grant({account:"friend"+i+"@example.com",source:"admin",plan:i%2?"lifetime":"pass"});
  const auth=jar(await login("owner"));
  assert.equal((await post("list",{page:2},auth)).grants.length,4);
  store.signIn("first","unpaid@example.com");
  const people=await post("users",{search:"unpaid"},auth);
  assert.deepEqual(people.users,[{account:"unpaid@example.com",current:null}]);
  const paidAfterGift = store.grant({account:"paid@example.com",source:"admin",plan:"pass",days:7});
  const extension = store.grant({account:paidAfterGift.account,source:"payment",plan:"pass"});
  assert.equal(extension.expires,paidAfterGift.expires+90*86400);
  assert.equal(store.revoke(paidAfterGift.id).id,paidAfterGift.id);
  assert.equal(store.current(paidAfterGift.account).expires,extension.expires);
  const browser=await launch();
  try {
    const p=await browser.newPage(), errors=[];
    p.on("pageerror",err=>errors.push(err.message));
    await p.evaluateOnNewDocument(fs.readFileSync(require.resolve("axe-core/axe.min.js"),"utf8"));
    const wait=s=>p.waitForSelector(s,{visible:true,timeout:5000});
    const render=async name=>{
      for (const width of [1360,390,320]) {
        await p.setViewport({width,height:850});
        await p.evaluate(()=>document.fonts.ready);
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,name+" "+width);
        if(width!==390) {
          const issues=await p.evaluate(async()=>(await axe.run({
            runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21aa","wcag22aa"]}
          })).violations.map(v=>[v.id,v.nodes.slice(0,3).map(n=>n.target)]));
          assert.deepEqual(issues,[],name+" "+width+" "+JSON.stringify(issues));
        }
        if(process.env.ADMIN_SCREENSHOTS)await p.screenshot({path:"build/admin-check/"+name+width+".png",fullPage:name==="login"});
      }
      await p.setViewport({width:1360,height:850});
    };
    await p.goto(base+"/admin");
    await wait("#google");
    await render("login");
    const callback=await login("owner");
    const [name,value]=jar(callback).split("=");
    await browser.setCookie({name,value,url:base,httpOnly:true,sameSite:"Strict"});
    await p.reload();
    await wait("#rows .row");
    await render("desk");
    assert.equal(await p.$eval('[data-status="all"] b',e=>e.textContent),"26");
    await p.click("#next");
    await p.waitForFunction(()=>document.querySelectorAll("#rows .row").length===6);
    await p.click("#users");
    await wait(".user");
    await p.type("#search","unpaid");
    await p.waitForFunction(()=>document.querySelectorAll(".user").length===1);
    await p.click(".user button:last-child");
    assert.equal(await p.$eval("#recipient",e=>e.value),"unpaid@example.com");
    await p.click("#close");
    await p.click("#history");
    await wait("#rows .row");
    await p.click("#give");
    await p.type("#recipient","new@example.com");
    await p.select("#duration","custom");
    await p.evaluate(()=>document.querySelector("#days").value=11);
    await render("form");
    await p.click("#grant button");
    await wait("#actions .primary");
    await p.click("#actions .primary");
    await p.waitForFunction(()=>document.querySelector("#rows").textContent.includes("new@example.com"));
    assert.ok(Math.abs(store.current("new@example.com").expires-stamp-11*86400)<60);
    await p.click("#rows button");
    await p.click("#actions button:last-child");
    await p.click("#actions .primary");
    await p.waitForFunction(()=>document.querySelector("#rows .tag").textContent==="Revoked");
    assert.equal(store.current("new@example.com"),null);
    await p.type("#search","friend13");
    await p.waitForFunction(()=>document.querySelectorAll("#rows .row").length===1);
    await p.click("#logout");
    await wait("#google");
    assert.deepEqual(errors,[]);
    console.log("Admin access, cookies, checkout isolation, grants, expiry, revocation, search, page navigation and layouts passed");
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{server.close();server.closeAllConnections();store.close();});
