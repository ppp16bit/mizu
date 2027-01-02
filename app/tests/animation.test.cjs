const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  backend,
  exampleRecords,
  openAtmosphere,
  openSettings,
  openToday,
  reload,
  squarePicture,
  withPage,
} = require("./support.cjs");

// Two frames, red and blue, and the same file with only the first.
const moving =
  "R0lGODlhGAAQAIEAAMgoKAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAGAAQAAAIIgABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatxoMCAAIfkEAQoAAQAsAAAAABgAEACBKDzIAAAAAAAAAAAACCIAAQgcSLCgwYMIEypcyLChw4cQI0qcSLGixYsYM2rcaDAgADs=";
const single =
  "R0lGODdhGAAQAIEAAMgoKAAAAAAAAAAAACwAAAAAGAAQAEAIIgABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatxoMCAAOw==";

// Frames with transparent parts that go back to what was there, or leave nothing, and rows out of order.
const otherGifs = [
  "R0lGODlhEgANAIIAAAAAADKgAJZQAADIAGR4AAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQNBQAAACwAAAAAEgANAAAIOgABCBxIsKDBgwgRBli4MCFBhg0dCoQYQOJEiBYzatyIcMAAAgQEiBSZ0CPIkSQ7fgyJsuRKlAIMBgQAIfkEDQUAAAAsAAACAA0ACwCCAAAAZHhGllBGMqBGAMhGAAAAAAAAAAAACDUAAQgcSLAgAAEIERoUmFDhwoYCFh5sWHCARYsSLw4IwJEjQY0dPQ4EGbIggZMhA5g8eXJhQAAh+QQNBQAAACwAAAIAEAALAIIAAABkeIyWUIwAyIwyoIwAAAAAAAAAAAAIOQABCBxIUIBBgwQTCjyIUGFBhg4fHowYoGLFiAMtVhzAcYBDjQEIdPyoUSTHiARSphzpUGVKjDADAgA7",
  "R0lGODlhEgANAIIAAAAAADKgAJZQAGR4AADIAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQJBQAAACwAAAAAEgANAAAIQQABCBw4oGDBgQgTAjA4QIBDhwoJSGT4EGJCiQQoVoyIkYDAigI4YlRIsqTJkyhLBli5MiUAli1TwgzgcqbLhAEBACH5BAkFAAAALAAAAAASAA0AggAAAADIRjKgRmR4RpZQAAAAAAAAAAAAAAhDAAEIHEhQ4ICDBwsqNIhwwEKFDR0+JBgRgICLFx8S2LgRY8aFHDt61BjSowCSHCeqBBCgZcuVAl2+hCkzAEyWMlcGBAAh+QQJBQAAACwAAAAAEgANAIEAAABkeIyWUIwAyIwIMAABCBxIsKDBgwgTKlzIsKFDhwEiRmwocSLDigEQCti4EaNGjgIGMAQZciRIkQUDAgA7",
  "R0lGODdhEgANAIIAAABaeGR4AJZQADKgAADIAAAAAAAAAAAAACwAAAAAEgANAAAIOgABCBxIsKBBgQMSJjwIIIBDhwoTEiBg8CHEAQIyZqxoMaHGjQUtBhD4UQDDgiVPqlzJsqXLlzBdBgQAOw==",
];

const gifFile = (base64, size = 0) => {
  const file = Buffer.from(base64, "base64");
  // What comes after the end of a GIF is ignored.
  const buffer = Buffer.concat([file, Buffer.alloc(Math.max(0, size - file.length))]);
  return { name: "fixture.gif", mimeType: "image/gif", buffer };
};

async function chooseInSettings(page, file) {
  await openSettings(page);
  const before = await page.evaluate(() => appearance.image);
  await page.locator("[data-import]").setInputFiles(file);
  await page.waitForFunction((before) => appearance.image !== before, before);
}

const plays = (page, playing = true) =>
  page.waitForFunction((playing) => {
    const photo = document.querySelector("main .photo");
    const layer = photo?.querySelector(".animation");
    const shown = layer ? getComputedStyle(layer).visibility === "visible" : false;
    return photo?.shown && photo.hasAttribute("data-playing") === playing && shown === playing;
  }, playing);

