const puppeteer=require('puppeteer-core'),{pathToFileURL}=require('url'),path=require('path'),fs=require('fs')
const wait=n=>new Promise(r=>setTimeout(r,n))
;(async()=>{
 const browser=await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--allow-file-access-from-files']})
 try{
 const p=await browser.newPage()
 p.on('pageerror',console.error)
 await p.setViewport({width:393,height:852,deviceScaleFactor:3})
 await p.evaluateOnNewDocument(()=>window.Invite={post:()=>{}})
 await p.goto(pathToFileURL(path.resolve("web/index.html")).href)
const out='store/ios/'
await p.evaluate("receive('loaded',null);selectCountry('US');state.guests=['Evelyn Rose','Noah Martin','Hana Ali','Maya James','Daniel Young','Zara Ahmed','Sam Cole','Grace Lee','Aisha Khan','Alex Stone','Mira Noor','Sarah Wells'].map((en,i)=>({en,id:i+1,phone:'+120255501'+(10+i),group:i%3}));state.events=[{id:1,name:'Lana & Adam',date:'2027-05-22',url:'https://example.com/lana-adam',msg:message(),status:{9:{s:1},10:{s:1},11:{s:1},12:{s:2}},type:0}];state.onboarded=state.sentTip=true;migrate();go('home',1)")
await p.evaluate(()=>document.fonts.ready)
for(let [i,page] of ['quick','guests','home','privacy'].entries()){
await p.evaluate(page=>go(page,1),page)
await wait(950)
await p.screenshot({path:out+'Listing/'+(i+1)+'.png'})
}
}finally{await browser.close()}})()
