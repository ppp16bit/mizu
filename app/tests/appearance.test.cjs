const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  choose,
  go,
  openAtmosphere,
  openSettings,
  openToday,
  pngFile,
  reload,
  withExamples,
} = require("./support.cjs");

async function imageFixture(page, color) {
  const pixels = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 3000;
    canvas.height = 300;
    const context = canvas.getContext("2d");
    context.fillStyle = fill;
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL().split(",")[1];
  }, color);
  return pngFile(pixels);
}

async function checkPrismGeometry(page, count) {
  const layer = page.locator("main .prism");
  const bounds = await layer.boundingBox();
  const discs = await layer.locator(".prism-disc").evaluateAll((elements) =>
    elements.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2, radius: width / 2, height };
    }),
  );
  assert.equal(discs.length, count);
  for (const disc of discs) {
    // The turned light layers leave sub-pixel rounding in the measured bounds.
    assert.ok(Math.abs(disc.radius * 2 - disc.height) < 0.01);
    assert.ok(disc.x - disc.radius >= bounds.x && disc.x + disc.radius <= bounds.x + bounds.width);
    assert.ok(disc.y - disc.radius >= bounds.y && disc.y + disc.radius <= bounds.y + bounds.height);
    assert.ok(
      discs.some((other) => {
        const distance = Math.hypot(disc.x - other.x, disc.y - other.y);
        return (
          distance > Math.abs(disc.radius - other.radius) && distance < disc.radius + other.radius
        );
      }),
      "Each disc should partially overlap another disc",
    );
  }
}

async function exerciseAppearance(page) {
  const click = (selector) => page.locator(selector).click();
  const apply = () => click("[data-apply]");
  const open = () => openAtmosphere(page);
  const file = page.locator("dialog input[type=file]");
  const shapes = page.locator("#app .prism-disc");
  const preview = page.locator(".atmosphere-preview .prism-disc");
  const hue = () => page.evaluate(() => document.body.style.getPropertyValue("--tint-0"));
  const initial = await hue();

  await checkPrismGeometry(page, 3);
  await open();
  await click('[value="Duna"]');
  await page.locator("[name=count]").press("Home");
  assert.equal(await preview.count(), 2);
  await page.locator("[name=count]").press("End");
  assert.equal(await preview.count(), 4);
  assert.equal(await page.evaluate(() => appearance.count), 3);
  await page.selectOption("[name=distribution]", "islands");
  await click("[data-motion]");
  await apply();
  await openToday(page);
  await reload(page);
  await checkPrismGeometry(page, 4);
  assert.notEqual(await hue(), initial);
  assert.equal(await shapes.first().evaluate((el) => getComputedStyle(el).animationName), "none");

  await open();
  await click("[value=horizon]");
  await file.setInputFiles({
    name: "broken.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("invalid"),
  });
  await page.waitForSelector("dialog .parameters:not([inert])");
  assert.match(await page.innerText(".feedback"), /Não foi possível/);
  await file.setInputFiles(await imageFixture(page, "#ff3355"));
  await page.locator(".stage .horizon").waitFor();
  await apply();
  await reload(page);
  const colored = await hue();
  assert.equal(await page.locator("main .photo").count(), 0);
  await openToday(page);
  assert.match(colored, /^hsl\(345 /);
  const width = await page.locator("main .photo img").evaluate(async (image) => {
    await image.decode();
    return image.naturalWidth;
  });
  assert.equal(width, 2400);
  await openSettings(page);
  await click("[data-action=ink]");
  assert.equal((await hue()).split(" ")[0], colored.split(" ")[0]);

  await open();
  await click("[value=essence]");
  await apply();
  await reload(page);
  assert.equal(await page.locator(".photo").count(), 0);
  await open();
  await file.setInputFiles(await imageFixture(page, "#cccccc"));
  await page.getByText(/Paleta neutra/).waitFor();
  assert.match(await hue(), / 0% /);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".editor") === null);
  assert.doesNotMatch(await hue(), / 0% /);
  await open();
  await click("[data-remove]");
  await apply();
  await openToday(page);
  await reload(page);
  assert.equal(await shapes.count(), 4);
  await open();
  assert.equal(await page.inputValue("[name=distribution]"), "islands");
  assert.equal(await page.locator('[value="Duna"]').getAttribute("aria-pressed"), "true");
  await page.keyboard.press("Escape");
  assert.equal(
    await page.evaluate(() => Object.values(localStorage).some((v) => v.includes("data:image"))),
    false,
  );
}

