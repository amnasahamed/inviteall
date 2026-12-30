const imgs = [
    null,
    "art/Signature.svg",
    "art/AR.svg",
    null,
    null,
    "art/envelope.svg",
  ],
  el = (id) => document.getElementById(id),
  esc = (x) =>
    String(x ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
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
  const pendingGuests = members(e).filter(g => !stat(g, e));
  const ids = pendingGuests.slice(0, 4);
  return ids.length
    ? `<button class=faces data-event="${e.id}" onclick="go('guests',${e.id})"><span class=srOnly>${t("Pending guests", "الضيوف المتبقون")} · ${pendingGuests.length}</span>${ids.map(av).join("")}${pendingGuests.length > 4 ? '<span aria-hidden="true" class="av more">+' + (pendingGuests.length - 4) + "</span>" : ""}</button>`
    : "";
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
    country: "",
    code: "",
    languageChosen: false,
    lock: false,
    templates: [],
    next: 1,
    onboarded: false,
  };
}
let permissionDenied = false;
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
const storageLabel = () =>
  contactsText(state.guests.length) +
  (persist
    ? t(" · Stored locally", " · محفوظة محليًا")
    : t(" · Session only", " · لهذه الجلسة فقط"));
function paintStorage() {
  if (el("storage")) el("storage").textContent = storageLabel();
}
let suspendedContact;
function lockScreen() {
  motion.stopPortraits();
  motion.cleanup();
  // Keep typed contact fields in memory only, outside the locked document.
  if (el("cn") && el("shade")?.dataset.dirty) {
    suspendedContact = el("shade");
    suspendedContact.remove();
  }
  closeSheet();
  clearToast();
  el("app").dataset.p = "locked";
  el("app").innerHTML =
    `<div class="box stack lockCard"><img src="art/lock.svg" alt="InviteAll"><h2>InviteAll</h2>${btn(I("LockKeyhole") + t("Unlock", "فتح القفل"), "authenticate('unlock')", "cta")}</div>`;
}
// The phone's file screens are other apps, so an answer can arrive while locked.
let onUnlock = null;
function afterUnlock(work) {
  if (blocked) onUnlock = work;
  else work();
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
    case "linkCover":
      linkCover.receive(payload);
      return;
    case "loaded":
      try {
        if (payload) {
          let v = JSON.parse(payload);
          state = v.state;
          ar = v.ar;
          eid = v.eid;
          lastSave = payload;
        } else ar = /^ar\b/i.test(navigator.language);
        migrate();
        restorePlan();
        native("store");
        page = state.onboarded ? "home" : "welcome";
        ready = true;
        blocked = state.lock;
        render();
        if (blocked) authenticate("unlock");
        else {
          recover();
          receiveCode();
        }
        // Android's first activity frame is just the WebView container.
        if (window.Invite) requestAnimationFrame(() => {
          document.fonts.ready.then(() => native("drawn"));
        });
      } catch {
        ready = false;
        receive("loadError");
      }
      break;
    case "loadError":
      ready = false;
      el("app").innerHTML =
        '<main><h2>InviteAll</h2><p>Could not open your data. Unlock your phone, then try again.</p><p dir="rtl">تعذّر فتح البيانات. افتح قفل الهاتف ثم حاول مجددًا.</p>' +
        btn("Try again · حاول مجددًا", "native('load')", "cta") +
        "</main>";
      break;
    case "saveError":
      lastSave = "";
      persist = false;
      paintStorage();
      toast(
        t(
          "Could not save. Check available storage.",
          "تعذر الحفظ. تحقق من مساحة التخزين.",
        ),
      );
      break;
    case "backup":
      backup.receive(payload);
      break;
    case "export":
      receiveExport(payload);
      break;
    case "photo":
      receivePhoto(payload);
      break;
    case "textSize":
      // Android scales the page itself. iPhone reports its text size setting.
      document.documentElement.style.webkitTextSizeAdjust = payload + "%";
      break;
    case "edge":
      // An iPhone edge swipe goes back only from the side the back arrow is on.
      if ((payload === "right") === ar) receive("back");
      break;
    case "saved":
      if (persist) return;
      persist = true;
      paintStorage();
      break;
    case "planOnline":
      checkPlan(true);
      break;
    case "planStatus":
      return planResponse(payload);
    case "background":
      planPaused = true;
      clearTimeout(statusTimer);
      motion.cleanup();
      if (!blocked && page === "form") keepDraft();
      remember();
      save();
      if (page === "guests" && el("list") && tab === 0 && !q && group === "") {
        ev().anchor = listPosition();
        ev().scroll = el("list").scrollTop;
        save();
      }
      if (state.lock && !authReason) {
        blocked = true;
        lockScreen();
      }
      break;
    case "foreground":
      planPaused = false;
      checkPlan(true);
      setBuying(false);
      refreshPlan();
      native("store");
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
      if (payload !== true) {
        toast(
          payload === "none"
            ? t("Set a screen lock in your phone’s settings first.", "فعّل قفل الشاشة من إعدادات الهاتف أولًا.")
            : t("Unlock unavailable or cancelled", "تعذّر التحقق أو تم الإلغاء"),
        );
        return;
      }
      if (why === "toggle") state.lock = !state.lock;
      blocked = false;
      checkPlan(true);
      render();
      if (pending && why === "unlock") finishHandoff(true);
      else recover();
      if (importPlan) showImport();
      else if (permissionDenied) {
        permissionDenied = false;
        denied();
      } else if (suspendedContact) {
        setSheetOpen(true);
        el("modal").textContent = "";
        el("modal").append(suspendedContact);
        suspendedContact = null;
        discardUntil = 0;
        el("sheetName").focus({ preventScroll: true });
      } else if (onUnlock) {
        const next = onUnlock;
        onUnlock = null;
        next();
      } else receiveCode();
      break;
    }
    case "store":
      receiveStore(payload);
      break;
    case "purchase":
      receivePurchase(payload);
      break;
    case "activation":
      receiveCode(payload);
      break;
    case "signinFailed":
      toast(t("Couldn’t open your browser", "تعذّر فتح المتصفح"));
      break;
    case "contactsCancelled":
    case "pickerFailed":
      waiting = false;
      el("phone").classList.remove("syncing");
      if (!blocked) closeSheet();
      if (action === "pickerFailed") afterUnlock(() =>
        toast(t("Couldn’t open contacts. Paste a list or add names manually.",
          "تعذّر فتح الأسماء. الصق قائمة أو أضف الأسماء يدويًا.")));
      break;
    case "contacts":
      waiting = false;
      el("phone").classList.remove("syncing");
      reviewImport(payload);
      break;
    case "denied":
      waiting = false;
      el("phone").classList.remove("syncing");
      if (blocked) permissionDenied = true;
      else denied();
      break;
    case "copied":
      toast(t("Copied", "تم النسخ"));
      break;
    case "failed":
      finishHandoff(false);
      break;
    case "back":
      if (blocked) return;
      if (el("modal").innerHTML) dismissSheet();
      else if (page === "form") {
        leaveEditor();
      } else if (page === "quick") go("guests");
      else if (page === "privacy") go("setup");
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
  count = (e = ev()) => {
    const totals = [0, 0, 0];
    for (const g of members(e)) totals[stat(g, e)]++;
    return totals;
  },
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
      : `<span aria-hidden="true" class="av a${g.id % 5}">${esc(
          String(name(g) || g.phone || "")
            .split(" ")
            .slice(0, 2)
            .map((n) => Array.from(n)[0])
            .join(""),
        )}</span>`;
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
    `<div class="between"><span>${esc(msg)}</span>${undo ? btn(t("Undo", "تراجع"), typeof undo === "string" ? undo : "undo()") : ""}</div>`;
  const foot = document.querySelector("#app .foot");
  el("toast").style.bottom = foot ? foot.offsetHeight + 6 + "px" : "";
  timer = setTimeout(clearToast, 5000);
}
let trigger;
function setSheetOpen(open) {
  const app = el("app");
  if ("inert" in app) app.inert = open;
  else if (open) app.setAttribute("aria-hidden", "true");
  else app.removeAttribute("aria-hidden");
}
function closeSheet() {
  interactions.leaveSheet();
  el("modal").innerHTML = "";
  setSheetOpen(false);
  if (!blocked && trigger?.isConnected) trigger.focus({ preventScroll: true });
  trigger = null;
  selection = null;
  if (!blocked) importPlan = null;
}
// A tap outside, a drag or the back gesture can be accidental. Ask twice before
// losing something the user typed. The X always closes.
let discardUntil = 0;
function dismissSheet() {
  if (el("shade")?.dataset.dirty && Date.now() > discardUntil) {
    discardUntil = Date.now() + 5000;
    motion.tap("warning");
    toast(t("Not saved yet. Close again to discard.", "لم يُحفظ بعد. أغلق مرة أخرى للتجاهل."));
    return false;
  }
  closeSheet();
  return true;
}
document.addEventListener("input", (e) => {
  if (e.target.matches("#shade input:not([type=search]):not([type=password]):not(#remember):not([name=join]), #shade textarea, #shade #cg")) {
    el("shade").dataset.dirty = 1;
    discardUntil = 0;
  }
});
function sheet(title, body) {
  if (blocked) return;
  document.querySelectorAll(".outShade").forEach((node) => node.remove());
  if (!el("shade")) trigger = document.activeElement;
  clearToast();
  setSheetOpen(true);
  el("modal").innerHTML =
    `<div id="shade" onclick="if(event.target===this)dismissSheet()"><dialog open aria-modal=true aria-labelledby=sheetName><div class="between sheetTop"><h2 tabindex=-1 id=sheetName>${esc(title)}</h2>${circle("X", "closeSheet()", t("Close", "إغلاق"))}</div>${space}${body}</dialog></div>`;
  interactions.connectSheet();
  el("sheetName").focus({ preventScroll: true });
}
const row = (ico, title, sub, action, extra = "") =>
  `<button type=button class="item" onclick="${esc(action)}"><span class="av">${I(ico)}</span><span class="grow"><b>${esc(title)}</b>${sub ? "<small>" + esc(sub) + "</small>" : ""}</span>${extra || '<span class="flip muted">' + I("ChevronRight") + "</span>"}</button>`;
