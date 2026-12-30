// A password-protected copy of the guest list, saved wherever the user chooses.
// Both apps write the same file, so a guest list can move between iPhone and Android.
const backup = (() => {
  const format = "InviteAll backup", version = 1, rounds = 600000, minimum = 8;
  const maxFile = 64 * 1024 * 1024;
  let busy = false, opened = null;

  // Copies only known fields, each with the type the interface expects. A backup can
  // come from anyone, and its values end up in markup next to the phone's own bridge.
  // Add new saved fields here, or they will be missing after a restore.
  // Left out: the plan and installation ID (one phone only), device lock, today's
  // usage, an interrupted draft, import reports, scroll positions and fetched covers.
  const text = (v, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
  const whole = (v, max, other = 0) => (Number.isInteger(v) && v >= 0 && v <= max ? v : other);
  const list = (v) => (Array.isArray(v) ? v : []);
  const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  // The file size limit bounds free-form text. Never cut off a saved message.
  const letter = (v) => typeof v === "string" ? v : "";
  const biggest = Number.MAX_SAFE_INTEGER;
  function clean(data) {
    const from = object(object(data).state);
    const custom = list(from.custom).map((n) => text(n)).filter(Boolean);
    const groups = 4 + custom.length;
    const phone = (v) => (/^\+[1-9]\d{6,14}$/.test(v) ? v : "");
    const guests = [], known = new Map();
    for (const g of list(from.guests).map(object)) {
      const id = whole(g.id, biggest, -1);
      if (id < 0 || known.has(id) || !phone(g.phone)) continue;
      known.set(id, [g.phone, g.alt]);
      guests.push({
        id, en: text(g.en) || text(g.name), arab: text(g.arab), salute: text(g.salute), saluteAR: text(g.saluteAR),
        phone: g.phone, alt: phone(g.alt), group: whole(g.group, groups - 1, 3),
        avatar: whole(g.avatar, 15, null), edited: !!g.edited,
      });
    }
    // Per-guest details, keyed by guest ID.
    const each = (source, value) => {
      const result = {};
      for (const [id, v] of Object.entries(object(source))) {
        const kept = known.has(+id) && String(+id) === id ? value(v, +id) : undefined;
        if (kept !== undefined) result[id] = kept;
      }
      return result;
    };
    const event = (e) => {
      const photo = /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(e.photo) ? e.photo : undefined;
      return {
        name: text(e.name), arab: text(e.arab), en: text(e.en) || undefined,
        type: whole(e.type, 4), theme: whole(e.theme, 2), lang: whole(e.lang, 1),
        date: /^\d{4}-\d\d-\d\d$/.test(e.date) ? e.date : "", url: text(e.url, 8192),
        msg: letter(e.msg), msgAR: letter(e.msgAR), photo, pos: whole(e.pos, 100, 50),
        arch: !!e.arch, milestones: list(e.milestones).filter((n) => [25, 50, 75].includes(n)),
        ids: e.ids ? [...new Set(list(e.ids))].filter((id) => known.has(id)) : [...known.keys()],
        status: each(e.status, (v) =>
          [1, 2].includes(v?.s) ? { s: v.s, at: whole(v.at, 8.64e15) } : undefined),
        languages: each(e.languages, (v) => ([0, 1].includes(v) ? v : undefined)),
        numbers: each(e.numbers, (v, id) => phone(v) && known.get(id).includes(v) ? v : undefined),
        personal: each(e.personal, (v) => {
          const own = {};
          for (const l of [0, 1]) if (letter(v?.[l])) own[l] = v[l];
          return own;
        }),
        stale: Object.fromEntries(Object.keys(object(e.stale))
          .filter((key) => /^\d+-[01]$/.test(key) && known.has(parseInt(key))).map((key) => [key, true])),
      };
    };
    const events = [], ids = new Set();
    for (const e of list(from.events).map(object)) {
      const id = whole(e.id, biggest, -1);
      if (id < 0 || ids.has(id)) continue;
      ids.add(id);
      events.push({ id, ...event(e) });
    }
    const country = libphonenumber.getCountries().includes(from.country) ? from.country : "";
    const state = {
      guests, events, custom, country,
      code: country ? callingCode(country) : /^\+\d{1,4}$/.test(from.code) ? from.code : "",
      channel: whole(from.channel, 1), languageChosen: !!from.languageChosen,
      templates: list(from.templates).map(letter).filter(Boolean),
      next: Math.max(whole(from.next, biggest, 1), 1 + guests.reduce((n, g) => Math.max(n, g.id), 0)),
      active: ids.has(from.active) ? from.active : undefined,
      haptics: from.haptics !== false, reduceMotion: !!from.reduceMotion, sentTip: !!from.sentTip,
      onboarded: true,
    };
    if (from.work && typeof from.work === "object") {
      const id = ids.has(from.work.id) ? from.work.id : undefined;
      state.work = { ...event(from.work), id, stage: whole(from.work.stage, 1), editLang: whole(from.work.editLang, 1) };
      // A new event picks its guests after it is saved.
      if (id === undefined) delete state.work.ids;
    }
    const chosen = object(data).eid;
    return { state, ar: !!object(data).ar, eid: ids.has(chosen) ? chosen : events[0]?.id ?? 1 };
  }

  const encode = (bytes) => {
    let result = "";
    for (let i = 0; i < bytes.length; i += 32768)
      result += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(result);
  };
  const decode = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  async function secretKey(password, salt, iterations) {
    // The same password typed on another keyboard must give the same bytes.
    const raw = new TextEncoder().encode(password.normalize("NFKC"));
    const base = await crypto.subtle.importKey("raw", raw, "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
    );
  }
  async function seal(data, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16)),
      iv = crypto.getRandomValues(new Uint8Array(12)),
      plain = new TextEncoder().encode(JSON.stringify({ ...clean(data), made: Date.now() }));
    const box = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await secretKey(password, salt, rounds), plain);
    const file = JSON.stringify({ format, version, iterations: rounds, salt: encode(salt), iv: encode(iv), data: encode(new Uint8Array(box)) });
    if (file.length > maxFile)
      throw t("This backup exceeds 64 MB. Remove some cover photos and try again.", "تتجاوز النسخة الاحتياطية 64 ميغابايت. أزل بعض صور الغلاف وحاول مجددًا.");
    return file;
  }
  // Returns the parsed file, or throws a message to show.
  function read(raw) {
    let file;
    try { file = JSON.parse(raw); } catch {}
    if (file?.format !== format)
      throw t("This isn’t an InviteAll backup.", "هذا الملف ليس نسخة احتياطية من InviteAll.");
    if (file.version !== version)
      throw t("Update InviteAll to open this backup.", "حدّث InviteAll لفتح هذه النسخة.");
    return file;
  }
  async function open(file, password) {
    try {
      const { iterations } = file;
      if (!Number.isInteger(iterations) || iterations < 1000 || iterations > 5000000) throw Error();
      const key = await secretKey(password, decode(file.salt), iterations);
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(file.iv) }, key, decode(file.data));
      const data = JSON.parse(new TextDecoder().decode(plain));
      return { ...clean(data), made: whole(data.made, 8.64e15) };
    } catch {
      throw t("Wrong password, or the file is damaged.", "كلمة المرور غير صحيحة أو الملف تالف.");
    }
  }

  const stamp = () => {
    const d = new Date(), two = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  };
  const day = (at) => new Date(at).toLocaleDateString(ar ? "ar" : "en-GB", { day: "numeric", month: "short", year: "numeric" });
  const password = (label, id, extra = "") =>
    input(label, id, "", "password", `dir=ltr required autocapitalize=none autocorrect=off spellcheck=false maxlength=200 autocomplete=off ${extra}`);
  const waitButton = (label) => `<button class=cta id=backupGo>${label}</button>`;
  // Deriving the key takes a moment. Ignore the result if the sheet has gone.
  async function work(task) {
    if (busy) return;
    busy = true;
    const button = el("backupGo"), label = button.textContent;
    button.disabled = true;
    button.textContent = t("One moment…", "لحظة من فضلك…");
    el("issue").textContent = "";
    try {
      await task(() => !blocked && button.isConnected);
    } catch (e) {
      if (button.isConnected)
        issue(typeof e === "string" ? e : t("That didn’t work. Please try again.", "تعذّر ذلك. حاول مرة أخرى."), "bp");
    } finally {
      busy = false;
      button.disabled = false;
      button.textContent = label;
    }
  }
  function start() {
    sheet(
      t("Back up guest list", "نسخ قائمة الضيوف احتياطيًا"),
      `<p>${t("Save a protected file with your guests, events and progress. Keep it somewhere other than this phone, such as your cloud drive.", "احفظ ملفًا محميًا يضم ضيوفك ومناسباتك وتقدّمك. احتفظ به خارج هذا الهاتف، مثل التخزين السحابي.")}</p>
       <form class=stack onsubmit="event.preventDefault();backup.create()"><div id=issue role=alert></div>
       ${password(t("Password (at least 8 characters)", "كلمة المرور (8 أحرف على الأقل)"), "bp")}
       ${password(t("Repeat password", "أعد كتابة كلمة المرور"), "bp2")}
       <p class=warn>${t("We can’t recover this password. Without it, the backup can’t be opened.", "لا يمكننا استعادة كلمة المرور. لا يمكن فتح النسخة بدونها.")}</p>
       ${waitButton(t("Save backup", "حفظ النسخة"))}</form>`,
    );
  }
  function create() {
    const secret = el("bp").value;
    if (secret.length < minimum)
      return issue(t("Use at least 8 characters.", "استخدم 8 أحرف على الأقل."), "bp");
    if (secret !== el("bp2").value)
      return issue(t("The passwords don’t match.", "كلمتا المرور غير متطابقتين."), "bp2");
    return work(async (current) => {
      const sealed = await seal({ state, ar, eid }, secret);
      if (!current()) return;
      native("backup", { name: "InviteAll-backup-" + stamp() + ".json", text: sealed });
    });
  }
  // The phone reports whether the file was written.
  function receive(result) {
    if (result === "cancelled") return;
    afterUnlock(() => {
      if (result === "saved") {
        state.lastBackup = Date.now();
        closeSheet();
        render();
        motion.tap("success");
      }
      toast(result === "saved"
        ? t("Backup saved", "تم حفظ النسخة الاحتياطية")
        : t("Couldn’t save the backup. Please try again.", "تعذّر حفظ النسخة. حاول مرة أخرى."));
    });
  }

  // Outside the screen, so locking the app behind the file picker keeps it.
  const chooser = document.createElement("input");
  chooser.type = "file";
  chooser.id = "backupFile";
  chooser.accept = "application/json,.json";
  chooser.hidden = true;
  chooser.style.display = "none";
  chooser.onchange = async () => {
    const chosen = chooser.files[0];
    if (!chosen) return;
    let file, problem;
    try {
      if (chosen.size > maxFile) throw t("This isn’t an InviteAll backup.", "هذا الملف ليس نسخة احتياطية من InviteAll.");
      file = read(await chosen.text());
    } catch (e) {
      problem = typeof e === "string" ? e : t("Couldn’t read this file.", "تعذّرت قراءة الملف.");
    }
    chooser.value = "";
    afterUnlock(() => (problem ? toast(problem) : ask(file)));
  };
  document.getElementById("phone").append(chooser);
  function ask(file) {
    opened = file;
    sheet(
      t("Open backup", "فتح النسخة الاحتياطية"),
      `<form class=stack onsubmit="event.preventDefault();backup.unseal()"><div id=issue role=alert></div>
       ${password(t("Backup password", "كلمة مرور النسخة"), "bp")}${waitButton(t("Open", "فتح"))}</form>`,
    );
  }
  function unseal() {
    return work(async (current) => {
      const data = await open(opened, el("bp").value);
      if (!current()) return;
      opened = data;
      const size = (s) => t("Contacts: ", "الأسماء: ") + s.guests.length + " · " + t("Events: ", "المناسبات: ") + s.events.length;
      const mine = state.guests.length || state.events.length || state.work;
      sheet(
        t("Restore this backup?", "استعادة هذه النسخة؟"),
        `<div class=box><b>${size(data.state)}</b><br><small>${t("Saved ", "حُفظت ") + day(data.made)}</small></div>
         ${mine ? `<p class=warn>${t("This replaces everything now in InviteAll on this phone: ", "سيحل هذا محل كل ما في InviteAll على هذا الهاتف: ") + size(state)}.</p>` : ""}
         <p>${t("Your plan isn’t part of a backup. On a new phone, restore it from Your plan.", "خطتك ليست ضمن النسخة. على هاتف جديد، استعدها من خطتك.")}</p>${space}
         ${btn(mine ? t("Replace and restore", "استبدال واستعادة") : t("Restore", "استعادة"), "backup.restore()", mine ? "danger" : "cta")}${btn(t("Cancel", "إلغاء"), "closeSheet()", "plain")}`,
      );
    });
  }
  function restore() {
    if (waiting || !opened?.state) return;
    const data = opened;
    opened = null;
    // These belong to this phone, not to the guest list.
    const { installId, planCode, revokedCodes, usage, lock } = state;
    replaceState({ ...fresh(), ...data.state, lock, ...(installId && { installId, planCode, revokedCodes }), ...(usage && { usage }) });
    ar = data.ar;
    eid = data.eid;
    go("home");
    motion.tap("success");
    toast(t("Backup restored", "تمت استعادة النسخة"));
  }
  const rows = () =>
    row("Archive", t("Back up guest list", "نسخ قائمة الضيوف احتياطيًا"),
      state.lastBackup ? t("Last backup ", "آخر نسخة ") + day(state.lastBackup) : t("Not backed up yet", "لا توجد نسخة بعد"),
      "backup.start()") +
    row("FolderOpen", t("Restore a backup", "استعادة نسخة احتياطية"), "", "backup.choose()");
  // Losing the phone loses the list, so ask once there is something to lose.
  const reminder = () =>
    state.guests.length >= 10 && !(Date.now() - state.lastBackup < 30 * 86400000)
      ? btn(I("Archive") + t("Back up your guest list", "انسخ قائمة ضيوفك احتياطيًا"), "backup.start()", "plain backupHint")
      : "";
  return { stamp, reminder, start, create, receive, choose: () => chooser.click(), unseal, restore, rows, clean, seal, open, read };
})();
