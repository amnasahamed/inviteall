// Custom groups, pasted guest lists and the guest status file.
const contactsText = (n) =>
  n + " " + t(n === 1 ? "contact" : "contacts", n > 2 && n < 11 ? "جهات اتصال" : "جهة اتصال");

const builtInGroups = () => groupNames().length - state.custom.length;
function groupMenu() {
  sheet(
    t("Groups", "المجموعات"),
    `<p>${t("Family, Friends, Work and Other are always available.", "مجموعات العائلة والأصدقاء والعمل وأخرى متاحة دائمًا.")}</p>` +
      state.custom
        .map((label, i) =>
          row("UsersRound", label,
            contactsText(state.guests.filter((g) => g.group === builtInGroups() + i).length),
            `editGroup(${i})`))
        .join("") +
      space +
      btn(I("Plus") + t("New group", "مجموعة جديدة"), "addGroup()", "outline"),
  );
}
const groupForm = (label, action) =>
  `<form class=stack onsubmit="event.preventDefault();${action}"><div id=issue role=alert></div>${input(t("Group name", "اسم المجموعة"), "ng", label, "text", "dir=auto required maxlength=40 autocomplete=off")}<button class=cta>${t("Save", "حفظ")}</button></form>`;
function addGroup() {
  sheet(t("New group", "مجموعة جديدة"), groupForm("", "saveGroup()"));
}
function editGroup(i) {
  sheet(
    t("Edit group", "تعديل المجموعة"),
    groupForm(state.custom[i], `saveGroup(${i})`) +
      space +
      btn(t("Delete group", "حذف المجموعة"), `askDeleteGroup(${i})`, "danger"),
  );
}
const sameGroup = (label) =>
  groupNames().findIndex((n) => n.trim().toLowerCase() === label.toLowerCase());
function saveGroup(i) {
  const label = el("ng").value.trim(), same = sameGroup(label);
  if (!label) return issue(t("Enter a group name.", "أدخل اسم المجموعة."), "ng");
  if (same >= 0 && same !== builtInGroups() + i)
    return issue(t("This group already exists.", "هذه المجموعة موجودة بالفعل."), "ng");
  if (i == null) state.custom.push(label);
  else state.custom[i] = label;
  render();
  groupMenu();
}
function askDeleteGroup(i) {
  sheet(
    t("Delete this group?", "حذف هذه المجموعة؟"),
    `<p>${esc(state.custom[i])} · ${t("Its contacts move to Other. Nobody is deleted.", "تنتقل أسماؤها إلى «أخرى». لن يُحذف أي اسم.")}</p>` +
      btn(t("Delete group", "حذف المجموعة"), `deleteGroup(${i})`, "danger") +
      btn(t("Cancel", "إلغاء"), "groupMenu()", "plain"),
  );
}
// Contacts store a group's position, so every later group moves down by one.
function deleteGroup(i) {
  const gone = builtInGroups() + i;
  for (const g of state.guests)
    if (g.group === gone) g.group = 3;
    else if (g.group > gone) g.group--;
  for (const e of state.events)
    if (e.session && e.session.group !== "" && +e.session.group >= gone)
      e.session.group = +e.session.group === gone ? "" : e.session.group - 1;
  state.custom.splice(i, 1);
  group = "";
  bulkUndo = null;
  render();
  groupMenu();
}

