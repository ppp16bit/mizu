// Finds what was written about the days and the habits, by any of its words.
const foundNotes = 50;
const excerptLength = 180;
let searchedNotes = [];

// The letters to compare and, for each one, its place in the text, since some become two.
function searchable(text) {
  const signs = [...text.normalize("NFC")];
  const places = [];
  let letters = "";
  signs.forEach((sign, place) => {
    const plain = plainLetters(sign);
    letters += plain;
    places.push(...Array(plain.length).fill(place));
  });
  return { signs, letters, places };
}

// From the newest day to the oldest, with the text of the day before the ones of its habits.
function allNotes() {
  const ofDays = Object.entries(memos).map(([day, text]) => ({ day, text, index: -1 }));
  const ofHabits = habits.flatMap(({ notes }, index) =>
    Object.entries(notes).map(([day, text]) => ({ day, text, index })),
  );
  return [...ofDays, ...ofHabits]
    .sort((a, b) => b.day.localeCompare(a.day) || a.index - b.index)
    .map(({ day, text, index }) => ({ day, index, ...searchable(plainText(text)) }));
}

// The part around the first word found, with every one marked.
function excerpt({ signs, letters, places }, words) {
  const marked = new Set();
  for (const word of words) {
    for (let at = letters.indexOf(word); at >= 0; at = letters.indexOf(word, at + word.length)) {
      places.slice(at, at + word.length).forEach((place) => marked.add(place));
    }
  }
  const first = marked.size ? Math.min(...marked) : 0;
  const start = first > 60 ? Math.max(signs.lastIndexOf(" ", first - 30) + 1, first - 60) : 0;
  const last = start + excerptLength;
  // Ends with a whole word, in the languages that separate them.
  const space = signs.lastIndexOf(" ", last);
  const end =
    signs.length <= last ? signs.length : space > start + excerptLength / 2 ? space : last;
  let html = start ? "…" : "";
  for (let place = start; place < end; place += 1) {
    const opens = marked.has(place) && (place === start || !marked.has(place - 1));
    const closes = marked.has(place) && (place === end - 1 || !marked.has(place + 1));
    html += `${opens ? "<mark>" : ""}${escapeText(signs[place])}${closes ? "</mark>" : ""}`;
  }
  return end < signs.length ? `${html}…` : html;
}

function foundNote(note, words) {
  const { day, index } = note;
  const habit = habits[index];
  const source = habit
    ? `<i style="--symbol-color:${symbolColor(habit)}">${activityIcon(habit)}</i><b>${escapeText(habit.name)}</b>`
    : `<i>${icon("page", 18)}</i><b>${t("Anotações")}</b>`;
  return `<li><button data-action="visit-${day}${habit ? `-${index}` : ""}">
    <span>${source}<time>${shortDate(day)}</time></span>
    <span>${excerpt(note, words)}</span></button></li>`;
}

function showFoundNotes() {
  const words = plainLetters(dialog.querySelector(".note-search input").value)
    .split(/\s+/)
    .filter(Boolean);
  const found = searchedNotes.filter(({ letters }) =>
    words.every((word) => letters.includes(word)),
  );
  let message = "";
  if (!searchedNotes.length) {
    message = t("O que você escrever nos dias e nos hábitos aparece aqui.");
  } else if (!found.length) {
    message = t("Nenhuma anotação com essas palavras.");
  } else if (found.length > foundNotes) {
    message = t("As {count} mais recentes. Escreva mais palavras para achar as outras.", {
      count: foundNotes,
    });
  }
  dialog.querySelector(".found-notes").innerHTML = found
    .slice(0, foundNotes)
    .map((note) => foundNote(note, words))
    .join("");
  dialog.querySelector(".note-search ~ [role=status]").textContent = message;
}

function searchNotes() {
  searchedNotes = allNotes();
  openDialog(
    t("Buscar nas anotações"),
    `<label class="note-search">${icon("search")}<input type="search" autofocus
      aria-label="${t("Buscar nas anotações")}" placeholder="${t("Palavras que você escreveu")}"></label>
    <p class="note" role="status"></p>
    <ul class="found-notes"></ul>`,
  );
  showFoundNotes();
}

dialog.addEventListener("input", ({ target }) => {
  if (target.closest(".note-search")) {
    showFoundNotes();
  }
});

dialog.addEventListener("close", () => {
  searchedNotes = [];
});
