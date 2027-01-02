const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { describe, it } = require("node:test");
const { choose, exampleRecords, go, openSettings, reload, withExamples } = require("./support.cjs");

const scripts = path.resolve(__dirname, "../ui/scripts");
const source = fs
  .readdirSync(scripts, { recursive: true })
  .filter((file) => file.endsWith(".js") && !file.startsWith("languages"))
  .map((file) => fs.readFileSync(path.join(scripts, file), "utf8"))
  .join("\n");

async function checkDictionaries(page) {
  const dictionaries = await page.evaluate(() => translations);
  const literal = [...source.matchAll(/\bt\(\s*"([^"]+)"/g)].map(([, text]) => text);
  const placeholders = (text) => (text.match(/\{\w+\}/g) || []).sort().join();
  const keys = Object.keys(dictionaries.en);
  assert.deepEqual(
    await page.evaluate(() => Object.keys(languages).sort()),
    ["pt", ...Object.keys(dictionaries)].sort(),
  );
  for (const [code, dictionary] of Object.entries(dictionaries)) {
    assert.deepEqual(Object.keys(dictionary), keys, code);
    for (const text of literal) {
      assert.ok(Object.hasOwn(dictionary, text), `${code} lacks "${text}"`);
    }
    for (const [text, translated] of Object.entries(dictionary)) {
      assert.equal(placeholders(translated), placeholders(text), `${code}: ${text}`);
    }
  }
  const stale = keys.filter(
    (text) => !source.includes(text) && !/^(Dia|Semana|Mês) (anterior|seguinte)$/.test(text),
  );
  assert.deepEqual(stale, []);
}

// Visits every screen and dialog, and returns the texts still in Portuguese.
async function leftovers(page, code) {
  const names = Object.values(exampleRecords())
    .flat()
    .map(({ name }) => name);
  const found = new Set();
  const read = async (place) => {
    const texts = await page.evaluate(
      ({ code, names }) => {
        const values = [document.title];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          if (walker.currentNode.parentElement.tagName !== "SCRIPT") {
            values.push(walker.currentNode.data);
          }
        }
        for (const element of document.querySelectorAll("[aria-label], [title], [placeholder]")) {
          values.push(element.ariaLabel, element.title, element.placeholder);
        }
        const own = [...Object.values(languages), ...builtInThemes.filter(({ code }) => code)].map(
          ({ name }) => name,
        );
        return values
          .filter(Boolean)
          .map((text) => names.reduce((rest, name) => rest.replaceAll(name, ""), text).trim())
          .filter((text) => {
            const translated = translations[code][text];
            const accented = code === "en" && /[ãõçáéíóúâêô]/i.test(text.replace("Résumé", ""));
            return !own.includes(text) && ((translated && translated !== text) || accented);
          });
      },
      { code, names },
    );
    for (const text of texts) {
      found.add(`${place}: ${text}`);
    }
  };
  const open = async (action, place = action) => {
    await page.locator(`[data-action="${action}"]`).first().click();
    await read(place);
  };
  const close = () => page.keyboard.press("Escape");

  for (const layout of ["lago", "mare", "caderno"]) {
    for (const screen of ["hoje", "progresso", "ajustes"]) {
      await go(page, `#${layout}/${screen}`);
      await read(`${layout}/${screen}`);
    }
  }
  await go(page, "#lago/agenda");
  for (const mode of ["day", "week", "month"]) {
    await open(mode);
  }
  await page.evaluate(() => {
    agendaMode = "day";
    render();
  });
  await open("search-notes");
  await page.locator(".note-search input").fill("zzz");
  await read("no notes found");
  await page.evaluate(() => dialog.close());
  await open("read-note");
  await open("edit-note");
  await close();
  await open("later-0");
  await close();
  await page.evaluate(() => {
    pictures = { day: selectedDay, list: [{ day: selectedDay, image: "data:image/png;base64," }] };
    pictureDialog(0);
  });
  await read("picture");
  await close();
  await page.evaluate(() => addItem());
  await read("new");
  await open("add-habit");
  await close();
  // An archived habit, one with chosen days, a weekly task and three left from earlier.
  await page.evaluate(() => {
    changePlan(habits[1], { days: 1 });
    changePlan(habits[2], { active: false });
    for (let days = 0; days < 6; days += 1) {
      habits[0].notes[shift(today, -days)] = "…";
    }
    repeatTask(tasks[4], { days: 8, monthDay: 0 }, tasks[4].day);
    for (const task of tasks.slice(1, 4)) {
      task.day = shift(today, -2);
    }
    tasks.push({ ...tasks[1], id: newId() });
  });
  for (const screen of ["hoje", "progresso", "agenda"]) {
    await page.evaluate((screen) => {
      history.replaceState(null, "", `#caderno/${screen}`);
      navigate();
    }, screen);
    await read(`changed ${screen}`);
  }
  // The folder of notes writes to people too.
  const written = await page.evaluate(() => {
    const refused = ["+5 x", "ok x", "+x", "2026-13-01 x", "x".repeat(71)].map((text) => {
      try {
        applyRequest(text);
      } catch (error) {
        return error.message;
      }
    });
    return [folderGuide(), dayNote(today), ...refused].join("\n");
  });
  const own = names.reduce((rest, name) => rest.replaceAll(name, ""), written);
  assert.doesNotMatch(own, code === "en" ? /[ãõçáéíóúâêô]/i : /[ãõ]/);
  await page.evaluate(() => habitLibrary());
  await read("habit library");
  for (const action of ["habit-2", "habit-0", "erase-0"]) {
    await page.evaluate((action) => handleItem(action), action);
    await read(action);
  }
  await page.evaluate(() => handleItem("edit-4"));
  await page.evaluate(() => {
    for (const item of dialog.querySelectorAll("[hidden]")) {
      item.hidden = false;
    }
  });
  await read("repeating task");
  await close();
  await page.evaluate(() => {
    chosenCopy = undefined;
    // Something of each kind differs.
    const records = structuredClone({ habits, tasks, series, manualDays: [today], memos: {} });
    const [first, second, third] = records.habits;
    first.logs = {};
    second.logs[today] = 1;
    third.step += 1;
    records.tasks[0].done = !records.tasks[0].done;
    records.tasks[0].time = "";
    records.tasks.splice(1, 1);
    records.tasks.at(-1).symbol = "leaf";
    records.series[0].name += "!";
    records.memos[today] = "";
    const pictures = [{ id: "a", day: today, image: "", task: null }];
    const copy = { app: "mizu", version: 5, day: today, beforeRestore: true, records, pictures };
    return openCopy(() => JSON.stringify(copy));
  });
  await read("copy");
  await close();
  await go(page, "#lago/hoje");
  await open("log-0");
  await open("form-icon");
  await close();
  await close();
  await openSettings(page);
  await open("menu-theme");
  await close();
  await open("menu-language");
  await close();
  await open("menu-typography");
  await close();
  await open("menu-icons");
  await close();
  await open("copy");
  await page.evaluate(() => {
    setLog(habits[0], today, 1);
  });
  await page.locator("[data-action=menu-copies]").click();
  await page.locator("#menu [role=option]").first().waitFor();
  await read("menu-copies");
  await close();
  await open("customize");
  await page.locator('[data-choice="background"][value="horizon"]').click();
  await read("no picture");
  return [...found];
}