// One guest per line, copied from a chat, notes or a spreadsheet.
function pasteList() {
  if (waiting) return;
  if (!state.country) return prefs("paste");
  sheet(
    t("Paste a guest list", "لصق قائمة ضيوف"),
    `<p>${t("Put each guest on a new line with a name and number. You’ll review them before anything is saved.", "اكتب كل ضيف في سطر مع اسمه ورقمه. ستراجع القائمة قبل الحفظ.")}</p>
     <form class=stack onsubmit="event.preventDefault();readList()"><div id=issue role=alert></div>
     ${field(t("Guest list", "قائمة الضيوف"), "pasted", "", `dir=auto rows=8 autocapitalize=words autocorrect=off spellcheck=false placeholder="Sara Ali, 050 123 4567&#10;Omar Farooq, +44 7700 900123"`)}
     <button class=cta>${t("Review list", "مراجعة القائمة")}</button></form>`,
  );
}
const phonePattern = /[+＋]?\(?[\d٠-٩۰-۹][\d٠-٩۰-۹ \u00a0().\-–]{5,}[\d٠-٩۰-۹]/g;
function splitPhones(found) {
  if (normalizePhone(found)) return [found];
  const parts = found.split(/[ \u00a0]+/);
  if (parts.length < 2) return [found];
  if (parts.every(normalizePhone)) return parts;
  // Two formatted numbers can each contain spaces. Only accept a unique split.
  if (parts.length > 30) return [found];
  let pair;
  for (let i = 1; i < parts.length; i++) {
    const left = parts.slice(0, i).join(" "), right = parts.slice(i).join(" ");
    if (!normalizePhone(left) || !normalizePhone(right)) continue;
    if (pair) return [found];
    pair = [left, right];
  }
  return pair || [found];
}
function parseList(text) {
  const rows = [];
  for (let line of text.split(/[\r\n]+/)) {
    // Chats add invisible direction marks. Lists are often numbered: "12. Sara".
    line = line.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069"]/g, "").replace(/^\s*(?:[•*-]|\d{1,4}[.)])\s+/, "").trim();
    if (!line) continue;
    const phones = [];
    let start = line.length, end = 0;
    for (const m of line.matchAll(phonePattern)) {
      const found = m[0].replace("＋", "+");
      phones.push(...splitPhones(found));
      start = Math.min(start, m.index);
      end = m.index + m[0].length;
    }
    // A heading such as "Name, Phone" is not a guest.
    if (!phones.length && !rows.length && /\b(name|phone|mobile|number)\b|الاسم|الهاتف|الرقم|الجوال/i.test(line)) continue;
    const tidy = (s) => s.split(/[,;،\t|:]+/).map((p) => p.replace(/^[\s\-–]+|[\s\-–(+]+$/g, ""))
      .filter((p) => p && !p.includes("@"));
    const before = tidy(line.slice(0, start));
    rows.push({ name: (before.length ? before.join(" ") : tidy(line.slice(end))[0] || "").slice(0, 55), phones });
  }
  return rows;
}
function readList() {
  const rows = parseList(el("pasted").value);
  if (!rows.some((r) => r.phones.some(normalizePhone)))
    return issue(t("No phone numbers found. Add a number to each line.", "لم نعثر على أرقام. أضف رقمًا إلى كل سطر."), "pasted");
  firstSync = false;
  reviewImport(rows);
}

function exportMenu(id) {
  sheet(
    t("Export guest status", "تصدير حالة الضيوف"),
    `<p>${t("Save a spreadsheet file with each guest’s name, number, group and status.", "احفظ ملف جدول يضم اسم كل ضيف ورقمه ومجموعته وحالته.")}</p>
     <p class=warn>${t("This file isn’t password-protected. Share it only with people you trust.", "هذا الملف غير محمي بكلمة مرور. شاركه مع من تثق بهم فقط.")}</p>` +
      btn(t("Save file", "حفظ الملف"), `exportStatus(${id})`, "cta"),
  );
}
function statusFile(e) {
  // Spreadsheets run text that starts with these signs as a formula.
  const cell = (v) => {
    const text = String(v ?? "");
    return '"' + (/^[=+\-@\t]/.test(text) ? "'" : "") + text.replace(/"/g, '""') + '"';
  };
  // Spaces keep spreadsheets from turning a number into 9.7E+11.
  const number = (v) => {
    try { return '"' + libphonenumber.parsePhoneNumberFromString(v).formatInternational() + '"'; } catch { return cell(v); }
  };
  const time = (at) => {
    const d = new Date(at), two = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
  };
  const lines = [[t("Name", "الاسم"), t("Number", "الرقم"), t("Group", "المجموعة"), t("Status", "الحالة"), t("Updated", "آخر تحديث")].map(cell)];
  for (const g of members(e).slice().sort(compareNames)) {
    const s = stat(g, e);
    lines.push([cell(name(g)), number(chosenNumber(g, e)), cell(groupNames()[g.group]), cell(statuses()[s]),
      cell(s && e.status[g.id].at ? time(e.status[g.id].at) : "")]);
  }
  // The mark at the start makes Excel read Arabic correctly.
  return "\ufeff" + lines.map((l) => l.join(",")).join("\r\n") + "\r\n";
}
function exportStatus(id) {
  native("backup", { name: "InviteAll-guests-" + backup.stamp() + ".csv", text: statusFile(eventBy(id)) });
}
function receiveExport(result) {
  if (result === "cancelled") return;
  afterUnlock(() => {
    if (result === "saved") closeSheet();
    toast(result === "saved" ? t("Guest status saved", "تم حفظ حالة الضيوف") : t("Couldn’t save the file. Please try again.", "تعذّر حفظ الملف. حاول مرة أخرى."));
  });
}
