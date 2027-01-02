const agendaModes = { day: "Dia", week: "Semana", month: "Mês" };

function weekStart(day) {
  return shift(day, -weekday(day));
}

function periodLabel() {
  if (agendaMode === "month") {
    return monthLabel(selectedDay);
  }
  if (agendaMode === "day") {
    return longDate(selectedDay);
  }
  const first = weekStart(selectedDay);
  return dateRange(first, shift(first, 6));
}

function dateRange(first, last) {
  const values = {
    ...{ first: Number(first.slice(-2)), last: Number(last.slice(-2)) },
    ...{ opening: monthName(first, "day"), month: monthName(last, "day") },
  };
  return values.opening === values.month
    ? t("{first} a {last} de {month}", values)
    : t("{first} de {opening} a {last} de {month}", values);
}

function laterButton(task) {
  return `<button class="icon-button later" data-action="later-${tasks.indexOf(task)}"
    aria-label="${t("Reagendar {name}", { name: escapeText(task.name) })}" title="${t("Reagendar")}">${icon("later")}</button>`;
}

// The list that shows the tasks of a day in the open view.
function agendaList(day) {
  return agendaMode === "week" ? `week-${day}` : "day-tasks";
}

function dayHabits(day, marking = false) {
  const due = habitsOn(day);
  const reached = due.filter((habit) => finished(habit, day)).length;
  const rows = shownItems("day-habits", due)
    .map((habit) => {
      const index = habits.indexOf(habit);
      const note = habit.notes[day] ? `<em>${escapeText(plainText(habit.notes[day]))}</em>` : "";
      const contents = `${activityIcon(habit)}<span>${escapeText(habit.name)}${note}</span>
        <small>${day > today ? t("Planejado") : amount(habit, day)}</small>`;
      if (day > today) {
        return `<div>${contents}</div>`;
      }
      const row = `<button data-action="log-${index}">${contents}</button>`;
      const done = finished(habit, day);
      return marking
        ? `<div class="habit-row ${done ? "done" : ""}">
            <button class="checkbox" role="checkbox" aria-checked="${done}"
              aria-label="${escapeText(habit.name)}" data-action="mark-${index}"
              data-mark="${escapeText(habit.id)} ${day}">
              <span>${done ? icon("check", 14) : ""}</span></button>${row}</div>`
        : row;
    })
    .join("");
  const contents = rows
    ? `<div>${rows}</div>`
    : `<p class="note">${t("Nenhum hábito neste dia.")}</p>`;
  return `<section class="panel day-habits">
    ${heading(t("Hábitos"), due.length && day <= today ? `${reached} / ${due.length}` : "")}
    ${contents}${foldButton("day-habits", due)}</section>`;
}

function monthView() {
  const first = weekStart(selectedDay.slice(0, 8) + "01");
  const month = selectedDay.slice(0, 7);
  const cells = [];
  for (let day = first; day.slice(0, 7) <= month || cells.length % 7; day = shift(day, 1)) {
    const list = tasksOn(day);
    const visible = list.length > 3 ? 2 : 3;
    const chips = list.slice(0, visible).map(
      (task) => `<span class="chip ${task.done ? "done" : ""}" draggable="true"
          data-task="${tasks.indexOf(task)}" data-action="day-${day}"
          style="--symbol-color:${symbolColor(task)}">${escapeText(task.name)}</span>`,
    );
    const count = list.length ? `, ${taskCount(list.length)}` : "";
    const written = memos[day] || pictureDays.has(day) || habits.some(({ notes }) => notes[day]);
    const more = list.length > visible ? `<span class="more">+${list.length - visible}</span>` : "";
    cells.push(`<div class="cell ${day.slice(0, 7) === month ? "" : "faded"}" data-drop-day="${day}">
      <button class="day" data-action="day-${day}" ${day === today ? 'aria-current="date"' : ""}
        aria-label="${longDate(day)}${count}${written ? `, ${t("com anotação")}` : ""}" aria-pressed="${day === selectedDay}">
        <span>${Number(day.slice(-2))}</span>
        <span class="dots" aria-hidden="true">${"<i></i>".repeat(Math.min(3, list.length))}</span>
        ${written ? '<i class="written"></i>' : ""}
      </button>
      <div class="chips" aria-hidden="true">${chips.join("")}${more}</div>
    </div>`);
  }
  const labels = weekdayLabels()
    .map((label) => `<small>${label}</small>`)
    .join("");
  return `<section class="panel month" aria-label="${monthLabel(selectedDay)}">
      <div class="weekdays" aria-hidden="true">${labels}</div>
      <div class="days">${cells.join("")}</div>
    </section>
    <div class="stack">
      <h2 class="selected-day">${longDate(selectedDay)}</h2>
      ${taskList(selectedDay, true)}
      ${dayHabits(selectedDay)}
    </div>`;
}

