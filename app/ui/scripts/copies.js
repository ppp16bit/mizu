// A copy holds every record in one open file. Appearance and the picture of Hoje stay on the device.
const copyVersion = 6;

// What is in the database, once everything on screen has been stored.
async function storedRecords() {
  storeMemo();
  storeNote();
  await writes;
  const records = await invoke("load");
  return { records, pictures: await invoke("load_pictures", { day: null }) };
}

function isEmpty({ records: { habits, tasks, memos }, pictures }) {
  return ![habits, tasks, Object.keys(memos), pictures].some((list) => list.length);
}

// Copies made by a person or before restoring say so. The ones of each day do not.
function copyText(now, beforeRestore) {
  return JSON.stringify({ app: "mizu", version: copyVersion, day: today, beforeRestore, ...now });
}

// When the newest copy was made, and why today has none if it failed.
let lastCopy = 0;
let copyProblem = "";

function copyStatus() {
  if (copyProblem) {
    return copyProblem;
  }
  if (lastCopy) {
    return t("Uma por dia, automática. Última: {time}.", { time: copyTime(lastCopy) });
  }
  return onAndroid
    ? t("Uma por dia, automática, em Download/Mizu.")
    : t("Uma por dia, automática, em Documentos.");
}

// The first time the app is open on a day, it keeps what the days before left, if anything changed.
async function keepDailyCopy() {
  const day = today;
  try {
    const list = await invoke("list_copies");
    lastCopy = list[0]?.saved ?? 0;
    if (!list.some(({ name }) => name === `mizu-auto-${day}.json`)) {
      const now = await storedRecords();
      if (!isEmpty(now) && !(await hasCopy(list[0], now))) {
        await invoke("write_daily_copy", { day, contents: copyText(now) });
        lastCopy = Date.now();
      }
    }
    copyProblem = "";
  } catch (error) {
    console.error("write_daily_copy", error);
    copyProblem = t("A cópia automática de hoje falhou. O Mizu tenta de novo ao abrir.");
  }
  copyFeedback(copyStatus());
}

async function hasCopy(newest, now) {
  if (!newest) {
    return false;
  }
  const copy = await readCopy(() => invoke("read_copy", { name: newest.name }));
  return !copy.problem && !differences(copy, now).length;
}

// Keeps the records in Documentos, unless a copy there already has them. Returns what it did.
async function saveCopy(now, beforeRestore) {
  if (isEmpty(now)) {
    return t("Ainda não há nada para copiar.");
  }
  let equal;
  try {
    const usable = (await readCopies(listedCopies)).filter(({ problem }) => !problem);
    equal = usable.find((copy) => !differences(copy, now).length);
  } catch (error) {
    // One copy too many is better than none.
    console.error("list_copies", error);
  }
  if (equal) {
    return t("Já existe uma cópia igual: {time}.", { time: copyTime(equal.saved) });
  }
  const contents = copyText(now, beforeRestore);
  const path = await invoke("write_copy", { day: today, contents });
  lastCopy = Date.now();
  copyProblem = "";
  return t("Salva em {path}", { path: shownPath(path) });
}

