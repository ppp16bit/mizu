const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  go,
  openAtmosphere,
  openSettings,
  openToday,
  reload,
  squarePicture,
  withExamples,
} = require("./support.cjs");

const backdrop = (page, selector) =>
  page.locator(selector).evaluate((element) => getComputedStyle(element).backdropFilter);

async function checkGlass(page) {
  await go(page);
  for (const selector of ["nav", ".settings-link"]) {
    // Read at once, because a change of size gives the element another filter.
    const maps = await page.locator(selector).evaluate((element) => {
      const id = getComputedStyle(element).backdropFilter.match(/#(lens-[\w-]+)/)?.[1];
      return id && document.querySelectorAll(`#${id} feDisplacementMap`).length;
    });
    assert.equal(maps, 3, `${selector} should refract its backdrop`);
  }
  // The map bends light at the rim and leaves the flat center alone.
  const [rim, center] = await page.evaluate(async () => {
    const image = new Image();
    image.src = lensMap(120, 60, 30, 20, 40).image;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 120;
    canvas.height = 60;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    return [2, 60].map((x) => context.getImageData(x, 30, 1, 1).data[0]);
  });
  assert.ok(rim > 180);
  assert.equal(center, 128);

  await page.locator(".settings-link").click();
  const chooseGlass = async (kind) => {
    await openAtmosphere(page);
    await page.locator("[data-panel=extras]").click();
    await page.locator(`[data-choice=glass][value=${kind}]`).click();
    await page.locator("[data-apply]").click();
  };
  await chooseGlass("opaque");
  assert.equal(await backdrop(page, "nav"), "none");
  await chooseGlass("frosted");
  assert.match(await backdrop(page, "nav"), /^blur/);
  await chooseGlass("liquid");
  await page.locator('nav a[href$="/hoje"]').click();
}

// Ajustes opens to the right of the current screen, and the same button returns to it.
async function checkSettings(page, reduced) {
  await go(page, "#lago/agenda");
  assert.equal(await page.locator('nav a[href$="/ajustes"]').count(), 0);
  // With a mouse each list has its own add button, so there is none over the page.
  assert.equal(await page.locator(".create").isVisible(), false);
  const follow = () =>
    page.evaluate(async () => {
      document.querySelector(".settings-link").click();
      await new Promise((resolve) => addEventListener("hashchange", resolve, { once: true }));
      const [main] = document.querySelector("#main").getAnimations();
      const lines = document.querySelector(".settings-link").getAnimations({ subtree: true });
      return [main ? main.effect.getKeyframes()[0].transform : "", lines.length > 0];
    });
  assert.deepEqual(await follow(), reduced ? ["", false] : ["translateX(72px)", true]);
  await page.waitForFunction(() => !document.querySelector(".leaving"));
  assert.equal(await page.locator("h1").innerText(), "Ajustes");
  assert.equal(await page.locator(".settings-link").getAttribute("href"), "#lago/agenda");
  assert.deepEqual(await follow(), reduced ? ["", false] : ["translateX(-72px)", true]);
  await page.waitForFunction(() => !document.querySelector(".leaving"));
  assert.equal(await page.locator("main").count(), 1);
}

// The options button stays put like the dock, and Ajustes switches between the modes.
async function checkModes(page) {
  // Short enough for the dashboard to scroll at every width.
  await page.setViewportSize({ ...page.viewportSize(), height: 600 });
  await go(page);
  const tops = () =>
    page.evaluate(() =>
      [".settings-link", "nav"].map(
        (name) => document.querySelector(name).getBoundingClientRect().y,
      ),
    );
  const before = await tops();
  await page.evaluate(() => scrollTo(0, 150));
  assert.ok((await page.evaluate(() => scrollY)) > 100);
  assert.deepEqual(await tops(), before);
  await openSettings(page);
  assert.deepEqual(await page.locator(".mode-choice strong").allInnerTexts(), [
    "Panorama",
    "Ritmo",
    "Diário",
  ]);
  await page.locator("[data-action=choose-mare]").click();
  await page.locator('.mode-choice[aria-pressed="true"]', { hasText: "Ritmo" }).waitFor();
  assert.equal(new URL(page.url()).hash, "#mare/ajustes");
  await page.locator(".settings-link").click();
  await page.locator(".pond").waitFor();
}

// On phones the add button floats above the middle of the dock, and the page ends above it.
async function checkTouchDock(page) {
  const place = await page.evaluate(() => {
    scrollTo(0, document.body.scrollHeight);
    const add = document.querySelector(".create").getBoundingClientRect();
    const dock = document.querySelector("nav").getBoundingClientRect();
    const last = document.querySelector("main > div:last-child").getBoundingClientRect();
    return {
      center: add.x + add.width / 2 - innerWidth / 2,
      gap: dock.top - add.bottom,
      free: add.top - last.bottom,
    };
  });
  assert.ok(Math.abs(place.center) < 1);
  assert.ok(place.gap > 8 && place.gap < 20, `${place.gap} px above the dock`);
  assert.ok(place.free > 0, "It covers nothing at the end of the page");
  await page.locator(".create").tap();
  await page.locator("dialog [data-action=add-task]").waitFor();
}

async function checkIcons(page) {
  for (const screen of ["hoje", "agenda", "progresso", "ajustes"]) {
    await go(page, `#lago/${screen}`);
    await page.evaluate(() => addItem());
    assert.doesNotMatch(await page.locator("body").innerHTML(), />\s*undefined\s*</);
    await page.keyboard.press("Escape");
  }
}

async function checkMotion(page, reduced) {
  await go(page);
  const running = await page.evaluate(() => {
    document.querySelector("#quick-3").click();
    document.querySelector("#quick-3").click();
    return {
      check: document.querySelector("#quick-3").getAnimations({ subtree: true }).length,
      entrance: document.querySelector("main").classList.contains("enter"),
    };
  });
  assert.equal(running.check > 0, !reduced);
  assert.equal(running.entrance, false);

  const glide = await page.evaluate(async () => {
    document.querySelector('nav a[href$="/progresso"]').click();
    await new Promise((resolve) => addEventListener("hashchange", resolve, { once: true }));
    return document.querySelector("nav").getAnimations({ subtree: true }).length;
  });
  assert.equal(glide > 0, !reduced);

  const days = await page.evaluate(() => {
    document.querySelector("[data-action=fourteen]").click();
    return document.querySelector(".bars").getAnimations({ subtree: true }).length;
  });
  assert.equal(days >= 14, !reduced);
}

// The dock answers to the screen and to what is marked, and the options stay still between screens.
async function checkSymbols(page, reduced) {
  await go(page, "#lago/hoje");
  const moving = () =>
    page.evaluate(() => {
      const count = (selector) =>
        document.querySelector(selector).getAnimations({ subtree: true }).length;
      const symbols = [...document.querySelectorAll("nav a")].filter(
        (link) => link.querySelector("svg").getAnimations({ subtree: true }).length,
      );
      return { options: count(".settings-link"), symbols: symbols.map((link) => link.hash) };
    });
  const visit = async (screen) => {
    await page.evaluate(async (name) => {
      document.querySelector(`nav a[href$="/${name}"]`).click();
      await new Promise((resolve) => addEventListener("hashchange", resolve, { once: true }));
    }, screen);
    return moving();
  };
  for (const screen of ["agenda", "progresso", "hoje"]) {
    const symbols = reduced ? [] : [`#lago/${screen}`];
    assert.deepEqual(await visit(screen), { options: 0, symbols }, screen);
  }
  await page.waitForTimeout(900);

  const press = (selector) =>
    page.evaluate((name) => {
      document.querySelector(name).click();
      const control = document.querySelector(name);
      return {
        done: control.ariaChecked === "true",
        drops: control.querySelectorAll(".splash").length,
        moving: control.getAnimations({ subtree: true }).length > 0,
      };
    }, selector);
  const task = "main .task:not(.done) [data-mark]";
  const mark = await page.locator(task).first().getAttribute("data-mark");
  const drops = reduced ? 0 : 7;
  assert.deepEqual(await press(`[data-mark="${mark}"]`), { done: true, drops, moving: !reduced });
  assert.deepEqual((await moving()).symbols, reduced ? [] : ["#lago/progresso"]);
  await page.waitForFunction(() => !document.querySelector(".splash"));
  await page.waitForTimeout(500);
  assert.deepEqual(await press(`[data-mark="${mark}"]`), {
    done: false,
    drops: 0,
    moving: !reduced,
  });
  assert.deepEqual((await moving()).symbols, []);
}

// Every symbol of the library has a movement of its own in each style, and rests as it was before.
async function checkGestures(page) {
  await go(page, "#lago/hoje");
  const result = await page.evaluate(async () => {
    const names = Object.keys(iconNames);
    const seen = names.map((name) => JSON.stringify(gestures[name]));
    const still = [];
    const changed = [];
    const board = document.createElement("div");
    document.body.append(board);
    for (const style of Object.keys(iconStyles)) {
      board.innerHTML = names.map((symbol) => activityIcon({ symbol }, style)).join("");
      for (const symbol of board.children) {
        const drawing = symbol.querySelector("svg");
        const before = drawing.innerHTML.trim();
        playGesture(symbol);
        const parts = drawing.getAnimations({ subtree: true });
        // A shape the browser cannot read would leave the part at rest.
        if (!parts.length || parts.some(({ effect }) => effect.getKeyframes().length < 2)) {
          still.push(`${symbol.dataset.gesture} ${style}`);
        }
        parts.forEach((part) => part.finish());
        await Promise.all(parts.map(({ finished }) => finished));
        await Promise.resolve();
        if (drawing.innerHTML.trim() !== before) {
          changed.push(`${symbol.dataset.gesture} ${style}`);
        }
      }
    }
    board.remove();
    return {
      missing: names.filter((name) => !gestures[name]),
      extra: Object.keys(gestures).filter((name) => !iconNames[name]),
      repeated: names.filter((name, index) => seen.indexOf(seen[index]) !== index),
      still,
      changed,
    };
  });
  assert.deepEqual(result, { missing: [], extra: [], repeated: [], still: [], changed: [] });

  const moving = (selector) =>
    page.locator(selector).evaluate((symbol) => symbol.getAnimations({ subtree: true }).length > 0);
  await page.evaluate(() => {
    habits[3].symbol = "barbell";
    habits[3].logs[today] = 0;
    render();
    document.querySelector("#quick-3").click();
  });
  assert.equal(await moving('.habit [data-gesture="barbell"]'), true);
  await page.evaluate(() => chooseSymbol({ tone: 0, symbol: "drop" }, () => {}));
  assert.equal(await moving(".selected-symbol .activity-icon"), false);
  await page.locator('#picker [data-symbol="book-open"]').click();
  assert.equal(await moving('.selected-symbol [data-gesture="book-open"]'), true);
}

// Marks belong to one record of one day, so another day with the same names celebrates nothing.
async function checkOtherDay(page) {
  await go(page, "#lago/agenda");
  const drops = await page.evaluate(() => {
    const habit = habits.find(({ unit }) => unit === "once");
    const yesterday = shift(today, -1);
    Object.assign(habit.logs, { [yesterday]: 1, [today]: 0 });
    selectedDay = today;
    setAgendaMode("day");
    selectDay(yesterday, "day");
    return document.querySelectorAll(".splash").length;
  });
  assert.equal(drops, 0);
  assert.ok(await page.locator('.habit-row.done [aria-checked="true"]').count());
}

// A narrow window on a computer is not a phone.
async function checkNarrowWindow(page) {
  await go(page);
  const read = () =>
    page.evaluate(() => {
      const dock = document.querySelector("nav").getBoundingClientRect();
      const links = [...document.querySelectorAll("nav a")];
      return {
        row: links.every((link) => getComputedStyle(link).flexDirection === "row"),
        inside: dock.x >= 8 && dock.right <= innerWidth - 8,
      };
    });
  for (const width of [440, 600, 760]) {
    await page.setViewportSize({ width, height: 820 });
    assert.deepEqual(await read(), { row: true, inside: true }, `${width}px`);
  }
  await page.setViewportSize({ width: 360, height: 820 });
  assert.deepEqual(await read(), { row: false, inside: true });
}

async function checkIconList(page) {
  await page.evaluate(() => habitLibrary());
  const offsets = await page.locator(".icon-list .activity-icon").evaluateAll((tiles) =>
    tiles.map((tile) => {
      const outer = tile.getBoundingClientRect();
      const inner = tile.querySelector("svg").getBoundingClientRect();
      return Math.abs(outer.x + outer.width / 2 - inner.x - inner.width / 2);
    }),
  );
  assert.ok(offsets.length > 3 && offsets.every((offset) => offset < 1));
}

// The sharp and blurred layers share one turning focus, which survives every render.
async function checkPrismLight(page) {
  await go(page);
  const angle = () =>
    page.locator("main .veil.sharp").evaluate((layer) => {
      const turn = layer.getAnimations().find(({ animationName }) => animationName === "turn");
      return turn.effect.getComputedTiming().progress * 360;
    });
  assert.equal(await page.locator("main .veil").count(), 3);
  const [before, after] = [await angle(), await page.evaluate(() => render()).then(() => angle())];
  const moved = (after - before + 360) % 360;
  assert.ok(moved < 20, `Logging should not restart the light, but it jumped ${moved} degrees`);

  await openAtmosphere(page);
  await page.locator("[name=glow]").press("Home");
  await page.locator("[data-motion]").click();
  await page.locator("[data-apply]").click();
  await reload(page);
  assert.equal(await page.locator("main .prism-haze").count(), 0);
  assert.equal(await page.locator("main .prism.drift").count(), 0);
}

async function checkRestingLight(page) {
  const state = () =>
    page.locator("main .veil.sharp").evaluate((layer) => {
      const turn = layer.getAnimations().find(({ animationName }) => animationName === "turn");
      return { play: turn.playState, progress: turn.effect.getComputedTiming().progress };
    });
  const focus = (focused) =>
    page.evaluate((value) => {
      document.hasFocus = () => value;
      window.dispatchEvent(new Event(value ? "focus" : "blur"));
    }, focused);
  await focus(false);
  const resting = await state();
  assert.equal(resting.play, "paused");
  await page.waitForTimeout(1500);
  // A change made while resting, such as midnight, must not jump the light either.
  await page.evaluate(() => render());
  await focus(true);
  await page.evaluate(() => render());
  const resumed = await state();
  assert.equal(resumed.play, "running");
  const moved = (resumed.progress - resting.progress + 1) % 1;
  assert.ok(moved < 0.05, `The light should resume where it stopped, but it moved ${moved}`);
}

async function checkFraming(page) {
  await go(page);
  await openAtmosphere(page);
  await page.locator("[value=horizon]").click();
  await page.locator("dialog input[type=file]").setInputFiles(await squarePicture(page));
  await page.waitForFunction(() => document.querySelector(".stage .horizon")?.travel);
  const value = async (name) => Number(await page.inputValue(`[name=${name}]`));
  const bounds = await page.locator(".atmosphere-preview").boundingBox();
  const x = bounds.x + bounds.width * 0.6;
  const y = bounds.y + bounds.height * 0.5;
  const before = await value("y");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 25, { steps: 4 });
  await page.mouse.up();
  assert.ok((await value("y")) < before, "The picture follows the pointer");
  await page.mouse.wheel(0, -100);
  await page.waitForFunction(() => document.querySelector("[name=zoom]").value > 109);
  await page.locator("[data-apply]").click();
  await openToday(page);
  await page.waitForFunction(() => document.querySelector("main .horizon")?.travel);
  const layout = await page.locator("main .horizon").evaluate((photo) => {
    const { top, right } = photo.getBoundingClientRect();
    const root = document.documentElement;
    return { top: top + scrollY, right, viewport: root.clientWidth, scroll: root.scrollWidth };
  });
  assert.ok(Math.abs(layout.top) < 1 && Math.abs(layout.right - layout.viewport) < 1);
  assert.equal(layout.scroll, layout.viewport);
}

