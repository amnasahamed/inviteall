function members(e = ev()) {
  if (!e) return [];
  if (!e.ids) return state.guests;
  const allowed = new Set(e.ids);
  return state.guests.filter((g) => allowed.has(g.id));
}
function migrate() {
  // Old versions only saved a dialling prefix. Never guess a region for shared codes.
  if (state.country === undefined) {
    const matches = libphonenumber
      .getCountries()
      .filter((c) => callingCode(c) === state.code);
    state.country = state.onboarded && matches.length === 1 ? matches[0] : "";
    if (!state.onboarded) state.code = "";
  }

  const contacts = new Map(state.guests.map(g => [g.id, g]));
  for (const e of state.events) {
    for (const [id, number] of Object.entries(e.numbers || {})) {
      const g = contacts.get(+id);
      if (!g || (number !== g.phone && number !== g.alt)) delete e.numbers[id];
    }
    if (e.ids == null) e.ids = state.guests.map((g) => g.id);
    if (e.lang == null) e.lang = +ar;
    if (e.theme == null) e.theme = 0;
  }
}
let selection, bulkUndo, importPlan;
function chooseAudience(id, initial = false, batch = false, query = "") {
  const e = eventBy(id);
  if (!state.guests.length && e) return go("guests", id);
  selection = { id, initial, batch, ids: new Set(batch ? [] : e.ids), people: state.guests.slice().sort(compareNames) };
  sheet(
    batch ? t("Organize contacts", "تنظيم الأسماء") : name(e),
    `<p class=pickHelp>${batch ? t("Choose people to group or add to a wedding.", "اختر أسماء لإضافتها إلى مجموعة أو مناسبة.") : t("Who belongs on this guest list? Your address book stays unchanged.", "من تود دعوته؟ لن يتغير دليل الهاتف.")}</p>
 <div class="chips pickChips">${
   btn(t("All contacts", "كل الأسماء"), "pickPeople(-1)") +
   btn(t("Clear", "مسح"), "pickPeople(-2)") +
   groupNames()
     .map((n, i) => btn(groupBadge(i) + esc(n), `pickPeople(${i})`))
     .join("")
 }</div>
 <input type=search placeholder="${t("Find people", "بحث")}" aria-label="${t("Find people", "بحث")}" id=pickQ value="${esc(query)}" autocomplete=off oninput="paintPicker()">
 <div id=pickSummary role=status></div><div id=choices></div>${batch ? select(t("Action", "الإجراء"), "batchAction", [...groupNames().map((g) => t("Move to ", "نقل إلى ") + g), ...state.events.map((ev) => t("Add to ", "إضافة إلى ") + name(ev))], 0) : ""}
 <button class=cta onclick="commitSelection()" id=pickCount></button>`,
  );
  if (batch) {
    const field = el("batchAction");
    const placeholder = new Option(t("Choose an action", "اختر إجراءً"), "", true, true);
    placeholder.disabled = true;
    field.prepend(placeholder);
    field.value = "";
    field.onchange = pickCount;
  }
  paintPicker();
}
function pickPeople(i) {
  const pool = selection.matches;
  const group = i < 0 ? pool : pool.filter(g => g.group === i);
  const clear = i === -2 || (i >= 0 && group.every(g => selection.ids.has(g.id)));
  const top = el("choices").scrollTop;
  for (const g of group) {
    if (clear) selection.ids.delete(g.id);
    else selection.ids.add(g.id);
  }
  el("shade").dataset.dirty = 1;
  paintPicker();
  el("choices").scrollTop = top;
  el("choices").onscroll?.();
}
function pickCount() {
  const { ids, matches, batch, initial } = selection;
  const filtered = !!el("pickQ").value.trim();
  interactions.setCount(ids.size);
  el("pickCount").disabled = ((batch || initial) && !ids.size) ||
    (batch && el("batchAction").value === "");
  let selected = 0;
  const sizes = new Map(), picked = new Map();
  for (const g of matches) {
    sizes.set(g.group, (sizes.get(g.group) || 0) + 1);
    if (ids.has(g.id)) {
      selected++;
      picked.set(g.group, (picked.get(g.group) || 0) + 1);
    }
  }
  el("pickSummary").textContent = filtered
    ? t(matches.length + " matches · " + selected + " selected here", matches.length + " نتيجة · المحدد منها " + selected)
    : "";
  document.querySelectorAll("dialog .pickChips button").forEach((node, index) => {
    const total = index < 2 ? matches.length : sizes.get(index - 2) || 0;
    const n = index < 2 ? selected : picked.get(index - 2) || 0;
    if (index === 0) node.textContent = filtered ? t("Select matches", "تحديد النتائج") : t("All contacts", "كل الأسماء");
    if (index === 1) node.textContent = filtered ? t("Clear matches", "إلغاء تحديد النتائج") : t("Clear", "مسح");
    node.disabled = !total || (index === 1 && !n);
    if (index !== 1) node.setAttribute("aria-pressed", String(!!total && n === total));
  });
}
function paintPicker() {
  const query = el("pickQ").value.trim();
  const people = selection.people;
  selection.matches = query ? people.filter(guestMatcher(query)) : people;
  renderBlocks(
    el("choices"),
    selection.matches,
    (g) =>
      `<label class=check><input type=checkbox ${selection.ids.has(g.id) ? "checked" : ""} onchange="selection.ids[this.checked?'add':'delete'](${g.id});pickCount()"><span>${esc(name(g))}<small dir=ltr>${esc(g.phone)}</small></span></label>`,
    54,
  );
  if (!selection.matches.length)
    el("choices").innerHTML = btn(t("No matches · Clear search", "لا توجد نتائج · مسح البحث"), "el('pickQ').value='';paintPicker()", "plain");
  pickCount();
}
function commitSelection() {
  const { id, ids, batch, initial } = selection;
  let e = eventBy(id);
  if (batch) {
    if (!ids.size || !el("batchAction").value) return;
    const value = +el("batchAction").value;
    if (value < groupNames().length) {
      const old = state.guests
        .filter((g) => ids.has(g.id))
        .map((g) => [g, g.group]);
      bulkUndo = () => old.forEach(([g, v]) => (g.group = v));
      old.forEach(([g]) => (g.group = value));
    } else e = state.events[value - groupNames().length];
  }
  if (e) {
    const old = e.ids;
    bulkUndo = () => (e.ids = old);
    e.ids = batch ? [...new Set([...old, ...ids])] : [...ids];
    if (!batch && page === "guests" && q) {
      const previous = new Set(old);
      if (e.ids.some(id => !previous.has(id))) {
        tab = 0;
        group = "";
      }
    }
  }
  closeSheet();
  render();
  if (initial && page === "home") go("guests", id);
  if (page === "guests") interactions.listIn();
  if (!el("shade")) toast(ids.size + t(" selected", " محدد"), "undoBulk()");
}
function undoBulk() {
  bulkUndo?.();
  bulkUndo = null;
  clearToast();
  render();
}
function removePerson(id, local) {
  sheet(
    name(guest(id)),
    `<p>${local ? t("Delete this contact and its event history from InviteAll? Your phone contact stays. A new import can add it again.", "حذف الاسم وسجل دعواته محلياً؟ سيبقى في الهاتف وقد يعود عند الاستيراد.") : t("Remove from this wedding only? History stays if you add this guest again.", "إزالة من هذه المناسبة فقط؟ سيبقى السجل عند إعادة الإضافة.")}</p>` +
      btn(
        local
          ? t("Delete contact", "حذف الاسم")
          : t("Remove from event", "إزالة من المناسبة"),
        `dropPerson(${id},${local})`,
        "danger",
      ),
  );
}
function dropPerson(id, local) {
  if (local) {
    delete state.lastImport;
    state.guests = state.guests.filter((g) => g.id !== id);
    historyList = historyList.filter((h) => h.id !== id);
  }
  for (const e of local ? state.events : [ev()]) {
    e.ids = e.ids.filter((x) => x !== id);
    if (local) {
      for (const key of ["status", "personal", "numbers", "languages"])
        if (e[key]) delete e[key][id];
      for (const lang of [0, 1]) if (e.stale) delete e.stale[id + "-" + lang];
    }
  }
  if (local && state.work?.id) {
    const w = state.work;
    w.ids = w.ids.filter((v) => v !== id);
    for (const k of ["status", "personal", "numbers", "languages"])
      if (w[k]) delete w[k][id];
  }
  closeSheet();
  render();
}
const arabicRegions = new Set(
  "AE BH DJ DZ EG EH IQ JO KM KW LB LY MA MR OM PS QA SA SD SO SY TD TN YE".split(
    " ",
  ),
);
function arabicTools() {
  return ar || (!state.languageChosen && arabicRegions.has(state.country));
}
function callingCode(c) {
  return "+" + libphonenumber.getCountryCallingCode(c);
}
function countryLabel() {
  if (!state.country)
    return state.code || t("Choose your country", "اختر بلدك");
  return (
    new Intl.DisplayNames([ar ? "ar" : "en"], { type: "region" }).of(
      state.country,
    ) +
    " · " +
    state.code
  );
}
function localeRows() {
  return (
    row("Globe", t("Country", "البلد"), countryLabel(), "prefs()") +
    row(
      "Languages",
      t("App language", "لغة التطبيق"),
      ar ? "العربية" : "English",
      "chooseLanguage()",
    )
  );
}
function chooseLanguage() {
  sheet(
    t("App language", "لغة التطبيق"),
    ["English", "العربية"]
      .map((label, n) =>
        row(
          "Languages",
          label,
          "",
          `setLang(${n})`,
          n === +ar ? I("Check") : "",
        ),
      )
      .join(""),
  );
}
function prefs(after = "") {
  const display = new Intl.DisplayNames([ar ? "ar" : "en"], { type: "region" });
  const list = libphonenumber
    .getCountries()
    .map((c) => [display.of(c), c, callingCode(c)])
    .sort(([a], [b]) => a.localeCompare(b, ar ? "ar" : "en"));
  // Offer the phone's own region first. It is a suggestion, never chosen for them.
  const here = list.findIndex(([, c]) => c === (state.country || new Intl.Locale(navigator.language).region));
  if (here > 0) list.unshift(...list.splice(here, 1));
  sheet(
    t("Choose your country", "اختر بلدك"),
    input(
      t("Country or calling code", "البلد أو مفتاح الاتصال"),
      "countryQ",
      "",
      "search",
      `oninput='searchCountries(this.value)' onkeydown="if(event.key==='Enter'&&!event.isComposing){event.preventDefault();pickFirstCountry()}" enterkeyhint=go autocomplete=off autocapitalize=none autocorrect=off spellcheck=false`,
    ) +
      `<p>${t("Used for local phone numbers. Existing contacts stay unchanged.", "يُستخدم للأرقام المحلية. لا تتغير الأرقام المحفوظة.")}</p>
 <div id=choices class=countries>${list.map(([label, c, code]) => btn(`<span class=grow>${esc(label)}</span><bdi dir=ltr>${code}</bdi>${state.country === c ? I("Check") : ""}`, `selectCountry('${c}','${after}')`, "item").replace("<button", `<button data-region="${c}"`)).join("")}</div><p id=noCountries hidden>${t("No matching countries", "لم نعثر على بلد مطابق")}</p>`,
  );
}
function selectCountry(c, after = "") {
  state.country = c;
  state.code = callingCode(c);
  closeSheet();
  motion.tap();
  render();
  if (after === "sync") syncInfo(firstSync);
  else if (after === "paste") pasteList();
  else if (after === "continue") go("privacy");
}
// What people type instead of the official name, in either language.
const countryAliases = {
  AE: "UAE,Emirates,Dubai,Abu Dhabi,Sharjah,دبي,أبوظبي", BA: "Bosnia", CD: "DRC,Congo Kinshasa,Democratic Republic of the Congo",
  CG: "Republic of the Congo", CI: "Ivory Coast,ساحل العاج", CV: "Cabo Verde", CZ: "Czech Republic", DE: "Deutschland",
  ES: "España", GB: "UK,Britain,Great Britain,England,Scotland,Wales,Northern Ireland,بريطانيا,إنجلترا", IN: "Bharat,Hindustan",
  KP: "DPRK", KR: "Korea,Republic of Korea,كوريا", MK: "Macedonia", MM: "Burma", NL: "Holland,هولندا", PS: "Palestine,فلسطين",
  SA: "KSA,المملكة العربية السعودية", SZ: "Swaziland", TL: "East Timor", TR: "Turkey,Turkiye", US: "US,USA,America,United States of America,أمريكا",
  VA: "Vatican", VN: "Viet Nam",
};
// Several countries can share a code. Show the one most people mean first.
const mainCountries = new Set("US GB RU IT AU NO FI MA GP CW RE SH".split(" "));
const countryKey = (text) =>
  searchKey(text).replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[^\p{L}\p{N}]/gu, "");