async function exerciseIcons(page) {
  await page.locator('nav a[href$="/hoje"]').click();
  const open = page.locator('[data-action="symbol-0"]');
  const picker = page.locator("#picker");
  const before = await page.locator('[data-action="symbol-1"]').innerHTML();
  await open.click();
  assert.equal(await picker.locator("[data-symbol]").count(), 60);
  await picker.locator("select").selectOption("Criatividade");
  const search = picker.locator("[type=search]");
  await search.fill("inexistente");
  assert.match(await picker.innerText(), /Nenhum ícone/);
  await search.fill("musica");
  await picker.locator("[data-symbol=music-notes]").click();
  assert.match(await picker.locator(".selected-symbol").innerText(), /Música/);
  await picker.locator("[data-select]").click();
  assert.notEqual(await open.innerHTML(), before);
  // The symbol belongs to one activity only.
  assert.equal(await page.locator('[data-action="symbol-1"]').innerHTML(), before);

  // The style and the color belong to all of them.
  const drawn = () =>
    page.evaluate(() => {
      const icons = [...app.querySelectorAll(".activity-icon")];
      const read = (icon) => [icon.classList[1], icon.style.getPropertyValue("--symbol-color")];
      return [...new Set(icons.map((icon) => read(icon).join(" ")))];
    });
  assert.ok((await drawn()).every((look) => look.startsWith("soft var(--tint-")));
  await openSettings(page);
  await page.locator("[data-action=menu-icons]").click();
  for (const style of ["regular", "duotone", "soft", "fill"]) {
    await page.locator(`[data-action=iconStyle-${style}]`).click();
    assert.equal(await page.evaluate(() => document.activeElement.ariaSelected), "true");
  }
  await page.locator("[data-action=iconColor-green]").click();
  await openToday(page);
  assert.deepEqual(await drawn(), ["fill hsl(145 72% 64%)"]);
  await openSettings(page);
  await page.locator("[data-action=menu-icons]").click();
  await page.locator("#menu input[type=color]").evaluate((input) => {
    input.value = "#dd1188";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  assert.equal(
    await page.locator("[data-action=icon-color]").getAttribute("aria-selected"),
    "true",
  );
  await reload(page);
  await go(page, "#caderno/hoje");
  assert.deepEqual(await drawn(), ["fill #dd1188"]);
}

async function exerciseLayout(page) {
  const click = (selector) => page.locator(selector).click();
  await click('nav a[href$="/agenda"]');
  await click("[data-action=day]");
  assert.equal(await page.locator(".calendar").count(), 0);
  await click("[data-action=prev-day]");
  assert.match(await page.innerText(".selected-day"), /16 de junho/);
  await click(".settings-link");
  await choose(page, "typography", "typography-hybrid");
  await page.keyboard.press("Escape");
  await reload(page);
  await page.evaluate(() => document.fonts.ready);
  assert.match(
    await page.locator("body").evaluate((el) => getComputedStyle(el).fontFamily),
    /Source Sans 3/,
  );
  await click('nav a[href$="/hoje"]');
  assert.match(
    await page
      .locator(".amount")
      .first()
      .evaluate((el) => getComputedStyle(el).fontFamily),
    /Source Code Pro/,
  );
}

// Each habit type keeps its own encoding, and pending records never look finished.
async function exerciseRecords(page) {
  const habit = (name) => page.locator(".habit", { hasText: name });
  await page.locator('nav a[href$="/hoje"]').click();
  assert.equal(await page.locator(".trail i").count(), 8);
  assert.equal(await page.locator(".trail .filled").count(), 3);
  assert.equal(await habit("Estudar").locator(".meter").count(), 1);
  assert.equal(await habit("Ler HQs").locator(".steps .meter").count(), 4);

  const search = habit("Buscar emprego");
  assert.equal(await search.locator(".week i").count(), 7);
  assert.equal(await search.locator(".log svg").count(), 1);
  await search.locator(".log").click();
  assert.equal(await search.locator(".log svg").count(), 0);
  assert.equal(await page.locator(".trail .filled").count(), 2);
  await search.locator(".log").click();
  assert.equal(await page.locator(".trail .filled").count(), 3);

  // Ritmo shows the same records as vessels, with the icon always clear of the name.
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 820, height: 840 });
  await go(page, "#mare/hoje");
  const icon = await page.locator(".habit .activity-icon").first().boundingBox();
  const title = await page.locator(".habit-name").first().boundingBox();
  assert.ok(icon.y + icon.height <= title.y);
  const levels = await page
    .locator(".water")
    .evaluateAll((all) => all.map((el) => el.style.height));
  assert.deepEqual(levels.slice(0, 2), ["50%", "100%"]);
  assert.equal(await page.locator(".habit .meter").count(), 0);
  assert.equal(await page.locator(".pond strong").innerText(), "38%");
  const week = await page.locator(".week-tide b").allInnerTexts();
  assert.equal(week.length, 7);
  assert.equal(week.at(-1), "38%");
  await page.setViewportSize(viewport);
  await go(page, "#lago/hoje");

  await page.locator('nav a[href$="/progresso"]').click();
  assert.equal(await page.locator(".chart .count").innerText(), "16 / 28");
  assert.match(await page.locator(".report").innerText(), /Período anterior: 6h 45min/);
  await page.locator("[data-action=fourteen]").click();
  assert.match(await page.locator(".report").innerText(), /Período anterior: 0min/);
  assert.equal(await page.locator(".history .heat").count(), 14 * 4);
  // A check marks exactly the days counted beside each activity.
  for (const row of await page.locator(".history-row:not(.axis)").all()) {
    const reached = Number(await row.locator(".reached b").innerText());
    assert.equal(await row.locator(".heat.full svg").count(), reached);
  }

  await page.locator("[data-action=thirty]").click();
  assert.equal(await page.locator(".history .heat").count(), 30 * 4);
  assert.equal(await page.locator(".history .heat.inactive").count(), 16 * 4);

  await page.locator('nav a[href$="/agenda"]').click();
  await page.locator("[data-action=month]").click();
  await page.locator(".day[data-action=day-2026-06-18]").click();
  assert.equal(await page.locator('.day[aria-current="date"]').innerText(), "17");
  await page.locator("[data-action=today]").click();
  assert.match(await page.innerText(".selected-day"), /17 de junho/);
  assert.equal(await page.locator("[data-action=today]").count(), 0);
}

