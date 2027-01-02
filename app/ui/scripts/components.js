function escapeText(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function actionButton(action, label, symbol, css = "") {
  return `<button type="button" class="icon-button ${css}" data-action="${action}"
    aria-label="${label}" title="${label}">${icon(symbol)}</button>`;
}

function heading(title, count = "", control = "") {
  return `<div class="section-title"><h2>${title}</h2>
    ${count ? `<span class="count">${count}</span>` : ""}${control}</div>`;
}

// Settings sit to the right of every screen. Inside them, the lines cross into a close mark.
function settingsLink() {
  const inside = screenId === "ajustes";
  const label = inside
    ? t("Fechar ajustes e voltar para {screen}", { screen: t(screens[lastScreen]) })
    : t("Abrir ajustes");
  return `<a class="settings-link glass ${inside ? "close" : ""}" aria-label="${label}"
    title="${label}" href="#${concept}/${inside ? lastScreen : "ajustes"}">
    <span><i></i><i></i><i></i></span></a>`;
}

function header() {
  const links = Object.entries(screens)
    .filter(([id]) => id !== "ajustes")
    .map(
      ([id, label]) => `
    <a href="#${concept}/${id}" ${id === screenId ? 'aria-current="page"' : ""}>
      ${icon(id)}<span>${t(label)}</span>
    </a>`,
    )
    .join("");
  return `<header class="bar">
    <div class="dock">
      <nav class="glass" aria-label="${t("Principal")}">${links}</nav>
    </div>
    <button class="create glass" data-action="new" aria-label="${t("Novo hábito ou tarefa")}"
      title="${t("Novo hábito ou tarefa")}">${icon("plus", 22)}</button>
    <div class="tools">
      ${settingsLink()}
    </div>
  </header>`;
}

function taskRow(task, planning = false) {
  const index = tasks.indexOf(task);
  const name = escapeText(task.name);
  return `<li class="task ${task.done ? "done" : ""}" style="--symbol-color:${symbolColor(task)}"
      ${planning ? `draggable="true" data-task="${index}"` : `data-sort="${index}"`}>
      <button class="checkbox" role="checkbox" aria-checked="${task.done}"
        aria-label="${name}" data-action="task-${index}" data-mark="${escapeText(task.id)}">
        <span>${task.done ? icon("check", 14) : ""}</span>
      </button>
      <button class="task-icon" aria-label="${t("Ícone de {name}", { name })}" data-action="taskIcon-${index}">
        ${activityIcon(task)}</button>
      <button class="task-title" data-action="edit-${index}" aria-label="${t("Editar tarefa {name}", { name })}">
        <span>${name}</span><time>${task.time || (concept === "caderno" ? t("Livre") : "")}</time>
      </button>
      ${planning ? laterButton(task) : ""}
    </li>`;
}

// A long list shows its start. The rest stays one touch away, until the app closes. Agenda has less
// room for each list, and the least in Semana, where every day opens apart.
const foldLimits = { habits: 6, tasks: 6, "day-habits": 4, "day-tasks": 4 };
const weekLimit = 3;
const openLists = new Set();

function foldLimit(kind) {
  return foldLimits[kind] ?? weekLimit;
}

function foldable(kind, list) {
  // Hiding a single item would save no space.
  return list.length > foldLimit(kind) + 1;
}

function shownItems(kind, list) {
  return foldable(kind, list) && !openLists.has(kind) ? list.slice(0, foldLimit(kind)) : list;
}

function foldButton(kind, list) {
  if (!foldable(kind, list)) {
    return "";
  }
  const open = openLists.has(kind);
  const count = list.length - foldLimit(kind);
  const label = open ? t("Mostrar menos") : t("Mais {count}", { count });
  return `<button class="fold" data-action="fold-${kind}" aria-expanded="${open}">
    <span>${label}</span>${icon("down", 16)}</button>`;
}

// Opens the list when this item would be in the part that is hidden.
function revealItem(kind, list, item) {
  if (list.includes(item) && !shownItems(kind, list).includes(item)) {
    openLists.add(kind);
  }
}

function toggleList(kind) {
  const list = () => app.querySelector(`[data-action="fold-${kind}"]`).previousElementSibling;
  const height = list().offsetHeight;
  if (!openLists.delete(kind)) {
    openLists.add(kind);
  }
  render();
  resizeList(list(), height, foldLimit(kind));
}

function taskActions(day) {
  const byTime = manualDays.has(day)
    ? actionButton("sort-time", t("Ordenar por horário"), "clock")
    : "";
  return `<div class="list-actions">${byTime}
    ${actionButton("add-task", t("Adicionar tarefa"), "plus")}</div>`;
}

function taskList(day, planning = false) {
  const list = tasksOn(day);
  const kind = planning ? "day-tasks" : "tasks";
  const rows = shownItems(kind, list)
    .map((task) => taskRow(task, planning))
    .join("");
  const title = planning ? heading : homeHeading;
  const empty = `<div class="empty"><p>${t("Nenhuma tarefa para este dia.")}</p>
    <button class="plain" data-action="add-task">${icon("plus")} ${t("Adicionar tarefa")}</button></div>`;
  return `<section class="panel tasks">
    ${title(t("Tarefas"), list.length ? `${completed(list)} / ${list.length}` : "", taskActions(day))}
    ${rows ? `<ul>${rows}</ul>` : empty}
    ${foldButton(kind, list)}
    ${planning ? "" : earlierList()}
  </section>`;
}

const earlierLimit = 3;
let showAllEarlier = false;

function earlierList() {
  const list = earlierTasks();
  if (!list.length) {
    return "";
  }
  const shown = showAllEarlier ? list : list.slice(0, earlierLimit);
  const rows = shown.map((task) => {
    const index = tasks.indexOf(task);
    const name = escapeText(task.name);
    const bring = t("Trazer {name} para hoje", { name });
    return `<li class="task" style="--symbol-color:${symbolColor(task)}">
      <button class="checkbox" role="checkbox" aria-checked="false" aria-label="${name}"
        data-action="task-${index}"><span></span></button>
      <button class="task-title" data-action="edit-${index}" aria-label="${t("Editar tarefa {name}", { name })}">
        <span>${name}</span><time>${dateText(task.day, { day: "numeric", month: "short" })}</time></button>
      <button class="icon-button" data-action="move-${index}-${today}" aria-label="${bring}"
        title="${bring}">${icon("later")}</button>
    </li>`;
  });
  const more =
    list.length > shown.length
      ? `<button class="plain" data-action="all-earlier">${t("Mostrar todas ({count})", { count: list.length })}</button>`
      : "";
  return `<div class="earlier">
    <div class="earlier-title"><h3>${t("Ficou de antes")}</h3>
      ${list.length > 1 ? `<button class="plain" data-action="bring-earlier">${t("Trazer tudo para hoje")}</button>` : ""}
    </div>
    <ul>${rows.join("")}</ul>${more}</div>`;
}

// One segment per activity, so the trail never suggests more precision than the count.
function dayTrail(done, total) {
  const steps = Array.from(
    { length: total },
    (_, index) => `<i class="${index < done ? "filled" : ""}"></i>`,
  );
  return `<span class="trail" aria-hidden="true">${steps.join("")}</span>`;
}

// Time fills continuously, counted goals advance in steps and yes/no habits show the week.
function habitMeter(habit) {
  if (habit.unit === "once") {
    const week = recentDays(7).map(
      (day) =>
        `<i class="${finished(habit, day) ? "filled" : isDue(habit, day) || day === today ? "" : "off"}"></i>`,
    );
    return `<span class="week" aria-hidden="true" title="${t("Últimos 7 dias")}">${week.join("")}</span>`;
  }
  const value = habit.logs[today] || 0;
  const goal = goalOn(habit, today);
  const steps = Math.ceil(goal / habit.step);
  if (habit.unit === "minutes" || steps > 12) {
    const percent = Math.min(100, (value / goal) * 100);
    return `<span class="meter" aria-hidden="true"><i style="width:${percent}%"></i></span>`;
  }
  const segments = Array.from({ length: steps }, (_, index) => {
    const size = Math.min(habit.step, goal - index * habit.step);
    const fill = Math.max(0, Math.min(100, ((value - index * habit.step) / size) * 100));
    return `<span class="meter" style="flex-grow:${size}"><i style="width:${fill}%"></i></span>`;
  });
  return `<span class="steps" aria-hidden="true">${segments.join("")}</span>`;
}

function habitCard(habit, index) {
  const done = finished(habit);
  const value = habit.logs[today] || 0;
  const name = escapeText(habit.name);
  const increment = Math.min(habit.step, goalOn(habit, today) - value);
  const step = habit.unit === "once" ? "" : quantity(habit, increment);
  const vessel = concept === "mare";
  const noted = Boolean(habit.notes[today]);
  const quick = habit.unit === "once" || (vessel && !done);
  const action = quick ? "step" : "log";
  let label = t("Registrar {name}", { name });
  if (action === "step" && done) {
    label = t("Desfazer {name}", { name });
  } else if (action === "step") {
    label = step ? t("Somar {step} em {name}", { step, name }) : t("Concluir {name}", { name });
  }
  // In Ritmo each habit is a vessel that fills up to its goal.
  const level = Math.min(100, (value / goalOn(habit, today)) * 100);
  const meter = vessel && habit.unit !== "once" ? "" : habitMeter(habit);
  // An empty ring keeps a pending yes/no habit distinct from a finished one.
  const mark = done ? "check" : habit.unit === "once" ? "" : "plus";
  return `<article class="panel habit ${done ? "done" : ""}"
    data-sort="${index}" style="--symbol-color:${symbolColor(habit)}">
    ${vessel ? `<i class="water" style="height:${level}%"></i>` : ""}
    <button class="habit-icon" data-action="symbol-${index}" aria-label="${t("Ícone de {name}", { name })}">
      ${activityIcon(habit)}</button>
    <button class="habit-info" data-action="log-${index}"
      aria-label="${name}, ${amount(habit, today)}${noted ? `, ${t("com anotação")}` : ""}. ${t("Editar registro")}">
      <span class="habit-name">${name}</span>
      <span class="amount">${amount(habit, today)}${noted ? icon("page", 14) : ""}</span>
      ${meter}
    </button>
    <button class="log ${mark ? "" : "pending"}" id="quick-${index}" data-action="${action}-${index}"
      data-mark="${escapeText(habit.id)}"
      aria-label="${label}" title="${label}">
      ${mark ? icon(mark, 20) : ""}
      ${vessel && !done && step ? `<span>${step}</span>` : ""}
    </button>
  </article>`;
}

function habitActions() {
  return actionButton("add-habit", t("Adicionar hábito"), "plus");
}

function habitList() {
  const due = habitsOn(today);
  const count = due.filter((habit) => finished(habit)).length;
  const cards = shownItems("habits", due).map((habit) => habitCard(habit, habits.indexOf(habit)));
  const nothing = habits.some((habit) => !archived(habit))
    ? t("Nenhum hábito para hoje.")
    : t("Nenhum hábito ainda.");
  // Says why a habit is missing. Without one that waits for its day, only archived ones are left.
  const waiting = habits.filter((habit) => !archived(habit) && !due.includes(habit)).length;
  const others = waiting
    ? t("Mais {count} em outros dias", { count: waiting })
    : t("Ver todos os hábitos");
  // Vessels fill whole rows, and keep their size when the list opens. Others have two columns.
  const half = Math.ceil((foldable("habits", due) ? foldLimit("habits") : due.length) / 2);
  const columns = due.length > 5 ? half : Math.max(3, due.length);
  const empty = `<div class="panel empty"><p>${nothing}</p>
    <button class="plain" data-action="add-habit">${icon("plus")} ${t("Criar hábito")}</button></div>`;
  return `<section class="habits">
    ${homeHeading(t("Hábitos"), due.length ? `${count} / ${due.length}` : "", habitActions())}
    ${due.length ? `<div class="tiles" style="--columns:${columns}">${cards.join("")}</div>` : empty}
    ${foldButton("habits", due)}
    ${habits.length > due.length ? `<button class="plain" data-action="habit-library">${others}</button>` : ""}
  </section>`;
}

function monthLabel(day) {
  const label = t("{month} {year}", { month: monthName(day, "year"), year: day.slice(0, 4) });
  return label[0].toUpperCase() + label.slice(1);
}

function arrows(previous, next, noun) {
  return `<span class="arrows">
    ${actionButton(previous, t(`${noun} anterior`), "left")}
    ${actionButton(next, t(`${noun} seguinte`), "right")}
  </span>`;
}

// Weeks start on Monday.
function weekdayLabels() {
  const monday = "2024-01-01";
  return Array.from({ length: 7 }, (_, index) =>
    dateText(shift(monday, index), { weekday: "short" }).replace(".", ""),
  );
}

function dayNames(days) {
  return weekdayLabels()
    .filter((_, index) => days & (1 << index))
    .join(", ");
}

function taskCount(count) {
  return t(count === 1 ? "{count} tarefa" : "{count} tarefas", { count });
}

function calendar(selected) {
  const start = weekStart(selected);
  const days = weekdayLabels().map((label, index) => {
    const date = shift(start, index);
    const count = tasksOn(date).length;
    const planned = count ? `, ${taskCount(count)}` : "";
    const dots = "<i></i>".repeat(Math.min(3, count));
    return `<button class="day" ${date === today ? 'aria-current="date"' : ""}
      data-action="day-${date}" aria-label="${longDate(date)}${planned}"
      aria-pressed="${date === selected}">
      <small>${label}</small>
      <span>${Number(date.slice(-2))}</span>
      <span class="dots" aria-hidden="true">${dots}</span>
    </button>`;
  });
  return `<section class="panel calendar">
    ${heading(monthLabel(selected), "", arrows("prev-week", "next-week", "Semana"))}
    <div class="days">${days.join("")}</div>
  </section>`;
}
