function lakeDashboard() {
  const { total, done, percent } = homeSummary();
  return `<div class="lake">
    ${scene()}
    <div class="greeting plate">
      <h1 class="headline" style="--level:${percent}">${t("Hoje")}</h1>
      <p>${longDate(today)}</p>
      <a class="daily-score" href="#lago/progresso">
        ${dayTrail(done, total)}
        <span>${t("{done} de {total}", { done, total })}
          <span class="score-detail">${t("atividades")} </span>${t("concluídas")}</span>
      </a>
    </div>
  </div>
  <div class="overview">
    ${homeTabs()}
    ${shownAtHome("habits") ? habitList() : ""}
    <div class="stack">${calendar(today)}${shownAtHome("tasks") ? taskList(today) : ""}</div>
  </div>`;
}

function tideDashboard() {
  const { total, done, percent } = homeSummary();
  return `<div class="pond">
      ${scene()}
      <div class="greeting plate">
        <h1>${t("Hoje")}</h1>
        <p>${longDate(today)}</p>
        <strong class="headline" style="--level:${percent}">${percent}<small>%</small></strong>
        ${dayTrail(done, total)}
        <span class="score">${t("{done} de {total}", { done, total })} ${t("atividades")}</span>
      </div>
    </div>
    <div class="tide-grid">
      ${homeTabs()}
      ${shownAtHome("habits") ? habitList() : ""}
      ${shownAtHome("tasks") ? taskList(today) : ""}
      ${weekTide()}
    </div>`;
}

// The share of each day that was completed, drawn as one tide.
function weekTide() {
  const days = recentDays(7).map((day) => ({ day, ...summary(day) }));
  const points = days.map(({ percent }, index) => [index * 40 + 20, 94 - percent * 0.86]);
  const [first, last] = [points[0][1], points.at(-1)[1]];
  const curves = points.slice(1).map(([x, y], index) => {
    const middle = x - 20;
    return `C${middle} ${points[index][1]} ${middle} ${y} ${x} ${y}`;
  });
  const line = `M0 ${first}H20${curves.join("")}H280`;
  const labels = days.map(
    ({ day, percent, total }) => `<span class="${day === today ? "current" : ""}"
      title="${longDate(day)}"><b>${total ? `${percent}%` : "–"}</b>
      <small>${dateText(day, { weekday: "short" }).replace(".", "")}</small></span>`,
  );
  const link = `<a href="#mare/progresso" aria-label="${t("Ver progresso")}">${icon("arrow")}</a>`;
  return `<section class="panel week-tide">
    ${heading(t("Últimos 7 dias"), "", link)}
    <svg aria-hidden="true" viewBox="0 0 280 100" preserveAspectRatio="none">
      <path class="depth" d="${line}V100H0Z"/><path class="surface" d="${line}"/>
      <path class="now" d="M260 ${last}V100"/></svg>
    <div>${labels.join("")}</div>
  </section>`;
}

function journalDashboard() {
  return `<div class="journal-head">
      <h1 class="plate"><b class="headline" style="--level:${homeSummary().percent}">${today.slice(-2)}</b><span>${dateText(today, { weekday: "long" })}
        <small>${monthLabel(today)}</small></span></h1>
      ${scene()}
    </div>
    <div class="journal-grid">
      ${calendar(today)}
      ${homeTabs()}
      ${shownAtHome("tasks") ? taskList(today) : ""}
      ${shownAtHome("habits") ? habitList() + habitHistory() : ""}
    </div>`;
}

function habitHistory() {
  const link = `<a href="#caderno/progresso" aria-label="${t("Ver progresso")}">${icon("arrow")}</a>`;
  return `<section class="panel tracking">
    ${heading(t("Últimos 7 dias"), "", link)}
    ${historyTable()}
  </section>`;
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
