function issue(text, fieldId) {
  const target = el("issue");
  if (!target) return toast(text);
  target.textContent = text;
  const field = fieldId && el(fieldId);
  if (field) {
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-describedby", "issue");
    field.closest("label").after(target);
    field.focus({ preventScroll: true });
  }
  interactions.error(field || target);
  target.scrollIntoView({ block: "nearest" });
}
function greetingExample() {
  const first = el("salute").value || el("cn").value.trim().split(" ")[0];
  const arabic =
    el("saluteAR")?.value || el("cnAr")?.value.trim().split(" ")[0];
  el("greet").textContent = ar
    ? "أهلًا " + (arabic || first)
    : "Dear " + first + (arabic ? " · أهلًا " + arabic : "");
}
function portraitLabel(i) {
  return t(
    [
      "Wavy hair, gold earrings",
      "Short beard, white shirt",
      "Ivory scarf",
      "Curly updo",
      "Rose scarf",
      "White headscarf, dark beard",
      "Bob and earrings",
      "Short curls, peach backdrop",
      "Black scarf",
      "Wavy hair, blue backdrop",
      "Curls and hoops",
      "Black glasses",
      "Burgundy scarf",
      "Long waves, pearl earrings",
      "Blonde waves",
      "White headscarf, grey beard",
    ][i],
    [
      "شعر مموج وأقراط ذهبية",
      "لحية قصيرة وقميص أبيض",
      "حجاب عاجي",
      "شعر مجعد مرفوع",
      "حجاب وردي",
      "غترة بيضاء ولحية داكنة",
      "شعر قصير وأقراط",
      "شعر مجعد وخلفية خوخية",
      "حجاب أسود",
      "شعر مموج وخلفية زرقاء",
      "شعر مجعد وأقراط دائرية",
      "نظارة سوداء",
      "حجاب عنابي",
      "شعر طويل وأقراط لؤلؤ",
      "شعر أشقر مموج",
      "غترة بيضاء ولحية رمادية",
    ][i],
  );
}
function preferencesUI() {
  return `<button class="item pref" role=switch aria-checked="${state.haptics !== false}" onclick="motion.toggle('haptics')"><span class=av>${I("Heart")}</span><b class=grow>${t("Haptic feedback", "الاستجابة اللمسية")}</b><span class=switch></span></button>
 <div class=stack>${select(t("Animation", "الحركة"), "motionChoice", [t("Follow device", "حسب الجهاز"), t("Reduce motion", "تقليل الحركة")], +!!state.reduceMotion, "motion.toggle('reduceMotion')")}</div>`;
}
function practice() {
  sheet(
    t("Try Quick Send", "جرّب الإرسال السريع"),
    `<p>${t("Practice only. No message will leave this screen.", "تجربة فقط. لن نرسل أي رسالة.")}</p><div class=deck id=demo><div class="noteCard theme0">${face(0)}<div class=msg>${t("Dear Sara, join us on our wedding day.", "أهلًا سارة، يسعدنا حضورك حفل زفافنا.")}</div></div></div>${directions()}<div class=between>${btn(t("Skip", "تخطّي"), "demoResult(false)", "outline")}${btn(t("Try Send", "تجربة الإرسال"), "demoResult(true)", "soft")}</div><output id=sampleResult role=status></output>`,
  );
  motion.drag(el("demo").firstElementChild, demoResult);
}
function demoResult(send) {
  motion.tap("soft");
  el("sampleResult").textContent = send
    ? t(
        "In a real invitation, WhatsApp would open for review.",
        "في دعوة حقيقية، سيفتح واتساب للمراجعة.",
      )
    : t(
        "Skipped. You can restore skipped guests.",
        "تم التخطي. يمكنك استعادة الضيف لاحقًا.",
      );
}
function contactPrivacy() {
  return t(
    "InviteAll saves your contacts only on this device. We never upload them to our servers or keep a copy anywhere else.",
    "يحفظ InviteAll جهات اتصالك على هذا الجهاز فقط. لا نرفعها إلى خوادمنا ولا نحتفظ بأي نسخة منها في أي مكان آخر.",
  );
}
function setup() {
  return (
    header(t("Welcome", "مرحبًا"), "go('welcome')") +
    `<main class=setup><div class=trio>${[0, 1, 4].map((i) => face(i)).join("")}</div><h1>${t("Bring your guests together", "اجمع أحبابك")}</h1>
 <p>${t("Choose a guest, tap Send in WhatsApp, then return here.", "اختر الضيف واضغط إرسال في واتساب ثم عُد إلى هنا.")}</p>
 ${localeRows()}${row("MessageCircle", t("Preferred app", "التطبيق المفضل"), appNames[state.channel], "channel()")}
 ${btn(t("Practice a swipe", "جرّب السحب"), "practice()", "outline")}${btn(t("Continue", "متابعة") + arrow, "state.country?go('privacy'):prefs('continue')", "cta")}</main>`
  );
}
function privacy() {
  return (
    header(t("Your contacts", "جهات اتصالك"), "go('setup')") +
    `<main class="privacyPage"><section class="privacyCard" aria-labelledby="privacyTitle">
  <div class="trustArt" aria-hidden="true">
  <svg viewBox="0 0 260 180" fill="none">
    <defs>
      <linearGradient id="rim" x2=".35" y2="1"><stop stop-color="#b2f3d9"/><stop offset=".46" stop-color="#52c6a9"/><stop offset="1" stop-color="#126b63"/></linearGradient>
      <linearGradient id="jade" x1=".14" y1="0" x2=".78" y2="1"><stop stop-color="#85e0bd"/><stop offset=".5" stop-color="#2ab496"/><stop offset="1" stop-color="#0e8078"/></linearGradient>
      <path id="glint" d="M0-12Q1-1 10 0Q1 1 0 12Q-1 1-10 0Q-1-1 0-12" fill="#36aa92"/>
    </defs>
    <g stroke="#68c5ad" stroke-opacity=".38"><circle cx="130" cy="89" r="86"/><circle cx="130" cy="89" r="71"/></g>
    <g class="trustShield">
      <path fill="url(#rim)" d="M130 21C141 21 156 38 181 42Q191 44 191 55V85Q191 132 139 158Q130 163 121 158Q69 132 69 85V55Q69 44 79 42C104 38 119 21 130 21"/>
      <path fill="url(#jade)" stroke="#c5f7df" stroke-width="1.6" d="M130 29C139 29 155 45 177 49Q183 50 183 57V84Q183 127 135 150Q130 153 125 150Q77 127 77 84V57Q77 50 83 49C105 45 121 29 130 29"/>
      <path d="M130 30C139 30 155 46 177 50Q182 51 182 57V84Q182 126 135 149L130 151Z" fill="#005853" opacity=".13"/>
      <path class="trustCheck" d="M104 88L122 106L157 70" stroke="#fafff9" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
    <g class="glints"><use href="#glint" x="51" y="47"/><use href="#glint" x="215" y="113"/><circle cx="203" cy="35" r="4" fill="#75d6b9"/><circle cx="62" cy="133" r="3.5" fill="#75d6b9"/></g>
  </svg></div>
  <h1 id=privacyTitle>${t("We respect your privacy", "نحترم خصوصيتك")}</h1>
  <p>${t("Your contacts stay on this device. We never upload them to our servers or keep a copy anywhere else.", "تبقى جهات اتصالك على هذا الجهاز فقط. لا نرفعها إلى خوادمنا ولا نحتفظ بنسخة منها في أي مكان آخر.")}</p>
  <div class=handoffNote>${I("MessageCircle")}<span>${t("When you open WhatsApp, InviteAll shares only the selected guest’s number and your draft message.", "عند فتح واتساب، يشارك InviteAll معه رقم الضيف الذي اخترته ومسودة رسالتك فقط.")}</span></div>
  ${btn(t("Review contacts", "مراجعة الأسماء"), "firstSync=true;syncNow()", "cta")}
  ${btn(t("Continue without syncing", "المتابعة بدون مزامنة"), "go('home')", "plain")}
  </section></main>`
  );
}
let transition = [];
function captureTransition(next) {
  const current = page;
  transition = [];
  function pair(from, to) {
    const node = document.querySelector(from);
    if (node) transition.push([node.getBoundingClientRect(), to]);
  }
  if (current === "welcome" && next === "setup") {
    for (let i = 1; i <= 3; i++)
      pair(
        `.orbit .satellite:nth-child(${i}) .face`,
        `.trio .face:nth-child(${i})`,
      );
    pair(".orbit .seal", ".setup h1");
  }
  if (current === "guests" && next === "home") pair("header b", ".wedding h2");
  if (current === "quick" && next === "guests") {
    const first = listData()[0];
    if (first) pair("#swipe .av", `#list [data-guest="${first.id}"] .av`);
  }
  if (current === "home" && next === "guests") pair(".wedding h2", "header b");
  if (current === "guests" && next === "quick") {
    const first = queue(ev(), 0, q, group)[0];
    if (first) pair(`#list [data-guest="${first.id}"] .av`, ".noteCard .av");
  }
}
function finishTransition() {
  if (!transition.length) return;
  for (const [r, s] of transition) {
    const n = document.querySelector(s);
    if (!n) continue;
    const b = n.getBoundingClientRect();
    if (s === ".setup h1") {
      const seal = document.createElement("img");
      seal.src = "art/icon.png";
      seal.className = "sealFlight fleck";
      seal.alt = "";
      seal.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px`;
      if (document.documentElement.classList.contains("still")) continue;
      el("phone").append(seal);
      // Peel the heart off the envelope on its own arc.
      const heart = seal.cloneNode();
      heart.classList.add("heartLift");
      el("phone").append(heart);
      const lift = motion.play(
        heart,
        [
          { transform: "rotate(-7deg)" },
          {
            transform: "translateY(-40px) rotate(8deg) scale(1.15)",
            offset: 0.4,
          },
          { transform: "translateY(-142px) scale(.42)", opacity: 0 },
        ],
        520,
      );
      if (lift) lift.onfinish = () => heart.remove();
      else heart.remove();
      seal.style.filter = "blur(2px)";

      const anim = motion.play(
        seal,
        [
          { transform: "rotate(-7deg)" },
          {
            transform: "translateY(-90px) rotate(12deg) scale(.65)",
            opacity: 0,
          },
        ],
        390,
      );
      if (anim) anim.onfinish = () => seal.remove();
      else seal.remove();
    } else
      motion.play(
        n,
        [
          {
            transform: `translate(${r.left - b.left + (r.width - b.width) / 2}px,${r.top - b.top + (r.height - b.height) / 2}px) scale(${r.width / b.width})`,
          },
          { transform: getComputedStyle(n).transform },
        ],
        430,
      );
  }
  transition = [];
}
function alphabet(arr, ensure) {
  el("alphabet")?.remove();
  if (arr.length < 25 || (page !== "contacts" && tab)) return;
  const letters = new Map();
  for (const [index, g] of arr.entries()) {
    const key = initial(g);
    if (!letters.has(key)) letters.set(key, index);
  }
  const rail = document.createElement("div");
  rail.id = "alphabet";
  el("list").parentElement.append(rail);
  // Keep labels legible for mixed alphabets. Dragging still reaches every initial.
  const entries = [...letters];
  const slots = Math.max(1, Math.floor((rail.parentElement.clientHeight - 28) / 12));
  const stride = Math.ceil(entries.length / slots);
  rail.innerHTML =
    entries.map(([key], i) =>
      i % stride === 0 ? `<span style="top:${100 * (i + 0.5) / entries.length}%">${esc(key)}</span>` : ""
    ).join("") + "<output hidden></output>";
  function move(e) {
    const rect = rail.getBoundingClientRect(),
      index = Math.max(
        0,
        Math.min(
          letters.size - 1,
          Math.floor(((e.clientY - rect.top) / rect.height) * letters.size),
        ),
      );
    const [key, position] = entries[index];
    ensure?.(position);
    const id = arr[position].id;
    const bubble = rail.lastElementChild;
    bubble.hidden = false;
    bubble.textContent = key;
    bubble.style.top = e.clientY - rect.top - 20 + "px";
    const target = el("letter" + id);
    if (target)
      el("list").scrollTop +=
        target.getBoundingClientRect().top -
        el("list").getBoundingClientRect().top;
  }
  rail.onpointerdown = (e) => {
    rail.setPointerCapture(e.pointerId);
    move(e);
  };
  rail.onpointermove = (e) => {
    if (rail.hasPointerCapture(e.pointerId)) move(e);
  };
  rail.onlostpointercapture = () => (rail.lastElementChild.hidden = true);
}
document.addEventListener("keydown", (e) => {
  if (e.key !== "Tab" || !el("shade")) return;
  const nodes = [
    ...el("shade").querySelectorAll("button,input,select,textarea,summary"),
  ].filter((n) => !n.disabled && n.getClientRects().length);
  if (!nodes.length) return;
  const first = nodes[0],
    last = nodes[nodes.length - 1];
  if (e.shiftKey && [first, el("sheetName")].includes(document.activeElement)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
});
// Keep form controls inside the visible viewport when a keyboard covers WKWebView.
function fitKeyboard() {
  const v = window.visualViewport;
  if (!v || v.scale !== 1) return;
  const editing = document.activeElement?.matches("input,textarea,select");
  const covered = editing && innerHeight - v.height > 100;
  const phone = document.getElementById("phone");
  phone.style.height = covered ? v.height + "px" : "";
  phone.classList.toggle("searching", covered && document.activeElement.id === "search");
  if (covered)
    requestAnimationFrame(() =>
      document.activeElement?.scrollIntoView({ block: "nearest" }),
    );
}
window.visualViewport?.addEventListener("resize", fitKeyboard);
document.addEventListener("focusin", fitKeyboard);
document.addEventListener("focusout", () => requestAnimationFrame(fitKeyboard));
