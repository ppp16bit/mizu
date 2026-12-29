const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { backend, exampleRecords, go, reload, withPage } = require("./support.cjs");

const today = "2026-06-17";
const yesterday = "2026-06-16";

function withStore(check, options) {
  const store = backend(exampleRecords());
  return withPage({ store, reducedMotion: "reduce", ...options }, (page) => check(page, store));
}

const press = (page, action) => page.locator(`[data-action="${action}"]`).first().click();
const submit = (page) => page.locator("dialog .submit").click();
const saved = (page) => page.evaluate(() => writes);
const noteArea = (page) => page.locator("dialog .habit-note textarea");
const card = (page, index) => page.locator(`.habit[data-sort="${index}"]`);

async function writeNotes(page, store) {
  const jobs = () => store.records.habits.find(({ id }) => id === "jobs");
  // Buscar emprego is already done today, and writing about it does not change that.
  await press(page, "log-3");
  assert.ok(await page.locator("dialog .submit").evaluate((e) => e === document.activeElement));
  await noteArea(page).fill("Enviei <b>dois</b> currículos");
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "hidden" });
  await card(page, 3).locator(".amount svg").waitFor();
  await saved(page);
  assert.deepEqual(jobs().notes, { [today]: "Enviei <b>dois</b> currículos" });
  assert.equal(jobs().logs[today], 1);
  assert.match(await card(page, 3).locator(".habit-info").getAttribute("aria-label"), /anotação/);
  assert.equal(await card(page, 0).locator(".amount svg").count(), 0);

  // Another day has its own text, and shows the others below.
  await page.evaluate((day) => selectDay(day, "day"), yesterday);
  await page.locator(".day-view").waitFor();
  await press(page, "log-3");
  assert.equal(await noteArea(page).inputValue(), "");
  assert.match(
    await page.innerText(".note-history"),
    /17 de jun\.\s+Enviei <b>dois<\/b> currículos/,
  );
  await noteArea(page).fill("Liguei para a agência\nVoltar na sexta");
  // The button of the record stores the text as well.
  await submit(page);
  await saved(page);
  assert.equal(jobs().notes[yesterday], "Liguei para a agência\nVoltar na sexta");
  assert.equal(jobs().logs[yesterday], 0);
  assert.match(await page.innerText(".day-habits"), /Buscar emprego\s*Liguei para a agência/);

  await reload(page);
  await page.evaluate((day) => selectDay(day, "month"), yesterday);
  await press(page, "month");
  for (const day of [yesterday, today]) {
    await page.locator(`.cell [data-action="day-${day}"] .written`).waitFor();
  }
  await press(page, "log-3");
  await noteArea(page).fill("  ");
  await page.keyboard.press("Escape");
  await page.locator(`.cell [data-action="day-${yesterday}"] .written`).waitFor({
    state: "detached",
  });
  await saved(page);
  assert.deepEqual(Object.keys(jobs().notes), [today]);
}

async function readManyNotes(page) {
  await page.evaluate(() => {
    for (let days = 1; days <= 5; days += 1) {
      habits[0].notes[shift(today, -days)] = `Dia ${days}`;
    }
  });
  await press(page, "log-0");
  // The room that the keyboard of a phone leaves still has the button that saves.
  const [button, note] = ["dialog .submit", "dialog .habit-note"].map((part) => page.locator(part));
  assert.ok((await button.boundingBox()).y < (await note.boundingBox()).y);
  const list = page.locator(".note-history li");
  assert.deepEqual(await list.locator("p").allInnerTexts(), ["Dia 1", "Dia 2", "Dia 3"]);
  await press(page, "all-notes");
  assert.equal(await list.count(), 5);
  assert.equal(await page.locator("[data-action=all-notes]").count(), 0);
}

