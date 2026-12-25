// A copy holds every record in one open file. Appearance and pictures stay on the device.
const copyVersion = 3;

async function saveCopy() {
  // The file must match what is stored, so the queue goes first.
  await writes;
  const records = { habits, tasks, series, manualDays: [...manualDays] };
  const contents = JSON.stringify({ app: "mizu", version: copyVersion, day: today, records });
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
    const { habits, tasks, series, manualDays } = copy.records;
    const known = ({ symbol }) => Object.hasOwn(iconNames, symbol);
    if (
      ![habits, tasks, series, manualDays].every(Array.isArray) ||
      ![...habits, ...tasks, ...series].every(known) ||
      !habits.every(({ plans }) => plans.length)
    ) {
      throw new Error("Incomplete copy");
    }
  }
  return copy;
}

let chosenCopy;

async function openCopy(file) {
  try {
    chosenCopy = readCopy(await file.text());
  } catch (error) {
    console.error("copy", error);
    copyFeedback(t("Este arquivo não é uma cópia do Mizu."));
    return;
  }
  if (chosenCopy.version > copyVersion) {
    copyFeedback(t("Esta cópia é de uma versão mais nova do Mizu."));
    return;
  }
  const contents = (title, { habits, tasks }) => `<div><h3>${title}</h3>
    <p>${t("Hábitos")}: ${habits.length}</p><p>${t("Tarefas")}: ${tasks.length}</p></div>`;
  const day = dateText(chosenCopy.day, { day: "numeric", month: "short", year: "numeric" });
  openDialog(
    t("Restaurar cópia"),
    `<div class="compared">${contents(t("Agora"), { habits, tasks })}
      ${contents(t("Cópia de {day}", { day }), chosenCopy.records)}</div>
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
    await invoke("restore", { records: chosenCopy.records });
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
    openCopy(file);
  }
});
