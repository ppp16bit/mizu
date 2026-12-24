const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { go, withExamples } = require("./support.cjs");

async function checkDragging(page) {
  const column = (day) => page.locator(`.week-day[data-drop-day="${day}"]`);
  await page.locator("[data-action=week]").click();
  assert.equal(await page.locator(".week-day").count(), 7);
  const meeting = page.locator(".plan", { hasText: "Reunião de projeto" });
  await meeting.dragTo(column("2026-06-19"));
  assert.match(await column("2026-06-19").innerText(), /Reunião de\s+projeto\s+14:00/);
  assert.match(await page.innerText("#toast"), /Sexta-feira, 19 de junho, 14:00/);
  await page.locator("[data-action=undo-move]").click();
  assert.match(await column("2026-06-17").innerText(), /Reunião/);
  assert.equal(await page.isVisible("#toast"), false);

  await page.locator("[data-action=month]").click();
  await page
    .locator(".chip", { hasText: "Enviar portfólio" })
    .dragTo(page.locator('.cell[data-drop-day="2026-06-25"]'));
  assert.match(
    await page.locator('.cell[data-drop-day="2026-06-25"]').innerText(),
    /Enviar portfólio/,
  );

  await page.locator("[data-action=day]").click();
  const hour = (value) => page.locator(`.hour[data-drop-hour="${value}"]`);
  // Minutes survive a move between hours, and the untimed list clears the time.
  await page.locator(".hour .task", { hasText: "mercado" }).dragTo(hour("11"));
  assert.match(await hour("11").innerText(), /Passar no mercado\s+11:30/);
  await page.locator(".hour .task", { hasText: "mercado" }).dragTo(page.locator(".loose"));
  assert.match(await page.innerText(".loose"), /Passar no mercado/);
}

async function checkScrolledDrag(page) {
  await page.locator("[data-action=week]").click();
  const card = await page.locator(".plan", { hasText: "Reunião de projeto" }).boundingBox();
  const target = await page.locator('.week-day[data-drop-day="2026-06-19"]').boundingBox();
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.mouse.move(card.x + 60, card.y + 60);
  await page.mouse.down();
  await page.evaluate(() => scrollTo(0, 100));
  await page.mouse.move(card.x + 80, card.y + 60, { steps: 3 });
  await page.mouse.move(target.x + 50, card.y, { steps: 5 });
  await page.mouse.up();
  assert.equal(await page.locator('.week-day[data-drop-day="2026-06-19"] .plan').count(), 0);
}

async function checkRescheduling(page) {
  await page.locator("[data-action=day]").click();
  const row = page.locator(".task", { hasText: "Organizar referências" });
  await row.locator(".later").press("Enter");
  const options = await page.locator("dialog .reschedule").innerText();
  assert.doesNotMatch(options, /Hoje/, "The current day is not a new date");
  await page.locator("dialog .option", { hasText: "Amanhã" }).click();
  assert.equal(await row.count(), 0);
  await page.locator("[data-action=next-day]").click();
  assert.match(await page.innerText(".selected-day"), /18 de junho/);
  assert.equal(await row.count(), 1);
  await page.locator("[data-action=undo-move]").click();
  assert.equal(await row.count(), 0);

  // The timeline fills in its own hour for a new task.
  await page.locator("[data-action=hour-16]").click();
  assert.equal(await page.inputValue("[name=time]"), "16:00");
  assert.equal(await page.inputValue("[name=date]"), "2026-06-18");
  await page.locator("[name=name]").fill("Ligar para o dentista");
  await page.locator("dialog [type=submit]").click();
  assert.match(await page.locator('.hour[data-drop-hour="16"]').innerText(), /dentista/);
}

async function checkPeriods(page) {
  const label = () => page.innerText(".period h2");
  await page.locator("[data-action=week]").click();
  assert.equal(await label(), "15 a 21 de junho");
  await page.locator("[data-action=next-week]").click();
  await page.locator("[data-action=next-week]").click();
  assert.equal(await label(), "29 de junho a 5 de julho");
  await page.locator("[data-action=month]").click();
  assert.equal(await label(), "Julho 2026");
  await page.locator("[data-action=next-month]").click();
  assert.equal(await label(), "Agosto 2026");
  assert.equal(await page.locator(".cell").count(), 42);
  await page.locator("[data-action=today]").click();
  assert.equal(await label(), "Junho 2026");
  for (const mode of ["day", "week", "month"]) {
    await page.locator(`[data-action=${mode}]`).click();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.equal(overflow, 0, `${mode} should fit the screen`);
  }
}

describe("agenda", { concurrency: 2 }, () => {
  const run = (name, width, check) =>
    it(`${name} at ${width}px`, () =>
      withExamples({ viewport: { width, height: 900 }, reducedMotion: "reduce" }, async (page) => {
        await go(page, "#lago/agenda");
        await check(page);
      }));
  for (const width of [360, 820, 1280]) {
    run("reschedules a task", width, checkRescheduling);
    run("moves between periods", width, checkPeriods);
  }
  run("moves tasks by dragging", 1280, checkDragging);
  run("ignores a drag that turned into a scroll", 1280, checkScrolledDrag);
});
