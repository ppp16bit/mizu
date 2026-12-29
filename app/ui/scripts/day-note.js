// The Markdown of a day in a window of the app: a page to read and, with the pencil, the source of
// its habits and tasks. What changes in the source changes the records. The text of the day is
// written in Agenda, so here it is only shown.
let undoNote = null;

function daySource(day) {
  const line = (done, words) => `- [${done ? "x" : " "}] ${words}`;
  return [
    `## ${t("Hábitos")}\n`,
    ...habitsOn(day).map((habit) => line(finished(habit, day), habitWords(habit, day))),
    `\n## ${t("Tarefas")}\n`,
    ...tasksOn(day).map((task) => line(task.done, taskWords(task))),
  ].join("\n");
}

function readNote(editing = false, source = daySource(selectedDay)) {
  const [title, ...lines] = dayText(selectedDay).split("\n");
  const contents = editing
    ? `<textarea class="note-source" data-day="${selectedDay}" spellcheck="false"
        aria-label="${t("Editar Markdown")}">${escapeText(source)}</textarea>`
    : `<div class="reading">${markdown(lines.join("\n"))}</div>`;
  openDialog(escapeText(title.replace(/^# /, "")), `${contents}<p class="error" role="alert"></p>`);
  const control = editing
    ? actionButton("save-note", t("Concluir edição"), "check")
    : actionButton("edit-note", t("Editar Markdown"), "pencil");
  dialog.querySelector("#dialog-title").insertAdjacentHTML("afterend", control);
  if (editing) {
    placeCaret(dialog.querySelector(".note-source"));
  }
}

function refuse(message, line = "") {
  throw Object.assign(new Error(message), { line });
}

// Every line below a title is an item, even without its marks.
function sourceLines(source) {
  const sections = { habits: [], tasks: [] };
  const titles = { [t("Hábitos")]: sections.habits, [t("Tarefas")]: sections.tasks };
  let section;
  for (const line of source.split("\n")) {
    const title = line.match(/^\s*#{1,6}\s+(.+?)\s*$/)?.[1];
    if (title) {
      const known = Object.keys(titles).find(
        (name) => normalizeTerm(name) === normalizeTerm(title),
      );
      section = titles[known];
    }
    if (line.trim() && !section) {
      const names = { habits: t("Hábitos"), tasks: t("Tarefas") };
      refuse(t("Escreva os itens abaixo de ## {habits} ou ## {tasks}.", names), line);
    }
    if (!title) {
      const [, mark, words] = line.match(/^\s*(?:[-*+](?:\s+|$))?(?:\[([ xX])\]\s*)?(.*?)\s*$/);
      if (words) {
        section.push({ line, words, done: /x/i.test(mark ?? "") });
      }
    }
  }
  return sections;
}

function readHabit(item, day) {
  const { words, line } = item;
  const known = habitsOn(day).find((habit) => habitWords(habit, day) === words);
  if (known) {
    return { ...item, name: known.name };
  }
  const [, name, value, goal, unit] = words.match(/^(.+?)(?::\s*(\d+)(?:\s*\/\s*(\d+)\s*(.*))?)?$/);
  // "Ler: muito" is a mistake in the record and not a new name.
  if (habitsOn(day).some((habit) => habit.unit !== "once" && name.startsWith(`${habit.name}:`))) {
    refuse(t("Informe um número inteiro entre 0 e 9.999."), line);
  }
  const number = (digits) => (digits === undefined ? undefined : Number(digits));
  return { ...item, name, value: number(value), goal: number(goal), unit };
}

function readTask(item, day) {
  const { words, line } = item;
  const known = tasksOn(day).find((task) => taskWords(task) === words);
  if (known) {
    return { ...item, name: known.name, time: known.time };
  }
  const [, hour, name] = words.match(/^(?:(\d{1,2}:\d{2})(?:\s+|$))?(.*)$/);
  const time = hour?.padStart(5, "0") ?? "";
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    refuse(t("Data ou hora inválida."), line);
  }
  if (!name) {
    refuse(t("Preencha o nome."), line);
  }
  return { ...item, name, time };
}

// Finds the record of each line: the one with the same words, then the one with the same name. A
// new name in the place of a missing one is the same record renamed.
function matchLines(lines, records) {
  const found = new Map();
  const free = new Set(records);
  const match = (line, record) => {
    if (record) {
      found.set(line, record);
      free.delete(record);
    }
  };
  for (const same of [
    (line, record) => record.name === line.name && record.time === line.time,
    (line, record) => record.name === line.name,
  ]) {
    for (const line of lines.filter((line) => !found.has(line))) {
      match(
        line,
        [...free].find((record) => same(line, record)),
      );
    }
  }
  const kept = new Map(found);
  const missing = new Set(free);
  for (const [index, line] of lines.entries()) {
    if (!found.has(line)) {
      const above = kept.get(lines.slice(0, index).findLast((other) => kept.has(other)));
      const place = (record) =>
        records.slice(0, records.indexOf(record)).findLast((other) => !missing.has(other));
      match(
        line,
        [...free].find((record) => place(record) === above),
      );
    }
  }
  return { found, removed: [...free] };
}

// Runs a change of the note and keeps how to undo it.
function changeRecord(record, change, store) {
  return () => {
    const before = Object.fromEntries(Object.keys(change).map((key) => [key, record[key]]));
    Object.assign(record, change);
    store(record);
    return () => {
      Object.assign(record, before);
      store(record);
    };
  };
}

function habitChanges(lines, day) {
  const due = habitsOn(day);
  const { found, removed } = matchLines(lines, due);
  if (removed.length) {
    refuse(
      t("Um hábito não sai por aqui. Abra o hábito para arquivar ou apagar."),
      removed[0].name,
    );
  }
  return lines.flatMap((item) => {
    const { line, name, done, value, goal, unit } = item;
    // One with a day off can still be done.
    const habit =
      found.get(item) ?? habits.find((other) => other.name === name && !due.includes(other));
    checkLine(line, () => checkName(name));
    if (!habit) {
      return [newHabit(item, day)];
    }
    const planned = goalOn(habit, day);
    const other =
      habit.unit === "once"
        ? value !== undefined
        : goal !== undefined && (goal !== planned || unit !== unitLabel(habit, planned));
    if (other) {
      refuse(t("A meta e a unidade mudam no próprio hábito."), line);
    }
    const changes = [];
    if (name !== habit.name) {
      changes.push(changeRecord(habit, { name }, saveHabit));
    }
    const before = habit.logs[day] || 0;
    let next = value ?? before;
    // The box decides when the number stays as it was.
    if (next === before && done !== finished(habit, day)) {
      next = done ? planned : 0;
    }
    if (next !== before) {
      checkLine(line, () => checkLog(habit, day, next));
      changes.push(() => requestLog(habit, day, next).undo);
    }
    return changes;
  });
}

function newHabit({ line, name, done, value = 0, goal = 1, unit = "" }, day) {
  const kind = Object.keys(units).find((key) =>
    [t(units[key]), key === "times" && t("vez")].includes(unit),
  );
  if (!kind) {
    refuse(t("A meta e a unidade mudam no próprio hábito."), line);
  }
  if (goal < 1 || goal > largestGoal(kind)) {
    refuse(goalMessage(kind), line);
  }
  const since = day < today ? day : today;
  const plans = [{ since, goal, days: everyDay, active: true }];
  const icon = { symbol: "drop", tone: habits.length % 4 };
  const habit = {
    ...{ id: newId(), name, unit: kind, step: stepFor(kind, goal), ...icon },
    ...{ plans, logs: {}, notes: {} },
  };
  const logged = value || (done ? goal : 0);
  if (logged) {
    checkLine(line, () => checkLog(habit, day, logged));
  }
  return () => {
    habits.push(habit);
    saveHabit(habit);
    if (logged) {
      setLog(habit, day, logged);
    }
    return () => {
      habits = habits.filter((other) => other !== habit);
      save("delete_habit", { id: habit.id });
    };
  };
}

function taskChanges(lines, day) {
  const before = tasksOn(day);
  const manualBefore = manualDays.has(day);
  const { found, removed } = matchLines(lines, before);
  const changes = lines.flatMap((item) => {
    const { line, name, time, done } = item;
    const task = found.get(item);
    checkLine(line, () => checkName(name));
    if (!task) {
      return [
        () => {
          const { undo } = requestTask(name, day, time, done);
          found.set(item, tasks.at(-1));
          return undo;
        },
      ];
    }
    return task.name === name && task.time === time && task.done === done
      ? []
      : [changeRecord(task, { name, time, done }, saveTask)];
  });
  for (const task of removed) {
    changes.push(() => {
      tasks = tasks.filter((other) => other !== task);
      save("delete_task", { id: task.id });
      return () => {
        tasks.push(task);
        saveTask(task);
      };
    });
  }
  // Moving lines arranges the day by hand. Otherwise it keeps following the clock. This comes last,
  // so undoing it finds the tasks that were erased back in the list.
  const kept = lines.filter((item) => found.has(item)).map((item) => found.get(item));
  const moved = kept.some((task, index) => before.indexOf(task) < before.indexOf(kept[index - 1]));
  if (moved || (manualBefore && changes.length)) {
    changes.push(() => {
      orderDay(
        day,
        lines.map((item) => found.get(item)),
      );
      return () => (manualBefore ? orderDay(day, before) : orderByTime(day));
    });
  }
  return changes;
}

function orderDay(day, list) {
  const others = tasks.filter((task) => !list.includes(task));
  tasks = [...others, ...list];
  manualDays.add(day);
  save("order_tasks", { ids: tasks.map(({ id }) => id), day });
}

function checkLine(line, check) {
  try {
    check();
  } catch (error) {
    refuse(error.message, line);
  }
}

// Reads the whole note before changing anything, so a mistake leaves every record as it was.
function saveNote() {
  const area = dialog.querySelector(".note-source");
  const { day } = area.dataset;
  let changes = [];
  if (area.value !== daySource(day)) {
    try {
      const lines = sourceLines(area.value);
      changes = [
        ...habitChanges(
          lines.habits.map((item) => readHabit(item, day)),
          day,
        ),
        ...taskChanges(
          lines.tasks.map((item) => readTask(item, day)),
          day,
        ),
      ];
    } catch (error) {
      if (error.line === undefined) {
        throw error;
      }
      const line = error.line.trim();
      dialog.querySelector(".error").textContent = `${error.message} ${line && `“${line}”`}`;
      const start = area.value.indexOf(error.line);
      area.focus();
      if (line && start >= 0) {
        area.setSelectionRange(start, start + error.line.length);
      }
      return;
    }
  }
  const undos = changes.map((change) => change());
  render();
  readNote();
  if (undos.length) {
    undoNote = () => undos.forEach((undo) => undo());
    dialog.querySelector(".error").insertAdjacentHTML(
      "beforebegin",
      `<p class="note-saved" role="status">${t("Dia atualizado.")}
        <button class="plain" data-action="undo-note">${t("Desfazer")}</button></p>`,
    );
  }
}

function undoSavedNote() {
  undoNote();
  undoNote = null;
  render();
  readNote();
}

// Leaving without the check keeps the records, and what was written can still come back.
dialog.addEventListener("close", () => {
  const area = dialog.querySelector(".note-source");
  if (dialog.open) {
    return;
  }
  if (area && area.value !== daySource(area.dataset.day)) {
    const { value } = area;
    const { day } = area.dataset;
    area.remove();
    showToast(t("Edição descartada."), () => {
      selectedDay = day;
      readNote(true, value);
    });
  } else if (undoNote && dialog.querySelector(".note-saved")) {
    dialog.querySelector(".note-saved").remove();
    showToast(t("Dia atualizado."), undoNote);
  }
});
