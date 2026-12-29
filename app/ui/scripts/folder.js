// A folder of Markdown files in Documentos, for Obsidian and agents. Each day has a note to read and
// requests come in through Entrada.md. The database remains the only source of the records.
const upcomingDays = 30;
const folderPause = 2000;
// Reads in a row without a change before a request counts as finished.
const settledReads = 5;

function savedFolder() {
  try {
    return localStorage.getItem("mizu.folder") === "on";
  } catch {
    return false;
  }
}

let folderOn = savedFolder();
let folderPath = "";
let folderError = "";
let tending = false;
let folderTimer;

let notesChanged = false;
let writtenNotes = new Map();

let inbox = { contents: "", reads: 0 };
let answered = [];

function folderDetail() {
  if (!folderOn) {
    return t("Veja seus dias e crie tarefas fora do Mizu.");
  }
  return folderError || escapeText(shownPath(folderPath));
}

function showFolderDetail() {
  const row = app.querySelector('[data-action="folder"]')?.closest(".setting");
  if (row) {
    row.querySelector("small").innerHTML = folderDetail();
  }
}

function toggleFolder() {
  folderOn = !folderOn;
  folderPath = "";
  folderError = "";
  try {
    localStorage.setItem("mizu.folder", folderOn ? "on" : "off");
    storageWarning = "";
  } catch {
    storageWarning = t("Sem acesso ao armazenamento. A escolha vale só até fechar.");
  }
  render();
  if (folderOn) {
    tendFolder();
  }
}

// Short enough to read and accepted by Obsidian as the name of a block.
function itemCode({ id }) {
  return `^${id.slice(0, 8)}`;
}

function habitWords(habit, day) {
  if (habit.unit === "once") {
    return habit.name;
  }
  // Always in minutes, because `day-note.js` and the requests read the numbers back.
  const goal = goalOn(habit, day);
  return `${habit.name}: ${habit.logs[day] || 0} / ${goal} ${unitLabel(habit, goal)}`;
}

function taskWords({ time, name }) {
  return `${time} ${name}`.trim();
}

// Below its habit, one item for each line, whatever marks it already had.
function noteLines(text) {
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*+]\s+|#+\s+)?/, "").trim())
    .filter(Boolean)
    .map((line) => `  - ${line}`);
}

function dayText(day) {
  const text = memos[day];
  const line = (done, text, item) => `- [${done ? "x" : " "}] ${text} ${itemCode(item)}`;
  const section = (title, lines) =>
    `## ${title}\n\n${lines.length ? lines.join("\n") : t("Nada neste dia.")}\n`;
  const habitLines = habitsOn(day).flatMap((habit) => [
    line(finished(habit, day), habitWords(habit, day), habit),
    ...noteLines(habit.notes[day] ?? ""),
  ]);
  const taskLines = tasksOn(day).map((task) => line(task.done, taskWords(task), task));
  return [
    `# ${longDate(day)}\n`,
    section(t("Hábitos"), habitLines),
    section(t("Tarefas"), taskLines),
    ...(text ? [`## ${t("Anotações")}\n\n${text.trim()}\n`] : []),
  ].join("\n");
}

function dayNote(day) {
  const origin = t("Escrito pelo Mizu. Para mudar algo, use {file}.", { file: "Entrada.md" });
  return `---\nmizu: day\ndate: ${day}\n---\n\n${dayText(day)}\n${origin}\n`;
}

// Every day since the first habit, up to a month ahead, and any other with something in it.
function noteDays() {
  const last = shift(today, upcomingDays);
  const starts = habits.map(({ plans }) => plans[0].since);
  const days = new Set([
    ...writtenNotes.keys(),
    ...Object.keys(memos),
    ...habits.flatMap(({ logs, notes }) => [...Object.keys(logs), ...Object.keys(notes)]),
    ...tasks.map(({ day }) => day).filter((day) => day <= last),
  ]);
  for (let day = [today, ...starts].sort()[0]; day <= last; day = shift(day, 1)) {
    days.add(day);
  }
  return days;
}

