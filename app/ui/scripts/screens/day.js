// The page of a day in Agenda: a text that saves itself, the links found in it and pictures. Tasks
// and habits stay beside it.
const memoPause = 500;
const shownThumbs = 3;
let memoTimer;
let unsavedDay = "";

function memoLinks(text = "") {
  const found = text.match(/https?:\/\/[^\s<>"]+/g) ?? [];
  const links = found.map((url) =>
    // Punctuation after an address belongs to the sentence, except in names like Mizu_(water).
    url.replace(url.includes("(") ? /[.,;:!?]+$/ : /[.,;:!?)\]]+$/, ""),
  );
  return [...new Set(links)].filter((url) => URL.canParse(url));
}

function linkList() {
  return memoLinks(memos[selectedDay])
    .map((url, index) => {
      const { host, pathname, search } = new URL(url);
      const rest = pathname === "/" ? search : pathname + search;
      return `<button class="memo-link" data-action="link-${index}" title="${escapeText(url)}">
        <b>${escapeText(host.replace(/^www\./, ""))}</b><span>${escapeText(rest)}</span>
        ${icon("arrow", 16)}</button>`;
    })
    .join("");
}

// The places of the pictures in the list of the day by the place of their task, or -1 without one.
function pictureGroups() {
  const groups = new Map();
  if (pictures.day === selectedDay) {
    pictures.list.forEach(({ task }, index) => {
      const owner = tasks.findIndex(({ id }) => id === task);
      groups.set(owner, [...(groups.get(owner) ?? []), index]);
    });
  }
  return groups;
}

function pictureImage(index) {
  return `<img src="${escapeText(pictures.list[index].image)}" alt="">`;
}

// Small pictures at the end of a line. The number stands for the ones that do not fit.
function thumbs(group, label) {
  const rest = group.length - shownThumbs;
  const button = (index, position, contents) =>
    `<button data-action="picture-${index}" aria-label="${label}, ${position} / ${group.length}">${contents}</button>`;
  const shown = group
    .slice(0, shownThumbs)
    .map((index, place) => button(index, place + 1, pictureImage(index)));
  const more = rest > 0 ? button(group[shownThumbs], shownThumbs + 1, `+${rest}`) : "";
  return `<span class="thumbs" role="group" aria-label="${label}" title="${label}">${shown.join("")}${more}</span>`;
}

function taskThumbs(owner, group) {
  return thumbs(group, t("Imagens de {name}", { name: escapeText(tasks[owner].name) }));
}

// The pictures of a task go to the right of the first line that mentions it.
function memoMarkdown() {
  let html = markdown(memos[selectedDay]);
  for (const [owner, group] of pictureGroups()) {
    if (owner >= 0) {
      const mark = taskMark(owner);
      html = html.replace(mark, () => mark + taskThumbs(owner, group));
    }
  }
  return html;
}

// A line for each task with pictures that the text on screen does not mention, and one for the
// pictures without a task.
function pictureLines() {
  const groups = pictureGroups();
  const text = memoFormatted() ? markdown(memos[selectedDay]) : "";
  const lines = [...groups]
    .filter(([owner]) => owner >= 0 && !text.includes(taskMark(owner)))
    .map(([owner, group]) => taskMark(owner) + taskThumbs(owner, group));
  if (groups.has(-1)) {
    lines.push(`<span>${t("Imagens")}</span>${thumbs(groups.get(-1), t("Imagens"))}`);
  }
  return lines.map((line) => `<div>${line}</div>`).join("");
}

// The day whose text is open to change. Otherwise what was written appears formatted.
let writingDay = "";

