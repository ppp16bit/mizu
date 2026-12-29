// What a copy has that the app does not, and the other way around. Both sides have the form of a
// copy: the records and the pictures of the days.

function same(a, b) {
  if (!a || !b || typeof a !== "object" || typeof b !== "object") {
    return (a ?? null) === (b ?? null);
  }
  return Object.keys({ ...a, ...b }).every((key) => same(a[key], b[key]));
}

// The year appears only when it is another one.
function shortDate(day, options = {}) {
  const year = day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" };
  return dateText(day, { ...options, day: "numeric", month: "short", ...year });
}

function changedTexts(before, after, texts) {
  return texts
    .map((text) => [text(before), text(after)])
    .filter(([previous, next]) => previous !== next)
    .map((pair) => pair.join(" → "));
}

function habitChange(before, after) {
  const found = changedTexts(before, after, [({ name }) => name]);
  // Without a record or with zero, a day looks the same.
  const days = Object.keys({ ...before.logs, ...after.logs }).filter(
    (day) => (before.logs[day] || 0) !== (after.logs[day] || 0),
  );
  if (days.length === 1) {
    const [day] = days;
    found.push(`${shortDate(day)}: ${amount(before, day)} → ${amount(after, day)}`);
  } else if (days.length) {
    found.push(t("Dias diferentes: {count}", { count: days.length }));
  }
  const noted = Object.keys({ ...before.notes, ...after.notes }).filter(
    (day) => before.notes[day] !== after.notes[day],
  );
  if (noted.length) {
    found.push(t("Anotações diferentes: {count}", { count: noted.length }));
  }
  const shown = { name: "", logs: {}, notes: {} };
  if (!same({ ...before, ...shown }, { ...after, ...shown })) {
    found.push(t("Outros detalhes"));
  }
  return found.join(" · ");
}

function taskChange(before, after) {
  const found = changedTexts(before, after, [
    ({ name }) => name,
    ({ done }) => (done ? t("Feita") : t("A fazer")),
    ({ day }) => shortDate(day),
    ({ time }) => time || t("Livre"),
  ]);
  const shown = { name: "", done: false, day: "", time: "" };
  if (!same({ ...before, ...shown }, { ...after, ...shown })) {
    found.push(t("Outros detalhes"));
  }
  return found.join(" · ");
}

// Pairs of an item and what happens to it. What did not change is left out.
function compareItems(before, after, describe) {
  const previous = new Map(before.map((item) => [item.id, item]));
  const kept = new Set(after.map(({ id }) => id));
  const pairs = after.map((item) => {
    const old = previous.get(item.id);
    return [item, old ? describe(old, item) : t("Entra")];
  });
  const removed = before.filter(({ id }) => !kept.has(id)).map((item) => [item, t("Sai")]);
  return [...pairs, ...removed].filter(([, detail]) => detail);
}

// Tasks of one series that change in the same way share a line.
function taskLines(before, after) {
  const lines = new Map();
  const repeated = new Set();
  for (const [task, detail] of compareItems(before.tasks, after.tasks, taskChange)) {
    const key = `${task.series ?? task.id} ${detail}`;
    const line = lines.get(key) ?? { name: task.name, detail, count: 0 };
    line.count += 1;
    lines.set(key, line);
    repeated.add(task.series);
  }
  const rules = compareItems(before.series, after.series, (old, item) =>
    same(old, item) ? "" : t("Repetição"),
  )
    .filter(([{ id }]) => !repeated.has(id))
    .map(([{ name }]) => ({ name, detail: t("Repetição"), count: 1 }));
  return [...lines.values(), ...rules];
}

function sameOrder(before, after) {
  const ids = [before, after].map((list) => list.map(({ id }) => id));
  const [first, second] = [ids[0], ids[1]].map((list, index) => {
    const other = new Set(ids[1 - index]);
    return list.filter((id) => other.has(id));
  });
  return same(first, second);
}

// The groups with something different, each with its lines. The order of a list has none.
function differences(before, after) {
  const [old, next] = [before.records, after.records];
  const lines = (pairs) => pairs.map(([{ name }, detail]) => ({ name, detail, count: 1 }));
  const written = ({ memos }) =>
    Object.entries(memos).map(([day, text]) => ({ id: day, name: shortDate(day), text }));
  const pictured = ({ pictures }) =>
    pictures.map(({ id, day, task }) => ({ id, name: shortDate(day), task }));
  const groups = [
    ["Hábitos", lines(compareItems(old.habits, next.habits, habitChange))],
    ["Tarefas", taskLines(old, next)],
    [
      "Anotações",
      lines(
        compareItems(written(old), written(next), (a, b) =>
          a.text === b.text ? "" : t("Texto diferente"),
        ),
      ),
    ],
    // Only the task of a picture can change.
    [
      "Imagens",
      lines(
        compareItems(pictured(before), pictured(after), (a, b) =>
          same(a.task, b.task) ? "" : t("Outra tarefa"),
        ),
      ),
    ],
  ].filter(([, found]) => found.length);
  const ordered =
    sameOrder(old.habits, next.habits) &&
    sameOrder(old.tasks, next.tasks) &&
    same(old.manualDays.toSorted(), next.manualDays.toSorted());
  return ordered ? groups : [...groups, ["Ordem da lista", []]];
}
