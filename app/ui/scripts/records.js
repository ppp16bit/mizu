const concepts = {
  lago: { name: "Panorama", detail: "O dia inteiro em uma só vista.", theme: "paper" },
  mare: { name: "Ritmo", detail: "Registro rápido e progresso em destaque.", theme: "ink" },
  caderno: { name: "Diário", detail: "Agenda pautada e histórico da semana.", theme: "paper" },
};
const screens = { hoje: "Hoje", agenda: "Agenda", progresso: "Progresso", ajustes: "Ajustes" };
const units = { minutes: "min", pages: "pág.", times: "vezes", once: "" };

// Days are calendar dates in the time zone of the user.
function localDay(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, "0")}`;
}

let today = localDay();

function shift(day, days) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function dateText(day, options) {
  const text = new Date(day).toLocaleDateString(languages[language()].locale, {
    timeZone: "UTC",
    ...options,
  });
  return text[0].toUpperCase() + text.slice(1);
}

// The month as written beside a day or a year, since some languages change its ending.
function monthName(day, beside) {
  const options = { timeZone: "UTC", month: "long", [beside]: "numeric" };
  const parts = new Intl.DateTimeFormat(languages[language()].locale, options).formatToParts(
    new Date(day),
  );
  return parts.find(({ type }) => type === "month").value;
}

function longDate(day) {
  return dateText(day, { weekday: "long", day: "numeric", month: "long" });
}

function recentDays(count) {
  return Array.from({ length: count }, (_, index) => shift(today, index + 1 - count));
}

const { invoke } = window.__TAURI__.core;

let tasks = [];
let habits = [];

// Days arranged by hand follow the list order. The others follow the clock.
let manualDays = new Set();

async function loadRecords() {
  const records = await invoke("load");
  habits = records.habits;
  tasks = records.tasks;
  manualDays = new Set(records.manualDays);
}

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

let recordsWarning = "";
let writes = Promise.resolve();
let waiting = 0;
let failed = false;

// The screen changes first and the writes follow in order. If one fails, the stored records
// replace what is on screen once the queue is empty, so nothing unsaved looks saved.
function save(command, values) {
  // Copy now, because the record can change again before its turn.
  const args = structuredClone(values);
  recordsWarning = "";
  waiting += 1;
  writes = writes.then(async () => {
    try {
      await invoke(command, args);
    } catch (error) {
      console.error(command, error);
      failed = true;
    }
    waiting -= 1;
    if (failed && !waiting) {
      failed = false;
      await recoverRecords();
    }
  });
}

async function recoverRecords() {
  recordsWarning = t("Não foi possível salvar a última alteração. Ela foi desfeita.");
  try {
    await loadRecords();
  } catch (error) {
    console.error("load", error);
    recordsWarning = t("Não foi possível salvar nem reler seus registros. Feche e abra o Mizu.");
  }
  // Open dialogs and drags point to records that were just replaced.
  dialog.close();
  picker.close();
  dragged = null;
  if (sorting) {
    cancelSorting();
  }
  hideToast();
  render();
}

function saveHabit(habit) {
  save("save_habit", { habit });
}

function saveTask(task) {
  save("save_task", { task });
}

function setLog(habit, day, value) {
  habit.logs[day] = value;
  save("save_log", { habitId: habit.id, day, value });
}

function tasksOn(day) {
  const list = tasks.filter((task) => task.day === day);
  return manualDays.has(day)
    ? list
    : list.sort((a, b) => (a.time || "24:00").localeCompare(b.time || "24:00"));
}

function completed(items) {
  return items.filter((item) => item.done).length;
}

function finished(habit, day = today) {
  return habit.logs[day] >= habit.goal;
}

function unitLabel(habit, value) {
  return t(habit.unit === "times" && value === 1 ? "vez" : units[habit.unit]);
}

function summary() {
  const list = tasksOn(today);
  const total = habits.length + list.length;
  const done = habits.filter((habit) => finished(habit)).length + completed(list);
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0 };
}

function amount(habit, day) {
  const value = habit.logs[day] || 0;
  if (habit.unit === "once") {
    return finished(habit, day) ? t("Concluído") : t("A fazer");
  }
  return `${value} / ${habit.goal} ${unitLabel(habit, habit.goal)}`;
}
