const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { backend, exampleRecords, openSettings, reload, withPage } = require("./support.cjs");

// Every check starts on Wednesday, 17 June 2026.
const day = "2026-06-17";

function withFolder(check) {
  const store = backend(exampleRecords());
  return withPage({ store, reducedMotion: "reduce" }, async (page) => {
    await openSettings(page);
    await page.locator("[data-action=folder]").click();
    await page.getByText("/home/ana/Documentos/Mizu", { exact: true }).waitFor();
    await check(page, store);
  });
}

// Runs the turns that the app would take over some seconds.
const turns = (page, count = 1) =>
  page.evaluate(async (count) => {
    for (let turn = 0; turn < count; turn++) {
      while (tending) {
        await new Promise((done) => setTimeout(done, 5));
      }
      await tendFolder();
    }
  }, count);

async function request(page, store, ...lines) {
  store.inbox = `Pedidos\n\n${lines.map((line) => `- [ ] ${line}`).join("\n")}\n`;
  await turns(page, 7);
  return store.inbox.split("\n").slice(2, -1);
}

const taskNamed = (store, name) => store.records.tasks.find((task) => task.name === name);
const comics = (store) => store.records.habits.find(({ id }) => id === "comics").logs[day];

async function checkNotes(page, store) {
  await turns(page);
  const note = store.notes[day];
  assert.match(note, /^---\nmizu: day\ndate: 2026-06-17\n---\n\n# Quarta-feira, 17 de junho\n/);
  assert.match(note, /- \[ \] Estudar Infraestrutura de TI: 30 \/ 60 min \^study\n/);
  assert.match(note, /- \[x\] Buscar emprego \^jobs\n/);
  assert.match(note, /- \[x\] 09:00 Revisar o currículo \^resume\n/);
  // From the first habit to a month ahead.
  const days = Object.keys(store.notes).sort();
  assert.deepEqual([days[0], days.at(-1), days.length], ["2026-06-04", "2026-07-17", 44]);
  assert.match(store.guide, /Entrada\.md/);

  // A change rewrites only the days it touches, including the one a task leaves.
  store.written = [];
  await page.evaluate(() =>
    moveTask(
      tasks.findIndex(({ id }) => id === "market"),
      "2026-06-20",
    ),
  );
  await turns(page);
  assert.deepEqual(store.written, [[day, "2026-06-20"]]);
  assert.doesNotMatch(store.notes[day], /mercado/);
  await turns(page, 2);
  assert.equal(store.written.length, 1);

  // What was written about a day goes along.
  assert.doesNotMatch(store.notes[day], /Anotações/);
  await page.evaluate(() => (location.hash = "lago/agenda"));
  await page.locator("[data-action=day]").click();
  await page.locator("#memo").fill("Um dia calmo");
  await page.evaluate(() => storeMemo());
  await turns(page);
  assert.match(store.notes[day], /## Anotações\n\nUm dia calmo\n/);

  // A note without anything left is emptied, even after the app was closed.
  store.notes["2026-05-01"] = "old";
  await reload(page);
  await turns(page, 2);
  assert.match(store.notes["2026-05-01"], /Nada neste dia/);
}

async function checkRequests(page, store) {
  const answers = await request(
    page,
    store,
    "2026-06-20 9:30 Comprar tinta",
    "Ligar para Ana",
    "+4 ler hqs",
    "+1 ^comics",
    "2026-06-16 +10 Ler HQs",
    "ok ^meeting",
    "ok Desenhar no Krita",
  );
  assert.ok(
    answers.every((line) => line.startsWith("- [x] ")),
    answers.join("\n"),
  );
  assert.equal(taskNamed(store, "Comprar tinta").day, "2026-06-20");
  assert.equal(taskNamed(store, "Comprar tinta").time, "09:30");
  assert.equal(taskNamed(store, "Ligar para Ana").day, day);
  assert.equal(comics(store), 25);
  assert.equal(store.records.habits[1].logs["2026-06-16"], 25);
  assert.equal(taskNamed(store, "Reunião de projeto").done, true);
  assert.equal(store.records.habits[2].logs[day], 30);

  // Marked requests never run again.
  await turns(page, 7);
  assert.equal(comics(store), 25);

  await page.getByText("Pedidos aplicados: 7.").waitFor();
  await page.locator("[data-action=undo]").click();
  await page.evaluate(() => writes);
  assert.equal(comics(store), 20);
  assert.equal(taskNamed(store, "Ligar para Ana"), undefined);
  assert.equal(taskNamed(store, "Reunião de projeto").done, false);
}

async function checkRefusals(page, store) {
  const before = JSON.stringify(store.records);
  const answers = await request(
    page,
    store,
    "+5 Ler livros",
    "2026-06-18 +5 Ler HQs",
    "2026-06-01 +5 Ler HQs",
    "+9999 Ler HQs",
    "2026-02-30 Viajar",
    "25:00 Viajar",
    "ok ^nothing",
    "+muito Ler HQs",
    "a".repeat(71),
  );
  assert.equal(JSON.stringify(store.records), before);
  assert.equal(answers.filter((line) => line.startsWith("- [!] ")).length, 9);
  const reasons = answers.filter((line) => line.startsWith("  - "));
  assert.deepEqual(reasons, [
    "  - Nada encontrado com esse nome ou código.",
    "  - Este hábito não aceita registro nesse dia.",
    "  - Este hábito não aceita registro nesse dia.",
    "  - Informe um número inteiro entre 0 e 9.999.",
    "  - Data ou hora inválida.",
    "  - Data ou hora inválida.",
    "  - Nada encontrado com esse nome ou código.",
    "  - Pedido não reconhecido. Veja os formatos em AGENTS.md.",
    "  - O nome passa de 70 caracteres.",
  ]);

  // Two with the same name need the code.
  await page.evaluate(() => {
    tasks.find(({ id }) => id === "market").name = "Reunião de projeto";
  });
  const [, reason] = await request(page, store, "ok Reunião de projeto");
  assert.equal(reason, "  - Mais de um item com esse nome. Use o código.");

  // A request that could not be stored says so, and the screen goes back.
  store.failing = "save_log";
  const failed = await request(page, store, "+5 Ler HQs");
  assert.deepEqual(failed, ["- [!] +5 Ler HQs", "  - Não foi possível salvar."]);
  assert.equal(await page.evaluate(() => habits[1].logs[today]), 20);
}

// Requests wait for the writer to finish and for the person using the app.
async function checkWaiting(page, store) {
  const count = store.records.tasks.length;
  store.inbox = "- [ ] Compr";
  await turns(page, 4);
  store.inbox = "- [ ] Comprar tinta";
  await turns(page, 4);
  assert.equal(store.records.tasks.length, count);
  await page.evaluate(() => addItem());
  await turns(page, 6);
  assert.equal(store.records.tasks.length, count);
  await page.keyboard.press("Escape");
  await turns(page);
  assert.equal(store.records.tasks.length, count + 1);
  assert.equal(store.inbox, "- [x] Comprar tinta");
}

// Someone writes between the reading and the marks. Nothing is lost and nothing runs twice.
async function checkSharedInbox(page, store) {
  store.failing = "mark_inbox";
  await request(page, store, "+5 Ler HQs");
  assert.equal(comics(store), 25);
  await page.getByText("Não foi possível usar a pasta. O Mizu continua tentando.").waitFor();
  store.inbox += "- [ ] Outra tarefa\n";
  store.failing = "";
  await turns(page, 7);
  assert.equal(comics(store), 25);
  assert.equal(store.inbox, "Pedidos\n\n- [x] +5 Ler HQs\n- [x] Outra tarefa\n");
  assert.ok(taskNamed(store, "Outra tarefa"));
  await page.getByText("/home/ana/Documentos/Mizu", { exact: true }).waitFor();
}

async function checkSwitch() {
  const store = backend(exampleRecords());
  store.inbox = "- [ ] Comprar tinta";
  await withPage({ store }, async (page) => {
    await openSettings(page);
    const toggle = page.locator("[data-action=folder]");
    assert.equal(await toggle.getAttribute("aria-checked"), "false");
    assert.equal(await page.locator("[data-action=page-today]").count(), 0);
    assert.deepEqual([store.notes, store.guide], [{}, ""]);
    await toggle.click();
    await turns(page);
    assert.ok(store.notes[day]);
    await toggle.click();
    store.written = [];
    await page.evaluate(() => setLog(habits[0], today, 60));
    await page.waitForTimeout(2300);
    assert.deepEqual(store.written, []);
    assert.equal(store.inbox, "- [ ] Comprar tinta");
    await reload(page);
    assert.equal(await toggle.getAttribute("aria-checked"), "false");
  });
}

async function checkOpening(page) {
  await page.locator("[data-action=page-today]").click();
  await page.locator(".selected-day", { hasText: "17 de junho" }).waitFor();
  assert.equal(await page.locator("#memo").count(), 1);
  await page.getByTitle("Dias/2026-06-17.md").waitFor();
}

describe("folder of notes", { concurrency: 4 }, () => {
  it("keeps one note per day", () => withFolder(checkNotes));
  it("applies requests and undoes them", () => withFolder(checkRequests));
  it("explains what it refuses", () => withFolder(checkRefusals));
  it("waits for finished requests", () => withFolder(checkWaiting));
  it("shares the inbox with other programs", () => withFolder(checkSharedInbox));
  it("leads to the page of today", () => withFolder(checkOpening));
  it("does nothing while it is off", checkSwitch);
});
