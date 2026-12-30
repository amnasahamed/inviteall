const dailyLimit = 10;
// Set only after a signature check, so editing saved data cannot unlock a plan.
let access = null;
const isIphone = () => !!window.webkit?.messageHandlers?.invite;
const canActivate = () => !!activation && (!isIphone() || activation.ios);
function localDay(d = new Date()) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-");
}
const canSignIn = () => canActivate() && !!activation.site;
// Apple allows a plan from an account, but never a typed code.
const canPaste = () => canActivate() && !isIphone();

// App Store and Google Play. Each keeps its own record, which the phone reports
// at every start, so nothing about it is saved here.
const storeIds = {
  pass: "app.inviteall.mobile.pass",
  lifetime: "app.inviteall.mobile.lifetime",
};
const passDays = 90; // Same as website/plans.cjs.
let shop = { offers: [], owned: [] };
function storePlans() {
  return shop.owned.flatMap(({ id, time }) =>
    id === storeIds.lifetime
      ? [{ plan: "lifetime", expires: 0 }]
      : id === storeIds.pass
        ? [{ plan: "pass", expires: Math.floor(time / 1000) + passDays * 86400 }]
        : [],
  );
}
const running = (p) => !p.expires || Date.now() < p.expires * 1000;
const better = (a, b) =>
  !b || (b.expires && (!a.expires || a.expires > b.expires)) ? a : b;
