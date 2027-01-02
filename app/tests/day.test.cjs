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
  assert.equal(await page.innerText(".memo-text"), "Um dia <b>calmo</b>!");
  await press(page, "write-memo");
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
    await page.locator(".memo-link").nth(index).click();
  }
  await page.waitForFunction(() => writes);
  assert.deepEqual(store.opened, [
    "https://www.example.com/a?b=1&c=",
    "https://b.org",
    "https://pt.org/Mizu_(água)",
  ]);
  store.failing = "open_link";
  await page.locator(".memo-link").nth(1).click();
  await page.getByText("Não foi possível abrir o link.").waitFor();
}

async function checkPictures(page, store) {
  const picture = await squarePicture(page);
  const input = page.getByLabel("Adicionar imagem");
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
  assert.equal(await page.innerText(".memo-text"), "Guardar isto");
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
  await page.locator('dialog [name="minutes"]').fill("25");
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
  // It stands for the whole day, so it sits beside the date and only in this view.
  const open = page.locator(".period [data-action=read-note]");
  await press(page, "week");
  assert.equal(await open.count(), 0);
  await press(page, "day");
  await open.click();
  const text = page.locator("dialog .reading");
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

// The text is formatted until someone writes in it, on the page or beside its Markdown.
async function checkWriting(page, store) {
  const memo = page.locator("#memo");
  // The card ends with the ones beside it, and its empty part is a place to write too.
  const ends = () =>
    page.evaluate(() => {
      const bottom = (name) => app.querySelector(name).getBoundingClientRect().bottom;
      return [bottom(".memo"), bottom(".stack > :last-child"), bottom("#memo, .memo-text")];
    });
  const [card, beside, field] = await ends();
  assert.ok(Math.abs(card - beside) < 1 && card - field < 40, `${card} ${beside} ${field}`);
  const text = page.locator("#app .memo-text");
  const focused = () => page.evaluate(() => document.activeElement.dataset.action);
  await memo.fill("Dia **bom**\nhttps://b.org");
  // Leaving with a press still reaches what was pressed.
  await page.locator(".task", { hasText: "Passar no mercado" }).getByRole("checkbox").click();
  await text.waitFor();
  assert.equal(await text.locator("strong").innerText(), "bom");
  await saved(page);
  assert.equal(store.records.tasks.find(({ id }) => id === "market").done, true);
  await text.locator(".text-link").click();
  await page.waitForFunction(() => writes);
  assert.deepEqual(store.opened, ["https://b.org"]);
  assert.equal(await memo.count(), 0);

  const { width, height } = await text.boundingBox();
  await text.click({ position: { x: width / 2, y: height - 10 } });
  await memo.press("Escape");
  await page.locator("[data-action=write-memo]").dblclick();
  await page.keyboard.type("!");
  await memo.press("Escape");
  assert.equal(await text.innerText(), "Dia bom\nhttps://b.org!");
  assert.equal(await focused(), "write-memo");
}

// The pencil opens the source of the day, and what changes there changes the records.
async function checkSource(page, store) {
  await page.locator("#memo").fill("Só para ler");
  await page.locator("#memo").press("Escape");
  await press(page, "read-note");
  assert.match(await page.innerText("dialog .reading"), /Anotações\s+Só para ler/);
  const source = page.locator(".note-source");
  const edit = () => page.locator("dialog [data-action=edit-note]").dblclick();
  const finish = () => page.locator("dialog [data-action=save-note]").click();
  const task = (id) => store.records.tasks.find((item) => item.id === id);
  const habit = (id) => store.records.habits.find((item) => item.id === id);
  await edit();
  const before = [
    ...["## Hábitos", ""],
    "- [ ] Estudar Infraestrutura de TI: 30 / 60 min",
    ...["- [x] Ler HQs: 20 / 20 pág.", "- [ ] Desenhar no Krita: 10 / 30 min"],
    ...["- [x] Buscar emprego", "", "## Tarefas", ""],
    ...["- [x] 09:00 Revisar o currículo", "- [ ] 14:00 Reunião de projeto"],
    ...["- [ ] 18:30 Passar no mercado", "- [ ] Organizar referências"],
  ].join("\n");
  assert.equal(await source.inputValue(), before);
  assert.equal(await source.evaluate((element) => element === document.activeElement), true);

  const untouched = structuredClone(store.records);
  const change = async (from, to) => {
    assert.ok((await source.inputValue()).includes(from));
    await source.fill((await source.inputValue()).replace(from, to));
  };
  // A mistake changes nothing and points at its line.
  for (const [from, to, message] of [
    ["18:30", "25:00", /hora inválida.*25:00 Passar/],
    ["20 / 20", "20 / 25", /meta e a unidade/],
    ["20 / 20 pág.", "muito", /número inteiro/],
    ["- [x] Buscar emprego\n", "", /hábito não sai por aqui.*Buscar emprego/],
    ["## Tarefas", "## Outra", /abaixo de ## Hábitos ou ## Tarefas/],
    ["Organizar", "x".repeat(70), /70 caracteres/],
  ]) {
    await source.fill(before);
    await change("30 / 60", "45 / 60");
    await change(from, to);
    await finish();
    assert.match(await page.innerText("dialog .error"), message);
  }
  await saved(page);
  assert.deepEqual(store.records, untouched);

  await source.fill(before);
  await change("[ ] Estudar Infraestrutura de TI: 30", "[ ] Estudar Infraestrutura de TI: 45");
  await change("[x] Ler HQs", "[ ] Ler HQs");
  await change("[ ] Desenhar no Krita", "[x] Desenhar");
  await change("[ ] 14:00 Reunião de projeto", "[x] 15:00 Reunião geral");
  await change("- [ ] 18:30 Passar no mercado\n", "");
  await source.press("End");
  await page.keyboard.type("\n8:15 Pagar a conta\n- [x] Regar");
  await change("- [x] Buscar emprego", "- [x] Buscar emprego\n- [ ] Caminhar: 5 / 20 min");
  await finish();
  await saved(page);
  assert.deepEqual(
    ["study", "comics", "draw", "jobs"].map((id) => habit(id).logs[today]),
    [45, 0, 30, 1],
  );
  assert.equal(habit("draw").name, "Desenhar");
  const walk = store.records.habits.at(-1);
  assert.deepEqual([walk.name, walk.unit, walk.plans[0].goal], ["Caminhar", "minutes", 20]);
  assert.equal(walk.logs[today], 5);
  assert.deepEqual([task("meeting").time, task("meeting").done], ["15:00", true]);
  assert.equal(task("meeting").name, "Reunião geral");
  assert.equal(task("market"), undefined);
  const added = store.records.tasks.slice(-2).map(({ name, time, done }) => [name, time, done]);
  assert.deepEqual(added, [
    ["Pagar a conta", "08:15", false],
    ["Regar", "", true],
  ]);
  assert.deepEqual(store.records.manualDays, []);
  assert.match(await page.innerText("dialog .reading"), /08:15 Pagar a conta/);

  await page.locator("dialog [data-action=undo-note]").click();
  await saved(page);
  await edit();
  assert.equal(await source.inputValue(), before);
  assert.equal(store.records.habits.length, untouched.habits.length);
  assert.equal(store.records.tasks.length, untouched.tasks.length);

  // Moving a line arranges the day by hand, and undoing goes back to the clock.
  await change("- [x] 09:00 Revisar o currículo\n", "");
  await source.press("Control+End");
  await page.keyboard.type("\n- [x] 09:00 Revisar o currículo");
  await finish();
  await saved(page);
  assert.deepEqual(store.records.manualDays, [today]);
  await press(page, "close");
  assert.match(await page.innerText(".tasks li:last-child, .task:last-child"), /Revisar/);
  await press(page, "undo");
  await saved(page);
  assert.deepEqual(store.records.manualDays, []);

  // Closing without the check keeps the records and offers the text back.
  await press(page, "read-note");
  await edit();
  await source.fill(`${before}\n- [ ] Rascunho`);
  await page.keyboard.press("Escape");
  await page.getByText("Edição descartada.").waitFor();
  assert.equal(store.records.tasks.length, untouched.tasks.length);
  await press(page, "undo");
  assert.match(await source.inputValue(), /Rascunho$/);

  // What could not be stored does not offer an undo.
  store.failing = "save_task";
  await finish();
  await page.locator("dialog .sheet").waitFor({ state: "hidden" });
  await page.getByText("Não foi possível salvar a última alteração.").waitFor();
  assert.doesNotMatch(await page.innerText("#app"), /Rascunho/);
  assert.equal(await page.locator("#toast").isVisible(), false);
}

// "@" links the text to a task of the day, and a picture can belong to one.
async function checkMentions(page, store) {
  const memo = page.locator("#memo");
  const options = page.locator(".mentions [role=option]");
  await memo.focus();
  await memo.pressSequentially("ana@casa ");
  assert.equal(await options.count(), 0);
  await memo.pressSequentially("Levar slides @");
  // The tasks of the day come first, and then its habits.
  assert.equal(await options.count(), 8);
  await memo.pressSequentially("p");
  await memo.press("ArrowDown");
  assert.match(await page.locator('.mentions [aria-selected="true"]').innerText(), /mercado/);
  await memo.press("Escape");
  assert.equal(await options.count(), 0);
  await memo.pressSequentially("roj");
  await memo.press("Enter");
  assert.equal(await memo.inputValue(), "ana@casa Levar slides [[#^meeting|Reunião de projeto]] ");
  await memo.pressSequentially("e @merc");
  await options.first().click();
  assert.match(await memo.inputValue(), /e \[\[#\^market\|Passar no mercado\]\] $/);

  await memo.press("Escape");
  const marks = page.locator(".memo-text .mention");
  assert.deepEqual(await marks.allInnerTexts(), ["Reunião de projeto", "Passar no mercado"]);
  // The mark follows the task, and an erased one leaves its name.
  await marks.first().click();
  await page.locator("dialog [name=name]").fill("Reunião geral");
  await page.locator("dialog [type=submit]").click();
  assert.equal(await marks.first().innerText(), "Reunião geral");
  await page.evaluate(() => removeTask(tasks.find(({ id }) => id === "market")));
  assert.equal(await marks.count(), 1);
  assert.match(await page.innerText(".memo-text"), /e Passar no mercado/);

  await page.locator("[data-picture]").setInputFiles(await squarePicture(page));
  await thumbs(page).first().waitFor();
  assert.equal(await page.locator(".memo-pictures").innerText(), "Imagens");
  await press(page, "picture-0");
  // The tasks follow the order of the day, after the choice of none.
  assert.deepEqual(await page.locator(".task-choice b").allInnerTexts(), [
    ...["Nenhuma", "Revisar o currículo", "Reunião geral", "Organizar referências"],
  ]);
  await page.locator('.task-choice [value="references"]').check();
  await press(page, "close");
  // The text does not mention this task, so it comes below.
  assert.equal(await page.innerText(".memo-pictures"), "Organizar referências");
  await saved(page);
  assert.equal(store.pictures[0].task, "references");
  await reload(page);
  await press(page, "day");
  await page.locator(".memo-pictures .thumbs").waitFor();
  await press(page, "picture-0");
  await page.locator('.task-choice [value=""]').check();
  await press(page, "close");
  await saved(page);
  assert.equal(await page.innerText(".memo-pictures"), "Imagens");
  assert.equal(store.pictures[0].task, null);
}

// A habit is linked like a task, and opens its record of that day.
async function checkHabitMentions(page, store) {
  const memo = page.locator("#memo");
  await memo.focus();
  await memo.pressSequentially("Terminei o volume, @hqs");
  const option = page.locator(".mentions [role=option]");
  assert.match(await option.innerText(), /Ler HQs\s*Hábito/);
  await memo.press("Enter");
  assert.equal(await memo.inputValue(), "Terminei o volume, [[#^comics|Ler HQs]] ");
  await memo.press("Escape");
  const mark = page.locator(".memo-text .mention");
  assert.equal(await mark.getAttribute("class"), "mention done");
  await mark.click();
  assert.match(await page.innerText("dialog .record"), /Ler HQs/);
  await page.keyboard.press("Escape");
  await saved(page);
  assert.match(store.records.memos["2026-06-17"], /\^comics/);
  // Nothing can be logged on a day ahead.
  await page.evaluate(() => {
    memos["2026-06-18"] = "Ler [[#^comics|Ler HQs]] e [[#^gone|Apagado]]";
    selectDay("2026-06-18");
  });
  assert.equal(await page.locator(".memo-text button.mention").count(), 0);
  assert.match(await page.innerText(".memo-text"), /^Ler\s+Ler HQs\s+e Apagado$/);
}

// Many pictures of a task become a few small ones at the right of the line that mentions it.
async function checkThumbs(page, store) {
  const link = "[[#^meeting|Reunião de projeto]]";
  await page.locator("#memo").fill(`Slides para ${link}\n\nDepois de ${link}`);
  await page.locator("#memo").press("Escape");
  const picture = await squarePicture(page);
  await page.locator("[data-picture]").setInputFiles(Array(5).fill(picture));
  await page.locator(".memo-pictures", { hasText: "+2" }).waitFor();
  await page.evaluate(() => {
    pictures.list.forEach((item, index) => (item.task = index < 4 ? "meeting" : null));
    showPictures();
  });
  const line = page.locator(".memo-text p").first();
  const buttons = line.locator(".thumbs button");
  assert.equal(await page.locator(".memo-text .mention").count(), 2);
  assert.equal(await page.locator(".memo-text .thumbs").count(), 1);
  assert.deepEqual(await buttons.allInnerTexts(), ["", "", "", "+1"]);
  assert.equal(
    await buttons.nth(1).getAttribute("aria-label"),
    "Imagens de Reunião de projeto, 2 / 4",
  );
  assert.equal(await thumbs(page).count(), 1);
  // They end where the text ends, on the line of the mention.
  const [text, last, mention] = await Promise.all(
    [line, buttons.last(), line.locator(".mention")].map((part) => part.boundingBox()),
  );
  assert.ok(Math.abs(text.x + text.width - last.x - last.width) < 2);
  assert.ok(Math.abs(mention.y + mention.height / 2 - last.y - last.height / 2) < 5);

  // Each opens itself with the others at hand, and closing goes back to it.
  await buttons.nth(1).focus();
  await page.keyboard.press("Enter");
  const strip = page.locator(".picture-strip button");
  assert.equal(await strip.count(), 4);
  assert.equal(await strip.nth(1).getAttribute("aria-current"), "true");
  await strip.nth(2).click();
  // It opens over the whole window, and leaving goes back to this one.
  const full = page.locator("#full-picture");
  for (const leave of [() => page.keyboard.press("Escape"), () => full.click()]) {
    await page.getByRole("button", { name: "Expandir imagem" }).click();
    const { width, height } = await full.boundingBox();
    assert.deepEqual({ width, height }, page.viewportSize());
    await leave();
    await full.waitFor({ state: "hidden" });
    assert.equal(await page.locator(".task-choice").isVisible(), true);
  }
  await page.locator('.task-choice [value=""]').check();
  await saved(page);
  assert.equal(store.pictures[2].task, null);
  await press(page, "close");
  assert.equal(await buttons.count(), 3);
  assert.equal(await thumbs(page).count(), 2);

  // While the text is open its marks are only text, so the pictures wait below.
  await press(page, "write-memo");
  assert.equal(await page.locator(".memo-pictures .thumbs").count(), 2);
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
  it("formats the text and edits it", () => withDay(checkWriting));
  it("links texts and pictures to tasks", () => withDay(checkMentions));
  it("links the text to habits", () => withDay(checkHabitMentions));
  it("puts pictures beside the text", () => withDay(checkThumbs));
  it("edits the day as Markdown", () => withDay(checkSource));
  it("goes into the copies", () => withDay(checkCopy));
  it("stays in its day while it is written", () => withDay(checkMidnight));
});
