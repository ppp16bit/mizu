let draft;
let shownPanel = "";

const pictureTypes =
  "image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,image/bmp";

const backgrounds = {
  horizon: "A imagem se dissolve no topo de Hoje.",
  sumi: "A imagem pintada com uma só tinta.",
  essence: "Só as cores da imagem, sem mostrar a foto.",
  prism: "Discos de vidro e luz, sem imagem.",
};

const panelNames = {
  frame: "Enquadrar",
  focus: "Foco",
  color: "Luz e cor",
  effect: "Efeito",
  picture: "Imagem",
  tint: "Cor",
  prism: "Luz e formas",
  extras: "Extras",
};

const glassKinds = { liquid: "Líquido", frosted: "Fosco", opaque: "Opaco" };

// Extras belong to the whole app, so every background offers them.
function shownPanels() {
  if (draft.source === "prism") {
    return ["prism", "extras"];
  }
  if (!draft.image) {
    return ["picture", "extras"];
  }
  if (draft.mode === "essence") {
    return ["tint", "extras"];
  }
  return ["frame", "focus", "color", "effect", "extras"];
}

function shownBackground() {
  return draft.source === "prism" ? "prism" : draft.mode;
}

function sliderPosition(value, min, max) {
  return ((value - min) / (max - min)) * 100 + "%";
}

function setSlider(input, value) {
  input.value = value;
  input.style.setProperty("--at", sliderPosition(input.value, input.min, input.max));
  input.previousElementSibling.textContent = input.value + input.dataset.unit;
  draft[input.name] = Number(input.value);
}

function slider(key, title, unit = "%") {
  const [min, max] = ranges[key] || [0, 100];
  const value = draft[key];
  return `<label class="range">${t(title)}
    <output>${value}${unit}</output>
    <input type="range" style="--at:${sliderPosition(value, min, max)}" name="${key}" min="${min}" max="${max}" data-unit="${unit}"
      value="${value}"></label>`;
}

function swatches(settings = appearance) {
  const { hues, saturation } = colors(settings);
  return hues.map((hue) => `<i style="background:hsl(${hue} ${saturation}% 74%)"></i>`).join("");
}

function sampleButton(key, value, label, current) {
  const colorful = value === "essence" || value === "prism";
  const colorSource = { ...draft, source: value === "prism" ? "prism" : "image" };
  let sample = "<canvas></canvas>";
  if (colorful) {
    sample = `<span class="color-sample">${swatches(colorSource)}</span>`;
  } else if (!draft.image) {
    sample = icon("plus");
  }
  return `<button type="button" data-choice="${key}" value="${value}"
    aria-pressed="${value === current}"><span class="miniature">${sample}</span>${t(label)}</button>`;
}

function sampleButtons(key, options, current) {
  return Object.entries(options)
    .map(([value, label]) => sampleButton(key, value, label, current))
    .join("");
}

// Miniatures are painted by the same code as the applied picture.
async function paintSamples() {
  const samples = dialog.querySelectorAll(".miniature canvas");
  if (!samples.length) {
    return;
  }
  const settings = draft;
  const image = new Image();
  image.src = settings.image;
  try {
    await image.decode();
  } catch {
    dialog.querySelector(".feedback").textContent = t(
      "Não foi possível ler a imagem. Troque por outra.",
    );
    return;
  }
  for (const canvas of samples) {
    if (!canvas.isConnected) {
      return;
    }
    const { value, dataset } = canvas.closest("button");
    canvas.width = canvas.clientWidth * devicePixelRatio;
    canvas.height = canvas.clientHeight * devicePixelRatio;
    const sample = { ...settings, zoom: 100, blur: 0, dissolve: 0, grain: 5, strength: 100 };
    if (dataset.choice === "background") {
      Object.assign(sample, { mode: value, effect: "none" });
    } else {
      sample.effect = value;
    }
    composePhoto(canvas, image, sample, devicePixelRatio, { clear: 0, card: true });
  }
}

