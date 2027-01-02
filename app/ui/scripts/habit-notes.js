// What is written about a habit on a day, in the window of its record. The text saves itself, since
// the button there marks or unmarks the habit and would otherwise decide whether it stays.
const notePause = 500;
const shownNotes = 3;
let noteTimer;
let unsavedNote = null;
// The cards behind the window still show what was there before.
let staleNotes = false;

function noteField(habit, day, writing = false) {
  const text = habit.notes[day] ?? "";
  // The parser drops the first line break of a text area, so give it one of its own.
  const field =
    text && !writing
      ? `<div class="memo-text reading">${markdown(text)}</div>`
      : `<textarea maxlength="20000" aria-label="${t("Anotação do dia")}"
          placeholder="${t("O que você fez ou o que ficou para a próxima.")}">\n${escapeText(text)}</textarea>`;
  return `<div class="habit-note" data-habit="${habit.id}" data-day="${day}">
    <div class="note-title"><span>${t("Anotação do dia")}</span>
      <span class="note-mode">${noteMode(text, writing)}</span></div>${field}</div>`;
}

function noteMode(text, writing) {
  if (!text) {
    return "";
  }
  return writing
    ? actionButton("format-note", t("Concluir edição"), "check")
    : actionButton("write-note", t("Editar anotações"), "pencil");
}

function openNote() {
  const field = dialog.querySelector(".habit-note");
  const { day } = field.dataset;
  return { field, day, habit: habits.find(({ id }) => id === field.dataset.habit) };
}

function writeNote() {
  const { field, habit, day } = openNote();
  field.outerHTML = noteField(habit, day, true);
  placeCaret(dialog.querySelector(".habit-note textarea"));
}

function formatNote() {
  storeNote();
  const { field, habit, day } = openNote();
  field.outerHTML = noteField(habit, day);
  dialog.querySelector('[data-action="write-note"]').focus();
}

// The other days, from the newest to the oldest.
function noteHistory(habit, day, limit = shownNotes) {
  const days = Object.keys(habit.notes)
    .filter((other) => other !== day)
    .sort()
    .reverse();
  if (!days.length) {
    return "";
  }
  const rows = days.slice(0, limit).map(
    (other) => `<li data-action="visit-${other}">
      <button type="button" aria-label="${t("Abrir {day}", { day: longDate(other) })}">
        <time>${shortDate(other)}</time></button>
      <div class="reading">${markdown(habit.notes[other])}</div></li>`,
  );
  const more =
    days.length > limit
      ? `<button type="button" class="plain" data-action="all-notes">${t("Mostrar todas ({count})", { count: days.length })}</button>`
      : "";
  return `<section class="note-history" data-habit="${habit.id}" data-day="${day}">
    <h3>${t("Outros dias")}</h3><ul>${rows.join("")}</ul>${more}</section>`;
}

function showAllNotes() {
  const list = dialog.querySelector(".note-history");
  const habit = habits.find(({ id }) => id === list.dataset.habit);
  const { day } = list.dataset;
  list.outerHTML = noteHistory(habit, day, Infinity);
}

function storeNote() {
  clearTimeout(noteTimer);
  if (unsavedNote) {
    const { habit, day } = unsavedNote;
    save("save_note", { habitId: habit.id, day, text: habit.notes[day] ?? "" });
    unsavedNote = null;
  }
}

dialog.addEventListener("input", ({ target }) => {
  if (!target.matches(".habit-note textarea")) {
    return;
  }
  const { field, habit, day } = openNote();
  if (target.value.trim()) {
    habit.notes[day] = target.value;
  } else {
    delete habit.notes[day];
  }
  field.querySelector(".note-mode").innerHTML = noteMode(habit.notes[day], true);
  unsavedNote = { habit, day };
  staleNotes = true;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(storeNote, notePause);
});

dialog.addEventListener("click", ({ target }) => {
  const text = target.closest(".habit-note .memo-text");
  if (text && !target.closest("button") && getSelection().isCollapsed) {
    writeNote();
  }
});

dialog.addEventListener("close", () => {
  storeNote();
  if (staleNotes) {
    staleNotes = false;
    render();
  }
});

document.addEventListener("visibilitychange", storeNote);
