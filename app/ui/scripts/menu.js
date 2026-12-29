// One floating list serves every choice that is too long for buttons. It lives outside the screens,
// so it stays open while a theme repaints them.
const menu = document.querySelector("#menu");
const menuContents = {
  theme: themeMenu,
  typography: typefaceMenu,
  home: homeMenu,
  icons: iconMenu,
  language: languageMenu,
  copies: copyMenu,
};
let shownMenu = "";

function menuButton(name, label, contents) {
  return `<button class="menu-button" data-action="menu-${name}" aria-haspopup="listbox"
    aria-label="${label}" aria-expanded="${shownMenu === name}">${contents} ${icon("down", 16)}</button>`;
}

function menuOption(action, selected, contents, state = "") {
  return `<button type="button" role="option" data-action="${action}" aria-selected="${selected}"
    tabindex="-1" ${state}>${contents}</button>`;
}

function menuRow(action, selected, contents, state = "") {
  return menuOption(action, selected, contents, `class="menu-row" ${state}`);
}

function menuTrigger() {
  return app.querySelector(`[data-action="menu-${shownMenu}"]`);
}

function toggleMenu(name) {
  if (shownMenu) {
    closeMenu();
    return;
  }
  shownMenu = name;
  fillMenu();
  menu.showPopover();
  menuTrigger().setAttribute("aria-expanded", true);
  placeMenu();
  const chosen = menu.querySelector('[aria-selected="true"]');
  (chosen ?? menu.querySelector("[role=option]")).focus();
}

// Shows the choice just made and keeps the focus on it.
function refreshMenu(action) {
  fillMenu();
  placeMenu();
  menu.querySelector(`[data-action="${action}"]`).focus();
}

function fillMenu() {
  menu.innerHTML = menuContents[shownMenu]();
  menu.className = `${shownMenu}-menu`;
  menu.setAttribute("aria-label", menuTrigger().getAttribute("aria-label"));
}

// Below the button, or above it, or over it when neither side has room.
function placeMenu() {
  const { left, right, top, bottom } = menuTrigger().getBoundingClientRect();
  menu.style.minWidth = right - left + "px";
  const { offsetWidth: width, offsetHeight: height } = menu;
  const gap = 8;
  const bars = getComputedStyle(document.body);
  const first = gap + parseFloat(bars.getPropertyValue("--safe-top"));
  const last = innerHeight - height - gap - parseFloat(bars.getPropertyValue("--safe-bottom"));
  let place = Math.max(first, bottom + gap);
  if (place > last) {
    place = top - height - gap >= first ? top - height - gap : Math.max(first, last);
  }
  const page = document.documentElement.clientWidth;
  const start = Math.max(gap, Math.min(right, page - gap) - width);
  menu.style.left = start + "px";
  menu.style.top = place + scrollY + "px";
}

function closeMenu() {
  if (!shownMenu) {
    return;
  }
  const trigger = menuTrigger();
  const focused = menu.contains(document.activeElement);
  shownMenu = "";
  menu.hidePopover();
  trigger?.setAttribute("aria-expanded", false);
  if (focused) {
    trigger?.focus({ preventScroll: true });
  }
}

function neighborOption(options, current, key) {
  const index = options.indexOf(current);
  if (key === "Home" || key === "End") {
    return options.at(key === "Home" ? 0 : -1);
  }
  if (key === "ArrowLeft" || key === "ArrowRight") {
    return options[index + (key === "ArrowLeft" ? -1 : 1)];
  }
  if (key === "ArrowUp" || key === "ArrowDown") {
    const direction = key === "ArrowUp" ? -1 : 1;
    const from = current.getBoundingClientRect();
    const distance = (option) => {
      const to = option.getBoundingClientRect();
      const down = (to.top - from.top) * direction;
      return down > 4 ? down * 10 + Math.abs(to.left - from.left) : Infinity;
    };
    const [nearest] = options.toSorted((a, b) => distance(a) - distance(b));
    return distance(nearest) < Infinity ? nearest : undefined;
  }
  // A letter goes to the next name that starts with it.
  const following = [...options.slice(index + 1), ...options.slice(0, index + 1)];
  return following.find((option) =>
    normalizeTerm(option.querySelector("b")?.textContent ?? option.title).startsWith(
      normalizeTerm(key),
    ),
  );
}

menu.addEventListener("keydown", (event) => {
  const { key, ctrlKey, altKey, metaKey } = event;
  if (key === "Escape" || key === "Tab") {
    event.preventDefault();
    closeMenu();
    return;
  }
  if (key === "Enter" || key === " " || ctrlKey || altKey || metaKey) {
    return;
  }
  const options = [...menu.querySelectorAll("[role=option]:enabled")];
  const next = neighborOption(options, document.activeElement, key);
  if (next || key.startsWith("Arrow")) {
    event.preventDefault();
    next?.focus();
  }
});

document.addEventListener("pointerdown", (event) => {
  if (shownMenu && !menu.contains(event.target) && !menuTrigger()?.contains(event.target)) {
    closeMenu();
  }
});
window.addEventListener("resize", closeMenu);

// The page follows the color window of the system, and the list is redrawn once it closes.
menu.addEventListener("input", (event) => saveAppearance({ iconColor: event.target.value }));
menu.addEventListener("change", () => refreshMenu("icon-color"));