let countryNames;
function countryIndex() {
  if (countryNames) return countryNames;
  const names = ["en", "ar"].map((l) => new Intl.DisplayNames([l], { type: "region" }));
  return (countryNames = new Map(libphonenumber.getCountries().map((c) => [c,
    [...names.map((n) => n.of(c)), ...(countryAliases[c] || "").split(",").filter(Boolean)]
      // Arabic names are often typed without "the".
      .flatMap((label) => (/(^| )ال/.test(label) ? [label, label.replace(/(^| )ال/g, "$1")] : [label]))
      .map((label) => ({ key: countryKey(label), words: label.split(/[\s\-–&(),’']+/).map(countryKey) }))])));
}
// Letters to change, add or remove so that `typed` starts `name`.
function typos(typed, name) {
  let row = Array.from({ length: name.length + 1 }, (_, i) => i), before;
  for (let i = 1; i <= typed.length; i++) {
    const next = [i];
    for (let j = 1; j <= name.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (typed[i - 1] !== name[j - 1]));
      // Two swapped letters are one slip.
      if (i > 1 && j > 1 && typed[i - 1] === name[j - 2] && typed[i - 2] === name[j - 1])
        next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row;
    row = next;
  }
  return Math.min(...row);
}
// Lower is better. Returns Infinity when the country does not match.
function countryRank(c, query, loose) {
  const digits = query.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) % 16)).replace(/[\s()-]/g, "");
  if (/^\+?\d*$/.test(digits)) {
    const typed = digits.replace(/^(00|\+)/, ""), code = callingCode(c).slice(1);
    return !code.startsWith(typed) ? Infinity : (code === typed ? 0 : 2) + !mainCountries.has(c);
  }
  const key = countryKey(query);
  if (!key) return Infinity;
  const names = countryIndex().get(c);
  if (names.some((n) => n.key === key)) return 0;
  if (names.some((n) => n.key.startsWith(key))) return 1;
  if (key === c.toLowerCase()) return 2;
  if (names.some((n) => n.words.some((w) => w.startsWith(key)))) return 3;
  if (!loose || key.length < 3) return Infinity;
  const wrong = key.length < 4 ? Infinity : Math.min(...names.map((n) => typos(key, n.key)));
  if (wrong <= (key.length > 6 ? 2 : 1)) return 3 + wrong;
  return names.some((n) => n.key.includes(key)) ? 6 : Infinity;
}
function searchCountries(str) {
  const query = str.trim(), rows = [...el("choices").children];
  // Filtering reorders the rows, so remember how the full list was sorted.
  rows.forEach((b, i) => { if (b.dataset.order == null) b.dataset.order = i; });
  const rank = (loose) => rows.map((b) => [b, query ? countryRank(b.dataset.region, query, loose) : 0]);
  let ranked = rank(false);
  // Forgive a misspelling only when nothing matches as typed.
  if (ranked.every(([, n]) => n === Infinity)) ranked = rank(true);
  ranked.sort(([a, x], [b, y]) => (x === y ? 0 : x - y) || a.dataset.order - b.dataset.order);
  for (const [b, n] of ranked) b.hidden = n === Infinity;
  el("choices").append(...ranked.map(([b]) => b));
  el("choices").scrollTop = 0;
  el("noCountries").hidden = ranked[0][1] < Infinity;
}
function pickFirstCountry() {
  if (!el("countryQ").value.trim()) return;
  const first = el("choices").firstElementChild;
  if (!first.hidden) first.click();
}
function syncInfo(first = false) {
  if (waiting) return;
  firstSync = first;
  if (!state.country) return prefs("sync");
  sheet(
    t("Import contacts", "استيراد الأسماء"),
    `<p class=privacyNote>${I("ShieldCheck")} ${contactPrivacy()}</p>${space}<p>${t("When you open an invitation in WhatsApp, InviteAll shares only the selected guest’s phone number and your draft message with WhatsApp.", "عند فتح دعوة في واتساب، يشارك InviteAll مع واتساب رقم هاتف الضيف الذي اخترته ومسودة رسالتك فقط.")}</p>` +
      row(
        "Globe",
        t("Local numbers", "الأرقام المحلية"),
        countryLabel(),
        "prefs('sync')",
      ) +
      btn(
        I("RefreshCw") + t("Review contacts", "مراجعة الأسماء"),
        "syncNow()",
        "cta",
      ) +
      space +
      btn(I("List") + t("Paste a list instead", "لصق قائمة بدلًا من ذلك"), "pasteList()", "outline"),
  );
}
function syncNow() {
  if (waiting) return;
  if (!state.country) return prefs("sync");
  waiting = true;
  closeSheet();
  save();
  el("phone").classList.add("syncing");
  sheet(
    t("Reading contacts…", "جارٍ قراءة الأسماء…"),
    `<p role=status>${t("Preparing your private preview.", "نجهّز المعاينة المحلية.")}</p>${interactions.skeleton()}`,
  );
  native("contacts");
}
function denied() {
  sheet(
    t("Contacts unavailable", "لا يمكن الوصول للأسماء"),
    `<p>${t("Allow Contacts in Settings or add names manually.", "اسمح بالوصول للأسماء من الإعدادات أو أضفها يدويًا.")}</p>` +
      btn(t("Open settings", "فتح الإعدادات"), "native('settings')", "cta") +
      btn(
        t("Add manually", "إضافة يدويًا"),
        "go('contacts');state.onboarded=true;save();contactForm()",
        "plain",
      ),
  );
}
// Event preferences and individual messages can outlive list membership.
function updateContactHistory(before, after) {
  const id = before.id;
  const changed = [0, 1].filter(lang =>
    localName(before, lang) !== localName(after, lang) ||
    (lang ? before.saluteAR || "" : before.salute || "") !==
      (lang ? after.saluteAR || "" : after.salute || ""));
  for (const event of [...state.events, state.work]) {
    if (!event) continue;
    const preferred = event.numbers?.[id];
    if (preferred && preferred !== after.phone && preferred !== after.alt)
      delete event.numbers[id];
    for (const lang of changed)
      if (event.personal?.[id]?.[lang]) {
        if (!event.stale) event.stale = {};
        event.stale[id + "-" + lang] = true;
      }
  }
}
function reviewImport(rows) {
  // Plan against a copy. No contact is committed by opening or dismissing this sheet.
  const guests = state.guests.map((g) => ({ ...g })),
    seen = new Map();
  let next = state.next;
  const added = [],
    updates = new Map(),
    duplicates = [],
    invalid = [];
  for (const g of guests)
    for (const p of [g.phone, g.alt]) if (p) seen.set(p, g);
  for (const r of rows) {
    const parsed = r.phones.map(normalizePhone);
    const phones = [...new Set(parsed.filter(Boolean))];
    const label = r.name.trim() || phones[0] || "—";
    if (!phones.length || parsed.includes(""))
      invalid.push(label);
    const known = [...new Set(phones.map((p) => seen.get(p)).filter(Boolean))];
    let spare = phones.filter((p) => !seen.has(p));
    for (const g of known) {
      if (g.id >= state.next || known.length > 1 || g.edited) {
        duplicates.push(label);
        continue;
      }
      if (r.name.trim() && g.en !== label) {
        g.en = label;
        updates.set(g.id, g);
      }
      if (!g.alt && spare.length) {
        g.alt = spare.shift();
        seen.set(g.alt, g);
        updates.set(g.id, g);
      }
    }
    while (spare.length) {
      const g = {
        id: next++,
        en: label,
        phone: spare.shift(),
        alt: spare.shift() || "",
        group: 3,
      };
      guests.push(g);
      added.push(g);
      seen.set(g.phone, g);
      if (g.alt) seen.set(g.alt, g);
    }
  }
  importPlan = {
    guests,
    next,
    added,
    updates: [...updates.values()].map(g => name(g) + " · " + g.phone.slice(-4)),
    changed: updates,
    duplicates,
    invalid,
  };
  showImport();
}
function exceptions(plan) {
  return detail(t("Possible duplicates", "تكرار محتمل"), plan, "duplicates") +
    detail(t("Unusable numbers", "أرقام غير صالحة"), plan, "invalid");
}
function detail(label, plan, key) {
  return `<details data-entries="${key}" ontoggle="showEntries(this)"><summary>${label} · ${plan[key].length}</summary><div class="importRows"></div></details>`;
}
function showEntries(panel) {
  const rows = panel.lastElementChild;
  if (!panel.open) { rows.textContent = ""; return; }
  const key = panel.dataset.entries;
  const values = (importPlan || state.lastImport)?.[key];
  if (!values || !panel.closest("#shade")) return;
  renderBlocks(rows, values, (item) => {
    const text = key === "added" ? name(item) + " " + item.phone : item;
    return `<div dir=auto>${esc(text)}</div>`;
  }, 24);
}
function showImport() {
  const p = importPlan;
  sheet(
    t("Review changes", "مراجعة التغييرات"),
    detail(t("New", "جديد"), p, "added") +
      detail(t("Updates", "تحديثات"), p, "updates") +
      exceptions(p) +
      (p.added.length && state.events.length
        ? `<p>${t("Add new contacts to these events", "إضافة الأسماء الجديدة إلى المناسبات")}</p>` +
          state.events
            .filter((e) => !e.arch)
            .map(
              (e) =>
                `<label class=check><input type=checkbox name=join value=${e.id}>${esc(name(e))}</label>`,
            )
            .join("")
        : "") +
      btn(t("Confirm import", "تأكيد الاستيراد"), "commitImport()", "cta") +
      btn(t("Cancel", "إلغاء"), "closeSheet()", "plain"),
  );
}
function commitImport() {
  const p = importPlan;
  for (const g of state.guests)
    if (p.changed.has(g.id)) updateContactHistory(g, p.changed.get(g.id));
  state.next = p.next;
  state.guests = p.guests;
  document
    .querySelectorAll("[name=join]:checked")
    .forEach(box => {
      const event = eventBy(+box.value);
      for (const guest of p.added) event.ids.push(guest.id);
    });
  state.lastImport = {
    at: Date.now(),
    added: p.added.length,
    updates: p.updates.length,
    duplicates: p.duplicates,
    invalid: p.invalid,
  };
  importPlan = null;
  const inEvent = page === "guests" || page === "quick";
  go(firstSync ? "home" : inEvent ? "guests" : "contacts");
  if (inEvent && !members().length && state.guests.length)
    return chooseAudience(eid, true);
  if (el("shade")) return;
  motion.tap("success");
  toast(contactsText(p.added.length) + t(" added", " أُضيفت"));
}
function lastSync() {
  let l = state.lastImport;
  return l
    ? btn(
        t("Last import", "آخر استيراد") +
          " · " +
          new Date(l.at).toLocaleString(ar ? "ar" : "en-GB", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          }) +
          " · +" +
          l.added +
          " · " +
          t("Review issues", "مراجعة المشاكل"),
        "sheet(t('Import details','تفاصيل الاستيراد'),exceptions(state.lastImport))",
        "syncInfo",
      )
    : "";
}

function groupBadge(groupId) {
  const contacts = state.guests.filter((g) => g.group === groupId).slice(0, 3);
  return contacts.length
    ? '<span class="groupBadge" aria-hidden="true">' +
        contacts.map(av).join("") +
        "</span>"
    : "";
}
