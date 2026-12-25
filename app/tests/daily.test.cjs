const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  backend,
  exampleRecords,
  go,
  openSettings,
  reload,
  withPage,
  withExamples,
} = require("./support.cjs");

// Every check starts on Wednesday, 17 June 2026.
const saved = (page) => page.evaluate(() => writes);
const press = (page, action) => page.locator(`[data-action="${action}"]`).first().click();
const names = (page) => page.locator(".habit-name").allInnerTexts();
const submit = (page) => page.locator("dialog .submit").click();
const pick = (page, name, value) =>
  page.locator(`dialog [name="${name}"][value="${value}"]`).click({ force: true });

function withStore(check, options) {
  const store = backend(exampleRecords());
  return withPage({ store, reducedMotion: "reduce", ...options }, (page) => check(page, store));
}

async function checkEditing(page, store) {
  const [study] = store.records.habits;
  await press(page, "log-0");
  await press(page, "habit-0");
  await page.locator('[name="name"]').fill("Estudar redes");
  await page.locator('[name="goal"]').fill("30");
  await submit(page);
  await saved(page);
  // The 30 minutes of today meet the new goal. The 45 of 13 June still miss the old one.
  assert.match(await page.locator(".habit").first().innerText(), /Estudar redes\s+30 \/ 30 min/);
  const habit = store.records.habits[0];
  assert.deepEqual(
    habit.plans.map(({ since, goal }) => [since, goal]),
    [
      ["2026-06-04", 60],
      ["2026-06-17", 30],
    ],
  );
  assert.deepEqual(habit.logs, study.logs);
  assert.deepEqual(
    await page.evaluate(() => ["2026-06-13", "2026-06-17"].map((day) => finished(habits[0], day))),
    [false, true],
  );
}

async function checkArchive(page, store) {
  await press(page, "log-1");
  await press(page, "habit-1");
  await press(page, "archive-1");
  assert.equal((await names(page)).includes("Ler HQs"), false);
  await press(page, "undo");
  assert.equal((await names(page)).includes("Ler HQs"), true);
  await saved(page);
  assert.equal(store.records.habits[1].plans.length, 1);

  // With every habit on screen there is nothing else to reach.
  assert.equal(await page.locator("[data-action=habit-library]").count(), 0);
  await press(page, "log-1");
  await press(page, "habit-1");
  await press(page, "archive-1");
  await reload(page);
  await go(page, "#lago/progresso");
  // The earlier days stay in the history, but today asks for nothing.
  const row = page.locator(".history-row", { hasText: "Ler HQs" });
  assert.equal(await row.locator(".heat.inactive").count(), 1);
  await go(page, "#lago/hoje");
  assert.match(await page.locator(".habits .count").innerText(), /\/ 3/);
  // Reordering what is on screen keeps the hidden habit in its place.
  await page.locator(".habit-info").first().focus();
  await page.keyboard.press("Alt+ArrowDown");
  await saved(page);
  assert.deepEqual(
    store.records.habits.map(({ id }) => id),
    ["draw", "comics", "study", "jobs"],
  );
  await page.getByText("Ver todos os hábitos").click();
  assert.match(await page.locator("dialog[open]").innerText(), /Arquivados\s+Ler HQs/);
  await press(page, "habit-1");
  await press(page, "archive-1");
  await go(page, "#lago/hoje");
  assert.equal((await names(page)).includes("Ler HQs"), true);
}

async function checkErasing(page, store) {
  await press(page, "log-3");
  await press(page, "habit-3");
  await press(page, "erase-3");
  assert.match(await page.locator("dialog[open]").innerText(), /Dias com registro: 9\./);
  await page.keyboard.press("Escape");
  await saved(page);
  assert.equal(store.records.habits.length, 4);
  await press(page, "log-3");
  await press(page, "habit-3");
  await press(page, "erase-3");
  await press(page, "purge-3");
  await saved(page);
  assert.equal(store.records.habits.length, 3);
  assert.equal((await names(page)).includes("Buscar emprego"), false);

  await press(page, "edit-1");
  await press(page, "remove-1");
  await saved(page);
  assert.equal(
    store.records.tasks.some(({ id }) => id === "meeting"),
    false,
  );
  await press(page, "undo");
  await saved(page);
  assert.equal(
    store.records.tasks.some(({ id }) => id === "meeting"),
    true,
  );
}

