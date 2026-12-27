const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { launch } = require("./browser.cjs");
const { openStore } = require("../website/store.cjs");
const site = require("../website/server.cjs");

async function test() {
  const {privateKey:key, publicKey} = crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
  const store = openStore({key,mode:"test"});
  const server = require("node:http").createServer();
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const origin = "http://localhost:"+server.address().port;
  const start = () => site({origin,store,key,iphone:true,googleId:"g",googleSecret:"gs",id:"rzp_test_demo",secret:"s",
    request: async (_,data)=> ({id:"order_demo", ...data})});
  let app = start();
  server.on("request",(req,res)=>app.emit("request",req,res));
  const browser = await launch();
  try {
    const p = await browser.newPage();
    p.setDefaultTimeout(8000);
    p.on("pageerror",e=>console.error(e.message));
    await p.setRequestInterception(true);
    p.on("request",r=>r.url().startsWith(origin) ? r.continue() : r.abort());
    // Restart the server between starting and confirming every passkey.
    let finish;
    p.on("request",r=>{if(r.url()===origin+"/passkey/finish"){app=start();finish={data:r.postData()};}});
    const client = await p.createCDPSession();
    await client.send("WebAuthn.enable");
    await client.send("WebAuthn.addVirtualAuthenticator",{options:{protocol:"ctap2",transport:"internal",hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
    const device = "a".repeat(24);
    const link = origin+"/connect?device="+device+"&ios=1";
    await p.goto(link);
    await p.waitForSelector("#private",{visible:true});
    assert.match(await p.$eval("#again",el=>el.href),/switch=1.*ios=1/);
    assert.equal(await p.$("details"),null);
    await p.goto(origin+"/private");
    await p.click("#create");
    await p.waitForSelector("#who",{visible:true});
    const post = (url,data={})=>p.evaluate(async (url,data)=>{
      const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
      return {status:res.status,...await res.json()};
    },url,data);
    const order = await post("/order",{plan:"lifetime"});
    assert.equal(order.status,200);
    const account = store.orderById(order.order_id).account;
    assert.match(account,/^private-/);
    store.grant({account,plan:"lifetime",source:"test"});
    await post("/signout");
    await p.goto(link);
    await p.waitForSelector("#private",{visible:true});
    await p.click("#private");
    await p.waitForSelector("#login");
    await p.click("#login");
    await p.waitForSelector("#activate",{visible:true});
    assert(finish);
    const replay = await p.evaluate(async data=>(await fetch("/passkey/finish",{method:"POST",headers:{"Content-Type":"application/json"},body:data})).status,finish.data);
    assert.equal(replay,401,"a passkey response works once");
    await p.click("#activate");
    await p.waitForSelector("#back",{visible:true});
    const callback = new URL(await p.$eval("#back",el=>el.href));
    assert.equal(callback.host,"activate");
    assert.equal(callback.protocol,"app.inviteall.mobile:");
    const [plan,expires,sig]=callback.searchParams.get("code").split(".");
    assert(crypto.verify("sha256",Buffer.from(["InviteAll","test","v2",device,plan,expires].join(":")),{key:publicKey,dsaEncoding:"ieee-p1363"},Buffer.from(sig,"base64")));
    assert.equal(await p.$("#code"),null);
    assert.equal((await post("/account/delete")).status,200);
    assert.equal(store.current(account),null);
    assert.equal((await post("/activate",{device})).status,401);
    console.log("iPhone private account registration, login, signed activation and deletion passed");
  } finally {await browser.close();server.close();store.close();}
}
test().catch(e=>{console.error(e);process.exitCode=1});
