// One formatter for preview, individual overrides, and the native WhatsApp draft.
function localName(g, lang) {
  return (lang && g.arab) || g.en || g.name || g.arab || "";
}
// Words that lead into a name but are not one. "Dr." alone is no greeting, and
// neither is "Abdul" or "عبد", which are only the first half of a name.
const titles = new Set(
  ("mr mrs ms miss mx dr prof professor sir madam eng engr er adv capt captain rev fr pastor " +
    "haji hajji hajja sheikh shaikh sheikha shaikha uncle aunt aunty auntie " +
    "abu umm um abd abdul abdel " +
    "دكتور دكتورة الدكتور الدكتورة السيد السيدة الأستاذ الأستاذة أستاذ أستاذة " +
    "المهندس المهندسة مهندس مهندسة الشيخ الشيخة شيخ شيخة الحاج الحاجة حاج حاجة " +
    "عبد أبو ابو أم ام العم العمة الخال الخالة").split(" "),
);
const isTitle = (word) => {
  const bare = word.replace(/\./g, "").toLowerCase();
  // One letter is an initial, or an Arabic title such as د.
  return Array.from(bare).length < 2 || titles.has(bare);
};
// "Dr. Ahmed Khan" → "Dr. Ahmed", "Ahmed Khan & Sara" → "Ahmed & Sara".
function firstName(full) {
  const parts = full.trim().split(/(\s*&\s*|\s+(?:and|\+|و)\s+)/i);
  let result = "";
  for (let i = 0; i < parts.length; i += 2) {
    const words = parts[i].split(/\s+/).filter(Boolean),
      at = words.findIndex((word) => !isTitle(word));
    // "Mr & Mrs John Thomas" shares one name, so keep all of it.
    if (at < 0) return full.trim();
    result += (i ? parts[i - 1] : "") + words.slice(0, at + 1).join(" ");
  }
  return result;
}
function letterDate(d, lang) {
  return d
    ? new Date(d + "T12:00:00").toLocaleDateString(lang ? "ar-AE" : "en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";
}
function values(g, e, lang) {
  const full = localName(g, lang);
  return {
    name: full,
    first_name: (lang ? g.saluteAR : g.salute) || firstName(full),
    event: localName(e, lang),
    date: letterDate(e.date, lang),
    link: e.url,
  };
}
function validInviteLink(text) {
  if (!/^https?:\/\/[^\s/]/i.test(text) || /\s/.test(text)) return false;
  try {
    const url = new URL(text);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}
function includesInviteLink(text, link) {
  // Ignore surrounding prose punctuation, but keep paths, queries and fragments distinct.
  const links = text.match(/https?:\/\/[^\s<>"“”]+/gi) || [];
  return links.some(url => url.startsWith(link) && /^[.,!;:،؛。…)\]}'’]*$/.test(url.slice(link.length)));
}
function compose(g, e, lang, raw) {
  let text = (raw || "").trim();
  if (!e.date)
    text = text.replace(/ on \{date\}/g, "").replace(/ يوم \{date\}/g, "");
  const vals = values(g, e, lang);
  const errors = [];
  if (!text)
    errors.push(
      t("Write a message in this language.", "اكتب الرسالة بهذه اللغة."),
    );
  if (!validInviteLink(e.url))
    errors.push(t("Add a valid invitation link.", "أضف رابطًا صالحًا."));
  if (!e.date && text.includes("{date}"))
    errors.push(
      t(
        "Choose a date or remove the date field.",
        "اختر التاريخ أو احذف حقله.",
      ),
    );
  if (text && !text.includes("{link}") && e.url && !includesInviteLink(text, e.url))
    text += "\n\n{link}";
  text = text.replace(
    /\{(name|first_name|date|event|link)\}/g,
    (_, key) => vals[key],
  );
  if (/\{[^{}]*\}/.test(text))
    errors.push(t("Replace unresolved fields.", "استبدل الحقول غير المكتملة."));
  return { text, errors };
}
function language(g, e = ev()) {
  return +(e.languages?.[g.id] ?? e.lang ?? 0);
}
function baseLetter(e, lang) {
  return (lang ? e.msgAR : e.msg) || "";
}
function formatted(g, e = ev(), lang = language(g, e)) {
  return compose(g, e, lang, e.personal?.[g.id]?.[lang] ?? baseLetter(e, lang));
}
function personal(g) {
  return formatted(g).text;
}
function messageView(text, lang, chat = false) {
  return `<div class="msg ${chat ? "bubble" : ""}" dir="${lang ? "rtl" : "ltr"}">${showText(text)}</div>`;
}
function previewLetter(id) {
  let e = eventBy(id),
    g = members(e)[0] || samples[0],
    lang = language(g, e);
  sheet(
    name(e),
    paper(e) +
      messageView(formatted(g, e, lang).text, lang) +
      btn(t("Edit invitation", "تعديل الدعوة"), `eventForm(${id})`, "cta"),
  );
}
const samples = [
  { en: "Sara", arab: "سارة" },
  { en: "Abdullah Al Mansoori", arab: "عبد الله المنصوري" },
];
const themes = () => [
  t("Blush", "وردي"),
  t("Ivory", "عاجي"),
  t("Plum", "برقوقي"),
];
function monogram(e) {
  const parts = name(e).split(/\s+(?:&|and|و)\s+|\s*♡\s*/i);
  return esc(
    (parts.length > 1 ? parts : name(e).split(/\s+/))
      .slice(0, 2)
      .map((p) => Array.from(p)[0])
      .join(" · ")
      .toUpperCase(),
  );
}
function paper(e) {
  const url = linkCover.publicUrl(e.url);
  const photo = e.photo || (url && e.linkCover?.url === url && e.linkCover.src);
  return `<div class="station theme${e.theme || 0} ${photo ? "picture" : ""}" ${url && !e.photo ? `data-link-cover="${esc(url)}"` : ""} style="--pos:${e.photo ? e.pos ?? 50 : 50}%">${photo ? `<img alt="" src="${esc(photo)}">` : ""}<span class=monogram>${monogram(e) || "♡"}</span><h2 dir=auto>${esc(name(e) || t("Your wedding", "زفافكما"))}</h2><small>${date(e.date) || types()[e.type]}</small></div>`;
}
// What the user can change in the editor. Filled in when it opens.
let untouched;
const editable = (d) => JSON.stringify([d.name, d.arab || "", d.date || "", d.url || "", +d.type, +(d.pos ?? 50),
  d.theme || 0, d.lang, d.msg || "", d.msgAR || "", d.photo || ""]);
let stage = 0,
  editLang = 0,
  sampleIndex = 0,
  chatPreview = false,
  saveDelay;
function eventForm(id, restore = false) {
  if (!restore && state.work)
    return sheet(
      t("Unfinished invitation", "دعوة غير مكتملة"),
      btn(t("Resume draft", "متابعة المسودة"), "eventForm(null,true)", "cta") +
        btn(
          t("Discard draft", "حذف المسودة"),
          `delete state.work;eventForm(${id || "null"})`,
          "danger",
        ),
    );
  backPage = page;
  draft = restore
    ? state.work
    : id
      ? JSON.parse(JSON.stringify(eventBy(id)))
      : {
          name: "",
          arab: "",
          type: 0,
          date: "",
          url: "",
          status: {},
          lang: +ar,
          msg: ar ? "" : message(),
          msgAR: ar ? message() : "",
          theme: 0,
        };
  editLang =
    arabicTools() || draft.lang ? (draft.editLang ?? draft.lang ?? +ar) : 0;
  stage = draft.stage || 0;
  sampleIndex = 0;
  chatPreview = false;
  untouched = restore ? null : editable(draft);
  go("form");
}
function keepDraft() {
  if (page !== "form" || !draft || !el("evForm")) return;
  if (!stage)
    Object.assign(draft, {
      name: el("en").value.trim(),
      arab: el("arabName")?.value.trim() ?? draft.arab,
      date: el("date").value,
      url: el("url").value.trim(),
      type: +el("type").value,
      pos: +el("pos").value,
    });
  else draft[editLang ? "msgAR" : "msg"] = el("text").value;
  state.work = draft;
  draft.stage = stage;
  draft.editLang = editLang;
  clearTimeout(saveDelay);
  saveDelay = setTimeout(save, 300);
}
function leaveEditor() {
  keepDraft();
  if (editable(draft) === untouched) return exitEditor(true);
  save();
  sheet(
    t("Leave the editor?", "مغادرة المحرر؟"),
    btn(t("Keep draft", "احتفظ بالمسودة"), "exitEditor(false)", "cta") +
      btn(
        t("Discard changes", "تجاهل التعديلات"),
        "exitEditor(true)",
        "danger",
      ),
  );
}
function exitEditor(discard) {
  if (discard) delete state.work;
  draft = null;
  go(backPage || "home");
}
function changeStage(n) {
  keepDraft();
  if (n) {
    if (!draft.name)
      return issue(t("Enter an event name.", "أدخل اسم المناسبة."), "en");
    if (/^[\w-]+(?:\.[\w-]+)+(?:[/?#]|$)/i.test(draft.url)) {
      draft.url = "https://" + draft.url;
      el("url").value = draft.url;
    }
    if (!validInviteLink(draft.url))
      return issue(t("Enter a valid invitation link.", "أدخل رابط دعوة صالحًا."), "url");
  }
  stage = n;
  draft.stage = n;
  render();
  interactions.editorStep(n ? 1 : -1);
}
function setEditLang(n) {
  keepDraft();
  editLang = n;
  draft.editLang = n;
  render();
  interactions.editorStep(n ? 1 : -1);
}
function form() {
  const d = draft;
  ownText = null;
  let labels = [
    t("Full name", "الاسم الكامل"),
    t("Greeting name", "اسم التحية"),
    t("Event", "المناسبة"),
    t("Date", "التاريخ"),
    t("Link", "الرابط"),
  ];
  const details = `<div id=paper>${paper(d)}</div> ${input(t("Event name", "اسم المناسبة"), "en", d.name, "text", 'dir=auto required autocapitalize=words autocomplete=off maxlength=65 placeholder="Amna & Omar"')}
 ${input(t("Invitation link", "رابط الدعوة"), "url", d.url, "text", 'onpaste="setTimeout(linkCover.pump,0)" onchange="keepDraft();linkCover.pump()" dir=ltr required inputmode=url autocapitalize=none autocorrect=off spellcheck=false placeholder="https://…"')}
 ${arabicTools() ? input(t("Arabic name (optional)", "الاسم بالعربية (اختياري)"), "arabName", d.arab, "text", "dir=rtl maxlength=65") : ""}
 ${select(t("Occasion", "المناسبة"), "type", types(), d.type)}
 ${input(t("Date (optional)", "التاريخ (اختياري)"), "date", d.date, "date")}
<div class=themes>${themes()
    .map((c, i) =>
      btn(
        c,
        `draft.theme=${i};keepDraft();render()`,
        `theme${i} ${i === d.theme ? "chosen" : ""}`,
      ),
    )
    .join("")}</div>
 <div class=between>${btn(I("Image") + t("Cover photo", "صورة الغلاف"), "choosePhoto()", "soft")}<input hidden style="display:none" id=photoInput type=file accept="image/*" onchange="pickPhoto(this)">${d.photo ? btn(t("Remove", "إزالة"), "delete draft.photo;keepDraft();render()", "plain") : ""}</div>
 <label ${d.photo ? "" : "hidden"}>${t("Position cover", "موضع الصورة")}<input type=range id=pos value="${d.pos ?? 50}"></label>
`;
  const letter = stage
    ? `<div class="letterHeading theme${d.theme || 0}"><span class=monogram>${monogram(d)}</span>${esc(name(d))}</div>${
        arabicTools() || d.lang || editLang
          ? `<div class=label>${t("Edit language", "لغة التحرير")}</div>
 ${tabs(["English", "العربية"], editLang, "setEditLang")}
 ${select(t("Default guest language", "لغة الدعوة الافتراضية"), "deliveryLang", ["English", "العربية"], d.lang, "draft.lang=+this.value;preview(true)")}
`
          : ""
      } ${select(t("Template", "قالب"), "temp", [t("Current draft", "المسودة"), t("Simple greeting", "تحية بسيطة"), ...state.templates], 0, "applyTemplate()")}
 ${field(t("Invitation message", "رسالة الدعوة"), "text", baseLetter(d, editLang), `dir="${editLang ? "rtl" : "ltr"}" onclick="inspectField()" oninput="ownMessage()"`)}
 <div class=chips>${Object.keys(values(samples[0], d, editLang))
   .map((p, i) => btn(labels[i], `insertTag('${p}')`))
   .join("")}</div>
 <output aria-live=polite id=chipValue></output><div class=between>${btn(I("Plus") + t("Save template", "حفظ القالب"), "storeTemplate()", "plain")}${btn(t("No names", "بدون أسماء"), "dropNames()", "plain")}</div>
 <div class=between><b>${t("Preview", "معاينة")}</b>${btn(chatPreview ? t("Stationery", "البطاقة") : t("Chat view", "المحادثة"), "chatPreview=!chatPreview;preview();this.textContent=chatPreview?t('Stationery','البطاقة'):t('Chat view','المحادثة')", "pill")}</div>
 ${row("UsersRound", t("Preview as", "معاينة باسم"), localName(sampleGuest(), editLang), "chooseSample()")}
 <div id=preview></div>`
    : details;
  return (
    header(
      (stage ? "2 / 2  " : "1 / 2  ") +
        (stage ? t("Message", "الرسالة") : t("Invitation", "الدعوة")),
      stage ? "changeStage(0)" : "leaveEditor()",
      circle("X", "leaveEditor()", t("Close", "إغلاق")),
    ) +
    `<main><form id=evForm class=stack onsubmit="event.preventDefault();${stage ? "saveEvent()" : "changeStage(1)"}" oninput="preview(true)">${letter}<div id=issue role=alert></div></form></main><div class=foot><button form=evForm class=cta type=submit>${stage ? t("Save event", "حفظ المناسبة") : t("Next · Message", "التالي · الرسالة")}</button></div>`
  );
}
function sampleGuest() {
  return samples[sampleIndex] || state.guests[sampleIndex - samples.length] || samples[0];
}
function chooseSample() {
  sheet(t("Preview as", "معاينة باسم"),
    input(t("Name or number", "الاسم أو الرقم"), "sampleQuery", "", "search", 'oninput="paintSamples()"') +
    '<div id=choices></div>');
  paintSamples();
}
function paintSamples() {
  const match = guestMatcher(el("sampleQuery").value);
  const options = [...samples, ...state.guests]
    .map((g, index) => ({g, index})).filter(({g}) => match(g));
  renderBlocks(el("choices"), options, ({g, index}) =>
    row("UserRound", localName(g, editLang), g.phone || t("Sample guest", "ضيف تجريبي"),
      `sampleIndex=${index};closeSheet();render();el('preview').scrollIntoView({block:'nearest'})`,
      index === sampleIndex ? I("Check") : ""), 69);
  if (!options.length) el("choices").textContent = t("No matches", "لا توجد نتائج");
}
function preview(changed = false) {
  // A cover photo can arrive after the form was locked or closed.
  if (!el("evForm")) return;
  if (changed) keepDraft();
  if (!stage) {
    el("paper").innerHTML = paper(draft);
    if (changed) interactions.updatedPreview(el("paper"));
    return;
  }
  const g = sampleGuest(),
    r = compose(g, draft, editLang, el("text").value);
  const fields = values(g, draft, editLang);
  document.querySelectorAll("#evForm .chips button").forEach((node, i) => {
    node.setAttribute("aria-description", Object.values(fields)[i]);
  });
  el("preview").innerHTML =
    (chatPreview ? "" : paper(draft)) +
    messageView(r.text, editLang, chatPreview);
  interactions.updatedPreview(el("preview"));
  el("issue").textContent =
    r.errors.join(" ") ||
    (arabicTools() && !baseLetter(draft, 1 - editLang)
      ? t("Only one language is ready.", "تتوفر لغة واحدة فقط.")
      : "");
}
function insertTag(p) {
  const node = el("text");
  node.setRangeText(
    "{" + p + "}",
    node.selectionStart,
    node.selectionEnd,
    "end",
  );
  node.focus();
  el("chipValue").textContent =
    values(sampleGuest(), draft, editLang)[p] ||
    t("Choose a date", "اختر التاريخ");
  preview(true);
}
// Removes the name fields and the greeting that would be left pointing at nobody.
function dropNames() {
  el("text").value = el("text").value
    .replace(/ ?\{(first_name|name)\}/g, "")
    .replace(/^\s*(Dear|Hi|Hello|Hey|أهلًا|أهلا|مرحبًا|مرحبا|عزيزي|عزيزتي)\s*[,،!]?[ \t]*\n*/i, "")
    .replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  ownMessage();
  preview(true);
}
// The message to return to after trying a template. Typing makes a template their own.
let ownText = null;
function ownMessage() {
  ownText = null;
  el("temp").value = 0;
}
function applyTemplate() {
  const n = +el("temp").value;
  if (ownText == null) ownText = baseLetter(draft, editLang);
  const own = ownText;
  if (n === 0) ownText = null;
  el("text").value =
    n === 0
      ? own
      : n === 1
        ? editLang
          ? "أهلًا {name}، يسعدنا حضورك {event} ♥\n{link}"
          : "Hi {name}, please join us for {event} ♥\n{link}"
        : state.templates[n - 2];
  preview(true);
}
function saveEvent() {
  keepDraft();
  const d = draft,
    existing = eventBy(d.id);
  for (const lang of [d.lang, 1 - d.lang]) {
    let raw = baseLetter(d, lang);
    if (lang !== d.lang && !raw.trim()) continue;
    const r = compose(samples[0], d, lang, raw);
    if (r.errors.length) {
      if (editLang !== lang) setEditLang(lang);
      return issue(r.errors.join(" "));
    }
  }
  // A saved draft must never roll back guest activity since the editor was opened.
  if (existing)
    for (const key of [
      "status",
      "personal",
      "stale",
      "session",
      "ids",
      "languages",
      "numbers",
      "scroll",
      "anchor",
      "milestones",
      "arch",
    ])
      d[key] = existing[key];
  if (
    existing &&
    (existing.url !== d.url ||
      existing.date !== d.date ||
      existing.name !== d.name ||
      existing.arab !== d.arab)
  ) {
    if (d.stale == null) d.stale = {};
    for (const [id, letters] of Object.entries(d.personal || {}))
      for (const l of Object.keys(letters))
        if (letters[l]) d.stale[id + "-" + l] = true;
  }
  if (d.linkCover && d.linkCover.url !== linkCover.publicUrl(d.url)) d.linkCover = null;
  delete d.stage;
  delete d.editLang;
  delete state.work;
  draft = null;
  motion.tap("success");
  if (existing) {
    Object.assign(existing, d);
    go(backPage);
    toast(t("Event saved", "تم الحفظ"));
    return;
  }
  d.id = Date.now();
  d.ids = [];
  state.events.unshift(d);
  go("guests", d.id);
  if (state.guests.length) chooseAudience(d.id, true);
}

function inspectField() {
  const node = el("text");
  for (const m of node.value.matchAll(
    /\{(name|first_name|event|date|link)\}/g,
  )) {
    if (
      node.selectionStart >= m.index &&
      node.selectionStart <= m.index + m[0].length
    ) {
      el("chipValue").textContent =
        values(sampleGuest(), draft, editLang)[
          m[1]
        ] || t("Choose a date", "اختر التاريخ");
      return;
    }
  }
  el("chipValue").textContent = "";
}
