const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  adjust,
  openAtmosphere,
  openSettings,
  openToday,
  painted,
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
  assert.equal(await page.inputValue("[name=y]"), "62");
  const framed = () =>
    page.locator(".stage .horizon").evaluate(({ image, area }) => {
      const { x, y, width, height } = fitPhoto(image, draft, area.width, area.height);
      return {
        x,
        y,
        width,
        height,
        right: area.width - x - width,
        bottom: area.height - y - height,
      };
    });
  const filled = await framed();
  assert.ok(Math.abs(filled.width / filled.height - 200 / 340) < 1e-6);
  assert.ok(Math.max(filled.x, filled.y, filled.right, filled.bottom) <= 0);

  // The whole picture fits, moves to a corner and has no hard edge.
  await page.locator("[data-panel=frame]").click();
  await page.locator("[data-fit=whole]").click();
  const whole = await framed();
  assert.ok(Math.min(whole.x, whole.y, whole.right, whole.bottom) >= 0);
  await adjust(page, "x", 100);
  assert.ok((await framed()).right < 0);
  // Away from the text, which clears the picture around it.
  await adjust(page, "x", 75);
  await adjust(page, "dissolve", 0);
  await painted(page);
  const alpha = await page.locator(".stage .horizon").evaluate(({ image, canvas, area }) => {
    const { x, y, width, height } = fitPhoto(image, draft, area.width, area.height);
    const margin = canvas.width - area.width;
    const at = (x) =>
      canvas.getContext("2d").getImageData(margin + x, y + height / 2, 1, 1).data[3];
    return [at(x + width + 2), at(x + width - 2), at(x + width * 0.6)];
  });
  assert.equal(alpha[0], 0);
  assert.ok(alpha[1] < 80 && alpha[2] > 200, String(alpha));
  await page.locator("[data-fit=fill]").click();
  assert.equal(await page.inputValue("[name=zoom]"), "100");
}

// What is good in one layout stays there while another one is adjusted.
async function checkLayoutFraming(page) {
  const place = () => page.evaluate(() => [appearance.zoom, appearance.x, appearance.y]);
  const open = async (layout) => {
    await openSettings(page);
    await page.locator(`[data-action=choose-${layout}]`).click();
    await page.locator(`#app[data-screen="${layout}/ajustes"]`).waitFor();
  };
  const apply = async (values) => {
    await openAtmosphere(page);
    for (const [key, value] of Object.entries(values)) {
      await adjust(page, key, value);
    }
    await page.locator("[data-apply]").click();
  };
  await openAtmosphere(page);
  await page.locator("[value=horizon]").click();
  await page.locator("dialog input[type=file]").setInputFiles(await squarePicture(page));
  await rendered(page, ".stage .horizon");
  await page.locator("[data-apply]").click();
  await apply({ zoom: 140, x: 30, y: 70 });
  await open("mare");
  assert.deepEqual(await place(), [100, 50, 50]);
  await apply({ zoom: 60, x: 80, y: 40 });
  await open("lago");
  assert.deepEqual(await place(), [140, 30, 70]);
  await reload(page);
  assert.deepEqual(await place(), [140, 30, 70]);
  await open("mare");
  assert.deepEqual(await place(), [60, 80, 40]);

  // A picture framed by an older version stays where it was, and a broken place is not used.
  const stored = (change) =>
    page.evaluate(
      ([key, change]) => {
        const saved = { ...JSON.parse(localStorage.getItem(key)), ...change };
        localStorage.setItem(key, JSON.stringify(saved));
      },
      [storageKey, change],
    );
  await stored({ framing: undefined, zoom: 100, x: 0, y: 46 });
  await reload(page);
  const [, x, y] = await place();
  const room = 1 - 1 / 1.12;
  assert.ok(Math.abs(x - (50 + 50 * room)) < 0.01 && Math.abs(y - (50 + 4 * room)) < 0.01);
  await stored({ framing: { mare: { zoom: 100 } } });
  await reload(page);
  assert.ok(await page.isVisible("#warning"));
}

