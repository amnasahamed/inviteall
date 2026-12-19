const dailyLimit = 10;
let paidSnapshot = null;
function localDay(d = new Date()) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-");
}
function lifetime() {
  return !!pilotKey && paidSnapshot === state;
}
function remaining() {
  return state.usage?.day === localDay()
    ? Math.max(0, dailyLimit - state.usage.count)
    : dailyLimit;
}
function countReturn(day) {
  if (lifetime() || day !== localDay()) return null;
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
  return lifetime()
    ? t("Unlimited · Test", "غير محدود · اختبار")
    : t(remaining() + " free today", "المتبقي اليوم " + remaining());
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
  const paid = lifetime(),
    n = remaining();
  const title = paid
    ? t("Lifetime access", "وصول مدى الحياة")
    : n
      ? t("Free plan", "الخطة المجانية")
      : t("Daily limit reached", "بلغت الحد اليومي");
  const caption = paid
    ? t(
        "Unlimited invitations on this test device.",
        "دعوات غير محدودة على جهاز الاختبار هذا.",
      )
    : n
      ? t("Free invitations left today", "دعوات مجانية متبقية اليوم")
      : t(
          "You’ll have 10 more at midnight.",
          "ستحصل على 10 دعوات أخرى عند منتصف الليل.",
        );
  sheet(
    title,
    `<div id="planMeter" data-day="${localDay()}"><img src="art/icon.png" width=64 height=64 alt=""><h2 dir=ltr>${paid ? "∞" : n + " / 10"}</h2><b>${caption}</b>${paid ? "" : "<div class=dotsPlan>" + Array.from({ length: 10 }, (_, i) => (i < n ? "<i></i>" : "<i class=used></i>")).join("") + "</div>"}</div><p>${paid ? t("Test purchase only. No payment was taken.", "عملية تجريبية فقط. لم يتم تحصيل أي مبلغ.") : t("You get 10 free invitations a day across all events. Each WhatsApp draft counts when you return, including resends. If you cancel, tap Undo within five seconds.", "لديك 10 دعوات مجانية يوميًا لجميع المناسبات. تُحتسب كل مسودة عند العودة من واتساب، بما فيها إعادة الإرسال. إذا ألغيت، اضغط على تراجع خلال خمس ثوانٍ.")}</p>` +
      btn(t("Got it", "حسنًا"), "closeSheet()", "cta") +
      (!paid && pilotKey
        ? btn(
            t("Test lifetime access", "اختبار الوصول مدى الحياة"),
            "pilotSheet()",
            "plain",
          )
        : ""),
  );
}
function pilotSheet() {
  if (!pilotKey) return;
  state.pilotId ||= Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  save();
  sheet(
    t("Test lifetime access", "اختبار الوصول مدى الحياة"),
    `<p>${t("India · ₹499 once. Copy this installation ID into the test checkout, then paste the test receipt below.", "الهند · ٤٩٩ روبية لمرة واحدة. انسخ معرّف التثبيت للدفع التجريبي ثم ألصق الإيصال أدناه.")}</p>` +
      btn(
        "<bdi>" + state.pilotId + "</bdi> " + I("Copy"),
        "native('copy',{text:state.pilotId})",
        "plain",
      ) +
      `<input id=pilotProof dir=ltr maxlength=88 placeholder="${t("Test receipt", "إيصال الاختبار")}"><p id=pilotError role=alert></p>` +
      btn(t("Verify receipt", "تحقق من الإيصال"), "applyPilot()", "cta"),
  );
}
async function verifyPilot(snapshot, proof) {
  if (!pilotKey || !proof || !snapshot.pilotId) return false;
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      pilotKey,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      Uint8Array.from(atob(proof), (c) => c.charCodeAt(0)),
      new TextEncoder().encode("InviteAll:test:v1:" + snapshot.pilotId),
    );
    if (ok && state === snapshot) {
      paidSnapshot = snapshot;
      snapshot.pilotProof = proof;
      return true;
    }
  } catch {}
  return false;
}
async function applyPilot() {
  if (await verifyPilot(state, el("pilotProof").value.trim())) {
    save();
    render();
    showPlan();
  } else if (el("pilotError"))
    el("pilotError").textContent = t(
      "Couldn’t verify this receipt on this device.",
      "تعذر التحقق من الإيصال على هذا الجهاز.",
    );
}