for (const [code, today, words] of [
  ["en", "Today", /Wednesday, June 17/],
  ["es", "Hoy", /Miércoles, 17 de junio/],
  ["fr", "Aujourd’hui", /Mercredi 17 juin/],
  ["de", "Heute", /Mittwoch, 17. Juni/],
  ["it", "Oggi", /Mercoledì 17 giugno/],
  ["ru", "Сегодня", /Среда, 17 июня/],
  ["ja", "今日", /6月17日水曜日/],
  ["zh", "今天", /6月17日星期三/],
]) {
  const walk = async (page) => {
    await openSettings(page);
    await choose(page, "language", `language-${code}`);
    assert.equal(
      await page.locator("[data-action=menu-language]").evaluate((el) => el.matches(":focus")),
      true,
    );
    await reload(page);
    assert.match(await page.getAttribute("html", "lang"), new RegExp(`^${code}-`));
    assert.deepEqual(await leftovers(page, code), []);
    await go(page, "#lago/hoje");
    assert.equal(await page.innerText("main h1"), today);
    assert.match(await page.innerText(".greeting"), words);
  };
  // Longer words must not push anything out of a narrow screen.
  const fit = async (page) => {
    await openSettings(page);
    await choose(page, "language", `language-${code}`);
    for (const layout of ["lago", "mare", "caderno"]) {
      for (const screen of ["hoje", "agenda", "progresso", "ajustes"]) {
        await go(page, `#${layout}/${screen}`);
        const wide = await page.evaluate(() => {
          const inside = (element) => element.getBoundingClientRect().right <= innerWidth + 0.5;
          const cut = (element) => element.scrollWidth > element.clientWidth + 1;
          return [
            ...[...app.querySelectorAll("button, a, h1, h2")].filter((el) => !inside(el)),
            ...[...app.querySelectorAll("nav a, .pill, .segmented button")].filter(cut),
          ].map((element) => element.textContent.trim());
        });
        assert.deepEqual(wide, [], `${layout}/${screen}`);
      }
    }
  };
  describe(`language ${code}`, { concurrency: 2 }, () => {
    it("translates every screen and dialog", () => withExamples({ reducedMotion: "reduce" }, walk));
    it("fits a narrow screen", () =>
      withExamples({ viewport: { width: 360, height: 840 }, reducedMotion: "reduce" }, fit));
  });
}

