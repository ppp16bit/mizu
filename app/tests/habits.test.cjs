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
  await press(page, "write-note");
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

async function readFormattedNotes(page, store) {
  await page.evaluate((day) => {
    habits[0].notes[day] = "## DNS\n- [x] zonas\n\nVer https://b.org";
    habits[0].notes[today] = "Falta **muito**";
  }, yesterday);
  await press(page, "log-0");
  const text = page.locator("dialog .habit-note .memo-text");
  assert.equal(await text.locator("strong").innerText(), "muito");
  assert.equal(await noteArea(page).count(), 0);
  // A press opens the source, and the check formats it again.
  await text.click();
  assert.equal(await noteArea(page).inputValue(), "Falta **muito**");
  await noteArea(page).fill("- Falta *pouco*");
  await press(page, "format-note");
  assert.equal(await text.locator("li em").innerText(), "pouco");
  await saved(page);
  assert.equal(store.records.habits[0].notes[today], "- Falta *pouco*");
  await press(page, "write-note");
  await noteArea(page).fill("");
  assert.equal(await page.locator("dialog .note-mode button").count(), 0);

  // A link in another note opens without leaving the window or saving the record.
  const other = page.locator(".note-history li").first();
  assert.equal(await other.locator("h3").innerText(), "DNS");
  await other.locator(".text-link").click();
  await page.waitForFunction(() => writes);
  assert.deepEqual(store.opened, ["https://b.org"]);
  store.failing = "open_link";
  await other.locator(".text-link").click();
  await page.locator("dialog .error", { hasText: "Não foi possível abrir o link." }).waitFor();
  store.failing = "";

  // Anywhere else on the note opens its day.
  await other.locator("h3").click();
  await page.locator(".day-view").waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.deepEqual(await page.evaluate(() => [selectedDay, location.hash]), [
    yesterday,
    "#lago/agenda",
  ]);
  assert.match(await page.innerText(".day-habits em"), /^DNS zonas Ver https:\/\/b\.org$/);
  await page.goBack();
  await page.locator(".habit").first().waitFor();
}

async function findNotes(page) {
  const found = page.locator(".found-notes li");
  const search = page.locator(".note-search input");
  const status = page.locator("dialog [role=status]");
  await go(page, "#lago/agenda");
  await press(page, "search-notes");
  assert.match(await status.innerText(), /aparece aqui/);
  await page.keyboard.press("Escape");

  await page.evaluate((yesterday) => {
    memos[today] = "# Casa\nComprar <b>pão</b> e **maçã** com [[#^study|Estudar]]";
    memos["2025-12-30"] = `${"Um dia comprido. ".repeat(20)}No fim, maca de hospital.`;
    habits[1].notes[yesterday] = "Pao de queijo na leitura";
  }, yesterday);
  await press(page, "search-notes");
  // Without words, everything from the newest to the oldest.
  assert.equal(await found.count(), 3);
  await search.fill("PAO");
  assert.deepEqual(await found.locator("b").allInnerTexts(), ["Anotações", "Ler HQs"]);
  assert.deepEqual(await found.locator("mark").allInnerTexts(), ["pão", "Pao"]);
  assert.match(
    await found.first().innerText(),
    /Casa Comprar <b>pão<\/b> e maçã com Estudar Infra/,
  );
  await search.fill("maçã  hosp");
  assert.equal(await found.count(), 1);
  assert.match(await found.innerText(), /2025\s+….*No fim, maca de hospital\.$/s);
  await search.fill("nada disso");
  assert.equal(await found.count(), 0);
  assert.equal(await status.innerText(), "Nenhuma anotação com essas palavras.");

  // The text of a habit opens in its record, on that day.
  await search.fill("queijo");
  await found.locator("button").click();
  assert.match(await page.innerText("dialog .record"), /Ler HQs\s+Terça-feira, 16 de junho/);
  assert.equal(await page.innerText("dialog .habit-note .memo-text"), "Pao de queijo na leitura");
  await page.keyboard.press("Escape");
  await press(page, "search-notes");
  await search.fill("hospital");
  await found.locator("button").click();
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.match(await page.innerText(".memo-text"), /hospital/);

  await page.evaluate(() => {
    for (let days = 0; days < 60; days += 1) {
      memos[shift("2026-01-01", days)] = `Dia ${days}`;
    }
  });
  await press(page, "search-notes");
  assert.equal(await found.count(), 50);
  assert.match(await status.innerText(), /As 50 mais recentes/);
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
  it("formats the notes and opens their days", () => withStore(readFormattedNotes));
  it("finds what was written", () => withStore(findNotes));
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