async function checkWeekdays(page, store) {
  await press(page, "add-habit");
  await page.locator('[name="name"]').fill("Academia");
  for (const bit of [1, 2, 4, 8, 16, 32, 64]) {
    await pick(page, "days", bit);
  }
  await submit(page);
  assert.equal(await page.locator("dialog .error").innerText(), "Escolha pelo menos um dia.");
  // Monday and Friday.
  await pick(page, "days", 1);
  await pick(page, "days", 16);
  await submit(page);
  await saved(page);
  assert.equal(store.records.habits[4].plans[0].days, 17);
  assert.equal((await names(page)).includes("Academia"), false);
  assert.match(await page.locator(".habits .count").innerText(), /\/ 4/);
  assert.deepEqual(
    await page.evaluate(() =>
      ["2026-06-15", "2026-06-19", "2026-06-20", "2026-06-22"].map((day) => isDue(habits[4], day)),
    ),
    [false, true, false, true],
  );
  // Doing it on a day off still counts.
  assert.equal(
    await page.evaluate(() => {
      setLog(habits[4], "2026-06-20", 1);
      return habitsOn("2026-06-20").includes(habits[4]);
    }),
    true,
  );
}

const daysOf = (store, name) =>
  store.records.tasks
    .filter((task) => task.name === name)
    .map(({ day }) => day)
    .sort();

async function checkRepeats(page, store) {
  await press(page, "add-task");
  await page.locator('[name="name"]').fill("Regar plantas");
  await pick(page, "repeat", "weekly");
  // Starts with the weekday of the date. Add Saturday.
  await pick(page, "days", 32);
  await submit(page);
  await saved(page);
  let days = daysOf(store, "Regar plantas");
  assert.deepEqual(days.slice(0, 4), ["2026-06-17", "2026-06-20", "2026-06-24", "2026-06-27"]);
  assert.equal(days.at(-1), "2027-06-16");

  // One occurrence changes alone.
  const index = (day) =>
    page.evaluate(
      (day) => tasks.findIndex((task) => task.name === "Regar plantas" && task.day === day),
      day,
    );
  const edit = async (day) => {
    const position = await index(day);
    await page.evaluate((position) => handleItem(`edit-${position}`), position);
    return position;
  };
  await edit("2026-06-20");
  assert.equal(await page.locator(".repeating").isVisible(), false);
  await page.locator('[name="date"]').fill("2026-06-21");
  await submit(page);
  await saved(page);
  assert.deepEqual(daysOf(store, "Regar plantas").slice(0, 3), [
    "2026-06-17",
    "2026-06-21",
    "2026-06-24",
  ]);

  // From one occurrence on, the rest follow the new rule and what is done stays.
  await page.evaluate((position) => handleItem(`task-${position}`), await index("2026-06-17"));
  await edit("2026-06-24");
  await pick(page, "scope", "next");
  await pick(page, "days", 32);
  await submit(page);
  await saved(page);
  assert.deepEqual(daysOf(store, "Regar plantas").slice(0, 4), [
    "2026-06-17",
    "2026-06-21",
    "2026-06-24",
    "2026-07-01",
  ]);

  const position = await edit("2026-07-01");
  await pick(page, "scope", "next");
  await press(page, `remove-${position}`);
  await saved(page);
  assert.equal(daysOf(store, "Regar plantas").length, 3);
  assert.equal(store.records.series[0].active, false);
  await press(page, "undo");
  await saved(page);
  assert.equal(daysOf(store, "Regar plantas")[3], "2026-07-01");
  assert.equal(store.records.series[0].active, true);

  // The 31st falls on the last day of shorter months.
  assert.deepEqual(
    await page.evaluate(() =>
      occurrenceDays({ days: 0, monthDay: 31 }, "2026-12-31", "2027-04-30"),
    ),
    ["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"],
  );
}