async function playsInToday(page, store) {
  await page.evaluate(() => saveAppearance({ visibility: 80, movement: "waves" }));
  await chooseInSettings(page, gifFile(moving));
  const id = await page.evaluate(() => appearance.animation);
  assert.deepEqual(store.animations, { [id]: [`data:image/gif;base64,${moving}`] });
  await openToday(page);
  await page.mouse.move(40, 500);
  await plays(page);

  // Both frames show, in the place and with the light of the still.
  const { width } = page.viewportSize();
  const clip = { x: width - 90, y: 90, width: 4, height: 4 };
  const seen = new Set();
  for (let tries = 0; seen.size < 2 && tries < 60; tries += 1) {
    const shot = await page.screenshot({ clip });
    const [red, , blue] = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const context = newCanvas(4, 4).getContext("2d");
      context.drawImage(image, 0, 0);
      return [...context.getImageData(1, 1, 1, 1).data];
    }, shot.toString("base64"));
    seen.add(red > blue ? "red" : "blue");
  }
  assert.equal(seen.size, 2);
  const [still, layer] = await page.evaluate(() =>
    ["main .photo > canvas", "main .animation"].map((selector) => {
      const element = document.querySelector(selector);
      const { x, y, width, height } = element.getBoundingClientRect();
      const { filter, maskImage } = getComputedStyle(element);
      return { box: [x, y, width, height].map(Math.round), filter, masked: maskImage !== "none" };
    }),
  );
  assert.deepEqual(layer, { ...still, masked: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // It goes on without the mouse, and waits at the same frame behind a window.
  const runs = (running) =>
    page.waitForFunction(
      (running) => document.querySelector("main .photo").movement.running === running,
      running,
    );
  const frame = () => page.evaluate(() => document.querySelector("main .photo").animated.due);
  const goesOn = async () => {
    const before = await frame();
    await page.waitForFunction(
      (before) => document.querySelector("main .photo").animated.due > before + 300,
      before,
    );
  };
  await page.evaluate(() => (document.querySelector("main .photo").movement.last -= patience));
  await goesOn();
  await page.evaluate(() => addItem());
  await runs(false);
  const waiting = await frame();
  await page.waitForTimeout(250);
  assert.equal(await frame(), waiting);
  await plays(page);
  await page.keyboard.press("Escape");
  await runs(true);

  // After a restart the file comes from the database, which drops the ones without use.
  await reload(page);
  await plays(page);
  assert.deepEqual(store.kept.at(-1), [id]);
  await page.evaluate(() => saveAppearance({ movement: "none" }));
  await plays(page, false);
  // The name this choice had before the videos.
  await page.evaluate(() => saveAppearance({ movement: "gif" }));
  await reload(page);
  assert.equal(await page.evaluate(() => appearance.movement), "loop");
  await plays(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await reload(page);
  await page.mouse.move(70, 500);
  await plays(page, false);
}

// Every effect follows the frames of a GIF and of a video.
async function paintsTheFrames(page) {
  const changes = (settings) =>
    page.evaluate(async (settings) => {
      saveAppearance(settings);
      const seen = new Set();
      for (const end = performance.now() + 4000; seen.size < 2 && performance.now() < end;) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        const layer = document.querySelector("main .photo").animated;
        if (layer?.ready && !layer.canvas.hidden) {
          seen.add(layer.canvas.toDataURL());
        }
      }
      return seen.size;
    }, settings);
  for (const file of [gifFile(otherGifs[1]), await videoFile(page)]) {
    await chooseInSettings(page, file);
    await openToday(page);
    await plays(page);
    for (const effect of ["dither", "ascii", "halftone", "dots", "words"]) {
      assert.equal(await changes({ effect }), 2, `${file.mimeType} ${effect}`);
      await plays(page);
    }
    assert.equal(await changes({ effect: "none", mode: "sumi" }), 2, `${file.mimeType} sumi`);
    await page.evaluate(() => saveAppearance({ mode: "horizon" }));
  }
}

// The subject uncovers the words letter by letter, and never a part of one.
async function showsWholeLetters(page) {
  const shares = await page.evaluate(async () => {
    await document.fonts.load('500 16px "Noto Serif"');
    const [width, height] = [480, 270];
    const film = newCanvas(width, height);
    const drawing = film.getContext("2d");
    drawing.fillStyle = "#182848";
    drawing.fillRect(0, 0, width, height);
    drawing.fillStyle = "#ffe8c0";
    drawing.beginPath();
    drawing.arc(240, 130, 90, 0, 2 * Math.PI);
    drawing.fill();
    const look = { source: "image", theme: "ink", mode: "horizon", effect: "words", grain: 16 };
    const settings = { ...appearance, ...look, strength: 100, hues: [30, 210, 20, 40] };
    const frame = paintedFrame(film, [0, 0, width, height], settings, width, height, 1);
    const painted = newCanvas(width, height).getContext("2d");
    painted.drawImage(frame, 0, 0);
    const seen = painted.getImageData(0, 0, width, height).data;
    const cell = markSize(settings, 1, width);
    const { data } = linesOfWords(pictureWords(), cell, [width, height]);
    const letters = new Map();
    for (let at = 0; at < width * height; at++) {
      const [x, y] = [at % width, Math.floor(at / width)];
      if (data[at * 4] > 220) {
        const key = `${Math.floor(y / (cell * 1.5))} ${x - data[at * 4 + 2]}`;
        const letter = letters.get(key) ?? { all: 0, shown: 0 };
        letter.all += 1;
        letter.shown += seen[at * 4 + 1] > 205 ? 1 : 0;
        letters.set(key, letter);
      }
    }
    return [...letters.values()].filter(({ all }) => all > 12).map(({ all, shown }) => shown / all);
  });
  const whole = shares.filter((share) => share > 0.9).length;
  const hidden = shares.filter((share) => share < 0.1).length;
  assert.ok(whole > 20 && hidden > 20, `${whole} whole and ${hidden} hidden`);
  // The lines in between cross a few of the hidden ones.
  assert.ok(whole + hidden > shares.length * 0.95, `${whole} and ${hidden} of ${shares.length}`);
}

// The graphics card and the still follow the same rules, and a device without one still has effects.
async function paintsLikeTheStill(page) {
  const results = await page.evaluate(async () => {
    await document.fonts.load('700 16px "Source Code Pro"');
    await document.fonts.load('500 16px "Noto Serif"');
    const film = newCanvas(480, 270);
    const drawing = film.getContext("2d");
    const sky = drawing.createLinearGradient(0, 0, 0, 270);
    sky.addColorStop(0, "#182848");
    sky.addColorStop(1, "#a06050");
    drawing.fillStyle = sky;
    drawing.fillRect(0, 0, 480, 270);
    drawing.fillStyle = "#ffe8c0";
    drawing.beginPath();
    drawing.arc(240, 130, 80, 0, 2 * Math.PI);
    drawing.fill();
    // Without the small marks, which can differ by a pixel.
    const seen = (canvas) => sampleCells(canvas, 24, 14).pixels.data;
    const looks = Object.keys(photoEffects).map((effect) => ["horizon", effect]);
    const found = [];
    for (const theme of ["ink", "paper"]) {
      for (const [mode, effect] of [...looks.slice(1), ["sumi", "none"], ["sumi", "dither"]]) {
        const settings = {
          ...appearance,
          source: "image",
          theme,
          mode,
          effect,
          hues: [30, 210, 20, 40],
        };
        const still = newCanvas(480, 270);
        const context = still.getContext("2d");
        context.drawImage(film, 0, 0);
        paintPicture(context, settings, 1);
        texturePicture(context, settings, 1);
        const frame = paintedFrame(film, [0, 0, 480, 270], settings, 480, 270, 1);
        if (!frame) {
          return "no graphics card";
        }
        const [expected, painted] = [seen(still), seen(frame)];
        const away = expected.reduce((sum, value, at) => sum + Math.abs(value - painted[at]), 0);
        found.push([`${theme} ${mode} ${effect}`, away / expected.length]);
      }
    }
    return found;
  });
  assert.equal(results.length, 16);
  for (const [name, difference] of results) {
    assert.ok(difference < 9, `${name} differs by ${difference}`);
  }

  await chooseInSettings(page, gifFile(otherGifs[1]));
  await openToday(page);
  await plays(page);
  const shown = await page.evaluate(async () => {
    framePainter = null;
    saveAppearance({ effect: "dither" });
    const seen = new Set();
    for (const end = performance.now() + 4000; seen.size < 2 && performance.now() < end;) {
      await new Promise((resolve) => setTimeout(resolve, 40));
      seen.add(document.querySelector("main .photo").animated.canvas.toDataURL());
    }
    return seen.size;
  });
  assert.equal(shown, 2);
}

// A slow device skips frames, and the GIF keeps its speed.
async function keepsItsSpeed(page) {
  await chooseInSettings(page, gifFile(moving));
  await openToday(page);
  await plays(page);
  const [drawn, painted] = await page.evaluate(async () => {
    const layer = document.querySelector("main .photo").animated;
    const { paint } = layer;
    let paints = 0;
    layer.paint = () => {
      paint.call(layer);
      paints += 1;
      for (const end = performance.now() + 240; performance.now() < end;);
    };
    saveAppearance({ effect: "dither" });
    await new Promise((resolve) => setTimeout(resolve, 600));
    let draws = 0;
    const { draw } = layer.gif;
    layer.gif.draw = () => {
      draws += 1;
      return draw.call(layer.gif);
    };
    paints = 0;
    await new Promise((resolve) => setTimeout(resolve, 3000));
    return [draws, paints];
  });
  // Ten frames a second.
  assert.ok(Math.abs(drawn - 30) <= 7, `${drawn} frames in 3 s`);
  assert.ok(painted < 15, `${painted} paints`);
}

// A short video with a circle that moves.
async function videoFile(page) {
  const contents = await page.evaluate(async () => {
    const canvas = newCanvas(160, 90);
    const context = canvas.getContext("2d");
    let step = 0;
    const draw = () => {
      step += 1;
      context.fillStyle = "#204070";
      context.fillRect(0, 0, 160, 90);
      context.fillStyle = "#ffe0b0";
      context.beginPath();
      context.arc(80 + 50 * Math.sin(step / 4), 45, 25, 0, 2 * Math.PI);
      context.fill();
    };
    draw();
    const timer = setInterval(draw, 40);
    const recorder = new MediaRecorder(canvas.captureStream(25), { mimeType: "video/webm" });
    const parts = [];
    recorder.ondataavailable = ({ data }) => parts.push(data);
    recorder.start();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const stopped = new Promise((resolve) => (recorder.onstop = resolve));
    recorder.stop();
    await stopped;
    clearInterval(timer);
    return (await dataAddress(new Blob(parts))).split(",")[1];
  });
  const buffer = Buffer.from(contents, "base64");
  return { name: "fixture.webm", mimeType: "video/webm", buffer };
}

async function playsAVideo(page, store) {
  const video = await videoFile(page);
  await chooseInSettings(page, video);
  const { id, aspect, hues } = await page.evaluate(async () => {
    const image = new Image();
    image.src = appearance.image;
    await image.decode();
    const aspect = image.naturalWidth / image.naturalHeight;
    return { id: appearance.animation, aspect, hues: appearance.hues.length };
  });
  assert.ok(Math.abs(aspect - 160 / 90) < 0.02);
  assert.equal(hues, 4);
  assert.match(store.animations[id][0], /^data:video\/webm;base64,/);
  await openToday(page);
  await plays(page);
  await reload(page);
  await plays(page);
  const film = () =>
    page.evaluate(() => {
      const { film } = document.querySelector("main .photo").animated;
      return { muted: film.muted, loop: film.loop, paused: film.paused, time: film.currentTime };
    });
  await page.waitForFunction(
    () => document.querySelector("main .photo").animated.film.currentTime > 0.1,
  );
  const { time, ...state } = await film();
  assert.deepEqual(state, { muted: true, loop: true, paused: false });
  await page.waitForFunction(
    (time) => document.querySelector("main .photo").animated.film.currentTime !== time,
    time,
  );
  await page.evaluate(() => addItem());
  await page.waitForFunction(() => document.querySelector("main .photo").animated.film.paused);
}

// A large file goes in pieces and comes back the same.
async function storesInPieces(page, store) {
  const file = gifFile(moving, 2.5 * 1024 * 1024);
  await chooseInSettings(page, file);
  const id = await page.evaluate(() => appearance.animation);
  assert.equal(store.animations[id].length, 3);
  await reload(page);
  const contents = await page.evaluate(async (id) => {
    const { blob } = await animationFile(id);
    return (await dataAddress(blob)).split(",")[1];
  }, id);
  assert.ok(Buffer.from(contents, "base64").equals(file.buffer));
}

// The engine reads the same frames from the same file.
async function readsTheFrames(page) {
  for (const gif of [moving, single, ...otherGifs]) {
    const result = await page.evaluate(async (contents) => {
      const data = Uint8Array.from(atob(contents), (letter) => letter.charCodeAt(0));
      const decoder = new ImageDecoder({ data, type: "image/gif" });
      await decoder.tracks.ready;
      const count = decoder.tracks.selectedTrack.frameCount;
      const frames = new GifFrames(data.buffer.slice(0));
      const different = [];
      // One more, because it starts again.
      for (let index = 0; index <= count; index += 1) {
        const { image } = await decoder.decode({ frameIndex: index % count });
        const context = newCanvas(image.displayWidth, image.displayHeight).getContext("2d");
        context.drawImage(image, 0, 0);
        frames.draw();
        const [expected, drawn] = [context, frames.context].map(
          (source) => source.getImageData(0, 0, image.displayWidth, image.displayHeight).data,
        );
        if (expected.some((value, at) => Math.abs(value - drawn[at]) > 1)) {
          different.push(index);
        }
      }
      return { same: count === frames.frames.length, different };
    }, gif);
    assert.deepEqual(result, { same: true, different: [] });
  }
  // A file cut short does not stop the app.
  const cut = Buffer.from(moving, "base64").subarray(0, 60).toString("base64");
  await page.evaluate((contents) => {
    const data = Uint8Array.from(atob(contents), (letter) => letter.charCodeAt(0));
    const frames = new GifFrames(data.buffer);
    return frames.frames.length && frames.draw();
  }, cut);
}

async function choosesInTheEditor(page) {
  await openPanelWithPicture(page, await squarePicture(page));
  const options = () =>
    page.locator("[data-choice=movement]").evaluateAll((buttons) => buttons.map((b) => b.value));
  const chosen = () =>
    page.locator("[data-choice=movement][aria-pressed=true]").getAttribute("value");
  assert.deepEqual(await options(), ["none", "drift", "waves", "shine"]);
  await page.locator("[data-choice=movement][value=drift]").click();

  await replace(page, gifFile(moving));
  assert.deepEqual(await options(), ["none", "loop"]);
  assert.equal(await chosen(), "loop");
  await page.waitForFunction(() => dialog.querySelector(".photo")?.hasAttribute("data-playing"));
  await page.locator("[data-choice=movement][value=none]").click();
  await page.waitForFunction(() => !dialog.querySelector(".photo").hasAttribute("data-playing"));
  await page.locator("[data-restore]").click();
  assert.equal(await chosen(), "loop");

  await replace(page, await squarePicture(page));
  assert.equal(await chosen(), "none");
  assert.equal(await page.evaluate(() => draft.animation), "");
}

async function replace(page, file) {
  const before = await page.evaluate(() => draft.image);
  await page.locator("dialog input[type=file]").setInputFiles(file);
  await page.waitForFunction((before) => draft.image !== before, before);
}

async function openPanelWithPicture(page, file) {
  await openAtmosphere(page);
  await page.locator("[value=horizon]").click();
  await replace(page, file);
  await page.locator("[data-panel=effect]").click();
}

async function tellsWhyItIsStill(page, store) {
  const detail = () =>
    page.locator("[data-import]").evaluate((input) => {
      return input.closest(".setting").querySelector("small").textContent;
    });
  const isStill = async () => {
    assert.equal(await page.evaluate(() => appearance.animation), "");
    assert.deepEqual(store.animations, {});
  };
  await chooseInSettings(page, gifFile(single));
  await page.waitForFunction(() => document.body.textContent.includes("Imagem aplicada em Hoje."));
  await isStill();

  await page.evaluate(() => saveAppearance({ image: "", source: "prism" }));
  await chooseInSettings(page, gifFile(moving, 20 * 1024 * 1024 + 1));
  await page.waitForFunction(() => document.body.textContent.includes("passa de 20 MB"));
  assert.equal(await detail(), "Este arquivo passa de 20 MB. A imagem ficou parada.");
  await isStill();

  await page.evaluate(() => saveAppearance({ image: "", source: "prism" }));
  store.failing = "save_animation";
  await openPanelWithPicture(page, gifFile(moving));
  assert.equal(
    await page.locator("dialog .feedback").textContent(),
    "Não foi possível guardar a animação. A imagem ficou parada.",
  );
  await isStill();
  await page.keyboard.press("Escape");

  store.failing = "";
  await openSettings(page);
  const broken = { name: "a.mp4", mimeType: "video/mp4", buffer: Buffer.from("not a video") };
  await page.locator("[data-import]").setInputFiles(broken);
  await page.waitForFunction(() => document.body.textContent.includes("abrir o vídeo"));
  assert.equal(await detail(), "Não foi possível abrir o vídeo. Tente um arquivo MP4 ou WebM.");

  // A file that is gone leaves the still and says so.
  await chooseInSettings(page, gifFile(moving));
  store.animations = {};
  await reload(page);
  await openToday(page);
  await page.locator("#warning:not([hidden])").waitFor();
  assert.equal(
    await page.locator("#warning").textContent(),
    "Não foi possível abrir a animação. A imagem ficou parada.",
  );
  await plays(page, false);
}

// What another device changes does not stop the file here, even when its app does not know about it.
async function keepsMoving(page) {
  await chooseInSettings(page, gifFile(moving));
  const [before, sent, after, replaced] = await page.evaluate(() => {
    const owner = lookOwner(concept);
    const stored = () => JSON.parse(localStorage.getItem(`mizu.appearance.${owner}`));
    const look = JSON.parse(sharedLook());
    const arrive = (changes, moment) => {
      Object.assign(look.parts[owner].value, changes);
      look.parts[owner].moment = `${String(Date.now() + moment).padStart(15, "0")}-00000000`;
      takeLook(JSON.stringify(look));
      return stored();
    };
    const sent = look.parts[owner].value;
    delete look.parts[owner].value.animation;
    const first = [stored(), { ...sent }];
    const image = newCanvas(8, 8).toDataURL("image/webp");
    return [...first, arrive({ brightness: 70 }, 5000), arrive({ image }, 9000)];
  });
  assert.match(before.animation, /^[0-9a-f]{32}$/);
  assert.equal(sent.movement, "loop");
  assert.deepEqual([after.animation, after.brightness], [before.animation, 70]);
  assert.ok(!replaced.animation);
}

// The look comes first, and the file some time later.
async function arrivesFromAnotherDevice(page, store) {
  await chooseInSettings(page, gifFile(moving));
  await page.locator("[data-action=sync]").click();
  await page.waitForFunction(() => syncReport);
  await page.waitForFunction(() => lookSent && !meeting);
  const { animations: files, look } = store;
  const [id] = Object.keys(files);
  assert.ok(look.includes(id));
  // An older app took this same change without the file.
  await page.evaluate(() => {
    const key = `mizu.appearance.${lookOwner(concept)}`;
    const stored = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify({ ...stored, animation: "", zoom: 140 }));
  });
  store.animations = {};
  store.report.waiting = 1;
  await reload(page);
  const taken = await page.evaluate((look) => [takeLook(look), takeLook(look)], look);
  assert.deepEqual(taken, [true, false]);
  await reload(page);
  assert.deepEqual(await page.evaluate(() => [appearance.animation, appearance.zoom]), [id, 140]);
  await openToday(page);
  await plays(page, false);
  await page.waitForFunction(() => document.querySelector("main .photo").animated.missing);
  assert.ok(await page.locator("#warning").isHidden());
  store.animations = files;
  await page.evaluate(() => meetDevices());
  await plays(page);
}

describe("animated pictures", { concurrency: 2 }, () => {
  const cases = {
    "plays the frames in Hoje while in use": playsInToday,
    "plays a video in Hoje": playsAVideo,
    "paints the effects over the frames": paintsTheFrames,
    "offers the frames in the editor": choosesInTheEditor,
    "tells why a file does not move": tellsWhyItIsStill,
    "keeps moving after a change from another device": keepsMoving,
    "moves once the file arrives from another device": arrivesFromAnotherDevice,
  };
  for (const width of [384, 1280]) {
    for (const [name, check] of Object.entries(cases)) {
      it(`${name} at ${width}px`, () => {
        const store = backend(exampleRecords());
        return withPage({ store, viewport: { width, height: 820 } }, (page) => check(page, store));
      });
    }
  }
  const alone = {
    "stores a large file in pieces": storesInPieces,
    "reads the frames like the engine": readsTheFrames,
    "paints like the still": paintsLikeTheStill,
    "shows whole letters": showsWholeLetters,
    "keeps the speed of a GIF on a slow device": keepsItsSpeed,
  };
  for (const [name, check] of Object.entries(alone)) {
    it(name, () => {
      const store = backend(exampleRecords());
      return withPage({ store }, (page) => check(page, store));
    });
  }
});
