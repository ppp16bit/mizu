const app = document.querySelector("#app");
const dialog = document.querySelector("dialog");

function openDialog(title, content) {
  dialog.innerHTML = `<div class="sheet">
    <div class="section-title">
      <h2 id="dialog-title" tabindex="-1">${title}</h2>
      ${actionButton("close", t("Fechar"), "close")}
    </div>
    ${content}
  </div>`;
  if (!dialog.open) {
    dialog.showModal();
  }
  // Without a natural first control, start at the title instead of highlighting the close button.
  const first = dialog.querySelector("[autofocus], .option, .destructive");
  (first || dialog.querySelector("h2")).focus();
}

function addItem() {
  openDialog(
    t("Criar"),
    `
    <button class="option" data-action="add-habit">${icon("drop")} ${t("Hábito")} ${icon("right")}</button>
    <button class="option" data-action="add-task">${icon("tasks")} ${t("Tarefa")} ${icon("right")}</button>`,
  );
}

function titleInput(placeholder, value = "") {
  return `<label>${t("Nome")}
    <input autofocus name="name" required maxlength="70" pattern=".*[^ ].*"
      placeholder="${placeholder}" value="${escapeText(value)}">
    </label>`;
}

function formActions(label, autofocus = "") {
  return `<p class="error" role="alert"></p>
    <button class="primary submit" type="submit" ${autofocus}>${label}</button>`;
}

// A set of small buttons that behaves as radio buttons or check boxes.
function toggles(type, name, legend, options, isChosen) {
  const buttons = options.map(
    ([value, label]) => `<label><input type="${type}" name="${name}" value="${value}"
      ${isChosen(value) ? "checked" : ""}><span>${label}</span></label>`,
  );
  return `<fieldset class="toggles pick-${name}"><legend>${legend}</legend>
    <div>${buttons.join("")}</div></fieldset>`;
}

function weekdayToggles(days) {
  const options = weekdayLabels().map((label, index) => [1 << index, label]);
  return toggles("checkbox", "days", t("Dias da semana"), options, (bit) => days & bit);
}

function chosenDays(form) {
  return new FormData(form).getAll("days").reduce((days, bit) => days | bit, 0);
}

function repeatFields(task, day) {
  const item = seriesOf(task);
  const repeat = item ? (item.days ? "weekly" : "monthly") : "none";
  const options = [
    ["none", t("Não repete")],
    ["weekly", t("Toda semana")],
    ["monthly", t("Todo mês")],
  ];
  return `<div class="repeating" ${item ? "hidden" : ""}>
    ${toggles("radio", "repeat", t("Repetir"), options, (value) => value === repeat)}
    <div class="weekly" ${repeat === "weekly" ? "" : "hidden"}>
      ${weekdayToggles(item?.days || weekdayBit(day))}</div></div>`;
}

function taskForm(index) {
  const task = tasks[index];
  const day = task?.day || activeDay();
  const scopes = [
    ["one", t("Só nesta")],
    ["next", t("Nesta e nas próximas")],
  ];
  const scope = seriesOf(task)
    ? toggles("radio", "scope", t("Mudar"), scopes, (value) => value === "one")
    : "";
  openDialog(
    task ? t("Editar tarefa") : t("Nova tarefa"),
    `
    <form data-kind="task" data-index="${index ?? ""}">
      ${titleInput(t("Ex.: Devolver livros"), task?.name)}
      ${iconField(task || { tone: tasks.length % 4 })}
      <div class="fields">
        <label>${t("Data")}
          <input name="date" type="date" required min="1900-01-01" max="9998-12-31" value="${day}">
        </label>
        <label>${t("Hora (opcional)")}<input name="time" type="time" value="${task?.time ?? ""}"></label>
      </div>
      ${scope}
      ${repeatFields(task, day)}
      ${formActions(task ? t("Salvar alterações") : t("Criar tarefa"))}
      ${task ? `<div class="form-extra"><button type="button" class="plain" data-action="remove-${index}">${t("Apagar tarefa")}</button></div>` : ""}
    </form>`,
  );
}

