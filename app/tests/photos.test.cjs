const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  openAtmosphere,
  openToday,
  pngFile,
  reload,
  squarePicture,
  withExamples,
} = require("./support.cjs");

const storageKey = "mizu.appearance.lago";

async function rendered(page, selector) {
  await page.waitForFunction((selector) => document.querySelector(selector)?.travel, selector);
  return page.locator(selector + " canvas");
}

// Changes are painted on the next frame.
function painted(page) {
  return page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}

async function adjust(page, key, value) {
  await page.locator(`[name="${key}"]`).evaluate((slider, value) => {
    slider.value = value;
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}

async function checkEditor(page) {
  const click = (selector) => page.locator(selector).click();
  const open = () => openAtmosphere(page);
  await open();
  await click("[value=horizon]");
  assert.ok(await page.isDisabled("[data-apply]"));
  await page.locator("dialog input[type=file]").setInputFiles(await squarePicture(page));
  await click("[data-panel=focus]");
  const canvas = await rendered(page, ".stage .horizon");
  const drawn = () => canvas.evaluate((element) => element.toDataURL());
  const before = await drawn();
  const preview = await page.locator(".atmosphere-preview").boundingBox();
  await page.mouse.move(preview.x + preview.width * 0.7, preview.y + 60);
  await page.mouse.down();
  await page.mouse.move(preview.x + preview.width * 0.6, preview.y + 90);
  await page.mouse.up();
  // The focus lands exactly under the pointer.
  const landed = await page.locator(".stage .photo").evaluate((photo) => {
    const { x, y, width, height } = photo.getBoundingClientRect();
    return [x + (width * draft.focusX) / 100, y + (height * draft.focusY) / 100];
  });
  assert.ok(Math.abs(landed[0] - (preview.x + preview.width * 0.6)) < 8);
  assert.ok(Math.abs(landed[1] - (preview.y + 90)) < 4);
  const focusX = Number(await page.inputValue("[name=focusX]"));
  await page.locator("[name=focusX]").press("ArrowRight");
  assert.equal(Number(await page.inputValue("[name=focusX]")), focusX + 1);
  await painted(page);
  assert.notEqual(await drawn(), before);

  const values = {
    focus: { extent: 64, blur: 27 },
    color: { brightness: 80, saturation: 123, visibility: 92, intensity: 67 },
    frame: { zoom: 142, dissolve: 44, x: 36, y: 32 },
  };
  for (const [panel, sliders] of Object.entries(values)) {
    await click(`[data-panel=${panel}]`);
    for (const [key, value] of Object.entries(sliders)) {
      await adjust(page, key, value);
    }
  }
  await painted(page);
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), storageKey), null);
  assert.equal(await page.locator("#app .photo").count(), 0);
  const promised = await drawn();
  await click("[data-apply]");
  await openToday(page);
  await reload(page);
  const applied = await rendered(page, "#app .horizon");
  // What the editor showed is what Hoje receives.
  assert.ok(promised === (await applied.evaluate((element) => element.toDataURL())));
  await open();
  for (const sliders of Object.values(values)) {
    for (const [key, value] of Object.entries(sliders)) {
      assert.equal(Number(await page.inputValue(`[name="${key}"]`)), value);
    }
  }
  await click("[data-restore]");
  assert.equal(await page.inputValue("[name=zoom]"), "100");
  await click("[data-action=close].plain");
  await page.waitForSelector(".editor", { state: "detached" });
  await open();
  assert.equal(await page.inputValue("[name=zoom]"), "142");
}