// Closing Ajustes slides Hoje in. The picture must not measure the moving screen.
async function checkPhotoPlace(page) {
  await openAtmosphere(page);
  await page.locator("[value=horizon]").click();
  await page.locator("dialog input[type=file]").setInputFiles(await squarePicture(page));
  await page.locator("[data-apply]").click();
  await openToday(page);
  const [slid, settled] = await page.evaluate(async () => {
    const photo = document.querySelector("main .photo");
    const before = photo.style.cssText;
    photo.painted = "";
    photo.paint();
    return [before, photo.style.cssText];
  });
  assert.equal(slid, settled);
  // The same photo returns already painted, so nothing heavy runs during the next slide.
  await page.evaluate(() => (window.firstPhoto = document.querySelector("main .photo")));
  await openSettings(page);
  await openToday(page);
  assert.ok(await page.evaluate(() => document.querySelector("main .photo") === firstPhoto));
  // WebKit on Linux leaves a returning canvas blank until something is drawn on it.
  await page.evaluate(() => {
    const { fillRect } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillRect = function (...area) {
      if (this.canvas === firstPhoto.canvas) {
        window.redrawn = firstPhoto.isConnected;
      }
      return fillRect.apply(this, area);
    };
  });
  for (const screen of ["agenda", "progresso"]) {
    await page.locator(`nav a[href$="/${screen}"]`).click();
    await page.locator(`#app[data-screen$="/${screen}"]`).waitFor();
    await page.evaluate(() => (window.redrawn = false));
    await openToday(page);
    assert.ok(await page.evaluate(() => redrawn), `The photo is shown again after ${screen}`);
  }
  const layers = await page.evaluate(() =>
    ["#particles", "main .photo"].map((name) =>
      Number(getComputedStyle(document.querySelector(name)).zIndex),
    ),
  );
  assert.ok(layers[0] < layers[1], "Particles stay behind the picture");
}