function prismControls() {
  const palette = Object.keys(palettes).map(
    (name) => `<button type="button" data-choice="palette" value="${name}" aria-label="${t(name)}"
      title="${t(name)}" aria-pressed="${draft.palette === name}">
      ${swatches({ source: "prism", palette: name })}</button>`,
  );
  const distributions = { flow: "Fluxo", islands: "Ilhas", orbit: "Órbita" };
  const options = Object.entries(distributions).map(
    ([key, label]) =>
      `<option value="${key}" ${draft.distribution === key ? "selected" : ""}>${t(label)}</option>`,
  );
  return `<div class="palettes">${palette.join("")}</div>
    <div class="ranges prism-ranges">
      ${slider("lenses", "Vidro")}
      ${slider("reflections", "Reflexos")}
      ${slider("opacity", "Opacidade")}
      ${slider("glow", "Desfoque")}
      ${slider("count", "Formas", "")}
      <label class="arrangement">${t("Distribuição")}
        <select name="distribution">${options.join("")}</select>
      </label>
    </div>
    <button type="button" role="switch" aria-checked="${draft.motion}" data-motion>
      ${t("Luz em movimento")} <span></span>
    </button>`;
}

function pictureInput(label) {
  return `<label class="file-select">
    <input type="file" accept="${pictureTypes}">${icon("plus")} ${t(label)}</label>`;
}

function pictureActions() {
  return `<div class="photo-actions">
      ${pictureInput("Trocar imagem")}
      <button type="button" class="plain" data-remove>${t("Remover imagem")}</button>
      <button type="button" class="plain" data-restore>${t("Redefinir ajustes")}</button>
    </div>`;
}

function frameControls() {
  return `<div class="ranges">
      ${slider("zoom", "Zoom")}
      ${slider("dissolve", "Dissolução")}
      ${slider("x", "Horizontal")}
      ${slider("y", "Vertical")}
    </div>`;
}

function focusControls() {
  return `<div class="ranges">
      ${slider("blur", "Desfoque", " px")}
      ${slider("extent", "Área nítida")}
      ${slider("focusX", "Foco horizontal")}
      ${slider("focusY", "Foco vertical")}
    </div>`;
}

function colorControls() {
  return `<div class="ranges">
      ${slider("brightness", "Luminosidade")}
      ${slider("saturation", "Saturação")}
      ${slider("visibility", "Opacidade")}
      ${slider("intensity", "Cor na interface")}
    </div>`;
}

function effectControls() {
  return `<div class="samples">${sampleButtons("effect", photoEffects, draft.effect)}</div>
    <div class="ranges" ${draft.effect === "none" ? "hidden" : ""}>
      ${slider("grain", "Tamanho", " px")}
      ${slider("strength", "Força")}
    </div>`;
}

function noPicture() {
  return `<div class="no-picture">
      ${pictureInput("Escolher imagem")}
      <p class="note">${t("A imagem fica somente neste dispositivo.")}</p>
    </div>`;
}

