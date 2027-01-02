let draft;
let shownPanel = "";

const pictureTypes =
  "image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,image/bmp";

const backgroundTypes = `${pictureTypes},video/mp4,video/webm,video/quicktime`;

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

const panelIcons = {
  frame: "crop",
  focus: "focus",
  color: "light",
  effect: "texture",
  picture: "picture",
  tint: "drop",
  prism: "discs",
  extras: "spark",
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
  return (value - min) / (max - min);
}

function setSlider(input, value) {
  input.value = value;
  const shown = Math.round(input.value) + input.dataset.unit;
  input.style.setProperty("--at", sliderPosition(input.value, input.min, input.max));
  input.setAttribute("aria-valuetext", shown);
  input.previousElementSibling.textContent = shown;
  draft[input.name] = Number(input.value);
}

function slider(key, title, unit = "%") {
  const [min, max] = ranges[key] || [0, 100];
  const value = draft[key];
  const shown = Math.round(value) + unit;
  const step = placeKeys.includes(key) ? "any" : 1;
  return `<label class="range"><span>${t(title)}</span>
    <output>${shown}</output>
    <input type="range" style="--at:${sliderPosition(value, min, max)}" name="${key}" min="${min}" max="${max}" data-unit="${unit}"
      step="${step}" aria-valuetext="${shown}" value="${value}"></label>`;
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
    // The window may have closed, or shown other samples, while the picture was being read.
    if (!canvas.clientWidth) {
      return;
    }
    const { value, dataset } = canvas.closest("button");
    canvas.width = canvas.clientWidth * devicePixelRatio;
    canvas.height = canvas.clientHeight * devicePixelRatio;
    const sample = {
      ...settings,
      zoom: 100,
      x: 50,
      y: 50,
      blur: 0,
      dissolve: 0,
      textRoom: 100,
      titleStyle: "plain",
      grain: 5,
      strength: 100,
    };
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
      <label class="arrangement">
        <select name="distribution" aria-label="${t("Distribuição")}"
          title="${t("Distribuição")}">${options.join("")}</select>
      </label>
    </div>
    <button type="button" role="switch" aria-checked="${draft.motion}" data-motion>
      ${t("Luz em movimento")} <span></span>
    </button>`;
}

function pictureInput(label) {
  return `<label class="file-select">
    <input type="file" accept="${backgroundTypes}">${icon("picture")} ${t(label)}</label>`;
}

function toolButton(data, label, symbol) {
  return `<button type="button" class="tool" ${data} title="${label}"
    aria-label="${label}">${icon(symbol)}</button>`;
}

function pictureActions() {
  return `<div class="photo-actions">
      ${pictureInput("Trocar imagem")}
      ${toolButton("data-restore", t("Redefinir ajustes"), "reset")}
      ${toolButton("data-remove", t("Remover imagem"), "trash")}
    </div>`;
}

function frameControls() {
  return `<div class="ranges">
      ${slider("zoom", "Zoom")}
      ${slider("dissolve", "Dissolução")}
      ${slider("x", "Horizontal")}
      ${slider("y", "Vertical")}
      ${draft.titleStyle === "glass" ? "" : slider("textRoom", "Espaço do texto")}
    </div>
    <div class="fits">
      <button type="button" data-fit="whole">${icon("whole", 18)} ${t("Foto inteira")}</button>
      <button type="button" data-fit="fill">${icon("fill", 18)} ${t("Preencher")}</button>
    </div>`;
}

function focusControls() {
  return `<div class="ranges">
      ${slider("blur", "Desfoque", " px")}
      ${slider("extent", "Área nítida")}
      ${slider("focusX", "Horizontal")}
      ${slider("focusY", "Vertical")}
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
    </div>
    ${calm.matches ? "" : `<div class="movements">${movementChoices()}</div>`}`;
}

// The frames of a GIF or a video take the place of the other movements.
function movementChoices() {
  const { none, loop, ...others } = photoMovements;
  const options = draft.animation ? { none, loop } : { none, ...others };
  const note = draft.animation ? t("Em loop, a imagem não tem o desfoque do Foco.") : "";
  return extraChoices("movement", t("Movimento"), options, note);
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
  if (key === "titleStyle") {
    return `<b class="title-sample ${value}-title">${Number(today.slice(-2))}</b>`;
  }
  if (value === "none") {
    return icon("close", 16);
  }
  if (key === "movement") {
    return icon(value, 22);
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

function extraChoices(key, title, options, note = "") {
  const current = key === "movement" ? chosenMovement(draft) : draft[key];
  const buttons = Object.entries(options).map(
    ([value, label]) => `<button type="button" data-choice="${key}" value="${value}"
      aria-pressed="${value === current}">
      <span class="miniature">${extraSample(key, value)}</span>${t(label)}</button>`,
  );
  return `<div role="group" aria-label="${title}"><h3>${title}</h3>
    <div class="samples ${key === "titleStyle" ? "title-samples" : ""}">${buttons.join("")}</div>
    ${note ? `<p>${note}</p>` : ""}</div>`;
}

function extraControls() {
  const particles = particlesAvailable()
    ? extraChoices("particles", t("Partículas"), particleKinds)
    : "";
  const clarity = bendsBackdrop ? "" : t("Neste sistema, o Líquido não distorce o fundo.");
  const title = extraChoices("titleStyle", t("Título de Hoje"), titleStyles);
  return `<div class="extras">${title}${particles}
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
    (name) => `<button type="button" data-panel="${name}">
      ${icon(panelIcons[name])}<span>${t(panelNames[name])}</span></button>`,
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
    drag: onAndroid
      ? "Arraste, ou use dois dedos para o zoom."
      : "Arraste a prévia para enquadrar.",
    focus: "Toque na prévia para escolher o foco.",
  };
  const colorless = draft.source === "image" && draft.image && !draft.hues.length;
  dialog.querySelector(".mode-note").textContent = colorless
    ? t("Imagem sem cor dominante. Paleta neutra.")
    : t(hints[gesture] ?? backgrounds[shownBackground()]);
  for (const panel of dialog.querySelectorAll("[data-controls]")) {
    panel.inert = panel.dataset.controls !== shownPanel;
  }
  for (const button of dialog.querySelectorAll("[data-panel]")) {
    button.setAttribute("aria-pressed", button.dataset.panel === shownPanel);
  }
}

