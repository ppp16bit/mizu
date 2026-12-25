// The page of a day in Agenda: a text that saves itself, the links found in it and pictures. Tasks
// and habits stay beside it.
const memoPause = 500;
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

function pictureGrid() {
  if (pictures.day !== selectedDay) {
    return "";
  }
  const label = t("Imagem de {day}", { day: longDate(selectedDay) });
  // One that belongs to a task stands apart with the name of it.
  return pictures.list
    .map(({ image, task }, index) => {
      const owner = tasks.findIndex(({ id }) => id === task);
      const button = `<button data-action="picture-${index}" aria-label="${label}">
        <img src="${escapeText(image)}" alt=""></button>`;
      return owner < 0
        ? button
        : `<figure>${button}<figcaption>${taskMark(owner)}</figcaption></figure>`;
    })
    .join("");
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
    ? `<div class="memo-text reading">${markdown(memos[selectedDay])}</div>`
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

// Changes only the text, so the pictures and the button being pressed stay in place.
function showMemo() {
  const field = app.querySelector(".memo-field");
  if (field) {
    field.innerHTML = memoField();
    app.querySelector(".memo-mode").innerHTML = memoMode();
    app.querySelector(".memo-links").innerHTML = linkList();
  }
}

function placeCaret(area) {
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
  const add = `<label class="file-select">${icon("plus", 18)} ${t("Adicionar imagem")}
    <input type="file" multiple data-picture accept="${pictureTypes}"></label>`;
  const note = `<button class="memo-link" data-action="read-note">
    <b>${t("Ver em Markdown")}</b><span>${folderOn ? `Dias/${selectedDay}.md` : ""}</span>
    ${icon("right", 16)}</button>`;
  return `<section class="panel memo">
      ${heading(t("Anotações"), "", `<span class="memo-mode">${memoMode()}</span>${add}`)}
      <div class="memo-field">${memoField()}</div>
      <p class="memo-error" role="alert"></p>
      <div class="memo-links">${linkList()}</div>
      <div class="memo-pictures">${pictureGrid()}</div>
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
  const line = dialog.querySelector(".reading + .error") ?? app.querySelector(".memo-error");
  if (line) {
    line.textContent = message;
  }
}

// Changes only the pictures, so the text being written keeps its place.
function showPictures() {
  const grid = app.querySelector(".memo-pictures");
  if (grid) {
    grid.innerHTML = pictureGrid();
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

function pictureDialog(index) {
  const { image, task } = pictures.list[index];
  const offered = tasks.filter(({ id, day }) => day === pictures.day || id === task);
  const options = [["", t("Nenhuma")], ...offered.map(({ id, name }) => [id, escapeText(name)])];
  const chosen = offered.some(({ id }) => id === task) ? task : "";
  openDialog(
    t("Imagem de {day}", { day: longDate(pictures.day) }),
    `<img class="memo-picture" src="${escapeText(image)}" alt="">
    <div data-picture-task="${index}">${
      offered.length
        ? toggles("radio", "task", t("Tarefa desta imagem"), options, (id) => id === chosen)
        : ""
    }</div>
    <div class="form-extra"><button class="plain" data-action="unpicture-${index}">${t("Remover imagem")}</button></div>`,
  );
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
