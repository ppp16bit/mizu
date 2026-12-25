// Small plans of each dashboard. Filled shapes are cards and faint ones are their content.
const modePlans = {
  lago: `<circle class="tone" cx="93" cy="13" r="9"/><circle class="tone" cx="106" cy="16" r="6"/>
    <path class="mark" d="M8 10h26M8 17h16"/>
    <rect x="8" y="28" width="30" height="18" rx="4"/><rect x="42" y="28" width="30" height="18" rx="4"/>
    <rect x="8" y="50" width="30" height="18" rx="4"/><rect x="42" y="50" width="30" height="18" rx="4"/>
    <rect x="78" y="28" width="34" height="12" rx="4"/><rect x="78" y="44" width="34" height="24" rx="4"/>
    <path class="mark" d="M84 51h20M84 56h16M84 61h20"/>`,
  mare: `<path class="mark" d="M8 7h22"/>
    <rect x="8" y="14" width="48" height="30" rx="5"/><circle class="tone" cx="45" cy="27" r="9"/>
    <path class="mark" d="M14 24h12M14 37h18"/><rect x="8" y="48" width="48" height="20" rx="4"/>
    <path class="mark" d="M14 55h30M14 61h22"/>
    <rect x="62" y="14" width="50" height="10" rx="4"/><rect x="62" y="28" width="50" height="10" rx="4"/>
    <rect x="62" y="42" width="50" height="10" rx="4"/><rect x="62" y="56" width="50" height="12" rx="4"/>
    <path class="mark" d="M102 19h4M102 33h4M102 47h4M102 62h4"/>`,
  caderno: `<path class="mark" d="M8 7h9M8 13h9M23 10h18"/><circle class="tone" cx="101" cy="11" r="8"/>
    <rect x="8" y="22" width="44" height="9" rx="3"/><rect x="8" y="35" width="44" height="33" rx="3"/>
    <path class="mark" d="M13 42h34M13 48h34M13 54h34"/>
    <path class="mark" stroke-dasharray="1 5" d="M13 62h34"/>
    <rect x="58" y="22" width="25" height="20" rx="3"/><rect x="87" y="22" width="25" height="20" rx="3"/>
    <rect x="58" y="46" width="54" height="22" rx="3"/>`,
};

function modePicker() {
  const options = Object.entries(concepts).map(
    ([key, { name, detail }]) => `
    <button class="mode-choice" data-action="choose-${key}" aria-pressed="${key === concept}">
      <svg aria-hidden="true" viewBox="0 0 120 76">${modePlans[key]}</svg>
      <strong>${t(name)} ${key === concept ? icon("check", 16) : ""}</strong>
      <span>${t(detail)}</span>
    </button>`,
  );
  return `<section class="panel modes">
    ${heading(t("Modo"))}
    <div class="mode-choices">${options.join("")}</div>
  </section>`;
}

// A small window in the colors of each theme. "Sistema" shows both halves.
function themePicker() {
  const windows = {
    system: ["Sistema", ["paper", "ink"]],
    paper: ["Paper", ["paper"]],
    ink: ["Ink", ["ink"]],
  };
  return Object.entries(windows)
    .map(([theme, [name, halves]]) => {
      const width = 120 / halves.length;
      const plans = halves.map((half, index) => {
        const { paper, panel, ink } = themeTokens(
          chosenTheme(appearance, half) || {
            mode: half,
            ...(half === "ink"
              ? { paper: "#101012", ink: "#f7f7f5", accent: "#f7f7f5" }
              : { paper: "#ecece7", ink: "#1c1c1a", accent: "#1c1c1a" }),
          },
        );
        return `<g transform="translate(${index * width})" stroke="${ink}">
          <rect width="${width}" height="76" fill="${paper}" stroke="none"/>
          <path class="mark" d="M7 13h10M7 21h12M7 29h8"/>
          <rect x="26" y="8" width="${width - 33}" height="60" rx="5" fill="${panel}" stroke="none"/>
          <path class="mark" d="M33 19h${width / 5}M33 28h${width / 3.6}M33 37h${width / 4.4}"/></g>`;
      });
      return `<button data-action="${theme}" class="sample"
        aria-pressed="${theme === appearance.theme}">
        <svg aria-hidden="true" viewBox="0 0 120 76" preserveAspectRatio="xMidYMid slice">${plans.join("")}</svg>${t(name)}</button>`;
    })
    .join("");
}