async function checkExtension() {
  const records = exampleRecords();
  const [{ symbol, tone }] = records.tasks;
  records.series.push({
    ...{ symbol, tone, id: "rent", name: "Aluguel", time: "", days: 0, monthDay: 5 },
    ...{ until: "2026-06-10", active: true },
  });
  const store = backend(records);
  await withPage({ store }, async (page) => {
    await saved(page);
    const days = daysOf(store, "Aluguel");
    assert.equal(days.length, 12);
    assert.deepEqual([days[0], days.at(-1)], ["2026-07-05", "2027-06-05"]);
    await reload(page);
    await saved(page);
    assert.equal(daysOf(store, "Aluguel").length, 12);
  });
}

async function checkEarlier() {
  const records = exampleRecords();
  const [model] = records.tasks;
  const late = (id, name, day, series = null) => ({ ...model, id, name, day, done: false, series });
  records.tasks.push(
    late("bill", "Pagar conta", "2026-06-10"),
    late("call", "Ligar", "2026-06-16"),
    late("form", "Formulário", "2026-06-12"),
    late("book", "Livro", "2026-06-01"),
    late("d1", "Regar", "2026-06-15", "water"),
    late("d2", "Regar", "2026-06-16", "water"),
    late("d3", "Regar", "2026-06-17", "water"),
  );
  records.series.push({
    ...{ symbol: "drop", tone: 0, id: "water", name: "Regar" },
    ...{ time: "", days: 127, monthDay: 0, until: "2027-06-17", active: true },
  });
  const store = backend(records);
  await withPage({ store, reducedMotion: "reduce" }, async (page) => {
    const list = () => page.locator(".earlier .task-title span").allInnerTexts();
    assert.deepEqual(await list(), ["Ligar", "Formulário", "Pagar conta"]);
    await press(page, "all-earlier");
    assert.deepEqual(await list(), ["Ligar", "Formulário", "Pagar conta", "Livro"]);

    // A finished one leaves with a way back.
    await page.locator(".earlier .checkbox").first().click();
    assert.equal((await list()).includes("Ligar"), false);
    await press(page, "undo");
    assert.equal((await list()).includes("Ligar"), true);

    await page.locator(".earlier .icon-button").first().click();
    await saved(page);
    assert.equal(store.records.tasks.find(({ id }) => id === "call").day, "2026-06-17");
    await press(page, "bring-earlier");
    await saved(page);
    assert.equal(await page.locator(".earlier").count(), 0);
    await press(page, "undo");
    await saved(page);
    assert.equal(store.records.tasks.find(({ id }) => id === "book").day, "2026-06-01");
    // Only Hoje brings them up.
    await go(page, "#lago/agenda");
    assert.equal(await page.locator(".earlier").count(), 0);
  });
}

const copyFile = (contents) => ({
  name: "copy.json",
  mimeType: "application/json",
  buffer: Buffer.from(contents),
});

async function restoreShown(page) {
  await press(page, "restore");
  await page.locator("dialog[open]").waitFor({ state: "detached" });
}