// The same scattered value for the same seed, so the dots stay in place.
function scatter(seed) {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

// A few still dots, or a pane of each glass over the colors in use.
function extraSample(key, value) {
  if (key === "glass") {
    return `<span class="pane ${value}"><i></i></span>`;
  }
  if (value === "none") {
    return icon("close", 16);
  }
  const dots = Array.from({ length: 34 }, (_, index) => {
    const [x, y, large, bright] = [0, 1, 2, 3].map((part) => scatter(index * 4 + part));
    const size = large > 0.7 ? 2 : 1.2;
    const light = value === "snow" ? 0.6 : bright ** 2;
    return `<rect x="${x * 120}" y="${y * 54}"
      width="${size}" height="${size}" opacity="${0.15 + light * 0.85}"/>`;
  });
  return `<svg class="flurry" aria-hidden="true" viewBox="0 0 120 54"
    preserveAspectRatio="xMidYMid slice">${dots.join("")}</svg>`;
}

function extraChoices(key, title, options, note) {
  const buttons = Object.entries(options).map(
    ([value, label]) => `<button type="button" data-choice="${key}" value="${value}"
      aria-pressed="${value === draft[key]}">
      <span class="miniature">${extraSample(key, value)}</span>${t(label)}</button>`,
  );
  return `<div role="group" aria-label="${title}"><h3>${title}</h3>
    <div class="samples">${buttons.join("")}</div><p>${note}</p></div>`;
}

function extraControls() {
  const particles = particlesAvailable()
    ? extraChoices(
        "particles",
        t("Partículas"),
        particleKinds,
        t("Flutuam no fundo de Hoje e reagem ao mouse."),
      )
    : "";
  const clarity = bendsBackdrop
    ? t("Transparência dos controles.")
    : t("Neste sistema, o Líquido não distorce o fundo.");
  return `<div class="extras">${particles}
    ${extraChoices("glass", t("Vidro"), glassKinds, clarity)}</div>`;
}

const panelControls = {
  frame: frameControls,
  focus: focusControls,
  color: colorControls,
  effect: effectControls,
  picture: noPicture,
  tint: () => slider("intensity", "Cor na interface"),
  prism: prismControls,
  extras: extraControls,
};

// The panels share one cell, so the window never changes size between them.
function controlPanels() {
  const panels = shownPanels();
  const tabs = panels.map(
    (name) => `<button type="button" data-panel="${name}">${t(panelNames[name])}</button>`,
  );
  const stack = panels.map((name) => `<div data-controls="${name}">${panelControls[name]()}</div>`);
  return `<div class="photo-panels">${tabs.join("")}</div>
    <div class="panel-stack">${stack.join("")}</div>
    ${draft.source === "image" && draft.image ? pictureActions() : ""}`;
}

// The preview answers to the pointer according to the open panel.
function previewGesture() {
  return { frame: "drag", focus: "focus" }[shownPanel] || "";
}

function showPanel() {
  const gesture = previewGesture();
  dialog.querySelector(".atmosphere-preview").dataset.gesture = gesture;
  const hints = {
    drag: "Arraste a prévia para enquadrar.",
    focus: "Toque na prévia para escolher o foco.",
  };
  let hint = t(hints[gesture] || "");
  if (draft.source === "image" && draft.image && !draft.hues.length) {
    hint = t("Imagem sem cor dominante. Paleta neutra.");
  }
  dialog.querySelector(".mode-note").textContent = `${t(backgrounds[shownBackground()])} ${hint}`;
  for (const panel of dialog.querySelectorAll("[data-controls]")) {
    panel.inert = panel.dataset.controls !== shownPanel;
  }
  for (const button of dialog.querySelectorAll("[data-panel]")) {
    button.setAttribute("aria-pressed", button.dataset.panel === shownPanel);
  }
}

const framingKeys = [
  ...["zoom", "x", "y", "focusX", "focusY", "extent", "dissolve", "blur"],
  ...["brightness", "saturation", "visibility", "intensity"],
];

function resetPhoto(settings, keys) {
  for (const key of keys) {
    settings[key] = defaults[key];
  }
}

// A new picture starts with its own framing and keeps the chosen mode and effect.
function withPicture(settings, { aspect, ...picture }) {
  const next = { ...settings, ...picture, source: "image" };
  resetPhoto(next, framingKeys);
  if (aspect <= 1.1) {
    next.y = 32;
  }
  return next;
}

let grab;

function touchPreview(event) {
  const preview = event.target.closest(".atmosphere-preview");
  const photo = preview?.querySelector(".photo");
  if (!preview?.dataset.gesture || !photo?.travel) {
    return;
  }
  if (event.type === "pointerdown") {
    preview.setPointerCapture(event.pointerId);
    grab = { x: event.clientX, y: event.clientY, startX: draft.x, startY: draft.y };
  } else if (!preview.hasPointerCapture(event.pointerId)) {
    return;
  }
  const bounds = photo.getBoundingClientRect();
  let position;
  if (preview.dataset.gesture === "focus") {
    position = {
      focusX: ((event.clientX - bounds.left) / bounds.width) * 100,
      focusY: ((event.clientY - bounds.top) / bounds.height) * 100,
    };
  } else {
    // The pointer stays over the same detail while the picture moves.
    const density = photo.canvas.width / bounds.width;
    position = {
      x: grab.startX + ((event.clientX - grab.x) * density * 100) / photo.travel.x,
      y: grab.startY + ((event.clientY - grab.y) * density * 100) / photo.travel.y,
    };
  }
  for (const [key, value] of Object.entries(position)) {
    setSlider(dialog.querySelector(`[name="${key}"]`), Math.round(value));
  }
  previewDraft();
}

dialog.addEventListener("pointerdown", touchPreview);
dialog.addEventListener("pointermove", touchPreview);

dialog.addEventListener(
  "wheel",
  (event) => {
    if (!event.target.closest('.atmosphere-preview[data-gesture="drag"]')) {
      return;
    }
    event.preventDefault();
    const input = dialog.querySelector('[name="zoom"]');
    setSlider(input, Number(input.value) - Math.sign(event.deltaY) * 5);
    previewDraft();
  },
  { passive: false },
);

function atmosphereDialog(background) {
  draft = { ...appearance };
  shownPanel = "";
  chooseBackground(background);
  openDialog(
    t("Atmosfera"),
    `<div class="editor">
      <div class="samples backgrounds"></div>
      <p class="mode-note"></p>
      <div class="parameters"></div>
      <p class="feedback" role="status"></p>
    </div>`,
  );
  // Outside the sheet, so its text styles do not reach the miniature of Hoje.
  dialog.insertAdjacentHTML(
    "afterbegin",
    `<div class="atmosphere-preview"><div class="stage" inert>
      <canvas class="particles" hidden></canvas><div class="bar"></div><main>${dashboard[concept]()}</main></div></div>`,
  );
  for (const element of dialog.querySelectorAll(".stage [id]")) {
    element.removeAttribute("id");
  }
  dialog.insertAdjacentHTML(
    "beforeend",
    `<div class="apply-row">
      <button type="button" class="plain" data-action="close">${t("Cancelar")}</button>
      <button type="button" class="primary" data-apply>${t("Aplicar")}</button>
    </div>`,
  );
  refreshControls();
}

function chooseBackground(background) {
  draft.source = background === "prism" ? "prism" : "image";
  if (background !== "prism") {
    draft.mode = background;
  }
}

// Any choice redraws the controls, so all of them wait while a picture is being prepared.
function waitForPicture(waiting) {
  for (const controls of dialog.querySelectorAll(".backgrounds, .parameters")) {
    controls.inert = waiting;
  }
}

function previewDraft() {
  const waiting = draft.source === "image" && !draft.image;
  const loading = dialog.querySelector(".parameters").inert;
  dialog.querySelector("[data-apply]").disabled = waiting || loading;
  const settings = waiting ? { ...draft, source: "prism" } : draft;
  paintTheme(settings);
  const header = dialog.querySelector(".stage :is(.lake, .pond, .journal-head)");
  const photo = header.querySelector(".photo");
  const samePicture = photo?.querySelector("img").getAttribute("src") === settings.image;
  if (!samePicture || settings.source === "prism" || settings.mode === "essence") {
    header.querySelector(".prism, .photo")?.remove();
    header.insertAdjacentHTML("afterbegin", scene(settings));
  }
  header.querySelector(".photo")?.update(settings);
  previewParticles(dialog.querySelector(".particles"), settings);
  fitStage();
}

// Hoje keeps its real size and is only scaled down, so the preview matches what will be applied.
function fitStage() {
  const stage = dialog.querySelector(".stage");
  if (!stage) {
    return;
  }
  const frame = stage.parentElement;
  const width = document.documentElement.clientWidth;
  const fit = frame.clientWidth / width;
  stage.style.width = width + "px";
  const header = stage.querySelector(":is(.lake, .pond, .journal-head)");
  const { y } = pagePosition(header, stage);
  const hidden = y + header.offsetHeight + 20 - frame.clientHeight / fit;
  const shift = Math.max(0, Math.min(hidden, y - 20));
  stage.style.setProperty("--fit", fit);
  stage.style.transform = `scale(${fit}) translateY(${-shift}px)`;
}

window.addEventListener("resize", fitStage);

function refreshControls() {
  dialog.querySelector(".backgrounds").innerHTML = sampleButtons(
    "background",
    { ...photoModes, prism: "Prism" },
    shownBackground(),
  );
  if (!shownPanels().includes(shownPanel)) {
    [shownPanel] = shownPanels();
  }
  dialog.querySelector(".parameters").innerHTML = controlPanels();
  dialog.querySelector(".feedback").textContent = "";
  showPanel();
  previewDraft();
  paintSamples();
}

dialog.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || !draft) {
    return;
  }
  const key = button.dataset.choice;
  if (key) {
    if (key === "background") {
      chooseBackground(button.value);
    } else {
      draft[key] = button.value;
    }
    refreshControls();
    dialog
      .querySelector(`[data-choice="${key}"][aria-pressed="true"]`)
      .focus({ preventScroll: true });
  } else if (button.dataset.panel) {
    shownPanel = button.dataset.panel;
    showPanel();
  } else if (button.hasAttribute("data-restore")) {
    resetPhoto(draft, [...framingKeys, "effect", "grain", "strength"]);
    refreshControls();
    dialog.querySelector("[data-restore]").focus({ preventScroll: true });
  } else if (button.hasAttribute("data-motion")) {
    draft.motion = !draft.motion;
    button.setAttribute("aria-checked", draft.motion);
    previewDraft();
  } else if (button.hasAttribute("data-remove")) {
    draft.image = "";
    draft.hues = [];
    draft.source = "prism";
    refreshControls();
    dialog.querySelector(".feedback").textContent = t("Aplique para excluir a cópia local.");
    dialog.querySelector("[data-apply]").focus({ preventScroll: true });
  } else if (button.hasAttribute("data-apply")) {
    const applied = draft;
    dialog.close();
    saveAppearance(applied);
  }
});