function memoArea(id) {
  // The parser drops the first line break of a text area, so give it one of its own.
  return `<textarea id="${id}" class="memo-area" data-day="${selectedDay}" maxlength="20000"
    aria-autocomplete="list" aria-controls="${id}-tasks"
    aria-label="${t("Anotações")}"
    placeholder="${t("Escreva sobre o dia. Cole links e imagens, ou digite @ para ligar o texto a uma tarefa.")}">\n${escapeText(memos[selectedDay] ?? "")}</textarea>
    <div class="mentions" id="${id}-tasks" role="listbox" aria-label="${t("Tarefas")}" hidden></div>`;
}

function memoFormatted() {
  return Boolean(memos[selectedDay]) && writingDay !== selectedDay;
}

function memoField() {
  return memoFormatted()
    ? `<div class="memo-text reading">${memoMarkdown()}</div>`
    : memoArea("memo");
}

function memoMode() {
  if (!memos[selectedDay]) {
    return "";
  }
  return memoFormatted()
    ? actionButton("write-memo", t("Editar anotações"), "pencil")
    : actionButton("format-memo", t("Concluir edição"), "check");
}

// Changes only the card of the text. What had the focus in it keeps it.
function showMemo() {
  const card = app.querySelector(".memo");
  if (!card) {
    return;
  }
  const focused = document.activeElement;
  card.querySelector(".memo-field").innerHTML = memoField();
  card.querySelector(".memo-mode").innerHTML = memoMode();
  card.querySelector(".memo-links").innerHTML = linkList();
  card.querySelector(".memo-pictures").innerHTML = pictureLines();
  if (!focused.isConnected && focused.dataset.action) {
    card.querySelector(`[data-action="${focused.dataset.action}"]`)?.focus({ preventScroll: true });
  }
}

// Opening a text moves what is under the pointer, so the second half of a double click would press
// something else and take the caret away.
const doubleClick = 400;
let lastPress = { x: 0, y: 0 };
let opening = { at: -doubleClick, x: 0, y: 0 };

for (const type of ["mousedown", "click"]) {
  document.addEventListener(
    type,
    (event) => {
      const { clientX: x, clientY: y } = event;
      const near = Math.hypot(x - opening.x, y - opening.y) < 8;
      if (near && performance.now() - opening.at < doubleClick) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      lastPress = { x, y };
    },
    true,
  );
}

function placeCaret(area) {
  opening = { at: performance.now(), ...lastPress };
  area.focus();
  area.setSelectionRange(area.value.length, area.value.length);
}

function writeMemo() {
  writingDay = selectedDay;
  showMemo();
  placeCaret(app.querySelector("#memo"));
}

function formatMemo() {
  storeMemo();
  writingDay = "";
  showMemo();
  app.querySelector('[data-action="write-memo"]')?.focus();
}

function dayView() {
  if (writingDay !== selectedDay) {
    writingDay = "";
  }

  loadPictures(selectedDay);
  const add = `<label class="icon-button file-select">${icon("picture")}
    <input type="file" multiple data-picture accept="${pictureTypes}"
      aria-label="${t("Adicionar imagem")}" title="${t("Adicionar imagem")}"></label>`;
  const note = `<button class="memo-link" data-action="read-note">
    <b>${t("Ver em Markdown")}</b><span>${folderOn ? `Dias/${selectedDay}.md` : ""}</span>
    ${icon("right", 16)}</button>`;
  return `<section class="panel memo">
      ${heading(t("Anotações"), "", `<span class="memo-mode">${memoMode()}</span>${add}`)}
      <div class="memo-field">${memoField()}</div>
      <p class="memo-error" role="alert"></p>
      <div class="memo-links">${linkList()}</div>
      <div class="memo-pictures">${pictureLines()}</div>
      ${note}
    </section>
    <div class="stack">
      ${taskList(selectedDay, true)}
      ${dayHabits(selectedDay, true)}
    </div>`;
}

// Reaches the goal of the day at once, or clears it. Undo keeps what had been logged.
function markHabit(habit) {
  const day = selectedDay;
  const before = habit.logs[day] || 0;
  setLog(habit, day, finished(habit, day) ? 0 : goalOn(habit, day));
  render();
  if (habit.unit !== "once") {
    showToast(`${habit.name}: ${amount(habit, day)}`, () => setLog(habit, day, before));
  }
}

