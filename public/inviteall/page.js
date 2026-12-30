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
const stepDescription = $(".step-description");
stepDescription.textContent = steps[0].querySelector("small").textContent;
steps.forEach(
  (step) =>
    (step.onclick = () => {
      steps.forEach((el) =>
        el.setAttribute("aria-pressed", String(el === step)),
      );
      stepDescription.textContent = step.querySelector("small").textContent;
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
const dialog = $("dialog");
const sample = $("#sample");
const guests = [
  { name: "Amal Noor", portrait: 4 },
  { name: "Daniel Lee", portrait: 2 },
  { name: "Hana Ali", portrait: 1 },
];
let choices = [];

function guestPreview({name, portrait}, draft) {
  const first = name.split(" ")[0];
  const greeting = "Dear " + first + ",";
  const message = "We’d love to have you with us on our wedding day, 22 May 2027.";
  const link = "example.com/lana-adam";
  const position = (portrait % 4) * 100 / 3 + "% " + Math.floor(portrait / 4) * 100 / 3 + "%";
  return `
    <div class="guest">
      <span class="portrait" style="background-position:${position}"></span>
      ${name}<small>${draft ? "WhatsApp draft" : "Guest " + (choices.length + 1) + " of " + guests.length}</small>
    </div>
    ${draft ? `
      <div class="draft">
        <div>${greeting}<br><br>${message}<br><br><span>${link}</span></div>
        <p>In the app, you review the draft and tap Send in WhatsApp.</p>
      </div>` : `
      <div class="invitation">
        <div class="seal"><img src="wax.svg" width="36" height="36" alt=""></div>
        <em>${greeting}</em>
        <p>${message}</p>
        <div class="signature">Lana &amp; Adam</div>
        <small>${link}</small>
      </div>`}
    <button class="pill" data-act="${draft ? "sent" : "preview"}">
      <svg aria-hidden="true"><use href="#${draft ? "check" : "send"}"/></svg>
      ${draft ? "Simulate sending" : "Preview WhatsApp draft"}
    </button>
    <div class="secondary">
      ${draft ? '<button data-act="back">Back to invitation</button>' : '<button data-act="skip">Skip guest</button>'}
      ${!draft && choices.length ? '<button data-act="undo">Undo</button>' : ""}
    </div>`;
}

function preview(draft = false) {
  const index = choices.length;
  const sent = choices.filter((x) => x === "sent").length;
  const completed = index === guests.length;
  $("#demo-title").textContent = completed ? "All reviewed" : draft ? "Draft preview" : "Quick Send";
  sample.innerHTML = `
    <div class="progress" aria-hidden="true">
      ${guests.map((_, i) => `<span class="${choices[i] || ""}"></span>`).join("")}
    </div>
    <div class="counts">
      <span>${sent} marked sent</span><span>${index - sent} skipped</span><span>${guests.length - index} left</span>
    </div>
    ${completed ? `
      <div class="invitation">
        <img src="wax.svg" width="52" height="52" alt="">
        <div class="signature">Lana &amp; Adam</div>
        <p>You’ve reviewed all three guests. In InviteAll you can revisit skipped guests at any time.</p>
      </div>
      <button class="pill" data-act="restart">Try again</button>
      <div class="secondary"><button data-act="undo">Undo</button></div>`
      : guestPreview(guests[index], draft)}`;
}
sample.onclick = (e) => {
  const action = e.target.closest("[data-act]")?.dataset.act;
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