async function checkCopies(page, store) {
  const choose = (contents) => page.locator("[data-copy]").setInputFiles(copyFile(contents));
  const row = page.locator(".setting", { has: page.locator("[data-copy]") });
  const changes = page.locator(".changes");
  await openSettings(page);
  await press(page, "copy");
  await page.getByText("Salva em /home/ana/Documentos/Mizu/mizu-2026-06-17.json").waitFor();
  const [copy] = store.copies;
  assert.equal(JSON.parse(copy).records.habits.length, 4);
  // Nothing changed, so there is nothing new to keep.
  await press(page, "copy");
  await row.getByText("Já existe uma cópia igual: Hoje, 12:00.").waitFor();
  assert.equal(store.copies.length, 1);

  await choose("{}");
  await row.getByText("Este arquivo não é uma cópia do Mizu.").waitFor();
  const broken = JSON.parse(copy);
  broken.records.tasks[0].symbol = '"><img>';
  await choose(JSON.stringify(broken));
  await row.getByText("Este arquivo não é uma cópia do Mizu.").waitFor();
  // The first copies also held the style and color of each icon, which changes nothing.
  const first = JSON.parse(copy);
  first.version = 2;
  Object.assign(first.records.habits[0], { style: "fill", color: "#112233" });
  await choose(JSON.stringify(first));
  await page.getByText("Esta cópia é igual ao que você tem agora.").waitFor();
  assert.equal(await page.locator("[data-action=restore]").count(), 0);
  await press(page, "close");
  await choose(JSON.stringify({ app: "mizu", version: 99 }));
  await row.getByText("Esta cópia é de uma versão mais nova do Mizu.").waitFor();

  await page.evaluate(() => eraseHabit(habits[0]));
  await saved(page);
  assert.equal(store.records.habits.length, 3);
  await choose(copy);
  await changes.waitFor();
  assert.equal(await changes.innerText(), "Hábitos\nEstudar Infraestrutura de TI\nEntra");
  store.failing = "restore";
  await press(page, "restore");
  await page.getByText("Não foi possível restaurar. Nada mudou.").waitFor();
  assert.equal(store.records.habits.length, 3);
  store.failing = "";
  await restoreShown(page);
  assert.equal(store.records.habits.length, 4);
  // What was there before is kept once, although the first attempt failed.
  assert.equal(store.copies.length, 2);
  assert.equal(JSON.parse(store.copies[1]).records.habits.length, 3);
  assert.equal(JSON.parse(store.copies[1]).beforeRestore, true);

  // It can also be undone at once.
  await press(page, "undo");
  await page.waitForFunction(() => habits.length === 3);
  await saved(page);
  assert.equal(store.records.habits.length, 3);
  await choose(copy);
  await restoreShown(page);
  store.failing = "restore";
  await press(page, "undo");
  await page.getByText("Não foi possível restaurar. Nada mudou.").waitFor();
  store.failing = "";
  assert.equal(store.records.habits.length, 4);
  assert.equal(store.copies.length, 2);
}

// The list says what each copy would change and leaves out the ones that cannot help.
async function checkCopyList(page, store) {
  const row = page.locator(".setting", { has: page.locator("[data-copy]") });
  const rows = page.locator("#menu [role=option]");
  const details = () => rows.locator("small").allInnerTexts();
  const open = async () => {
    await press(page, "menu-copies");
    await rows.first().waitFor();
  };
  await openSettings(page);
  const empty = { habits: [], tasks: [], series: [], manualDays: [], memos: {} };
  const older = JSON.stringify({ app: "mizu", version: 4, day: "2026-06-17", records: empty });
  await press(page, "copy");
  await row.getByText("Salva em").waitFor();
  const [copy] = store.copies;
  // Another order of the fields is still the same copy.
  const { records, ...rest } = JSON.parse(copy);
  store.copies.push(older, JSON.stringify({ records, ...rest }), "{}", older);
  await open();
  assert.deepEqual(await details(), ["Este arquivo não é uma cópia do Mizu.", "Igual a agora"]);
  assert.match(await rows.nth(1).innerText(), /^Hoje, 12:02/);
  assert.equal(await rows.first().evaluate((row) => row === document.activeElement), true);
  await page.keyboard.press("Escape");

  // Each kind of change, in the words of the app.
  await page.evaluate(() => {
    setLog(habits[0], today, 45);
    setLog(habits[1], today, 0);
    setLog(habits[1], shift(today, -1), 0);
    tasks[0].done = !tasks[0].done;
    saveTask(tasks[0]);
    repeatTask(tasks[1], { days: 127, monthDay: 0 }, tasks[1].day);
    memos[today] = "Novo";
    save("save_memo", { day: today, text: "Novo" });
    habits.reverse();
    save("order_habits", { ids: habits.map(({ id }) => id) });
  });
  await saved(page);
  await open();
  assert.equal((await details())[1], "Hábitos: 2 · Tarefas: 3 · Anotações: 1 · Ordem da lista");
  await rows.nth(1).click();
  const text = await page.locator(".changes").innerText();
  assert.match(text, /17 de jun\. de 2026: 45 \/ 60 min → 30 \/ 60 min/);
  assert.match(text, /Ler HQs\nDias diferentes: 2/);
  assert.match(text, /(Feita → A fazer|A fazer → Feita)/);
  // The occurrences of a series share one line.
  assert.match(text, /Sai × 36\d/);
  assert.match(text, /Anotações\n17 de jun\. de 2026\nSai/);
  await restoreShown(page);

  await open();
  assert.match((await details())[0], /^Antes de restaurar · Hábitos: 2/);
  assert.equal((await details())[2], "Igual a agora");
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Outro arquivo…").click();
  await chooser;
  assert.equal(await page.locator("#menu").isVisible(), false);
  store.failing = "list_copies";
  await open();
  await row.getByText("Não foi possível ler a pasta das cópias.").waitFor();
  assert.equal(await rows.count(), 1);
  await page.keyboard.press("Escape");
  // Without the list it saves anyway.
  const before = store.copies.length;
  await press(page, "copy");
  await row.getByText("Salva em").waitFor();
  assert.equal(store.copies.length, before + 1);
  store.failing = "";

  // An empty app has nothing to keep.
  await page.locator("[data-copy]").setInputFiles(copyFile(older));
  await restoreShown(page);
  const total = store.copies.length;
  await press(page, "copy");
  await row.getByText("Ainda não há nada para copiar.").waitFor();
  assert.equal(store.copies.length, total);
}

