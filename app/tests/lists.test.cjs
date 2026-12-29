const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { backend, exampleRecords, go, openToday, withPage } = require("./support.cjs");

const today = "2026-06-17";

// Ten habits, of which one of the last four is done, and nine tasks.
function manyRecords() {
  const records = exampleRecords();
  const add = (list, names, change) =>
    names.forEach((name) => list.push(structuredClone({ ...list[3], id: name, name, ...change })));
  add(records.habits, ["Alongar", "Beber água", "Meditar", "Caminhar", "Violão", "Dormir cedo"], {
    logs: {},
  });
  records.habits.find(({ name }) => name === "Caminhar").logs[today] = 1;
  add(records.tasks, ["Regar", "Banco", "Roupa", "Luz", "Pão"], { day: today, time: "" });
  return records;
}

const withMany = (check, options) => {
  const store = backend(manyRecords());
  return withPage({ store, reducedMotion: "reduce", ...options }, (page) => check(page, store));
};

const habit = (page) => page.locator(".habits .habit");
const task = (page) => page.locator(".tasks > ul > .task");
const fold = (page, kind) => page.locator(`[data-action="fold-${kind}"]`);

async function openAndClose(page) {
  for (const layout of ["lago", "mare", "caderno"]) {
    await go(page, `#${layout}/hoje`);
    assert.deepEqual([await habit(page).count(), await task(page).count()], [6, 6]);
    // The heading still counts all of them.
    assert.match(await page.innerText(".habits .section-title"), /3 \/ 10/);
    assert.match(await fold(page, "habits").innerText(), /^\s*Mais 4\s*$/);
    assert.match(await fold(page, "tasks").innerText(), /^\s*Mais 3\s*$/);

    const width = await habit(page)
      .first()
      .evaluate((card) => card.offsetWidth);
    await fold(page, "habits").click();
    assert.deepEqual([await habit(page).count(), await task(page).count()], [10, 6]);
    assert.equal(await fold(page, "habits").getAttribute("aria-expanded"), "true");
    assert.equal(
      await habit(page)
        .first()
        .evaluate((card) => card.offsetWidth),
      width,
    );
    // The keyboard stays on the button, which now closes the list.
    await page.keyboard.press("Enter");
    assert.equal(await habit(page).count(), 6);
    assert.ok(await fold(page, "habits").evaluate((button) => button === document.activeElement));
  }
}

async function keepsUsing(page, store) {
  // Logging and other screens leave an open list open.
  await fold(page, "tasks").click();
  await page.locator('.task:has-text("Pão") .checkbox').click();
  assert.equal(await task(page).count(), 9);
  await page.locator('nav a[href$="/progresso"]').click();
  await page.locator('#app[data-screen$="/progresso"]').waitFor();
  await openToday(page);
  assert.equal(await task(page).count(), 9);
  await fold(page, "tasks").click();
  assert.equal(await task(page).count(), 6);

  // Arranging what is shown leaves the rest where it was.
  const order = store.records.habits.map(({ id }) => id);
  await page.locator(".habit-info").first().focus();
  await page.keyboard.press("Alt+ArrowDown");
  await page.evaluate(() => writes);
  assert.deepEqual(
    store.records.habits.map(({ id }) => id),
    [order[1], order[0], ...order.slice(2)],
  );
  assert.match(await page.locator('.sr-only[role="status"]').innerText(), /posição 2 de 10/);
}

// The new one goes to the end, so the list opens to show it.
async function showsTheNew(page) {
  for (const [kind, action, name] of [
    ["tasks", "add-task", "Estender a roupa"],
    ["habits", "add-habit", "Escrever"],
  ]) {
    await page.locator(`.${kind} [data-action="${action}"]`).click();
    await page.locator('[name="name"]').fill(name);
    await page.locator("dialog .submit").click();
    const item = page.locator(`.${kind} [data-sort]`, { hasText: name });
    const { y, height } = await item.boundingBox();
    assert.ok(y >= 0 && y + height <= page.viewportSize().height, name);
  }
}

// An early time goes to the start, where it can be seen without opening anything.
async function staysClosed(page) {
  await page.locator('.tasks [data-action="add-task"]').click();
  await page.locator('[name="name"]').fill("Acordar");
  await page.locator('[name="time"]').fill("06:00");
  await page.locator("dialog .submit").click();
  await page.locator(".tasks .task", { hasText: "Acordar" }).waitFor();
  assert.equal(await task(page).count(), 6);
}