const framingKeys = [
  ...["zoom", "x", "y", "focusX", "focusY", "extent", "dissolve", "textRoom", "blur"],
  ...["brightness", "saturation", "visibility", "intensity"],
];

function resetPhoto(settings, keys) {
  for (const key of keys) {
    settings[key] = defaults[key];
  }
}

// A new picture starts with its own framing and keeps the chosen mode and effect.
function withPicture(settings, { aspect, animation = "", ...picture }) {
  const next = { ...settings, ...picture, animation, source: "image", framing: {}, view: null };
  next.movement = animation ? "loop" : chosenMovement(next);
  resetPhoto(next, framingKeys);
  // Faces on tall pictures sit above the middle.
  if (aspect <= 0.8) {
    next.y = tallY;
  }
  return next;
}

// The fingers, or the mouse, on the preview and the part of the picture under them.
const touches = new Map();
let grab;

// Measured in pixels of the canvas from the corner of the area, like the framing.
function canvasPoint(photo, { x, y }) {
  const bounds = photo.getBoundingClientRect();
  const density = photo.area.width / bounds.width;
  return { x: (x - bounds.left) * density, y: (y - bounds.top) * density };
}

function touchPoint(photo) {
  const [first, second = first] = [...touches.values()];
  const middle = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
  return {
    ...canvasPoint(photo, middle),
    spread: Math.hypot(first.x - second.x, first.y - second.y),
  };
}

function partAt({ image, area }, place, point) {
  const { x, y, width, height } = fitPhoto(image, place, area.width, area.height);
  return { x: (point.x - x) / width, y: (point.y - y) / height };
}

// The place that shows this part of the picture at a point.
function placeWith({ image, area }, part, point, zoom) {
  const [least, most] = ranges.zoom;
  const place = { ...draft, zoom: Math.min(most, Math.max(least, zoom)) };
  const { width, height, travel } = fitPhoto(image, place, area.width, area.height);
  const x = point.x - part.x * width - (area.width - width) / 2;
  const y = point.y - part.y * height - (area.height - height) / 2;
  const share = (distance, range) => Math.min(100, Math.max(0, 50 + (distance / range) * 100));
  return { zoom: place.zoom, x: share(x, travel.x), y: share(y, travel.y) };
}