// Two fingers change the zoom, and the picture never leaves the fingers.
async function checkFingers(page) {
  await openAtmosphere(page);
  await page.locator("[value=horizon]").click();
  await page.locator("dialog input[type=file]").setInputFiles(await squarePicture(page));
  await rendered(page, ".stage .horizon");
  const screen = await page.context().newCDPSession(page);
  const touch = (type, ...points) =>
    screen.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y, id = 0]) => ({ x, y, id })),
    });
  // Which part of the picture is at a point of the window.
  const under = ([x, y]) =>
    page.locator(".stage .photo").evaluate(
      (photo, [x, y]) => {
        const bounds = photo.getBoundingClientRect();
        const density = photo.area.width / bounds.width;
        const framed = fitPhoto(photo.image, draft, photo.area.width, photo.area.height);
        return [
          ((x - bounds.left) * density - framed.x) / framed.width,
          ((y - bounds.top) * density - framed.y) / framed.height,
        ];
      },
      [x, y],
    );
  const near = (a, b) => a.forEach((part, axis) => assert.ok(Math.abs(part - b[axis]) < 0.002));
  const { x, y } = await page.locator(".atmosphere-preview").boundingBox();
  const at = (dx, dy, id) => [x + dx, y + dy, id];

  const pixels = () => page.locator(".stage .photo canvas").evaluate((canvas) => canvas.width);
  const full = await pixels();

  const middle = await under(at(230, 110));
  await touch("touchStart", at(200, 110));
  await touch("touchStart", at(200, 110), at(260, 110, 1));
  near(await under(at(230, 110)), middle);
  await touch("touchMove", at(170, 110), at(290, 110, 1));
  assert.equal(await page.inputValue("[name=zoom]"), "200");
  near(await under(at(230, 110)), middle);

  // Lifting one finger moves nothing, and the other one still drags.
  await touch("touchEnd", at(290, 110, 1));
  assert.equal(await page.evaluate(() => touches.size), 1);
  near(await under(at(230, 110)), middle);
  const held = await under(at(170, 110));
  // The protocol of the browser stops sending the finger that stays.
  await page.locator(".atmosphere-preview").evaluate(
    (preview, [clientX, clientY]) => {
      const [pointerId] = touches.keys();
      const moved = { pointerId, clientX, clientY, bubbles: true };
      preview.dispatchEvent(new PointerEvent("pointermove", moved));
    },
    at(183, 117),
  );
  near(await under(at(183, 117)), held);
  // A light picture follows the finger, and all of it comes back when the finger leaves.
  await painted(page);
  assert.ok((await pixels()) < full);
  await touch("touchEnd");
  await painted(page);
  assert.equal(await pixels(), full);

  // The wheel keeps the part under the mouse, and a button glides to its place.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const pointed = await under(at(260, 90));
  await page.mouse.move(...at(260, 90));
  await page.mouse.wheel(0, 100);
  await page.waitForFunction(() => !framingMove && draft.zoom < 199);
  near(await under(at(260, 90)), pointed);
  const zooms = await page.evaluate(async () => {
    const seen = [];
    document.querySelector("[data-fit=fill]").click();
    while (framingMove) {
      await new Promise(requestAnimationFrame);
      seen.push(draft.zoom);
    }
    return seen;
  });
  assert.ok(zooms.some((zoom) => zoom > 100 && zoom < 180));
  assert.equal(zooms.at(-1), 100);
  await adjust(page, "x", 41.5);

  const placed = await page.evaluate(() => [draft.x, draft.y]);
  assert.ok(placed.some((value) => !Number.isInteger(value)));
  await page.locator("[data-apply]").click();
  await reload(page);
  assert.ok(await page.isHidden("#warning"));
  assert.deepEqual(await page.evaluate(() => [appearance.x, appearance.y]), placed);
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
  for (const effect of ["dither", "ascii", "halftone", "scanlines", "dots", "words"]) {
    await choose(effect);
    await page.locator("[data-apply]").click();
    seen.add(await scene());
  }
  assert.equal(seen.size, 7);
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

