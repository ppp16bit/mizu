// What Hoje lists on a phone: all of it, one kind at a time behind two buttons, or a single kind.
// The choice stays on the device. A wide window always has room for everything.
const homeViews = {
  all: ["Tudo junto", "Hábitos e tarefas na mesma página."],
  tabs: ["Duas abas", "Dois botões alternam entre hábitos e tarefas."],
  habits: ["Foco em hábitos", "As tarefas ficam na Agenda."],
  tasks: ["Foco em tarefas", "Os hábitos ficam na Agenda, em Dia."],
};
const phoneWidth = matchMedia("(max-width: 760px)");
let homeChoice = readHomeChoice();
let homeTab = "habits";

function readHomeChoice() {
  try {
    const choice = localStorage.getItem("mizu.home");
    return Object.hasOwn(homeViews, choice) ? choice : "all";
  } catch {
    return "all";
  }
}

function homeView() {
  return phoneWidth.matches ? homeChoice : "all";
}

function shownAtHome(kind) {
  const view = homeView();
  return view === "all" || (view === "tabs" ? homeTab : view) === kind;
}

// Goes to the tab of this kind. False when Hoje leaves it out.
function openAtHome(kind) {
  if (homeView() === "tabs") {
    homeTab = kind;
  }
  return shownAtHome(kind);
}

// With a focus, the day of Hoje is only what it lists.
function homeSummary() {
  const view = homeView();
  return summary(today, view === "tabs" ? "all" : view);
}

function homeTabs() {
  if (homeView() !== "tabs") {
    return "";
  }
  const tab = (kind, label) => {
    const { done, total } = summary(today, kind);
    return `<button data-action="tab-${kind}" aria-pressed="${kind === homeTab}">
      ${label}${total ? ` <small>${done}/${total}</small>` : ""}</button>`;
  };
  return `<div class="home-tabs">
    <div class="segmented" role="group" aria-label="${t("Lista de Hoje")}">
      ${tab("habits", t("Hábitos"))}${tab("tasks", t("Tarefas"))}</div>
    ${homeTab === "habits" ? habitActions() : taskActions(today)}</div>`;
}

// The buttons already name the list, so its own title is only read aloud.
function homeHeading(title, count, control) {
  return homeView() === "tabs"
    ? `<h2 class="sr-only">${title}</h2>`
    : heading(title, count, control);
}

function showTab(kind) {
  if (kind === homeTab) {
    return;
  }
  homeTab = kind;
  render();
  slideList(app.querySelector(`main .${kind}`), kind === "tasks" ? 1 : -1);
}

function homeButton() {
  return menuButton("home", t("Hoje no celular"), t(homeViews[homeChoice][0]));
}

function homeMenu() {
  return Object.entries(homeViews)
    .map(([key, [name, detail]]) => {
      const chosen = key === homeChoice;
      const contents = `<span><b>${t(name)}</b><small>${t(detail)}</small></span>
        ${chosen ? icon("check", 18) : ""}`;
      return menuRow(`home-${key}`, chosen, contents);
    })
    .join("");
}

function chooseHome(choice) {
  homeChoice = choice;
  try {
    localStorage.setItem("mizu.home", choice);
    storageWarning = "";
  } catch {
    storageWarning = t("Sem acesso ao armazenamento. A escolha vale só até fechar.");
  }
  render();
}

phoneWidth.addEventListener("change", () => {
  if (appearance) {
    render();
  }
});