function folderGuide() {
  const file = "Entrada.md";
  return `# Mizu

${t("Esta pasta é do Mizu, um organizador de hábitos e tarefas.")}

- \`Dias/\`: ${t("um arquivo por dia, só para leitura. O Mizu substitui o que for escrito ali.")}
- \`${file}\`: ${t("o lugar dos pedidos, um por linha.")}

## ${t("Pedidos")}

\`\`\`
- [ ] 2026-12-26 14:00 ${t("Nova tarefa")}
- [ ] +20 ${t("Nome do hábito")}
- [ ] ok ^a81c03f2
\`\`\`

- ${t("O primeiro cria uma tarefa. Sem data, ela fica em hoje. A hora é opcional.")}
- ${t("O segundo soma ao registro do hábito. Uma data antes do sinal escolhe outro dia.")}
- ${t("O terceiro conclui uma tarefa ou um hábito, pelo nome no dia ou pelo código do arquivo.")}

${t("Com o app aberto, o Mizu aplica os pedidos segundos depois da última mudança e marca a linha com [x]. Se algo estiver errado, marca com [!] e explica logo abaixo. Para tentar de novo, corrija a linha e volte para [ ].")}

${t("Por aqui não dá para apagar nem editar registros.")}
`;
}

async function openFolder() {
  const guide = folderGuide();
  const intro = t("Escreva um pedido por linha. Os formatos estão em {file}.", {
    file: "AGENTS.md",
  });
  const { path, days } = await invoke("open_folder", { guide, inbox: `${intro}\n\n` });
  writtenNotes = new Map(days.map((day) => [day, ""]));
  notesChanged = true;
  folderPath = path;
}

async function writeNotes() {
  // A change made while the files are written counts for the next time.
  notesChanged = false;
  try {
    await writes;
    const changed = [];
    for (const [index, day] of [...noteDays()].entries()) {
      // Years of notes take a while to compare, so let the interface answer in between.
      if (index % 50 === 49) {
        await new Promise((done) => setTimeout(done));
      }
      const note = dayNote(day);
      if (writtenNotes.get(day) !== note) {
        changed.push([day, note]);
      }
    }
    if (changed.length) {
      await invoke("write_days", { days: Object.fromEntries(changed) });
      changed.forEach(([day, note]) => writtenNotes.set(day, note));
    }
  } catch (error) {
    notesChanged = true;
    throw error;
  }
}

function findItem(words, named, all) {
  const plain = (text) => text.normalize("NFC").toLowerCase();
  const found = words.startsWith("^")
    ? all.filter((item) => itemCode(item) === words)
    : named.filter(({ name }) => plain(name) === plain(words));
  if (found.length !== 1) {
    throw new Error(
      found.length
        ? t("Mais de um item com esse nome. Use o código.")
        : t("Nada encontrado com esse nome ou código."),
    );
  }
  return found[0];
}

function checkLog(habit, day, value) {
  if (day > today || !planOn(habit, day)?.active) {
    throw new Error(t("Este hábito não aceita registro nesse dia."));
  }
  if (value > 9999) {
    throw new Error(t("Informe um número inteiro entre 0 e 9.999."));
  }
}

function requestLog(habit, day, value) {
  checkLog(habit, day, value);
  const before = habit.logs[day] || 0;
  return { stored: setLog(habit, day, value), undo: () => setLog(habit, day, before) };
}

function requestDone(words, day) {
  const item = findItem(words, [...tasksOn(day), ...habitsOn(day)], [...tasks, ...habits]);
  if (item.plans) {
    return requestLog(item, day, Math.max(item.logs[day] || 0, goalOn(item, day)));
  }
  const mark = (done) => {
    item.done = done;
    return saveTask(item);
  };
  const before = item.done;
  return { stored: mark(true), undo: () => mark(before) };
}

function checkName(name) {
  if ([...name].length > 70) {
    throw new Error(t("O nome passa de 70 caracteres."));
  }
}

function requestTask(name, day, time, done = false) {
  checkName(name);
  const icon = { symbol: "list-checks", tone: tasks.length % 4 };
  const task = { id: newId(), name, day, time, done, series: null, ...icon };
  tasks.push(task);
  const undo = () => {
    tasks = tasks.filter((other) => other !== task);
    save("delete_task", { id: task.id });
  };
  return { stored: saveTask(task), undo };
}

