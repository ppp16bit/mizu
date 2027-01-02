const categories = {
  Estudos: {
    "graduation-cap": "Formatura",
    notebook: "Caderno",
    pencil: "Lápis",
    student: "Estudante",
    exam: "Prova",
    calculator: "Calculadora",
    brain: "Cérebro",
    "chalkboard-teacher": "Aula",
  },
  Leitura: {
    "book-open": "Livro aberto",
    books: "Livros",
    bookmark: "Marcador",
    newspaper: "Jornal",
    eyeglasses: "Óculos",
    article: "Artigo",
    chats: "HQs e quadrinhos",
    "book-bookmark": "Livro marcado",
  },
  Criatividade: {
    "paint-brush": "Pincel",
    palette: "Paleta",
    "pen-nib": "Desenhar",
    camera: "Fotografia",
    scissors: "Recorte",
    "music-notes": "Música",
    "film-strip": "Filme",
    lightbulb: "Ideia",
  },
  Carreira: {
    briefcase: "Trabalho e emprego",
    "magnifying-glass": "Busca",
    "file-text": "Currículo",
    "chart-line-up": "Resultados",
    handshake: "Acordo",
    "users-three": "Equipe",
    "presentation-chart": "Reunião",
    envelope: "E-mail",
  },
  Lazer: {
    "game-controller": "Jogos FACEIT",
    headphones: "Fones",
    "soccer-ball": "Futebol",
    bicycle: "Bicicleta",
    mountains: "Trilha",
    airplane: "Viagem",
    tent: "Acampamento",
    "puzzle-piece": "Quebra-cabeça",
  },
  Tecnologia: {
    stack: "Infraestrutura",
    "terminal-window": "Terminal",
    desktop: "Computador",
    code: "Programação",
    "hard-drives": "Servidores",
    circuitry: "Eletrônica",
    "wifi-high": "Rede",
    database: "Banco de dados",
  },
  Rotina: {
    drop: "Água",
    coffee: "Café",
    plant: "Planta",
    "sneaker-move": "Caminhada",
    barbell: "Academia",
    basket: "Mercado",
    moon: "Sono",
    heart: "Saúde",
    "list-checks": "Tarefas",
    folder: "Organizar",
    sun: "Manhã",
    house: "Casa",
  },
};
const iconNames = Object.assign({}, ...Object.values(categories));
const picker = document.querySelector("#picker");
let iconDraft;
let onPick;
let formIcon;

function vector(key, weight = "regular") {
  return `<svg aria-hidden="true" viewBox="0 0 256 256" fill="currentColor">
    ${activityPaths[key][weight]}</svg>`;
}

const iconStyles = { regular: "Outline", fill: "Solid", duotone: "Duotone", soft: "Soft" };

// One style and one color for every activity. "auto" gives each one a tint of the atmosphere.
function symbolColor({ tone = 0 }) {
  const { iconColor } = appearance;
  if (iconColor === "auto") {
    return `var(--tint-${tone})`;
  }
  const accent = accents[iconColor];
  return accent ? `hsl(${accent.hue} 72% 64%)` : iconColor;
}

function activityIcon(item, style = appearance.iconStyle) {
  const weight = style === "soft" ? "duotone" : style;
  const key = item.symbol || "list-checks";
  return `<span class="activity-icon ${style}" data-gesture="${key}"
    style="--symbol-color:${symbolColor(item)}">${vector(key, weight)}</span>`;
}

function iconButton() {
  const mark = `<span class="menu-mark">${activityIcon({ symbol: "drop" })}</span>`;
  return menuButton("icons", t("Ícones"), `${mark} ${iconStyles[appearance.iconStyle]}`);
}

