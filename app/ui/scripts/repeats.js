// A repeating task keeps ordinary tasks ready for the next year, so each occurrence can be done,
// moved or edited on its own.
const horizon = 365;

function lastDayOfMonth(day) {
  const [year, month] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// A series follows weekdays or, without them, a day of the month. Shorter months use their last day.
function occurrenceDays({ days, monthDay }, from, until) {
  const found = [];
  for (let day = from; day <= until; day = shift(day, 1)) {
    const matches = days
      ? days & weekdayBit(day)
      : Number(day.slice(-2)) === Math.min(monthDay, lastDayOfMonth(day));
    if (matches) {
      found.push(day);
    }
  }
  return found;
}

function occurrence({ id, name, symbol, tone, time }, day) {
  return { id: newId(), name, symbol, tone, time, day, done: false, series: id };
}

function seriesOf(task) {
  return series.find(({ id, active }) => active && id === task?.series);
}

function saveSeries(item, removed, added) {
  tasks = tasks.filter((task) => !removed.includes(task));
  tasks.push(...added.filter((task) => !tasks.includes(task)));
  save("save_series", { series: item, removed: removed.map(({ id }) => id), tasks: added });
}

// What is already done stays, even when the series changes or ends.
function pendingFrom(item, day) {
  return tasks.filter((task) => task.series === item.id && !task.done && task.day >= day);
}

// Starts a series at this task, or changes the one it belongs to from `previousDay` on.
function repeatTask(task, rule, previousDay) {
  const current = seriesOf(task);
  const { name, symbol, tone, time } = task;
  const item = {
    ...{ id: current?.id ?? newId(), name, symbol, tone, time, ...rule },
    until: shift(task.day > today ? task.day : today, horizon),
    active: true,
  };
  const removed = pendingFrom(item, previousDay).filter((other) => other !== task);
  const kept = tasks.filter(
    (other) => other.series === item.id && other !== task && !removed.includes(other),
  );
  const [first, ...next] = occurrenceDays(item, task.day, item.until);
  task.day = first;
  task.series = item.id;
  const added = next
    .filter((day) => !kept.some((other) => other.day === day))
    .map((day) => occurrence(item, day));
  series = [...series.filter(({ id }) => id !== item.id), item];
  saveSeries(item, removed, [task, ...added]);
}

function endSeries(item, removed) {
  item.active = false;
  saveSeries(item, removed, []);
}

function extendSeries() {
  for (const item of series) {
    if (item.active && item.until < shift(today, horizon - 30)) {
      const from = shift(item.until, 1);
      item.until = shift(today, horizon);
      const added = occurrenceDays(item, from, item.until).map((day) => occurrence(item, day));
      saveSeries(item, [], added);
    }
  }
}

// Every occurrence of a series shows the same symbol.
function paintTask(task, icon) {
  const item = series.find(({ id }) => id === task.series);
  if (!item) {
    Object.assign(task, icon);
    saveTask(task);
    return;
  }
  const occurrences = tasks.filter((other) => other.series === item.id);
  for (const painted of [item, ...occurrences]) {
    Object.assign(painted, icon);
  }
  saveSeries(item, [], occurrences);
}