// The best plan from the store, an account or a code. It may have ended.
function plan() {
  const all = storePlans();
  if (canActivate() && access?.snapshot === state) all.push(access);
  return all.reduce((best, p) => better(p, best), null);
}
function unlimited() {
  const p = plan();
  return !!p && running(p);
}
function planName() {
  return plan().plan === "lifetime"
    ? t("Lifetime", "مدى الحياة")
    : t("Wedding Pass", "باقة الزفاف");
}
function expiryDate() {
  return new Date(plan().expires * 1000).toLocaleDateString(
    ar ? "ar" : "en-GB",
    { day: "numeric", month: "short", year: "numeric" },
  );
}
function canBuyPlan(name) {
  if (name === "lifetime") return plan()?.plan !== "lifetime";
  return name === "pass" && !unlimited();
}
function offerButtons() {
  const label = {
    pass: t("Wedding Pass · 90 days", "باقة الزفاف · 90 يومًا"),
    lifetime: t("Lifetime", "مدى الحياة"),
  };
  // The store supplies the price in the buyer's own currency.
  return Object.keys(storeIds)
    .filter(canBuyPlan)
    .map((name) => {
      const offer = shop.offers.find((o) => o.id === storeIds[name]);
      return offer
        ? btn(
            `<span class="offerIcon" aria-hidden="true">${I(name === "pass" ? "CalendarHeart" : "Heart")}</span><span class="offerName">${label[name]}</span><span class="offerDot"> · </span><bdi>${esc(offer.price)}</bdi><span class="flip">${I("ChevronRight")}</span>`,
            `buyPlan('${name}')`,
            "cta offer " + name,
          )
        : "";
    })
    .join("");
}
// The store can take a moment to open, so stop a second tap from starting again.
let buying = false;
function setBuying(on) {
  buying = on;
  document.querySelectorAll("#modal .offer").forEach((b) => (b.disabled = on));
}
function buyPlan(name) {
  if (buying || !canBuyPlan(name)) return;
  setBuying(true);
  native("buy", {
    id: storeIds[name],
    again: name === "pass" && !unlimited(),
  });
}
function receiveStore(value) {
  const same = JSON.stringify(value) === JSON.stringify(shop);
  shop = value;
  refreshPlan();
  if (el("planMeter") && !blocked && !same) showPlan();
}
function receivePurchase(result) {
  setBuying(false);
  if (blocked || result === "cancelled" || result === "done") return;
  if (result === "restored") {
    // StoreKit can return a non-renewing pass after its 90 days have ended.
    const plans = storePlans();
    if (plans.some(running)) return toast(t("Purchases restored", "تمت استعادة المشتريات"));
    if (plans.length) return toast(t("Your Wedding Pass has expired.", "انتهت صلاحية باقة الزفاف."));
    result = "nothing";
  }
  if (result === "restoreFailed")
    return toast(t("Couldn’t restore purchases. Check your connection and try again.", "تعذّرت استعادة المشتريات. تحقق من اتصالك وحاول مجددًا."));
  toast(
    result === "pending"
      ? t(
          "Payment pending. Your plan starts once it’s approved.",
          "الدفع قيد الانتظار. تبدأ خطتك عند الموافقة عليه.",
        )
      : result === "nothing"
        ? t("No purchases to restore", "لا توجد مشتريات لاستعادتها")
        : t(
            "Purchase didn’t finish. Please try again.",
            "لم تكتمل عملية الشراء. حاول مرة أخرى.",
          ),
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
    (plan().expires ? t(" · until ", " · حتى ") + expiryDate() : "") +
    (activation?.mode === "test" ? t(" · Test", " · اختبار") : "")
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
  // The phone may have been offline when the app opened.
  if (!shop.offers.length && !el("planMeter")) native("store");
  const paid = unlimited(),
    offers = offerButtons(),
    ends = plan()?.expires,
    n = remaining();
  const title = paid
    ? planName()
    : n
      ? t("Free plan", "الخطة المجانية")
      : t("Daily limit reached", "بلغت الحد اليومي");
  const caption = paid
    ? ends
      ? t("Unlimited until ", "غير محدود حتى ") + expiryDate()
      : t("Unlimited invitations, for good.", "دعوات غير محدودة مدى الحياة.")
    : n
      ? t("Free invitations left today", "دعوات مجانية متبقية اليوم")
      : t(
          "You’ll have 10 more at midnight.",
          "ستحصل على 10 دعوات أخرى عند منتصف الليل.",
        );
  const expired = !paid && ends;
  sheet(
    title,
    (offers ? `<div class="planOptions">
       <div class="offerHeading"><img src="art/medallion.svg" alt="" width="64" height="64">
         <h3>${t("Unlimited invitations", "دعوات غير محدودة")}</h3>
       </div>
       ${offers}</div>` : "") +
    `<div id="planMeter" data-day="${localDay()}">
       ${offers ? "" : '<img src="art/medallion.svg" width=64 height=64 alt="">'}
       <div class="planBalance"><h2 dir=ltr>${paid ? "∞" : n + " / 10"}</h2><b>${caption}</b></div>
       ${paid ? "" : "<div class=dotsPlan>" + Array.from({ length: dailyLimit }, (_, i) => (i < n ? "<i></i>" : "<i class=used></i>")).join("") + "</div>"}
     </div>` +
      (expired
        ? `<p>${t("Your Wedding Pass ended on ", "انتهت باقة الزفاف في ") + expiryDate()}.</p>`
        : "") +
      `<p class="planTerms">${paid ? t("Your plan works offline. Gift access is checked when online.", "تعمل خطتك دون اتصال. نتحقق من صلاحية الهدايا عند الاتصال بالإنترنت.") : t("You get 10 free invitations a day across all events. Each WhatsApp draft counts when you return, including resends. If you cancel, tap Undo within five seconds.", "لديك 10 دعوات مجانية يوميًا لجميع المناسبات. تُحتسب كل مسودة عند العودة من واتساب، بما فيها إعادة الإرسال. إذا ألغيت، اضغط على تراجع خلال خمس ثوانٍ.")}</p>` +
      `<div class=planLinks>` +
      (offers && !paid
        ? ""
        : canSignIn() && !paid
          ? btn(
              isIphone() ? t("Sign in to restore a plan", "سجّل الدخول لاستعادة خطتك") : t("Sign in with Google", "تسجيل الدخول عبر Google"),
              "googleSignIn()",
              "cta",
            )
          : btn(t("Got it", "حسنًا"), "closeSheet()", "cta")) +
      // A renewed pass is picked up the same way.
      (canSignIn() && (paid ? ends : offers)
        ? btn(
            paid
              ? t("Refresh my plan", "تحديث خطتي")
              : t("Already have a plan? Sign in", "لديك خطة؟ سجّل الدخول"),
            "googleSignIn()",
            "plain",
          )
        : "") +
      (isIphone()
        ? btn(
            t("Restore purchases", "استعادة المشتريات"),
            "native('restore')",
            "plain",
          )
        : "") +
      (canSignIn()
        ? btn(
            t("Manage or delete account", "إدارة الحساب أو حذفه"),
            "native('signin',{url:activation.site+'/account'})",
            "plain",
          )
        : "") +
      (canPaste() && !paid
        ? btn(
            t("Enter an activation code", "إدخال رمز التفعيل"),
            "activationSheet()",
            "plain",
          )
        : "") +
      "</div>",
  );
}
// Store rules: only the store's own prices may appear in the app. Never mention
// the website's prices or that a plan can be bought there.
function installId() {
  if (!state.installId) state.installId = Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  save();
  return state.installId;
}
// Opens the phone's browser. The plan comes back as a signed code for this ID.
function googleSignIn() {
  if (!canSignIn()) return;
  native("signin", {
    url: activation.site + "/connect?device=" + installId() + (isIphone() ? "&ios=1" : ""),
  });
}
let returnedCode = null;
async function receiveCode(code) {
  if (code) returnedCode = code;
  if (!returnedCode || !ready || blocked) return;
  // The paid page opens the app with this, so the buyer never handles a code.
  if (returnedCode === "signin") {
    returnedCode = null;
    return googleSignIn();
  }
  const problem = await acceptCode(returnedCode);
  returnedCode = null;
  if (problem) return toast(problem);
  // An interrupted invitation asks its own question first.
  if (state.interrupted) return toast(planLabel());
  showPlan();
}
function activationSheet() {
  if (!canPaste()) return;
  installId();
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
  if (snapshot.revokedCodes?.includes(clean)) return null;
  const ok = await verifyPlanSignature(sig, ["v2", snapshot.installId, plan, expires]);
  return ok ? { snapshot, plan, expires: +expires, code: clean } : null;
}
async function verifyPlanSignature(sig, fields) {
  try {
    const key = await crypto.subtle.importKey(
      "jwk", activation.key, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"],
    );
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" }, key,
      Uint8Array.from(atob(sig), c => c.charCodeAt(0)),
      new TextEncoder().encode(["InviteAll", activation.mode, ...fields].join(":")),
    );
  } catch {
    return false;
  }
}