function go(p, id) {
  if (page === "guests" || page === "quick") {
    remember();
    save();
  }
  if (p !== "quick") resumeId = undefined;
  captureTransition(p);

  if (p === "home") state.onboarded = true;
  if (
    page === "guests" &&
    ev() &&
    el("list") &&
    !q &&
    group === "" &&
    tab === 0
  )
  {
    ev().scroll = el("list").scrollTop;
    ev().anchor = listPosition();
  }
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
  }
  if (p === "home") archive = false;
  page = p;
  render();
  if (p === "guests" && !tab && !q && group === "")
    restorePosition(ev().anchor, ev().scroll);
}
function toggleLang() {
  setLang(!ar);
}
const header = (title, back, right = "") =>
  `<header>${circle("ArrowLeft", back, t("Back", "رجوع"))}<b>${esc(title)}</b>${right || '<span style="width:40px"></span>'}</header>`;
const primaryHeader = () =>
  `<header>${logo()}<div class=row>${circle("CircleHelp", "help()", t("Help", "مساعدة"))}</div></header>`;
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
        ).replace("<button", p === page ? "<button aria-current=page" : "<button"),
      )
      .join("") +
    "</nav>"
  );
}
function home() {
  let list = state.events.filter((e) => !!e.arch === archive),
    e = list.find((x) => x.id === state.active) || list[0];
  if (e) list = [e, ...list.filter((x) => x !== e)];
  return (
    primaryHeader() +
    `<main><div class=between><h1>${t("My events", "مناسباتي")}</h1>${e ? btn(I("Plus") + t("New event", "مناسبة جديدة"), "eventForm()", "cta sm") : ""}</div>${space}` +
    (state.work
      ? btn(
          t("Resume draft", "متابعة المسودة") + " · " + esc(state.work.name),
          "eventForm(null,true)",
          "outline",
        )
      : "") +
    (archive
      ? btn(
          "‹ " + t("Active events", "المناسبات الحالية"),
          "archive=false;render()",
          "plain",
        )
      : "") +
    (e
      ? dashboard(e)
      : `<div class="box stack"><p>${archive ? t("No archived events.", "لا توجد مناسبات مؤرشفة.") : ""}</p>${
          archive
            ? ""
            : `<div class="center stack emptyStation" style="align-items:center;text-align:center;padding:16px">
${paper({ name: t("Your wedding", "زفافكما"), type: 0 })}<h2>${t("Your first invitation", "دعوتك الأولى")}</h2>
<p>${t("Add your wedding link and a personal message. You can send or skip each guest as you go.", "أضف رابط دعوتك ورسالة شخصية، ثم أرسل لكل ضيف أو تخطّه.")}</p>${space}${btn(t("Create an event", "إنشاء مناسبة") + arrow, "eventForm()", "cta")}</div>`
        }<p></p></div>`) +
    (state.events.some((a) => a.arch) || archive || list.length > 1
      ? `<div class=between style="margin:16px 0 8px"><h3>${archive ? t("Archive", "الأرشيف") : list.length > 1 ? t("Other events", "مناسبات أخرى") : ""}</h3>${archive || state.events.some((a) => a.arch) ? btn(I("Archive") + (archive ? t("Active", "الحالية") : t("Archived", "الأرشيف")), "archive=!archive;render()", "plain") : ""}</div>`
      : "") +
    list
      .slice(1)
      .map(
        (a) =>
          `<div class="box row" style="padding:16px;margin-bottom:8px"><button class="photoBtn" onclick="${archive ? "eventMenu" : "openList"}(${a.id})"><img class=photo alt="" src="${cover(a)}"><span class=grow>${esc(name(a))}<small>${date(a.date)} · ${count(a)[1]}/${members(a).length} ${t("sent", "أُرسلت")}</small></span></button>${circle("Ellipsis", `eventMenu(${a.id})`, t("Menu", "القائمة"))}</div>`,
      )
      .join("") +
    `<div class=hint>${I("ShieldCheck")}<span id=storage>${storageLabel()}</span></div>${backup.reminder()}</main>` +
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
    row(
      "UsersRound",
      t("Choose guests", "اختيار الضيوف"),
      "",
      `chooseAudience(${id})`,
    ) +
      row("Pencil", t("Edit event", "تعديل المناسبة"), "", `eventForm(${id})`) +
      row(
        "Copy",
        t("Duplicate event", "نسخ المناسبة"),
        "",
        `duplicate(${id})`,
      ) +
      row(
        "FileText",
        t("Export guest status", "تصدير حالة الضيوف"),
        "",
        `exportMenu(${id})`,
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
    ...JSON.parse(JSON.stringify(e)),
    session: null,
    anchor: null,
    milestones: [],
    stale: {},
    numbers: {},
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
        `if(state.work?.id===${id})delete state.work;state.events=state.events.filter(e=>e.id!==${id});page='home';go('home')`,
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
let draft, backPage, photoInput;
// Android's picker is another app, so device lock clears the form behind it.
// Holding the input keeps its answer from being lost.
function choosePhoto() {
  photoInput = el("photoInput");
  photoInput.click();
}
// Android's web view cannot open HEIC, so the phone converts those to JPEG.
function receivePhoto(data) {
  if (!data) return afterUnlock(() => toast(photoProblem()));
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  if (draft) pickPhoto({ files: [new Blob([bytes], { type: "image/jpeg" })] });
}
const photoProblem = () =>
  t("Couldn’t open this photo. Try another one.", "تعذّر فتح هذه الصورة. جرّب صورة أخرى.");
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
    if (draft !== current) return;
    let c = document.createElement("canvas"),
      r = Math.min(1, 1024 / Math.max(image.width, image.height));
    c.width = Math.max(1, Math.round(image.width * r));
    c.height = Math.max(1, Math.round(image.height * r));
    c.getContext("2d").drawImage(image, 0, 0, c.width, c.height);
    draft.photo = c.toDataURL("image/jpeg", 0.8);
    state.work = draft;
    // While locked, unlocking draws and saves it.
    if (blocked) return;
    keepDraft();
    render();
  } catch {
    toast(photoProblem());
  }
}
function storeTemplate() {
  let text = el("text").value.trim();
  if (!text) return issue(t("Write a message first.", "اكتب رسالة أولًا."), "text");
  if (state.templates.includes(text))
    return toast(t("Template already saved", "القالب محفوظ بالفعل"));
  state.templates.push(text);
  save();
  el("temp").add(new Option(text, state.templates.length + 1));
  toast(t("Template saved", "تم حفظ القالب"));
}
function list() {
  let contacts = page === "contacts",
    e = ev(),
    totals = contacts ? null : count(e);
  if (contacts && !state.guests.length)
    return primaryHeader() + `<main><h1>${t("Contacts", "الأسماء")}</h1>${empty()}</main>` + nav();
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
        ? `<div class=between><h1>${t("Contacts", "الأسماء")}</h1>${circle("UserPlus", "contactForm()", t("Add contact", "إضافة اسم"))}</div><div class=between><small>${contactsText(state.guests.length)}</small>${btn(t("Select", "تحديد"), "chooseAudience(null,false,true,q)", "plain")}${btn(I("RefreshCw") + t("Sync", "مزامنة"), "syncInfo()", "plain")}</div>${lastSync()}`
        : reviewed(e, true) +
          tabs(
            statuses().map((s, i) => s + " " + totals[i]),
            tab,
            "changeTab",
          )
    }
<div class=row><div class="find row">${I("Search")}<input id=search type=search placeholder="${t("Name or number", "الاسم أو الرقم")}" value="${esc(q)}" aria-label="${t("Name or number", "الاسم أو الرقم")}" oninput="q=this.value;paintList()"></div>${circle("SlidersHorizontal", "filterMenu()", t("Filter", "تصفية"))}</div>
${!contacts && tab === 1 ? `<small>${t("Marked on return · delivery unknown", "تُعلّم عند العودة · التسليم غير مؤكد")}</small>` : ""}${group !== "" ? btn(esc(groupNames()[group]) + " ×", "group='';render()", "pill") : ""}</div><div class=listViewport><main id=list></main></div>${contacts ? nav() : !totals[0] ? "" : `<div class=foot>${btn(I("Zap") + t("Quick Send", "الإرسال السريع"), "startQueue()", "cta")}</div>`}`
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
function initial(g) {
  const code = String(name(g) || g.phone || "").trim().codePointAt(0);
  return code ? String.fromCodePoint(code).toUpperCase() : "#";
}

// Keep only the visible block and its neighbors populated. Preserve measured
// heights so scrolling back through wrapped names doesn't move the viewport.
function renderBlocks(list, items, row, estimate) {
  const size = 24;
  list.onscroll = null;
  list.scrollTop = 0;
  if (items.length <= size * 3) {
    list.innerHTML = items.map(row).join("");
    return;
  }
  const blocks = [];
  const live = new Set();
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < items.length; i += size) {
    const node = document.createElement("div");
    node.style.display = "flow-root";
    node.style.height = Math.min(size, items.length - i) * estimate + "px";
    blocks.push(node);
    fragment.append(node);
  }
  list.textContent = "";
  list.append(fragment);
  function show(index) {
    for (const n of live) {
      if (Math.abs(n - index) <= 1) continue;
      const node = blocks[n];
      node.style.height = node.getBoundingClientRect().height + "px";
      node.textContent = "";
      live.delete(n);
    }
    for (let n = Math.max(0, index - 1); n <= index + 1 && n < blocks.length; n++) {
      if (live.has(n)) continue;
      const start = n * size;
      const node = blocks[n];
      node.innerHTML = items.slice(start, start + size)
        .map((item, i) => row(item, start + i)).join("");
      node.style.height = "";
      live.add(n);
    }
  }
  function update() {
    if (!list.isConnected) return;
    // A jump to the end must stay there when estimates become measured heights.
    if (list.scrollTop > 0 && list.scrollTop + list.clientHeight >= list.scrollHeight - 1) {
      show(blocks.length - 1);
      list.scrollTop = list.scrollHeight;
      return;
    }
    const top = list.getBoundingClientRect().top;
    let lo = 0, hi = blocks.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (blocks[mid].getBoundingClientRect().bottom <= top) lo = mid + 1;
      else hi = mid;
    }
    show(lo);
  }
  list.onscroll = update;
  update();
  return (index) => show(Math.floor(index / size));
}

function paintList() {
  const arr = listData(), contacts = page === "contacts",
    groups = groupNames(), event = contacts ? null : ev();
  const ensure = renderBlocks(el("list"), arr, (g, index) => {
    const number = contacts ? g.phone : chosenNumber(g, event);
    const second = !contacts && number === g.alt ? t("Second · ", "الثاني · ") : "";
    const l = initial(g),
      title = (!contacts && tab) || (index && initial(arr[index - 1]) === l)
        ? ""
        : `<div id="letter${g.id}" class=label>${esc(l)}</div>`;
    const time = event?.status?.[g.id]?.at;
    return (
      title +
      `<div class=item data-guest="${g.id}">${av(g)}<button class=grow onclick="${contacts ? "contactForm" : "guestMenu"}(${g.id})"><b dir=auto>${esc(name(g))}</b><small>${second}<bdi dir=ltr>${esc(number.slice(0, -4))}<strong>${esc(number.slice(-4))}</strong></bdi></small>${contacts ? "" : `<small>${esc(groups[g.group])}</small>`}${!contacts && tab && time ? "<small>" + new Date(time).toLocaleString(ar ? "ar-AE" : "en-GB", { dateStyle: "short", timeStyle: "short" }) + "</small>" : ""}</button>` +
      (contacts
        ? btn(esc(groups[g.group]), `contactForm(${g.id})`, "pill")
        : tab === 0
          ? btn(
              t("Skip", "تخطّي"),
              `mark(${g.id},2)`,
              "plain",
              t("Skip ", "تخطّي ") + name(g),
            ) +
            btn(
              t("Send", "إرسال") + I("Send"),
              `handoff(${g.id})`,
              "cta sm",
              t("Send to ", "إرسال إلى ") + name(g),
            )
          : btn(
              t("Restore", "استرجاع"),
              `mark(${g.id},0)`,
              "plain",
              t("Restore ", "استرجاع ") + name(g),
            ) +
            btn(
              tab === 1 ? t("Resend", "إعادة") : I("Send"),
              `handoff(${g.id})`,
              "pill",
              (tab === 1
                ? t("Resend", "إعادة الإرسال")
                : t("Send", "إرسال")) +
                " " +
                name(g),
            )) +
      "</div>"
    );
  }, 76);
  const list = el("list");
  list.reveal = id => {
    const index = arr.findIndex(g => g.id === id);
    if (index < 0) return false;
    ensure?.(index);
    return true;
  };
  if (!arr.length) list.innerHTML = empty();
  alphabet(arr, ensure);
}
function empty() {
  if (page !== "contacts" && state.guests.length) {
    if (!members().length)
      return btn(
        t("Choose wedding guests", "اختيار الضيوف"),
        "chooseAudience(eid)",
        "cta",
      );
    if (page === "guests" && q) {
      const match = guestMatcher(q);
      const other = [0, 1, 2].filter(i => i !== tab && members().some(g =>
        stat(g) === i && (group === "" || g.group == group) && match(g)));
      const ids = new Set(ev().ids);
      const outside = state.guests.some(g => !ids.has(g.id) && match(g));
      return `<div class="stack emptySearch"><h3>${t("No matches in ", "لا توجد نتائج في ")}${statuses()[tab]}</h3>
        ${other.map(i => btn(t("Show in ", "عرض في ") + statuses()[i], `tab=${i};render()`, "outline")).join("")}
        ${outside ? btn(t("Find in contacts", "البحث في الأسماء"), "chooseAudience(eid,false,false,q)", "outline") : ""}
        ${btn(t("Clear search", "مسح البحث"), "q='';render()", "plain")}</div>`;
    }
    if (!tab) return doneView();
  }
  if (!state.guests.length)
    return `<div class="stack center" style="padding:32px 16px;text-align:center">
 <img class="emptyMark peopleArt" alt="" src="art/guests.svg"><h2>${t("Build your guest list", "أنشئ قائمة الضيوف")}</h2>
 <p>${t("Add a name here or import numbers from your phone.", "أضف اسمًا أو استورد الأرقام من هاتفك.")}</p>
 ${btn(I("UserPlus") + t("Add contact", "إضافة اسم"), "contactForm()", "cta")}
 ${btn(I("RefreshCw") + t("Sync contacts", "مزامنة الأسماء"), "syncInfo()", "outline")}
 ${btn(I("List") + t("Paste a list", "لصق قائمة"), "pasteList()", "outline")}</div>`;
  return `<div class="center stack" style="text-align:center;align-items:center;padding:32px 8px"><span class=emptyMark aria-hidden=true>${I("CheckCheck")}</span><h3>${q || group !== "" ? t("No matches", "لا توجد نتائج") : t("No guests here", "لا يوجد ضيوف هنا")}</h3>${q || group !== "" ? btn(t("Clear filters", "مسح الفلاتر"), "q='';group='';render()", "plain") : btn(t("Manage contacts", "إدارة الأسماء"), "go('contacts')", "plain")}</div>`;
}
function filterMenu() {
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
      btn(I("UsersRound") + t("Manage groups", "إدارة المجموعات"), "groupMenu()", "outline"),
  );
}
function contactForm(id) {
  let g = guest(id) || { en: "", group: 0 };
  sheet(
    id != null
      ? t("Edit contact", "تعديل الاسم")
      : t("Add contact", "إضافة اسم"),
    `<form class=stack onsubmit="saveContact(event,${id})" oninput="greetingExample()"><div id=issue role=alert></div>${input(t("Display name", "الاسم"), "cn", g.en, "text", "dir=auto required maxlength=55 autocapitalize=words autocomplete=off")}${arabicTools() ? input(t("Arabic name", "الاسم بالعربية"), "cnAr", g.arab, "text", "dir=rtl maxlength=55") : ""}${input(t("Greeting name", "اسم التحية"), "salute", g.salute, "text", "dir=auto maxlength=55 autocapitalize=words autocomplete=off")}${arabicTools() ? input(t("Arabic greeting name", "اسم التحية بالعربية"), "saluteAR", g.saluteAR, "text", "dir=rtl") : ""}<output id=greet></output>${input(t("Mobile number", "رقم الهاتف"), "cp", g.phone || "", "tel", "dir=ltr required")}${input(t("Second number (optional)", "رقم ثانٍ (اختياري)"), "ca", g.alt, "tel", "dir=ltr")}${select(t("Group", "المجموعة"), "cg", groupNames(), g.group, "newGroupField()")}<div id=cgNew hidden>${input(t("New group name", "اسم المجموعة الجديدة"), "ng", "", "text", "dir=auto maxlength=40 autocomplete=off")}</div>
<div class=between><small>${t("Guest icon", "صورة الضيف")}</small>${btn(t("View all", "عرض الكل"), "document.querySelector('.portraits').classList.toggle('all')", "plain")}</div>
<div class="portraits" role="group">
${[-1, ...Array.from({ length: 16 }, (_, i) => i)].map((i) => `<label><input type="radio" name="portrait" value="${i}" ${(g.avatar ?? -1) === i ? "checked" : ""} aria-label="${i === -1 ? t("Initials", "الأحرف الأولى") : portraitLabel(i)}">${i < 0 ? '<span class="av">' + I("UserRound") + "</span>" : face(i)}</label>`).join("")}</div><small>${t("Only your InviteAll copy will change.", "يُعدَّل الاسم داخل التطبيق فقط.")}</small><button class=cta>${t("Save contact", "حفظ الاسم")}</button>${id ? btn(t("Delete contact", "حذف الاسم"), `removePerson(${id},true)`, "danger") : ""}</form>`,
  );
  el("cg").add(new Option(t("New group…", "مجموعة جديدة…"), "new"));
  greetingExample();
}
function newGroupField() {
  el("cgNew").hidden = el("cg").value !== "new";
  if (!el("cgNew").hidden) el("ng").focus();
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
    return issue(
      !en
        ? t("Enter a display name.", "أدخل الاسم.")
        : t(
            "Check the number and include its country code.",
            "تحقق من الرقم وأضف مفتاح الدولة.",
          ),
      !en
        ? "cn"
        : !phone || phone.length < 8 || phone.length > 16
          ? "cp"
          : "ca",
    );
  if (
    phone === alt ||
    state.guests.some(
      (g) =>
        g.id !== id &&
        [g.phone, g.alt].some((v) => v && [phone, alt].includes(v)),
    )
  )
    return issue(
      t(
        "This number already belongs to a contact. Check both numbers.",
        "الرقم مستخدم بالفعل. تحقق من الرقمين.",
      ),
      phone === alt ||
        state.guests.some(
          (g) => g.id !== id && [g.phone, g.alt].includes(phone),
        )
        ? "cp"
        : "ca",
    );
  let chosen = +el("cg").value;
  if (el("cg").value === "new") {
    const label = el("ng").value.trim();
    if (!label) return issue(t("Enter a group name.", "أدخل اسم المجموعة."), "ng");
    chosen = sameGroup(label);
    if (chosen < 0) chosen = builtInGroups() + state.custom.push(label) - 1;
  }
  let pic = +document.querySelector("input[name=portrait]:checked").value;
  let o = {
    avatar: pic < 0 ? null : pic,
    id: id ?? state.next++,
    en,
    arab: el("cnAr")?.value.trim() ?? guest(id)?.arab,
    salute: el("salute").value.trim(),
    saluteAR: el("saluteAR")?.value.trim() ?? guest(id)?.saluteAR,
    phone,
    alt,
    edited: true,
    group: chosen,
  };
  const anchor = listPosition();
  if (id == null) {
    state.guests.push(o);
    if (page === "guests" || page === "quick") {
      ev().ids.push(o.id);
      tab = 0;
      q = group = "";
    }
  } else {
    const previous = guest(id);
    updateContactHistory(previous, o);
    Object.assign(previous, o);
  }
  closeSheet();
  render();
  restorePosition(id == null ? { id: o.id, offset: 12 } : anchor);
  toast(t("Contact saved", "تم حفظ الاسم"));
}
function guestMenu(id) {
  let g = guest(id);
  sheet(
    name(g),
    (g.alt
      ? row(
          "Phone",
          t("Preferred number", "الرقم المفضل"),
          chosenNumber(g),
          `pickNumber(${id})`,
        )
      : "") +
      (arabicTools() || language(g)
        ? row(
            "Languages",
            t("Invitation language", "لغة الدعوة"),
            language(g) ? "العربية" : "English",
            `pickLang(${id})`,
          )
        : "") +
      row(
        "MessageCircle",
        t("Preview or edit message", "معاينة الرسالة أو تعديلها"),
        "",
        `editOne(${id})`,
      ) +
      row(
        "UserRound",
        t("Edit contact", "تعديل الاسم"),
        g.phone,
        `contactForm(${id})`,
      ) +
      row(
        "Send",
        t("Send invitation", "إرسال الدعوة"),
        appNames[state.channel],
        `handoff(${id})`,
      ) +
      row(
        "Trash2",
        t("Remove from event", "إزالة من المناسبة"),
        "",
        `removePerson(${id},false)`,
      ),
  );
}
function mark(id, s, returned = false, day = localDay()) {
  clearToast();
  const [before, guestBefore] = interactions.readCounts();
  const animate = motion.snapshot(id);
  motion.tap(s === 1 ? "success" : "soft");
  let e = ev(),
    g = guest(id),
    old = e.status[id],
    scroll = el("list")?.scrollTop || 0;
  const anchor = listPosition();
  let nextAnchor = anchor;
  if (anchor?.id === id) {
    const visible = [...el("list").querySelectorAll("[data-guest]")];
    const following = visible[visible.findIndex(node => +node.dataset.guest === id) + 1];
    if (following) nextAnchor = { id: +following.dataset.guest, offset: anchor.offset };
  }
  historyList.push({ id, eid, old, scroll, anchor, ticket: returned ? countReturn(day) : null });
  if (historyList.length > 100) historyList.shift();
  e.status[id] = { s, at: Date.now() };
  resumeId = null;
  remember();
  if (page === "guests") {
    e.session.anchor = nextAnchor;
    if (!q && group === "" && tab === 0) {
      e.scroll = scroll;
      e.anchor = nextAnchor;
    }
  }
  render();
  restorePosition(nextAnchor, scroll);
  animate(s);
  const milestone = interactions.progress(e, before, guestBefore, s, false);
  toast(
    (milestone ? milestone + " · " : "") +
      t(
        firstName(name(g)) + " marked " + statuses()[s],
        firstName(name(g)) + " · " + statuses()[s],
      ),
    true,
  );
  if (returned) interactions.returned(g);
}
function undo() {
  let i = historyList.length - 1;
  while (i >= 0 && historyList[i].eid !== eid) i--;
  if (i < 0) return;
  let a = historyList.splice(i, 1)[0];
  const [before, guestBefore] = interactions.readCounts();
  const animate = motion.snapshot(a.id);
  motion.tap();
  refundReturn(a.ticket);
  ev().status[a.id] = a.old;
  if (page === "quick") resumeId = a.id;
  remember();
  if (page === "guests") Object.assign(ev().session, { anchor: a.anchor, scroll: a.scroll });
  clearToast();
  render();
  restorePosition(a.anchor, a.scroll);
  animate(0, true);
  interactions.progress(ev(), before, guestBefore, 0, true);
}
function finishHandoff(opened) {
  let a = pending;
  pending = null;
  if (!a) return;
  delete state.interrupted;
  if (!opened) {
    save();
    motion.tap("warning");
    failedOpen(a);
    return;
  }
  if (!guest(a.id) || !eventBy(a.eid)) return;
  if (eid !== a.eid || !["quick", "guests"].includes(page)) go("guests", a.eid);
  restorePosition(a.anchor, a.scroll);
  mark(a.id, 1, true, a.day);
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
      ...(state.country
        ? { defaultCountry: state.country }
        : { defaultCallingCode: state.code.slice(1) }),
      extract: false,
    });
    return p && p.isPossible() ? p.number : "";
  } catch {
    return "";
  }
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
      (state.planCode && canActivate()
        ? " " + t("Your plan stays on this phone.", "تبقى خطتك على هذا الهاتف.")
        : "") +
      "</p>" +
      space +
      btn(t("Delete everything", "حذف الكل"), "resetAll()", "danger"),
  );
}
function resetAll() {
  if (waiting) return;
  // Erasing guests must not cost someone the plan they paid for, and a code
  // they have not pasted yet still needs this ID.
  const { installId, planCode, revokedCodes } = state;
  replaceState(Object.assign(fresh(), installId ? { installId, planCode, revokedCodes } : {}));
  eid = 1;
  go("welcome");
}
// Swaps in other saved data and forgets everything tied to the old guests.
function replaceState(next) {
  state = next;
  suspendedContact = null;
  restorePlan();
  onUnlock = null;
  permissionDenied = false;
  bulkUndo = null;
  importPlan = null;
  selection = null;
  resumeId = null;
  draft = null;
  historyList = [];
  pending = null;
  q = "";
  tab = 0;
  group = "";
}
function templateMenu() {
  sheet(
    t("Templates", "القوالب"),
    "<div class=msg>" +
      esc(message()) +
      "</div>" +
      state.templates
        .map((m, i) => row("FileText", m.replace(/\s+/g, " ").slice(0, 70), "", `viewTemplate(${i})`))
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
function viewTemplate(i) {
  sheet(
    t("Template", "قالب"),
    `<div class=msg dir=auto>${esc(state.templates[i])}</div>${space}` +
      btn(t("Delete template", "حذف القالب"), `state.templates.splice(${i},1);save();templateMenu()`, "danger") +
      btn(t("Back", "رجوع"), "templateMenu()", "plain"),
  );
}
function settings() {
  return (
    primaryHeader() +
    `<main><h1>${t("Settings", "الإعدادات")}</h1>${space}<div class=box style="padding-block:0">${localeRows() + planRow() + row("MessageCircle", t("Send with", "الإرسال عبر"), appNames[state.channel], "channel()") + row("FileText", t("Message templates", "قوالب الرسائل"), String(1 + state.templates.length), "templateMenu()") + row("UsersRound", t("Groups", "المجموعات"), String(groupNames().length), "groupMenu()")}</div>${space}<div class=label>${t("Motion & touch", "الحركة واللمس")}</div><div class=box style="margin-top:8px;padding-block:0">${preferencesUI()}</div>${space}<div class=label>${t("Privacy & data", "الخصوصية والبيانات")}</div><div class=box style="margin-top:8px;padding-block:0">${row("Fingerprint", t("Device lock", "قفل الجهاز"), state.lock ? t("On", "مفعّل") : t("Off", "معطّل"), "requestLock()") + backup.rows() + row("ShieldCheck", t("Privacy policy","سياسة الخصوصية"), (window.webkit?.messageHandlers?.invite ? "Amnas Ahamed" : "More Good Things"), "privacyPolicy()") + row("Trash2", t("Delete all local data", "حذف جميع البيانات"), "", "resetAsk(true)") + row("CircleHelp", t("How sending works", "طريقة الإرسال"), "", "help()")}</div><p class=privacyNote>${I("ShieldCheck")} ${contactPrivacy()} ${t("Your guest list is encrypted.", "قائمة ضيوفك مشفّرة.")}</p></main>` +
    nav()
  );
}
function welcome() {
  const portraits = [0, 1, 4, 7, 3, 5, 8, 9]
    .map(i => `<span class="satellite">${face(i)}</span>`)
    .join("");
  return `<main>
    <div class="welcome orbit">
      <div class="welcomeBar">
        ${logo()}
        ${btn(I("Languages") + (ar ? "العربية" : "English"), "chooseLanguage()", "welcomeLocale", t("English, app language", "العربية، لغة التطبيق"))}
      </div>
      <div class="stationery">
        <img class="seal" src="art/envelope.svg" alt="">
        <div class="portraitRing" dir="ltr" aria-hidden="true">${portraits}</div>
      </div>
      <div class="welcomeCard">
        <h2>${t("Every guest deserves a <em>personal invitation.</em>", "لكل ضيف <em>دعوة خاصة</em>")}</h2>
        <p>${t("Organize your guest list and share your wedding invitation through WhatsApp.", "رتّب قائمة ضيوفك وشارك دعوة زفافك عبر واتساب.")}</p>
        ${btn(t("Get started", "ابدأ الآن") + arrow, "go('setup')", "cta")}
        ${btn(t("Restore a backup", "استعادة نسخة احتياطية"), "backup.choose()", "plain")}
      </div>
    </div>
  </main>`;
}
function setLang(n) {
  closeSheet();
  state.languageChosen = true;
  ar = !!n;
  motion.tap();
  render();
}
function render() {
  const previous = el("app").dataset.p;
  el("phone").classList.remove("searching");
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
    privacy,
  }[page]();
  if (el("list")) paintList();
  if (page === "form") preview();
  if (page === "guests" && !state.sentTip && members().length && !el("shade")) {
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
        directions() +
        btn(t("Got it", "حسنًا"), "closeSheet()", "cta"),
    );
  }
  motion.mount(previous);
  linkCover.pump();
  finishTransition();
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && el("shade")) {
    e.preventDefault();
    dismissSheet();
  }
  // Results update while typing, so Enter only needs to put the keyboard away.
  if (e.key === "Enter" && e.target.matches("input[type=search]") && !e.defaultPrevented) e.target.blur();
});
document.addEventListener("touchmove", (e) => {
  if (document.activeElement?.matches("input[type=search]") && e.target.closest("#list,#choices"))
    document.activeElement.blur();
}, { passive: true });
native("load");
