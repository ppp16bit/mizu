const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { go, withExamples } = require("./support.cjs");

const habitNames = (page) => page.locator(".habit-name").allInnerTexts();
const taskNames = (page) => page.locator(".tasks .task-title span").allInnerTexts();
const settled = (page) => page.waitForFunction(() => !document.querySelector(".lifted"));

// Swipes keep scrolling by inertia after the finger leaves.
const scrollStopped = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        let last = scrollY;
        let still = 0;
        const timer = setInterval(() => {
          still = scrollY === last ? still + 1 : 0;
          last = scrollY;
          if (still === 5) {
            clearInterval(timer);
            resolve();
          }
        }, 60);
      }),
  );

async function center(locator) {
  const box = await locator.boundingBox();
  return [box.x + box.width / 2, box.y + box.height / 2];
}

async function dragMouse(page, from, to) {
  const target = await center(to);
  await page.mouse.move(...(await center(from)));
  await page.mouse.down();
  await page.mouse.move(...target, { steps: 12 });
  await page.waitForTimeout(260);
  await page.mouse.move(target[0] + 1, target[1] + 1);
}

async function checkMouse(page) {
  const habit = (index) => page.locator(".habit").nth(index);
  await dragMouse(page, habit(0), habit(1));
  assert.equal(await page.locator(".habit.lifted").count(), 1);
  await page.mouse.up();
  await settled(page);
  assert.deepEqual((await habitNames(page)).slice(0, 2), [
    "Ler HQs",
    "Estudar Infraestrutura de TI",
  ]);
  // Dropping is not a click, and each habit keeps its own records.
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.match(await habit(1).innerText(), /30 \/ 60 min/);
  assert.match(await habit(0).innerText(), /20 \/ 20 pág/);

  const before = await habitNames(page);
  await dragMouse(page, habit(0), habit(3));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.deepEqual(await habitNames(page), before);
  assert.equal(await page.locator("dialog[open]").count(), 0);

  await habit(0).locator(".habit-info").click();
  assert.equal(await page.locator("dialog[open]").count(), 1, "A plain click still opens it");
  await page.keyboard.press("Escape");
}

async function checkTasks(page) {
  const task = (index) => page.locator(".tasks .task").nth(index);
  const byTime = await taskNames(page);
  await dragMouse(page, task(3), task(0));
  await page.mouse.up();
  await settled(page);
  assert.equal((await taskNames(page))[0], "Organizar referências");
  await page.locator("[data-action=sort-time]").click();
  assert.deepEqual(await taskNames(page), byTime);
  assert.equal(await page.locator("[data-action=sort-time]").count(), 0);
}

async function checkKeyboard(page) {
  await page.locator(".habit-info").first().focus();
  const [first, second] = await habitNames(page);
  await page.keyboard.press("Alt+ArrowDown");
  assert.deepEqual((await habitNames(page)).slice(0, 2), [second, first]);
  assert.match(await page.innerText(".sr-only[role=status]"), /posição 2 de 4/);
  await page.keyboard.press("Alt+ArrowUp");
  assert.deepEqual((await habitNames(page)).slice(0, 2), [first, second]);
}

async function checkTouch(page) {
  const client = await page.context().newCDPSession(page);
  const touch = (type, x, y) =>
    client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y }],
    });
  const habit = (index) => page.locator(".habit").nth(index);
  const before = await habitNames(page);

  // A swipe over the cards scrolls and leaves them in place.
  const [x, y] = await center(habit(2));
  await touch("touchStart", x, y);
  for (let step = 1; step <= 8; step++) {
    await touch("touchMove", x, y - step * 20);
  }
  await touch("touchEnd");
  await page.waitForFunction(() => scrollY > 40);
  assert.deepEqual(await habitNames(page), before);

  await scrollStopped(page);
  // The same swipe on a page too busy to notice it before the hold ends.
  await page.evaluate(() => {
    scrollTo(0, 0);
    const block = () => {
      const end = performance.now() + 500;
      while (performance.now() < end);
    };
    addEventListener("pointerdown", () => setTimeout(block), { once: true });
  });
  await page.waitForTimeout(400);
  const [busyX, busyY] = await center(habit(2));
  await touch("touchStart", busyX, busyY);
  for (let step = 1; step <= 8; step++) {
    await touch("touchMove", busyX, busyY - step * 20);
  }
  await touch("touchEnd");
  await page.waitForFunction(() => scrollY > 40);
  assert.deepEqual(await habitNames(page), before);

  await scrollStopped(page);
  await page.evaluate(() => scrollTo(0, 0));
  const scrolled = await page.evaluate(() => scrollY);
  const start = await center(habit(0));
  const end = await center(habit(1));
  await touch("touchStart", ...start);
  await page.waitForSelector(".habit.lifted");
  for (let step = 1; step <= 10; step++) {
    await touch("touchMove", ...start.map((from, axis) => from + ((end[axis] - from) * step) / 10));
  }
  await touch("touchEnd");
  await settled(page);
  assert.deepEqual((await habitNames(page)).slice(0, 2), [before[1], before[0]]);
  assert.equal(await page.evaluate(() => scrollY), scrolled);
  assert.equal(await page.locator("dialog[open]").count(), 0);
}

describe("reordering", () => {
  const cases = [
    ["habits with the mouse in Panorama", "lago", checkMouse],
    ["habits with the mouse in Ritmo", "mare", checkMouse],
    ["habits with reduced motion in Diário", "caderno", checkMouse, { reducedMotion: "reduce" }],
    ["tasks and the return to clock order", "lago", checkTasks],
    ["habits with the keyboard", "lago", checkKeyboard],
    [
      "habits by touch without breaking the scroll",
      "lago",
      checkTouch,
      { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true },
    ],
  ];
  // Touch depends on timing, so these checks run one at a time.
  for (const [name, layout, check, options] of cases) {
    it(name, () =>
      withExamples(options ?? {}, async (page) => {
        await go(page, `#${layout}/hoje`);
        await page.waitForTimeout(900);
        await check(page);
      }),
    );
  }
});