function setPlace(place) {
  for (const [key, value] of Object.entries(place)) {
    setSlider(dialog.querySelector(`[name="${key}"]`), value);
  }
}

let framingMove;

// Moves there little by little. Another call while it moves goes on from where it is.
function moveFraming(place) {
  cancelAnimationFrame(framingMove?.frame);
  const from = { zoom: draft.zoom, x: draft.x, y: draft.y };
  const start = performance.now();
  const step = (now) => {
    const time = calm.matches ? 1 : Math.min(1, Math.max(0, now - start) / 260);
    const amount = 1 - (1 - time) ** 3;
    const between = (key) => from[key] + (place[key] - from[key]) * amount;
    if (time < 1) {
      const zoom = from.zoom * (place.zoom / from.zoom) ** amount;
      setPlace({ zoom, x: between("x"), y: between("y") });
      previewDraft(true);
      framingMove.frame = requestAnimationFrame(step);
    } else {
      endFramingMove();
      previewDraft();
    }
  };
  framingMove = { place };
  step(start);
}

// Takes the picture at once to where it was going.
function endFramingMove() {
  if (framingMove) {
    cancelAnimationFrame(framingMove.frame);
    setPlace(framingMove.place);
    framingMove = null;
  }
}

function holdPicture(photo) {
  const { spread, ...point } = touchPoint(photo);
  grab = { part: partAt(photo, draft, point), spread, zoom: draft.zoom };
}

// The same part stays under one finger, or between two while they change the zoom.
function movePicture(photo) {
  const { spread, ...point } = touchPoint(photo);
  const zoom = grab.spread ? (grab.zoom * spread) / grab.spread : draft.zoom;
  setPlace(placeWith(photo, grab.part, point, zoom));
}

function moveFocus(photo) {
  const bounds = photo.getBoundingClientRect();
  const [{ x, y }] = touches.values();
  setPlace({
    focusX: ((x - bounds.left) / bounds.width) * 100,
    focusY: ((y - bounds.top) / bounds.height) * 100,
  });
}

function touchPreview(event) {
  const preview = event.target.closest(".atmosphere-preview");
  const photo = preview?.querySelector(".photo");
  const gesture = preview?.dataset.gesture;
  if (!gesture || !photo?.travel) {
    return;
  }
  const { pointerId, clientX: x, clientY: y } = event;
  if (event.type === "pointerdown") {
    if (event.isPrimary) {
      touches.clear();
    } else if (gesture === "focus" || touches.size !== 1) {
      return;
    }
    endFramingMove();
    preview.setPointerCapture(pointerId);
  } else if (!touches.has(pointerId)) {
    return;
  }
  touches.set(pointerId, { x, y });
  if (gesture === "focus") {
    moveFocus(photo);
  } else if (event.type === "pointerdown") {
    holdPicture(photo);
    return;
  } else {
    movePicture(photo);
  }
  previewDraft(true);
}

// The finger that stays keeps moving the picture from where it is.
function leavePreview({ target, pointerId }) {
  const photo = target.querySelector?.(".photo");
  if (!touches.delete(pointerId) || !photo || !draft) {
    return;
  }
  if (touches.size) {
    holdPicture(photo);
  } else {
    previewDraft();
  }
}

dialog.addEventListener("pointerdown", touchPreview);
dialog.addEventListener("pointermove", touchPreview);
dialog.addEventListener("lostpointercapture", leavePreview);

// The part under the mouse stays there.
dialog.addEventListener(
  "wheel",
  (event) => {
    const preview = event.target.closest('.atmosphere-preview[data-gesture="drag"]');
    if (!preview) {
      return;
    }
    event.preventDefault();
    const photo = preview.querySelector(".photo");
    if (photo?.travel && !touches.size) {
      const place = { ...draft, ...framingMove?.place };
      const point = canvasPoint(photo, { x: event.clientX, y: event.clientY });
      // One step of a wheel is a tenth, and a touchpad sends many small ones.
      const pixels = event.deltaY * (event.deltaMode ? 40 : 1);
      const zoom = place.zoom * 1.1 ** (-Math.max(-120, Math.min(120, pixels)) / 100);
      moveFraming(placeWith(photo, partAt(photo, place, point), point, zoom));
    }
  },
  { passive: false },
);