// Months and plurals change with the words around them.
async function checkDates(page) {
  const read = (code) =>
    page.evaluate((code) => {
      languageChoice = code;
      return [
        monthLabel("2026-06-17"),
        dateRange("2026-06-15", "2026-06-21"),
        dateRange("2026-06-29", "2026-07-05"),
        duration(95),
      ];
    }, code);
  assert.deepEqual(await read("pt"), [
    ...["Junho 2026", "15 a 21 de junho", "29 de junho a 5 de julho", "1h 35min"],
  ]);
  assert.deepEqual(await read("de"), [
    ...["Juni 2026", "15. bis 21. Juni", "29. Juni bis 5. Juli", "1 Std. 35 Min."],
  ]);
  assert.deepEqual(await read("ru"), [
    ...["Июнь 2026", "15–21 июня", "29 июня – 5 июля", "1 ч 35 мин"],
  ]);
  assert.deepEqual(await read("ja"), [
    ...["2026年6月", "6月15日～21日", "6月29日～7月5日", "1時間 35分"],
  ]);
  assert.deepEqual(await read("zh"), [
    ...["2026年6月", "6月15日至21日", "6月29日至7月5日", "1 小时 35 分钟"],
  ]);
}

describe("language", { concurrency: 2 }, () => {
  it("writes months, periods and durations as each language does", () =>
    withExamples({}, checkDates));

  it("keeps the dictionaries complete", () => withExamples({}, checkDictionaries));

  it("loads its own Cyrillic letters only when needed", () =>
    withExamples({}, async (page) => {
      const loaded = () =>
        page.evaluate(async () => {
          await document.fonts.ready;
          return [...document.fonts].some(
            ({ status, unicodeRange }) => status === "loaded" && /^U\+0?400/i.test(unicodeRange),
          );
        });
      assert.equal(await loaded(), false);
      await openSettings(page);
      await choose(page, "language", "language-ru");
      assert.equal(await loaded(), true);
    }));

  it("follows the system until a language is chosen", () =>
    withExamples({ locale: "es-MX" }, async (page) => {
      assert.equal(await page.innerText("main h1"), "Hoy");
      await openSettings(page);
      await choose(page, "language", "language-pt");
      assert.equal(await page.innerText("main h1"), "Ajustes");
      await go(page, "#mare/hoje");
      assert.equal(await page.innerText("main h1"), "Hoje");
    }));

  it("falls back to English and ignores an invalid choice", () =>
    withExamples({ locale: "ko-KR" }, async (page) => {
      await page.evaluate(() => localStorage.setItem("mizu.language", "constructor"));
      await reload(page);
      assert.equal(await page.innerText("main h1"), "Today");
    }));
});
