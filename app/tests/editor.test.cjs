const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { adjust, openAtmosphere, painted, squarePicture, withExamples } = require("./support.cjs");

const phone = { viewport: { width: 384, height: 832 }, hasTouch: true, isMobile: true };
const sizes = {
  phone,
  "small phone": { ...phone, viewport: { width: 344, height: 640 } },
  tablet: { viewport: { width: 768, height: 1024 } },
  "small window": { viewport: { width: 1000, height: 620 } },
  desktop: { viewport: { width: 1440, height: 900 } },
};

const press = (page, selector) => page.locator(`dialog ${selector}`).click();

async function openWithPicture(page) {
  await openAtmosphere(page);
  await press(page, "[value=horizon]");
  await page.locator("dialog input[type=file]").setInputFiles(await squarePicture(page));
  await page.waitForFunction(() => dialog.querySelector(".stage .photo")?.travel);
}

// Nothing is cut or covered, and the window keeps its size, in the longest languages too.
async function checkRoom(page) {
  await openWithPicture(page);
  await press(page, "[data-apply]");
  const problems = await page.evaluate(async () => {
    const found = [];
    const sizes = new Set();
    for (const code of ["pt", "de", "ru", "fr", "ja"]) {
      languageChoice = code;
      applyLanguage();
      for (const background of ["horizon", "essence", "prism"]) {
        atmosphereDialog(background);
        for (const name of shownPanels()) {
          shownPanel = name;
          showPanel();
          const place = `${code} ${background} ${name}`;
          sizes.add(`${dialog.offsetWidth} × ${dialog.offsetHeight}`);
          const sheet = dialog.querySelector(".sheet");
          if (sheet.scrollWidth > sheet.clientWidth) {
            found.push(`${place}: wider than the window`);
          }
          const panel = dialog.querySelector(`[data-controls="${name}"]`);
          const { left, right } = panel.getBoundingClientRect();
          for (const control of panel.querySelectorAll("button, input, select")) {
            const box = control.getBoundingClientRect();
            if (box.width && (box.left < left - 4 || box.right > right + 4)) {
              found.push(`${place}: ${control.name || control.value} leaves the panel`);
            }
            if (box.width && box.height < 40) {
              found.push(`${place}: ${control.name || control.value} is too small`);
            }
          }
          for (const text of panel.querySelectorAll(".range > span")) {
            if (text.scrollWidth > text.clientWidth || text.offsetHeight > 44) {
              found.push(`${place}: "${text.textContent}" is cut`);
            }
          }
        }
        dialog.close();
        await new Promise((done) => setTimeout(done));
      }
    }
    return [...found, ...(sizes.size === 1 ? [] : [`sizes: ${[...sizes].join(", ")}`])];
  });
  assert.deepEqual(problems, []);
}

async function checkPreview(page) {
  await openWithPicture(page);
  const { fit, full, shown } = await page.evaluate(() => {
    const frame = dialog.querySelector(".atmosphere-preview").getBoundingClientRect();
    const stage = dialog.querySelector(".stage").getBoundingClientRect();
    const photo = dialog.querySelector(".stage .photo").getBoundingClientRect();
    return {
      fit: stage.width / innerWidth,
      full: stage.bottom >= frame.bottom - 1,
      shown: (Math.min(photo.bottom, frame.bottom) - Math.max(photo.top, frame.top)) / photo.height,
    };
  });
  assert.ok(full, "the preview has no empty end");
  // A low screen cuts a little of its top.
  assert.ok(shown > (page.viewportSize().height > 700 ? 0.99 : 0.75), `shows ${shown}`);
  if (page.viewportSize().width < 660) {
    assert.equal(fit, 1);
    const { x, y, width, height } = await page.locator("dialog[open]").boundingBox();
    const screen = page.viewportSize();
    assert.deepEqual([x, y, width, height], [0, 0, screen.width, screen.height]);
  }

  const place = () => page.evaluate(() => [draft.zoom, draft.x, draft.y]);
  const hint = page.locator(".mode-note");
  assert.match(await hint.innerText(), /Arraste/);
  // Nothing covers Hoje.
  const inside = page.locator(".atmosphere-preview > *");
  assert.equal(await inside.count(), 1);
  await page.locator("[data-fit=whole]").click();
  await page.waitForFunction(() => !framingMove && draft.zoom < 100);

  await press(page, "[data-panel=focus]");
  assert.match(await hint.innerText(), /Toque na prévia/);
  assert.equal(await page.locator("[data-fit]:visible").count(), 0);
  await press(page, "[data-panel=color]");
  assert.match(await hint.innerText(), /se dissolve/);
  await press(page, "[data-restore]");
  assert.deepEqual(await place(), [100, 50, 50]);
}