async function checkFullStorage(page) {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("No space", "QuotaExceededError");
    };
  });
  await reload(page);
  await openSettings(page);
  await page.locator("[data-action=ink]").click();
  assert.match(await page.innerText("#warning"), /só nesta aba/);
}

async function checkTheme(page) {
  const theme = () => page.locator("body").getAttribute("data-theme");
  // Saves from before these options keep everything else.
  await page.evaluate(() => {
    const { effect, grain, strength, accent, paperTheme, inkTheme, ...saved } = {
      ...appearance,
      palette: "Duna",
      glass: false,
    };
    localStorage.setItem("mizu.appearance.lago", JSON.stringify(saved));
  });
  await reload(page);
  assert.equal(await page.isVisible("#warning"), false);
  assert.deepEqual(await page.evaluate(() => [appearance.palette, appearance.glass]), [
    "Duna",
    "opaque",
  ]);

  await openSettings(page);
  await page.locator("[data-action=system]").click();
  assert.equal(await theme(), "paper");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(() => document.body.dataset.theme === "ink");
  await reload(page);
  assert.equal(await theme(), "ink");
  await page.locator("[data-action=paper]").click();
  assert.equal(await theme(), "paper");
}

async function checkAccents(page) {
  await openSettings(page);
  for (const theme of ["paper", "ink"]) {
    await page.locator(`[data-action=${theme}]`).click();
    for (const accent of await page.evaluate(() => Object.keys(accents))) {
      await page.locator(`[data-action=accent-${accent}]`).click();
      const contrast = await page.evaluate(() => {
        const context = document.createElement("canvas").getContext("2d");
        const [low, high] = ["--selected", "--panel"]
          .map((name) => {
            context.fillStyle = document.body.style.getPropertyValue(name);
            context.fillRect(0, 0, 1, 1);
            const [red, green, blue] = [...context.getImageData(0, 0, 1, 1).data].map((value) =>
              value <= 10 ? value / 3294 : ((value / 255 + 0.055) / 1.055) ** 2.4,
            );
            return red * 0.2126 + green * 0.7152 + blue * 0.0722;
          })
          .sort((a, b) => a - b);
        return (high + 0.05) / (low + 0.05);
      });
      assert.ok(contrast >= 4.5, `${accent} on ${theme} has a contrast of ${contrast}`);
    }
  }
  await reload(page);
  assert.equal(
    await page.locator("[data-action=accent-blue]").getAttribute("aria-pressed"),
    "true",
  );
}