// Colors, fonts and glass belong to the app. The picture and the Prism belong to each layout.
async function checkSharedLook(page) {
  const look = () => page.evaluate(() => [appearance.theme, appearance.inkTheme]);
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("mizu.layout", "mare");
    localStorage.setItem("mizu.look", "each");
    const old = { theme: "ink", inkTheme: "nord", palette: "Duna" };
    localStorage.setItem("mizu.appearance.mare", JSON.stringify(old));
    localStorage.setItem("mizu.appearance.lago", JSON.stringify({ theme: "paper" }));
  });
  await page.goto("about:blank");
  await go(page, "#lago/hoje");
  assert.deepEqual(await look(), ["ink", "nord"]);
  assert.equal(await page.evaluate(() => appearance.palette), "Orvalho");
  await page.evaluate(() => saveAppearance({ inkTheme: "dracula", palette: "Musgo" }));
  await go(page, "#mare/hoje");
  assert.deepEqual(await look(), ["ink", "dracula"]);
  const palette = () => page.evaluate(() => appearance.palette);
  assert.equal(await palette(), "Duna");

  // One switch keeps the picture and the Prism of this layout in all of them.
  await openSettings(page);
  const shared = page.locator("[data-action=same-look]");
  assert.equal(await shared.getAttribute("aria-checked"), "false");
  await shared.click();
  for (const layout of ["lago", "caderno"]) {
    await press(page, `choose-${layout}`);
    await page.waitForFunction((layout) => concept === layout, layout);
    assert.equal(await palette(), "Duna");
  }
  await page.evaluate(() => saveAppearance({ palette: "Aurora" }));
  await go(page, "#mare/hoje");
  await reload(page);
  assert.equal(await palette(), "Aurora");
  // Turning it off brings back what each one had.
  await openSettings(page);
  await shared.click();
  await press(page, "choose-lago");
  await page.waitForFunction(() => concept === "lago");
  assert.equal(await palette(), "Musgo");

  // It starts on, with the look of the layout used last.
  await page.evaluate(() => localStorage.removeItem("mizu.look"));
  await go(page, "#caderno/hoje");
  await reload(page);
  assert.equal(await palette(), "Musgo");
}

describe("daily use", { concurrency: 4 }, () => {
  it("edits a habit from today on", () => withStore(checkEditing));
  it("archives a habit and brings it back", () => withStore(checkArchive));
  it("deletes habits and tasks", () => withStore(checkErasing));
  it("plans habits on chosen weekdays", () => withStore(checkWeekdays));
  it("repeats tasks", () => withStore(checkRepeats));
  it("keeps a year of occurrences ready", checkExtension);
  it("offers what was left from earlier days", checkEarlier);
  it("saves and restores a copy", () => withStore(checkCopies));
  it("lists what each copy would change", () => withStore(checkCopyList));
  it("shares one look between the layouts", () => withExamples({}, checkSharedLook));
});
