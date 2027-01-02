const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { backend, exampleRecords, openSettings, withPage } = require("./support.cjs");

const cards = (page) => page.locator(".saved-look:not(.discarded)");

async function change(page, settings) {
  await page.evaluate((values) => saveAppearance(values), settings);
}

const look = (page) =>
  page.evaluate(() => {
    const { theme, typography, iconStyle, palette, source, x } = appearance;
    return { theme, typography, iconStyle, palette, source, x };
  });

async function withLooks(check, prepareStore = () => {}) {
  const store = backend(exampleRecords());
  prepareStore(store);
  await withPage({ store }, async (page) => {
    await openSettings(page);
    await check(page, store);
  });
}

// Everything returns, the picture and its framing included, and the way back is one press.
async function returnsToALook(page, store) {
  await page.evaluate(() => {
    const canvas = newCanvas(300, 200);
    const context = canvas.getContext("2d");
    context.fillStyle = "#a33";
    context.fillRect(0, 0, 300, 200);
    const image = canvas.toDataURL("image/webp");
    saveAppearance(withPicture(appearance, { image, hues: [0, 15, 345, 30], aspect: 1.5 }));
  });
  await change(page, { theme: "ink", typography: "serif", iconStyle: "fill", x: 61.5 });
  const [saved, picture] = [await look(page), await page.evaluate(() => appearance.image)];
  await page.locator('[data-action="save-look"]').click();
  await cards(page).first().waitFor();
  assert.equal(await page.locator("[data-look]").inputValue(), "Visual 1");
  assert.match(store.savedLooks[0].thumbnail, /^data:image\/webp;base64,/);
  assert.ok(store.savedLooks[0].thumbnail.length < 60000);
  await page.keyboard.press("Escape");

  const other = { theme: "paper", typography: "mono", iconStyle: "soft", source: "prism", x: 50 };
  await change(page, { ...other, image: "", hues: [], palette: "Duna" });
  await page.locator('[data-action="saved-looks"]').click();
  await page.locator('[data-action="wear-0"]').click();
  await page.locator("#toast:not([hidden])").waitFor();
  assert.deepEqual(await look(page), saved);
  assert.equal(await page.evaluate(() => appearance.image), picture);
  assert.equal(await page.locator("dialog[open]").count(), 0);

  await page.locator('#toast [data-action="undo"]').click();
  assert.deepEqual(await look(page), { ...other, palette: "Duna" });
}

// The glass and the place of the picture suit the screen where they were chosen.
async function wearsALookOfAnotherDevice(page, store) {
  const images = await page.evaluate(() =>
    ["#a33", "#3a3"].map((color) => {
      const canvas = newCanvas(300, 200);
      const context = canvas.getContext("2d");
      context.fillStyle = color;
      context.fillRect(0, 0, 300, 200);
      return canvas.toDataURL("image/webp");
    }),
  );
  const place = { zoom: 180, x: 20, y: 30, focusX: 50, focusY: 50, textRoom: 100 };
  const pictures = images.map((image) => ({ source: "image", image, hues: [0, 15, 345, 30] }));
  await change(page, { ...pictures[0], ...place, framing: { lago: place }, glass: "frosted" });
  const settings = await page.evaluate(() => appearance);
  const other = { ...place, zoom: 250, x: 90 };
  const saved = (id, picture, more) => ({
    id,
    name: id,
    saved: 1,
    thumbnail: 'data:image/webp;base64,AA=="onerror="looksProblem=1',
    settings: JSON.stringify({
      ...settings,
      ...picture,
      ...other,
      framing: { lago: other },
      glass: "opaque",
      theme: "ink",
    }),
    ...more,
  });
  store.savedLooks.push(
    saved("a", pictures[0], { device: "0badc0de" }),
    saved("b", pictures[1], { device: "0badc0de" }),
    saved("c", pictures[1], {}),
  );
  const wear = async (index) => {
    await page.locator('[data-action="saved-looks"]').click();
    assert.equal(await page.locator(".look-view img[onerror]").count(), 0);
    await page.locator(`[data-action="wear-${index}"]`).click();
    await page.locator("dialog[open]").waitFor({ state: "detached" });
    return page.evaluate(() => {
      const { theme, glass, zoom, x, framing } = appearance;
      return { theme, glass, zoom, x, framed: Object.keys(framing) };
    });
  };
  const here = { theme: "ink", glass: "frosted", zoom: 180, x: 20, framed: ["lago"] };
  assert.deepEqual(await wear(0), here);
  assert.deepEqual(await wear(1), { ...here, zoom: 250, x: 90, framed: [] });
  assert.deepEqual(await wear(2), { ...here, glass: "opaque", zoom: 250, x: 90 });
}

