// Views are rebuilt on every change, so motion starts from a snapshot of the previous state.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const glide = "cubic-bezier(0.3, 1.25, 0.45, 1)";
const selectors = "nav, .segmented, .days";
const chosen = '[aria-current="page"], [aria-pressed="true"]';

function selectionBounds(root) {
  const bounds = new Map();
  root.querySelectorAll(selectors).forEach((group, index) => {
    const item = group.querySelector(chosen);
    if (item) {
      // Never glide between controls of different screens or calendar layouts.
      const key = group.matches("nav") ? "nav" : `${index} ${group.children.length}`;
      bounds.set(key, { item, box: item.getBoundingClientRect() });
    }
  });
  return bounds;
}

// Stretch the highlight along its path, then let it settle on the new option.
function glideSelection(before, root, only) {
  if (calm.matches) {
    return;
  }
  for (const [key, { item, box }] of selectionBounds(root)) {
    const from = before.get(key)?.box;
    if (!from?.width || (only && key !== only)) {
      continue;
    }
    const x = from.x + from.width / 2 - box.x - box.width / 2;
    const y = from.y + from.height / 2 - box.y - box.height / 2;
    if (Math.hypot(x, y) < 1) {
      continue;
    }
    const stretch = Math.abs(x) > Math.abs(y) ? "1.16, 0.88" : "0.88, 1.16";
    item.animate(
      [
        {
          transform: `translate(${x}px, ${y}px)
            scale(${from.width / box.width}, ${from.height / box.height})`,
        },
        { transform: `translate(${x * 0.35}px, ${y * 0.35}px) scale(${stretch})`, offset: 0.4 },
        { transform: "none" },
      ],
      { duration: 420, easing: "cubic-bezier(0.3, 0.7, 0.3, 1)", pseudoElement: "::before" },
    );
  }
}

function recordState(root) {
  const marks = new Map();
  for (const control of root.querySelectorAll(".log, .checkbox")) {
    // Names survive reordering, unlike the positions in the action keys.
    const card = control.closest(".habit");
    const key = card ? card.querySelector(".habit-name").textContent : control.ariaLabel;
    marks.set(key, {
      control,
      done: control.closest(".done") !== null,
      fills: card ? [...card.querySelectorAll(".meter i, .water")] : [],
    });
  }
  return { marks, trail: [...root.querySelectorAll(".trail i")] };
}

function titleLevel() {
  return app.querySelector(".headline")?.style.getPropertyValue("--level");
}

// The water of the title goes to the new level, and stirs on the way.
function stirTitle(before) {
  const level = titleLevel();
  if (document.body.dataset.title === "water" && before && level !== before) {
    app.querySelector(".headline").animate(
      [
        { "--level": before, "--drift": "-110px" },
        { "--level": level, "--drift": "0px" },
      ],
      { duration: 1400, easing: "cubic-bezier(0.25, 0.8, 0.3, 1)" },
    );
  }
}

function snapshot() {
  const { marks, trail } = recordState(app);
  const records = new Map();
  for (const [key, { done, fills }] of marks) {
    records.set(key, { done, sizes: fills.map((fill) => fill.style.cssText) });
  }
  return {
    screen: app.dataset.screen,
    selections: selectionBounds(app),
    records,
    filled: trail.filter((step) => step.matches(".filled")).length,
    level: titleLevel(),
  };
}

function celebrate(control) {
  const target = control.matches(".checkbox") ? control.querySelector("span") : control;
  target.animate(
    [
      { transform: "scale(0.72)" },
      { transform: "scale(1.14)", offset: 0.5 },
      { transform: "none" },
    ],
    { duration: 380, easing: "ease-out" },
  );
  const color = getComputedStyle(target).backgroundColor;
  target.animate(
    [
      { boxShadow: `0 0 0 0 ${color}` },
      { boxShadow: `0 0 0 14px color-mix(in srgb, ${color} 0%, transparent)` },
    ],
    { duration: 560, easing: "ease-out" },
  );
  const check = control.querySelector("path");
  check?.setAttribute("pathLength", "1");
  check?.animate(
    [
      { strokeDasharray: 1, strokeDashoffset: 1 },
      { strokeDasharray: 1, strokeDashoffset: 0 },
    ],
    { duration: 300, delay: 90, fill: "backwards", easing: "ease-out" },
  );
}