async function keepNotesOutside(page, store) {
  await page.evaluate((day) => {
    habits[0].notes[day] = "# Redes\n- Capítulo 3\n\nFalta o resumo";
    save("save_note", { habitId: "study", day, text: habits[0].notes[day] });
  }, today);
  const text = await page.evaluate(() => dayText(today));
  assert.match(
    text,
    /30 \/ 60 min \^study\n {2}- Redes\n {2}- Capítulo 3\n {2}- Falta o resumo\n- \[x\] Ler HQs/,
  );
  // The copies hold them, and the ones from before say that they leave.
  const summary = await page.evaluate(async () => {
    const now = await storedRecords();
    const { records, pictures } = JSON.parse(copyText(now));
    const kept = records.habits[0].notes[today];
    const old = structuredClone({ records, pictures });
    for (const habit of old.records.habits) {
      delete habit.notes;
    }
    const copy = parseCopy(JSON.stringify({ app: "mizu", version: 5, day: today, ...old }));
    return { kept, lines: differences(now, copy) };
  });
  assert.match(summary.kept, /Falta o resumo/);
  assert.deepEqual(summary.lines, [
    [
      "Hábitos",
      [{ name: "Estudar Infraestrutura de TI", detail: "Anotações diferentes: 1", count: 1 }],
    ],
  ]);
  assert.equal(store.records.habits[0].logs[today], 30);
}

async function setHours(page, store) {
  const error = page.locator("dialog .error");
  await press(page, "add-habit");
  await page.locator('[name="name"]').fill("Dormir");
  await page.locator('[name="unit"]').selectOption("minutes");
  const [hours, minutes] = ["hours", "minutes"].map((name) => page.locator(`[name="${name}"]`));
  assert.deepEqual([await hours.inputValue(), await minutes.inputValue()], ["1", "0"]);
  for (const [value, rest] of [
    ["0", "0"],
    ["24", "1"],
    ["", ""],
  ]) {
    await hours.fill(value);
    await minutes.fill(rest);
    await submit(page);
    assert.equal(await error.innerText(), "Informe uma meta entre 1 minuto e 24 horas.");
  }
  await minutes.fill("60");
  await submit(page);
  assert.equal(await error.innerText(), "Informe até 24 horas e 59 minutos.");
  await hours.fill("7");
  await minutes.fill("30");
  await submit(page);
  await saved(page);
  const sleep = store.records.habits.at(-1);
  assert.deepEqual([sleep.unit, sleep.step, sleep.plans[0].goal], ["minutes", 30, 450]);
  assert.match(await card(page, 4).innerText(), /0min \/ 7h 30min/);

  await press(page, "log-4");
  await hours.fill("6");
  await press(page, "more");
  await press(page, "more");
  await press(page, "more");
  assert.deepEqual([await hours.inputValue(), await minutes.inputValue()], ["7", "30"]);
  await press(page, "less");
  await submit(page);
  await saved(page);
  assert.equal(sleep.logs[today], 420);
  assert.match(await card(page, 4).innerText(), /7h \/ 7h 30min/);

  // A smaller goal goes back to smaller steps.
  await press(page, "log-4");
  await press(page, "habit-4");
  await hours.fill("0");
  await minutes.fill("45");
  await submit(page);
  await saved(page);
  assert.equal(store.records.habits.at(-1).step, 10);
}

// On a phone the lists are longer than the screen.
async function showsWhatWasAdded(page) {
  const inside = async (selector) => {
    const box = await page.locator(selector).boundingBox();
    const dock = await page.locator(".dock nav").boundingBox();
    return box.y >= 0 && box.y + box.height <= dock.y;
  };
  await page.locator("[data-action=new]").click();
  await page.locator("dialog [data-action=add-task]").click();
  await page.locator('[name="name"]').fill("Regar as plantas");
  await submit(page);
  assert.ok(await inside('.task:has-text("Regar as plantas")'));

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator("[data-action=new]").click();
  await page.locator("dialog [data-action=add-habit]").click();
  await page.locator('[name="name"]').fill("Caminhar");
  await submit(page);
  assert.ok(await inside(".habit:last-child"));
}

describe("habits", { concurrency: 4 }, () => {
  it("keeps a note for each day", () => withStore(writeNotes));
  it("lists the notes of the other days", () => withStore(readManyNotes));
  it("takes the notes to the folder and the copies", () => withStore(keepNotesOutside));
  it("has goals in hours and minutes", () => withStore(setHours));
  it("shows what was added on a phone", () =>
    withStore(showsWhatWasAdded, {
      viewport: { width: 384, height: 832 },
      hasTouch: true,
      isMobile: true,
    }));
  it("keeps a text that was being written when the app is hidden", () =>
    withStore(async (page, store) => {
      await go(page, "#mare/hoje");
      await press(page, "log-0");
      await noteArea(page).fill("Pela metade");
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await saved(page);
      assert.equal(store.records.habits[0].notes[today], "Pela metade");
    }));
});
