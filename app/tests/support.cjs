const path = require("node:path");
const { after, before } = require("node:test");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");

const url = pathToFileURL(path.resolve(__dirname, "../ui/index.html")).href;
let browser;

before(async () => {
  const executablePath = process.env.CHROME_PATH;
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
});
after(() => browser.close());

// Stands in for the Rust commands and outlives page reloads. store.rs has its own tests.
function backend(records = { habits: [], tasks: [], series: [], manualDays: [], memos: {} }) {
  const upsert = (list, item) => {
    const index = list.findIndex(({ id }) => id === item.id);
    if (index < 0) {
      list.push(item);
    } else {
      list[index] = { ...item, logs: list[index].logs, notes: list[index].notes };
    }
  };
  const remove = (list, ids) => {
    list.splice(0, list.length, ...list.filter(({ id }) => !ids.includes(id)));
  };
  const sort = (list, ids) => list.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  const commands = {
    frameless: () => state.frameless,
    paint_bars: ({ dark }) => state.bars.push(dark),
    leave: () => {
      state.left += 1;
    },
    load: () => records,
    save_habit: ({ habit }) => upsert(records.habits, { ...habit, logs: {}, notes: {} }),
    save_log: ({ habitId, day, value }) => {
      records.habits.find(({ id }) => id === habitId).logs[day] = value;
    },
    save_note: ({ habitId, day, text }) => {
      const { notes } = records.habits.find(({ id }) => id === habitId);
      notes[day] = text;
      if (!text.trim()) {
        delete notes[day];
      }
    },
    delete_habit: ({ id }) => remove(records.habits, [id]),
    save_task: ({ task }) => upsert(records.tasks, task),
    delete_task: ({ id }) => remove(records.tasks, [id]),
    save_series: ({ series, removed, tasks, cut }) => {
      state.cuts.push(cut);
      upsert(records.series, series);
      remove(records.tasks, removed);
      tasks.forEach((task) => upsert(records.tasks, task));
    },
    extend_series: ({ series, tasks }) => {
      upsert(records.series, series);
      tasks.forEach((task) => upsert(records.tasks, task));
    },
    write_copy: ({ day, contents }) => {
      state.copies.push(contents);
      return `/home/ana/Documentos/Mizu/mizu-${day}.json`;
    },
    write_daily_copy: ({ day, contents }) => {
      state.daily[day] = contents;
    },
    list_copies: () =>
      [
        ...state.copies.map((_, index) => ({
          name: `mizu-${index}.json`,
          saved: Date.UTC(2026, 5, 17, 15, index),
        })),
        ...Object.keys(state.daily).map((day) => ({
          name: `mizu-auto-${day}.json`,
          saved: Date.parse(`${day}T09:00:00-03:00`),
        })),
      ].sort((a, b) => b.saved - a.saved),
    read_copy: ({ name }) =>
      state.daily[name.slice(10, 20)] ?? state.copies[Number(name.match(/\d+/)[0])],
    restore: (args) => {
      Object.assign(records, args.records);
      state.pictures = args.pictures;
    },
    save_memo: ({ day, text }) => {
      records.memos[day] = text;
      if (!text.trim()) {
        delete records.memos[day];
      }
    },
    picture_days: () => state.pictures.map(({ day }) => day),
    load_pictures: ({ day }) =>
      state.pictures.filter((picture) => day === null || picture.day === day),
    save_picture: ({ picture }) => state.pictures.push(picture),
    link_picture: ({ id, task }) => {
      state.pictures.find((picture) => picture.id === id).task = task;
    },
    delete_picture: ({ id }) => remove(state.pictures, [id]),
    looks: () =>
      state.savedLooks.map(({ settings: _, ...look }) => look).sort((a, b) => b.saved - a.saved),
    look_settings: ({ id }) => state.savedLooks.find((look) => look.id === id).settings,
    save_look: ({ look }) => state.savedLooks.push(look),
    rename_look: ({ id, name }) => {
      state.savedLooks.find((look) => look.id === id).name = name;
    },
    delete_look: ({ id }) => remove(state.savedLooks, [id]),
    save_animation: ({ id, piece, data }) => {
      state.animations[id] ??= [];
      state.animations[id][piece] = data;
    },
    animation: ({ id, piece }) => state.animations[id]?.[piece] ?? null,
    keep_animations: ({ used }) => state.kept.push(used),
    open_link: ({ url }) => state.opened.push(url),
    open_folder: ({ guide, inbox }) => {
      state.guide = guide;
      state.inbox ||= inbox;
      return { path: "/home/ana/Documentos/Mizu", days: Object.keys(state.notes) };
    },
    write_days: ({ days }) => {
      state.written.push(Object.keys(days));
      Object.assign(state.notes, days);
    },
    read_inbox: () => state.inbox,
    mark_inbox: ({ before, after }) => {
      const unchanged = state.inbox === before;
      if (unchanged) {
        state.inbox = after;
      }
      return unchanged;
    },
    // `arriving` stands for the changes of the other device, applied when the page asks for them.
    look_at_devices: ({ look, looks }) => {
      state.looks += 1;
      state.sharesLooks = looks;
      state.look = look ?? state.look;
      return {
        ...state.report,
        pending: Boolean(state.arriving),
        look: state.arrivingLooks.length > 0,
      };
    },
    take_looks: () => state.arrivingLooks.splice(0),
    join_devices: () => {
      const days = state.arriving(records) ?? [];
      state.arriving = null;
      return days;
    },
    leave_devices: () => {
      state.looks = 0;
    },
    choose_shared_folder: () => {
      state.failing = "";
    },
    order_habits: ({ ids }) => sort(records.habits, ids),
    order_tasks: ({ ids, day }) => {
      sort(records.tasks, ids);
      records.manualDays.push(day);
    },
    order_by_time: ({ day }) => {
      records.manualDays = records.manualDays.filter((item) => item !== day);
    },
  };
  const state = { records, failing: "", frameless: true, copies: [], pictures: [], opened: [] };
  Object.assign(state, {
    problem: "disk full",
    bars: [],
    left: 0,
    daily: {},
    notes: {},
    written: [],
    inbox: "",
    guide: "",
    cuts: [],
    looks: 0,
    arriving: null,
    look: null,
    sharesLooks: null,
    arrivingLooks: [],
    savedLooks: [],
    animations: {},
    kept: [],
    report: {
      missing: 0,
      waiting: 0,
      more: false,
      problems: [],
      last: null,
      path: "/home/ana/Documentos/Mizu/Sync",
    },
  });
  state.invoke = (command, args) => {
    if (command === state.failing) {
      throw new Error(state.problem);
    }
    return commands[command](args);
  };
  return state;
}

