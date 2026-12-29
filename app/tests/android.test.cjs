const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { backend, exampleRecords, openSettings, withPage } = require("./support.cjs");

const phone = {
  viewport: { width: 384, height: 832 },
  hasTouch: true,
  isMobile: true,
  reducedMotion: "reduce",
  userAgent: "Mozilla/5.0 (Linux; Android 16; wv) AppleWebKit/537.36 Chrome/159.0 Mobile",
};

function withPhone(check) {
  const store = backend(exampleRecords());
  store.frameless = false;
  return withPage({ store, ...phone }, (page) => check(page, store));
}

const back = (page) => page.evaluate(() => pressBack());
const shorten = (path) => shownPath(path);
const screen = (page) => page.evaluate(() => location.hash.split("/")[1]);

describe("android", { concurrency: 3 }, () => {
  it("closes what is open before it leaves the screen and the app", () =>
    withPhone(async (page, store) => {
      await page.locator('nav a[href$="/agenda"]').click();
      await openSettings(page);
      await page.locator("[data-action=menu-theme]").click();
      await back(page);
      assert.equal(await page.isVisible("#menu"), false);
      assert.equal(await screen(page), "ajustes");

      await back(page);
      await page.locator('#app[data-screen$="/agenda"]').waitFor();
      await page.locator("[data-action=new]").click();
      await page.locator("dialog [data-action=add-task]").click();
      await page.locator("dialog [data-action=form-icon]").click();
      await back(page);
      assert.equal(await page.isVisible("#picker"), false);
      assert.equal(await page.locator("dialog[open]").count(), 1);
      await back(page);
      assert.equal(await page.locator("dialog[open]").count(), 0);

      await back(page);
      await page.locator('#app[data-screen$="/hoje"]').waitFor();
      assert.equal(store.left, 0);
      await back(page);
      assert.equal(store.left, 1);
    }));

  it("draws the system bars for the theme, once for each change", () =>
    withPhone(async (page, store) => {
      assert.deepEqual(store.bars, [false]);
      await openSettings(page);
      await page.locator("[data-action=ink]").click();
      await page.locator("[data-action=ink][aria-pressed=true]").waitFor();
      assert.deepEqual(store.bars, [false, true]);
    }));

  it("names the shared folder and explains the files it cannot read", () =>
    withPhone(async (page, store) => {
      await openSettings(page);
      await page.locator("[data-action=menu-copies]").click();
      await page.getByText("Também abre as de outra instalação.").waitFor();
      await back(page);
      const path = "/storage/emulated/0/Download/Mizu/mizu-2026-06-17.json";
      assert.equal(await page.evaluate(shorten, path), "Download/Mizu/mizu-2026-06-17.json");

      store.failing = "write_days";
      store.problem = "Permission denied (os error 13)";
      await page.locator("[data-action=folder]").click();
      await page.getByText("Renomeie Download/Mizu").waitFor();
      store.failing = "";
      await page.getByText("/home/ana/Documentos/Mizu", { exact: true }).waitFor();
    }));

  it("rests the moving light until the next touch", () => {
    const store = backend(exampleRecords());
    store.frameless = false;
    const moving = { ...phone, reducedMotion: "no-preference" };
    return withPage({ store, ...moving }, async (page) => {
      const resting = () => page.evaluate(() => document.body.classList.contains("resting"));
      assert.equal(await resting(), false);
      await page.clock.runFor(10_000);
      assert.equal(await resting(), true);
      await page.locator("h1").tap();
      assert.equal(await resting(), false);
    });
  });

  it("starts with frosted glass and keeps another choice", () =>
    withPhone(async (page) => {
      const liquid = () => page.evaluate(() => document.body.classList.contains("liquid"));
      assert.equal(await page.evaluate(() => appearance.glass), "frosted");
      assert.equal(await liquid(), false);
      // Building the lens of a glass that is not in use would only delay the form.
      const lenses = page.locator("[data-lens]");
      await page.locator("[data-action=new]").click();
      await page.locator("dialog [data-action=add-task]").click();
      assert.equal(await lenses.count(), 0);
      await back(page);
      await page.evaluate(() => saveAppearance({ glass: "liquid" }));
      await page.reload();
      await page.locator("h1").waitFor();
      assert.equal(await liquid(), true);
      assert.notEqual(await lenses.count(), 0);
    }));
});