function weekCard(task) {
  const index = tasks.indexOf(task);
  const name = escapeText(task.name);
  return `<li class="plan task ${task.done ? "done" : ""}" draggable="true" data-task="${index}"
    style="--symbol-color:${symbolColor(task)}">
    ${activityIcon(task)}
    <button class="checkbox" role="checkbox" aria-checked="${task.done}" aria-label="${name}"
      data-action="task-${index}" data-mark="${escapeText(task.id)}"><span>${task.done ? icon("check", 14) : ""}</span></button>
    <button class="plan-title" data-action="edit-${index}" aria-label="${t("Editar tarefa {name}", { name })}">
      <span>${name}</span>${task.time ? `<time>${task.time}</time>` : ""}</button>
    ${laterButton(task)}
  </li>`;
}

function weekView() {
  const first = weekStart(selectedDay);
  const labels = weekdayLabels();
  const columns = Array.from({ length: 7 }, (_, index) => {
    const day = shift(first, index);
    const list = tasksOn(day);
    const planned = habitsOn(day);
    const reached = planned.filter((habit) => finished(habit, day)).length;
    const score =
      day > today
        ? ""
        : `<span class="week-score" title="${t("{count} de {total} hábitos concluídos", { count: reached, total: planned.length })}">
            ${icon("drop", 13)} ${reached}/${planned.length}</span>`;
    return `<section class="week-day ${day === today ? "current" : ""}" data-drop-day="${day}"
      aria-label="${longDate(day)}">
      <header>
        <button data-action="open-${day}" aria-label="${t("Abrir {day}", { day: longDate(day) })}">
          <small>${labels[index]}</small><b>${Number(day.slice(-2))}</b></button>
        ${score}
      </header>
      <ul>${shownItems(`week-${day}`, list).map(weekCard).join("")}</ul>
      ${foldButton(`week-${day}`, list)}
      <button class="add-here" data-action="plan-${day}"
        aria-label="${t("Adicionar tarefa em {day}", { day: longDate(day) })}">${icon("plus", 18)}</button>
    </section>`;
  });
  return columns.join("");
}

function agenda() {
  const views = { day: dayView, week: weekView, month: monthView };
  const modes = Object.entries(agendaModes).map(
    ([mode, label]) =>
      `<button data-action="${mode}" aria-pressed="${mode === agendaMode}">${t(label)}</button>`,
  );
  const back =
    selectedDay === today
      ? ""
      : `<button class="secondary" data-action="today" aria-label="${t("Voltar para hoje")}">
          <span class="wide">${t("Voltar para hoje")}</span><span class="narrow">${t("Hoje")}</span></button>`;
  const note =
    agendaMode === "day"
      ? `<button class="plain read-note" data-action="read-note"
          title="${folderOn ? `Dias/${selectedDay}.md` : t("Ver em Markdown")}">
          ${icon("page")}<span>${t("Ver em Markdown")}</span></button>`
      : "";
  return `<div class="page-title beside-close"><h1>${t("Agenda")}</h1>
      ${actionButton("search-notes", t("Buscar nas anotações"), "search")}
      <div class="segmented" role="group" aria-label="${t("Intervalo")}">${modes.join("")}</div>
    </div>
    <div class="period">
      <h2 class="${agendaMode === "day" ? "selected-day" : ""}">${periodLabel()}</h2>
      ${back}${note}${arrows(`prev-${agendaMode}`, `next-${agendaMode}`, agendaModes[agendaMode])}
    </div>
    <div class="agenda ${agendaMode}-view">${views[agendaMode]()}</div>`;
}