// Two weeks of records seen on Wednesday, 17 June 2026.
function exampleRecords() {
  const icon = { symbol: "drop", tone: 0 };
  const habit = (id, name, unit, goal, step, values) => ({
    ...icon,
    ...{ id, name, unit, step },
    plans: [{ since: "2026-06-04", goal, days: 127, active: true }],
    logs: Object.fromEntries(
      values.map((value, index) => [`2026-06-${String(index + 4).padStart(2, "0")}`, value]),
    ),
    notes: {},
  });
  const task = (id, name, day, time, done = false) => ({
    ...icon,
    ...{ id, name, day, time, done, series: null },
  });
  return {
    habits: [
      habit(
        "study",
        "Estudar Infraestrutura de TI",
        "minutes",
        60,
        15,
        [30, 60, 60, 60, 0, 15, 60, 60, 60, 45, 0, 60, 60, 30],
      ),
      habit(
        "comics",
        "Ler HQs",
        "pages",
        20,
        5,
        [20, 10, 0, 10, 20, 20, 20, 20, 10, 20, 20, 0, 15, 20],
      ),
      habit(
        "draw",
        "Desenhar no Krita",
        "minutes",
        30,
        10,
        [30, 0, 10, 30, 30, 0, 20, 20, 30, 30, 5, 30, 0, 10],
      ),
      habit("jobs", "Buscar emprego", "once", 1, 1, [0, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1]),
    ],
    tasks: [
      task("resume", "Revisar o currículo", "2026-06-17", "09:00", true),
      task("meeting", "Reunião de projeto", "2026-06-17", "14:00"),
      task("market", "Passar no mercado", "2026-06-17", "18:30"),
      task("references", "Organizar referências", "2026-06-17", ""),
      task("portfolio", "Enviar portfólio", "2026-06-18", "10:30"),
    ],
    series: [],
    manualDays: [],
    memos: {},
  };
}