async function checkDock(page) {
  const { center, gap } = await page.evaluate(() => {
    const dock = document.querySelector("nav").getBoundingClientRect();
    return { center: dock.x + dock.width / 2 - innerWidth / 2, gap: innerHeight - dock.bottom };
  });
  assert.ok(Math.abs(center) < 1);
  assert.ok(gap > 8 && gap < 30, "The dock rests at the bottom");
}

// The drawings keep their height, so the cards never depend on a stale one.
async function checkModeCards(page) {
  await openSettings(page);
  const { width } = page.viewportSize();
  for (const size of [width - 40, width + 60]) {
    await page.setViewportSize({ width: size, height: 820 });
    const inside = await page.locator(".mode-choice").evaluateAll((cards) =>
      cards.every((card) => {
        const outer = card.getBoundingClientRect();
        return [...card.children].every((child) => {
          const box = child.getBoundingClientRect();
          return box.top >= outer.top && box.bottom <= outer.bottom;
        });
      }),
    );
    assert.ok(inside);
  }
}

async function checkParticles(page) {
  const hidden = () => page.locator("#particles").evaluate((canvas) => canvas.hidden);
  assert.equal(await hidden(), false);
  await page.mouse.move(600, 700);
  // The cursor pushes a particle beside it away. The same one ignores a distant cursor.
  const [near, far] = await page.evaluate(() => {
    const push = (x) => {
      Object.assign(breeze, { x, y: 400, pushX: 0, pushY: 0 });
      const flake = { x: 220, y: 400, speedX: 0, speedY: 0, depth: 0.5, phase: 0 };
      moveFlake(flake, 1, 0);
      return flake.x - 220;
    };
    return [push(200), push(700)];
  });
  assert.ok(near > 0.1);
  assert.equal(far, 0);
  // Without the mouse, the drawing loop ends by itself.
  await page.evaluate(() => (breeze.at = performance.now() - patience));
  await page.waitForFunction(() => flakeFrame === 0);
  // Even at rest they follow the page: what was drawn moves up as much as the page did.
  const moved = await page.evaluate(async () => {
    document.body.style.minHeight = "3000px";
    Object.assign(breeze, { x: -reach, y: -reach });
    drawFlakes();
    const { width, height } = sky;
    const drawn = (y, size) => sky.getContext("2d").getImageData(0, y, width, size).data;
    const scroll = async (y) => {
      const done = new Promise((resolve) => addEventListener("scroll", resolve, { once: true }));
      scrollTo({ top: y, behavior: "instant" });
      await done;
    };
    const same = (before, after) => before.every((value, index) => value === after[index]);
    const start = drawn(0, height);
    const below = drawn(250, height - 250);
    await scroll(250);
    const followed = same(below, drawn(0, height - 250));
    const changed = !same(start, drawn(0, height));
    await scroll(0);
    const returned = same(start, drawn(0, height));
    document.body.style.minHeight = "";
    return { followed, changed, returned, painted: start.some(Boolean) };
  });
  assert.deepEqual(moved, { followed: true, changed: true, returned: true, painted: true });
  for (const screen of ["agenda", "progresso", "ajustes"]) {
    await go(page, `#lago/${screen}`);
    assert.equal(await hidden(), true, `${screen} has no particles`);
  }
  await go(page, "#lago/hoje");
  assert.equal(await hidden(), false);
  await openAtmosphere(page);
  await page.locator("[data-panel=extras]").click();
  const preview = page.locator(".stage .particles");
  assert.equal(await preview.isVisible(), true);
  await page.locator("[data-choice=particles][value=none]").click();
  assert.equal(await preview.isVisible(), false);
  // Every background offers the extras, and the open panel stays when it changes.
  await page.locator("[data-choice=background][value=horizon]").click();
  assert.equal(await page.locator("[data-panel=extras]").getAttribute("aria-pressed"), "true");
  await page.locator("[data-choice=background][value=prism]").click();
  await page.locator("[data-apply]").click();
  await reload(page);
  assert.equal(await page.evaluate(() => appearance.particles), "none");
  await go(page, "#lago/hoje");
  assert.equal(await hidden(), true);
}