const toast = document.querySelector("#toast");
let undoChange;
let toastTimer;

function hideToast() {
  toast.hidden = true;
  undoChange = null;
}

function showToast(message, undo) {
  toast.querySelector("span").textContent = message;
  toast.querySelector("button").hidden = !undo;
  undoChange = undo;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 7000);
}

function undoLast() {
  const undo = undoChange;
  hideToast();
  undo?.();
  render();
}

// Keep the task itself so Undo still works after the list changes order.
function moveTask(index, day) {
  const task = tasks[index];
  const previous = task.day;
  if (day === previous) {
    return;
  }
  task.day = day;
  saveTask(task);
  dialog.close();
  if (agendaMode === "week") {
    revealItem(agendaList(day), tasksOn(day), task);
  }
  render();
  const time = task.time ? `, ${task.time}` : "";
  showToast(`${longDate(day)}${time}`, () => {
    task.day = previous;
    saveTask(task);
  });
  settleTask(index);
}

function bringEarlier() {
  const list = earlierTasks();
  const days = list.map(({ day }) => day);
  const move = (dayAt) =>
    list.forEach((task, index) => {
      task.day = dayAt(index);
      saveTask(task);
    });
  move(() => today);
  render();
  showToast(longDate(today), () => move((index) => days[index]));
}

function removeTask(task, following) {
  const item = seriesOf(task);
  dialog.close();
  if (following && item) {
    const removed = [...new Set([task, ...pendingFrom(item, task.day)])];
    endSeries(item, removed, task.day);
    render();
    showToast(t("Repetição encerrada."), () => {
      item.active = true;
      saveSeries(item, [], removed);
    });
    return;
  }
  tasks = tasks.filter((other) => other !== task);
  save("delete_task", { id: task.id });
  render();
  showToast(t("Tarefa apagada."), () => {
    tasks.push(task);
    saveTask(task);
  });
}

function rescheduleDialog(index) {
  const task = tasks[index];
  const nextMonday = shift(weekStart(today), 7);
  const options = [
    ["Hoje", today],
    ["Amanhã", shift(today, 1)],
    ["Próxima segunda", nextMonday],
    ["Uma semana depois", shift(task.day, 7)],
  ].filter(([, day], position, all) => {
    const repeated = all.findIndex((option) => option[1] === day) !== position;
    return day !== task.day && !repeated;
  });
  const rows = options.map(
    ([label, day]) => `<button class="option" data-action="move-${index}-${day}">
      ${t(label)}<small>${dateText(day, { weekday: "short", day: "numeric", month: "short" })}</small>
    </button>`,
  );
  openDialog(
    t("Reagendar"),
    `<p>${escapeText(task.name)}</p>
    <div class="reschedule">${rows.join("")}
      <button class="option" data-action="edit-${index}">${t("Escolher data e hora")} ${icon("right")}</button>
    </div>`,
  );
}

let dragged = null;
let pressed = null;

app.addEventListener("pointerdown", (event) => {
  pressed = event.target.closest("[data-task]");
});

app.addEventListener("dragstart", (event) => {
  const item = event.target.closest?.("[data-task]");
  if (!item) {
    return;
  }
  // Scrolling after the press can leave another task under the pointer. Never move that one.
  if (item !== pressed) {
    event.preventDefault();
    return;
  }
  dragged = item.dataset.task;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", tasks[dragged].name);
  item.classList.add("dragging");
});

function dropTarget(event) {
  return dragged === null ? null : event.target.closest?.("[data-drop-day]");
}

function markTarget(target) {
  for (const marked of app.querySelectorAll(".drop-here")) {
    marked.classList.toggle("drop-here", marked === target);
  }
  target?.classList.add("drop-here");
}

app.addEventListener("dragover", (event) => {
  const target = dropTarget(event);
  markTarget(target);
  if (target) {
    event.preventDefault();
  }
});

app.addEventListener("drop", (event) => {
  const target = dropTarget(event);
  if (!target) {
    return;
  }
  event.preventDefault();
  const index = dragged;
  dragged = null;
  moveTask(index, target.dataset.dropDay);
});

app.addEventListener("dragend", () => {
  dragged = null;
  markTarget(null);
  app.querySelector(".dragging")?.classList.remove("dragging");
});