// Without room for the text the picture crosses the page, and a halo keeps the text readable.
async function checkTextRoom(page) {
  const apply = async () => {
    await press(page, "[data-apply]");
    await page.waitForFunction(() => !dialog.open && !dialog.querySelector(".stage"));
  };
  // How much of the picture is left under the text, and its distance to the left edge of the page.
  const under = () =>
    page.locator(".stage .photo").evaluate((photo) => {
      const { canvas } = photo;
      const bounds = canvas.getBoundingClientRect();
      const line = photo.parentElement.querySelector(".greeting, h1").getBoundingClientRect();
      const density = canvas.width / bounds.width;
      const x = (line.left + line.width / 4 - bounds.left) * density;
      const y = (line.top + line.height / 2 - bounds.top) * density;
      const { left } = photo.closest(".stage").getBoundingClientRect();
      return [canvas.getContext("2d").getImageData(x, y, 1, 1).data[3], bounds.left - left];
    });
  await openWithPicture(page);
  await apply();
  for (const layout of ["lago", "mare", "caderno"]) {
    await page.evaluate((layout) => (location.hash = `${layout}/hoje`), layout);
    await page.locator(`#app[data-screen="${layout}/hoje"]`).waitFor();
    await page.evaluate(() => atmosphereDialog("horizon"));
    await page.waitForFunction(() => dialog.querySelector(".stage .photo")?.travel);
    for (const [key, value] of Object.entries({ dissolve: 0, zoom: 140, x: 30, textRoom: 100 })) {
      await adjust(page, key, value);
    }
    await painted(page);
    assert.ok((await under())[0] < 26, `${layout} keeps the room of the text`);
    await adjust(page, "textRoom", 0);
    await painted(page);
    const [text, gap] = await under();
    assert.ok(text > 200, `${layout} lets the picture through: ${text}`);
    assert.ok(Math.abs(gap) < 1.5, `${layout} reaches the other edge`);
    const shadow = await page
      .locator(".stage :is(.greeting, .journal-head h1)")
      .evaluate((element) => getComputedStyle(element).textShadow);
    assert.notEqual(shadow, "none");
    await apply();
  }
  // An older save without it starts with all of the room.
  const stored = await page.evaluate(() => {
    const framing = structuredClone(appearance.framing);
    delete framing.lago.textRoom;
    const older = checkedAppearance({ ...appearance, framing }, "lago", initialAppearance("lago"));
    return [appearance.textRoom, older.textRoom];
  });
  assert.deepEqual(stored, [0, 100]);
}

// The bar is the slider, so any part of it can be touched and the fill ends under the finger.
async function checkSliders(page) {
  await openWithPicture(page);
  const bar = page.locator("dialog label.range", { hasText: "Dissolução" });
  const { x, y, width, height } = await bar.boundingBox();
  for (const share of [0.25, 0.8]) {
    await page.mouse.click(x + width * share, y + height / 2);
    const value = await page.evaluate(() => draft.dissolve);
    assert.ok(Math.abs(value - share * 100) <= 4, `${value}`);
    assert.equal(await bar.locator("output").innerText(), `${value}%`);
  }
  await page.keyboard.press("ArrowRight");
  const value = await page.evaluate(() => draft.dissolve);
  assert.equal(await bar.locator("input").getAttribute("aria-valuetext"), `${value}%`);
}

async function checkWithoutPicture(page) {
  await openAtmosphere(page);
  await press(page, "[value=horizon]");
  assert.equal(await page.locator("dialog [data-apply]").isDisabled(), true);
  assert.equal(await page.locator("dialog :is([data-remove], [data-restore])").count(), 0);
  await page.locator("dialog input[type=file]").setInputFiles({
    name: "broken.png",
    mimeType: "image/png",
    buffer: Buffer.from("not a picture"),
  });
  await page.locator("dialog").getByText("Não foi possível abrir a imagem.").waitFor();
  assert.equal(await page.locator("dialog [data-apply]").isDisabled(), true);
}

