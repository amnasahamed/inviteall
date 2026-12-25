const dailyLimit = 10;
// Set only after a signature check, so editing saved data cannot unlock a plan.
let access = null;
const isIphone = () => !!window.webkit?.messageHandlers?.invite;
const canActivate = () => !!activation && (!isIphone() || activation.ios);
function localDay(d = new Date()) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-");
}
function unlimited() {
  return (
    canActivate() &&
    access?.snapshot === state &&
    (!access.expires || Date.now() < access.expires * 1000)
  );
}
function planName() {
  return access.plan === "lifetime"
    ? t("Lifetime", "مدى الحياة")
    : t("Wedding Pass", "باقة الزفاف");
}
function expiryDate() {
  return new Date(access.expires * 1000).toLocaleDateString(
    ar ? "ar" : "en-GB",
    { day: "numeric", month: "short", year: "numeric" },
  );
}
function remaining() {
  return state.usage?.day === localDay()
    ? Math.max(0, dailyLimit - state.usage.count)
    : dailyLimit;
}
function countReturn(day) {
  if (unlimited() || day !== localDay()) return null;
  state.usage = { day, count: dailyLimit - remaining() + 1 };
  return { day, until: Date.now() + 5000 };
}
function refundReturn(ticket) {
  if (
    ticket &&
    ticket.day === state.usage?.day &&
    Date.now() <= ticket.until &&
    state.usage.count > 0
  )
    state.usage.count--;
}
function planLabel() {
  if (!unlimited())
    return t(remaining() + " free today", "المتبقي اليوم " + remaining());
  return (
    planName() +
    (access.expires ? t(" · until ", " · حتى ") + expiryDate() : "") +
    (activation.mode === "test" ? t(" · Test", " · اختبار") : "")
  );
}
function planRow() {
  return row(
    "Heart",
    t("Your plan", "خطتك"),
    planLabel(),
    "showPlan()",
  ).replace("<small>", "<small class=dailyLabel>");
}
function refreshPlan() {
  document
    .querySelectorAll(".dailyLabel")
    .forEach((b) => (b.textContent = planLabel()));
  if (el("planMeter") && el("planMeter").dataset.day !== localDay()) showPlan();
}
function schedulePlan() {
  const next = new Date();
  next.setHours(24, 0, 0, 50);
  setTimeout(
    () => {
      refreshPlan();
      schedulePlan();
    },
    Math.max(100, next - Date.now()),
  );
}
schedulePlan();
function showPlan() {
  const paid = unlimited(),
    n = remaining();
  const title = paid
    ? planName()
    : n
      ? t("Free plan", "الخطة المجانية")
      : t("Daily limit reached", "بلغت الحد اليومي");
  const caption = paid
    ? access.expires
      ? t("Unlimited until ", "غير محدود حتى ") + expiryDate()
      : t("Unlimited invitations, for good.", "دعوات غير محدودة مدى الحياة.")
    : n
      ? t("Free invitations left today", "دعوات مجانية متبقية اليوم")
      : t(
          "You’ll have 10 more at midnight.",
          "ستحصل على 10 دعوات أخرى عند منتصف الليل.",
        );
  const expired = !paid && access?.snapshot === state && access.expires;
  sheet(
    title,
    `<div id="planMeter" data-day="${localDay()}"><img src="art/icon.png" width=64 height=64 alt=""><h2 dir=ltr>${paid ? "∞" : n + " / 10"}</h2><b>${caption}</b>${paid ? "" : "<div class=dotsPlan>" + Array.from({ length: 10 }, (_, i) => (i < n ? "<i></i>" : "<i class=used></i>")).join("") + "</div>"}</div>` +
      (expired
        ? `<p>${t("Your Wedding Pass ended on ", "انتهت باقة الزفاف في ") + expiryDate()}.</p>`
        : "") +
      `<p>${paid ? t("Your plan works on this phone, without an account.", "تعمل خطتك على هذا الهاتف دون حساب.") : t("You get 10 free invitations a day across all events. Each WhatsApp draft counts when you return, including resends. If you cancel, tap Undo within five seconds.", "لديك 10 دعوات مجانية يوميًا لجميع المناسبات. تُحتسب كل مسودة عند العودة من واتساب، بما فيها إعادة الإرسال. إذا ألغيت، اضغط على تراجع خلال خمس ثوانٍ.")}</p>` +
      btn(t("Got it", "حسنًا"), "closeSheet()", "cta") +
      (canActivate() && !(paid && !access.expires)
        ? btn(
            t("Enter an activation code", "إدخال رمز التفعيل"),
            "activationSheet()",
            "plain",
          )
        : ""),
  );
}
// Store rules: keep this screen free of prices, links and mentions of where to buy.
function activationSheet() {
  if (!canActivate()) return;
  state.installId ||= Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  save();
  sheet(
    t("Activation code", "رمز التفعيل"),
    `<p>${t("A code works only with this installation ID. Tap to copy it.", "يعمل الرمز مع معرّف التثبيت هذا فقط. اضغط لنسخه.")}</p>` +
      btn(
        "<bdi>" + state.installId + "</bdi> " + I("Copy"),
        "native('copy',{text:state.installId})",
        "plain",
      ) +
      `<input id=planCode dir=ltr maxlength=300 autocomplete=off autocapitalize=off spellcheck=false aria-label="${t("Activation code", "رمز التفعيل")}" placeholder="${t("Paste your code", "ألصق الرمز")}"><p id=planError role=alert></p>` +
      btn(t("Activate", "تفعيل"), "applyCode()", "cta"),
  );
}
async function readCode(snapshot, code) {
  if (!canActivate() || !snapshot.installId || typeof code !== "string")
    return null;
  // Messaging apps can wrap a long code, so ignore whitespace.
  const parts = /^(pass|lifetime)\.(\d{1,12})\.([A-Za-z0-9+/]{86}==)$/.exec(
    code.replace(/\s/g, ""),
  );
  if (!parts || (parts[1] === "lifetime") !== (parts[2] === "0")) return null;
  const [clean, plan, expires, sig] = parts;
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      activation.key,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      Uint8Array.from(atob(sig), (c) => c.charCodeAt(0)),
      new TextEncoder().encode(
        ["InviteAll", activation.mode, "v2", snapshot.installId, plan, expires].join(":"),
      ),
    );
    return ok ? { snapshot, plan, expires: +expires, code: clean } : null;
  } catch {
    return null;
  }
}
async function restorePlan() {
  const snapshot = state;
  access = null;
  const found = await readCode(snapshot, snapshot.planCode);
  if (found && state === snapshot && !access) {
    access = found;
    refreshPlan();
  }
}
async function applyCode() {
  const snapshot = state,
    fail = (text) => {
      if (el("planError")) el("planError").textContent = text;
    };
  const found = await readCode(snapshot, el("planCode").value);
  if (state !== snapshot) return;
  if (!found)
    return fail(
      t(
        "This code doesn’t match this phone. Check that you copied all of it.",
        "الرمز لا يطابق هذا الهاتف. تأكد من نسخه كاملًا.",
      ),
    );
  if (found.expires && Date.now() >= found.expires * 1000)
    return fail(t("This code has expired.", "انتهت صلاحية هذا الرمز."));
  // An older code never shortens the current plan.
  if (
    !unlimited() ||
    (access.expires && (!found.expires || found.expires > access.expires))
  ) {
    access = found;
    snapshot.planCode = found.code;
  }
  save();
  render();
  showPlan();
}

