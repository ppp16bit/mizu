const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { backend, exampleRecords, openSettings, openToday, withPage } = require("./support.cjs");

// Every check starts on Wednesday, 17 June 2026. Rust decides how records join, in state.rs.
const day = "2026-06-17";

function withSync(check, options = {}) {
  const store = backend(exampleRecords());
  store.report.last = Date.parse(`${day}T09:30:00-03:00`);
  return withPage({ store, reducedMotion: "reduce", ...options }, async (page) => {
    await openSettings(page);
    await page.locator("[data-action=sync]").click();
    await page.waitForFunction(() => syncReport || syncProblem);
    await check(page, store);
  });
}

// Runs the turns that the app would take over some seconds.
const turn = (page) =>
  page.evaluate(async () => {
    while (meeting) {
      await new Promise((done) => setTimeout(done, 5));
    }
    await meetDevices();
  });

const detail = (page) =>
  page.locator(".setting", { has: page.locator("[data-action=sync]") }).locator("small");
const shown = (page, id) => page.evaluate((id) => tasks.find((task) => task.id === id), id);
const rename = (id, name) => (records) => {
  records.tasks.find((task) => task.id === id).name = name;
};

describe("sync", { concurrency: 3 }, () => {
  it("shows what arrives and keeps a copy before the first time", () =>
    withSync(async (page, store) => {
      assert.equal(
        await detail(page).textContent(),
        "Último arquivo do outro aparelho: Hoje, 09:30.",
      );
      assert.equal(store.copies.length, 0);
      store.daily = {};
      store.arriving = rename("market", "Feira");
      await turn(page);
      assert.equal(store.copies.length, 1);
      assert.match(store.copies[0], /Passar no mercado/);
      await openToday(page);
      await page.getByText("Feira").first().waitFor();
      store.arriving = rename("market", "Padaria");
      await turn(page);
      await page.getByText("Padaria").first().waitFor();
      assert.equal(store.copies.length, 1);
      assert.equal(await page.evaluate(() => app.inert), false);
    }));

  it("looks once more when the app is left during a look", () =>
    withSync(async (page, store) => {
      await turn(page);
      const { looks } = store;
      await page.evaluate(async () => {
        const first = meetDevices();
        document.dispatchEvent(new Event("visibilitychange"));
        await first;
      });
      await turn(page);
      assert.equal(store.looks, looks + 3);
    }));

  it("waits while the records on screen are in use", () =>
    withSync(async (page, store) => {
      await openToday(page);
      await page.locator("[data-action=task-1]").first().click();
      await page.locator("nav a[href$='/agenda']").click();
      await page.locator("[data-action=day]").click();
      await page.locator("#memo").fill("Um dia");
      store.arriving = rename("market", "Feira");
      await turn(page);
      assert.equal((await shown(page, "market")).name, "Passar no mercado");

      await page.locator("h1").click();
      await page.evaluate(() => storeMemo());
      await page.evaluate(() => taskForm(2));
      await turn(page);
      assert.equal((await shown(page, "market")).name, "Passar no mercado");
      await page.keyboard.press("Escape");
      await page.evaluate(() => showToast("Feito.", () => {}));
      await turn(page);
      assert.equal((await shown(page, "market")).name, "Passar no mercado");
      await page.evaluate(() => hideToast());
      await turn(page);
      assert.equal((await shown(page, "market")).name, "Feira");
      assert.equal(store.records.memos[day], "Um dia");
    }));

  it("tells which texts were joined", () =>
    withSync(async (page, store) => {
      store.arriving = (records) => {
        records.memos[day] = "Um\nDois";
        return [day];
      };
      await turn(page);
      await page.getByText("Texto escrito nos dois aparelhos. O Mizu juntou: 17 de jun.").waitFor();
      assert.equal(await page.isVisible("#toast button"), false);
    }));

  it("explains what went wrong and goes on", () =>
    withSync(async (page, store) => {
      const says = async (text) => {
        await turn(page);
        assert.equal(await detail(page).textContent(), text);
      };
      store.report.problems = ["newer", "unreadable"];
      await says("O outro aparelho usa uma versão mais nova do Mizu. Atualize este.");
      store.report.problems = ["unreadable"];
      await says("O arquivo do outro aparelho chegou incompleto. O Mizu tenta de novo.");
      store.report.problems = [];
      store.report.missing = 3;
      await says("Último arquivo do outro aparelho: Hoje, 09:30. Imagens a caminho: 3.");
      store.report = { ...store.report, missing: 0, last: null };
      await says("No Syncthing, compartilhe /home/ana/Documentos/Mizu/Sync com o outro aparelho.");
      store.failing = "look_at_devices";
      await says("Não foi possível usar a pasta Sync. O Mizu continua tentando.");

      store.arriving = rename("market", "Feira");
      store.daily = {};
      store.failing = "write_copy";
      await says("A cópia de antes de juntar falhou, então nada mudou. O Mizu tenta de novo.");
      store.failing = "join_devices";
      await says("Não foi possível juntar os registros do outro aparelho. Nada mudou.");
      assert.equal((await shown(page, "market")).name, "Passar no mercado");
      store.failing = "";
      await turn(page);
      assert.equal((await shown(page, "market")).name, "Feira");
    }));

  it("stops when it is turned off", () =>
    withSync(async (page, store) => {
      await page.locator("[data-action=sync]").click();
      await page.waitForFunction(() => syncChoice === "off" && !meeting);
      store.arriving = rename("market", "Feira");
      await turn(page);
      assert.equal(store.looks, 0);
      assert.equal((await shown(page, "market")).name, "Passar no mercado");
    }));

  it("asks Android for the folder", () => {
    const store = backend(exampleRecords());
    store.frameless = false;
    store.failing = "look_at_devices";
    store.problem = "folder not chosen";
    const userAgent = "Mozilla/5.0 (Linux; Android 16; wv) AppleWebKit/537.36 Chrome/159.0 Mobile";
    return withPage({ store, userAgent, reducedMotion: "reduce" }, async (page) => {
      await openSettings(page);
      await page.locator("[data-action=sync]").click();
      await page.getByText("Escolha a pasta Download/Mizu/Sync").waitFor();
      store.problem = "another folder";
      await turn(page);
      await page.getByText("Essa não é a pasta do Mizu.").waitFor();
      await page.locator("[data-action=shared-folder]").click();
      await page.getByText("No Syncthing, compartilhe").waitFor();
      assert.equal(await page.locator("[data-action=shared-folder]").count(), 0);
    });
  });

  it("gives the occurrences of a series the same identifiers everywhere", () =>
    withPage({ store: backend(exampleRecords()) }, async (page) => {
      const found = await page.evaluate(() => {
        const item = { id: "0123456789abcdef0123456789abcdef", name: "", symbol: "", tone: 0 };
        const days = Array.from({ length: 400 }, (_, index) => shift("2026-06-17", index));
        const ids = days.map((day) => occurrence(item, day).id);
        return {
          first: ids[0],
          again: occurrence(item, days[0]).id,
          codes: new Set(ids.map((id) => id.slice(0, 8))).size,
          whole: ids.every((id) => /^[0-9a-f]{32}$/.test(id)),
        };
      });
      assert.equal(found.first, found.again);
      assert.equal(found.codes, 400);
      assert.ok(found.whole);
    }));
});