// A finger parts them where it lands, and nothing stays pushed when it leaves.
async function checkTouchedParticles(page) {
  assert.equal(await page.locator("#particles").isVisible(), true);
  await page.evaluate(() => (breeze.at = performance.now() - patience));
  await page.waitForFunction(() => flakeFrame === 0);
  const [landed, left] = await page.evaluate(() => {
    const touch = (type, x, y) =>
      document
        .querySelector("#main")
        .dispatchEvent(
          new PointerEvent(type, { clientX: x, clientY: y, pointerType: "touch", bubbles: true }),
        );
    touch("pointerdown", 180, 500);
    const landed = { ...breeze, moving: flakeFrame !== 0 };
    document.documentElement.dispatchEvent(new PointerEvent("pointerleave"));
    return [landed, { ...breeze }];
  });
  assert.deepEqual([landed.x, landed.y, landed.pushX, landed.pushY], [180, 500, 0, 0]);
  assert.equal(landed.moving, true, "A touch wakes them");
  assert.ok(left.x < 0 && left.y < 0);
  // The keyboard takes half of the window and gives it back.
  const places = () => page.evaluate(() => flakes.map(({ phase }) => phase));
  const before = await places();
  await page.setViewportSize({ width: 360, height: 420 });
  await page.waitForFunction(() => innerHeight === 420);
  await page.setViewportSize({ width: 360, height: 820 });
  await page.waitForFunction(() => innerHeight === 820);
  assert.deepEqual(await places(), before);
}

