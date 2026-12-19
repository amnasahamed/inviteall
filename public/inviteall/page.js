const $ = (selector) => document.querySelector(selector);
const menu = $("#menu");
function setMenu(open) {
  $("#links").classList.toggle("open", open);
  menu.setAttribute("aria-expanded", String(open));
}
menu.onclick = () => setMenu(menu.getAttribute("aria-expanded") !== "true");
document.addEventListener("click", (e) => {
  if (!menu.contains(e.target)) setMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") setMenu(false);
});
const steps = document.querySelectorAll("[data-screen]");
steps.forEach(
  (step) =>
    (step.onclick = () => {
      steps.forEach((el) =>
        el.setAttribute("aria-pressed", String(el === step)),
      );
      const screen = $("#screen");
      screen.src = step.dataset.screen + ".webp";
      screen.alt = step.querySelector("b").textContent + " in InviteAll";
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
        screen.animate(
          [
            { opacity: 0.3, transform: "translateY(10px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 330 },
        );
    }),
);
const dialog = $("dialog"),
  sample = $("#sample"),
  guests = ["Daniel", "Hana", "Maya"];
let choices = [];
function preview(draft = false) {
  const index = choices.length,
    sent = choices.filter((x) => x === "sent").length;
  const completed = index === guests.length;
  $("#demo-title").textContent = completed
    ? "All reviewed"
    : draft
      ? "Draft preview"
      : "Quick Send";
  const undo = index && !draft ? '<button data-act="undo">Undo</button>' : "";
  sample.innerHTML =
    "<small>" +
    sent +
    " marked sent · " +
    (index - sent) +
    " skipped · " +
    (guests.length - index) +
    " left</small>" +
    (completed
      ? '<div class="note">You’ve reviewed all three guests.<small>In InviteAll you can revisit skipped guests at any time.</small></div><button class="pill" data-act="restart">Try again</button>'
      : '<div class="note"><img src="seal.webp" alt="">Dear ' +
        guests[index] +
        ",<br><br>We’d love to celebrate our wedding with you on 22 May 2027.<br>With love, Lana &amp; Adam<small>example.com/lana-adam</small></div>" +
        (draft
          ? '<p class="hint">In the app, you tap Send in WhatsApp. InviteAll marks the guest as sent when you return.</p><button class="pill" data-act="sent">Simulate sending</button>'
          : '<button class="pill" data-act="preview">Preview WhatsApp draft</button>')) +
    '<div class="actions">' +
    (completed
      ? ""
      : draft
        ? '<button data-act="back">Back</button>'
        : '<button data-act="skip">Skip guest</button>') +
    undo +
    "</div>";
}
sample.onclick = (e) => {
  const action = e.target.dataset.act;
  if (!action) return;
  if (action === "undo") choices.pop();
  if (action === "restart") choices = [];
  if (action === "sent" || action === "skip") choices.push(action);
  preview(action === "preview");
  sample.querySelector(".pill").focus({ preventScroll: true });
};
document.querySelectorAll("[data-demo]").forEach(
  (button) =>
    (button.onclick = () => {
      choices = [];
      preview();
      dialog.showModal();
      dialog.scrollTop = 0;
    }),
);
$(".close").onclick = () => dialog.close();
dialog.onclick = (e) => {
  const rect = dialog.getBoundingClientRect();
  if (
    e.target === dialog &&
    (e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom)
  )
    dialog.close();
};