function memoError(message) {
  const line = dialog.querySelector(".reading ~ .error") ?? app.querySelector(".memo-error");
  if (line) {
    line.textContent = message;
  }
}

// The text being written keeps its place.
function showPictures() {
  const grid = app.querySelector(".memo-pictures");
  if (memoFormatted()) {
    showMemo();
  } else if (grid) {
    grid.innerHTML = pictureLines();
  }
}

async function loadPictures(day) {
  if (pictures.day === day) {
    return;
  }
  try {
    await writes;
    const list = await invoke("load_pictures", { day });
    if (pictures.day !== day && selectedDay === day) {
      pictures = { day, list };
      showPictures();
    }
  } catch (error) {
    console.error("load_pictures", error);
    memoError(t("Não foi possível ler as imagens deste dia."));
  }
}

function keepPicture(picture) {
  save("save_picture", { picture });
  pictureDays.add(picture.day);
  if (pictures.day === picture.day) {
    pictures.list.push(picture);
    showPictures();
  }
}

async function addPictures(files) {
  const day = selectedDay;
  memoError("");
  await loadPictures(day);
  for (const file of files) {
    try {
      const { image } = await readPhoto(file);
      keepPicture({ id: newId(), day, image, task: null });
    } catch (error) {
      console.error("picture", error);
      memoError(t("Não foi possível abrir a imagem. Tente um arquivo JPEG, PNG ou WebP."));
    }
  }
}

// One line per task, like the list that "@" offers in the text.
function taskChoice(chosen) {
  const linked = tasks.find(({ id, day }) => id === chosen && day !== pictures.day);
  const offered = [...tasksOn(pictures.day), ...(linked ? [linked] : [])];
  if (!offered.length) {
    return "";
  }
  const row = (value, contents) => `<label><input type="radio" name="task" value="${value}"
    ${value === chosen ? "checked" : ""}>${contents}${icon("check", 18)}</label>`;
  const rows = offered.map((task) =>
    row(
      task.id,
      `<i style="--symbol-color:${symbolColor(task)}">${activityIcon(task)}</i>
        <b>${escapeText(task.name)}</b><time>${task.time}</time>`,
    ),
  );
  return `<fieldset class="task-choice"><legend>${t("Tarefa desta imagem")}</legend>
    <div>${row("", `<i>${icon("minus", 16)}</i><b>${t("Nenhuma")}</b>`)}${rows.join("")}</div></fieldset>`;
}

function pictureDialog(index) {
  const { image, task } = pictures.list[index];
  const chosen = tasks.some(({ id }) => id === task) ? task : "";
  const label = t("Imagem de {day}", { day: longDate(pictures.day) });
  // The others of the same task, or the others without one.
  const group = [...pictureGroups().values()].find((places) => places.includes(index)) ?? [];
  const strip = group.map(
    (place, position) => `<button data-action="picture-${place}"
      aria-label="${label}, ${position + 1} / ${group.length}"
      ${place === index ? 'aria-current="true"' : ""}>${pictureImage(place)}</button>`,
  );
  openDialog(
    label,
    `<button class="memo-picture" popovertarget="full-picture" aria-label="${t("Expandir imagem")}"
      title="${t("Expandir imagem")}">
      <img src="${escapeText(image)}" alt=""><span>${icon("expand", 18)}</span></button>
    <button id="full-picture" popover popovertarget="full-picture" popovertargetaction="hide"
      aria-label="${t("Fechar")}"><img src="${escapeText(image)}" alt="${label}"></button>
    ${group.length > 1 ? `<div class="picture-strip">${strip.join("")}</div>` : ""}
    <div data-picture-task="${index}">${taskChoice(chosen)}</div>
    <div class="form-extra"><button class="plain" data-action="unpicture-${index}">${t("Remover imagem")}</button></div>`,
  );
  dialog.querySelector(".picture-strip [aria-current]")?.scrollIntoView({ inline: "center" });
  const list = dialog.querySelector(".task-choice > div");
  if (list) {
    list.scrollTop = list.querySelector(":checked").parentElement.offsetTop - list.clientHeight / 2;
  }
}