// Only a signed decision for this exact installation, code and request may
// take away offline access. No guest data ever enters the native request.
let checkingPlan = null, statusTimer, statusRetry = 15000, planPaused = false;
function stopPlanCheck() {
  clearTimeout(statusTimer);
  checkingPlan = null;
}
function checkPlan(reconnect = false) {
  if (blocked || !ready || planPaused || !canSignIn() || access?.snapshot !== state ||
      !running(access) || !access.code || state.planCode !== access.code) return;
  if (!reconnect && checkingPlan?.target === access) return;
  stopPlanCheck();
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)),
    x => x.toString(16).padStart(2,"0")).join("");
  checkingPlan = { nonce, target:access };
  statusTimer = setTimeout(() => planResponse({nonce}), 20000);
  native("checkPlan", { nonce, device:state.installId, code:access.code });
}
async function planResponse(result) {
  const request = checkingPlan;
  if (!request || request.nonce !== result?.nonce) return;
  const { nonce, target } = request;
  const device = target.snapshot.installId;
  const matches = () => request === checkingPlan && target === access &&
    state === target.snapshot && state.planCode === target.code && state.installId === device;
  if (!matches()) return;
  const { status, proof, replacement } = result;
  if (status === "revoked" && typeof replacement === "string" &&
      await verifyPlanSignature(proof, ["revoked",device,nonce,target.code,replacement])) {
    const next = replacement ? await readCode(target.snapshot, replacement) : null;
    if (!matches()) return;
    if (!replacement || (next && next.code !== target.code)) {
      stopPlanCheck();
      statusRetry = 15000;
      if (!state.revokedCodes) state.revokedCodes = [];
      state.revokedCodes.push(target.code);
      access = next;
      if (next) state.planCode = next.code;
      else delete state.planCode;
      save();
      if (!blocked) {
        refreshPlan();
        if (el("planMeter")) showPlan();
        toast(unlimited() ? t("Your premium plan has changed.", "تغيّرت خطتك المميزة.")
          : t("Your complimentary access has ended.", "انتهت صلاحية خطتك المجانية."));
      }
      if (next) checkPlan();
      return;
    }
  }
  if (!matches()) return;
  stopPlanCheck();
  const success = status === "unchanged";
  statusTimer = setTimeout(checkPlan, success ? 300000 : statusRetry);
  statusRetry = success ? 15000 : Math.min(300000, statusRetry * 2);
}
async function restorePlan() {
  stopPlanCheck();
  const snapshot = state;
  access = null;
  const found = await readCode(snapshot, snapshot.planCode);
  if (found && state === snapshot && !access) {
    access = found;
    refreshPlan();
    checkPlan();
  }
}
async function applyCode() {
  const problem = await acceptCode(el("planCode").value);
  if (!problem) showPlan();
  else if (el("planError")) el("planError").textContent = problem;
}
// Returns what went wrong, or an empty string.
async function acceptCode(code) {
  const snapshot = state;
  const found = await readCode(snapshot, code);
  if (!found || state !== snapshot || snapshot.revokedCodes?.includes(found.code))
    return t(
      "This code doesn’t match this phone. Check that you copied all of it.",
      "الرمز لا يطابق هذا الهاتف. تأكد من نسخه كاملًا.",
    );
  if (found.expires && Date.now() >= found.expires * 1000)
    return t("This code has expired.", "انتهت صلاحية هذا الرمز.");
  // Keep the strongest website entitlement independently of StoreKit/Play.
  // plan() combines them even when a store purchase expires or is refunded.
  if (access?.snapshot !== snapshot || better(found, access) === found) {
    access = found;
    snapshot.planCode = found.code;
    checkPlan();
  }
  save();
  if (!blocked) render();
  return "";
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
    "For automatic covers, your phone requests the invitation link and its preview image directly from their hosts. Those requests include no guest list or message. The cover is saved on this device.",
    "لإظهار الغلاف تلقائيًا، يطلب هاتفك رابط الدعوة وصورة المعاينة مباشرة من المواقع المستضيفة لهما دون إرسال قائمة الضيوف أو نص الرسالة. يُحفظ الغلاف على هذا الجهاز."
    )+"</p><p>"+t(
    "A backup is a password-protected file that you create and save where you choose. We never receive the file or its password.",
    "النسخة الاحتياطية ملف محمي بكلمة مرور تنشئه وتحفظه حيث تختار. لا نتلقى الملف ولا كلمة المرور."
    )+"</p><p>"+t(
    "Opening a draft shares the selected number and message with WhatsApp or WhatsApp Business, even if you cancel. The messaging service’s privacy policy applies. You control sending.",
    "عند فتح المسودة تتم مشاركة الرقم المحدد والرسالة مع واتساب أو واتساب للأعمال حتى لو ألغيت الإرسال. تسري سياسة خصوصية الخدمة وأنت تتحكم في الإرسال."
    )+"</p><p>"+t(
    "You can revoke Contacts access in phone settings. Imported details remain until removed. Use Delete all local data in InviteAll settings to clear saved information. Original contacts and messages in other apps are unaffected.",
    "يمكنك إلغاء إذن جهات الاتصال من إعدادات الهاتف. تبقى التفاصيل المستوردة حتى حذفها. اختر حذف جميع البيانات من إعدادات التطبيق. لا تتأثر جهات الاتصال الأصلية أو الرسائل في التطبيقات الأخرى."
    )+"</p>"+(canPaste() ? "<p>"+t(
    "If you use an activation code, it is tied to a random installation ID that you choose to share. The ID contains no contact or guest details. The app checks the code on your device. Your plan and ID stay on this phone if you delete your other data.",
    "إذا استخدمت رمز تفعيل، فهو مرتبط بمعرّف تثبيت عشوائي تختار مشاركته. لا يحتوي المعرّف على بيانات جهات الاتصال أو الضيوف. يتحقق التطبيق من الرمز على جهازك. تبقى خطتك ومعرّفك على هذا الهاتف إذا حذفت بياناتك الأخرى."
    )+"</p>" : "")+(canSignIn() ? "<p>"+t(
    "For an account plan or activation code, the app sends your random installation ID and signed code to InviteAll to check for revoked gifts when online. We keep a code fingerprint linked to the plan. No guest details are sent.",
    "للتحقق من إلغاء الخطط المُهداة عند الاتصال بالإنترنت، يرسل التطبيق معرّف التثبيت العشوائي ورمز التفعيل الموقّع إلى InviteAll. نحتفظ ببصمة الرمز المرتبطة بالخطة ولا نرسل بيانات الضيوف."
    )+"</p><p>"+t(
    "Sign-in is optional. We store your Google ID and email or a private passkey identifier and public key, your plan and up to three random installation IDs for restoration. To delete the account, open Your plan and choose Manage or delete account.",
    "تسجيل الدخول اختياري. لاستعادة خطتك نحتفظ بمعرّف Google وبريدك أو معرّف مفتاح المرور ومفتاحه العام وخطتك وما يصل إلى ثلاثة معرّفات تثبيت عشوائية. لحذف الحساب، افتح خطتك واختر إدارة الحساب أو حذفه."
    )+"</p>" : "")+"<p>"+t(
    "If you buy a plan in the app, the App Store or Google Play handles the payment. We don’t receive your payment details.",
    "إذا اشتريت خطة داخل التطبيق، يتولى App Store أو Google Play الدفع. لا نتلقى بيانات الدفع الخاصة بك."
    )+"</p><p>"+t("Contact us for privacy or support. Please omit guest details.","تواصل معنا للخصوصية أو الدعم دون ذكر بيانات الضيوف.")+"<br><bdi>hello@moregoodthings.in</bdi></p>")
}