// Hours and minutes side by side. Together they make one number of minutes.
function timeFields(minutes, autofocus = "") {
  const field = (name, label, value, max, mark) => `<span><input name="${name}" type="number"
    inputmode="numeric" min="0" max="${max}" value="${value}" aria-label="${label}" ${autofocus}>${mark}</span>`;
  const hours = Math.floor(minutes / 60);
  return `<span class="time-fields">
    ${field("hours", t("Horas"), hours, Math.max(24, hours), t("{count}h", { count: "" }).trim())}
    ${field("minutes", t("Minutos"), minutes % 60, 59, t(units.minutes))}</span>`;
}

function chosenMinutes(form) {
  const fields = new FormData(form);
  return Number(fields.get("hours")) * 60 + Number(fields.get("minutes"));
}

function goalMessage(unit) {
  return unit === "minutes"
    ? t("Informe uma meta entre 1 minuto e 24 horas.")
    : t("Informe uma meta inteira entre 1 e 999.");
}

function goalField(unit, goal) {
  if (unit === "once") {
    return '<div class="goal" hidden></div>';
  }
  return unit === "minutes"
    ? `<div class="goal" role="group" aria-label="${t("Meta por dia")}">${t("Meta por dia")}
        ${timeFields(goal)}</div>`
    : `<label class="goal">${t("Meta por dia")}<input name="goal" type="number"
        inputmode="numeric" min="1" max="${largestGoal(unit)}" value="${goal}" required></label>`;
}

function habitForm(index) {
  const habit = habits[index];
  const plan = habit?.plans.at(-1) ?? { days: everyDay, goal: 1 };
  const unitNames = { once: "Feito ou não", minutes: "Tempo", pages: "Páginas", times: "Vezes" };
  const options = Object.entries(unitNames).map(
    ([value, name]) => `<option value="${value}">${t(name)}</option>`,
  );
  // Records already use the unit, so it only can be chosen for a new habit.
  const unit = habit
    ? `<p>${t("Registro diário")}: ${t(unitNames[habit.unit])}</p>`
    : `<label>${t("Registro diário")}<select name="unit">${options.join("")}</select></label>`;
  const day = dateText(today, { day: "numeric", month: "long" });
  const extra = habit
    ? `<div class="form-extra">
        <button type="button" class="plain" data-action="archive-${index}">${archived(habit) ? t("Desarquivar") : t("Arquivar")}</button>
        <button type="button" class="plain" data-action="erase-${index}">${t("Apagar")}</button></div>`
    : "";
  openDialog(
    habit ? t("Editar hábito") : t("Novo hábito"),
    `
    <form data-kind="habit" data-index="${index ?? ""}">
      ${titleInput(t("Ex.: Praticar inglês"), habit?.name)}
      ${iconField(habit || { symbol: "drop", tone: habits.length % 4 })}
      <div class="fields">${unit}${goalField(habit?.unit ?? "once", plan.goal)}</div>
      ${weekdayToggles(plan.days)}
      <p class="note">${habit ? t("Meta e dias novos valem de hoje em diante. O histórico não muda.") : t("A partir de hoje, {day}.", { day })}</p>
      ${formActions(habit ? t("Salvar alterações") : t("Criar hábito"))}
      ${extra}
    </form>`,
  );
}

// Every habit, including the ones off today and the archived.
function habitLibrary() {
  const when = (habit) => {
    const { days } = habit.plans.at(-1);
    return days === everyDay ? t("Todos os dias") : dayNames(days);
  };
  const rows = (isArchived) =>
    habits
      .map((habit, index) =>
        archived(habit) === isArchived
          ? `<button class="option" data-action="habit-${index}">
              ${activityIcon(habit)} <span>${escapeText(habit.name)}${isArchived ? "" : `<small>${when(habit)}</small>`}</span>
              ${icon("right")}</button>`
          : "",
      )
      .join("");
  const [current, old] = [rows(false), rows(true)];
  openDialog(
    t("Hábitos"),
    `<div class="icon-list">${current || `<p>${t("Nenhum hábito ainda.")}</p>`}
      ${old ? `<h3>${t("Arquivados")}</h3>${old}` : ""}
      <button class="option" data-action="add-habit">${icon("plus")} <span>${t("Criar hábito")}</span></button></div>`,
  );
}