// The picture moves while somebody is there, and rests without a cost afterwards.
async function checkMovement(page) {
  const choose = async (kind) => {
    await openAtmosphere(page);
    await page.locator("[data-panel=effect]").click();
    await page.locator(`[data-choice=movement][value=${kind}]`).click();
  };
  const state = () =>
    page.evaluate(() => {
      const { movement, canvas } = document.querySelector("main .photo");
      const { transform } = getComputedStyle(canvas);
      return { running: movement.running, time: movement.time, transform };
    });
  const runs = (running) =>
    page.waitForFunction(
      (running) => document.querySelector("main .photo")?.movement.running === running,
      running,
    );
  const pixels = () =>
    page.evaluate(() => {
      const { canvas } = document.querySelector("main .photo");
      const { width, height } = canvas;
      const half = Math.floor(height * 0.4);
      const read = (y) => canvas.getContext("2d").getImageData(0, y, width, half).data.join();
      return [read(0), read(half + Math.ceil(height * 0.1))];
    });
  await page.evaluate(() => {
    const canvas = newCanvas(900, 600);
    const context = canvas.getContext("2d");
    for (let index = 0; index < 90; index += 1) {
      context.fillStyle = `hsl(${index * 40} 80% 50%)`;
      context.fillRect(index * 10, 0, 10, 600);
    }
    const image = canvas.toDataURL("image/webp");
    saveAppearance(withPicture(appearance, { image, hues: [1, 2, 3, 4], aspect: 1.5 }));
  });

  await choose("waves");
  // Only the preview moves behind an open window.
  await page.waitForFunction(() => dialog.querySelector(".photo")?.movement.time > 0);
  await page.locator("[data-apply]").click();
  await openToday(page);
  await rendered(page, "main .horizon");
  assert.equal(await page.evaluate(() => appearance.movement), "waves");
  await page.mouse.move(40, 500);
  await runs(true);
  const first = (await state()).time;
  const [top, bottom] = await pixels();
  await page.waitForFunction(
    (first) => document.querySelector("main .photo").movement.time > first + 0.5,
    first,
  );
  const later = await pixels();
  assert.equal(later[0], top, "the subject keeps its shape");
  assert.notEqual(later[1], bottom);

  // Nobody there for a while, and then a movement of the mouse.
  const rest = () =>
    page.evaluate(() => (document.querySelector("main .photo").movement.last -= patience));
  await rest();
  await runs(false);
  const { time } = await state();
  await page.waitForTimeout(150);
  assert.equal((await state()).time, time);
  await page.mouse.move(60, 520);
  await runs(true);
  await page.evaluate(() => addItem());
  await runs(false);
  await page.keyboard.press("Escape");
  await runs(true);

  await choose("drift");
  await page.locator("[data-apply]").click();
  await openToday(page);
  await page.mouse.move(40, 500);
  await runs(true);
  await page.waitForFunction(() => {
    const { canvas } = document.querySelector("main .photo");
    return new DOMMatrix(getComputedStyle(canvas).transform).a > 1;
  });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await rest();
  await runs(false);
  const { transform } = await state();
  await page.waitForTimeout(150);
  assert.equal((await state()).transform, transform);

  // It can be turned off with the other adjustments, or by the system.
  await openAtmosphere(page);
  await page.locator("[data-restore]").click();
  assert.equal(await page.evaluate(() => draft.movement), "none");
  await page.keyboard.press("Escape");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await reload(page);
  await openToday(page);
  await rendered(page, "main .horizon");
  await page.mouse.move(70, 500);
  assert.equal((await state()).running, false);
  assert.equal(await page.evaluate(() => appearance.movement), "drift");
  await openAtmosphere(page);
  assert.equal(await page.locator("[data-choice=movement]").count(), 0);
}