async function requestCopy() {
  let message;
  try {
    message = await saveCopy(await storedRecords(), false);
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

function parseCopy(contents) {
  const copy = JSON.parse(contents);
  if (copy.app !== "mizu" || !(copy.version >= 2)) {
    throw new Error("Not a copy");
  }
  if (copy.version <= copyVersion) {
    // Versions before 4 had no page for each day.
    copy.records.memos ??= {};
    copy.pictures ??= [];
    const { habits, tasks, series, manualDays } = copy.records;
    const known = ({ symbol }) => Object.hasOwn(iconNames, symbol);
    if (
      ![habits, tasks, series, manualDays, copy.pictures].every(Array.isArray) ||
      ![...habits, ...tasks, ...series].every(known) ||
      !habits.every(({ plans, logs }) => plans.length && logs)
    ) {
      throw new Error("Incomplete copy");
    }
    // Versions before 6 had no notes about the habits.
    for (const habit of habits) {
      habit.notes ??= {};
    }
    // Version 2 also held a style and a color for each activity, which the app now shares.
    for (const item of [...habits, ...tasks, ...series]) {
      delete item.style;
      delete item.color;
    }
  }
  return copy;
}

// Resolves to the copy, or to the problem that keeps it from being used.
async function readCopy(read) {
  let copy;
  try {
    copy = parseCopy(await read());
  } catch (error) {
    console.error("copy", error);
    return { problem: t("Este arquivo não é uma cópia do Mizu.") };
  }
  return copy.version > copyVersion
    ? { problem: t("Esta cópia é de uma versão mais nova do Mizu.") }
    : copy;
}

// The newest copies in Documentos. Empty ones have nothing to restore, and of equal ones only the
// newest matters.
const listedCopies = 7;

async function readCopies(limit) {
  const found = [];
  for (const { name, saved } of await invoke("list_copies")) {
    const copy = await readCopy(() => invoke("read_copy", { name }));
    const repeated = (other) => !other.problem && !differences(other, copy).length;
    if (copy.problem) {
      found.push({ name, saved, problem: copy.problem });
    } else if (!isEmpty(copy) && !found.some(repeated)) {
      // Comparing needs no images, and they weigh far more than the rest.
      const pictures = copy.pictures.map(({ id, day, task }) => ({ id, day, task }));
      found.push({ ...copy, name, saved, pictures });
    }
    if (found.length === limit) {
      break;
    }
  }
  return found;
}

function copyTime(saved) {
  const date = new Date(saved);
  const day = localDay(date);
  const near = { [today]: t("Hoje"), [shift(today, -1)]: t("Ontem") };
  const { locale } = languages[language()];
  return `${near[day] ?? shortDate(day, { weekday: "short" })}, ${date.toLocaleTimeString(locale, { timeStyle: "short" })}`;
}

// What sets a copy apart: what was done since the one before it, or all it has when there is none.
function copyDetail(copy, previous, now) {
  if (copy.problem) {
    return copy.problem;
  }
  const found = [];
  if (copy.beforeRestore) {
    found.push(t("Antes de restaurar"));
  } else if (copy.beforeRestore === false) {
    found.push(t("Salva por você"));
  }
  if (!differences(now, copy).length) {
    found.push(t("Igual a agora"));
  }
  const { habits, tasks } = copy.records;
  found.push(
    ...(previous
      ? changeSummary(differences(previous, copy))
      : [`${t("Hábitos")}: ${habits.length}`, `${t("Tarefas")}: ${tasks.length}`]),
  );
  return found.join(" · ");
}

const namedChanges = 2;

// Tasks come first, because the same habits change on most days.
function changeSummary(groups) {
  const { Tarefas = [], Hábitos = [], ...others } = Object.fromEntries(groups);
  const lines = [...Tarefas.toSorted((a, b) => a.count - b.count), ...Hábitos];
  const labels = Object.keys(others).map((label) => t(label));
  if (lines.length === 1) {
    return [`${escapeText(lines[0].name)}: ${escapeText(lines[0].detail)}`, ...labels];
  }
  const names = [...new Set(lines.map(({ name }) => name))];
  const rest = names.length - namedChanges;
  const shown = names.slice(0, namedChanges).map(escapeText).join(", ");
  const more = rest > 0 ? ` ${t("e mais {count}", { count: rest })}` : "";
  return [...(shown ? [shown + more] : []), ...labels];
}

// The rows of the list, so nobody has to look for a file.
let copies = [];
let olderCopies = false;

async function listCopies(limit) {
  const now = await storedRecords();
  // One more than the list shows tells what was done since then.
  const found = await readCopies(limit + 1);
  olderCopies = found.length > limit;
  copies = found.slice(0, limit).map((copy, index) => {
    const previous = found.slice(index + 1).find(({ problem }) => !problem);
    const { name, saved } = copy;
    return { name, time: copyTime(saved), detail: copyDetail(copy, previous, now) };
  });
}

async function openCopies() {
  if (shownMenu) {
    closeMenu();
    return;
  }
  try {
    await listCopies(listedCopies);
  } catch (error) {
    console.error("list_copies", error);
    copies = [];
    olderCopies = false;
    copyFeedback(t("Não foi possível ler a pasta das cópias."));
  }
  // Reading takes a moment, in which the page can change or the button be pressed again.
  if (!shownMenu && app.querySelector('[data-action="menu-copies"]')) {
    toggleMenu("copies");
  }
}

async function showOlderCopies() {
  const first = copies.length;
  try {
    await listCopies(Infinity);
  } catch (error) {
    console.error("list_copies", error);
    closeMenu();
    copyFeedback(t("Não foi possível ler a pasta das cópias."));
    return;
  }
  if (shownMenu === "copies") {
    refreshMenu(`copy-${first}`);
  }
}

function copyMark(symbol) {
  return `<span class="menu-mark">${symbol}</span>`;
}

function copyMenu() {
  const rows = copies.map(({ time, detail }, index) => {
    const contents = `${copyMark(icon("clock", 16))}
      <span><b>${time}</b><small>${detail}</small></span>`;
    return menuRow(`copy-${index}`, false, contents);
  });
  const none = onAndroid ? t("Nenhuma cópia em Download/Mizu.") : t("Nenhuma cópia em Documentos.");
  const title = rows.length ? t("O que mudou até cada cópia") : none;
  // Android hides the files of an earlier installation from the app, but not from its file chooser.
  const hint = onAndroid ? `<small>${t("Também abre as de outra instalação.")}</small>` : "";
  const other = `${copyMark(icon("plus", 16))}<span><b>${t("Outro arquivo…")}</b>${hint}</span>`;
  const older = `${copyMark(icon("down", 16))}<span><b>${t("Mais antigas")}</b></span>`;
  return `<h3>${title}</h3>${rows.join("")}
    ${olderCopies ? menuRow("older-copies", false, older) : ""}
    ${menuRow("copy-file", false, other)}`;
}

function chooseCopyFile() {
  closeMenu();
  app.querySelector("[data-copy]").click();
}

let chosenCopy;

async function openCopy(read) {
  chosenCopy = await readCopy(read);
  if (chosenCopy.problem) {
    copyFeedback(chosenCopy.problem);
    return;
  }
  let groups;
  try {
    groups = differences(await storedRecords(), chosenCopy);
  } catch (error) {
    console.error("compare", error);
    copyFeedback(t("Não foi possível comparar a cópia com os registros de agora."));
    return;
  }
  const day = shortDate(chosenCopy.day);
  openDialog(
    t("Restaurar cópia"),
    groups.length
      ? `<p>${t("Cópia de {day} · Ao restaurar, muda isto:", { day })}</p>
        <div class="changes">${groups.map(changeGroup).join("")}</div>
        <p>${t("Se ainda não houver uma cópia dos registros de agora, o Mizu salva uma antes.")}</p>
        ${syncChoice === "off" ? "" : `<p>${t("Isso também muda o outro aparelho. O que ele ainda não enviou entra depois.")}</p>`}
        <p class="error" role="alert"></p>
        <button class="primary submit" data-action="restore">${t("Restaurar")}</button>`
      : `<p>${t("Cópia de {day}", { day })}</p><p>${t("Esta cópia é igual ao que você tem agora.")}</p>`,
  );
}

const shownChanges = 5;

function changeGroup([label, lines]) {
  const rows = lines.slice(0, shownChanges).map(({ name, detail, count }) => {
    const times = count > 1 ? ` × ${count}` : "";
    return `<li><b>${escapeText(name)}</b><span>${escapeText(detail)}${times}</span></li>`;
  });
  const rest = lines.length - rows.length;
  return `<section><h3>${t(label)}</h3><ul>${rows.join("")}</ul>
    ${rest ? `<small>${t("e mais {count}", { count: rest })}</small>` : ""}</section>`;
}

async function replaceRecords({ records, pictures }) {
  await writes;
  await invoke("restore", { records, pictures });
  await loadRecords();
  extendSeries();
}

async function restoreCopy() {
  const button = dialog.querySelector('[data-action="restore"]');
  button.disabled = true;
  let before;
  try {
    before = await storedRecords();
    await saveCopy(before, true);
    await replaceRecords(chosenCopy);
  } catch (error) {
    console.error("restore", error);
    button.disabled = false;
    dialog.querySelector(".error").textContent = t("Não foi possível restaurar. Nada mudou.");
    return;
  }
  finishEdit(t("Cópia restaurada."));
  showToast(t("Cópia restaurada."), () => undoRestore(before));
}

async function undoRestore(before) {
  try {
    await replaceRecords(before);
  } catch (error) {
    console.error("restore", error);
    recordsWarning = t("Não foi possível restaurar. Nada mudou.");
  }
  render();
}

document.addEventListener("change", (event) => {
  if (event.target.matches("[data-copy]") && event.target.files.length) {
    const [file] = event.target.files;
    event.target.value = "";
    openCopy(() => file.text());
  }
});
