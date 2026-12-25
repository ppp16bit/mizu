function lakeDashboard() {
  const { total, done } = summary();
  return `<div class="lake">
    ${scene()}
    <div class="greeting">
      <h1>${t("Hoje")}</h1>
      <p>${longDate(today)}</p>
      <a class="daily-score" href="#lago/progresso">
        ${dayTrail(done, total)}
        <span>${t("{done} de {total}", { done, total })}
          <span class="score-detail">${t("atividades")} </span>${t("concluídas")}</span>
      </a>
    </div>
  </div>
  <div class="overview">
    ${habitList()}
    <div class="stack">${calendar(today)}${taskList(today)}</div>
  </div>`;
}

function tideDashboard() {
  const { total, done, percent } = summary();
  return `<div class="tide-title">
      <h1>${t("Hoje")}</h1>
      <a href="#mare/agenda">${icon("agenda", 18)} ${longDate(today)}</a>
    </div>
    <div class="tide-grid">
      <a class="panel pond" href="#mare/progresso">
        ${scene()}
        <span>${t("Ritmo do dia")} ${icon("arrow", 18)}</span>
        <strong>${percent}<small>%</small></strong>
        <span>${t("{done} de {total}", { done, total })} ${t("atividades")}</span>
        ${dayTrail(done, total)}
      </a>
      ${habitList()}
      ${taskList(today)}
    </div>`;
}

function journalDashboard() {
  return `<div class="journal-head">
      <h1><b>${today.slice(-2)}</b><span>${dateText(today, { weekday: "long" })}
        <small>${monthLabel(today)}</small></span></h1>
      ${scene()}
    </div>
    <div class="journal-grid">
      ${calendar(today)}
      ${taskList(today)}
      ${habitList()}
      <section class="panel tracking">
        ${heading(
          t("Últimos 7 dias"),
          "",
          `<a href="#caderno/progresso"
          aria-label="${t("Ver progresso")}">${icon("arrow")}</a>`,
        )}
        ${historyTable()}
      </section>
    </div>`;
}

function historyTable() {
  const dates = recentDays(7);
  const labels = dates.map((day) => {
    const letter = dateText(day, { weekday: "narrow" });
    return `<th scope="col"><abbr title="${longDate(day)}">${letter}</abbr></th>`;
  });
  const current = habits.filter((habit) => !archived(habit));
  const rows = current.map((habit) => {
    const cells = dates.map((day) => {
      const name = `${longDate(day)}, ${dayStatus(habit, day)}`;
      const mark = isDue(habit, day) ? "·" : "";
      return `<td title="${name}"><span class="sr-only">${name}</span>
        ${finished(habit, day) ? icon("check", 17) : mark}</td>`;
    });
    return `<tr><th scope="row">${escapeText(habit.name)}</th>${cells.join("")}</tr>`;
  });
  return `<table><thead><tr><td></td>${labels.join("")}</tr></thead>
    <tbody>${rows.join("")}</tbody></table>`;
}
