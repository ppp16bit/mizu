const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { backend, exampleRecords, openSettings, reload, withPage } = require("./support.cjs");

const calls = (page) => page.evaluate(() => window.windowCalls.splice(0));

async function clickControls(page) {
  const buttons = page.locator("#title-bar button");
  for (const box of await buttons.evaluateAll((all) =>
    all.map((button) => button.getBoundingClientRect().toJSON()),
  )) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  return calls(page);
}

async function checkControls(page) {
  const everyControl = ["minimize", "toggleMaximize", "close"];
  assert.deepEqual(await clickControls(page), everyControl);
  assert.equal(await page.getByRole("button", { name: "Minimizar" }).count(), 1);

  // Nothing of the page may hide under the strip that moves the window.
  const strip = await page.locator("#title-bar").boundingBox();
  assert.equal(strip.width, page.viewportSize().width);
  const link = await page.locator(".settings-link").boundingBox();
  assert.ok(strip.y + strip.height <= link.y);
  const under = await page.evaluate(
    () => document.elementFromPoint(innerWidth / 2, 12).dataset.tauriDragRegion,
  );
  assert.equal(under, "");

  await openSettings(page);
  await page.locator("[data-action=habit-library]").click();
  await page.mouse.move(8, 12);
  await page.mouse.down();
  await page.mouse.up();
  assert.deepEqual(await calls(page), ["startDragging"]);
  assert.deepEqual(await clickControls(page), everyControl);
  assert.equal(await page.locator("dialog[open]").count(), 1);
  await page.mouse.click(8, 200);
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.deepEqual(await calls(page), []);
}

describe("window", { concurrency: 2 }, () => {
  for (const width of [360, 1280]) {
    it(`moves and closes from the page at ${width}px`, () =>
      withPage(
        {
          store: backend(exampleRecords()),
          viewport: { width, height: 840 },
          reducedMotion: "reduce",
        },
        checkControls,
      ));
  }

  it("leaves the frame to systems that draw it", () => {
    const store = backend();
    store.frameless = false;
    return withPage({ store }, async (page) => {
      assert.equal(await page.isVisible("#title-bar"), false);
      assert.equal((await page.locator(".settings-link").boundingBox()).y, 19);
    });
  });

  it("can still be closed when the records do not open", () => {
    const store = backend();
    return withPage({ store }, async (page) => {
      store.failing = "load";
      await reload(page);
      assert.equal(await page.locator("[role=alert] h1").count(), 1);
      await page.locator("[data-window=close]").click();
      assert.deepEqual(await calls(page), ["close"]);
    });
  });
});