function playChanges(before) {
  if (calm.matches) {
    return;
  }
  const sameScreen = before.screen === app.dataset.screen;
  glideSelection(before.selections, app, sameScreen ? "" : "nav");
  if (!sameScreen) {
    return;
  }
  stirTitle(before.level);
  const { marks, trail } = recordState(app);
  for (const [key, { control, done, fills }] of marks) {
    const previous = before.records.get(key);
    if (!previous) {
      continue;
    }
    if (done && !previous.done) {
      celebrate(control);
    }
    fills.forEach((fill, index) => {
      const size = previous.sizes[index];
      const next = fill.style.cssText;
      if (size && size !== next) {
        const side = fill.matches(".water") ? "height" : "width";
        const frames = [size, next].map((style) => ({ [side]: style.match(/[\d.]+%/)[0] }));
        fill.animate(frames, { duration: 520, easing: glide });
      }
    });
  }
  const filled = trail.filter((step) => step.matches(".filled"));
  for (const step of filled.slice(before.filled)) {
    step.animate(
      [
        { transform: "scaleX(0.2)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      {
        duration: 420,
        easing: glide,
      },
    );
  }
}

// The entrance runs on navigation only, never after logging a habit or editing.
function enterScreen() {
  const main = app.querySelector("main");
  main.classList.add("enter");
  main
    .querySelectorAll(".greeting, .journal-head h1, .page-title, .panel")
    .forEach((item, index) => item.style.setProperty("--order", Math.min(index, 9)));
}

// Ajustes opens from the right, and closing it brings the previous screen back from the left.
function slideScreen(leaving, position, direction) {
  if (calm.matches) {
    return;
  }
  const entering = app.querySelector("main");
  entering.classList.remove("enter");
  leaving.classList.remove("enter");
  leaving.removeAttribute("id");
  leaving.inert = true;
  leaving.classList.add("leaving");
  leaving.style.cssText = `left:${position.x}px;top:${position.y}px;width:${position.width}px`;
  app.append(leaving);
  // The header is new, so start its lines from the previous shape and let them change.
  const lines = app.querySelector(".settings-link");
  lines.classList.toggle("close");
  for (const change of lines.getAnimations({ subtree: true })) {
    change.finish();
  }
  lines.classList.toggle("close");
  // The old screen yields first, so they never overlap. The new one arrives in layers, each from a little further away.
  const away = `translateX(${direction * -72}px)`;
  const exit = leaving.animate(
    [
      { transform: "none", opacity: 1 },
      { transform: away, opacity: 0 },
    ],
    { duration: 130, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
  );
  exit.onfinish = () => leaving.remove();
  const easing = "cubic-bezier(0.16, 1, 0.3, 1)";
  const timing = { duration: 560, delay: 110, easing, fill: "backwards" };
  entering.animate(
    [{ transform: `translateX(${direction * 72}px)` }, { transform: "none" }],
    timing,
  );
  entering.animate([{ opacity: 0 }, { opacity: 1 }], {
    ...timing,
    duration: 260,
    easing: "ease-out",
  });
  const layers = entering.querySelectorAll(".greeting, .page-title, .panel, .habit");
  [...layers]
    .filter((layer) => layer.getBoundingClientRect().top < innerHeight)
    .forEach((layer, index) => {
      const distance = direction * Math.min(index, 7) * 18;
      layer.animate([{ transform: `translateX(${distance}px)` }, { transform: "none" }], timing);
    });
}

// Let the new theme spread from the control that requested it.
function changeTheme(update) {
  if (calm.matches || !document.startViewTransition) {
    update();
    return;
  }
  const source = document.activeElement?.closest("[data-action]")?.getBoundingClientRect();
  const x = source ? source.x + source.width / 2 : innerWidth / 2;
  const y = source ? source.y + source.height / 2 : 0;
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const transition = document.startViewTransition(update);
  transition.ready.then(
    () =>
      document.documentElement.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
        {
          duration: 520,
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          pseudoElement: "::view-transition-new(root)",
        },
      ),
    // A second change or a hidden tab skips the effect. The theme itself still applies.
    () => {},
  );
}

// Days are matched by date, so the ones in both periods travel to their new places.
function dayBounds() {
  const bounds = new Map();
  for (const group of app.querySelectorAll(".bars, .heatmap")) {
    const days = new Map();
    for (const item of group.children) {
      days.set(item.dataset.day, item.getBoundingClientRect());
    }
    bounds.set(bounds.size, days);
  }
  return bounds;
}

function glideDays(before) {
  if (calm.matches) {
    return;
  }
  const easing = "cubic-bezier(0.3, 0.85, 0.25, 1)";
  app.querySelectorAll(".bars, .heatmap").forEach((group, index) => {
    const days = before.get(index);
    const delay = index * 28;
    const added = [...group.children].filter((item) => !days.has(item.dataset.day));
    for (const item of group.children) {
      const from = days.get(item.dataset.day);
      if (from) {
        const to = item.getBoundingClientRect();
        const x = from.x + from.width / 2 - to.x - to.width / 2;
        const timing = { duration: 520, delay, easing, fill: "backwards" };
        item.animate([{ translate: `${x}px` }, { translate: "0" }], timing);
        // Stretch the shapes only, never the numbers below them.
        const shape = item.matches(".heat") ? item : item.querySelector(".column");
        shape?.animate([{ scale: `${from.width / to.width} 1` }, { scale: "1" }], timing);
      } else {
        // Earlier days surface from the most recent to the oldest.
        const order = added.length - 1 - added.indexOf(item);
        item.animate(
          [
            { opacity: 0, transform: "translateY(12px) scale(0.7)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 380, delay: delay + 240 + order * 34, easing, fill: "backwards" },
        );
      }
    }
  });
  for (const value of app.querySelectorAll(".chart .count, .chart p, .metric strong, .reached")) {
    value.animate(
      [
        { opacity: 0, transform: "translateY(7px)" },
        { opacity: 1, transform: "none" },
      ],
      {
        duration: 360,
        easing,
      },
    );
  }
}

// Follow the direction of time between periods. A mode change simply settles in place.
function slideAgenda(direction) {
  const view = app.querySelector(".agenda");
  if (calm.matches || !view) {
    return;
  }
  const from = direction ? `translateX(${direction * 32}px)` : "scale(0.985)";
  view.animate(
    [
      { opacity: 0, transform: from },
      { opacity: 1, transform: "none" },
    ],
    {
      duration: 320,
      easing: "cubic-bezier(0.2, 0.8, 0.25, 1)",
    },
  );
}

// What was just added can be far down the page, where nothing would seem to happen.
function showAdded(selector) {
  const item = app.querySelector(selector);
  item?.scrollIntoView({ block: "nearest" });
  if (!calm.matches) {
    item?.animate(
      [
        { opacity: 0, transform: "scale(0.96)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 320, easing: "ease-out" },
    );
  }
}

// The list of the other tab comes from the side of its button.
function slideList(list, direction) {
  if (calm.matches) {
    return;
  }
  list.animate(
    [
      { opacity: 0, transform: `translateX(${direction * 28}px)` },
      { opacity: 1, transform: "none" },
    ],
    { duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.25, 1)" },
  );
}

// A list that opens or closes slides from the height it had, and its new items fade in.
function resizeList(list, before, first) {
  if (calm.matches) {
    return;
  }
  const timing = { duration: 320, easing: "cubic-bezier(0.3, 0.7, 0.2, 1)" };
  const sizes = [before, list.offsetHeight].map((height) => ({
    height: `${height}px`,
    overflow: "clip",
    overflowClipMargin: "12px",
  }));
  list.animate(sizes, timing);
  for (const item of [...list.children].slice(first)) {
    item.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  }
}

function settleTask(index) {
  const item = app.querySelector(`[data-task="${index}"]`);
  if (calm.matches || !item) {
    return;
  }
  item.animate([{ transform: "scale(1.08)" }, { transform: "none" }], {
    duration: 420,
    easing: glide,
  });
}
