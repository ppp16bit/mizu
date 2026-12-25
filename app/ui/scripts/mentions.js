// An "@" in the text of a day offers its tasks. The chosen one is stored as a link to its line in the
// file of the day, in the form that Obsidian follows, and appears with its symbol and current name.
const listedMentions = 6;
let mention = null;

function mentionLink(task) {
  return `[[#${itemCode(task)}|${task.name.replace(/[[\]|]/g, " ").trim()}]]`;
}

// A task that was erased leaves the name it had.
function mentionMark(code, name) {
  const index = tasks.findIndex((task) => itemCode(task) === code);
  if (index < 0) {
    return escapeText(name);
  }
  return taskMark(index);
}

function taskMark(index) {
  const task = tasks[index];
  return `<button class="mention ${task.done ? "done" : ""}" data-action="edit-${index}"
    aria-label="${t("Editar tarefa {name}", { name: escapeText(task.name) })}"
    style="--symbol-color:${symbolColor(task)}">${activityIcon(task)}<span>${escapeText(task.name)}</span></button>`;
}

function findMention(area) {
  const before = area.value.slice(0, area.selectionStart);
  const typed = before.match(/(?:^|[\s(])@([^\n@]{0,40})$/)?.[1];
  if (typed === undefined) {
    return null;
  }
  const found = tasksOn(area.dataset.day)
    .filter(({ name }) => normalizeTerm(name).includes(normalizeTerm(typed)))
    .slice(0, listedMentions);
  return found.length ? { area, found, start: before.length - typed.length - 1, index: 0 } : null;
}

function showMentions(next) {
  const area = next?.area ?? mention?.area;
  mention = next;
  if (!area) {
    return;
  }
  const list = area.nextElementSibling;
  list.hidden = !next;
  list.innerHTML = (next?.found ?? [])
    .map(
      (task, index) => `<div role="option" id="${area.id}-${index}" data-mention="${index}"
        aria-selected="${index === next.index}" style="--symbol-color:${symbolColor(task)}">
        ${activityIcon(task)}<span>${escapeText(task.name)}</span><time>${task.time}</time></div>`,
    )
    .join("");
  if (next) {
    area.setAttribute("aria-activedescendant", `${area.id}-${next.index}`);
    list.querySelector('[aria-selected="true"]').scrollIntoView({ block: "nearest" });
  } else {
    area.removeAttribute("aria-activedescendant");
  }
}

function insertMention(index) {
  const { area, found, start } = mention;
  area.setRangeText(`${mentionLink(found[index])} `, start, area.selectionStart, "end");
  area.dispatchEvent(new Event("input", { bubbles: true }));
}

document.addEventListener("input", ({ target }) => {
  if (target.matches(".memo-area")) {
    showMentions(findMention(target));
  }
});

document.addEventListener("focusout", ({ target }) => {
  if (target === mention?.area) {
    showMentions(null);
  }
});

// Before the keys that end the writing or close the dialog.
document.addEventListener(
  "keydown",
  (event) => {
    if (event.target !== mention?.area || event.isComposing) {
      return;
    }
    const { found, index } = mention;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      showMentions({ ...mention, index: (index + step + found.length) % found.length });
    } else if (event.key === "Enter" || event.key === "Tab") {
      insertMention(index);
    } else if (event.key === "Escape") {
      showMentions(null);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  },
  true,
);

// The text keeps the focus while an option is pressed.
document.addEventListener("mousedown", (event) => {
  if (event.target.closest("[data-mention]")) {
    event.preventDefault();
  }
});

document.addEventListener("click", ({ target }) => {
  const option = target.closest("[data-mention]");
  if (option && mention) {
    insertMention(Number(option.dataset.mention));
  }
});
