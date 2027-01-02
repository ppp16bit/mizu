// Joins the records and the look with the ones of other devices, through a folder that another program, like
// Syncthing, keeps equal on all of them. Rust owns the files and decides what wins. The page chooses
// when, because what arrives replaces the records on screen.
const syncPause = onAndroid ? 5000 : 2000;

// "new" lasts until this device joins another one for the first time, after keeping a copy.
function savedSync() {
  try {
    return localStorage.getItem("mizu.sync") ?? "off";
  } catch {
    return "off";
  }
}

// The records always go together. The look can stay apart on this device.
function savedLookChoice() {
  try {
    return localStorage.getItem("mizu.sync.look") !== "off";
  } catch {
    return true;
  }
}

let syncChoice = savedSync();
let lookTravels = savedLookChoice();
let syncReport = null;
let syncProblem = "";
let lookProblem = "";
let meeting = false;
let missedMeeting = false;
let joining = false;
let syncTimer;

function rememberSync(choice) {
  syncChoice = choice;
  try {
    localStorage.setItem("mizu.sync", choice);
    storageWarning = "";
  } catch {
    storageWarning = t("Sem acesso ao armazenamento. A escolha vale só até fechar.");
  }
}

const sharedFolder = "Download/Mizu/Sync";

// Android asks for the folder in these cases, and only there.
const folderProblems = {
  "folder not chosen": () =>
    t("Escolha a pasta {path} para o Mizu ler o arquivo do outro aparelho.", {
      path: sharedFolder,
    }),
  "another folder": () => t("Essa não é a pasta do Mizu. Escolha {path}.", { path: sharedFolder }),
};

function syncDetail() {
  if (syncChoice === "off") {
    return t("Junte os registros e a aparência do celular e do computador com o Syncthing.");
  }
  if (Object.hasOwn(folderProblems, syncProblem)) {
    return folderProblems[syncProblem]();
  }
  if (syncProblem) {
    return syncProblem;
  }
  if (!syncReport) {
    return "";
  }
  const { problems, last, path } = syncReport;
  const missing = syncReport.missing + syncReport.waiting;
  if (problems.includes("newer")) {
    return t("O outro aparelho usa uma versão mais nova do Mizu. Atualize este.");
  }
  if (problems.includes("unreadable")) {
    return t("O arquivo do outro aparelho chegou incompleto. O Mizu tenta de novo.");
  }
  if (lookProblem) {
    return lookProblem;
  }
  if (last === null) {
    return t("No Syncthing, compartilhe {path} com o outro aparelho.", {
      path: escapeText(shownPath(path)),
    });
  }
  const arrived = t("Último arquivo do outro aparelho: {time}.", { time: copyTime(last) });
  return missing ? `${arrived} ${t("Imagens a caminho: {count}.", { count: missing })}` : arrived;
}

function syncControls() {
  const on = syncChoice !== "off";
  const choose = Object.hasOwn(folderProblems, syncProblem)
    ? `<button class="pill" data-action="shared-folder">${t("Escolher pasta")}</button>`
    : "";
  return `${on ? choose : ""}
    <button role="switch" aria-checked="${on}" data-action="sync"
      aria-label="${t("Sincronização")}"><span></span></button>`;
}

function showSync() {
  const row = app.querySelector('[data-action="sync"]')?.closest(".setting");
  if (!row) {
    return;
  }
  const [detail, controls] = [row.querySelector("small"), row.querySelector(".setting-control")];
  // The text is announced when it changes, so leave an equal one alone.
  if (detail.innerHTML !== syncDetail()) {
    detail.innerHTML = syncDetail();
  }
  const asks = Boolean(controls.querySelector('[data-action="shared-folder"]'));
  if (asks !== Object.hasOwn(folderProblems, syncProblem)) {
    controls.innerHTML = syncControls();
  }
}

function toggleSync() {
  rememberSync(syncChoice === "off" ? "new" : "off");
  syncReport = null;
  syncProblem = "";
  lookProblem = "";
  lookSent = false;
  render();
  if (syncChoice === "off") {
    clearTimeout(syncTimer);
    invoke("leave_devices").catch((error) => console.error("leave_devices", error));
  } else {
    meetDevices();
  }
}

function lookControl() {
  return `<button role="switch" aria-checked="${lookTravels}" data-action="sync-look"
    aria-label="${t("Sincronizar aparência")}"><span></span></button>`;
}

function lookDetail() {
  return lookTravels
    ? t("O visual em uso e os salvos são os mesmos nos aparelhos. O enquadramento é de cada um.")
    : t("Este aparelho tem o próprio visual. Hábitos e tarefas continuam juntos.");
}