const ready = (page) => page.locator("#app[data-screen], #app [role=alert]").first().waitFor();

async function go(page, route = "") {
  await page.goto(url + route);
  await ready(page);
}

async function reload(page) {
  await page.reload();
  await ready(page);
}

// Opens the interface, runs the checks and fails on page errors or any network request.
async function withPage({ store = backend(), prepare, ...options }, check) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    timezoneId: "America/Sao_Paulo",
    locale: "pt-BR",
    offline: true,
    ...options,
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (/^https?:/.test(request.url())) {
        errors.push(`Unexpected request to ${request.url()}`);
      }
    });
    await (prepare?.(page) ?? page.clock.setFixedTime(new Date("2026-06-17T12:00:00-03:00")));
    await page.exposeFunction("callBackend", store.invoke);
    await page.addInitScript(() => {
      window.windowCalls = [];
      const call = (_, name) => () => window.windowCalls.push(name);
      window.__TAURI__ = {
        app: {
          onBackButtonPress: async (handler) => {
            window.pressBack = handler;
          },
        },
        core: { invoke: (...call) => window.callBackend(...call) },
        window: { getCurrentWindow: () => new Proxy({}, { get: call }) },
      };
    });
    await go(page);
    await check(page);
    if (errors.length) {
      throw new Error(errors.join("\n"));
    }
  } finally {
    await context.close();
  }
}

const withExamples = (options, check) =>
  withPage({ store: backend(exampleRecords()), ...options }, check);

function pngFile(base64) {
  return { name: "fixture.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}

// A square picture with enough detail to notice framing and focus.
async function squarePicture(page) {
  const pixels = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1000;
    canvas.height = 1000;
    const context = canvas.getContext("2d");
    for (let row = 0; row < 20; row++) {
      for (let column = 0; column < 20; column++) {
        context.fillStyle = `hsl(${row * 18} 70% ${30 + column * 2}%)`;
        context.fillRect(column * 50, row * 50, 50, 50);
      }
    }
    return canvas.toDataURL().split(",")[1];
  });
  return pngFile(pixels);
}

// Atmosphere lives in Ajustes, one step to the right of every screen.
async function openSettings(page) {
  if (!(await page.evaluate(() => location.hash.endsWith("/ajustes")))) {
    await page.locator(".settings-link").click();
    await page.locator("#main .modes").waitFor();
    await page.waitForFunction(() => !document.querySelector(".leaving"));
  }
}

async function openAtmosphere(page) {
  await openSettings(page);
  await page.locator("[data-action=customize]").click();
}

// The picture is applied in Ajustes and appears in Hoje.
async function choose(page, name, option) {
  await page.locator(`[data-action=menu-${name}]`).click();
  await page.locator(`#menu [data-action=${option}]`).click();
}

async function openToday(page) {
  await page.locator('nav a[href$="/hoje"]').click();
  await page.locator('#app[data-screen$="/hoje"]').waitFor();
  // The slide settles after the previous screen is gone.
  await page.waitForFunction(() => !document.querySelector("#main").getAnimations().length);
}

// Changes are painted on the next frame.
function painted(page) {
  return page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}

async function adjust(page, key, value) {
  await page.locator(`[name="${key}"]`).evaluate((slider, value) => {
    slider.value = value;
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    slider.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

module.exports = {
  adjust,
  backend,
  choose,
  exampleRecords,
  go,
  openAtmosphere,
  openSettings,
  openToday,
  painted,
  pngFile,
  reload,
  squarePicture,
  withExamples,
  withPage,
};
