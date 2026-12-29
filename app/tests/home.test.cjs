const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { go, openSettings, openToday, reload, withExamples } = require("./support.cjs");

const phone = { viewport: { width: 360, height: 832 }, hasTouch: true, isMobile: true };
const onPhone = (check, options) =>
  withExamples({ ...phone, reducedMotion: "reduce", ...options }, check);

const lists = (page) =>
  page.evaluate(() =>
    ["habits", "tasks"].filter((kind) => app.querySelector(`main > div .${kind}`)),
  );
const tab = (page, kind) => page.locator(`[data-action="tab-${kind}"]`);

async function choose(page, view) {
  await openSettings(page);
  await page.locator('[data-action="menu-home"]').click();
  await page.locator(`[data-action="home-${view}"]`).click();
  await openToday(page);
}

async function switchesTabs(page) {
  assert.deepEqual(await lists(page), ["habits", "tasks"]);
  assert.equal(await page.locator(".home-tabs").count(), 0);
  await choose(page, "tabs");
  await reload(page);
  for (const layout of ["lago", "mare", "caderno"]) {
    await go(page, `#${layout}/hoje`);
    await tab(page, "habits").click();
    assert.deepEqual(await lists(page), ["habits"], layout);
    assert.match(await tab(page, "habits").innerText(), /Hábitos\s+2\/4/);
    assert.equal(await page.locator('.home-tabs [data-action="add-habit"]').count(), 1);
    await tab(page, "tasks").click();
    assert.deepEqual(await lists(page), ["tasks"], layout);
    assert.equal(await tab(page, "tasks").getAttribute("aria-pressed"), "true");
    assert.ok(await tab(page, "tasks").evaluate((button) => button === document.activeElement));
    assert.equal(await page.locator('.home-tabs [data-action="add-task"]').count(), 1);
  }
  // The tab stays while other screens are open, and the day still counts both kinds.
  await page.locator('nav a[href$="/agenda"]').click();
  await page.locator('#app[data-screen$="/agenda"]').waitFor();
  await openToday(page);
  assert.deepEqual(await lists(page), ["tasks"]);
  await go(page, "#lago/hoje");
  assert.match(await page.innerText(".daily-score"), /3 de 8/);
}

async function create(page, kind, name) {
  await page.evaluate((action) => commands[action](), `add-${kind}`);
  await page.locator('[name="name"]').fill(name);
  await page.locator("dialog .submit").click();
  await page.waitForFunction(() => !dialog.open);
}

// What was just created is always on screen.
async function showsTheNew(page) {
  await choose(page, "tabs");
  await create(page, "task", "Regar");
  assert.deepEqual(await lists(page), ["tasks"]);
  assert.ok(await page.locator(".tasks .task", { hasText: "Regar" }).isVisible());
  await create(page, "habit", "Alongar");
  assert.deepEqual(await lists(page), ["habits"]);
  assert.ok(await page.locator(".habits .habit", { hasText: "Alongar" }).isVisible());

  await choose(page, "habits");
  await create(page, "task", "Banco");
  await page.locator('#app[data-screen$="/agenda"]').waitFor();
  assert.ok(await page.locator(".tasks .task", { hasText: "Banco" }).isVisible());

  await choose(page, "tasks");
  await create(page, "habit", "Meditar");
  await page.locator('#app[data-screen$="/agenda"]').waitFor();
  assert.ok(await page.locator(".day-habits", { hasText: "Meditar" }).isVisible());
}

async function focusesOnOne(page) {
  for (const [view, done] of [
    ["habits", /2 de 4/],
    ["tasks", /1 de 4/],
  ]) {
    await choose(page, view);
    for (const layout of ["mare", "caderno", "lago"]) {
      await go(page, `#${layout}/hoje`);
      assert.deepEqual(await lists(page), [view], layout);
    }
    assert.match(await page.innerText(".daily-score"), done);
  }
  // A window with room shows everything and has nothing to choose.
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.waitForFunction(() => app.querySelector("main .habits"));
  assert.deepEqual(await lists(page), ["habits", "tasks"]);
  await openSettings(page);
  assert.equal(await page.locator('[data-action="menu-home"]').count(), 0);
}

async function fitsLongWords(page) {
  await page.evaluate(() => {
    chooseLanguage("de");
    chooseHome("tabs");
  });
  const inside = await page
    .locator(".home-tabs button")
    .evaluateAll((buttons) =>
      buttons.every(
        (button) =>
          button.scrollWidth <= button.clientWidth &&
          button.getBoundingClientRect().right <= innerWidth,
      ),
    );
  assert.ok(inside);
}

async function slides(page) {
  const moving = await page.evaluate(() => {
    chooseHome("tabs");
    const count = () => app.querySelector("main .tasks, main .habits").getAnimations().length;
    showTab("habits");
    const rest = count();
    showTab("tasks");
    return [rest, count()];
  });
  assert.deepEqual(moving, [0, 1]);
}

describe("Hoje on a phone", { concurrency: 3 }, () => {
  it("switches between two tabs", () => onPhone(switchesTabs));
  it("shows what was created", () => onPhone(showsTheNew));
  it("focuses on one kind", () => onPhone(focusesOnOne));
  it("fits long words in the tabs", () => onPhone(fitsLongWords));
  it("slides the list of the other tab", () => onPhone(slides, { reducedMotion: "no-preference" }));
});
