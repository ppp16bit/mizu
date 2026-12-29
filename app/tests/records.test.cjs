const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { backend, go, reload, withPage } = require("./support.cjs");

async function addHabit(page, name, unit, goal) {
  await page.locator('[data-action="add-habit"]').first().click();
  await page.locator('[name="name"]').fill(name);
  if (unit) {
    await page.locator('[name="unit"]').selectOption(unit);
    if (unit === "minutes") {
      await page.locator('[name="hours"]').fill(String(Math.floor(goal / 60)));
      await page.locator('[name="minutes"]').fill(String(goal % 60));
    } else {
      await page.locator('[name="goal"]').fill(String(goal));
    }
  }
  await page.locator("dialog .submit").click();
}

async function addTask(page, name, time = "") {
  await page.locator('[data-action="add-task"]').first().click();
  await page.locator('[name="name"]').fill(name);
  await page.locator('[name="time"]').fill(time);
  await page.locator("dialog .submit").click();
}

const saved = (page) => page.evaluate(() => writes);

// 23:59 in São Paulo is already the next day in UTC.
const beforeMidnight = {
  reducedMotion: "reduce",
  prepare: (page) => page.clock.install({ time: new Date("2026-12-23T23:59:00-03:00") }),
};

describe("records", { concurrency: 4 }, () => {
  for (const width of [360, 1280]) {
    it(`shows every empty screen at ${width}px`, async () => {
      await withPage({ ...beforeMidnight, viewport: { width, height: 800 } }, async (page) => {
        for (const layout of ["lago", "mare", "caderno"]) {
          for (const screen of ["hoje", "agenda", "progresso", "ajustes"]) {
            await page.evaluate((hash) => (location.hash = hash), `${layout}/${screen}`);
            await page.locator(`#app[data-screen="${layout}/${screen}"]`).waitFor();
            const text = await page.locator("#app").innerText();
            assert.doesNotMatch(text, /NaN|undefined|Infinity/);
            const overflow = await page.evaluate(
              () => document.documentElement.scrollWidth - innerWidth,
            );
            assert.ok(overflow <= 0, `${layout}/${screen} overflows by ${overflow}px`);
          }
        }
      });
    });
  }

  it("keeps habits, logs and tasks after reopening", async () => {
    const store = backend();
    await withPage({ ...beforeMidnight, store }, async (page) => {
      await addHabit(page, "Ler <b>HQs</b>", "pages", 20);
      await page.locator('[data-action="log-0"]').first().click();
      await page.locator("#entry").fill("15");
      await page.locator("dialog .submit").click();
      await addHabit(page, "Alongar");
      await page.locator("#quick-1").click();
      await addTask(page, "Mercado", "18:30");
      await page.locator('[data-action="task-0"]').click();
      await saved(page);

      assert.deepEqual(store.records.habits[0].logs, { "2026-12-23": 15 });
      await reload(page);
      assert.match(await page.locator(".habit").first().innerText(), /Ler <b>HQs<\/b>[^]*15 \/ 20/);
      assert.equal(
        await page
          .locator(".habit.done")
          .innerText()
          .then((t) => /Alongar/.test(t)),
        true,
      );
      assert.equal(await page.locator(".task .checkbox").getAttribute("aria-checked"), "true");
    });
  });

  it("does not lose quick repeated logs", async () => {
    const store = backend();
    await withPage({ ...beforeMidnight, store }, async (page) => {
      await page.evaluate(() => (location.hash = "mare/hoje"));
      await addHabit(page, "Estudar", "minutes", 60);
      await page.evaluate(() => {
        document.querySelector("#quick-0").click();
        document.querySelector("#quick-0").click();
      });
      await saved(page);
      assert.equal(store.records.habits[0].logs["2026-12-23"], 20);
    });
  });

  it("stores the manual order, the return to clock order and undo", async () => {
    const store = backend();
    await withPage({ ...beforeMidnight, store }, async (page) => {
      await addTask(page, "Cedo", "08:00");
      await addTask(page, "Tarde", "15:00");
      await page.locator(".task-title").first().focus();
      await page.keyboard.press("Alt+ArrowDown");
      await saved(page);
      await reload(page);
      assert.match(await page.locator(".task").first().innerText(), /Tarde/);
      await page.locator('[data-action="sort-time"]').click();
      await saved(page);
      assert.deepEqual(store.records.manualDays, []);

      await page.evaluate(() => moveTask(0, "2026-12-30"));
      await saved(page);
      assert.ok(store.records.tasks.some(({ day }) => day === "2026-12-30"));
      await page.locator('[data-action="undo"]').click();
      await saved(page);
      assert.ok(store.records.tasks.every(({ day }) => day === "2026-12-23"));
    });
  });

  it("reverts and reports a change that could not be saved", async () => {
    const store = backend();
    await withPage({ ...beforeMidnight, store }, async (page) => {
      await addHabit(page, "Alongar");
      await saved(page);
      store.failing = "save_log";
      await page.locator("#quick-0").click();
      await saved(page);
      assert.match(await page.locator("#warning").innerText(), /Não foi possível salvar/);
      assert.equal(await page.locator(".habit.done").count(), 0);
      store.failing = "";
      await page.locator("#quick-0").click();
      await saved(page);
      assert.equal(await page.locator("#warning").isVisible(), false);
      assert.equal(await page.locator(".habit.done").count(), 1);
    });
  });

  it("offers to retry when the records do not open", async () => {
    const store = backend();
    store.failing = "load";
    await withPage({ ...beforeMidnight, store }, async (page) => {
      await page.getByText("Não foi possível abrir seus registros").waitFor();
      store.failing = "";
      await page.locator('[data-action="retry"]').click();
      await page.locator(".habits").waitFor();
    });
  });

  it("moves to the next local day but keeps an open log on its own day", async () => {
    const store = backend();
    await withPage({ ...beforeMidnight, store }, async (page) => {
      await addHabit(page, "Ler", "pages", 10);
      await page.locator('[data-action="log-0"]').first().click();
      await page.locator("#entry").fill("5");
      await page.clock.runFor(120000);
      await page.getByText("Quinta-feira, 24 de dezembro").first().waitFor();
      await page.locator("dialog .submit").click();
      await saved(page);
      assert.deepEqual(store.records.habits[0].logs, { "2026-12-23": 5 });
    });
  });

  it("remembers the layout and theme without a route", async () => {
    await withPage({ ...beforeMidnight }, async (page) => {
      await page.evaluate(() => (location.hash = "caderno/ajustes"));
      await page.locator('[data-action="ink"]').click();
      await page.goto("about:blank");
      await go(page);
      await page.locator('#app[data-screen="caderno/hoje"]').waitFor();
      assert.equal(await page.locator("body").getAttribute("data-theme"), "ink");
    });
  });
});