// Every mode paints something different, and the window keeps its size between them.
async function checkModes(page) {
  await openAtmosphere(page);
  const height = () => page.locator("dialog[open]").evaluate((element) => element.offsetHeight);
  const initial = await height();
  await page.locator("[value=horizon]").click();
  await page.locator("dialog input[type=file]").setInputFiles(await squarePicture(page));
  const seen = new Set();
  for (const mode of ["horizon", "sumi"]) {
    await page.locator(`[value=${mode}]`).click();
    const canvas = await rendered(page, `.stage .${mode}`);
    await painted(page);
    seen.add(await canvas.evaluate((element) => element.toDataURL()));
    assert.equal(await height(), initial);
  }
  assert.equal(seen.size, 2);
  await page.locator("[data-apply]").click();
  await openToday(page);
  await reload(page);
  await rendered(page, "#app .sumi");
  await openAtmosphere(page);
  await page.locator("[value=essence]").click();
  assert.equal(await page.locator(".photo").count(), 0);
  assert.equal(await height(), initial);
  await page.locator("[data-apply]").click();
  await openToday(page);
  assert.equal(await page.locator(".photo").count(), 0);

  // Pictures saved in a mode that no longer exists continue in Horizon.
  for (const mode of ["gallery", "tide", "reed", "mizue", "riso"]) {
    await page.evaluate(
      ([key, mode]) => {
        localStorage.setItem(key, JSON.stringify({ ...appearance, mode, zoom: 60 }));
      },
      [storageKey, mode],
    );
    await reload(page);
    await rendered(page, "#app .horizon");
    assert.ok(await page.isHidden("#warning"));
    assert.equal(await page.evaluate(() => appearance.zoom), 100);
  }
}

// Sumi changes the material and keeps the drawing where it was. What it leaves bare is the page.
async function checkInk(page) {
  const results = await page.evaluate(() => {
    const picture = newCanvas(300, 200);
    const context = picture.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, 300, 200);
    context.fillStyle = "#1c3f7a";
    context.fillRect(100, 60, 100, 80);
    const paint = (theme) => {
      const output = newCanvas(300, 200);
      output.getContext("2d").drawImage(picture, 0, 0);
      const settings = {
        ...appearance,
        source: "image",
        hues: [215, 215, 215, 215],
        mode: "sumi",
        theme,
      };
      paintTheme(settings);
      paintPicture(output.getContext("2d"), settings, 1);
      return output.getContext("2d").getImageData(0, 0, 300, 200).data;
    };
    // Average opacity of a small square, inside the figure and outside of it.
    const opacity = (data, left, top) => {
      let sum = 0;
      for (let y = top; y < top + 20; y++) {
        for (let x = left; x < left + 20; x++) {
          sum += data[(y * 300 + x) * 4 + 3];
        }
      }
      return sum / 400 / 255;
    };
    const found = {};
    for (const theme of ["paper", "ink"]) {
      const data = paint(theme);
      const again = paint(theme);
      found[theme] = {
        figure: opacity(data, 140, 90),
        ground: opacity(data, 20, 20),
        repeats: data.every((value, index) => value === again[index]),
      };
    }
    return found;
  });
  for (const [name, { figure, ground, repeats }] of Object.entries(results)) {
    const [painted, bare] = name === "paper" ? [figure, ground] : [ground, figure];
    assert.ok(painted > 0.75, `${name} covers with ${painted}`);
    assert.ok(bare < 0.5, `${name} leaves ${bare}`);
    assert.ok(repeats, `${name} paints the same again`);
  }
}

// A choice made while the picture is being prepared waits for it instead of losing it.
async function checkSlowPicture(page) {
  await openAtmosphere(page);
  await page.locator("[value=horizon]").click();
  await page.evaluate(() => {
    const read = readPhoto;
    window.readPhoto = async (file) => {
      await new Promise((done) => setTimeout(done, 600));
      return read(file);
    };
  });
  await page.locator("dialog input[type=file]").setInputFiles(await squarePicture(page));
  await page.locator("[value=sumi]").click();
  await rendered(page, ".stage .sumi");
  assert.equal(await page.isDisabled("[data-apply]"), false);
}

async function checkInvalidSettings(page) {
  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify({ ...appearance, focusX: 101 }));
  }, storageKey);
  await reload(page);
  assert.ok(await page.isVisible("#warning"));
  assert.ok(await page.isVisible("main .prism"));
}

