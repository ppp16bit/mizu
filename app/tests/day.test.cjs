const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  backend,
  exampleRecords,
  go,
  openSettings,
  reload,
  squarePicture,
  withPage,
} = require("./support.cjs");

// Every check starts on Wednesday, 17 June 2026.
const today = "2026-06-17";
const saved = (page) => page.evaluate(() => (storeMemo(), writes));
const press = (page, action) => page.locator(`[data-action="${action}"]`).first().click();
const thumbs = (page) => page.locator(".memo-pictures img");

function withDay(check, options) {
  const store = backend(exampleRecords());
  return withPage({ store, reducedMotion: "reduce", ...options }, async (page) => {
    await go(page, "#lago/agenda");
    await press(page, "day");
    await check(page, store);
  });
}

async function checkText(page, store) {
  const memo = page.locator("#memo");
  await memo.fill("\nUm dia <b>calmo</b>");
  await page.waitForFunction(() => !unsavedDay);
  await saved(page);
  assert.equal(store.records.memos[today], "\nUm dia <b>calmo</b>");
  // Moving on right after typing keeps each text in its own day.
  await memo.press("End");
  await memo.pressSequentially("!");
  await press(page, "next-day");
  assert.equal(await memo.inputValue(), "");
  await memo.fill("Amanhã");
  await saved(page);
  assert.deepEqual(store.records.memos, {
    [today]: "\nUm dia <b>calmo</b>!",
    "2026-06-18": "Amanhã",
  });
  await memo.fill("  ");
  await saved(page);
  assert.deepEqual(Object.keys(store.records.memos), [today]);

  await reload(page);
  assert.match(
    await page.locator(`.cell .day[data-action="day-${today}"]`).getAttribute("aria-label"),
    /com anotação/,
  );
  assert.equal(await page.locator(".cell .written").count(), 1);
  await press(page, "day");
  assert.equal(await memo.inputValue(), "\nUm dia <b>calmo</b>!");

  // Anything that redraws the screen leaves the writing where it was.
  await memo.focus();
  await page.evaluate(() => document.querySelector("#memo").setSelectionRange(3, 5));
  await page.evaluate(() => render());
  const caret = () => {
    const { id, selectionStart, selectionEnd } = document.activeElement;
    return [id, selectionStart, selectionEnd];
  };
  assert.deepEqual(await page.evaluate(caret), ["memo", 3, 5]);

  store.failing = "save_memo";
  await memo.fill("Perdido");
  await saved(page);
  await page.getByText("Não foi possível salvar a última alteração.").waitFor();
  assert.equal(await memo.inputValue(), "\nUm dia <b>calmo</b>!");
}

async function checkLinks(page, store) {
  await page
    .locator("#memo")
    .fill(
      'Ver https://www.example.com/a?b=1&c="x", (https://b.org) e https://pt.org/Mizu_(água). ' +
        "De novo https://b.org javascript:alert(1) http://",
    );
  assert.deepEqual(await page.locator(".memo-links b").allInnerTexts(), [
    "example.com",
    "b.org",
    "pt.org",
  ]);
  for (const index of [0, 1, 2]) {
    await press(page, `link-${index}`);
  }
  await page.waitForFunction(() => writes);
  assert.deepEqual(store.opened, [
    "https://www.example.com/a?b=1&c=",
    "https://b.org",
    "https://pt.org/Mizu_(água)",
  ]);
  store.failing = "open_link";
  await press(page, "link-1");
  await page.getByText("Não foi possível abrir o link.").waitFor();
}