// With reduced motion there is nothing to choose.
async function checkCalmParticles(page) {
  assert.equal(await page.locator("#particles").isVisible(), false);
  await openAtmosphere(page);
  await page.locator("[data-panel=extras]").click();
  assert.equal(await page.locator("[data-choice=particles]").count(), 0);
  assert.equal(await page.locator("[data-choice=glass]").count(), 3);
}

describe("glass and motion", { concurrency: 2 }, () => {
  it("waits for the first screen when the window gains focus early", () =>
    withExamples(
      {
        prepare: (page) =>
          page.addInitScript(() => {
            document.addEventListener("readystatechange", () => {
              const last = document.querySelector('script[src$="effects/particles.js"]');
              last?.addEventListener("load", () => window.dispatchEvent(new Event("focus")));
            });
          }),
      },
      async (page) => assert.equal(await page.locator("#particles").isVisible(), true),
    ));
  it("parts the particles around a finger", () =>
    withExamples(
      { viewport: { width: 360, height: 820 }, hasTouch: true, isMobile: true },
      checkTouchedParticles,
    ));
  it("has no particles with reduced motion", () =>
    withExamples({ reducedMotion: "reduce" }, checkCalmParticles));
  for (const width of [360, 1280]) {
    const run = (name, check, options = {}) =>
      it(`${name} at ${width}px`, () =>
        withExamples({ viewport: { width, height: 820 }, ...options }, check));
    run("refracts the backdrop and turns opaque", checkGlass);
    run("switches layouts in Ajustes", checkModes);
    run("draws every icon", checkIcons);
    run("centers the icon list", checkIconList);
    run("turns the light without restarting it", checkPrismLight);
    run("rests the light with the window", checkRestingLight);
    run("frames a picture on the preview", checkFraming);
    run("places the picture while Hoje slides in", checkPhotoPlace);
    run("keeps the layout drawings inside their cards", checkModeCards);
    run("keeps the dock at the bottom", checkDock);
    run("moves particles around the cursor", checkParticles);
    for (const reduced of [false, true]) {
      const options = reduced ? { reducedMotion: "reduce" } : {};
      const suffix = reduced ? " with reduced motion" : "";
      run(`animates changes${suffix}`, (page) => checkMotion(page, reduced), options);
      run(`moves the symbols${suffix}`, (page) => checkSymbols(page, reduced), options);
      run(`slides to Ajustes${suffix}`, (page) => checkSettings(page, reduced), options);
    }
  }

  it("adds from the dock on phones", () =>
    withExamples(
      { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true },
      checkTouchDock,
    ));
  it("moves each symbol in its own way", () => withExamples({}, checkGestures));
  it("celebrates nothing when only the day changes", () => withExamples({}, checkOtherDay));
  it("keeps the desktop dock in a narrow window", () => withExamples({}, checkNarrowWindow));
  it("keeps an ordinary blur in engines that cannot refract", () =>
    withExamples({ userAgent: "Mozilla/5.0 Gecko/20100101 Firefox/150.0" }, async (page) => {
      assert.match(await backdrop(page, "nav"), /^blur/);
    }));

  // WebKit on Linux does not know this query. That must not count as asking for less transparency.
  it("keeps the glass without the transparency query and drops it on request", async () => {
    const answer = (reduced) => (page) =>
      page.addInitScript((matches) => {
        const original = window.matchMedia;
        window.matchMedia = (query) =>
          query.includes("transparency")
            ? { matches, addEventListener() {} }
            : original.call(window, query);
      }, reduced);
    await withExamples({ prepare: answer(false) }, async (page) => {
      assert.notEqual(await backdrop(page, "nav"), "none");
    });
    await withExamples({ prepare: answer(true) }, async (page) => {
      assert.equal(await backdrop(page, "nav"), "none");
    });
  });
});
