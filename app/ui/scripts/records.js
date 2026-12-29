const concepts = {
  lago: { name: "Panorama", detail: "O dia inteiro em uma só vista." },
  mare: { name: "Ritmo", detail: "Registro rápido e progresso em destaque." },
  caderno: { name: "Diário", detail: "Agenda pautada e histórico da semana." },
};
const screens = { hoje: "Hoje", agenda: "Agenda", progresso: "Progresso", ajustes: "Ajustes" };
const units = { minutes: "min", pages: "pág.", times: "vezes", once: "" };
const unitSteps = { once: 1, minutes: 10, pages: 5, times: 1 };
const dayMinutes = 1440;

// Hours take fewer presses in steps of half an hour.
function stepFor(unit, goal) {
  return unit === "minutes" && goal > 60 ? 30 : unitSteps[unit];
}

function largestGoal(unit) {
  return unit === "minutes" ? dayMinutes : 999;
}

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

function weekday(day) {
  return (new Date(day).getUTCDay() + 6) % 7;
}

// Sets of weekdays hold one bit per day, from Monday to Sunday.
const everyDay = 127;

function weekdayBit(day) {
  return 1 << weekday(day);
}

function recentDays(count) {
  return Array.from({ length: count }, (_, index) => shift(today, index + 1 - count));
}

const { invoke } = window.__TAURI__.core;

let tasks = [];
let habits = [];
let series = [];

// Days arranged by hand follow the list order. The others follow the clock.
let manualDays = new Set();

// What was written about each day. Pictures are heavy, so only the ones of the open day are here.
let memos = {};
let pictureDays = new Set();
let pictures = { day: "", list: [] };

async function loadRecords() {
  const records = await invoke("load");
  habits = records.habits;
  tasks = records.tasks;
  series = records.series;
  manualDays = new Set(records.manualDays);
  memos = records.memos;
  pictureDays = new Set(await invoke("picture_days"));
  pictures = { day: "", list: [] };
  notesChanged = true;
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
// replace what is on screen once the queue is empty, so nothing unsaved looks saved. Resolves to
// whether this change was stored.
function save(command, values) {
  // Copy now, because the record can change again before its turn.
  const args = structuredClone(values);
  recordsWarning = "";
  waiting += 1;
  notesChanged = true;
  const write = writes.then(async () => {
    let stored = true;
    try {
      await invoke(command, args);
    } catch (error) {
      console.error(command, error);
      failed = true;
      stored = false;
    }
    waiting -= 1;
    if (failed && !waiting) {
      failed = false;
      await recoverRecords();
    }
    return stored;
  });
  writes = write;
  return write;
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
  undoNote = null;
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
  return save("save_task", { task });
}

function setLog(habit, day, value) {
  habit.logs[day] = value;
  return save("save_log", { habitId: habit.id, day, value });
}

function tasksOn(day) {
  const list = tasks.filter((task) => task.day === day);
  return manualDays.has(day)
    ? list
    : list.sort((a, b) => (a.time || "24:00").localeCompare(b.time || "24:00"));
}

function orderByTime(day) {
  manualDays.delete(day);
  save("order_by_time", { day });
}

function completed(items) {
  return items.filter((item) => item.done).length;
}

// A habit keeps every plan it had, so changing it never rewrites earlier days.
function planOn(habit, day) {
  return habit.plans.findLast(({ since }) => since <= day);
}

function changePlan(habit, change) {
  const last = habit.plans.at(-1);
  const plan = { ...last, ...change };
  if (Object.keys(plan).every((key) => plan[key] === last[key])) {
    return;
  }
  // A new array keeps the old one whole for Undo.
  habit.plans =
    last.since >= today
      ? [...habit.plans.slice(0, -1), plan]
      : [...habit.plans, { ...plan, since: today }];
}

function archived(habit) {
  return !habit.plans.at(-1).active;
}

function goalOn(habit, day) {
  return (planOn(habit, day) ?? habit.plans[0]).goal;
}

// Doing a habit on a day off still counts.
function isDue(habit, day) {
  const plan = planOn(habit, day);
  return Boolean(plan?.active && (plan.days & weekdayBit(day) || habit.logs[day]));
}

function habitsOn(day) {
  return habits.filter((habit) => isDue(habit, day));
}

function finished(habit, day = today) {
  return habit.logs[day] >= goalOn(habit, day);
}

// Unfinished tasks of earlier days. Only the last occurrence of a series counts, so skipping a
// daily task never piles up.
function earlierTasks() {
  const latest = new Map();
  for (const task of tasks) {
    if (task.series && task.day <= today && task.day > (latest.get(task.series) ?? "")) {
      latest.set(task.series, task.day);
    }
  }
  return tasks
    .filter(
      (task) =>
        !task.done && task.day < today && (!task.series || latest.get(task.series) === task.day),
    )
    .sort((a, b) => b.day.localeCompare(a.day));
}

function unitLabel(habit, value) {
  return t(habit.unit === "times" && value === 1 ? "vez" : units[habit.unit]);
}

function summary(day = today, kind = "all") {
  const list = kind === "habits" ? [] : tasksOn(day);
  const due = kind === "tasks" ? [] : habitsOn(day);
  const total = due.length + list.length;
  const done = due.filter((habit) => finished(habit, day)).length + completed(list);
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0 };
}

function duration(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts = [];
  if (hours) {
    parts.push(t("{count}h", { count: hours }));
  }
  if (rest || !hours) {
    parts.push(t("{count}min", { count: rest }));
  }
  return parts.join(" ");
}

function quantity(habit, value) {
  return habit.unit === "minutes" ? duration(value) : `${value} ${unitLabel(habit, value)}`;
}

function amount(habit, day) {
  const value = habit.logs[day] || 0;
  if (habit.unit === "once") {
    return finished(habit, day) ? t("Concluído") : t("A fazer");
  }
  const goal = goalOn(habit, day);
  return habit.unit === "minutes"
    ? `${duration(value)} / ${duration(goal)}`
    : `${value} / ${goal} ${unitLabel(habit, goal)}`;
}

// What a day says about a habit, including the days when nothing was expected.
function dayStatus(habit, day) {
  if (isDue(habit, day)) {
    return amount(habit, day);
  }
  const plan = planOn(habit, day);
  if (!plan) {
    return t("Antes do início");
  }
  return plan.active ? t("Fora dos dias escolhidos") : t("Arquivado");
}
