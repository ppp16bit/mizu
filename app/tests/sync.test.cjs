const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  backend,
  exampleRecords,
  openSettings,
  openToday,
  reload,
  withPage,
} = require("./support.cjs");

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

  it("sends an animated picture with the look and tells that its file is on the way", () =>
    withDevices(async ({ computer, phone, computerStore, toPhone, toComputer }) => {
      const animation = "0123456789abcdef".repeat(2);
      await change(phone, { ...picture("AAAA"), animation });
      await toComputer();
      assert.equal((await look(computer)).animation, animation);
      computerStore.report.waiting = 1;
      await turn(computer);
      assert.match(await detail(computer).textContent(), /Imagens a caminho: 1\./);
      computerStore.report.waiting = 0;
      await turn(computer);
      assert.doesNotMatch(await detail(computer).textContent(), /a caminho/);

      // Another effect goes back without stopping the file.
      await change(computer, { effect: "dither" });
      await toPhone();
      const shown = await look(phone);
      assert.deepEqual([shown.effect, shown.animation], ["dither", animation]);
    }));

  it("keeps the subject of a picture in sight on a screen of another shape", () =>
    withDevices(async ({ computer, phone, toPhone, toComputer }) => {
      // A face as tall as a third of the picture, at 62% and 45% of it, where the header shows it.
      const face = async (page) => {
        await page.waitForFunction(() => document.querySelector("main .photo")?.travel);
        return page.evaluate(() => {
          const { image, space } = document.querySelector("main .photo");
          const { x, y, width, height } = fitPhoto(image, appearance, space.width, space.height);
          const half = height / 6;
          const [middleX, middleY] = [x + 0.62 * width, y + 0.45 * height];
          const inside =
            middleX - half >= space.width * 0.4 &&
            middleX + half <= space.width &&
            middleY - half >= 0 &&
            middleY + half <= space.height;
          return { inside, size: (2 * half) / space.height };
        });
      };
      const seen = async (page) => {
        const { inside, size } = await face(page);
        assert.ok(inside && size > 0.25 && size < 0.95, JSON.stringify({ inside, size }));
      };
      const frame = async (page, place) => {
        await page.evaluate(() => atmosphereDialog("horizon"));
        await page.waitForFunction(() => dialog.querySelector(".stage .photo")?.travel);
        await page.evaluate((place) => setPlace(place), place);
        await page.locator("[data-apply]").click();
      };
      await computer.evaluate(() => {
        const canvas = newCanvas(1200, 800);
        canvas.getContext("2d").fillRect(0, 0, 1200, 800);
        const image = canvas.toDataURL("image/webp");
        saveAppearance(withPicture(appearance, { image, hues: [1, 2, 3, 4], aspect: 1.5 }));
      });
      await toPhone();
      for (const page of [computer, phone]) {
        await openToday(page);
      }
      // Never framed, it is placed as if it had been chosen on each one.
      await toComputer();
      assert.equal(await computer.evaluate(() => appearance.zoom), 100);
      assert.equal(await phone.evaluate(() => appearance.view), null);

      // A new picture framed on the phone keeps its subject in the wide header.
      await phone.evaluate(() => {
        const canvas = newCanvas(1000, 1000);
        canvas.getContext("2d").fillRect(0, 0, 1000, 1000);
        const image = canvas.toDataURL("image/webp");
        saveAppearance(withPicture(appearance, { image, hues: [1, 2, 3, 4], aspect: 1 }));
      });
      await frame(phone, { zoom: 100, x: 62, y: 55 });
      await seen(phone);
      await toComputer();
      await seen(computer);
      assert.deepEqual(await computer.evaluate(() => appearance.framing), {});
      const edge = await computer.evaluate(() => {
        const { image, space } = document.querySelector("main .photo");
        const { x, width } = fitPhoto(image, appearance, space.width, space.height);
        return x + width - space.width;
      });
      assert.ok(edge > -1, `${edge}`);
      // The editor opens with what is on the screen, and another device may send anything.
      const place = await computer.evaluate(() => [appearance.zoom, appearance.x].map(Math.round));
      await computer.evaluate(() => atmosphereDialog("horizon"));
      await computer.waitForFunction(() => dialog.querySelector(".stage .photo")?.travel);
      const opened = () => [draft.zoom, draft.x].map(Math.round);
      assert.deepEqual(await computer.evaluate(opened), place);
      await computer.evaluate(() => dialog.close());
      await computer.waitForFunction(() => !draft);
      const refused = await computer.evaluate(() => {
        try {
          const view = { zoom: 100, x: 50, height: -1, filled: true };
          checkedAppearance({ ...appearance, view }, concept, defaults);
          return false;
        } catch (error) {
          return error.message;
        }
      });
      assert.equal(refused, "Invalid view");

      // From the first framing here on, each one has its own.
      await frame(computer, { zoom: 90, x: 40, y: 50 });
      await toPhone();
      assert.equal(await phone.evaluate(() => appearance.zoom), 100);
      await frame(phone, { zoom: 200, x: 50, y: 50 });
      await toComputer();
      assert.equal(await computer.evaluate(() => appearance.zoom), 90);
    }));

  it("leaves the look out on a device that wants its own", () =>
    withDevices(async ({ computer, phone, computerStore, phoneStore, toPhone, toComputer }) => {
      const row = (page) =>
        page.locator(".setting", { has: page.locator("[data-action=sync-look]") });
      await row(phone).getByRole("switch").click();
      await phone.getByText("Este aparelho tem o próprio visual.").waitFor();
      await change(computer, { ...picture("AAAA"), theme: "ink" });
      await phone.clock.setFixedTime(new Date(`${day}T12:01:00-03:00`));
      await change(phone, { accent: "blue" });
      await toPhone();
      await toComputer();
      assert.equal(phoneStore.look, null);
      // The saved ones follow the same choice.
      assert.deepEqual([phoneStore.sharesLooks, computerStore.sharesLooks], [false, true]);
      assert.deepEqual([(await look(phone)).image, (await look(phone)).theme], ["", "paper"]);
      assert.equal((await look(computer)).accent, "auto");
      // The records are still joined.
      phoneStore.arriving = rename("market", "Feira");
      await turn(phone);
      assert.equal((await shown(phone, "market")).name, "Feira");
      await reload(phone);
      assert.equal(await row(phone).getByRole("switch").getAttribute("aria-checked"), "false");

      // Back together, the last change wins on both.
      await row(phone).getByRole("switch").click();
      await toPhone();
      assert.equal((await look(phone)).image, picture("AAAA").image);
      await toComputer();
      assert.equal((await look(computer)).accent, "blue");
      assert.ok(computerStore.look);

      await phone.locator("[data-action=sync]").click();
      assert.equal(await row(phone).count(), 0);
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