async function checkPortrait(page) {
  const cover = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 340;
    const context = canvas.getContext("2d");
    context.fillStyle = "#307250";
    context.fillRect(0, 0, 200, 340);
    context.fillStyle = "#ee8931";
    context.fillRect(0, 0, 200, 25);
    return canvas.toDataURL().split(",")[1];
  });
  await openAtmosphere(page);
  await page.locator("[value=horizon]").click();
  await page.locator("dialog input[type=file]").setInputFiles(pngFile(cover));
  await rendered(page, ".stage .horizon");
  // Faces on tall covers sit above the middle.
  assert.equal(await page.inputValue("[name=y]"), "32");
  const { travel, canvas } = await page.locator(".stage .horizon").evaluate((photo) => ({
    travel: photo.travel,
    canvas: { width: photo.canvas.width, height: photo.canvas.height },
  }));
  assert.ok(travel.x < 0 && travel.y < 0);
  const ratio = (canvas.width - travel.x) / (canvas.height - travel.y);
  assert.ok(Math.abs(ratio - 200 / 340) < 1e-6);
}

// Use a high-frequency pattern to measure actual detail, not just the slider values.
async function checkFocus(page) {
  const detail = await page.evaluate(() => {
    const pattern = document.createElement("canvas");
    pattern.width = 800;
    pattern.height = 300;
    const drawing = pattern.getContext("2d");
    for (let x = 0; x < pattern.width; x += 3) {
      drawing.fillStyle = x % 6 ? "black" : "white";
      drawing.fillRect(x, 0, 3, pattern.height);
    }
    const output = pattern.cloneNode();
    const settings = { ...defaults, focusX: 38, blur: 28, extent: 15 };
    const contrast = (x) => {
      const pixels = output.getContext("2d").getImageData(x, 150, 30, 1).data;
      const red = pixels.filter((value, index) => index % 4 === 0);
      return Math.max(...red) - Math.min(...red);
    };
    const bitmap = new Image();
    bitmap.src = pattern.toDataURL();
    return bitmap.decode().then(() => {
      composePhoto(output, bitmap, settings, 1);
      const left = [contrast(290), contrast(540)];
      composePhoto(output, bitmap, { ...settings, focusX: 69 }, 1);
      return { left, right: [contrast(290), contrast(540)] };
    });
  });
  assert.ok(detail.left[0] > 200 && detail.left[1] < 60);
  assert.ok(detail.right[1] > 200 && detail.right[0] < 60);
}

// Compare the applied scene itself, since every effect must change what is on screen.
async function checkEffects(page) {
  const scene = async () => {
    await openToday(page);
    const canvas = await rendered(page, "main .horizon");
    await painted(page);
    return canvas.evaluate((element) => element.toDataURL());
  };
  const choose = async (effect) => {
    await openAtmosphere(page);
    await page.locator("[data-panel=effect]").click();
    await page.locator(`[data-choice=effect][value=${effect}]`).click();
  };
  await openAtmosphere(page);
  await page.locator("[value=horizon]").click();
  await page.locator("dialog input[type=file]").setInputFiles(await squarePicture(page));
  await page.locator("[data-apply]").click();
  const seen = new Set([await scene()]);
  for (const effect of ["dither", "ascii", "halftone", "scanlines"]) {
    await choose(effect);
    await page.locator("[data-apply]").click();
    seen.add(await scene());
  }
  assert.equal(seen.size, 5);
  const before = await scene();
  await choose("scanlines");
  await adjust(page, "grain", 14);
  await page.locator("[data-apply]").click();
  await reload(page);
  assert.notEqual(await scene(), before);
  assert.deepEqual(await page.evaluate(() => [appearance.effect, appearance.grain]), [
    "scanlines",
    14,
  ]);
}

