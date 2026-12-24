const dashboard = { lago: lakeDashboard, mare: tideDashboard, caderno: journalDashboard };
let concept;

let screenId;
let lastScreen = "hoje";
let selectedDay = today;
let agendaMode = "month";
let period = 7;

function activeDay() {
  return screenId === "agenda" ? selectedDay : today;
}

function render(previous = document.activeElement) {
  const before = snapshot();
  document.body.dataset.concept = concept;
  paintTheme(appearance);
  const warning = document.querySelector("#warning");
  const message = [recordsWarning, storageWarning].filter(Boolean).join(" ");
  warning.hidden = !message;
  warning.textContent = message;
  document.title = `${t(screens[screenId])} · Mizu — ${t(concepts[concept].name)}`;
  const pages = { hoje: dashboard[concept], agenda, progresso: progress, ajustes: settings };
  app.innerHTML = `${header()}<main tabindex="-1" id="main">${pages[screenId]()}</main>`;
  app.dataset.screen = `${concept}/${screenId}`;
  keepPhoto();
  fitLenses();
  updateParticles();
  if (previous === null) {
    enterScreen();
  }
  playChanges(before);
  if (previous?.dataset.action) {
    // The quick button can change action when the habit reaches its goal.
    const selector = previous.id ? `#${previous.id}` : `[data-action="${previous.dataset.action}"]`;
    app.querySelector(selector)?.focus({ preventScroll: true });
  }
}

let keptPhoto = null;

// Reuse the photo of an unchanged picture, even after another screen, so it is never painted again
// for a logged habit or in the middle of a slide.
function keepPhoto() {
  const next = app.querySelector("main .photo");
  if (
    next &&
    keptPhoto?.className === next.className &&
    keptPhoto.querySelector("img").src === next.querySelector("img").src
  ) {
    next.replaceWith(keptPhoto);
  } else if (next || !appearance.image) {
    keptPhoto = next;
  }
}

function navigate(firstLoad = false) {
  const from = screenId;
  const [key, page] = location.hash.slice(1).split("/");
  const next = Object.hasOwn(concepts, key) ? key : savedLayout();
  const sameConcept = concept === next;
  if (!sameConcept) {
    concept = next;
    storageWarning = "";
    appearance = readAppearance(next);
    rememberLayout(next);
  }
  screenId = Object.hasOwn(screens, page) ? page : "hoje";
  if (screenId !== "ajustes") {
    lastScreen = screenId;
  }
  const leaving = app.querySelector("main");
  const position = leaving?.getBoundingClientRect();
  picker.close();
  dialog.close();
  closeMenu();
  render(null);
  if (!firstLoad) {
    document.querySelector("main").focus({ preventScroll: true });
    window.scrollTo(0, 0);
    if (sameConcept && from !== screenId && [from, screenId].includes("ajustes")) {
      slideScreen(leaving, position, screenId === "ajustes" ? 1 : -1);
    }
  }
}

function finishEdit(message, destination = screenId) {
  dialog.close();
  if (destination === screenId) {
    render();
  } else {
    history.pushState(null, "", `#${concept}/${destination}`);
    navigate();
  }
  document.querySelector('.sr-only[role="status"]').textContent = message;
}

function selectDay(date, mode = "week") {
  selectedDay = date;
  if (screenId !== "agenda") {
    agendaMode = mode;
    location.hash = `${concept}/agenda`;
    return;
  }
  render();
}

function movePeriod(date) {
  const direction = date > selectedDay ? 1 : -1;
  selectDay(date);
  slideAgenda(direction);
}

function setAgendaMode(mode) {
  agendaMode = mode;
  render();
  slideAgenda(0);
}

function setPeriod(days) {
  if (days === period) {
    return;
  }
  const before = dayBounds();
  period = days;
  render();
  glideDays(before);
}

function moveMonth(delta) {
  const date = new Date(selectedDay);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + delta);
  movePeriod(date.toISOString().slice(0, 10));
}

function stepRecord(direction) {
  const input = dialog.querySelector("#entry");
  const habit = habits[input.form.dataset.index];
  const value = Number(input.value) + direction * habit.step;
  input.value = Math.min(Number(input.max), Math.max(0, value));
  input.form.querySelector(".error").textContent = "";
}