function iconMenu() {
  const { iconStyle, iconColor } = appearance;
  const samples = ["drop", "book-open", "barbell"];
  const styles = Object.entries(iconStyles).map(([style, name]) => {
    const icons = samples.map((symbol, tone) => activityIcon({ symbol, tone }, style));
    const contents = `<span class="icon-samples">${icons.join("")}</span><b>${name}</b>`;
    return menuOption(`iconStyle-${style}`, style === iconStyle, contents, 'class="icon-tile"');
  });
  const color = (action, name, selected, mark) =>
    menuOption(action, selected, mark, `title="${name}" aria-label="${name}"`);
  const custom = iconColor.startsWith("#");
  const colors = [
    color(
      "iconColor-auto",
      t("Automática"),
      iconColor === "auto",
      `<i class="color-sample">${swatches()}</i>`,
    ),
    ...Object.entries(accents).map(([key, { name, hue }]) =>
      color(
        `iconColor-${key}`,
        t(name),
        key === iconColor,
        `<i style="background:hsl(${hue} 72% 64%)"></i>`,
      ),
    ),
    color(
      "icon-color",
      t("Cor personalizada"),
      custom,
      `<i class="any-color" ${custom ? `style="background:${iconColor}"` : ""}>${icon("plus", 16)}</i>`,
    ),
  ];
  return `<h3>${t("Estilo")}</h3>
    <div class="icon-styles" role="group" aria-label="${t("Estilo")}">${styles.join("")}</div>
    <h3>${t("Cor")}</h3>
    <div class="accents" role="group" aria-label="${t("Cor")}">${colors.join("")}
      <input type="color" tabindex="-1" aria-hidden="true" value="${custom ? iconColor : "#4288bf"}"></div>`;
}

function iconField({ tone, symbol = "list-checks" }) {
  formIcon = { tone, symbol };
  return `<button type="button" class="option edit-symbol" data-action="form-icon">
    ${activityIcon(formIcon)} ${t("Alterar ícone")} ${icon("right")}</button>`;
}

function chooseSymbol({ tone, symbol }, callback) {
  onPick = callback;
  iconDraft = { tone, symbol };
  picker.innerHTML = `<div class="sheet">
    <div class="section-title"><h2 id="picker-title">${t("Escolher ícone")}</h2>
      <button type="button" class="icon-button" data-dismiss aria-label="${t("Fechar")}">${icon("close")}</button>
    </div>
    <div class="selected-symbol"></div>
    <div class="fields">
      <input type="search" placeholder="${t("Buscar ícone")}" aria-label="${t("Buscar ícone")}">
      <select aria-label="${t("Categoria de ícones")}"><option value="">${t("Todas")}</option>
        ${Object.keys(categories)
          .map((name) => `<option value="${name}">${t(name)}</option>`)
          .join("")}
      </select>
    </div>
    <div class="library"></div>
    <button type="button" class="primary" data-select>${t("Usar ícone")}</button>
  </div>`;
  updatePicker();
  picker.showModal();
}

// Without accents or capitals.
function plainLetters(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function normalizeTerm(value) {
  return plainLetters(value).trim();
}

function updatePicker() {
  const category = picker.querySelector("select").value;
  const entries = categories[category] || iconNames;
  const search = normalizeTerm(picker.querySelector('[type="search"]').value);
  const results = Object.entries(entries).filter(([key, name]) =>
    normalizeTerm(`${name} ${t(name)} ${key}`).includes(search),
  );
  const library = picker.querySelector(".library");
  library.innerHTML =
    results
      .map(
        ([key, name]) => `<button type="button" title="${t(name)}"
    data-symbol="${key}" aria-label="${t(name)}" aria-pressed="${key === iconDraft.symbol}">
    ${activityIcon({ ...iconDraft, symbol: key })}</button>`,
      )
      .join("") || `<p>${t("Nenhum ícone encontrado. Tente outra categoria ou busca.")}</p>`;
  picker.querySelector(".selected-symbol").innerHTML =
    activityIcon(iconDraft) + t(iconNames[iconDraft.symbol]);
}

picker.addEventListener("input", updatePicker);

picker.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (event.target === picker || button?.hasAttribute("data-dismiss")) {
    picker.close();
    return;
  }
  if (!button) {
    return;
  }
  if (button.hasAttribute("data-select")) {
    picker.close();
    onPick(iconDraft);
    return;
  }
  iconDraft.symbol = button.dataset.symbol;
  updatePicker();
  playGesture(picker.querySelector(".selected-symbol .activity-icon"));
  picker.querySelector(`[data-symbol="${iconDraft.symbol}"]`).focus({ preventScroll: true });
});

function editFormIcon() {
  chooseSymbol(formIcon, (chosen) => {
    formIcon = chosen;
    dialog.querySelector(".edit-symbol .activity-icon").outerHTML = activityIcon(chosen);
    const current = dialog.querySelector(".record .activity-icon");
    if (current) {
      current.outerHTML = activityIcon(chosen);
    }
  });
}
