// Run from the project root. Only fictional guests and reserved demo numbers are used.
const puppeteer = require('puppeteer-core');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const file = relative => pathToFileURL(path.resolve(relative)).href;
const pages = [
  ['home','Wedding invites','made personal','#a70e3e','#ef4262','#fff9ec','#ffdbbf',-3],
  ['guests','Send or skip','as you go','#ffdfda','#fff6e8','#43142b','#bc1c42',3],
  ['quick','One draft for','each guest','#590f35','#962c59','#fff5e7','#ffc8bf',-2],
  ['pick','Choose your','guest list','#fbc6d2','#fff7ea','#521331','#b61442',2],
  ['arabic','English or','Arabic','#bc2547','#f16878','#fff7ea','#ffe0bf',-3],
  ['privacy','Contacts stay','on your phone','#a1e0cd','#eefff6','#133e3f','#106653',2],
];
async function render(platform) {
  const apple = platform.startsWith('ios');
  const medium = platform === 'ios-medium';
  const folder = medium ? 'store/ios/Medium' : apple ? 'store/ios/Listing' : 'store/android/Phone';
  fs.mkdirSync(folder,{recursive:true});
  const h = medium ? 852*440/393 : apple ? 956 : 782.222;
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args:['--allow-file-access-from-files']
  });
  try {
    const app=await browser.newPage(), canvas=await browser.newPage();
    await app.setOfflineMode(true);
    await app.setViewport({width:375,height:748,deviceScaleFactor:3});
    await app.evaluateOnNewDocument(()=>{window.Invite={post(){}}});
    await app.goto(file('web/index.html'));
    await app.evaluate(()=>{
      receive('loaded',null);selectCountry('AE');
      state.guests=['Amal Noor','Daniel Lee','Hana Ali','Maya James','Evelyn Rose','Zara Ahmed','Sam Cole','Grace Lin','Aisha Khan','Alex Stone','Mira Noor','Sarah Wells'].map((en,i)=>({
        en,id:i+1,phone:'+120255501'+(10+i),group:i%3,avatar:[4,2,1,6,7,8,5,0,9,10,11,3][i],arab:['أمل نور','دانيال لي','هناء علي','مايا جيمس','إيفلين روز','زارة أحمد','سام كول','غريس لين','عائشة خان','أليكس ستون','ميرا نور','سارة ويلز'][i]
      }));
      state.events=[{id:1,name:'Lana & Adam',arab:'لانا وآدم',date:'2027-05-22',url:'https://example.com/lana-adam',
        msg:'Dear {first_name},\n\nWe’d love to have you with us on our wedding day, {date}. ♥\n\n{link}',
        msgAR:'أهلًا {first_name}،\n\nيسعدنا أن تشاركنا فرحة زفافنا يوم {date} ♥\n\n{link}',
        status:{9:{s:1},10:{s:1},11:{s:1},12:{s:2}},type:0}];
      state.reduceMotion=state.onboarded=state.sentTip=true;
      migrate();
    });
    await canvas.goto(file("web/fonts.css"));
    await canvas.setViewport({width:medium?393:apple?440:360,height:medium?852:apple?956:640,deviceScaleFactor:3});
    for (const [i,[screen,line,em,bg,light,ink,accent,tilt]] of pages.entries()) {
      await app.evaluate(screen=>{
        ar=screen==='arabic';state.events[0].lang=+ar;
        go(ar?'quick':screen==='pick'?'home':screen,1);
        if(screen==='pick'){chooseAudience(1);pickPeople(-2);pickPeople(0)}
      },screen);
      await app.evaluate(()=>document.fonts.ready);
      await new Promise(r=>setTimeout(r,330));
      const capture=await app.screenshot({encoding:'base64'});
      const lower=screen==='pick'||screen==='quick';
      const scale=apple?.915:.798;
      const height=(748)*scale;
      const top=lower?h-(apple?222:157)-height:apple?220:160;
      const letter=file('public/inviteall/letter.webp');
      const avatars=file('web/art/avatars.png');
      const deco=screen==='home' ? '<img class="letter" src="'+letter+'">' :
        screen==='pick'||screen==='guests' ? '<div class="orb o1"></div><div class="orb o2"></div>' :
        screen==='privacy' ? '' : '<img class="icon" src="'+file('web/art/icon.png')+'">';
      await canvas.setContent(`<!doctype html><style>
      @font-face{font-family:N;src:url('${file('web/fonts/nunito-latin-900-normal.woff2')}')}
      @font-face{font-family:C;src:url('${file('public/inviteall/italic.woff2')}')}
      *{box-sizing:border-box}body{margin:0;overflow:hidden}
      section{width:440px;height:${h}px;position:relative;overflow:hidden;transform:scale(${medium?393/440:apple?1:360/440});transform-origin:0 0;
        background:radial-gradient(ellipse at 48% 54%,${light} 0%,${bg} 87%);color:${ink}}
      section:before{content:'';position:absolute;inset:0;background:repeating-radial-gradient(ellipse at 50% 47%,transparent 0 61px,${ink}19 62px,transparent 63px 79px);transform:rotate(-23deg) scale(1.25)}
      h1{width:100%;text-align:center;position:absolute;${lower?'bottom':'top'}:${apple?44:26}px;letter-spacing:-2.45px;line-height:.98;margin:0;font:normal ${apple?51:47}px/.98 N;z-index:2}
      em{display:block;font:normal ${apple?67:61}px/.98 C;letter-spacing:-3px;color:${accent}}
      .screen{position:absolute;width:${375*scale}px;left:50%;top:${top}px;transform:translateX(-50%) rotate(${tilt}deg);border-radius:${apple?42:29}px;box-shadow:0 0 0 5px #281720,0 0 0 7px #daa8a3,0 0 0 8px #6d384c,0 22px 40px #4e001c52;display:block}
      .letter,.icon,.orb{position:absolute;filter:drop-shadow(0 13px 9px #4d071d42)}
      .letter{width:244px;right:-56px;bottom:-48px;transform:rotate(-18deg)}
      .icon{width:79px;border-radius:23%;transform:rotate(${lower?-15:14}deg);${lower?'left:8px;bottom:22%':'right:8px;top:20%'}}
      .orb{border-radius:50%;background:url('${avatars}') 0 0/400% 400%;border:4px solid #fffaf0}
      .o1{width:76px;height:76px;background-position:33.33% 0;left:1px;top:${lower?64:20}%}
      .o2{width:65px;height:65px;background-position:66.66% 33.33%;right:7px;top:${lower?69:15}%}
      i{position:absolute;font:32px Georgia;color:${accent}}
      </style><section><i style="left:9px;top:${lower?85:13}%">✦</i><i style="right:17px;top:${lower?91:3}%;font-size:19px">✦</i>
      <h1>${line}<em>${em}</em></h1><img class="screen" src="data:image/png;base64,${capture}">${deco}</section>`);
      await canvas.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(img=>img.decode()))});
      await canvas.screenshot({path:folder+'/'+(i+1)+'.png'});
    }
    await canvas.setViewport({width:1105,height:apple?392:320,deviceScaleFactor:1});
    await canvas.setContent('<body style="margin:0;background:#eee;display:flex;gap:5px">'+pages.map((_,i)=>'<img style="width:180px;height:auto;align-self:start;border-radius:14px" src="data:image/png;base64,'+fs.readFileSync(folder+'/'+(i+1)+'.png','base64')+'">').join(''));
    fs.mkdirSync('build',{recursive:true});
    await canvas.screenshot({path:'build/'+platform+'-gallery.png'});
  } finally {await browser.close()}
}
module.exports=render;
