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

// Two devices, and what the folder would do between them.
function withDevices(check) {
  return withSync(async (computer, computerStore) => {
    await withSync(
      async (phone, phoneStore) => {
        const send = async (from, to, store, other) => {
          await turn(from);
          other.arrivingLooks = store.look ? [store.look] : [];
          await turn(to);
        };
        await check({
          computer,
          phone,
          computerStore,
          phoneStore,
          toPhone: () => send(computer, phone, computerStore, phoneStore),
          toComputer: () => send(phone, computer, phoneStore, computerStore),
        });
      },
      { viewport: { width: 384, height: 800 } },
    );
  });
}

const look = (page) => page.evaluate(() => appearance);
const change = (page, changes) => page.evaluate((changes) => saveAppearance(changes), changes);
const picture = (color) => ({
  source: "image",
  image: `data:image/webp;base64,${color}`,
  hues: [10, 100, 190, 280],
});

describe("sync", { concurrency: 3 }, () => {
  it("shares the look and lets each device frame the picture", () =>
    withDevices(async ({ computer, phone, computerStore, phoneStore, toPhone, toComputer }) => {
      // What was chosen before is only sent once it changes, so nothing is replaced by surprise.
      await toPhone();
      assert.equal(computerStore.look, null);
      await change(phone, { glass: "frosted" });
      await change(computer, { zoom: 120 });
      await toPhone();
      assert.equal(computerStore.look, null);

      // The other device shows this picture even if it was showing the one of another layout.
      await phone.evaluate(() => localStorage.setItem("mizu.look", "mare"));
      await change(computer, { ...picture("AAAA"), theme: "ink", x: 30 });
      await toPhone();
      let shown = await look(phone);
      assert.equal(shown.image, picture("AAAA").image);
      assert.deepEqual([shown.theme, shown.x, shown.zoom], ["ink", 30, 120]);
      assert.equal(shown.glass, "frosted");
      assert.equal(await phone.getAttribute("body", "data-theme"), "ink");

      await change(phone, { x: 70, zoom: 180.5 });
      await toComputer();
      assert.equal((await look(computer)).x, 30);
      await change(computer, { effect: "dither" });
      await toPhone();
      shown = await look(phone);
      assert.deepEqual([shown.effect, shown.x, shown.zoom], ["dither", 70, 180.5]);

      // Another picture starts from the place it has on the other device.
      await change(phone, { ...picture("BBBB"), x: 10 });
      await toComputer();
      shown = await look(computer);
      assert.deepEqual([shown.image, shown.x], [picture("BBBB").image, 10]);
      assert.equal(shown.glass, "liquid");
      assert.equal(phoneStore.look.includes("glass"), false);
    }));

  it("ends with the same look after changes made apart", () =>
    withDevices(async ({ computer, phone, toPhone, toComputer }) => {
      await change(computer, { ...picture("AAAA"), theme: "ink" });
      await change(phone, { ...picture("BBBB"), accent: "blue" });
      await toPhone();
      await toComputer();
      await toPhone();
      const [one, other] = [await look(computer), await look(phone)];
      for (const key of ["image", "theme", "accent"]) {
        assert.equal(one[key], other[key], key);
      }
      // A device with a slow clock still replaces what it has seen.
      await phone.clock.setFixedTime(new Date(`2026-01-01T12:00:00-03:00`));
      await change(phone, { theme: "system" });
      await toComputer();
      assert.equal((await look(computer)).theme, "system");
      await phone.evaluate(() => toggleSharedLook());
      await toComputer();
      assert.equal(await computer.evaluate(() => sharesLook()), false);
    }));

  it("keeps its look while the editor is open or the other one does not fit", () =>
    withDevices(async ({ computer, phone, phoneStore, toPhone }) => {
      await phone.evaluate(() => atmosphereDialog("prism"));
      await change(computer, picture("AAAA"));
      await toPhone();
      assert.equal((await look(phone)).image, "");
      await phone.keyboard.press("Escape");
      await turn(phone);
      assert.equal((await look(phone)).image, picture("AAAA").image);

      const stored = () => phone.evaluate(() => JSON.stringify(localStorage));
      const before = await stored();
      const moment = "009999999999999-00000000";
      const app = { moment, value: { theme: "ink" } };
      for (const contents of [
        { app: "mizu-look", version: 2, parts: { app } },
        { app: "mizu-look", version: 1, parts: { app, lago: { moment, value: { mode: "new" } } } },
        { app: "mizu-look", version: 1, parts: { owner: { moment, value: "new" } } },
      ]) {
        phoneStore.arrivingLooks = [JSON.stringify(contents)];
        await turn(phone);
        assert.match(
          await detail(phone).textContent(),
          /^A aparência do outro aparelho não serviu/,
        );
        assert.equal(await stored(), before);
      }
    }));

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