// The texture goes under the fade, so the side behind the title stays empty.
async function checkTextureFade(page) {
  const alpha = await page.evaluate(() => {
    const picture = document.createElement("canvas");
    picture.width = 400;
    picture.height = 200;
    picture.getContext("2d").fillRect(0, 0, 400, 200);
    const image = new Image();
    image.src = picture.toDataURL();
    return image.decode().then(() =>
      Object.keys(photoEffects).map((effect) => {
        const output = document.createElement("canvas");
        output.width = 600;
        output.height = 200;
        composePhoto(output, image, { ...defaults, theme: "ink", effect }, 1, { clear: 200 });
        const at = (x) => output.getContext("2d").getImageData(x, 60, 1, 1).data[3];
        return [at(60), at(580)];
      }),
    );
  });
  // Shapes in the picture call for many different characters, never one repeated mark.
  const used = await page.evaluate(() => {
    const { shapes } = measureGlyphs(5, 8);
    const found = new Set();
    for (let kind = 0; kind < 3 ** 6; kind++) {
      const wanted = Array.from({ length: 6 }, (_, zone) => (Math.floor(kind / 3 ** zone) % 3) / 2);
      found.add(closestGlyph(shapes, wanted));
    }
    return found.size;
  });
  assert.ok(used > 50, `Only ${used} characters are used`);
  for (const [title, picture] of alpha) {
    assert.equal(title, 0);
    assert.ok(picture > 200);
  }
}

// A larger window shows the same part of the picture, never a thinner strip of it.
async function checkLargeWindow(page) {
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [1200, 1000];
    canvas.getContext("2d").fillRect(0, 0, 1200, 1000);
    return canvas.toDataURL("image/webp");
  });
  await page.evaluate((image) => saveAppearance({ source: "image", image }), image);
  const shown = async (layout, width, height) => {
    await page.setViewportSize({ width, height });
    await page.evaluate((layout) => (location.hash = `${layout}/hoje`), layout);
    await page.waitForFunction((layout) => concept === layout, layout);
    await rendered(page, "main .photo");
    await page.waitForTimeout(100);
    await painted(page);
    return page.evaluate(() => {
      const { offsetLeft, clientWidth, clientHeight, offsetParent } =
        document.querySelector("main .photo");
      const end = offsetParent.getBoundingClientRect().x + offsetLeft + clientWidth;
      return { proportion: clientWidth / clientHeight, gap: innerWidth - end };
    });
  };
  for (const layout of ["lago", "mare", "caderno"]) {
    const small = await shown(layout, 1180, 856);
    for (const [width, height] of [
      [1600, 1000],
      [1920, 1080],
      [2560, 1440],
    ]) {
      let large = await shown(layout, width, height);
      // A busy machine takes longer to follow the new size.
      for (let tries = 0; Math.abs(large.gap) >= 1.5 && tries < 20; tries += 1) {
        large = await shown(layout, width, height);
      }
      assert.ok(Math.abs(large.gap) < 1.5, `${layout} reaches the edge at ${width}px`);
      assert.ok(large.proportion < 3.02, `${layout} keeps its height at ${width}px`);
      assert.ok(large.proportion > small.proportion * 0.85, `${layout} at ${width}px`);
    }
  }
}

describe("personal images", { concurrency: 2 }, () => {
  const cases = {
    "edits on a true preview of Hoje": checkEditor,
    "offers distinct modes in a steady window": checkModes,
    "paints without moving the drawing": checkInk,
    "keeps a picture chosen just before a mode": checkSlowPicture,
    "falls back when stored settings are invalid": checkInvalidSettings,
    "applies and stores each effect": checkEffects,
    "dissolves the texture with the picture": checkTextureFade,
    "keeps the proportions of a portrait cover": checkPortrait,
    "keeps detail only around the focus": checkFocus,
  };
  for (const width of [360, 1280]) {
    for (const [name, check] of Object.entries(cases)) {
      it(`${name} at ${width}px`, () =>
        withExamples({ viewport: { width, height: 820 }, reducedMotion: "reduce" }, check));
    }
  }
  it("keeps the framing in a large window", () =>
    withExamples({ reducedMotion: "reduce" }, checkLargeWindow));
});