// Centers the picture, whole or covering its area.
function fitPicture(fit) {
  const { image, area } = dialog.querySelector(".stage .photo");
  const zoom = fit === "whole" ? wholeZoom(image, area.width, area.height) : 100;
  moveFraming({ zoom, x: 50, y: 50 });
}

// The layouts that were not adjusted keep what they show, or start like this one.
function framedDraft() {
  const before = draft.image === appearance.image ? appearance : draft;
  const places = Object.keys(concepts).map((layout) => [
    layout,
    layout === concept ? placeOf(draft) : (draft.framing[layout] ?? placeOf(before)),
  ]);
  const photo = dialog.querySelector(".stage .photo");
  const view = photo?.travel ? photo.view() : draft.view;
  return { ...draft, framing: Object.fromEntries(places), view };
}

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

function previewDraft(moving = false) {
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
  header.querySelector(".photo")?.update(settings, moving);
  previewParticles(dialog.querySelector(".particles"), settings);
  fitLenses();
  fitLetters();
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
  // A preview taller than the page would end before its own edge.
  stage.style.minHeight = frame.clientHeight / fit + "px";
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
  // Any choice counts from where the picture was going.
  endFramingMove();
  const key = button.dataset.choice;
  if (key) {
    if (key === "background") {
      chooseBackground(button.value);
    } else {
      const drawn = [draft.effect, button.value].map((name) => Object.hasOwn(subjectMarks, name));
      draft[key] = button.value;
      // A weak strength suits the other effects, but would hide a drawing.
      if (key === "effect" && drawn[1] && !drawn[0]) {
        draft.strength = 100;
      }
    }
    refreshControls();
    dialog
      .querySelector(`[data-choice="${key}"][aria-pressed="true"]`)
      .focus({ preventScroll: true });
  } else if (button.dataset.fit) {
    fitPicture(button.dataset.fit);
  } else if (button.dataset.panel) {
    shownPanel = button.dataset.panel;
    showPanel();
  } else if (button.hasAttribute("data-restore")) {
    resetPhoto(draft, [...framingKeys, "effect", "grain", "strength"]);
    draft.movement = draft.animation ? "loop" : defaults.movement;
    refreshControls();
    dialog.querySelector("[data-restore]").focus({ preventScroll: true });
  } else if (button.hasAttribute("data-motion")) {
    draft.motion = !draft.motion;
    button.setAttribute("aria-checked", draft.motion);
    previewDraft();
  } else if (button.hasAttribute("data-remove")) {
    draft.image = "";
    draft.animation = "";
    draft.hues = [];
    draft.source = "prism";
    refreshControls();
    dialog.querySelector(".feedback").textContent = t("Aplique para excluir a cópia local.");
    dialog.querySelector("[data-apply]").focus({ preventScroll: true });
  } else if (button.hasAttribute("data-apply")) {
    const applied = framedDraft();
    dialog.close();
    saveAppearance(applied);
  }
});

dialog.addEventListener("input", (event) => {
  const input = event.target;
  if (!draft || !input.name) {
    return;
  }
  const { type, value } = input;
  if (type === "range") {
    endFramingMove();
    setSlider(input, value);
  } else if (input.name === "distribution") {
    draft.distribution = value;
  }
  previewDraft(type === "range");
});

dialog.addEventListener("change", async (event) => {
  const input = event.target;
  if (draft && input.type === "range") {
    previewDraft();
    return;
  }
  if (!draft || input.type !== "file" || !input.files.length) {
    return;
  }
  const [file] = input.files;
  const feedback = dialog.querySelector(".feedback");
  feedback.textContent = t("Preparando imagem…");
  waitForPicture(true);
  dialog.querySelector("[data-apply]").disabled = true;
  try {
    const { picture, problem } = await readBackground(file);
    if (!input.isConnected || !draft) {
      return;
    }
    endFramingMove();
    draft = withPicture(draft, picture);
    waitForPicture(false);
    refreshControls();
    feedback.textContent = problem;
    dialog.querySelector(".file-select input").focus();
  } catch {
    if (input.isConnected && draft) {
      waitForPicture(false);
      input.value = "";
      feedback.textContent = unreadableFile(file);
      previewDraft();
    }
  }
});

dialog.addEventListener("close", () => {
  if (draft) {
    cancelAnimationFrame(framingMove?.frame);
    framingMove = null;
    draft = null;
    dialog.replaceChildren();
    paintTheme(appearance);
  }
});