// Applies one request and returns how to undo it. What it refuses is explained by the error.
function applyRequest(text) {
  const [, day = today, hour = "", words] = text.match(
    /^(?:(\d{4}-\d{2}-\d{2})\s+)?(?:(\d{1,2}:\d{2})\s+)?(.+)$/,
  );
  const time = hour.padStart(hour && 5, "0");
  const date = new Date(day);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== day ||
    day < "1900" ||
    !/^(([01]\d|2[0-3]):[0-5]\d)?$/.test(time)
  ) {
    throw new Error(t("Data ou hora inválida."));
  }
  const [, sum, habitName] = words.match(/^\+(\d{1,4})\s+(.+)$/) ?? [];
  if (sum) {
    const current = habits.filter((habit) => !archived(habit));
    const habit = findItem(habitName, current, habits);
    const total = (habit.logs[day] || 0) + Number(sum);
    return requestLog(habit, day, habit.unit === "once" ? Math.min(total, 1) : total);
  }
  const [, finishedName] = words.match(/^ok\s+(.+)$/i) ?? [];
  if (finishedName) {
    return requestDone(finishedName, day);
  }
  if (/^[+^]/.test(words)) {
    throw new Error(
      t("Pedido não reconhecido. Veja os formatos em {file}.", { file: "AGENTS.md" }),
    );
  }
  return requestTask(words, day, time);
}

// A form, a menu or a drag points to the records on screen, so requests wait for it to end.
function busy() {
  return dialog.open || picker.open || shownMenu || sorting || dragged !== null || joining;
}

async function answerInbox() {
  const contents = await invoke("read_inbox");
  if (!answered.length) {
    inbox = { contents, reads: contents === inbox.contents ? inbox.reads + 1 : 0 };
    const requests = contents.split("\n").filter((line) => /^\s*[-*] \[ \] +\S/.test(line));
    if (!requests.length || inbox.reads < settledReads || busy()) {
      return;
    }
    const undos = [];
    for (const line of requests) {
      const text = line.replace(/^\s*[-*] \[ \]/, "").trim();
      try {
        const { stored, undo } = applyRequest(text);
        if (!(await stored)) {
          throw new Error(t("Não foi possível salvar."));
        }
        undos.unshift(undo);
        answered.push([line, line.replace("[ ]", "[x]")]);
      } catch (error) {
        answered.push([line, `${line.replace("[ ]", "[!]").trimEnd()}\n  - ${error.message}`]);
      }
    }
    render();
    if (undos.length) {
      const message = t("Pedidos aplicados: {count}.", { count: undos.length });
      showToast(message, () => undos.forEach((undo) => undo()));
    }
  }
  // What was applied is marked before anything else is read, so no request runs twice. If someone
  // wrote to the file meanwhile, the next turn marks its new contents.
  const lines = contents.split("\n");
  for (const [line, answer] of answered) {
    const index = lines.indexOf(line);
    if (index >= 0) {
      lines[index] = answer;
    }
  }
  if (await invoke("mark_inbox", { before: contents, after: lines.join("\n") })) {
    answered = [];
  }
}

async function tendFolder() {
  clearTimeout(folderTimer);
  if (tending || !folderOn) {
    return;
  }
  tending = true;
  let problem = "";
  try {
    if (!folderPath) {
      await openFolder();
    }
    if (notesChanged) {
      await writeNotes();
    }
    await answerInbox();
  } catch (error) {
    // Android refuses the files that another app or an earlier installation wrote.
    problem =
      onAndroid && /os error (1|13)\b/.test(error)
        ? t(
            "Os arquivos da pasta são de outro app ou de outra instalação. Renomeie Download/Mizu para o Mizu criar uma nova.",
          )
        : t("Não foi possível usar a pasta. O Mizu continua tentando.");
    if (!folderError) {
      console.error("folder", error);
    }
    // The next turn prepares it again, in case it was renamed or erased.
    folderPath = "";
  }
  folderError = problem;
  tending = false;
  showFolderDetail();
  if (folderOn) {
    folderTimer = setTimeout(tendFolder, folderPause);
  }
}