dialog.addEventListener("change", ({ target }) => {
  const field = target.closest("[data-picture-task]");
  if (field) {
    const picture = pictures.list[field.dataset.pictureTask];
    picture.task = target.value || null;
    save("link_picture", { id: picture.id, task: picture.task });
    showPictures();
  }
});

function removePicture(index) {
  const [picture] = pictures.list.splice(index, 1);
  if (!pictures.list.length) {
    pictureDays.delete(picture.day);
  }
  save("delete_picture", { id: picture.id });
  dialog.close();
  render();
  showToast(t("Imagem removida."), () => keepPicture(picture));
}

async function openLink(index) {
  memoError("");
  try {
    await invoke("open_link", { url: memoLinks(memos[selectedDay])[index] });
  } catch (error) {
    console.error("open_link", error);
    memoError(t("Não foi possível abrir o link."));
  }
}

function storeMemo() {
  clearTimeout(memoTimer);
  if (unsavedDay) {
    save("save_memo", { day: unsavedDay, text: memos[unsavedDay] ?? "" });
    unsavedDay = "";
  }
}

document.addEventListener("input", ({ target }) => {
  opening.at = -doubleClick;
  if (!target.matches(".memo-area")) {
    return;
  }
  const { day } = target.dataset;
  if (unsavedDay !== day) {
    storeMemo();
  }
  unsavedDay = day;
  if (target.value.trim()) {
    memos[day] = target.value;
  } else {
    delete memos[day];
  }
  if (target.id === "memo") {
    writingDay = day;
    app.querySelector(".memo-links").innerHTML = linkList();
    app.querySelector(".memo-mode").innerHTML = memoMode();
  }
  clearTimeout(memoTimer);
  memoTimer = setTimeout(storeMemo, memoPause);
});

let pointerHeld = false;
document.addEventListener("pointerdown", () => (pointerHeld = true), true);
for (const end of ["pointerup", "pointercancel"]) {
  document.addEventListener(end, () => (pointerHeld = false), true);
}

// Leaving the text formats it. A press elsewhere ends first, because the page may change height and
// take the button from under the pointer. Going to another window keeps the text open.
app.addEventListener("focusout", ({ target }) => {
  if (target.id !== "memo" || !document.hasFocus()) {
    return;
  }
  const finish = () =>
    setTimeout(() => {
      if (writingDay && document.activeElement.id !== "memo") {
        writingDay = "";
        showMemo();
      }
    });
  if (pointerHeld) {
    document.addEventListener("pointerup", finish, { once: true });
  } else {
    finish();
  }
});

app.addEventListener("click", ({ target }) => {
  if (target.closest(".memo-text") && !target.closest("button") && getSelection().isCollapsed) {
    writeMemo();
  }
});

app.addEventListener("keydown", (event) => {
  if (event.target.id === "memo" && event.key === "Escape") {
    event.preventDefault();
    formatMemo();
  }
});

app.addEventListener("change", ({ target }) => {
  if (target.id === "memo") {
    storeMemo();
  } else if (target.matches("[data-picture]")) {
    // Emptying the field also empties its list, so keep the files first.
    const files = [...target.files];
    target.value = "";
    addPictures(files);
  }
});

app.addEventListener("paste", (event) => {
  const files = [...event.clipboardData.files].filter(({ type }) => type.startsWith("image/"));
  if (event.target.id === "memo" && files.length) {
    event.preventDefault();
    addPictures(files);
  }
});

document.addEventListener("visibilitychange", storeMemo);
