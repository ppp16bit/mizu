// A copy holds every record in one open file. Appearance and the picture of Hoje stay on the device.
const copyVersion = 4;

// What is in the database, once everything on screen has been stored.
async function storedRecords() {
  storeMemo();
  await writes;
  const records = await invoke("load");
  return { records, pictures: await invoke("load_pictures", { day: null }) };
}

function isEmpty({ records: { habits, tasks, memos }, pictures }) {
  return ![habits, tasks, Object.keys(memos), pictures].some((list) => list.length);
}

// Keeps the records in Documentos, unless a copy there already has them. Returns what it did.
async function saveCopy(now, beforeRestore) {
  if (isEmpty(now)) {
    return t("Ainda não há nada para copiar.");
  }
  let equal;
  try {
    const usable = (await readCopies()).filter(({ problem }) => !problem);
    equal = usable.find((copy) => !differences(copy, now).length);
  } catch (error) {
    // One copy too many is better than none.
    console.error("list_copies", error);
  }
  if (equal) {
    return t("Já existe uma cópia igual: {time}.", { time: copyTime(equal.saved) });
  }
  const copy = { app: "mizu", version: copyVersion, day: today, beforeRestore, ...now };
  const path = await invoke("write_copy", { day: today, contents: JSON.stringify(copy) });
  return t("Salva em {path}", { path });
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
const listedCopies = 8;

async function readCopies() {
  const found = [];
  for (const { name, saved } of await invoke("list_copies")) {
    const copy = await readCopy(() => invoke("read_copy", { name }));
    const repeated = (other) => !other.problem && !differences(other, copy).length;
    if (copy.problem) {
      found.push({ name, saved, problem: copy.problem });
    } else if (!isEmpty(copy) && !found.some(repeated)) {
      // Comparing needs no images, and they weigh far more than the rest.
      const pictures = copy.pictures.map(({ id, day }) => ({ id, day }));
      found.push({ ...copy, name, saved, pictures });
    }
    if (found.length === listedCopies) {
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
  return `${near[day] ?? shortDate(day)}, ${date.toLocaleTimeString(locale, { timeStyle: "short" })}`;
}

function copyDetail(copy, now) {
  if (copy.problem) {
    return copy.problem;
  }
  const groups = differences(now, copy).map(([label, lines]) =>
    lines.length ? `${t(label)}: ${lines.length}` : t(label),
  );
  const origin = copy.beforeRestore ? [t("Antes de restaurar")] : [];
  return [...origin, ...(groups.length ? groups : [t("Igual a agora")])].join(" · ");
}

// The rows of the list, so nobody has to look for a file.
let copies = [];

async function openCopies() {
  if (shownMenu) {
    closeMenu();
    return;
  }
  try {
    const now = await storedRecords();
    copies = (await readCopies()).map((copy) => {
      return { name: copy.name, time: copyTime(copy.saved), detail: copyDetail(copy, now) };
    });
  } catch (error) {
    console.error("list_copies", error);
    copies = [];
    copyFeedback(t("Não foi possível ler a pasta das cópias."));
  }
  // Reading takes a moment, in which the page can change or the button be pressed again.
  if (!shownMenu && app.querySelector('[data-action="menu-copies"]')) {
    toggleMenu("copies");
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
  const title = rows.length
    ? t("O que muda em relação a agora")
    : t("Nenhuma cópia em Documentos.");
  const other = `${copyMark(icon("plus", 16))}<span><b>${t("Outro arquivo…")}</b></span>`;
  return `<h3>${title}</h3>${rows.join("")}${menuRow("copy-file", false, other)}`;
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
  const origin = `<p>${t("Cópia de {day}", { day: shortDate(chosenCopy.day) })}</p>`;
  openDialog(
    t("Restaurar cópia"),
    groups.length
      ? `${origin}<div class="changes">${groups.map(changeGroup).join("")}</div>
        <p>${t("Se ainda não houver uma cópia dos registros de agora, o Mizu salva uma antes.")}</p>
        <p class="error" role="alert"></p>
        <button class="primary submit" data-action="restore">${t("Restaurar")}</button>`
      : `${origin}<p>${t("Esta cópia é igual ao que você tem agora.")}</p>`,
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
