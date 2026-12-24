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

function formActions(label) {
  return `<p class="error" role="alert"></p>
    <button class="primary submit" type="submit">${label}</button>`;
}

function taskForm(index, time = "") {
  const task = tasks[index];
  openDialog(
    task ? t("Editar tarefa") : t("Nova tarefa"),
    `
    <form data-kind="task" data-index="${index ?? ""}">
      ${titleInput(t("Ex.: Devolver livros"), task?.name)}
      ${iconField(task || { tone: tasks.length % 4 })}
      <div class="fields">
        <label>${t("Data")}
          <input name="date" type="date" required min="1900-01-01" max="9999-12-31"
            value="${task?.day || activeDay()}">
        </label>
        <label>${t("Hora (opcional)")}<input name="time" type="time" value="${task?.time || time}"></label>
      </div>
      ${formActions(task ? t("Salvar alterações") : t("Criar tarefa"))}
    </form>`,
  );
}

function habitForm() {
  openDialog(
    t("Novo hábito"),
    `
    <form data-kind="habit">
      ${titleInput(t("Ex.: Praticar inglês"))}
      ${iconField({ symbol: "drop", tone: habits.length % 4 })}
      <div class="fields">
        <label>${t("Registro diário")}
          <select name="unit">
            <option value="once">${t("Feito ou não")}</option>
            <option value="minutes">${t("Minutos")}</option>
            <option value="pages">${t("Páginas")}</option>
            <option value="times">${t("Vezes")}</option>
          </select>
        </label>
        <label hidden>${t("Meta")}<input name="goal" type="number" inputmode="numeric"
          min="1" max="999" value="1" required disabled></label>
      </div>
      <p class="note">${t("A partir de hoje, {day}.", { day: dateText(today, { day: "numeric", month: "long" }) })}</p>
      ${formActions(t("Criar hábito"))}
    </form>`,
  );
}

function logForm(index) {
  const habit = habits[index];
  const day = activeDay();
  const value = habit.logs[day] || 0;
  const binary = habit.unit === "once";
  const completed = finished(habit, day);
  const unitsText = unitLabel(habit, habit.goal);
  const controls = binary
    ? ""
    : `
    <label class="sr-only" for="entry">${t("Total do dia em {unit}", { unit: t(units[habit.unit]) })}</label>
    <div class="stepper">
      ${actionButton("less", t("Diminuir registro"), "minus", "secondary")}
      <input id="entry" name="amount" required type="number" inputmode="numeric"
        value="${value}" min="0" max="9999" autofocus>
      ${actionButton("more", t("Aumentar registro"), "plus", "secondary")}
    </div>
    <p class="note">${t("Meta diária de {goal}", { goal: `${habit.goal} ${unitsText}` })}</p>`;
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
      ${iconField(habit)}
      ${formActions(submit)}
    </form>`,
  );
}

dialog.addEventListener("change", (event) => {
  if (event.target.name === "unit") {
    const goal = dialog.querySelector('[name="goal"]');
    goal.disabled = event.target.value === "once";
    goal.parentElement.hidden = goal.disabled;
    goal.value = event.target.value === "minutes" ? 30 : 1;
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
    Object.assign(habit, formIcon);
    saveHabit(habit);
    setLog(
      habit,
      day,
      habit.unit === "once" ? Number(!finished(habit, day)) : Number(fields.get("amount")),
    );
    finishEdit(`${t("Registro atualizado.")} ${amount(habit, day)}.`);
  }

  if (kind === "task") {
    const day = fields.get("date");
    const task = {
      ...formIcon,
      id: tasks[index]?.id ?? newId(),
      day,
      name,
      time: fields.get("time"),
      done: tasks[index]?.done ?? false,
    };
    if (index === "") {
      tasks.push(task);
    } else {
      tasks[index] = task;
    }
    saveTask(task);
    selectedDay = day;
    const destination = screenId === "hoje" && day === today ? "hoje" : "agenda";
    finishEdit(t("Tarefa salva."), destination);
  }

  if (kind === "habit") {
    const unit = fields.get("unit");
    const step = { once: 1, minutes: 10, pages: 5, times: 1 }[unit];
    const habit = {
      id: newId(),
      name,
      unit,
      step,
      start: today,
      logs: {},
      ...formIcon,
      goal: Number(fields.get("goal") || 1),
    };
    habits.push(habit);
    saveHabit(habit);
    finishEdit(t("Hábito criado."), "hoje");
    document.querySelector(".habit:last-child").scrollIntoView({ block: "nearest" });
  }
});

function iconLibrary() {
  function rows(items, key) {
    return items
      .map(
        (item, index) => `<button class="option" data-action="${key}-${index}">
      ${activityIcon(item)} <span>${escapeText(item.name)}</span> ${icon("right")}</button>`,
      )
      .join("");
  }
  openDialog(
    t("Ícones das atividades"),
    `<div class="icon-list">
    ${habits.length ? `<h3>${t("Hábitos")}</h3>${rows(habits, "symbol")}` : ""}
    ${tasks.length ? `<h3>${t("Tarefas")}</h3>${rows(tasks, "taskIcon")}` : ""}
    ${habits.length || tasks.length ? "" : `<p>${t("Crie um hábito ou uma tarefa para escolher ícones.")}</p>`}</div>`,
  );
}