async function checkThemes(page) {
  await openSettings(page);
  const paper = () =>
    page.evaluate(() => channels(document.body.style.getPropertyValue("--paper")).join());
  await choose(page, "theme", "paperTheme-areia");
  await page.keyboard.press("Escape");
  assert.equal(await paper(), "244,238,226");
  await page.locator("[data-action=ink]").click();
  await choose(page, "theme", "inkTheme-noite");
  await page.keyboard.press("Escape");
  assert.equal(await paper(), "11,14,20");

  // Every built-in theme must stay readable, and so must a poorly chosen imported one.
  const weakest = await page.evaluate(() => {
    const poor = { mode: "ink", paper: "#202020", ink: "#404040", accent: "#252525" };
    return Math.min(
      ...[...builtInThemes, poor].flatMap((theme) => {
        const tokens = themeTokens(theme);
        return ["ink", "quiet", "accent", "selected"].flatMap((name) =>
          ["paper", "panel"].map((ground) =>
            contrast(channels(tokens[name]), channels(tokens[ground])),
          ),
        );
      }),
    );
  });
  assert.ok(weakest >= 4.5, `The weakest contrast is ${weakest}`);

  // Reading adjusts how light an accent is, never which color it is.
  const faded = await page.evaluate(() => {
    const share = (color) => {
      const [low, middle, high] = channels(color).toSorted((a, b) => a - b);
      return high === low ? 0 : (middle - low) / (high - low);
    };
    const spread = (color) => Math.max(...channels(color)) - Math.min(...channels(color));
    return builtInThemes
      .filter((theme) => {
        const { accent } = themeTokens(theme);
        const moved = Math.abs(share(accent) - share(theme.accent)) > 0.05;
        return spread(accent) < spread(theme.accent) * 0.6 || (spread(accent) > 20 && moved);
      })
      .map(({ name }) => name);
  });
  assert.deepEqual(faded, []);
}

// The picture sets the colors even with the Prism on screen, and its theme goes away with it.
async function checkPictureTheme(page) {
  await openSettings(page);
  const button = page.locator("[data-action=menu-theme]");
  await button.click();
  assert.equal(await page.locator("[data-action=paperTheme-picture]").isDisabled(), true);
  await page.keyboard.press("Escape");
  await page.evaluate(() => saveAppearance({ image: "data:image/webp;base64,AAAA" }));
  await choose(page, "theme", "paperTheme-picture");
  const seen = [];
  for (const hues of [[], [0, 40, 80, 120], [60, 0, 90, 30], [220, 280, 180, 330]]) {
    const { weakest, paper } = await page.evaluate((hues) => {
      const read = (name) => channels(document.body.style.getPropertyValue("--" + name));
      const ratios = ["ink", "paper"].flatMap((theme) => {
        saveAppearance({ hues, theme, inkTheme: "picture" });
        return ["ink", "quiet", "accent"].flatMap((name) =>
          ["paper", "panel"].map((ground) => contrast(read(name), read(ground))),
        );
      });
      return { weakest: Math.min(...ratios), paper: read("paper") };
    }, hues);
    assert.ok(weakest >= 4.5, `${hues} has a contrast of ${weakest}`);
    assert.equal(new Set(paper).size === 1, hues.length === 0);
    seen.push(paper.join());
  }
  assert.equal(new Set(seen).size, 4);
  await reload(page);
  assert.equal(await button.innerText(), "Cores da imagem");
  await page.evaluate(() => saveAppearance({ image: "", hues: [] }));
  assert.equal(await button.innerText(), "Atmosfera");
}