function handleItem(action) {
  const index = Number(action.split("-")[1]);
  if (action.startsWith("choose-")) {
    const next = action.slice(7);
    if (concept !== next) {
      location.hash = `${next}/${screenId}`;
    }
  } else if (action.startsWith("menu-")) {
    toggleMenu(action.slice(5));
  } else if (/^(paper|ink)Theme-/.test(action)) {
    const [setting, value] = action.split("-");
    saveAppearance({ [setting]: value });
    // The list stays open to compare themes on the page around it.
    fillMenu();
    placeMenu();
    menu.querySelector('[aria-selected="true"]').focus();
  } else if (action.startsWith("language-")) {
    closeMenu();
    chooseLanguage(action.slice(9));
  } else if (/^(accent|glass|effect|particles|typography)-/.test(action)) {
    const [setting, value] = action.split("-");
    saveAppearance({ [setting]: value });
  } else if (action.startsWith("task-")) {
    tasks[index].done = !tasks[index].done;
    saveTask(tasks[index]);
    render();
  } else if (action.startsWith("edit-")) {
    taskForm(index);
  } else if (action.startsWith("log-")) {
    logForm(index);
  } else if (action.startsWith("symbol-") || action.startsWith("taskIcon-")) {
    const isHabit = action.startsWith("symbol-");
    const item = isHabit ? habits[index] : tasks[index];
    chooseDesign(item, (design) => {
      Object.assign(item, design);
      if (isHabit) {
        saveHabit(item);
      } else {
        saveTask(item);
      }
      render();
      if (dialog.open) {
        iconLibrary();
        dialog.querySelector(`[data-action="${action}"]`)?.focus();
      }
    });
  } else if (action.startsWith("step-")) {
    const habit = habits[index];
    const value = habit.logs[today] || 0;
    setLog(habit, today, finished(habit) ? 0 : Math.min(habit.goal, value + habit.step));
    finishEdit(`${habit.name}. ${amount(habit, today)}.`);
  } else if (action.startsWith("day-")) {
    selectDay(action.slice(4), "day");
  } else if (action.startsWith("open-")) {
    selectedDay = action.slice(5);
    setAgendaMode("day");
  } else if (action.startsWith("plan-")) {
    selectedDay = action.slice(5);
    taskForm();
  } else if (action.startsWith("hour-")) {
    taskForm(undefined, action.slice(5) + ":00");
  } else if (action.startsWith("later-")) {
    rescheduleDialog(index);
  } else if (action.startsWith("move-")) {
    moveTask(index, { day: action.split("-").slice(2).join("-") });
  }
}

const commands = {
  new: addItem,
  "add-habit": habitForm,
  "add-task": () => taskForm(),
  "undo-move": undoMove,
  "sort-time": () => {
    manualDays.delete(activeDay());
    save("order_by_time", { day: activeDay() });
    render();
  },
  more: () => stepRecord(1),
  less: () => stepRecord(-1),
  close: () => dialog.close(),
  retry: start,
  today: () => selectDay(today),
  "prev-day": () => movePeriod(shift(selectedDay, -1)),
  "next-day": () => movePeriod(shift(selectedDay, 1)),
  "prev-week": () => movePeriod(shift(activeDay(), -7)),
  "next-week": () => movePeriod(shift(activeDay(), 7)),
  "prev-month": () => moveMonth(-1),
  "next-month": () => moveMonth(1),
  day: () => setAgendaMode("day"),
  month: () => setAgendaMode("month"),
  week: () => setAgendaMode("week"),
  seven: () => setPeriod(7),
  fourteen: () => setPeriod(14),
  "customize-image": () => atmosphereDialog(appearance.mode),
  "customize-prism": () => atmosphereDialog("prism"),
  "form-icon": editFormIcon,
  "icon-library": iconLibrary,
  system: () => saveAppearance({ theme: "system" }),
  paper: () => saveAppearance({ theme: "paper" }),
  ink: () => saveAppearance({ theme: "ink" }),
};

document.addEventListener("click", (event) => {
  if (event.target === dialog) {
    dialog.close();
    return;
  }
  const button = event.target.closest("[data-action]");
  if (button) {
    const action = button.dataset.action;
    if (Object.hasOwn(commands, action)) {
      commands[action]();
    } else {
      handleItem(action);
    }
  }
});

document.querySelector(".skip").addEventListener("click", (event) => {
  event.preventDefault();
  document.querySelector("main").focus();
});

// Follow the calendar when the app stays open past midnight or returns from the background.
function refreshDay() {
  const day = localDay();
  if (day === today || sorting || dragged !== null) {
    return;
  }
  if (selectedDay === today) {
    selectedDay = day;
  }
  today = day;
  render();
}

async function start() {
  applyLanguage();
  await showTitleBar();
  try {
    await loadRecords();
  } catch (error) {
    console.error("load", error);
    app.innerHTML = `<main id="main" tabindex="-1"><section class="panel empty" role="alert">
      <h1>${t("Não foi possível abrir seus registros")}</h1>
      <p>${t("Nada foi apagado. Tente de novo ou reinicie o Mizu.")}</p>
      <button class="primary" data-action="retry">${t("Tentar de novo")}</button></section></main>`;
    return;
  }
  navigate(true);
  window.addEventListener("hashchange", () => navigate());
  document.addEventListener("visibilitychange", refreshDay);
  setInterval(refreshDay, 30000);
}

start();