function setting(symbol, title, detail, control) {
  return `<div class="setting">
    <span class="setting-mark" aria-hidden="true">${symbol}</span>
    <div class="setting-text"><strong>${t(title)}</strong><small role="status">${detail}</small></div>
    <div class="setting-control" role="group" aria-label="${t(title)}">${control}</div></div>`;
}

// A page with one card, in the colors of a theme.
function themeView(theme) {
  const { paper, panel, ink, accent } = themeTokens(theme);
  return `<svg aria-hidden="true" viewBox="0 0 76 48" preserveAspectRatio="xMidYMid slice">
    <rect width="76" height="48" fill="${paper}"/><rect x="25" y="8" width="60" height="50" rx="7" fill="${panel}"/>
    <path d="M8 14h10M8 21h7M33 18h26M33 26h17" fill="none" stroke="${ink}" stroke-opacity=".45"
      stroke-width="3" stroke-linecap="round"/><circle cx="62" cy="36" r="5" fill="${accent}"/></svg>`;
}

function themeMark(id, mode) {
  let mark = `<span class="color-sample">${swatches()}</span>`;
  if (id === "picture") {
    mark = appearance.image ? `<img src="${appearance.image}" alt="">` : icon("plus", 16);
  } else if (id !== "atmosphere") {
    mark = themeView(chosenTheme(appearance, mode));
  }
  return `<span class="menu-mark">${mark}</span>`;
}

function themeButton(mode) {
  const { id, name } = chosenTheme(appearance, mode) || { id: "atmosphere", name: "Atmosfera" };
  return menuButton("theme", t("Tema"), `${themeMark(id, mode)} ${t(name)}`);
}

function themeMenu() {
  const mode = shownTheme(appearance);
  const chosen = chosenTheme(appearance, mode)?.id ?? "atmosphere";
  const row = (id, name, detail, state) => {
    const contents = `${themeMark(id, mode)}<span><b>${t(name)}</b><small>${detail}</small></span>
      ${id === chosen ? icon("check", 18) : ""}`;
    return menuRow(`${mode}Theme-${id}`, id === chosen, contents, state);
  };
  const ready = builtInThemes.filter((theme) => theme.mode === mode);
  const tiles = ready
    .filter((theme) => !theme.code)
    .map((theme) =>
      menuOption(
        `${mode}Theme-${theme.id}`,
        theme.id === chosen,
        `${themeView(theme)}<b>${t(theme.name)}</b>`,
        'class="theme-tile"',
      ),
    );
  const codeRows = ready
    .filter((theme) => theme.code)
    .map((theme) =>
      menuRow(
        `${mode}Theme-${theme.id}`,
        theme.id === chosen,
        `<span class="menu-mark">${themeView(theme)}</span><b>${theme.name}</b>`,
      ),
    );
  const picture = appearance.image
    ? t("Segue as cores fortes da sua imagem.")
    : t("Escolha uma imagem primeiro.");
  return `<div role="group" aria-label="${t("Automáticos")}">
      ${row("atmosphere", "Atmosfera", t("Tons suaves do Prism ou da imagem em uso."))}
      ${row("picture", "Cores da imagem", picture, appearance.image ? "" : "disabled")}
    </div>
    <h3>${mode === "ink" ? t("Cores do Ink") : t("Cores do Paper")}</h3>
    <div class="theme-grid" role="group"
      aria-label="${mode === "ink" ? t("Cores do Ink") : t("Cores do Paper")}">${tiles.join("")}</div>
    <h3>${t("De editores de código")}</h3>
    <div class="code-themes" role="group" aria-label="${t("De editores de código")}">
      ${codeRows.join("")}</div>`;
}