// A light shape on a dark ground, as a canvas of the size it is drawn.
const drawShape = (choices) => {
  const picture = newCanvas(400, 200);
  const context = picture.getContext("2d");
  context.fillStyle = "#26323a";
  context.fillRect(0, 0, 400, 200);
  context.fillStyle = "#f3ead2";
  context.fillRect(60, 60, 80, 80);
  context.fillRect(260, 60, 80, 80);
  const settings = { ...defaults, theme: "ink", focusX: 25, extent: 20, ...choices };
  const drawn = drawSubject(picture, settings, markSize(settings, 1, 900), 1, true);
  const { data } = drawn.getContext("2d").getImageData(0, 0, 400, 200);
  // How many bright marks there are around a point.
  const marks = (left) => {
    let count = 0;
    for (let y = 60; y < 140; y++) {
      for (let x = left; x < left + 80; x++) {
        count += data[(y * 400 + x) * 4 + 1] > 205 ? 1 : 0;
      }
    }
    return count;
  };
  return { near: marks(60), ground: marks(160), far: marks(260), url: drawn.toDataURL() };
};

async function checkDrawing(page) {
  await page.evaluate(() => document.fonts.load('500 16px "Noto Serif"'));
  await page.evaluate(`window.drawShape = ${drawShape}`);
  const draw = (settings) => page.evaluate((settings) => drawShape(settings), settings);
  const words = await draw({ effect: "words" });
  // Only the shape in focus is written, and the ground stays free of marks.
  assert.ok(words.near > 700, `${words.near}`);
  assert.ok(words.ground < words.near / 20 && words.far < words.near / 20);
  assert.ok((await draw({ effect: "words", extent: 100 })).far > words.near / 3);
  assert.equal((await draw({ effect: "words" })).url, words.url);
  // A phone has smaller marks, at any density, and the slider still changes them.
  const sizes = await page.evaluate(() =>
    ["halftone", "dots", "words"].map((effect) => [
      markSize({ effect, grain: 16 }, 1, 1200),
      markSize({ effect, grain: 16 }, 1, 384),
      markSize({ effect, grain: 16 }, 2, 768) / 2,
      markSize({ effect, grain: 4 }, 2, 768) / 2,
    ]),
  );
  for (const [computer, phone, dense, least] of sizes) {
    assert.ok(
      phone < computer * 0.65 && Math.abs(phone - dense) <= 0.5 && least < dense,
      `${sizes}`,
    );
  }
  // The dots cover the whole picture at any size, and the dark ground has the smallest.
  for (const grain of [4, 16]) {
    const dots = await draw({ effect: "dots", grain });
    assert.ok(dots.near > 2000 && dots.far > 2000, `${grain}: ${dots.near} and ${dots.far}`);
    assert.ok(dots.ground < dots.near / 10, `${grain}: ${dots.ground}`);
  }
}

async function checkWords(page) {
  await openWithPicture(page);
  await press(page, "[data-panel=effect]");
  await press(page, "[value=halftone]");
  await page.locator('dialog [name="strength"]').fill("30");
  await press(page, "[value=words]");
  assert.equal(await page.evaluate(() => draft.strength), 100);
  await page.locator('dialog [name="strength"]').fill("80");
  await press(page, "[value=dots]");
  assert.equal(await page.evaluate(() => draft.strength), 80);
  await press(page, "[value=words]");
  await press(page, "[data-apply]");
  await page.evaluate(() => (location.hash = "lago/hoje"));
  await page.waitForFunction(() => document.querySelector("main .photo")?.painted);
  const drawn = () =>
    page.evaluate(async () => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return document.querySelector("main .photo canvas").toDataURL();
    });
  const before = await drawn();
  await page.evaluate(() => {
    habits[0].name = "Tocar violão";
    render();
  });
  assert.notEqual(await drawn(), before);
  assert.deepEqual(
    await page.evaluate(() => {
      habits = [];
      return pictureWords();
    }),
    ["Hoje", "Hábitos", "Tarefas", "Agenda"],
  );
}

describe("editor of the picture", { concurrency: 4 }, () => {
  for (const [name, options] of Object.entries(sizes)) {
    it(`has room for every control on a ${name}`, () => withExamples(options, checkRoom));
    it(`shows the picture as it will be on a ${name}`, () =>
      withExamples({ reducedMotion: "reduce", ...options }, checkPreview));
  }
  for (const [name, options] of [
    ["a phone", phone],
    ["a wide window", {}],
  ]) {
    it(`lets the picture pass behind the text on ${name}`, () =>
      withExamples(options, checkTextRoom));
  }
  it("has sliders that follow the pointer and the keyboard", () => withExamples({}, checkSliders));
  it("waits for a picture that can be read", () => withExamples({}, checkWithoutPicture));
  it("draws only what is in focus", () => withExamples({}, checkDrawing));
  it("writes the picture with the names of the habits", () =>
    withExamples({ reducedMotion: "reduce" }, checkWords));
});
