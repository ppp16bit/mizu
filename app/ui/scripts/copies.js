// A copy holds every record in one open file. Appearance and pictures stay on the device.
const copyVersion = 4;

async function saveCopy() {
  // The file must match what is stored, so the queue goes first.
  storeMemo();
  await writes;
  const records = { habits, tasks, series, manualDays: [...manualDays], memos };
  const contents = JSON.stringify({
    ...{ app: "mizu", version: copyVersion, day: today, records },
    pictures: await invoke("load_pictures", { day: null }),
  });
  return invoke("write_copy", { day: today, contents });
}

async function requestCopy() {
  let message;
  try {
    message = t("Salva em {path}", { path: await saveCopy() });
  } catch (error) {
    console.error("write_copy", error);
    message = t("Não foi possível salvar a cópia.");
  }
  copyFeedback(message);
}

function copyFeedback(message) {
  const input = app.querySelector("[data-copy]");
  if (input) {
    input.closest(".setting").querySelector("small").textContent = message;
  }
}

function readCopy(contents) {
  const copy = JSON.parse(contents);
  if (copy.app !== "mizu" || !(copy.version >= 2)) {
    throw new Error("Not a copy");
  }
  // Version 2 also held a style and a color for each activity, which the app now shares.
  if (copy.version <= copyVersion) {
    // Versions before 4 had no page for each day.
    copy.records.memos ??= {};
    copy.pictures ??= [];
    const { habits, tasks, series, manualDays } = copy.records;
    const known = ({ symbol }) => Object.hasOwn(iconNames, symbol);
    if (
      ![habits, tasks, series, manualDays, copy.pictures].every(Array.isArray) ||
      ![...habits, ...tasks, ...series].every(known) ||
      !habits.every(({ plans }) => plans.length)
    ) {
      throw new Error("Incomplete copy");
    }
  }
  return copy;
}

// The copies in Documentos, so nobody has to look for a file.
let copies = [];

async function openCopies() {
  if (!shownMenu) {
    try {
      copies = await invoke("list_copies");
    } catch (error) {
      console.error("list_copies", error);
      copies = [];
      copyFeedback(t("Não foi possível ler a pasta das cópias."));
    }
  }
  if (app.querySelector('[data-action="menu-copies"]')) {
    toggleMenu("copies");
  }
}

function copyMark(symbol) {
  return `<span class="menu-mark">${symbol}</span>`;
}

function copyMenu() {
  const options = { dateStyle: "medium", timeStyle: "short" };
  const rows = copies.map(({ name, saved }, index) => {
    const time = new Date(saved).toLocaleString(languages[language()].locale, options);
    const contents = `${copyMark(icon("clock", 16))}
      <span><b>${time}</b><small>${escapeText(name.replace(/\.json$/, ""))}</small></span>`;
    return menuRow(`copy-${index}`, false, contents);
  });
  const other = `${copyMark(icon("plus", 16))}<span><b>${t("Outro arquivo…")}</b></span>`;
  return `${rows.join("") || `<h3>${t("Nenhuma cópia em Documentos.")}</h3>`}
    ${menuRow("copy-file", false, other)}`;
}

function chooseCopyFile() {
  closeMenu();
  app.querySelector("[data-copy]").click();
}

let chosenCopy;

async function openCopy(read) {
  try {
    chosenCopy = readCopy(await read());
  } catch (error) {
    console.error("copy", error);
    copyFeedback(t("Este arquivo não é uma cópia do Mizu."));
    return;
  }
  if (chosenCopy.version > copyVersion) {
    copyFeedback(t("Esta cópia é de uma versão mais nova do Mizu."));
    return;
  }
  const contents = (title, { habits, tasks, memos }, days) => {
    const written = new Set([...Object.keys(memos), ...days]).size;
    return `<div><h3>${title}</h3><p>${t("Hábitos")}: ${habits.length}</p>
      <p>${t("Tarefas")}: ${tasks.length}</p><p>${t("Dias com anotações")}: ${written}</p></div>`;
  };
  const copiedDays = chosenCopy.pictures.map(({ day }) => day);
  const day = dateText(chosenCopy.day, { day: "numeric", month: "short", year: "numeric" });
  openDialog(
    t("Restaurar cópia"),
    `<div class="compared">${contents(t("Agora"), { habits, tasks, memos }, pictureDays)}
      ${contents(t("Cópia de {day}", { day }), chosenCopy.records, copiedDays)}</div>
    <p>${t("Os registros de agora serão trocados pelos da cópia. Antes, o Mizu salva uma cópia deles em Documentos.")}</p>
    <p class="error" role="alert"></p>
    <button class="primary submit" data-action="restore">${t("Restaurar")}</button>`,
  );
}

async function restoreCopy() {
  const button = dialog.querySelector('[data-action="restore"]');
  button.disabled = true;
  try {
    await saveCopy();
    const { records, pictures } = chosenCopy;
    await invoke("restore", { records, pictures });
    await loadRecords();
  } catch (error) {
    console.error("restore", error);
    button.disabled = false;
    dialog.querySelector(".error").textContent = t("Não foi possível restaurar. Nada mudou.");
    return;
  }
  extendSeries();
  finishEdit(t("Cópia restaurada."));
}

document.addEventListener("change", (event) => {
  if (event.target.matches("[data-copy]") && event.target.files.length) {
    const [file] = event.target.files;
    event.target.value = "";
    openCopy(() => file.text());
  }
});
