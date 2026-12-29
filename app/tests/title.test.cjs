const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { openAtmosphere, openToday, painted, withExamples } = require("./support.cjs");

const phone = {
  reducedMotion: "reduce",
  viewport: { width: 384, height: 832 },
  hasTouch: true,
  isMobile: true,
};
const layouts = ["lago", "mare", "caderno"];

async function choose(page, style) {
  await openAtmosphere(page);
  await page.locator("dialog [data-panel=extras]").click();
  await page.locator(`dialog [data-choice=titleStyle][value=${style}]`).click();
}

async function show(page, layout) {
  await page.evaluate((layout) => (location.hash = `${layout}/hoje`), layout);
  await page.locator(`#app[data-screen="${layout}/hoje"]`).waitFor();
  await painted(page);
}

// One choice for the whole app, seen in the preview before it is applied.
async function checkChoice(page) {
  await choose(page, "water");
  assert.equal(await page.evaluate(() => document.body.dataset.title), "water");
  await page.locator("dialog [data-action=close]").first().click();
  await page.waitForFunction(() => document.body.dataset.title === "plain");

  await choose(page, "glass");
  // The plate keeps the text readable, so the picture needs no room for it.
  assert.equal(await page.locator("dialog [name=textRoom]").count(), 0);
  await page.locator("dialog [data-apply]").click();
  await page.reload();
  for (const layout of layouts) {
    await show(page, layout);
    const plate = await page.locator("#app .plate").evaluate((element) => {
      scrollTo(0, 0);
      const { left, right, top, bottom } = element.getBoundingClientRect();
      const next = document.querySelector("#app :is(.overview, .tide-grid, .journal-grid)");
      return {
        inside: left >= 0 && right <= innerWidth && top >= 0,
        apart: bottom <= next.getBoundingClientRect().top,
        filter: getComputedStyle(element).backdropFilter,
      };
    });
    assert.ok(plate.inside && plate.apart, `${layout} has space for the plate`);
    assert.match(plate.filter, /url\(/, `${layout} bends what is behind`);
  }
  await page.evaluate(() => saveAppearance({ glass: "opaque" }));
  const plain = await page
    .locator("#app .plate")
    .evaluate((element) => getComputedStyle(element).backdropFilter);
  assert.equal(plain, "none");
}

// The glass has the shape of the letters, and nothing is drawn around them.
async function checkCrystal(page) {
  await page.evaluate(() => saveAppearance({ titleStyle: "crystal" }));
  await openToday(page);
  for (const layout of layouts) {
    await show(page, layout);
    const letters = await page.locator("#app .headline").evaluate(async (headline) => {
      const layer = getComputedStyle(headline, "::before");
      const picture = new Image();
      picture.src = headline.style.getPropertyValue("--letters").slice(4, -1).replaceAll('"', "");
      await picture.decode();
      const canvas = newCanvas(picture.width, picture.height);
      const context = canvas.getContext("2d");
      context.drawImage(picture, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const drawn = data.filter((value, index) => index % 4 === 3 && value > 127).length;
      const lens = document.getElementById(layer.backdropFilter.match(/#([^")]+)/)?.[1]);
      return {
        text: headline.textContent,
        share: drawn / (canvas.width * canvas.height),
        bends: Boolean(lens?.querySelector("feDisplacementMap")),
      };
    });
    assert.ok(letters.text.length > 1, `${layout} keeps its text for a screen reader`);
    assert.ok(letters.share > 0.04 && letters.share < 0.4, `${layout} draws ${letters.share}`);
    assert.ok(letters.bends, `${layout} bends what is behind`);
  }
  // Going around does not pile up drawings.
  const count = () => page.evaluate(() => lensDefs.querySelectorAll("[id^=letters-]").length);
  for (const layout of [...layouts, ...layouts]) {
    await show(page, layout);
  }
  assert.ok((await count()) <= 4);
  await page.evaluate(() => saveAppearance({ glass: "opaque" }));
  const color = await page
    .locator("#app .headline")
    .evaluate((headline) => getComputedStyle(headline).color);
  assert.notEqual(color, "rgba(0, 0, 0, 0)");
}

// The water is the share of the day that is done, and moves only when it changes.
async function checkWater(page) {
  await page.evaluate(() => saveAppearance({ titleStyle: "water" }));
  await openToday(page);
  for (const layout of layouts) {
    await show(page, layout);
    // The water rises to the share of the day when the screen comes in.
    await page.waitForFunction(() => {
      const level = getComputedStyle(app.querySelector(".headline")).getPropertyValue("--level");
      return summary().percent > 0 && Number(level) === summary().percent;
    });
  }
  const moving = await page.evaluate(() => {
    const running = () =>
      app
        .querySelector(".headline")
        .getAnimations()
        .filter((animation) => !(animation instanceof CSSAnimation)).length;
    const rest = running();
    app.querySelector(".checkbox:not(:checked)").click();
    return [rest, running()];
  });
  assert.deepEqual(moving, [0, 1]);
}

describe("title of Hoje", { concurrency: 3 }, () => {
  it("can be chosen for the whole app", () =>
    withExamples({ reducedMotion: "reduce" }, checkChoice));
  it("can be chosen on a phone", () => withExamples(phone, checkChoice));
  it("can be letters of glass", () => withExamples({ reducedMotion: "reduce" }, checkCrystal));
  it("fills with water during the day", () =>
    withExamples({ reducedMotion: "no-preference" }, checkWater));
});