dialog.addEventListener("input", (event) => {
  const input = event.target;
  if (!draft || !input.name) {
    return;
  }
  if (input.type === "range") {
    setSlider(input, input.value);
  } else if (input.name === "distribution") {
    draft.distribution = input.value;
  }
  previewDraft();
});

dialog.addEventListener("change", async (event) => {
  const input = event.target;
  if (!draft || input.type !== "file" || !input.files.length) {
    return;
  }
  const feedback = dialog.querySelector(".feedback");
  feedback.textContent = t("Preparando imagem…");
  waitForPicture(true);
  dialog.querySelector("[data-apply]").disabled = true;
  try {
    const picture = await readPhoto(input.files[0]);
    if (!input.isConnected || !draft) {
      return;
    }
    draft = withPicture(draft, picture);
    waitForPicture(false);
    refreshControls();
    dialog.querySelector(".file-select input").focus();
  } catch {
    if (input.isConnected && draft) {
      waitForPicture(false);
      input.value = "";
      feedback.textContent = t(
        "Não foi possível abrir a imagem. Tente um arquivo JPEG, PNG ou WebP.",
      );
      previewDraft();
    }
  }
});

dialog.addEventListener("close", () => {
  if (draft) {
    draft = null;
    dialog.replaceChildren();
    paintTheme(appearance);
  }
});
