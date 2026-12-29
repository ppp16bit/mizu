// What is written about a habit on a day, in the window of its record. The text saves itself, since
// the button there marks or unmarks the habit and would otherwise decide whether it stays.
const notePause = 500;
const shownNotes = 3;
let noteTimer;
let unsavedNote = null;
// The cards behind the window still show what was there before.
let staleNotes = false;

function noteField(habit, day) {
  // The parser drops the first line break of a text area, so give it one of its own.
  return `<label class="habit-note">${t("Anotação do dia")}
    <textarea data-habit="${habit.id}" data-day="${day}" maxlength="20000"
      placeholder="${t("O que você fez ou o que ficou para a próxima.")}">\n${escapeText(habit.notes[day] ?? "")}</textarea></label>`;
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
    (other) => `<li><time>${shortDate(other)}</time>
      <p>${escapeText(habit.notes[other])}</p></li>`,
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
  const { day } = target.dataset;
  const habit = habits.find(({ id }) => id === target.dataset.habit);
  if (target.value.trim()) {
    habit.notes[day] = target.value;
  } else {
    delete habit.notes[day];
  }
  unsavedNote = { habit, day };
  staleNotes = true;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(storeNote, notePause);
});

dialog.addEventListener("close", () => {
  storeNote();
  if (staleNotes) {
    staleNotes = false;
    render();
  }
});

document.addEventListener("visibilitychange", storeNote);