function archiveHabit(habit) {
  const { plans } = habit;
  changePlan(habit, { active: archived(habit) });
  saveHabit(habit);
  dialog.close();
  render();
  showToast(archived(habit) ? t("Hábito arquivado.") : t("Hábito de volta."), () => {
    habit.plans = plans;
    saveHabit(habit);
  });
}

function eraseDialog(index) {
  const habit = habits[index];
  const count = Object.values(habit.logs).filter(Boolean).length;
  const keep = archived(habit)
    ? ""
    : `<button class="primary" data-action="archive-${index}" autofocus>${t("Arquivar e manter o histórico")}</button>`;
  openDialog(
    t("Apagar hábito"),
    `<p><b>${escapeText(habit.name)}</b></p>
    <p>${count ? t("Dias com registro: {count}. O histórico também será apagado e não volta.", { count }) : t("Este hábito ainda não tem registros.")}</p>
    ${count ? keep : ""}
    <div class="form-extra"><button class="plain" data-action="purge-${index}">${count ? t("Apagar com o histórico") : t("Apagar")}</button></div>`,
  );
}

function eraseHabit(habit) {
  habits = habits.filter((other) => other !== habit);
  save("delete_habit", { id: habit.id });
  finishEdit(t("Hábito apagado."));
}

function logForm(index) {
  const habit = habits[index];
  const day = activeDay();
  const value = habit.logs[day] || 0;
  const binary = habit.unit === "once";
  const completed = finished(habit, day);
  const goal = goalOn(habit, day);
  const timed = habit.unit === "minutes";
  const entry = timed
    ? timeFields(value, "autofocus")
    : `<input id="entry" name="amount" required type="number" inputmode="numeric"
        value="${value}" min="0" max="9999" autofocus>`;
  const controls = binary
    ? ""
    : `
    ${timed ? "" : `<label class="sr-only" for="entry">${t("Total do dia em {unit}", { unit: t(units[habit.unit]) })}</label>`}
    <div class="stepper">
      ${actionButton("less", t("Diminuir registro"), "minus", "secondary")}
      ${entry}
      ${actionButton("more", t("Aumentar registro"), "plus", "secondary")}
    </div>
    <p class="note">${t("Meta diária de {goal}", { goal: quantity(habit, goal) })}</p>`;
  const submit = binary
    ? completed
      ? t("Desfazer conclusão")
      : t("Marcar como feito")
    : t("Salvar registro");
  openDialog(
    t("Registrar hábito"),
    `
    <form data-kind="log" data-index="${index}" data-day="${day}">
      <div class="record">
        ${activityIcon(habit)}
        <h3>${escapeText(habit.name)}</h3><p>${longDate(day)}</p>
      </div>
      ${controls}
      ${formActions(submit, binary ? "autofocus" : "")}
      ${noteField(habit, day)}
      ${noteHistory(habit, day)}
      ${iconField(habit)}
      <div class="form-extra"><button type="button" class="plain" data-action="habit-${index}">${t("Editar hábito")}</button></div>
    </form>`,
  );
}

dialog.addEventListener("change", (event) => {
  if (event.target.name === "unit") {
    const { value } = event.target;
    dialog.querySelector(".goal").outerHTML = goalField(value, value === "minutes" ? 60 : 1);
  } else if (event.target.name === "repeat") {
    dialog.querySelector(".weekly").hidden = event.target.value !== "weekly";
  } else if (event.target.name === "scope") {
    dialog.querySelector(".repeating").hidden = event.target.value === "one";
  }
});

dialog.addEventListener(
  "invalid",
  (event) => {
    event.preventDefault();
    const field = event.target;
    const messages = {
      name: "Preencha o nome.",
      goal: "Informe uma meta inteira entre 1 e 999.",
      hours: "Informe até 24 horas e 59 minutos.",
      minutes: "Informe até 24 horas e 59 minutos.",
      amount: "Informe um número inteiro entre 0 e 9.999.",
      date: "Informe uma data válida.",
      time: "Informe uma hora válida ou deixe o campo vazio.",
    };
    field.form.querySelector(".error").textContent = t(messages[field.name]);
    field.focus();
  },
  true,
);