// A band of light crosses only what the picture covers.
async function checkShine(page) {
  const light = await page.evaluate(() => {
    const still = newCanvas(400, 100);
    const source = still.getContext("2d");
    source.fillStyle = "#204060";
    source.fillRect(200, 0, 200, 100);
    const shown = newCanvas(400, 100);
    const context = shown.getContext("2d");
    const at = (time) => {
      drawShine(context, still, time);
      const { data } = context.getImageData(0, 0, 400, 100);
      const pixel = (x) => [...data.slice((50 * 400 + x) * 4, (50 * 400 + x) * 4 + 4)];
      return { empty: pixel(100)[3], red: pixel(300)[0] };
    };
    return Array.from({ length: 46 }, (_, step) => at((step / 50) * shineCycle));
  });
  assert.ok(light.every(({ empty }) => empty === 0));
  const reds = light.map(({ red }) => red);
  assert.ok(Math.max(...reds) > reds[0] + 20, String(reds));
  assert.equal(reds.at(-1), reds[0]);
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

// The picture crosses the page in Panorama and Ritmo, and leaves the text clear even with hard edges.
async function checkOpenHeader(page) {
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [1200, 800];
    canvas.getContext("2d").fillRect(0, 0, 1200, 800);
    return canvas.toDataURL("image/webp");
  });
  for (const layout of ["lago", "mare"]) {
    for (const dissolve of [0, 100]) {
      await page.evaluate(
        ([image, layout, dissolve]) => {
          saveAppearance({ source: "image", image, dissolve });
          location.hash = `${layout}/hoje`;
        },
        [image, layout, dissolve],
      );
      await page.waitForFunction((layout) => concept === layout, layout);
      await rendered(page, "main .photo");
      await painted(page);
      const [text, above, beside] = await page.locator("main .photo").evaluate((photo) => {
        const { canvas } = photo;
        const bounds = canvas.getBoundingClientRect();
        const density = canvas.width / bounds.width;
        const strongest = (left, top, right, bottom) => {
          const [x, y, end, base] = [
            Math.max(0, left - bounds.x),
            Math.max(0, top - bounds.y),
            Math.min(bounds.width, right - bounds.x),
            Math.min(bounds.height, bottom - bounds.y),
          ].map((value) => Math.round(value * density));
          if (end <= x || base <= y) {
            return 0;
          }
          const { data } = canvas.getContext("2d").getImageData(x, y, end - x, base - y);
          return data.reduce(
            (most, value, index) => (index % 4 === 3 ? Math.max(most, value) : most),
            0,
          );
        };
        const lines = [];
        const greeting = photo.parentElement.querySelector(".greeting");
        const nodes = document.createTreeWalker(greeting, NodeFilter.SHOW_TEXT);
        while (nodes.nextNode()) {
          const range = document.createRange();
          range.selectNodeContents(nodes.currentNode);
          lines.push(...range.getClientRects());
        }
        const { x, y } = greeting.getBoundingClientRect();
        return [
          Math.max(...lines.map((line) => strongest(line.left, line.top, line.right, line.bottom))),
          strongest(x, 0, x + 40, y / 4),
          strongest(innerWidth - 40, y, innerWidth, y + 40),
        ];
      });
      assert.ok(text < 26, `${layout} covers its text at ${dissolve}%: ${text}`);
      assert.ok(beside > 200, `${layout} is faint at ${dissolve}%: ${beside}`);
      if (page.viewportSize().width < 760 && !dissolve) {
        assert.ok(above > 60, `${layout} stays beside its text at ${dissolve}%: ${above}`);
      }
    }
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
    "keeps a framing for each layout": checkLayoutFraming,
    "keeps detail only around the focus": checkFocus,
    "opens around the text of Panorama and Ritmo": checkOpenHeader,
  };
  for (const width of [360, 1280]) {
    for (const [name, check] of Object.entries(cases)) {
      it(`${name} at ${width}px`, () =>
        withExamples({ viewport: { width, height: 820 }, reducedMotion: "reduce" }, check));
    }
  }
  for (const width of [384, 1280]) {
    it(`moves the picture while in use at ${width}px`, () =>
      withExamples({ viewport: { width, height: 820 } }, checkMovement));
  }
  it("shines only over the picture", () => withExamples({}, checkShine));
  it("frames the picture with the fingers", () =>
    withExamples(
      {
        deviceScaleFactor: 2,
        viewport: { width: 384, height: 800 },
        hasTouch: true,
        reducedMotion: "reduce",
      },
      checkFingers,
    ));
  it("keeps the framing in a large window", () =>
    withExamples({ reducedMotion: "reduce" }, checkLargeWindow));
});
