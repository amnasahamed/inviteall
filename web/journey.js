function matches(g, query) {
  const clean = (s) =>
    s
      .toLowerCase()
      .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) % 16))
      .replace(/[\s()+-]/g, "");
  return clean([g.en, g.arab, g.phone, g.alt].join(" ")).includes(clean(query));
}
function queue(e, which, phrase, filter) {
  return members(e)
    .filter(
      (g) =>
        stat(g, e) === which &&
        (filter === "" || g.group == filter) &&
        matches(g, phrase),
    )
    .sort((a, b) =>
      which
        ? e.status[b.id].at - e.status[a.id].at
        : name(a).localeCompare(name(b), ar ? "ar" : "en"),
    );
}
function listData() {
  if (page === "contacts")
    return state.guests
      .filter((g) => (group === "" || g.group == group) && matches(g, q))
      .sort((a, b) => name(a).localeCompare(name(b), ar ? "ar" : "en"));
  const arr = queue(ev(), tab, q, group);
  if (page === "quick" && resumeId) {
    const index = arr.findIndex((g) => g.id === resumeId);
    if (index > 0) arr.unshift(arr.splice(index, 1)[0]);
  }
  return arr;
}
let resumeId;
function remember() {
  if (blocked || !["guests", "quick"].includes(page) || !ev()) return;
  const list = el("list");
  const current = page === "quick" ? listData()[0]?.id : undefined;
  ev().session = { page, q, group, tab, current, scroll: list?.scrollTop || 0 };
  state.active = eid;
}
function resume(id) {
  let e = eventBy(id),
    s = e.session;
  go("guests", id);
  if (!s) return;
  q = s.q;
  group = s.group;
  tab = s.tab;
  resumeId = s.current;
  page = s.page;
  render();
  if (el("list")) el("list").scrollTop = s.scroll;
}
function openTab(id, n) {
  go("guests", id);
  group = "";
  changeTab(n);
}
function audienceLabel(filter, phrase) {
  return (
    [
      filter === "" ? "" : groupNames()[filter],
      phrase ? "“" + phrase + "”" : "",
    ]
      .filter(Boolean)
      .join(" · ") || t("All guests", "كل الضيوف")
  );
}
function reviewed(e, summary = false) {
  const [pending, sent, skipped] = count(e),
    total = pending + sent + skipped;
  return (
    `<div class=between><b>${t("Reviewed", "تمت المراجعة")}</b>${summary?btn(planLabel(),"showPlan()","dailyLabel"):""}<b><bdi dir=ltr><span class=reviewNumber data-value="${sent + skipped}">${sent + skipped}</span> / ${total}</bdi></b></div><div class=track><div style="width:${(100 * sent) / (total || 1)}%"></div><div style="width:${(100 * skipped) / (total || 1)}%"></div></div>` +
    (summary
      ? `<small class=legend>${statuses()[1]} ${sent}　·　${statuses()[2]} ${skipped}</small>`
      : "<div class=row>" +
        [1, 0, 2]
          .map((i) =>
            btn(
              `<span class=num>${[pending, sent, skipped][i]}</span><small>${statuses()[i]}</small>`,
              `openTab(${e.id},${i})`,
              "stat",
            ),
          )
          .join("") +
        "</div>")
  );
}
function dashboard(e) {
  const s = e.session;
  const left = s ? queue(e, 0, s.q, s.group).length : count(e)[0];
  let label = left
    ? (s
        ? t("Continue", "متابعة") + " · " + audienceLabel(s.group, s.q)
        : t("Start sending", "بدء الإرسال")) +
      " · " +
      left
    : t("Guest list", "قائمة الضيوف");
  if (s?.tab) label = t("Continue", "متابعة") + " · " + statuses()[s.tab];
  return `<div class="box wedding"><button class=coverButton onclick="previewLetter(${e.id})">${paper(e)}</button>${circle("Ellipsis", `eventMenu(${e.id})`, t("Event options", "خيارات المناسبة"))}${archive ? "" : people(e)}<div class=pad>${reviewed(e)}${space}${archive ? btn(t("Restore event", "استعادة المناسبة"), `archiveEvent(${e.id})`, "cta") : btn(esc(label) + arrow, `resume(${e.id})`, "cta") + `<div class=between>${btn(t("Edit guests", "تعديل الضيوف"), `chooseAudience(${e.id})`, "plain")}${s ? btn(t("From top", "من البداية"), `delete eventBy(${e.id}).session;eventBy(${e.id}).scroll=0;openTab(${e.id},0)`, "plain") : ""}</div>`}</div></div>`;
}
function startQueue() {
  if (!q && !tab) return go("quick");
  const n = queue(ev(), 0, q, group).length;
  sheet(
    t("Quick Send", "الإرسال السريع"),
    `<p>${esc(audienceLabel(group, q))}</p>` +
      (n
        ? btn(
            t("Review matches", "مراجعة المطابقين") + " · " + n,
            "go('quick')",
            "cta",
          )
        : "") +
      btn(
        t("All pending", "كل المنتظرين") + " · " + count()[0],
        "q='';group='';go('quick')",
        "outline",
      ),
  );
}
function doneView() {
  const [left, sent, skipped] = count();
  const scoped = group !== "" || q;
  const next = !q && queue(ev(), 0, "", "").find((g) => g.group !== group);
  return `<div class="stack center finished">${!left ? '<img class=reviewed src="art/icon.png" alt="">' : I("Heart")}<h2>${!left ? t("Guest list reviewed", "اكتملت مراجعة القائمة") : esc(audienceLabel(group, q)) + " · " + (!q && members().some((g) => g.group == group) ? t("Group reviewed", "تمت مراجعة المجموعة") : t("No pending guests", "لا يوجد ضيوف بانتظار المراجعة"))}</h2><p>${statuses()[1]} ${sent} · ${statuses()[2]} ${skipped}</p>
 ${scoped && next ? btn(t("Next group", "المجموعة التالية") + " · " + esc(groupNames()[next.group]), `q='';group=${next.group};render()`, "cta") : ""}
 ${scoped ? btn(t("Clear filters", "مسح الفلاتر"), "q='';group='';render()", "outline") : ""}
 ${skipped ? btn(t("Review skipped", "مراجعة المتخطّين"), "openTab(eid,2)", "outline") : ""}${sent ? btn(t("View sent", "عرض المرسلة"), "openTab(eid,1)", "plain") : ""}</div>`;
}
function directions() {
  return `<div class=guides dir=ltr><span>← ${t("Skip", "تخطّي")}</span><span>${t("Open WhatsApp", "فتح واتساب")} →</span></div>`;
}
function quick() {
  let e = ev(),
    arr = listData(),
    g = arr[0];
  const top = header(
    t("Quick Send", "الإرسال السريع"),
    "go('guests')",
    circle("SlidersHorizontal", "quickFilters()", t("Filters", "الفلاتر")),
  );
  const info = `<div class=context><b dir=auto>${esc(name(e))}</b> · ${esc(audienceLabel(group, q))} · <span class=queueNumber data-value="${arr.length}">${arr.length}</span> ${t("left", "متبقٍ")}</div>`;
  let card = "";
  if (g) {
    const lang = language(g),
      r = formatted(g);
    card = `<div class=deck id=swipe><div class="noteCard theme${e.theme || 0}">
 <div class=row>${av(g)}<div class=grow><b dir=auto>${esc(name(g))}</b><small dir=ltr>${esc(chosenNumber(g))}</small></div>${circle("Pencil", `editOne(${g.id})`, t("Edit message", "تعديل الرسالة"))}</div>
 <div class=fold><span>${monogram(e)}</span><i aria-hidden=true>♥</i></div>
 <div class=msg dir="${lang ? "rtl" : "ltr"}"><div class=excerpt>${showText(r.errors[0] || r.text)}</div></div>
 ${btn(t("Read full message", "قراءة الرسالة كاملة"), `expandLetter(${g.id})`, "plain")}
 <div class=between><span class=pill>${I("Heart")} ${esc(groupNames()[g.group])}</span>${arabicTools() || lang ? btn(lang ? "العربية" : "English", `pickLang(${g.id})`, "plain") : ""}</div></div></div>${directions()}`;
  }
  return (
    top +
    `<main>${info}${reviewed(e, true)}${card || empty()}</main><div class=foot>${g ? btn(I("Send") + t("Send via ", "إرسال عبر ") + appNames[state.channel], `handoff(${g.id})`, "cta") : ""}<div class=between>${g ? btn(I("SkipForward") + t("Skip", "تخطّي"), `mark(${g.id},2)`, "plain") : ""}${btn(I("List") + t("Guest list", "قائمة الضيوف"), "go('guests')", "plain")}</div></div>`
  );
}
function expandLetter(id) {
  const g = guest(id);
  sheet(
    name(g),
    `<div class=reading>${messageView(personal(g), language(g))}</div>` +
      btn(t("Edit message", "تعديل الرسالة"), `editOne(${id})`, "outline"),
  );
}
function pickLang(id) {
  const g = guest(id);
  sheet(
    t("Guest language", "لغة الضيف"),
    ["English", "العربية"]
      .map((label, l) =>
        row(
          "Languages",
          label,
          formatted(g, ev(), l).errors[0] || "",
          `(ev().languages??={})[${id}]=${l};closeSheet();render();if(!personal(guest(${id}))||formatted(guest(${id})).errors.length)editOne(${id})`,
          language(g) === l ? I("Check") : "",
        ),
      )
      .join(""),
  );
}
function editOne(id) {
  const e = ev(),
    g = guest(id),
    lang = language(g),
    fresh = compose(g, e, lang, baseLetter(e, lang)),
    stale = e.stale?.[id + "-" + lang];
  sheet(
    name(g),
    (arabicTools() || lang
      ? btn(lang ? "العربية" : "English", `pickLang(${id})`, "pill")
      : "") +
      (stale
        ? `<p class=warn>${t("Event details changed. Compare before sending.", "تغيرت بيانات المناسبة. قارن قبل الإرسال.")}</p>${messageView(fresh.text, lang)}`
        : "") +
      field(
        t("For this guest only", "لهذا الضيف فقط"),
        "one",
        baseLetter(e, lang) || e.personal?.[id]?.[lang] ? personal(g) : "",
        `dir="${lang ? "rtl" : "ltr"}" oninput="previewOne(${id})"`,
      ) +
      "<div id=issue role=alert></div><div id=onePreview></div>" +
      btn(t("Save message", "حفظ الرسالة"), `saveOne(${id})`, "cta") +
      btn(
        t("Use current event message", "استخدام رسالة المناسبة الحالية"),
        `saveOne(${id},true)`,
        "plain",
      ),
  );
  previewOne(id);
}
function previewOne(id) {
  const g = guest(id),
    lang = language(g),
    r = compose(g, ev(), lang, el("one").value);
  el("issue").textContent = r.errors.join(" ");
  el("onePreview").innerHTML = messageView(r.text, lang, true);
}
function saveOne(id, reset = false) {
  const g = guest(id),
    e = ev(),
    l = language(g),
    text = reset ? baseLetter(e, l) : el("one").value.trim(),
    r = compose(g, e, l, text);
  if (r.errors.length) return issue(r.errors.join(" "));
  e.personal ??= {};
  e.personal[id] ??= {};
  if (reset) delete e.personal[id][l];
  else e.personal[id][l] = text;
  if (e.stale) delete e.stale[id + "-" + l];
  closeSheet();
  render();
}
function chosenNumber(g) {
  return ev()?.numbers?.[g.id] === g.alt && g.alt ? g.alt : g.phone;
}
function pickNumber(id, send = false) {
  const g = guest(id);
  sheet(
    t("Choose number", "اختر رقمًا"),
    [g.phone, g.alt]
      .map((v, i) =>
        row(
          "Phone",
          (i ? t("Second", "الثاني") : t("Primary", "الأساسي")) +
            " · " +
            v.slice(-4),
          v,
          `setNumber(${id},${i},${send})`,
        ),
      )
      .join("") +
      `<label class=check><input type=checkbox id=remember>${t("Remember for this event", "تذكّر لهذه المناسبة")}</label>`,
  );
}
function setNumber(id, index, send) {
  const e = ev(),
    g = guest(id);
  e.numbers ??= {};
  if (el("remember").checked || !send) e.numbers[id] = index ? g.alt : g.phone;
  closeSheet();
  save();
  if (send) handoff(id, index, true);
  else render();
}
function handoff(id, alt, confirmed = false) {
  if (pending || blocked || !ev()?.ids.includes(id)) return;
  if (state.interrupted) return recover();
  if(!lifetime() && !remaining()) return showPlan();
  const g = guest(id),
    e = ev(),
    l = language(g),
    r = formatted(g);
  clearToast();
  if (r.errors.length || e.stale?.[id + "-" + l]) return editOne(id);
  if (stat(g) === 1 && !confirmed)
    return sheet(
      t("Send again?", "إعادة الإرسال؟"),
      `<p>${esc(name(g))} · ${new Date(e.status[id].at).toLocaleString(ar ? "ar" : "en-GB")}</p>` +
        btn(
          t("Resend", "إعادة الإرسال"),
          `handoff(${id},undefined,true)`,
          "cta",
        ),
    );
  if (g.alt && alt == null && ![g.phone, g.alt].includes(e.numbers?.[id]))
    return pickNumber(id, true);
  closeSheet();
  const number = alt == null ? chosenNumber(g) : alt ? g.alt : g.phone;
  pending = {
    day: localDay(),
    id,
    eid,
    scroll: el("list")?.scrollTop || 0,
    alt: +(number === g.alt),
  };
  state.interrupted = { ...pending };
  remember();
  save();
  native("open", {
    business: !!state.channel,
    number: number.slice(1),
    text: r.text,
  });
}
function failedOpen(a) {
  const g = guest(a.id);
  sheet(
    t("Could not open ", "تعذّر فتح ") + appNames[state.channel],
    `<p>${t("Guest status unchanged.", "لم تتغيّر حالة الضيف.")}</p>` +
      btn(t("Retry", "حاول مجددًا"), `handoff(${a.id},${a.alt},true)`, "cta") +
      btn(
        appNames[1 - state.channel],
        `state.channel=1-state.channel;handoff(${a.id},${a.alt},true)`,
        "outline",
      ) +
      btn(
        t("Copy message", "نسخ الرسالة"),
        `native('copy',{text:personal(guest(${a.id}))});closeSheet()`,
        "plain",
      ),
  );
}
function recover() {
  const a = state.interrupted;
  if (!a || blocked || pending) return;
  const e = eventBy(a.eid),
    g = guest(a.id);
  if (!e || !g) {
    delete state.interrupted;
    save();
    return;
  }
  sheet(
    name(g),
    `<p>${esc(name(e))} · ${t("Did you send the invitation before leaving?", "هل أرسلت الدعوة قبل المغادرة؟")}</p>` +
      btn(t("Mark sent", "وضع علامة مرسلة"), "resolveReturn(1)", "cta") +
      btn(
        t("Return to pending", "إعادة للانتظار"),
        "resolveReturn(0)",
        "outline",
      ) +
      btn(
        t("Keep previous status", "إبقاء الحالة السابقة"),
        "delete state.interrupted;save();closeSheet()",
        "plain",
      ),
  );
}
function resolveReturn(s) {
  const a = state.interrupted;
  delete state.interrupted;
  go("guests", a.eid);
  mark(a.id, s, s===1, a.day);
}
