const imgs = [
    null,
    "art/Signature.svg",
    "art/AR.svg",
    null,
    null,
    "art/icon.png",
  ],
  el = (id) => document.getElementById(id),
  esc = (x) =>
    String(x ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
let page = "welcome",
  ar = false,
  tab = 0,
  group = "",
  q = "",
  eid = 1,
  historyList = [],
  pending,
  undoAction,
  timer,
  filters = false,
  archive = false,
  source = "home";
function face(i, extra = "") {
  return `<span aria-hidden=true class="av face" style="--x:${((i % 4) * 100) / 3}%;--y:${(Math.floor(i / 4) * 100) / 3}%;${extra}"></span>`;
}
function people(e) {
  let ids = state.guests.filter((g) => !stat(g, e)).slice(0, 4);
  return ids.length
    ? `<button class=faces onclick="go('guests',${e.id})" aria-label="${t("Pending guests", "الضيوف المتبقون")}">${ids.map(av).join("")}${count(e)[0] > 4 ? '<span class="av more">+' + (count(e)[0] - 4) + "</span>" : ""}</button>`
    : "";
}
function orbit() {
  return (
    '<div class=orbit dir=ltr><img alt="" class=seal src="' +
    imgs[5] +
    '">' +
    [
      [0, 33, 10, 17, -14],
      [1, 70, 11, 19, 11],
      [4, 92, 40, 17, 13],
      [7, 87, 73, 14, 9],
      [3, 59, 91, 21, -8],
      [5, 24, 86, 16, 8],
      [8, 8, 60, 15, -10],
      [9, 9, 29, 12, -9],
    ]
      .map(([i, x, y, w, a]) =>
        face(
          i,
          "--l:" + x + "%;--t:" + y + "%;--sz:" + w + "%;--angle:" + a + "deg",
        ),
      )
      .join("") +
    "<i>" +
    I("Heart") +
    "</i></div>"
  );
}
const t = (en, arabic) => (ar ? arabic : en),
  I = (n) => icons[n] || "",
  btn = (text, act, cls = "", name = "") =>
    `<button type="button" class="${cls}" onclick="${esc(act)}" ${name ? 'aria-label="' + esc(name) + '"' : ""}>${text}</button>`,
  circle = (i, act, name) =>
    btn(
      I(i),
      act,
      "round" + (["ArrowLeft", "ArrowRight"].includes(i) ? " flip" : ""),
      name,
    ),
  logo = () => `<img class="logo" alt="InviteAll" src="${imgs[ar ? 2 : 1]}">`,
  space = '<div class="space"></div>',
  arrow = '<span class="flip">' + I("ArrowRight") + "</span>";
const types = () => [
    t("Wedding", "زفاف"),
    t("Engagement", "خطوبة"),
    t("Henna night", "ليلة الحناء"),
    t("Birthday", "عيد ميلاد"),
    t("Other", "أخرى"),
  ],
  statuses = () => [
    t("Pending", "قيد الانتظار"),
    t("Sent", "المرسلة"),
    t("Skipped", "المتخطاة"),
  ],
  appNames = ["WhatsApp", "WhatsApp Business"],
  groupNames = () => [
    t("Family", "العائلة"),
    t("Friends", "الأصدقاء"),
    t("Work", "العمل"),
    t("Other", "أخرى"),
    ...state.custom,
  ];
const message = () =>
  t(
    "Dear {first_name},\n\nWe’d love to celebrate our wedding with you on {date}. Here’s your invitation.\n\n{link}",
    "أهلًا {first_name}،\n\nيسعدنا أن تشاركنا فرحة زفافنا يوم {date}. هذه دعوتك الخاصة.\n\n{link}",
  );
function fresh() {
  return {
    guests: [],
    events: [],
    custom: [],
    channel: 0,
    code: "+971",
    lock: false,
    templates: [],
    next: 1,
    onboarded: false,
  };
}
let state = fresh(),
  blocked = false,
  ready = false,
  persist = true,
  lastSave = "",
  authReason = "",
  firstSync = false,
  waiting = false;
function native(action, data = {}) {
  const payload = JSON.stringify({ action, ...data });
  if (window.webkit?.messageHandlers?.invite)
    window.webkit.messageHandlers.invite.postMessage(payload);
  else if (window.Invite) window.Invite.post(payload);
  else el("app").textContent = "Open InviteAll in the installed mobile app.";
}
function save() {
  if (!ready || blocked) return;
  const json = JSON.stringify({ state, ar, eid });
  if (json !== lastSave) {
    lastSave = json;
    native("save", { json });
  }
}
function lockScreen() {
  motion.cleanup();
  closeSheet();
  clearToast();
  el("app").dataset.p = "locked";
  el("app").innerHTML =
    `<img src="art/icon.png" alt="InviteAll"><h2>InviteAll</h2>${space}${btn(I("LockKeyhole") + t("Unlock", "فتح القفل"), "authenticate('unlock')", "cta")}`;
}
function authenticate(reason) {
  if (authReason) return;
  authReason = reason;
  native("auth", { ar });
}
function requestLock() {
  authenticate("toggle");
}
function receive(action, payload) {
  switch (action) {
    case "loaded":
      try {
        if (payload) {
          let v = JSON.parse(payload);
          state = v.state;
          ar = v.ar;
          eid = v.eid;
          lastSave = payload;
        }
        page = state.onboarded ? "home" : "welcome";
        ready = true;
        blocked = state.lock;
        render();
        if (blocked) authenticate("unlock");
      } catch {
        ready = false;
        receive("loadError");
      }
      break;
    case "loadError":
      ready = false;
      el("app").innerHTML =
        '<main><h2>InviteAll</h2><p>Could not open your data. Unlock your phone and restart the app.</p><p dir="rtl">تعذّر فتح البيانات. افتح قفل الهاتف وأعد تشغيل التطبيق.</p></main>';
      break;
    case "saveError":
      lastSave = "";
      persist = false;
      toast(
        t(
          "Could not save. Check available storage.",
          "تعذر الحفظ. تحقق من مساحة التخزين.",
        ),
      );
      break;
    case "background":
      if (page === "guests" && el("list") && tab === 0 && !q && group === "") {
        ev().scroll = el("list").scrollTop;
        save();
      }
      if (state.lock && !authReason) {
        blocked = true;
        lockScreen();
      }
      break;
    case "foreground":
      if (blocked) {
        authenticate("unlock");
        return;
      }
      if (pending) finishHandoff(true);
      break;
    case "auth": {
      let why = authReason;
      authReason = "";
      if (!why) return;
      if (!payload) {
        toast(
          t("Unlock unavailable or cancelled", "تعذّر التحقق أو تم الإلغاء"),
        );
        return;
      }
      if (why === "toggle") state.lock = !state.lock;
      blocked = false;
      render();
      if (pending && why === "unlock") finishHandoff(true);
      break;
    }
    case "contacts":
      waiting = false;
      el("phone").classList.remove("syncing");
      mergeContacts(payload);
      break;
    case "denied":
      waiting = false;
      el("phone").classList.remove("syncing");
      toast(
        t(
          "Allow Contacts in Settings or add names manually.",
          "اسمح بالوصول للأسماء من الإعدادات أو أضفها يدويًا.",
        ),
      );
      break;
    case "failed":
      finishHandoff(false);
      break;
    case "back":
      if (blocked) return;
      if (el("modal").innerHTML) closeSheet();
      else if (page === "form") {
        page = backPage;
        render();
      } else if (page === "quick") go("guests");
      else if (page === "setup") go("welcome");
      else if (page === "home" || page === "welcome") native("exit");
      else go("home");
      break;
  }
}
const eventBy = (id) => state.events.find((e) => e.id === id),
  ev = () => eventBy(eid),
  guest = (id) => state.guests.find((g) => g.id === id),
  name = (g) => (ar && g.arab ? g.arab : g.en || g.name),
  stat = (g, e = ev()) => e?.status[g.id]?.s || 0,
  count = (e = ev()) =>
    [0, 1, 2].map((s) => state.guests.filter((g) => stat(g, e) === s).length),
  percent = (e) => Math.round((100 * count(e)[1]) / (state.guests.length || 1)),
  date = (d) =>
    d
      ? new Date(d + "T12:00:00").toLocaleDateString(ar ? "ar-AE" : "en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })
      : "",
  cover = (e) => e.photo || imgs[5],
  av = (g) =>
    g.avatar != null
      ? face(g.avatar)
      : `<span class="av a${g.id % 5}">${esc(
          name(g)
            .split(" ")
            .slice(0, 2)
            .map((n) => n[0])
            .join(""),
        )}</span>`;
function personalize(g, e = ev(), template) {
  let text = template ?? (ar ? e.msgAR : e.msg) ?? message(),
    vals = {
      name: name(g),
      first_name: name(g).split(" ")[0],
      date: date(e.date),
      event: name(e),
      link: e.url,
    };
  if (!e.date)
    text = text.replaceAll(" on {date}", "").replaceAll(" يوم {date}", "");
  return text.replace(
    /\{(name|first_name|date|event|link)\}/g,
    (_, p) => vals[p],
  );
}
const showText = (text) =>
  esc(text).replace(
    /https?:\/\/[^\s<]+/g,
    (m) => '<span class="link" dir="ltr">' + m + "</span>",
  );
function clearToast() {
  clearTimeout(timer);
  el("toast").innerHTML = "";
}
function toast(msg, undo = false) {
  clearToast();
  el("toast").innerHTML =
    `<div class="between"><span>${esc(msg)}</span>${undo ? btn(t("Undo", "تراجع"), "undo()") : ""}</div>`;
  const foot = document.querySelector("#app .foot");
  el("toast").style.bottom = foot ? foot.offsetHeight + 6 + "px" : "";
  timer = setTimeout(clearToast, 5000);
}
function closeSheet() {
  el("modal").innerHTML = "";
}
function sheet(title, body) {
  clearToast();
  el("modal").innerHTML =
    `<div id="shade" onclick="if(event.target===this)closeSheet()"><dialog open><div class="between"><h2>${esc(title)}</h2>${circle("X", "closeSheet()", t("Close", "إغلاق"))}</div>${space}${body}</dialog></div>`;
}
const row = (ico, title, sub, action, extra = "") =>
  `<button type=button class="item" onclick="${esc(action)}"><span class="av">${I(ico)}</span><span class="grow"><b>${esc(title)}</b>${sub ? "<small>" + esc(sub) + "</small>" : ""}</span>${extra || '<span class="flip muted">' + I("ChevronRight") + "</span>"}</button>`;
function go(p, id) {
  if (p === "home") state.onboarded = true;
  if (page === "guests" && el("list") && !q && group === "" && tab === 0)
    ev().scroll = el("list").scrollTop;
  closeSheet();
  clearToast();
  if (id != null) eid = id;
  if (
    (p === "guests" && page !== "quick") ||
    p === "contacts" ||
    p === "home"
  ) {
    tab = 0;
    q = "";
    group = "";
  }
  if (p === "quick") {
    tab = 0;
    q = "";
  }
  if (p === "home") archive = false;
  page = p;
  render();
  if (p === "guests" && !tab && !q && group === "")
    el("list").scrollTop = ev().scroll || 0;
}
function toggleLang() {
  ar = !ar;
  closeSheet();
  clearToast();
  render();
}
const header = (title, back, right = "") =>
  `<header>${circle("ArrowLeft", back, t("Back", "رجوع"))}<b>${esc(title)}</b>${right || '<span style="width:40px"></span>'}</header>`;
const primaryHeader = () =>
  `<header>${logo()}<div class=row>${btn(t("العربية", "EN"), "toggleLang()", "plain")}${circle("CircleHelp", "help()", t("Help", "مساعدة"))}</div></header>`;
const tabs = (labels, n, act) =>
  "<div class=tabs>" +
  labels
    .map((s, i) => btn(s, act + "(" + i + ")", n === i ? "on" : ""))
    .join("") +
  "</div>";
function nav() {
  return (
    "<nav>" +
    [
      ["home", "CalendarHeart", t("Events", "المناسبات")],
      ["contacts", "UsersRound", t("Contacts", "الأسماء")],
      ["settings", "Settings", t("Settings", "الإعدادات")],
    ]
      .map(([p, i, l]) =>
        btn(
          "<span>" + I(i) + "</span>" + l,
          `go('${p}')`,
          p === page ? "on" : "",
        ),
      )
      .join("") +
    "</nav>"
  );
}
function progress(e, summary = false) {
  let n = count(e);
  return (
    `<div class=between><b style="font-size:14px">${summary ? t("Invitations sent", "الدعوات المرسلة") : t("Sending progress", "تقدّم الإرسال")}</b><b style="color:var(--red)">${percent(e)}%</b></div><div class=track><div style="width:${percent(e)}%"></div></div>` +
    (summary
      ? ""
      : "<div class=row>" +
        [1, 0, 2]
          .map(
            (i) =>
              `<div class=stat><span class=num>${n[i]}</span><small>${statuses()[i]}</small></div>`,
          )
          .join("") +
        "</div>")
  );
}
function home() {
  let list = state.events.filter((e) => !!e.arch === archive),
    e = list[0];
  return (
    primaryHeader() +
    `<main><div class=between><h1>${t("My events", "مناسباتي")}</h1>${btn(I("Plus") + t("New event", "مناسبة جديدة"), "eventForm()", "cta sm")}</div>${space}` +
    (archive
      ? btn(
          "‹ " + t("Active events", "المناسبات الحالية"),
          "archive=false;render()",
          "plain",
        )
      : "") +
    (e
      ? `<div class=box style="padding:0;border-radius:32px"><div class="hero ${e.photo ? "hasimg" : ""}">${e.photo ? `<img alt="" src="${cover(e)}">` : ""}${circle("Ellipsis", `eventMenu(${e.id})`, t("Event options", "خيارات المناسبة"))}<div class=label>${types()[e.type]}</div><h2>${esc(name(e))}</h2><div class=row>${I("CalendarDays")}${date(e.date) || t("No date yet", "لم يُحدد الموعد")}</div></div>${archive ? "" : people(e)}<div class=pad>${progress(e)}${space}${btn((archive ? t("Restore event", "استعادة المناسبة") : count(e)[0] ? (count(e)[1] ? t("Continue sending", "متابعة الإرسال") : t("Start sending", "بدء الإرسال")) : t("View guest list", "عرض قائمة الضيوف")) + arrow, archive ? `archiveEvent(${e.id})` : `go('guests',${e.id})`, "cta")}</div></div>`
      : `<div class="box stack"><p>${archive ? t("No archived events.", "لا توجد مناسبات مؤرشفة.") : ""}</p>${
          archive
            ? ""
            : `<div class="center stack" style="align-items:center;text-align:center;padding:25px 10px">
<img src="art/icon.png" alt="" style="border-radius:24px;width:88px;transform:rotate(-6deg)"><h2 style="margin-top:16px">${t("Your first invitation", "دعوتك الأولى")}</h2>
<p>${t("Add your wedding link and a personal message. You can send or skip each guest as you go.", "أضف رابط دعوتك ورسالة شخصية، ثم أرسل لكل ضيف أو تخطّه.")}</p>${space}${btn(t("Create an event", "إنشاء مناسبة") + arrow, "eventForm()", "cta")}</div>`
        }<p></p></div>`) +
    `<div class=between style="margin:13px 0 7px"><h3>${archive ? t("Archive", "الأرشيف") : list.length > 1 ? t("Other events", "مناسبات أخرى") : ""}</h3>${btn(I("Archive") + (archive ? t("Active", "الحالية") : t("Archived", "الأرشيف")), "archive=!archive;render()", "plain")}</div>` +
    list
      .slice(1)
      .map(
        (a) =>
          `<div class="box row" style="padding:13px;margin-bottom:10px"><button class="photoBtn" onclick="${archive ? "eventMenu" : "openList"}(${a.id})"><img class=photo alt="" src="${cover(a)}"><span class=grow>${esc(name(a))}<small>${date(a.date)} · ${count(a)[1]}/${state.guests.length} ${t("sent", "أُرسلت")}</small></span></button>${circle("Ellipsis", `eventMenu(${a.id})`, t("Menu", "القائمة"))}</div>`,
      )
      .join("") +
    `<div class=hint>${I("ShieldCheck")}${state.guests.length} ${persist ? t("contacts · Stored locally", "جهة اتصال · محفوظة محليًا") : t("contacts · Session only", "جهة اتصال · لهذه الجلسة فقط")}</div></main>` +
    nav()
  );
}
function openList(id) {
  go("guests", id);
}
function eventMenu(id) {
  let e = eventBy(id);
  sheet(
    name(e),
    row("Pencil", t("Edit event", "تعديل المناسبة"), "", `eventForm(${id})`) +
      row(
        "Copy",
        t("Duplicate event", "نسخ المناسبة"),
        "",
        `duplicate(${id})`,
      ) +
      row(
        "Archive",
        e.arch ? t("Restore", "استعادة") : t("Archive", "أرشفة"),
        "",
        `archiveEvent(${id})`,
      ) +
      row(
        "Trash2",
        t("Delete event", "حذف المناسبة"),
        "",
        `confirmDelete(${id})`,
      ),
  );
}
function duplicate(id) {
  let e = eventBy(id);
  state.events.unshift({
    ...e,
    id: Date.now(),
    arch: false,
    personal: {},
    scroll: 0,
    en: undefined,
    name: e.name + " (2)",
    arab: e.arab ? e.arab + " (٢)" : null,
    status: {},
  });
  go("home");
}
function archiveEvent(id) {
  eventBy(id).arch = !eventBy(id).arch;
  go("home");
}
function confirmDelete(id) {
  sheet(
    t("Delete this event?", "حذف المناسبة؟"),
    "<p>" +
      t(
        "This removes its sending history. Your contacts stay in the list.",
        "سيُحذف سجل الإرسال وتبقى جهات الاتصال.",
      ) +
      "</p>" +
      space +
      btn(
        t("Delete event", "حذف المناسبة"),
        `state.events=state.events.filter(e=>e.id!==${id});page='home';go('home')`,
        "danger",
      ),
  );
}
const input = (label, id, val = "", typ = "text", extra = "") =>
  `<label>${label}<input id="${id}" type="${typ}" value="${esc(val)}" ${extra}></label>`;
const options = (arr, n) =>
  arr
    .map(
      (l, i) =>
        `<option value="${i}" ${i == n ? "selected" : ""}>${esc(l)}</option>`,
    )
    .join("");
const select = (l, id, arr, n, fn = "") =>
  `<label>${l}<select id="${id}" onchange="${fn}">${options(arr, n)}</select></label>`;
const field = (l, id, v, attr = "") =>
  `<label>${l}<textarea id="${id}" rows=5 ${attr}>${esc(v)}</textarea></label>`;
let draft, backPage;
function eventForm(id) {
  backPage = page;
  draft = id
    ? { ...eventBy(id) }
    : { name: "", type: 0, date: "", cover: 0, url: "", status: {} };
  draft.text = (ar ? draft.msgAR : draft.msg) ?? message();
  go("form");
}
function form() {
  let d = draft;
  return (
    header(
      d.id ? t("Edit event", "تعديل المناسبة") : t("New event", "مناسبة جديدة"),
      "page=backPage;render()",
    ) +
    `<main><form id=evForm class=stack style="gap:15px" onsubmit="saveEvent(event)" oninput="preview()">
<div class="box row" style="padding:10px"><img id=photo class=photo src="${cover(d)}"><b class=grow>${t("Cover photo", "صورة الغلاف")}</b>${btn(I("Image") + t("Change", "تغيير"), "el('photoInput').click()", "soft sm")}<input hidden style="display:none" id=photoInput type=file accept="image/*" onchange="pickPhoto(this)"></div>
${input(t("Event name", "اسم المناسبة"), "en", d.name ? name(d) : "", "text", 'required maxlength=65 placeholder="' + t("Amna & Omar", "آمنة وعمر") + '"')}
${select(t("Occasion", "المناسبة"), "type", types(), d.type)}
${input(t("Date (optional)", "التاريخ (اختياري)"), "date", d.date, "date")}
${input(t("Invitation link", "رابط الدعوة"), "url", d.url, "url", 'dir=ltr required pattern="https?://.+" placeholder="https://…"')}
${select(t("Message template", "قالب الرسالة"), "temp", [t("Current message", "الرسالة الحالية"), t("Simple greeting", "تحية بسيطة"), ...state.templates], 0, "applyTemplate()")}
${field(t("Invitation message", "رسالة الدعوة"), "text", d.text, "required")}<div class=chips>${["name", "first_name", "event", "date", "link"].map((p) => btn("{" + p + "}", `insertTag('${p}')`)).join("")}</div>
<div class=between>${btn(I("Plus") + t("Save template", "حفظ القالب"), "storeTemplate()", "plain")}${btn(t("No names", "بدون أسماء"), "el('text').value=el('text').value.replace(/\\{(first_name|name)\\}/g,'').replace(/Dear ,|أهلًا ،/g,'');preview()", "plain")}</div>
<div class=label>${t("Preview", "معاينة")}</div><div class=msg id=preview></div>
<button type=submit class=cta>${t("Save event", "حفظ المناسبة")}</button></form></main>`
  );
}
async function pickPhoto(input) {
  let f = input.files[0];
  if (!f) return;
  let current = draft;
  try {
    let src = URL.createObjectURL(f),
      image = new Image();
    try {
      image.src = src;
      await image.decode();
    } finally {
      URL.revokeObjectURL(src);
    }
    if (draft !== current || !el("photo")) return;
    let c = document.createElement("canvas"),
      r = Math.min(1, 1024 / Math.max(image.width, image.height));
    c.width = Math.max(1, Math.round(image.width * r));
    c.height = Math.max(1, Math.round(image.height * r));
    c.getContext("2d").drawImage(image, 0, 0, c.width, c.height);
    draft.photo = c.toDataURL("image/jpeg", 0.8);
    el("photo").src = draft.photo;
  } catch {
    toast(t("Choose a smaller photo", "اختر صورة أصغر"));
  }
}
function insertTag(p) {
  let i = el("text");
  i.setRangeText("{" + p + "}", i.selectionStart, i.selectionEnd, "end");
  i.focus();
  preview();
}
function storeTemplate() {
  let text = el("text").value.trim();
  if (text && !state.templates.includes(text)) {
    state.templates.push(text);
    save();
    el("temp").add(new Option(text, state.templates.length + 1));
  }
  toast(t("Template saved", "تم حفظ القالب"));
}
function applyTemplate() {
  let n = +el("temp").value;
  el("text").value =
    n === 0
      ? draft.text
      : n === 1
        ? t(
            "Hi {name}, please join us for {event} ♥\n{link}",
            "أهلًا {name}، يسعدنا حضورك {event} ♥\n{link}",
          )
        : state.templates[n - 2];
  preview();
}
function readDraft() {
  return {
    name: el("en").value.trim(),
    date: el("date").value,
    url: el("url").value.trim(),
    type: +el("type").value,
  };
}
function preview() {
  let d = readDraft();
  el("preview").innerHTML = showText(
    personalize(
      state.guests[0] || { en: "Sara", arab: "سارة" },
      d,
      el("text").value,
    ),
  );
}
function saveEvent(x) {
  x.preventDefault();
  let d = readDraft(),
    m = el("text").value.trim();
  if (!d.name || !m)
    return toast(t("Add a name and message", "أضف اسمًا ورسالة"));
  if (!/^https?:\/\/[^\s]+$/i.test(d.url))
    return toast(t("Check your link", "تحقق من الرابط"));
  if (!m.includes("{link}") && !m.includes(d.url)) m += "\n\n{link}";
  let newEvent = !draft.id;
  if (ar && draft.id && draft.arab) {
    d.arab = d.name;
    d.name = draft.name;
  }
  Object.assign(draft, d, {
    id: draft.id || Date.now(),
    msg: ar ? draft.msg || m : m,
    msgAR: ar ? m : draft.msgAR || m,
  });
  delete draft.text;
  if (newEvent) state.events.unshift(draft);
  else Object.assign(eventBy(draft.id), draft);
  if (newEvent) {
    q = "";
    group = "";
    tab = 0;
    go("guests", draft.id);
  } else go(backPage);
  toast(t("Event saved", "تم الحفظ"));
}
function listData() {
  let normalize = (x) =>
    String(x)
      .toLowerCase()
      .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) % 16))
      .replace(/[\s()+-]/g, "");
  return state.guests
    .filter(
      (g) =>
        (page === "contacts" || stat(g) === tab) &&
        (group === "" || g.group == group) &&
        normalize([g.en, g.arab, g.phone, g.alt].join(" ")).includes(
          normalize(q),
        ),
    )
    .sort((a, b) => name(a).localeCompare(name(b), ar ? "ar" : "en"));
}
function list() {
  let contacts = page === "contacts",
    e = ev();
  return (
    (contacts
      ? primaryHeader()
      : header(
          name(e),
          "go('home')",
          circle("Ellipsis", `eventMenu(${e.id})`, t("Options", "خيارات")),
        )) +
    `<div class=sticky>${
      contacts
        ? `<div class=between><h1>${t("Contacts", "الأسماء")}</h1>${circle("UserPlus", "contactForm()", t("Add contact", "إضافة اسم"))}</div><div class=between><small>${state.guests.length} ${t("local contacts", "جهة اتصال محلية")}</small>${btn(I("RefreshCw") + t("Sync", "مزامنة"), "syncInfo()", "plain")}</div>`
        : progress(e, true) +
          tabs(
            statuses().map((s, i) => s + " " + count(e)[i]),
            tab,
            "changeTab",
          )
    }
<div class=row><div class="find row">${I("Search")}<input id=search type=search placeholder="${t("Name or number", "الاسم أو الرقم")}" value="${esc(q)}" oninput="q=this.value;paintList()"></div>${circle("SlidersHorizontal", "filterMenu()", t("Filter", "تصفية"))}</div>
${group !== "" ? btn(esc(groupNames()[group]) + " ×", "group='';render()", "pill") : ""}</div><main id=list></main>${contacts ? nav() : `<div class=foot>${btn(I("Zap") + t("Quick Send", "الإرسال السريع"), "go('quick')", "cta")}</div>`}`
  );
}
function changeTab(n) {
  const left = document
    .querySelector(".tabs .on")
    ?.getBoundingClientRect().left;
  if (tab !== n) motion.tap();
  clearToast();
  tab = n;
  q = "";
  render();
  motion.tabSlide(left);
}
function paintList() {
  let arr = listData(),
    first = "",
    contacts = page === "contacts";
  el("list").innerHTML =
    arr
      .map((g) => {
        let l = Array.from(name(g))[0].toUpperCase(),
          title =
            l === first
              ? ""
              : `<div id="letter${g.id}" class=label style="margin:11px 0 0">${esc(l)}</div>`;
        first = l;
        let time = ev()?.status[g.id]?.at;
        return (
          title +
          `<div class=item data-guest="${g.id}">${av(g)}<button class=grow onclick="${contacts ? "contactForm" : "guestMenu"}(${g.id})"><b>${esc(name(g))}</b><small><bdi dir=ltr>${esc(g.phone)}</bdi></small>${!contacts && tab && time ? "<small>" + new Date(time).toLocaleString(ar ? "ar-AE" : "en-GB", { dateStyle: "short", timeStyle: "short" }) + "</small>" : ""}</button>` +
          (contacts
            ? btn(esc(groupNames()[g.group]), `contactForm(${g.id})`, "pill")
            : tab === 0
              ? btn(t("Skip", "تخطّي"), `mark(${g.id},2)`, "plain") +
                btn(
                  t("Send", "إرسال") + I("Send"),
                  `handoff(${g.id})`,
                  "cta sm",
                )
              : btn(t("Restore", "استرجاع"), `mark(${g.id},0)`, "plain") +
                btn(
                  I("Send"),
                  `handoff(${g.id})`,
                  "mini",
                  t("Resend", "إعادة الإرسال"),
                )) +
          "</div>"
        );
      })
      .join("") || empty();
}
function empty() {
  if (
    state.guests.length &&
    (page === "quick" || page === "guests") &&
    !tab &&
    !q &&
    group === "" &&
    count()[0] === 0
  ) {
    const [, sent, skipped] = count();
    return `<div class="center stack" style="align-items:center;text-align:center;padding:38px 6px"><img class=reviewed alt="" src="art/icon.png"><h2>${t("Guest list reviewed", "اكتملت مراجعة القائمة")}</h2><p>${statuses()[1]} ${sent} · ${statuses()[2]} ${skipped}</p>${btn(t("View guest list", "عرض قائمة الضيوف"), "go('guests');changeTab(" + (skipped ? 2 : 1) + ")", "outline")}</div>`;
  }
  if (!state.guests.length)
    return `<div class="stack center" style="padding:35px 12px;text-align:center">
 <h2>${t("Build your guest list", "أنشئ قائمة الضيوف")}</h2>
 <p>${t("Add a name here or import numbers from your phone.", "أضف اسمًا أو استورد الأرقام من هاتفك.")}</p>
 ${btn(I("UserPlus") + t("Add contact", "إضافة اسم"), "contactForm()", "cta")}
 ${btn(I("RefreshCw") + t("Sync contacts", "مزامنة الأسماء"), "syncInfo()", "outline")}</div>`;
  return `<div class="center stack" style="text-align:center;align-items:center;padding:33px 4px">${I("CheckCheck")}<h3>${q || group !== "" ? t("No matches", "لا توجد نتائج") : t("No guests here", "لا يوجد ضيوف هنا")}</h3>${q || group !== "" ? btn(t("Clear filters", "مسح الفلاتر"), "q='';group='';render()", "plain") : btn(t("Manage contacts", "إدارة الأسماء"), "go('contacts')", "plain")}</div>`;
}
function filterMenu() {
  let seen = new Set();
  sheet(
    t("Filter guests", "تصفية الضيوف"),
    select(
      t("Group", "المجموعة"),
      "gf",
      [t("All groups", "كل المجموعات"), ...groupNames()],
      group === "" ? 0 : +group + 1,
      "group=this.value==0?'':+this.value-1;closeSheet();render()",
    ) +
      space +
      "<div class=chips>" +
      listData()
        .map((g) => {
          let l = Array.from(name(g))[0].toUpperCase();
          if (seen.has(l)) return "";
          seen.add(l);
          return btn(
            esc(l),
            `closeSheet();el('letter${g.id}').scrollIntoView()`,
          );
        })
        .join("") +
      "</div>" +
      space +
      btn(I("Plus") + t("New group", "مجموعة جديدة"), "addGroup()", "outline"),
  );
}
function addGroup() {
  sheet(
    t("New group", "مجموعة جديدة"),
    input(t("Group name", "اسم المجموعة"), "ng") +
      space +
      btn(
        t("Save", "حفظ"),
        "if(el('ng').value.trim()){state.custom.push(el('ng').value.trim());closeSheet();render()}",
        "cta",
      ),
  );
}
function contactForm(id) {
  let g = guest(id) || { en: "", group: 0 };
  sheet(
    id != null
      ? t("Edit local contact", "تعديل الاسم محليًا")
      : t("Add contact", "إضافة اسم"),
    `<form class=stack onsubmit="saveContact(event,${id})">${input(t("Display name", "الاسم"), "cn", name(g), "text", "required maxlength=55")}${input(t("Mobile number", "رقم الهاتف"), "cp", g.phone || "", "tel", "dir=ltr required")}${input(t("Second number (optional)", "رقم ثانٍ (اختياري)"), "ca", g.alt, "tel", "dir=ltr")}${select(t("Group", "المجموعة"), "cg", groupNames(), g.group)}
<small>${t("Guest icon", "صورة الضيف")}</small>
<div class="portraits" role="group">
${[-1, ...Array.from({ length: 16 }, (_, i) => i)].map((i) => `<label><input type="radio" name="portrait" value="${i}" ${(g.avatar ?? -1) === i ? "checked" : ""} aria-label="${i === -1 ? t("Initials", "الأحرف الأولى") : i + 1}">${i < 0 ? '<span class="av">' + I("UserRound") + "</span>" : face(i)}</label>`).join("")}</div><small>${t("Only your InviteAll copy will change.", "يُعدَّل الاسم داخل التطبيق فقط.")}</small><button class=cta>${t("Save contact", "حفظ الاسم")}</button></form>`,
  );
}
function saveContact(x, id) {
  x.preventDefault();
  let norm = normalizePhone,
    phone = norm(el("cp").value),
    alt = norm(el("ca").value),
    en = el("cn").value.trim();
  if (
    !en ||
    (!alt && el("ca").value.trim()) ||
    phone.length < 8 ||
    phone.length > 16 ||
    (alt && (alt.length < 8 || alt.length > 16))
  )
    return toast(t("Check name and number", "تحقق من البيانات"));
  if (
    phone === alt ||
    state.guests.some(
      (g) =>
        g.id !== id &&
        [g.phone, g.alt].some((v) => v && [phone, alt].includes(norm(v))),
    )
  )
    return toast(t("Duplicate number", "رقم مكرر"));
  let pic = +document.querySelector("input[name=portrait]:checked").value;
  let o = {
    avatar: pic < 0 ? null : pic,
    id: id ?? state.next++,
    en,
    arab: null,
    phone,
    alt,
    edited: true,
    group: +el("cg").value,
  };
  if (id == null) state.guests.push(o);
  else Object.assign(guest(id), o);
  closeSheet();
  render();
}
function guestMenu(id) {
  let g = guest(id);
  sheet(
    name(g),
    row(
      "MessageCircle",
      t("Preview or edit message", "معاينة الرسالة أو تعديلها"),
      "",
      `editOne(${id})`,
    ) +
      row(
        "UserRound",
        t("Edit local contact", "تعديل الاسم محليًا"),
        g.phone,
        `contactForm(${id})`,
      ) +
      row(
        "Send",
        t("Send invitation", "إرسال الدعوة"),
        appNames[state.channel],
        `handoff(${id})`,
      ),
  );
}
function personal(g) {
  return ev().personal?.[g.id]?.[+ar] ?? personalize(g);
}
function editOne(id) {
  let g = guest(id);
  sheet(
    name(g),
    field(
      t("For this guest only", "لهذا الضيف فقط"),
      "one",
      personal(g),
      'style="min-height:220px"',
    ) +
      space +
      btn(t("Save message", "حفظ الرسالة"), `saveOne(${id})`, "cta") +
      btn(
        t("Reset to event message", "استعادة رسالة المناسبة"),
        `el('one').value=personalize(guest(${id}))`,
        "plain",
      ),
  );
}
function saveOne(id) {
  let v = el("one").value.trim();
  if (!v) return;
  let e = ev();
  e.personal ??= {};
  e.personal[id] ??= {};
  e.personal[id][+ar] = v;
  closeSheet();
  render();
  if (page === "guests") guestMenu(id);
}
function mark(id, s) {
  clearToast();
  const animate = motion.snapshot(id);
  motion.tap(s === 1 ? "success" : "soft");
  let e = ev(),
    g = guest(id),
    old = e.status[id],
    scroll = el("list")?.scrollTop || 0;
  historyList.push({ id, eid, old, scroll });
  if (historyList.length > 100) historyList.shift();
  e.status[id] = { s, at: Date.now() };
  if (!q && group === "" && tab === 0 && page === "guests") e.scroll = scroll;
  render();
  if (el("list")) el("list").scrollTop = scroll;
  animate(s);
  toast(
    t(
      name(g).split(" ")[0] + " moved to " + statuses()[s],
      name(g).split(" ")[0] + " · " + statuses()[s],
    ),
    true,
  );
}
function undo() {
  let i = historyList.findLastIndex((a) => a.eid === eid);
  if (i < 0) return;
  let a = historyList.splice(i, 1)[0];
  const animate = motion.snapshot(a.id);
  motion.tap();
  ev().status[a.id] = a.old;
  clearToast();
  render();
  if (el("list")) el("list").scrollTop = a.scroll;
  animate(0, true);
}
function handoff(id, alt) {
  if (pending || blocked) return;
  let g = guest(id);
  clearToast();
  if (g.alt && alt == null)
    return sheet(
      t("Choose number", "اختر رقمًا"),
      [g.phone, g.alt]
        .map((p, i) => row("Phone", p, "", `handoff(${id},${i})`))
        .join(""),
    );
  closeSheet();
  pending = { id, eid, scroll: el("list")?.scrollTop || 0 };
  native("open", {
    business: !!state.channel,
    number: (alt ? g.alt : g.phone).slice(1),
    text: personal(g),
  });
}
function finishHandoff(opened) {
  let a = pending;
  pending = null;
  if (!a) return;
  if (!opened) {
    motion.tap("warning");
    toast(
      t("Could not open ", "تعذر فتح ") +
        appNames[state.channel] +
        t(". Check the app in Settings.", "، تحقق من الإعدادات."),
    );
    return;
  }
  if (!guest(a.id) || !eventBy(a.eid)) return;
  if (eid !== a.eid || !["quick", "guests"].includes(page)) go("guests", a.eid);
  if (el("list")) el("list").scrollTop = a.scroll;
  mark(a.id, 1);
}
function quick() {
  let e = ev(),
    arr = listData(),
    g = arr[0];
  return (
    header(
      t("Quick Send", "الإرسال السريع"),
      "go('guests')",
      circle("SlidersHorizontal", "quickFilters()", t("Filters", "الفلاتر")),
    ) +
    `<main>${progress(e, true)}${g ? `<div class=deck id=swipe><div class=noteCard><div class=row>${av(g)}<div class=grow><b>${esc(name(g))}</b><small dir=ltr>${esc(g.phone)}</small></div>${circle("Pencil", `editOne(${g.id})`, t("Edit message", "تعديل الرسالة"))}</div><div class=msg><div style="min-width:0">${showText(personal(g))}</div></div><div class=between><span class=pill>${I("Heart")} ${esc(groupNames()[g.group])}</span><span class=label>${arr.length} ${t("remaining", "متبقٍ")}</span></div></div></div><div class=hint>${t("Swipe left to skip · Swipe right to send", "اسحب لليسار للتخطي · ولليمين للإرسال")}</div>` : empty()}</main><div class=foot>${g ? btn(I("Send") + t("Send via ", "إرسال عبر ") + appNames[state.channel], `handoff(${g.id})`, "cta") : ""}<div class=between>${g ? btn(I("SkipForward") + t("Skip", "تخطّي"), `mark(${g.id},2)`, "plain") : ""}${historyList.some((x) => x.eid === eid) ? btn(I("Undo2") + t("Undo", "تراجع"), "undo()", "plain") : btn(I("List") + t("Guest list", "قائمة الضيوف"), "go('guests')", "plain")}</div></div>`
  );
}
function quickFilters() {
  sheet(
    t("Quick Send", "الإرسال السريع"),
    select(
      t("Group", "المجموعة"),
      "qg",
      [t("All groups", "كل المجموعات"), ...groupNames()],
      group === "" ? 0 : +group + 1,
      "group=this.value==0?'':+this.value-1;q='';closeSheet();render()",
    ) +
      space +
      btn(
        t("Clear filters", "مسح الفلاتر"),
        "group='';q='';closeSheet();render()",
        "outline",
      ),
  );
}
function normalizePhone(raw) {
  let text = String(raw || "")
    .trim()
    .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) % 16))
    .replace(/^00/, "+");
  try {
    let p = libphonenumber.parsePhoneNumberFromString(text, {
      defaultCallingCode: state.code.slice(1),
      extract: false,
    });
    return p && p.isPossible() ? p.number : "";
  } catch {
    return "";
  }
}
function syncInfo(first = false) {
  firstSync = first;
  sheet(
    t("Import contacts", "استيراد الأسماء"),
    "<p>" +
      t(
        "Names and phone numbers are stored on this phone. Refresh adds new numbers and updates matching names. Previously imported guests stay on your list.",
        "نحفظ الأسماء والأرقام على هاتفك. التحديث يضيف أرقامًا جديدة ويحدّث الأسماء المطابقة ويحافظ على الضيوف السابقين.",
      ) +
      "</p>" +
      space +
      input(
        t("Country code for local numbers", "رمز الدولة للأرقام المحلية"),
        "prefix",
        state.code,
        "tel",
        "dir=ltr",
      ) +
      space +
      btn(I("RefreshCw") + t("Continue", "متابعة"), "syncNow()", "cta"),
  );
}
function syncNow() {
  if (waiting) return;
  let code = el("prefix").value.trim();
  if (!/^\+[1-9]\d{0,2}$/.test(code))
    return toast(t("Enter a prefix such as +971", "مثال ‎+971"));
  state.code = code;
  save();
  waiting = true;
  el("phone").classList.add("syncing");
  closeSheet();
  native("contacts");
}
function mergeContacts(rows) {
  const origin = page;
  let byNumber = new Map(),
    added = 0,
    skipped = 0;
  for (let guest of state.guests) {
    byNumber.set(guest.phone, guest);
    if (guest.alt) byNumber.set(guest.alt, guest);
  }
  for (let item of rows) {
    let phones = [...new Set(item.phones.map(normalizePhone).filter(Boolean))];
    if (!phones.length) {
      skipped++;
      continue;
    }
    let title = item.name.trim() || phones[0];
    let existing = [
      ...new Set(phones.map((p) => byNumber.get(p)).filter(Boolean)),
    ];
    for (let g of existing) if (!g.edited && item.name.trim()) g.en = title;
    let free = phones.filter((p) => !byNumber.has(p));
    if (
      existing.length === 1 &&
      !existing[0].alt &&
      !existing[0].edited &&
      free.length
    ) {
      let g = existing[0];
      g.alt = free.shift();
      byNumber.set(g.alt, g);
    }
    while (free.length) {
      let g = {
        id: state.next++,
        en: title,
        phone: free.shift(),
        alt: free.shift() || "",
        group: 3,
      };
      state.guests.push(g);
      byNumber.set(g.phone, g);
      if (g.alt) byNumber.set(g.alt, g);
      added++;
    }
  }
  if (firstSync) go("home");
  else if (["guests", "quick"].includes(origin)) render();
  else go("contacts");
  if (!blocked)
    toast(
      t(
        added + " added · " + skipped + " without a usable number",
        "أضيف " + added + " · دون رقم صالح " + skipped,
      ),
    );
}
function channel() {
  sheet(
    t("Send with", "الإرسال عبر"),
    appNames
      .map((a, i) =>
        row(
          "MessageCircle",
          a,
          "",
          `state.channel=${i};closeSheet();render()`,
          i === state.channel ? I("Check") : "",
        ),
      )
      .join(""),
  );
}
function help() {
  sheet(
    t("How sending works", "طريقة الإرسال"),
    "<p>" +
      t(
        "Send opens a draft in your selected WhatsApp app. Review the number and tap Send there. On return, InviteAll assumes it was sent. If you cancelled, use Undo within five seconds or restore it from Sent. Delivery is not tracked.",
        "يفتح زر الإرسال مسودة في واتساب. تحقق من الرقم وأرسلها هناك. عند عودتك ستُضاف الدعوة للمرسلة تلقائيًا. إذا ألغيت الإرسال فتراجع خلال خمس ثوانٍ أو استعد الاسم من المرسلة. لا نتابع التسليم.",
      ) +
      "</p>" +
      space +
      row(
        "MessageCircle",
        t("Send with", "الإرسال عبر"),
        appNames[state.channel],
        "channel()",
      ),
  );
}
function resetAsk() {
  sheet(
    t("Delete all local data?", "حذف كل البيانات؟"),
    "<p>" +
      t(
        "Permanently remove all events, contacts and settings from InviteAll. Your phone contacts are unchanged.",
        "ستُحذف بيانات التطبيق نهائيًا دون تعديل دليل الهاتف.",
      ) +
      "</p>" +
      space +
      btn(t("Delete everything", "حذف الكل"), "resetAll()", "danger"),
  );
}
function resetAll() {
  if (waiting) return;
  state = fresh();
  draft = null;
  eid = 1;
  historyList = [];
  pending = null;
  q = "";
  tab = 0;
  group = "";
  ar = false;
  go("welcome");
}
function prefs() {
  sheet(
    t("Country code", "رمز الدولة"),
    input(
      t("Calling prefix", "مفتاح الاتصال"),
      "cc",
      state.code,
      "tel",
      "dir=ltr",
    ) +
      space +
      btn(
        t("Save", "حفظ"),
        "if(/^\\+[1-9][0-9]{0,2}$/.test(el('cc').value)){state.code=el('cc').value;closeSheet();render()}else toast('+971, +44, +1…')",
        "cta",
      ),
  );
}
function templateMenu() {
  sheet(
    t("Templates", "القوالب"),
    "<div class=msg>" +
      esc(message()) +
      "</div>" +
      state.templates
        .map((m, i) =>
          row(
            "Trash2",
            m,
            "",
            `state.templates.splice(${i},1);save();templateMenu()`,
          ),
        )
        .join("") +
      space +
      "<small>" +
      t(
        "Save a new template in the event editor.",
        "احفظ قالبًا جديدًا أثناء تعديل المناسبة.",
      ) +
      "</small>",
  );
}
function settings() {
  return (
    primaryHeader() +
    `<main><h1>${t("Settings", "الإعدادات")}</h1>${space}<div class=box style="padding-block:2px">${row("Languages", t("Language", "اللغة"), t("English", "العربية"), "toggleLang()") + row("MessageCircle", t("Send with", "الإرسال عبر"), appNames[state.channel], "channel()") + row("Globe", t("Country code", "رمز الدولة"), state.code, "prefs()") + row("FileText", t("Message templates", "قوالب الرسائل"), String(1 + state.templates.length), "templateMenu()")}</div>${space}<div class=label>${t("Motion & touch", "الحركة واللمس")}</div><div class=box style="margin-top:9px;padding-block:2px">${row("Heart", t("Haptic feedback", "الاستجابة اللمسية"), state.haptics === false ? t("Off", "معطّل") : t("On", "مفعّل"), "motion.toggle('haptics')") + row("SlidersHorizontal", t("Reduce motion", "تقليل الحركة"), state.reduceMotion ? t("On", "مفعّل") : t("Follow device", "حسب الجهاز"), "motion.toggle('reduceMotion')")}</div>${space}<div class=label>${t("Privacy & data", "الخصوصية والبيانات")}</div><div class=box style="margin-top:9px;padding-block:2px">${row("Fingerprint", t("Device lock", "قفل الجهاز"), state.lock ? t("On", "مفعّل") : t("Off", "معطّل"), "requestLock()") + row("Trash2", t("Delete all local data", "حذف جميع البيانات"), "", "resetAsk(true)") + row("CircleHelp", t("How sending works", "طريقة الإرسال"), "", "help()")}</div><div class=hint>${t("Your guest list is encrypted on this device.", "قائمة ضيوفك مشفّرة على هذا الجهاز.")}</div></main>` +
    nav()
  );
}
function welcome() {
  return `<main style="padding:0"><div class=welcome style="gap:16px">${logo()}${orbit()}<h2>${t("Every guest deserves a personal invitation.", "لكل ضيف دعوة خاصة")}</h2><p>${t("Organize your guest list and share your wedding invitation through WhatsApp.", "رتّب قائمة ضيوفك وشارك دعوة زفافك عبر واتساب.")}</p><div style="width:100%">${tabs(["English", "العربية"], +ar, "setLang")}${btn(t("Get started", "ابدأ الآن") + arrow, "go('setup')", "cta")}</div></div></main>`;
}
function setLang(n) {
  ar = !!n;
  render();
}
function setup() {
  return (
    header(t("Welcome", "مرحبًا"), "go('welcome')") +
    `<main style="padding-top:40px"><span class=av style="width:65px;height:65px">${I("BookUser")}</span>${space}<h1>${t("Bring your guests together", "اجمع أحبابك")}</h1>${space}<p>${t("Manage contacts on your phone. No account needed. Choose a country code for local numbers before syncing.", "تُحفظ جهات الاتصال على هاتفك دون تسجيل. اختر رمز الدولة للأرقام المحلية قبل المزامنة.")}</p>${space}${row("Globe", t("Country code", "رمز الدولة"), state.code, "prefs()")}${row("MessageCircle", t("Preferred app", "التطبيق المفضل"), appNames[state.channel], "channel()")}${space}${btn(t("Sync contacts", "مزامنة الأسماء"), "syncInfo(true)", "cta")}${btn(t("Continue without syncing", "المتابعة بدون مزامنة"), "go('home')", "plain")}</main>`
  );
}
function render() {
  const previous = el("app").dataset.p;
  el("phone").dir = ar ? "rtl" : "ltr";
  document.documentElement.lang = ar ? "ar" : "en";
  if (blocked) {
    lockScreen();
    return;
  }
  save();
  el("app").dataset.p = page;
  el("app").innerHTML = {
    home,
    guests: list,
    contacts: list,
    quick,
    form,
    settings,
    welcome,
    setup,
  }[page]();
  if (el("list")) paintList();
  if (page === "form") preview();
  if (page === "guests" && !state.sentTip) {
    state.sentTip = true;
    save();
    sheet(
      t("Before you send", "قبل الإرسال"),
      "<p>" +
        t(
          "Tap Send in WhatsApp. InviteAll moves the guest to Sent when you return, even if you cancel. Tap Undo within five seconds or restore the guest from Sent.",
          "اضغط على إرسال في واتساب. عند عودتك تنتقل الدعوة إلى المرسلة حتى لو ألغيت الإرسال. يمكنك التراجع خلال خمس ثوانٍ أو استعادة الاسم من المرسلة.",
        ) +
        "</p>" +
        space +
        btn(t("Got it", "حسنًا"), "closeSheet()", "cta"),
    );
  }
  motion.mount(previous);
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeSheet();
});
native("load");