async function leavesShortLists(page) {
  assert.equal(await page.locator(".fold").count(), 0);
  // Seven fit, because a button for a single one would take the same room.
  await page.evaluate(() => {
    for (let index = 0; index < 3; index += 1) {
      habits.push({ ...habits[3], id: `extra-${index}` });
    }
    render();
  });
  assert.equal(await habit(page).count(), 7);
  assert.equal(await page.locator(".fold").count(), 0);
}

const mode = (page, name) => page.locator(`.segmented [data-action="${name}"]`).click();

// Tasks and habits of a day fold apart, and stay as they were in the other view.
async function foldsTheDay(page) {
  await go(page, "#lago/agenda");
  const rows = async () => [
    await task(page).count(),
    await page.locator(".day-habits .activity-icon").count(),
  ];
  for (const view of ["day", "month"]) {
    await mode(page, view);
    assert.deepEqual(await rows(), view === "day" ? [4, 4] : [9, 4]);
    assert.match(await page.innerText(".day-habits .section-title"), /3 \/ 10/);
    if (view === "day") {
      await fold(page, "day-tasks").click();
      assert.deepEqual(await rows(), [9, 4]);
    }
  }
  await fold(page, "day-habits").click();
  assert.deepEqual(await rows(), [9, 10]);
  await fold(page, "day-tasks").click();
  assert.deepEqual(await rows(), [4, 10]);
  // Hoje has its own, longer start.
  await openToday(page);
  assert.equal(await task(page).count(), 6);
}

// Each day of the week opens by itself, and shows what was moved to it.
async function foldsTheWeek(page) {
  await go(page, "#lago/agenda");
  await mode(page, "week");
  const day = (date) => page.locator(`.week-day[data-drop-day="${date}"]`);
  const cards = (date) => day(date).locator(".plan");
  assert.equal(await cards(today).count(), 3);
  assert.match(await day(today).locator(".fold").innerText(), /^\s*Mais 6\s*$/);
  await page.evaluate(() => {
    for (let index = 0; index < 5; index += 1) {
      tasks.push({ ...tasks[0], id: `friday-${index}`, day: "2026-06-19", time: "08:00" });
    }
    render();
  });
  assert.equal(await cards("2026-06-19").count(), 3);
  await day(today).locator(".fold").click();
  assert.deepEqual([await cards(today).count(), await cards("2026-06-19").count()], [9, 3]);
  await day(today).locator(".fold").click();
  assert.equal(await cards(today).count(), 3);

  await page.evaluate((date) => {
    const late = tasks.findIndex(({ name }) => name === "Pão");
    tasks[late].time = "23:00";
    moveTask(late, date);
  }, "2026-06-19");
  await cards("2026-06-19").filter({ hasText: "Pão" }).waitFor();
  assert.equal(await cards(today).count(), 3);
}

describe("long lists", { concurrency: 4 }, () => {
  it("open and close in every layout", () => withMany(openAndClose));
  it("stay open while the app is used", () => withMany(keepsUsing));
  it("show what was added on a phone", () =>
    withMany(showsTheNew, { viewport: { width: 384, height: 832 }, isMobile: true }));
  it("stay closed when what was added is in sight", () => withMany(staysClosed));
  it("animate what opens", () =>
    withMany(
      async (page) => {
        const state = () =>
          page.evaluate(() => {
            const list = document.querySelector(".habits .tiles");
            const cards = [...list.children].map((card) => card.getAnimations().length > 0);
            const [animation] = list.getAnimations();
            animation.pause();
            animation.currentTime = 0;
            const start = list.offsetHeight;
            animation.finish();
            return { cards, start, end: list.offsetHeight };
          });
        // In the same turn, before the animation could end.
        const toggle = () =>
          page.evaluate(() => document.querySelector('[data-action="fold-habits"]').click());
        const closed = await page.locator(".tiles").evaluate((list) => list.offsetHeight);
        await toggle();
        const opening = await state();
        assert.deepEqual(
          opening.cards,
          Array.from({ length: 10 }, (_, index) => index > 5),
        );
        assert.equal(opening.start, closed);
        assert.ok(opening.end > closed);
        await toggle();
        const closing = await state();
        assert.deepEqual([closing.start, closing.end], [opening.end, closed]);
      },
      { reducedMotion: "no-preference" },
    ));
  it("fold in a day of Agenda", () => withMany(foldsTheDay));
  it("fold in each day of the week", () => withMany(foldsTheWeek));
  it("fold in each day of the week on a phone", () =>
    withMany(foldsTheWeek, { viewport: { width: 384, height: 832 }, isMobile: true }));
  it("do not fold when they are short", () =>
    withPage({ store: backend(exampleRecords()) }, leavesShortLists));
});
