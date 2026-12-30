// Animate only the visible UI. State changes and native launches never wait for motion.
const motion = (() => {
  const system = matchMedia("(prefers-reduced-motion: reduce)");
  // Older Android WebViews throw on partial keyframes during navigation.
  const supportsMotion = CSS.supports("translate", "0 1px") && !!document.getAnimations;
  const reduced = () => !supportsMotion || system.matches || state.reduceMotion;
  const one = (s) => document.querySelector(s);
  const spring = "cubic-bezier(.22,1.36,.38,1)";
  function play(
    node,
    frames,
    duration = 310,
    easing = "cubic-bezier(.2,.8,.2,1)",
    delay = 0,
  ) {
    if (!node || reduced()) return;
    return node.animate(frames, { duration, easing, delay, fill: "backwards" });
  }
  function tap(kind = "selection") {
    if (state.haptics !== false && !blocked) native("feedback", { kind });
  }
  function cleanup() {
    document
      .querySelectorAll(".fleck,.depart,.outShade")
      .forEach((n) => n.remove());
  }
  // Cycle a view of pending people without sorting the actual queue.
  let portraitTimer;
  function stopPortraits() {
    clearInterval(portraitTimer);
    portraitTimer = undefined;
  }
  function rotatePortraits() {
    stopPortraits();
    const strip = one(".faces[data-event]");
    if (!strip || reduced() || document.hidden || blocked) return;
    const event = eventBy(+strip.dataset.event);
    const pool = members(event).filter((g) => !stat(g, event));
    // All four visible portraits already fit. For larger lists, show a
    // short sample and then stop rendering while the dashboard is idle.
    if (pool.length <= 4) return;
    let head = 4;
    portraitTimer = setInterval(() => {
      if (!strip.isConnected || reduced() || blocked) return stopPortraits();
      if (el("shade") || document.hidden || strip.matches(":active")) return;
      const nodes = [...strip.querySelectorAll(".av:not(.more)")];
      const step =
        nodes[1].getBoundingClientRect().left -
        nodes[0].getBoundingClientRect().left;
      const outgoing = nodes.shift();
      const out = play(
        outgoing,
        [
          { transform: "none", opacity: 1 },
          {
            transform: `translate(${-step * 0.36}px,-9px) scale(.65)`,
            opacity: 0,
          },
        ],
        220,
      );
      if (out)
        out.onfinish = () => {
          if (!strip.isConnected || reduced() || blocked) return;
          outgoing.remove();
          const extra = strip.querySelector(".more");
          const next = av(pool[head++]);
          if (head >= Math.min(pool.length, 8)) stopPortraits();
          if (extra) extra.insertAdjacentHTML("beforebegin", next);
          else strip.insertAdjacentHTML("beforeend", next);
          nodes.forEach((n) =>
            play(
              n,
              [{ transform: `translateX(${step}px)` }, { transform: "none" }],
              440,
            ),
          );
          play(
            extra ? extra.previousElementSibling : strip.lastElementChild,
            [
              {
                transform: `translate(${step * 0.42}px,7px) scale(.55)`,
                opacity: 0,
              },
              { transform: "none", opacity: 1 },
            ],
            490,
            spring,
          );
        };
    }, 3500);
  }
  document.addEventListener("visibilitychange", rotatePortraits);
  function preferences() {
    document.documentElement.classList.toggle("still", !!reduced());
    if (reduced()) {
      cleanup();
      document.getAnimations?.().forEach((a) => a.cancel());
    }
  }
  system.addEventListener("change", () => {
    preferences();
    rotatePortraits();
  });
  function toggle(key) {
    const top = one("main").scrollTop;
    state[key] = key === "haptics" ? state[key] === false : !state[key];
    tap();
    if (key === "haptics" && one(".pref")) {
      one(".pref").setAttribute("aria-checked", String(state.haptics));
      save();
      return;
    }
    render();
    one("main").scrollTop = top;
  }
  function burst(target) {
    if (reduced() || !target) return;
    const box = target.getBoundingClientRect();
    const frame = el("phone").getBoundingClientRect();
    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI) / 7,
        r = 65 + ((i * 23) % 56);
      const n = document.createElement("span");
      n.className = "fleck";
      n.setAttribute("aria-hidden", "true");
      n.textContent = i % 3 ? "♥" : "✦";
      n.style.cssText = `left:${box.left - frame.left + box.width / 2}px;top:${box.top - frame.top + box.height / 2}px;color:${["#df264a", "#ff869a", "#df9c50"][i % 3]};font-size:${11 + (i % 7)}px`;
      el("phone").append(n);
      const end = `translate(${Math.cos(a) * r}px,${Math.sin(a) * r - 18}px) rotate(${i % 2 ? 32 : -35}deg)`;
      play(
        n,
        [
          { transform: "scale(.2)", opacity: 0 },
          { opacity: 1, offset: 0.22 },
          { transform: end, opacity: 0 },
        ],
        640 + i * 13,
        "ease-out",
      ).onfinish = () => n.remove();
    }
  }
  function mount(previous) {
    preferences();
    // Present a complete first screen while the WebView loads fonts and art.
    // Keep navigation and user-triggered effects, including taps on the seal.
    const launch = previous === undefined;
    el("app").toggleAttribute("data-launch", launch);
    const enter = !launch && previous !== page;
    if (enter) {
      cleanup();
      interactions.enter(previous);
      play(
        one("nav .on span"),
        [{ transform: "scale(.7)" }, { transform: "scale(1)" }],
        380,
        spring,
      );
      document.querySelectorAll(".reviewRows .stat").forEach((item, index) =>
        play(item, [
          { opacity: .2, translate: "0 6px" },
          { opacity: 1, translate: "0 0" },
        ], 270, "ease-out", 60 + index * 50),
      );
      document
        .querySelectorAll(".track div")
        .forEach((bar) =>
          play(bar, [{ width: "0%" }, { width: bar.style.width }], 550),
        );
    }
    if (!launch) rotatePortraits();
    if (enter) {
      document.querySelectorAll(".faces .av").forEach((n, i) =>
        play(
          n,
          [
            { transform: "translateY(12px) scale(.5)", opacity: 0 },
            { transform: "none", opacity: 1 },
          ],
          440,
          spring,
          80 + i * 65,
        ),
      );
      play(
        one(".wedding .monogram"),
        [
          { transform: "rotate(-12deg) scale(.55)", opacity: 0 },
          { transform: "none", opacity: 1 },
        ],
        580,
        spring,
        130,
      );
    }
    const seal = one(".orbit .seal");
    if (seal) {
      const pulse = () =>
        play(
          seal,
          [
            { transform: "rotate(-12deg) scale(.7)" },
            { transform: "rotate(-7deg) scale(1)" },
          ],
          520,
          spring,
        );
      seal.onclick = () => {
        tap("soft");
        pulse();
        burst(seal);
      };
      if (enter) {
        pulse();
        document.querySelectorAll(".orbit .face,.orbit i").forEach((n, i) => {
          const b = n.getBoundingClientRect(),
            c = seal.parentElement.getBoundingClientRect();
          const end = getComputedStyle(n).transform;
          play(
            n,
            [
              {
                opacity: 0,
                transform: `translate(${(c.left + c.width / 2 - b.left - b.width / 2) * 0.65}px,${(c.top + c.height / 2 - b.top - b.height / 2) * 0.65}px) ${end} scale(.25)`,
              },
              { opacity: 1, transform: end },
            ],
            510,
            spring,
            70 + i * 48,
          );
        });
      }
    }
    if (el("swipe")) drag(one("#swipe .noteCard"));
  }
  function drag(card, demo) {
    let origin,
      armed = false;
    const stamp = document.createElement("span");
    stamp.className = "stamp";
    stamp.setAttribute("aria-hidden", "true");
    card.parentElement.prepend(stamp);
    card.onpointerdown = (e) => {
      if (
        !e.isPrimary ||
        e.button !== 0 ||
        e.target.closest("button,a") ||
        pending
      )
        return;
      origin = { id: e.pointerId, x: e.clientX, y: e.clientY };
      card.setPointerCapture(e.pointerId);
    };
    card.onpointermove = (e) => {
      if (origin?.id !== e.pointerId) return;
      const dx = e.clientX - origin.x,
        dy = e.clientY - origin.y;
      if (!origin.horizontal) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 7) return;
        if (Math.abs(dx) <= Math.abs(dy)) {
          origin = null;
          return;
        }
        origin.horizontal = true;
        card.getAnimations?.().forEach((a) => a.cancel());
      }
      const amount = Math.min(Math.abs(dx) / 66, 1);
      if (!reduced()) {
        stamp.style.scale = String(.88 + .12 * amount);
        card.parentElement?.style.setProperty("--reveal", String(amount));
      }
      if (!armed && amount === 1) tap();
      armed = amount === 1;
      stamp.textContent = dx > 0 ? t("Open", "فتح") : t("Skip", "تخطّي");
      stamp.dataset.send = dx > 0;
      stamp.style.opacity = String(0.35 + 0.65 * amount);
      if (!reduced())
        card.style.transform = `translateX(${dx * 0.83}px) rotate(${dx * 0.045}deg)`;
    };
    card.onpointercancel =
      card.onlostpointercapture =
      card.onpointerup =
        (e) => {
          if (origin?.id !== e.pointerId) return;
          const dx = e.clientX - origin.x;
          const commit =
            e.type === "pointerup" &&
            origin.horizontal &&
            Math.abs(dx) >= 66 &&
            card.isConnected;
          origin = null;
          armed = false;
          card.parentElement?.style.removeProperty("--reveal");
          stamp.style.scale = "";
          stamp.style.opacity = 0;
          if (commit && demo) {
            card.style.transform = "";
            return demo(dx > 0);
          }
          if (commit && dx < 0) return mark(listData()[0].id, 2);
          const start = card.style.transform;
          card.style.transform = "";
          if (start)
            play(
              card,
              [{ transform: start }, { transform: "none" }],
              350,
              spring,
            );
          if (commit) handoff(listData()[0].id);
        };
  }
  // Capture just the viewport before the list is rebuilt, then interpolate the row positions.
  function snapshot(id) {
    if (reduced()) return () => {};
    const list = el("list"),
      skipped = one(".track div:last-of-type")?.style.width,
      bar = one(".track div"),
      width = bar?.style.width;
    const old = one("#swipe .noteCard") || one(`[data-guest="${id}"]`);
    const rows = new Map();
    function visible(fn) {
      if (!list) return;
      const view = el("list").getBoundingClientRect();
      const items = el("list").querySelectorAll("[data-guest]");
      let lo = 0,
        hi = items.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (items[mid].getBoundingClientRect().bottom <= view.top) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < items.length; i++) {
        const n = items[i];
        const b = n.getBoundingClientRect();
        if (b.top > view.bottom) break;
        if (b.bottom > view.top) fn(n, b);
      }
    }
    visible((n, b) => rows.set(n.dataset.guest, b.top));
    const rect = (el("swipe") || old)?.getBoundingClientRect();
    const initial = old?.style.transform || "none";
    return (status, undo = false) => {
      const next = one(".track div");
      if (next && skipped)
        play(
          next.nextElementSibling,
          [{ width: skipped }, { width: next.nextElementSibling.style.width }],
          450,
        );
      if (next && width && width !== next.style.width) {
        play(next, [{ width }, { width: next.style.width }], 450);
        play(
          next.parentElement.previousElementSibling.lastElementChild,
          [{ transform: "scale(1.22)" }, { transform: "none" }],
          360,
          spring,
        );
      }
      const card = one("#swipe .noteCard");
      if (
        old &&
        !undo &&
        (page === "quick" ||
          (rows.has(String(id)) && !one(`[data-guest="${id}"]`)))
      ) {
        const parent = el("phone"),
          base = parent.getBoundingClientRect();
        old.classList.add("depart");
        old.inert = true;
        old.removeAttribute("data-guest");
        old.style.cssText = `width:${rect.width}px;height:${rect.height}px;left:${rect.left - base.left}px;top:${rect.top - base.top}px`;
        parent.append(old);
        const sign = status === 1 ? 1 : -1;
        play(
          old,
          [
            { opacity: 1, transform: initial },
            {
              opacity: 0,
              transform: `translateX(${sign * (list ? 38 : 110)}%) rotate(${sign * (list ? 0 : 8)}deg)`,
            },
          ],
          235,
          "ease-in",
        ).onfinish = () => old.remove();
      }
      visible((n, b) => {
        const y = rows.get(n.dataset.guest);
        if (y != null && y !== b.top)
          play(
            n,
            [
              { transform: `translateY(${y - b.top}px)` },
              { transform: "none" },
            ],
            300,
          );
        if (undo && n.dataset.guest === String(id))
          play(
            n,
            [
              { opacity: 0.35, transform: "translateX(-36px)" },
              { opacity: 1, transform: "none" },
            ],
            380,
            spring,
          );
      });
      play(
        card,
        [
          {
            opacity: 0.45,
            transform: undo
              ? "translateX(-45%) rotate(-6deg)"
              : "translateY(12px) scale(.97)",
          },
          { opacity: 1, transform: "none" },
        ],
        390,
        spring,
      );
      const done = one(".reviewed");
      if (done && !undo) {
        play(
          done,
          [{ transform: "scale(.4)" }, { transform: "none" }],
          500,
          spring,
        );
        burst(done);
      }
    };
  }
  function tabSlide(left) {
    const selected = one(".tabs .on");
    if (!selected || left == null) return;
    play(
      selected,
      [
        {
          transform: `translateX(${left - selected.getBoundingClientRect().left}px)`,
        },
        { transform: "none" },
      ],
      295,
    );
    interactions.listIn();
  }
  return {
    reduced,
    stopPortraits,
    drag,
    play,
    mount,
    tap,
    cleanup,
    toggle,
    snapshot,
    tabSlide,
  };
})();