async function namesAndDiscards(page, store) {
  for (const count of [1, 2]) {
    await page.locator('[data-action="save-look"]').click();
    await page.waitForFunction(
      (total) => document.querySelectorAll(".saved-look").length === total,
      count,
    );
    await page.keyboard.press("Escape");
    await page.clock.setFixedTime(new Date(Date.UTC(2026, 5, 17, 15, count)));
  }
  await page.locator('[data-action="saved-looks"]').click();
  const names = () => page.locator("[data-look]").evaluateAll((all) => all.map((i) => i.value));
  assert.deepEqual(await names(), ["Visual 2", "Visual 1"]);

  const name = page.locator('[data-look="0"]');
  await name.fill("  Noite <b>  ");
  await name.press("Tab");
  await page.waitForFunction(() => savedLooks[0].name === "Noite <b>");
  await name.fill("   ");
  await name.press("Tab");
  assert.equal(await name.inputValue(), "Noite <b>");

  await page.locator('[data-action="discard-0"]').click();
  await page.locator(".saved-look.discarded").waitFor();
  assert.deepEqual(
    store.savedLooks.map((item) => item.name),
    ["Visual 1"],
  );
  await page.locator('[data-action="recover-0"]').click();
  await page.waitForFunction(() => !document.querySelector(".discarded"));
  assert.deepEqual(await names(), ["Noite <b>", "Visual 1"]);
  assert.equal(store.savedLooks.length, 2);
}

// A failure says so and leaves the look in use and the list as they were.
async function tellsFailures(page, store) {
  const before = await look(page);
  const detail = page.locator(".setting", { has: page.locator('[data-action="save-look"]') });
  store.failing = "save_look";
  await page.locator('[data-action="save-look"]').click();
  await detail.getByText("Não foi possível salvar o visual.").waitFor();
  store.failing = "looks";
  await page.locator('[data-action="saved-looks"]').click();
  await detail.getByText("Não foi possível abrir os visuais salvos.").waitFor();

  store.failing = "";
  await page.locator('[data-action="save-look"]').click();
  await cards(page).waitFor();
  store.failing = "delete_look";
  await page.locator('[data-action="discard-0"]').click();
  await page.getByText("Não foi possível mudar este visual.").waitFor();
  assert.equal(await cards(page).count(), 1);
  store.failing = "rename_look";
  await page.locator('[data-look="0"]').fill("Outro");
  await page.locator('[data-look="0"]').press("Tab");
  await page.waitForFunction(() => document.querySelector("[data-look]").value === "Visual 1");

  store.failing = "";
  store.savedLooks[0].settings = JSON.stringify({ theme: "neon", framing: {} });
  await page.locator('[data-action="wear-0"]').click();
  await page.getByText("Não foi possível usar este visual.").waitFor();
  assert.deepEqual(await look(page), before);
}

describe("saved looks", { concurrency: true }, () => {
  it("returns to a look and back", () => withLooks(returnsToALook));
  it("wears a look of another device", () => withLooks(wearsALookOfAnotherDevice));
  it("names, discards and recovers", () => withLooks(namesAndDiscards));
  it("tells what failed", () => withLooks(tellsFailures));
  it("explains an empty list", () =>
    withLooks(async (page) => {
      await page.locator('[data-action="saved-looks"]').click();
      await page.getByText("Nenhum visual salvo.").waitFor();
    }));
});