async function checkPictures(page, store) {
  const picture = await squarePicture(page);
  const input = page.locator("[data-picture]");
  await page.locator("#memo").fill("Texto");
  await input.setInputFiles([picture, { ...picture, name: "other.png" }]);
  await thumbs(page).nth(1).waitFor();
  await saved(page);
  assert.equal(store.pictures.length, 2);
  assert.ok(store.pictures.every(({ day, image }) => day === today && /^data:image/.test(image)));
  assert.equal(await page.locator("#memo").inputValue(), "Texto");

  await input.setInputFiles({ name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await page.getByText("Não foi possível abrir a imagem.").waitFor();

  // A picture can be pasted into the text.
  await page.evaluate(async () => {
    const image = await (await fetch(pictures.list[0].image)).blob();
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([image], "paste.webp", { type: image.type }));
    const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
    document.querySelector("#memo").dispatchEvent(event);
  });
  await thumbs(page).nth(2).waitFor();

  // Each day shows its own.
  await press(page, "next-day");
  assert.equal(await thumbs(page).count(), 0);
  await press(page, "prev-day");
  await thumbs(page).nth(2).waitFor();

  for (const left of [2, 1, 0]) {
    await press(page, "picture-0");
    await press(page, "unpicture-0");
    assert.equal(await thumbs(page).count(), left);
  }
  await saved(page);
  assert.equal(store.pictures.length, 0);
  await press(page, "undo");
  await saved(page);
  assert.equal(await thumbs(page).count(), 1);
  assert.equal(store.pictures.length, 1);

  store.failing = "load_pictures";
  await press(page, "next-day");
  await page.getByText("Não foi possível ler as imagens deste dia.").waitFor();
}

async function checkCopy(page, store) {
  await page.locator("[data-picture]").setInputFiles(await squarePicture(page));
  await thumbs(page).first().waitFor();
  await page.locator("#memo").fill("Guardar isto");
  await openSettings(page);
  store.daily = {};
  await press(page, "copy");
  await page.getByText("Salva em /home/ana").waitFor();
  const copy = JSON.parse(store.copies[0]);
  assert.equal(copy.records.memos[today], "Guardar isto");
  assert.equal(copy.pictures.length, 1);

  // A copy from before the pages is still accepted, and says that it has none.
  const { memos, ...records } = copy.records;
  const old = JSON.stringify({ app: "mizu", version: 3, day: today, records });
  const choose = (contents) =>
    page.locator("[data-copy]").setInputFiles({
      name: "copy.json",
      mimeType: "application/json",
      buffer: Buffer.from(contents),
    });
  const restore = async () => {
    await press(page, "restore");
    await page.locator("dialog[open]").waitFor({ state: "detached" });
  };
  await choose(old);
  await page.locator(".changes").waitFor();
  assert.match(
    await page.locator(".changes").innerText(),
    /Anotações\n17 de jun[^\n]*\nSai\s+Imagens\n17 de jun[^\n]*\nSai/,
  );
  await restore();
  assert.deepEqual([store.records.memos, store.pictures], [{}, []]);
  await choose(store.copies[0]);
  await restore();
  await go(page, "#lago/agenda");
  await press(page, "day");
  await thumbs(page).first().waitFor();
  assert.equal(await page.locator("#memo").inputValue(), "Guardar isto");
}

// Habits and tasks are checked right there, on the day it shows.
async function checkLines(page, store) {
  const line = (name) => page.locator(".habit-row, .task", { hasText: name });
  const box = (name) => line(name).getByRole("checkbox");
  const logs = (id) => store.records.habits.find((habit) => habit.id === id).logs;
  await box("Estudar Infraestrutura de TI").click();
  await saved(page);
  assert.equal(logs("study")[today], 60);
  assert.match(await line("Estudar").getAttribute("class"), /done/);
  // What had been logged comes back.
  await press(page, "undo");
  await saved(page);
  assert.equal(logs("study")[today], 30);
  await box("Ler HQs").click();
  await saved(page);
  assert.equal(logs("comics")[today], 0);

  await box("Reunião de projeto").click();
  await saved(page);
  assert.equal(store.records.tasks.find(({ id }) => id === "meeting").done, true);

  await press(page, "prev-day");
  await box("Buscar emprego").click();
  await line("Desenhar").locator("[data-action^=log-]").click();
  await page.locator("#entry").fill("25");
  await page.locator("dialog [type=submit]").click();
  await saved(page);
  assert.deepEqual([logs("jobs")["2026-06-16"], logs("draw")["2026-06-16"]], [0, 25]);
  assert.equal(logs("jobs")[today], 1);

  // Nothing can be logged ahead.
  await press(page, "today");
  await press(page, "next-day");
  assert.match(await page.innerText(".day-habits"), /Ler HQs\s+Planejado/);
  assert.equal(await box("Ler HQs").count(), 0);
  assert.equal(await box("Enviar portfólio").count(), 1);
}

// The Markdown of the day is read in the app, without another program.
async function checkReading(page, store) {
  await page
    .locator("#memo")
    .fill(
      "# Ideias\n\nUm **bom** dia, *calmo* e ~~longo~~ com `x < 1`.\n2*3*4 e snake_case_aqui\n\n" +
        "- [x] Pão\n  - integral\n1. Leite\n\n> Citação\n\n---\n\n```\n<b>*a*</b>\n```\n" +
        "Ver [a receita](https://b.org/x) e https://example.com/a. <img src=x onerror=alert(1)>",
    );
  await press(page, "read-note");
  const text = page.locator(".reading");
  assert.equal(await page.innerText("#dialog-title"), "Quarta-feira, 17 de junho");
  assert.deepEqual(await text.locator("h2, h3").allInnerTexts(), [
    ...["Hábitos", "Tarefas", "Anotações"],
    "Ideias",
  ]);
  const line = (name) => text.locator("li", { hasText: name });
  assert.equal(await line("Ler HQs").innerText(), "Ler HQs: 20 / 20 pág.");
  assert.match(await line("Ler HQs").getAttribute("class"), /done/);
  assert.equal(await line("Ler HQs").locator(".activity-icon").count(), 1);
  assert.equal(await line("14:00 Reunião").locator(".box").getAttribute("aria-label"), "A fazer");
  const texts = (selector) => text.locator(selector).allInnerTexts();
  assert.deepEqual(await texts("strong, em, del, code"), ["bom", "calmo", "longo", "x < 1"]);
  assert.deepEqual(await texts("blockquote, pre"), ["Citação", "<b>*a*</b>"]);
  assert.match(await text.innerText(), /2\*3\*4 e snake_case_aqui/);
  assert.match(await text.innerText(), /<img src=x onerror=alert\(1\)>/);
  assert.deepEqual([await text.locator("hr").count(), await text.locator("img").count()], [1, 0]);
  assert.equal(await line("integral").evaluate((el) => el.style.getPropertyValue("--depth")), "1");
  assert.doesNotMatch(await text.innerText(), /\^|Entrada\.md/);

  assert.deepEqual(await texts(".text-link"), ["a receita", "https://example.com/a"]);
  await text.getByText("a receita").click();
  await page.waitForFunction(() => writes);
  assert.deepEqual(store.opened, ["https://b.org/x"]);
  store.failing = "open_link";
  await text.getByText("a receita").click();
  await page.locator("dialog .error").getByText("Não foi possível abrir o link.").waitFor();
}

async function checkMidnight(page) {
  await page.locator("#memo").fill("Escrevendo");
  await page.clock.setFixedTime(new Date("2026-06-18T00:01:00-03:00"));
  await page.evaluate(() => refreshDay());
  assert.equal(await page.locator("#memo").getAttribute("data-day"), today);
  await page.evaluate(() => (document.activeElement.blur(), refreshDay()));
  assert.equal(await page.locator("#memo").getAttribute("data-day"), "2026-06-18");
}

describe("page of a day", { concurrency: 3 }, () => {
  it("saves what is written", () => withDay(checkText));
  it("opens the links of the text", () => withDay(checkLinks));
  it("keeps pictures", () => withDay(checkPictures));
  it("checks habits and tasks", () => withDay(checkLines));
  it("reads as Markdown", () => withDay(checkReading));
  it("goes into the copies", () => withDay(checkCopy));
  it("stays in its day while it is written", () => withDay(checkMidnight));
});