// Themes can be compared without opening the list again, and the keyboard reaches all of them.
async function checkMenus(page) {
  await openSettings(page);
  const menu = page.locator("#menu");
  const trigger = page.locator("[data-action=menu-theme]");
  const focused = () => page.evaluate(() => document.activeElement.dataset.action);
  const chosen = () => page.evaluate(() => appearance.paperTheme);
  const inside = async () => {
    const box = await menu.boundingBox();
    const { width, height } = page.viewportSize();
    assert.ok(box.x >= 0 && box.x + box.width <= width);
    assert.ok(box.y >= 0 && box.y + box.height <= height);
    assert.ok(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth));
  };

  await trigger.click();
  await inside();
  assert.equal(await trigger.getAttribute("aria-expanded"), "true");
  assert.equal(await focused(), "paperTheme-atmosphere");
  await page.locator("[data-action=paperTheme-rosa]").click();
  assert.equal(await menu.isVisible(), true);
  assert.equal(await page.locator("#menu [aria-selected=true]").count(), 1);
  assert.equal(await focused(), "paperTheme-rosa");
  await page.keyboard.press("ArrowDown");
  assert.equal(await focused(), "paperTheme-jornal");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await focused(), "paperTheme-limao");
  await page.keyboard.press("n");
  assert.equal(await focused(), "paperTheme-neve");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowRight");
  assert.equal(await focused(), "paperTheme-solarizedLight");
  await page.keyboard.press("Enter");
  assert.equal(await chosen(), "solarizedLight");
  await page.keyboard.press("Escape");
  assert.equal(await menu.isVisible(), false);
  assert.equal(await focused(), "menu-theme");

  // A press outside or a second press on the button closes it without choosing.
  await trigger.click();
  await trigger.click();
  assert.equal(await menu.isVisible(), false);
  await page.locator("[data-action=menu-language]").click();
  await inside();
  await page.mouse.click(4, 300);
  assert.equal(await menu.isVisible(), false);
  await trigger.click();
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => screenId !== "ajustes");
  assert.equal(await menu.isVisible(), false);
  assert.equal(await chosen(), "solarizedLight");

  // The dark list is the longest one and scrolls inside the window.
  await page.evaluate(() => saveAppearance({ theme: "ink" }));
  await openSettings(page);
  await trigger.click();
  await inside();
  await page.keyboard.press("End");
  assert.equal(await focused(), "inkTheme-solarizedDark");
  await page.locator("[data-action=inkTheme-dracula]").click();
  assert.equal(await page.evaluate(() => appearance.inkTheme), "dracula");
  assert.equal(await trigger.innerText(), "Dracula");
  await inside();
}

