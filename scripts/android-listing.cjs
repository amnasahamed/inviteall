const puppeteer=require('puppeteer-core'),{pathToFileURL}=require('url'),path=require('path'),fs=require('fs')
const wait=n=>new Promise(r=>setTimeout(r,n))
;(async()=>{
 const browser=await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--allow-file-access-from-files']})
 try{
 const p=await browser.newPage()
 p.on('pageerror',console.error)
 await p.setViewport({width:432,height:768,deviceScaleFactor:3})
 await p.evaluateOnNewDocument(()=>window.Invite={post:()=>{}})
 await p.goto(pathToFileURL(path.resolve("web/index.html")).href)
const out='store/android/'
await p.evaluate("receive('loaded',null);selectCountry('US');state.guests=['Evelyn Rose','Noah Martin','Hana Ali','Maya James','Daniel Young','Zara Ahmed','Sam Cole','Grace Lee','Aisha Khan','Alex Stone','Mira Noor','Sarah Wells'].map((en,i)=>({en,id:i+1,phone:'+120255501'+(10+i),group:i%3}));state.events=[{id:1,name:'Lana & Adam',date:'2027-05-22',url:'https://example.com/lana-adam',msg:message(),status:{9:{s:1},10:{s:1},11:{s:1},12:{s:2}},type:0}];state.onboarded=state.sentTip=true;migrate();go('home',1)")
await p.evaluate(()=>document.fonts.ready)
for(let [i,page] of ['quick','guests','home','privacy'].entries()){
await p.evaluate(page=>go(page,1),page)
await wait(950)
await p.screenshot({path:out+'Phone/'+(i+1)+'.png'})
}
await p.setViewport({width:1024,height:500,deviceScaleFactor:1})
await p.goto('about:blank')
const art=file=>'data:image/'+(file.endsWith('.svg')?'svg+xml':'png')+';base64,'+fs.readFileSync('web/art/'+file).toString('base64')
await p.setContent('<style>body{margin:0;background:radial-gradient(circle at 100% 0,#ffbdc9,transparent 60%),linear-gradient(130deg,#eee7ff,#fff2e2);height:500px;display:flex;align-items:center;justify-content:center;gap:82px;color:#5c1026}section{text-align:center;font:30px/1.3 Georgia}img{display:block;margin:0 auto 18px}aside img{border-radius:23%;box-shadow:0 26px 50px #a7284238;transform:rotate(10deg);margin:0}</style><section><img width=380 src="'+art('Signature.svg')+'">Your wedding guest list,<br>one invitation at a time.</section><aside><img width=258 src="'+art('icon.png')+'"></aside>')
await p.screenshot({path:out+'Feature.png'})
}finally{await browser.close()}
})()