function privacyPolicy() {
  sheet(t("Privacy policy","سياسة الخصوصية"),
    "<b>InviteAll · "+(isIphone() ? "Amnas Ahamed" : "More Good Things")+"</b><p>"+t(
    "With your permission, InviteAll reads contact names, numbers and identifiers to group numbers and let you choose guests. You can enter guests manually instead. We never upload your address book or use advertising or analytics services.",
    "بإذنك، يقرأ التطبيق أسماء جهات الاتصال وأرقامها ومعرّفاتها لتجميع الأرقام واختيار الضيوف. يمكنك إدخال الضيوف يدويًا. لا نرفع جهات اتصالك ولا نستخدم خدمات الإعلانات أو التحليلات."
    )+"</p><p>"+t(
    "Guest details, events, drafts, links, daily usage, preferences and history are encrypted on your device. Optional device lock uses your phone’s authentication result. We never receive biometric details.",
    "تُشفّر تفاصيل الضيوف والمناسبات والمسودات والروابط والاستخدام اليومي والتفضيلات والسجل على جهازك. يعتمد القفل الاختياري على نتيجة التحقق من الجهاز. لا نتلقى بياناتك البيومترية."
    )+"</p><p>"+t(
    "Opening a draft shares the selected number and message with WhatsApp or WhatsApp Business, even if you cancel. The messaging service’s privacy policy applies. You control sending.",
    "عند فتح المسودة تتم مشاركة الرقم المحدد والرسالة مع واتساب أو واتساب للأعمال حتى لو ألغيت الإرسال. تسري سياسة خصوصية الخدمة وأنت تتحكم في الإرسال."
    )+"</p><p>"+t(
    "You can revoke Contacts access in phone settings. Imported details remain until removed. Use Delete all local data in InviteAll settings to clear saved information. Original contacts and messages in other apps are unaffected.",
    "يمكنك إلغاء إذن جهات الاتصال من إعدادات الهاتف. تبقى التفاصيل المستوردة حتى حذفها. اختر حذف جميع البيانات من إعدادات التطبيق. لا تتأثر جهات الاتصال الأصلية أو الرسائل في التطبيقات الأخرى."
    )+"</p>"+(canActivate() ? "<p>"+t(
    "If you use an activation code, it is tied to a random installation ID that you choose to share. The ID contains no contact or guest details. The app checks the code on your device. Your plan and ID stay on this phone if you delete your other data.",
    "إذا استخدمت رمز تفعيل، فهو مرتبط بمعرّف تثبيت عشوائي تختار مشاركته. لا يحتوي المعرّف على بيانات جهات الاتصال أو الضيوف. يتحقق التطبيق من الرمز على جهازك. تبقى خطتك ومعرّفك على هذا الهاتف إذا حذفت بياناتك الأخرى."
    )+"</p>" : "")+"<p>"+t("Contact us for privacy or support. Please omit guest details.","تواصل معنا للخصوصية أو الدعم دون ذكر بيانات الضيوف.")+"<br><bdi>hello@moregoodthings.in</bdi></p>")
}