function themeDetail(theme) {
  const chosen = appearance[theme + "Theme"];
  if (chosen === "picture" && appearance.image) {
    return "Segue as cores fortes da sua imagem.";
  }
  if (!chosenTheme(appearance, theme)) {
    return "Tons suaves do Prism ou da imagem em uso.";
  }
  return theme === "ink" ? "Cores do Ink" : "Cores do Paper";
}

function typefaceMark(key) {
  return `<span class="menu-mark letters" ${typefaceStyle(key)}>Ag</span>`;
}

function typefaceStyle(key) {
  const { name, family } = typefaces[key];
  return `style="font-family:${family || `'${name}'`}"`;
}

function typefaceButton() {
  const key = appearance.typography;
  const name = `<span ${typefaceStyle(key)}>${t(typefaces[key].name)}</span>`;
  return menuButton("typography", t("Fonte"), `${typefaceMark(key)} ${name}`);
}

// Each family writes its own name and the date of today.
function typefaceMenu() {
  const sample = dateText(today, { weekday: "long", day: "numeric", month: "long" });
  const rows = (complete) =>
    Object.entries(typefaces)
      .filter(([, typeface]) => Boolean(typeface.complete) === complete)
      .map(([key, { name }]) => {
        const chosen = key === appearance.typography;
        const contents = `${typefaceMark(key)}
          <span ${typefaceStyle(key)}><b>${t(name)}</b><small>${sample}</small></span>
          ${chosen ? icon("check", 18) : ""}`;
        return menuRow(`typography-${key}`, chosen, contents);
      })
      .join("");
  const group = (title, complete) => `<h3>${title}</h3>
    <div role="group" aria-label="${title}">${rows(complete)}</div>`;
  return group(t("Em tudo"), true) + group(t("Só nos textos"), false);
}

function languageMark(code) {
  const mark = code === "system" ? icon("system", 18) : code.toUpperCase();
  return `<span class="menu-mark">${mark}</span>`;
}

function languageButton() {
  const name = languages[languageChoice]?.name ?? t("Idioma do sistema");
  return menuButton("language", t("Idioma"), `${languageMark(languageChoice)} ${name}`);
}

function languageMenu() {
  const system = languages[systemLanguage()].name;
  const rows = [["system", `<b>${t("Idioma do sistema")}</b><small>${system}</small>`]];
  for (const [code, { name, locale }] of Object.entries(languages)) {
    rows.push([code, `<b lang="${locale}">${name}</b>`]);
  }
  return rows
    .map(([code, name]) => {
      const selected = code === languageChoice;
      const contents = `${languageMark(code)}<span>${name}</span>
        ${selected ? icon("check", 18) : ""}`;
      return menuRow(`language-${code}`, selected, contents);
    })
    .join("");
}

function chooseLanguage(choice) {
  languageChoice = choice;
  try {
    localStorage.setItem("mizu.language", choice);
    storageWarning = "";
  } catch {
    storageWarning = t("Sem acesso ao armazenamento. O idioma escolhido vale só até fechar.");
  }
  notesChanged = true;
  applyLanguage();
  render();
}

function accentOptions() {
  const options = Object.entries(accents).map(
    ([key, { name, hue }]) => `<button data-action="accent-${key}" aria-label="${t(name)}"
      title="${t(name)}" aria-pressed="${key === appearance.accent}">
      <i style="background:hsl(${hue} 72% 64%)"></i></button>`,
  );
  return `<div class="accents">
    <button data-action="accent-auto" aria-label="${t("Automática")}" title="${t("Automática")}"
      aria-pressed="${appearance.accent === "auto"}"><i class="color-sample">${swatches()}</i></button>
    ${options.join("")}</div>`;
}

function backgroundControls() {
  const label = t(appearance.image ? "Trocar imagem" : "Escolher imagem");
  return `<label class="pill file-select">${label}
      <input type="file" data-import aria-label="${label}" accept="${pictureTypes}"></label>
    <button class="pill" data-action="customize">${t("Personalizar")}</button>`;
}

