// Keep business actions synchronous. Only the visual feedback waits for animation.
const interactions = (() => {
  const one = (selector) => document.querySelector(selector);
  const spring = "cubic-bezier(.19,1.32,.34,1)";
  function slide(node, sign) {
    const x = sign * (ar ? -1 : 1) * 32;
    motion.play(
      node,
      [
        {
          opacity: 0.34,
          transform: sign ? `translateX(${x}px)` : "translateY(9px)",
        },
        { opacity: 1, transform: "none" },
      ],
      285,
    );
  }
  function enter(previous) {
    const order = [
      "welcome",
      "setup",
      "privacy",
      "home",
      "contacts",
      "settings",
      "guests",
      "quick",
      "form",
    ];
    const sign =
      previous && previous !== "locked"
        ? Math.sign(order.indexOf(page) - order.indexOf(previous))
        : 0;
    slide(one("#app main"), sign);
    if (page === "form")
      motion.play(
        one("#paper .station"),
        [
          { opacity: 0.5, transform: "scale(.96)" },
          { opacity: 1, transform: "none" },
        ],
        380,
        spring,
      );
    if (page === "guests" || page === "contacts") listIn();
  }
  function listIn() {
    if (motion.reduced() || !el("list")) return;
    const view = el("list").getBoundingClientRect();
    let delay = 0;
    for (const item of el("list").querySelectorAll("[data-guest]")) {
      const b = item.getBoundingClientRect();
      if (b.top > view.bottom || delay > 120) break;
      if (b.bottom <= view.top) continue;
      motion.play(
        item,
        [
          { opacity: 0.25, translate: "0 9px" },
          { opacity: 1, translate: "0 0" },
        ],
        230,
        "ease-out",
        delay,
      );
      delay += 24;
    }
  }
  function editorStep(direction) {
    slide(el("evForm"), direction);
    motion.play(
      one("#evForm .monogram"),
      [{ transform: "rotate(-18deg) scale(.72)" }, { transform: "none" }],
      420,
      spring,
    );
    motion.play(
      one(".foot .cta"),
      [{ scale: ".96" }, { scale: "1" }],
      300,
      spring,
    );
    motion.tap();
  }
  let previewTimer;
  function updatedPreview(node) {
    clearTimeout(previewTimer);
    if (motion.reduced()) return;
    previewTimer = setTimeout(() => {
      if (!node?.isConnected || blocked) return;
      const focus = node.querySelector(".msg,h2");
      motion.play(
        focus,
        [
          { opacity: 0.64, translate: "0 4px" },
          { opacity: 1, translate: "0 0" },
        ],
        220,
      );
    }, 160);
  }
  function roll(node, from, to) {
    if (!node || from === to || motion.reduced()) return;
    const sign = from < to ? 1 : -1;
    node.textContent = "";
    const reel = document.createElement("span");
    reel.className = "reel";
    const old = document.createElement("span");
    old.className = "oldCount";
    old.setAttribute("aria-hidden", "true");
    old.textContent = String(from);
    const current = document.createElement("span");
    current.textContent = String(to);
    reel.append(old, current);
    node.append(reel);
    const options = [300, "cubic-bezier(.2,.75,.22,1)"];
    motion.play(
      old,
      [
        { transform: "none", opacity: 1 },
        { transform: `translateY(${-sign * 110}%)`, opacity: 0 },
      ],
      ...options,
    );
    const animation = motion.play(
      current,
      [
        { transform: `translateY(${sign * 110}%)`, opacity: 0.1 },
        { transform: "none", opacity: 1 },
      ],
      ...options,
    );
    const clear = () => {
      if (reel.parentNode === node) node.textContent = String(to);
    };
    animation.onfinish = animation.oncancel = clear;
  }
  function setCount(n) {
    const btn = el("pickCount");
    const before = btn.querySelector(".pickedTotal");
    const from = before ? Number(before.dataset.value) : n;
    const label = selection.initial ? t("Add guests", "إضافة ضيوف") :
      selection.batch ? t("Apply", "تطبيق") : t("Save guest list", "حفظ القائمة");
    btn.innerHTML = `${label} · <span class=pickedTotal data-value="${n}">${n}</span>`;
    if (before && from !== n) {
      motion.tap();
      roll(btn.querySelector(".pickedTotal"), from, n);
      motion.play(btn, [{ scale: ".975" }, { scale: "1" }], 270, spring);
    }
  }
  function readCounts() {
    return [
      Number(one(".reviewNumber")?.dataset.value || 0),
      Number(one(".queueNumber")?.dataset.value || 0),
    ];
  }
  function progress(event, before, guestBefore, status, undo) {
    const [remaining, sent, skipped] = count(event);
    const total = remaining + sent + skipped;
    const now = sent + skipped;
    roll(one(".reviewNumber"), before, now);
    const left = one(".queueNumber");
    if (left) roll(left, guestBefore, +left.textContent);
    if (undo || !status || now <= before || !remaining || total < 4) return "";
    const milestone = [75, 50, 25].find(
      (m) => before * 100 < total * m && now * 100 >= total * m,
    );
    if (!milestone) return "";
    if (event.milestones == null) event.milestones = [];
    if (event.milestones.includes(milestone)) return "";
    event.milestones.push(milestone);
    save();
    const meter = one(".track");
    const reviewNumber = one(".reviewNumber");
    if (reviewNumber) motion.play(reviewNumber, [
      { color: "var(--ink)" },
      { color: "var(--accent)", offset: .22 },
      { color: "var(--ink)" },
    ], 800);
    motion.play(
      meter,
      [{ scale: "1 1" }, { scale: "1 1.65" }, { scale: "1 1" }],
      540,
    );
    if (!motion.reduced() && meter) {
      const flare = document.createElement("span");
      flare.className = "milestone";
      flare.setAttribute("aria-hidden", "true");
      flare.textContent = "✦";
      // Keep the ornament local to the reached milestone, outside the tap targets.
      for (const direction of [-1, 1]) {
        const sparkle = document.createElement("i");
        sparkle.textContent = "✦";
        flare.append(sparkle);
        motion.play(sparkle, [
          { opacity: 0, transform: "scale(.2)" },
          { opacity: 1, offset: .45 },
          { opacity: 0, transform: `translate(${direction * 14}px, -8px) scale(.5)` },
        ], 680, "ease-out", 70);
      }
      flare.style.insetInlineStart = `${(100 * now) / total}%`;
      meter.append(flare);
      const a = motion.play(
        flare,
        [
          { opacity: 0, transform: "scale(.2)" },
          {
            opacity: 1,
            offset: 0.42,
            transform: "translateY(-7px) scale(1.2)",
          },
          {
            opacity: 0,
            transform: "translateY(-22px) rotate(40deg) scale(.8)",
          },
        ],
        820,
        "ease-out",
      );
      a.oncancel = a.onfinish = () => flare.remove();
    }
    return milestone + "% " + t("reviewed", "تمت المراجعة");
  }
  function returned(g) {
    const note = one("#toast .between");
    if (!note) return;
    note.insertAdjacentHTML("afterbegin", av(g));
    const avatar = note.firstElementChild;
    avatar.setAttribute("aria-hidden", "true");
    motion.play(
      avatar,
      [
        { opacity: 0, transform: "translateY(-15px) scale(.55)" },
        { opacity: 1, transform: "none" },
      ],
      430,
      spring,
      90,
    );
    motion.play(
      one("#swipe .noteCard .av"),
      [{ scale: ".8" }, { scale: "1" }],
      350,
      spring,
      160,
    );
  }
  function error(node) {
    if (!node || blocked) return;
    motion.tap("warning");
    motion.play(
      node,
      [0, -5, 4, -3, 2, 0].map((x) => ({ translate: `${x}px 0` })),
      310,
      "ease-out",
    );
  }
  // Move the departing panel out of the active dialog tree. Drop identifiers and
  // form names so a newly opened sheet can never read an outgoing control.
  function leaveSheet() {
    const shade = el("shade");
    if (!shade || blocked || motion.reduced()) return;
    const dialog = shade.querySelector("dialog");
    const top = dialog.scrollTop;
    const out = document.createElement("div");
    out.className = "outPanel";
    out.style.height = dialog.offsetHeight + "px";
    const transform = getComputedStyle(dialog).transform;
    shade.inert = true;
    shade.setAttribute("aria-hidden", "true");
    shade.className = "outShade";
    shade.removeAttribute("id");
    out.append(...dialog.childNodes);
    dialog.replaceWith(out);
    shade.querySelectorAll("[id],[name]").forEach((n) => {
      n.removeAttribute("id");
      n.removeAttribute("name");
    });
    el("phone").append(shade);
    out.scrollTop = top;
    motion.play(
      out,
      [{ transform }, { transform: "translateY(100%)" }],
      235,
      "cubic-bezier(.5,0,.75,.45)",
    );
    const a = motion.play(
      shade,
      [{ opacity: 1 }, { opacity: 0 }],
      235,
      "ease-in",
    );
    a.onfinish = a.oncancel = () => shade.remove();
  }
  function connectSheet() {
    const shade = el("shade"),
      dialog = shade.querySelector("dialog"),
      bar = dialog.querySelector(".sheetTop");
    let origin;
    bar.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0 || e.target.closest("button")) return;
      dialog.getAnimations?.().forEach((a) => a.cancel());
      origin = { y: e.clientY, id: e.pointerId, time: e.timeStamp };
      bar.setPointerCapture(e.pointerId);
    };
    bar.onpointermove = (e) => {
      if (e.pointerId !== origin?.id) return;
      const shift = Math.max(0, e.clientY - origin.y);
      if (!motion.reduced()) dialog.style.transform = `translateY(${shift}px)`;
    };
    bar.onpointerup =
      bar.onpointercancel =
      bar.onlostpointercapture =
        (e) => {
          if (e.pointerId !== origin?.id) return;
          const delta = e.clientY - origin.y,
            elapsed = Math.max(1, e.timeStamp - origin.time);
          origin = null;
          if (
            e.type === "pointerup" &&
            (delta > Math.min(106, dialog.offsetHeight * 0.3) ||
              (delta > 42 && delta / elapsed > 0.65))
          ) {
            motion.tap("soft");
            if (dismissSheet()) return;
          }
          const from = dialog.style.transform;
          dialog.style.transform = "";
          if (from)
            motion.play(
              dialog,
              [{ transform: from }, { transform: "none" }],
              340,
              spring,
            );
        };
  }
  function skeleton() {
    return `<div class="loadingRows" aria-hidden="true">${"<div><i></i><span></span></div>".repeat(3)}</div>`;
  }
  let lastInvalid = 0;
  document.addEventListener(
    "invalid",
    (e) => {
      if (performance.now() - lastInvalid < 350 && lastInvalid) return;
      lastInvalid = performance.now();
      error(e.target);
      e.target.setAttribute("aria-invalid", "true");
    },
    true,
  );
  document.addEventListener("input", (e) =>
    e.target.removeAttribute("aria-invalid"),
  );
  document.addEventListener(
    "change",
    (e) => {
      if (e.target.matches("select:not(#motionChoice)")) {
        motion.tap();
        motion.play(e.target, [{ scale: ".98" }, { scale: "1" }], 285, spring);
      }
      if (e.target.matches("input[type=checkbox],input[type=radio]")) {
        motion.play(
          e.target,
          [{ scale: ".75" }, { scale: "1.22" }, { scale: "1" }],
          290,
        );
        if (!e.target.closest("#choices")) motion.tap();
      }
    },
    true,
  );
  document.addEventListener(
    "click",
    (e) => {
      const button = e.target.closest("button");
      if (!button || button.disabled || button.closest(".outShade") || blocked)
        return;
      if (button.matches("nav button:not(.on), .themes button,.outline"))
        motion.tap();
      if (!button.matches(".coverButton,.faces,.item,.grow,.pref"))
        motion.play(button, [{ scale: ".96" }, { scale: "1" }], 290, spring);
    },
    true,
  );
  return {
    readCounts,
    enter,
    editorStep,
    updatedPreview,
    setCount,
    progress,
    returned,
    error,
    leaveSheet,
    connectSheet,
    skeleton,
    listIn,
    roll,
  };
})();