dialog.addEventListener("input", (event) => {
  if (event.target.form) {
    event.target.form.querySelector(".error").textContent = "";
  }
});

dialog.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  const fields = new FormData(form);
  const { kind, index } = form.dataset;
  const name = fields.get("name")?.trim();
  if (kind !== "log" && !name) {
    form.querySelector(".error").textContent = t("Preencha o nome.");
    form.elements.namedItem("name").focus();
    return;
  }

  if (kind === "log") {
    const habit = habits[index];
    // The form keeps its own day in case midnight passes while it is open.
    const { day } = form.dataset;
    const value = habit.unit === "minutes" ? chosenMinutes(form) : Number(fields.get("amount"));
    storeNote();
    staleNotes = false;
    Object.assign(habit, formIcon);
    saveHabit(habit);
    setLog(habit, day, habit.unit === "once" ? Number(!finished(habit, day)) : value);
    finishEdit(`${t("Registro atualizado.")} ${amount(habit, day)}.`);
  }

  if (kind === "task") {
    const task = tasks[index] ?? { id: newId(), done: false, series: null };
    const repeat = fields.get("scope") === "one" ? "keep" : fields.get("repeat");
    const days = repeat === "weekly" ? chosenDays(form) : 0;
    if (repeat === "weekly" && !days) {
      form.querySelector(".error").textContent = t("Escolha pelo menos um dia.");
      return;
    }
    const previousDay = task.day;
    let day = fields.get("date");
    Object.assign(task, formIcon, { name, day, time: fields.get("time") });
    const item = seriesOf(task);
    if (repeat === "weekly" || repeat === "monthly") {
      const monthDay = repeat === "monthly" ? Number(day.slice(-2)) : 0;
      repeatTask(task, { days, monthDay }, previousDay ?? day);
      day = task.day;
    } else {
      if (item && repeat === "none") {
        task.series = null;
        endSeries(item, pendingFrom(item, previousDay), previousDay);
      }
      if (index === "") {
        tasks.push(task);
      }
      saveTask(task);
    }
    selectedDay = day;
    const listed = screenId === "hoje" && day === today && openAtHome("tasks");
    const destination = listed ? "hoje" : "agenda";
    if (index === "") {
      revealItem(destination === "hoje" ? "tasks" : agendaList(day), tasksOn(day), task);
    }
    finishEdit(t("Tarefa salva."), destination);
    if (index === "") {
      const place = tasks.indexOf(task);
      showAdded(`.task:is([data-sort="${place}"], [data-task="${place}"])`);
    }
  }

  if (kind === "habit") {
    const days = chosenDays(form);
    if (!days) {
      form.querySelector(".error").textContent = t("Escolha pelo menos um dia.");
      return;
    }
    const habit = habits[index];
    const unit = habit?.unit ?? fields.get("unit");
    const goal = unit === "minutes" ? chosenMinutes(form) : Number(fields.get("goal") || 1);
    if (goal < 1 || goal > largestGoal(unit)) {
      form.querySelector(".error").textContent = goalMessage(unit);
      form.elements.namedItem("hours").focus();
      return;
    }
    if (habit) {
      if (goal !== habit.plans.at(-1).goal) {
        habit.step = stepFor(unit, goal);
      }
      Object.assign(habit, formIcon, { name });
      changePlan(habit, { goal, days });
      saveHabit(habit);
      finishEdit(t("Hábito salvo."));
      return;
    }
    const step = stepFor(unit, goal);
    const plans = [{ since: today, goal, days, active: true }];
    habits.push({ id: newId(), name, unit, step, plans, logs: {}, notes: {}, ...formIcon });
    saveHabit(habits.at(-1));
    const listed = openAtHome("habits");
    if (!listed) {
      selectedDay = today;
      agendaMode = "day";
    }
    revealItem(listed ? "habits" : "day-habits", habitsOn(today), habits.at(-1));
    finishEdit(t("Hábito criado."), listed ? "hoje" : "agenda");
    const place = habits.length - 1;
    showAdded(`:is(.habit[data-sort="${place}"], .day-habits [data-action="log-${place}"])`);
  }
});