async function checkTypefaces(page) {
  await openSettings(page);
  const keys = await page.evaluate(() => Object.keys(typefaces));
  await page.locator("[data-action=menu-typography]").click();
  for (const key of keys) {
    // The list stays open, so the families can be compared on the page.
    await page.locator(`#menu [data-action=typography-${key}]`).click();
    const { family, name } = await page.evaluate(async () => {
      await document.fonts.ready;
      return {
        family: getComputedStyle(document.querySelector("h1")).fontFamily,
        name: typefaces[appearance.typography].name,
      };
    });
    if (key !== "system") {
      assert.ok(family.includes(name), `${name} is not in ${family}`);
      const files = await page.evaluate(
        (name) =>
          [...document.fonts].filter(
            ({ family, status }) => family.replaceAll('"', "") === name && status === "loaded",
          ).length,
        name,
      );
      assert.ok(files > 0, `${name} did not load`);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
}

async function checkSettingsHeader(page) {
  await openSettings(page);
  const title = await page.locator("main h1").boundingBox();
  const close = await page.locator(".settings-link").boundingBox();
  const middle = (box) => box.y + box.height / 2;
  assert.ok(Math.abs(middle(title) - middle(close)) < 6, "The title shares the row of the button");
  assert.ok(title.x + title.width <= close.x);
  const { y } = await page.locator(".modes").boundingBox();
  assert.ok(y < 110, `The first card starts at ${y}`);
  const looks = await page.locator(".looks").boundingBox();
  const last = await page.locator(".sample").last().boundingBox();
  assert.ok(Math.abs(last.x + last.width - looks.x - looks.width) < 1);
}

async function checkBackground(page) {
  await openSettings(page);
  const effect = page.locator("[data-choice=effect][value=halftone]");
  const input = page.locator("[data-import]");
  const customize = page.locator("[data-action=customize]");
  const shown = page.locator("[data-choice=background][aria-pressed=true]");
  await customize.click();
  assert.equal(await shown.innerText(), "Prism");
  await page.keyboard.press("Escape");

  const broken = { name: "x.png", mimeType: "image/png", buffer: Buffer.from("broken") };
  await input.setInputFiles(broken);
  await page.getByText(/Não foi possível abrir a imagem/).waitFor();
  await input.setInputFiles(await imageFixture(page, "#ff3355"));
  await page.getByText(/Imagem aplicada/).waitFor();
  await customize.click();
  await page.locator("[data-panel=effect]").click();
  await effect.click();
  await page.locator("[data-apply]").click();
  // Another picture keeps the effect.
  await input.setInputFiles(await imageFixture(page, "#3355ff"));
  await page.getByText(/Imagem aplicada/).waitFor();
  assert.equal(await page.evaluate(() => appearance.effect), "halftone");
  assert.equal(await page.locator("main .photo").count(), 0);
  // WebKit draws the file input past its box, so widen it here to prove that it stays contained.
  await input.evaluate((element) => (element.style.width = "400px"));
  const covered = await customize.evaluate((button) => {
    const { x, y, width, height } = button.getBoundingClientRect();
    return [0.1, 0.3, 0.5, 0.7, 0.9].filter(
      (part) => document.elementFromPoint(x + width * part, y + height / 2) !== button,
    );
  });
  assert.deepEqual(covered, [], "Trocar must not cover Personalizar");
  await customize.click();
  assert.equal(await shown.innerText(), "Horizon");
  await page.locator("[data-choice=background][value=prism]").click();
  await page.locator("[data-apply]").click();
  // A stored picture stays one step away while the Prism is in use.
  await customize.click();
  assert.equal(await shown.innerText(), "Prism");
  await page.locator("[data-choice=background][value=horizon]").click();
  await page.locator("[data-apply]").click();
  await openToday(page);
  await page.locator("main .photo").waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

describe("appearance", { concurrency: 2 }, () => {
  const cases = {
    "keeps the Prism, image and palette settings": exerciseAppearance,
    "changes the icon of one activity": exerciseIcons,
    "moves by day and changes the typography": exerciseLayout,
    "encodes each kind of record": exerciseRecords,
    "follows the system theme and keeps older saves": checkTheme,
    "keeps every accent readable": checkAccents,
    "applies the themes": checkThemes,
    "takes a theme from the picture": checkPictureTheme,
    "chooses themes from the open list": checkMenus,
    "loads every typeface": checkTypefaces,
    "keeps the title of Ajustes beside the close button": checkSettingsHeader,
    "changes the background from the list": checkBackground,
    "warns when preferences cannot be stored": checkFullStorage,
  };
  for (const width of [360, 1280]) {
    for (const [name, check] of Object.entries(cases)) {
      it(`${name} at ${width}px`, () =>
        withExamples({ viewport: { width, height: 840 }, reducedMotion: "reduce" }, check));
    }
  }
});
