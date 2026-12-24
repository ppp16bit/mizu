function habitGoal(habit) {
  return habit.unit === "once"
    ? t("Meta: 1 vez por dia")
    : t("Meta: {goal} por dia", { goal: `${habit.goal} ${unitLabel(habit, habit.goal)}` });
}

function habitTotal(habit, dates) {
  const total = dates.reduce((sum, day) => sum + (habit.logs[day] || 0), 0);
  if (habit.unit === "once" || !total) {
    return "";
  }
  return habit.unit === "minutes" ? duration(total) : `${total} ${unitLabel(habit, total)}`;
}

// Each day is a vessel: empty, partly filled, or full with a check once the goal is met.
function activityHistory(dates) {
  const rows = habits.map((habit) => {
    const eligible = dates.filter((day) => day >= habit.start);
    const cells = dates.map((day) => {
      const active = eligible.includes(day);
      const done = active && finished(habit, day);
      const value = active ? habit.logs[day] || 0 : 0;
      const fill = Math.min(100, Math.round((value / habit.goal) * 100));
      const title = `${longDate(day)} · ${active ? amount(habit, day) : t("Antes do início")}`;
      return `<span class="heat ${active ? "" : "inactive"} ${done ? "full" : ""}" data-day="${day}"
        style="--level:${fill}%" title="${title}">${done ? icon("check", 14) : ""}
        <span class="sr-only">${title}</span></span>`;
    });
    const reached = eligible.filter((day) => finished(habit, day)).length;
    return `<div class="history-row" style="--symbol-color:${symbolColor(habit)}">
      ${activityIcon(habit)}
      <div class="history-name"><span>${escapeText(habit.name)}</span>
        <small>${habitGoal(habit)}</small></div>
      <div class="heatmap">${cells.join("")}</div>
      <small class="reached"><span><b>${reached}</b>
        ${t(eligible.length === 1 ? "de {count} dia" : "de {count} dias", { count: eligible.length })}</span>${habitTotal(habit, dates)}</small>
    </div>`;
  });
  const axis = dates.map((day) => {
    const letter = dateText(day, { weekday: "narrow" });
    return `<small data-day="${day}" class="${day === today ? "current" : ""}">${letter}
      <b>${Number(day.slice(-2))}</b></small>`;
  });
  if (!habits.length) {
    return `<section class="panel history">${heading(t("Histórico por atividade"))}
      <p class="note">${t("O histórico aparece quando você cria um hábito.")}</p></section>`;
  }
  return `<section class="panel history">
    ${heading(t("Histórico por atividade"))}
    <p class="legend">
      <span><i class="heat-key full">${icon("check", 11)}</i> ${t("Meta atingida")}</span>
      <span><i class="heat-key" style="--level:45%"></i> ${t("Em parte")}</span>
      <span><i class="heat-key"></i> ${t("Sem registro")}</span>
    </p>
    <div class="history-grid">
      <div class="history-row axis" aria-hidden="true"><div class="heatmap">${axis.join("")}</div></div>
      ${rows.join("")}
    </div>
  </section>`;
}

function loggedMinutes(dates) {
  return habits
    .filter((habit) => habit.unit === "minutes")
    .flatMap((habit) => dates.map((day) => habit.logs[day] || 0))
    .reduce((total, value) => total + value, 0);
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

function progress() {
  const dates = recentDays(period);
  let reached = 0;
  let possible = 0;
  const bars = dates.map((day) => {
    const planned = habits.filter((habit) => day >= habit.start);
    const count = planned.filter((habit) => finished(habit, day)).length;
    reached += count;
    possible += planned.length;
    return `<div data-day="${day}" title="${longDate(day)}, ${t("{count} de {total} hábitos", { count, total: planned.length })}"
      class="${day === today ? "current" : ""}">
      <span class="column"><i style="height:${planned.length ? (count / planned.length) * 100 : 0}%"></i></span>
      <b>${count}</b>
      <small>${day.slice(-2)}</small>
    </div>`;
  });
  const list = tasks.filter((task) => dates.includes(task.day));
  const previous = period === 7 ? loggedMinutes(recentDays(14).slice(0, 7)) : null;
  return `<div class="page-title"><h1>${t("Progresso")}</h1>
      <div class="segmented">
        <button data-action="seven" aria-pressed="${period === 7}">${t("{count} dias", { count: 7 })}</button>
        <button data-action="fourteen" aria-pressed="${period === 14}">${t("{count} dias", { count: 14 })}</button>
      </div>
    </div>
    <div class="split report">
      <section class="panel chart">
        ${heading(t("Hábitos concluídos"), `${reached} / ${possible}`)}
        <p>${dateRange(dates[0], today)}</p>
        <div class="bars">${bars.join("")}</div>
      </section>
      <section class="panel metric">${icon("clock", 24)}
        <h2>${t("Tempo registrado")}</h2><strong>${duration(loggedMinutes(dates))}</strong>
        ${previous === null ? "" : `<p>${t("Semana anterior")}: ${duration(previous)}</p>`}
      </section>
      <section class="panel metric">${icon("tasks", 24)}
        <h2>${t("Tarefas concluídas")}</h2>
        <strong>${t("{done} de {total}", { done: completed(list), total: list.length })}</strong>
      </section>
      ${activityHistory(dates)}
    </div>`;
}