async function toggleLookTravel() {
  lookTravels = !lookTravels;
  try {
    localStorage.setItem("mizu.sync.look", lookTravels ? "on" : "off");
    storageWarning = "";
  } catch {
    storageWarning = t("Sem acesso ao armazenamento. A escolha vale só até fechar.");
  }
  lookProblem = "";
  render();
  // Rust forgets the look it was sending, and reads again the ones that were ignored here.
  try {
    await invoke("leave_devices");
  } catch (error) {
    console.error("leave_devices", error);
  }
  lookSent = false;
  meetDevices();
}

async function chooseSharedFolder() {
  try {
    await invoke("choose_shared_folder");
  } catch (error) {
    console.error("choose_shared_folder", error);
    syncProblem = t("Não foi possível abrir o seletor de pastas.");
    showSync();
    return;
  }
  meetDevices();
}

// What is being written, dragged or can still be undone refers to the records on screen, so what
// arrived waits for it.
function using() {
  const field = document.activeElement.matches("input, textarea") && document.hasFocus();
  return busy() || tending || field || unsavedDay || undoChange || undoNote;
}

// Nothing can be touched between storing what arrived and showing it, or a change made to an old
// record would undo what the other device did.
async function joinDevices() {
  const focused = document.activeElement;
  let days;
  joining = true;
  app.inert = true;
  try {
    await writes;
    days = await invoke("join_devices");
    try {
      await loadRecords();
      extendSeries();
    } catch (error) {
      console.error("load", error);
      recordsWarning = t("Não foi possível reler seus registros. Feche e abra o Mizu.");
    }
  } finally {
    app.inert = false;
    joining = false;
  }
  render(focused);
  if (days.length) {
    const list = days.map((day) => shortDate(day)).join(", ");
    showToast(t("Texto escrito nos dois aparelhos. O Mizu juntou: {days}.", { days: list }));
  }
}

async function meetDevices() {
  clearTimeout(syncTimer);
  // Leaving the app during a look asks for another one, so the last change is sent as well.
  missedMeeting = meeting;
  if (meeting || syncChoice === "off") {
    return;
  }
  meeting = true;
  let problem = "";
  let pause = syncPause;
  try {
    await writes;
    const look = lookSent || !lookTravels ? null : sharedLook();
    lookSent = true;
    syncReport = await invoke("look_at_devices", { look, looks: lookTravels });
    if (syncReport.pending && !using()) {
      problem = await takeRecords();
      // Pictures come some at a time, and the other devices wait for the answer.
      pause = problem ? syncPause : 100;
    }
    if (syncReport.more && !problem) {
      pause = 100;
    }
    document.querySelectorAll("mizu-photo").forEach((photo) => photo.animated?.reopen());
    if (syncReport.look && !lookTravels) {
      await invoke("take_looks");
    } else if (syncReport.look && !using()) {
      await takeLooks();
    }
  } catch (error) {
    lookSent = false;
    const known = Object.keys(folderProblems).find((name) => String(error).includes(name));
    problem = known ?? t("Não foi possível usar a pasta Sync. O Mizu continua tentando.");
    if (problem !== syncProblem) {
      console.error("look_at_devices", error);
    }
  }
  meeting = false;
  if (syncChoice === "off") {
    return;
  }
  syncProblem = problem;
  showSync();
  // Coming back to the app looks again at once.
  if (missedMeeting) {
    meetDevices();
  } else if (!document.hidden) {
    syncTimer = setTimeout(meetDevices, pause);
  }
}

async function takeLooks() {
  let changed = false;
  lookProblem = "";
  for (const contents of await invoke("take_looks")) {
    try {
      changed = takeLook(contents) || changed;
    } catch (error) {
      console.error("take_looks", error);
      lookProblem = t("A aparência do outro aparelho não serviu aqui. Atualize o Mizu nos dois.");
    }
  }
  if (changed) {
    appearance = readAppearance(concept);
    showAppearance();
  }
}

// Resolves to what went wrong, if anything did.
async function takeRecords() {
  if (syncChoice === "new") {
    try {
      await saveCopy(await storedRecords());
    } catch (error) {
      console.error("write_copy", error);
      return t("A cópia de antes de juntar falhou, então nada mudou. O Mizu tenta de novo.");
    }
    rememberSync("on");
  }
  try {
    await joinDevices();
  } catch (error) {
    console.error("join_devices", error);
    return t("Não foi possível juntar os registros do outro aparelho. Nada mudou.");
  }
  return "";
}