function appearanceSettings() {
  const { image, source, mode, palette, typography } = appearance;
  const theme = shownTheme(appearance);
  const pictured = source === "image";
  const { name, complete } = typefaces[typography];
  return settingList([
    [
      vector(theme === "ink" ? "moon" : "sun"),
      ...["Tema", t(themeDetail(theme)), themeButton(theme)],
    ],
    [
      vector("palette"),
      ...["Cor de destaque", t(accents[appearance.accent]?.name ?? "Automática"), accentOptions()],
    ],
    [
      vector("article"),
      "Fonte",
      complete
        ? t("{font} em tudo.", { font: name })
        : t("{font} nos textos e Source Code Pro nos números.", { font: t(name) }),
      typefaceButton(),
    ],
    [vector("puzzle-piece"), "Ícones", t("Estilo e cor de todas as atividades."), iconButton()],
    [
      pictured ? `<img src="${image}" alt="">` : `<span class="color-sample">${swatches()}</span>`,
      "Fundo de Hoje",
      pictured
        ? t("Imagem em {mode}.", { mode: photoModes[mode] })
        : t("Prism na paleta {name}.", { name: t(palette) }),
      backgroundControls(),
    ],
  ]);
}

function copySettings() {
  const save = `<button class="pill" data-action="copy">${t("Salvar cópia")}</button>`;
  const label = t("Escolher cópia");
  const open = `<label class="pill file-select">${label}
    <input type="file" data-copy accept=".json,application/json" aria-label="${label}"></label>`;
  return settingList([
    [vector("folder"), "Salvar", t("Hábitos, tarefas e histórico, em Documentos."), save],
    [vector("book-open"), "Restaurar", t("Troca os registros de agora pelos da cópia."), open],
  ]);
}

function folderSettings() {
  const toggle = `<button role="switch" aria-checked="${folderOn}" data-action="folder"
    aria-label="${t("Pasta em Markdown")}"><span></span></button>`;
  return settingList([[vector("notebook"), "Pasta em Markdown", folderDetail(), toggle]]);
}

function generalSettings() {
  const manage = `<button class="pill" data-action="habit-library">${t("Gerenciar")}</button>`;
  return settingList([
    [vector("chats"), "Idioma", t("Vale para todo o aplicativo."), languageButton()],
    [vector("list-checks"), "Hábitos", t("Nome, dias, meta e arquivo."), manage],
  ]);
}

function settingList(rows) {
  return `<div class="setting-list">${rows.map((row) => setting(...row)).join("")}</div>`;
}

// The message replaces the detail of the picture row until the next change.
function pictureFeedback(message) {
  const input = app.querySelector("[data-import]");
  if (input) {
    input.closest(".setting").querySelector("small").textContent = message;
  }
}

async function importPicture(file) {
  const layout = concept;
  pictureFeedback(t("Preparando imagem…"));
  let picture;
  try {
    picture = await readPhoto(file);
  } catch {
    pictureFeedback(t("Não foi possível abrir a imagem. Tente um arquivo JPEG, PNG ou WebP."));
    return;
  }
  // The picture belongs to the layout where it was chosen.
  if (concept === layout) {
    saveAppearance(withPicture(appearance, picture));
    pictureFeedback(t("Imagem aplicada em Hoje. Ajuste em Personalizar."));
  }
}

document.addEventListener("change", (event) => {
  if (event.target.matches("[data-import]") && event.target.files.length) {
    const [file] = event.target.files;
    // Choosing the same file again should still count as a change.
    event.target.value = "";
    importPicture(file);
  }
});

// The picture and the Prism belong to Hoje. Here they would only take room from the controls.
function settings() {
  return `<div class="page-title beside-close"><h1>${t("Ajustes")}</h1></div>
    <div class="settings stack">
      ${modePicker()}
      <section class="panel appearance">
        ${heading(t("Aparência"))}
        <div class="looks">${themePicker()}</div>
        ${appearanceSettings()}
      </section>
      <section class="panel">
        ${heading(t("Geral"))}
        ${generalSettings()}
      </section>
      <section class="panel">
        ${heading(t("Cópia dos registros"))}
        ${copySettings()}
      </section>
      <section class="panel">
        ${heading(t("Obsidian e agents"))}
        ${folderSettings()}
      </section>
    </div>`;
}
