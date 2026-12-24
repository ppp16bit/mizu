let draft;
let photoPanel = "frame";

const pictureTypes =
  "image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,image/bmp";

const backgrounds = {
  horizon: "A imagem se dissolve no topo de Hoje.",
  tide: "A imagem refletida na água.",
  reed: "A imagem atrás de um vidro canelado.",
  sumi: "A imagem pintada com uma só tinta.",
  essence: "Só as cores da imagem, sem mostrar a foto.",
  prism: "Discos de vidro e luz, sem imagem.",
};

const photoPanels = {
  frame: "Enquadrar",
  focus: "Foco",
  color: "Luz e cor",
  effect: "Efeito",
};

function shownBackground() {
  return draft.source === "prism" ? "prism" : draft.mode;
}

function choices(key, options, current) {
  return `<div class="segmented">
    ${Object.entries(options)
      .map(
        ([value, label]) => `<button type="button"
      data-choice="${key}" value="${value}" aria-pressed="${value === current}">${label}</button>`,
      )
      .join("")}
  </div>`;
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

function photoControls() {
  if (!draft.image) {
    return `<div class="no-picture">
      ${pictureInput("Escolher imagem")}
      <p class="note">${t("A imagem fica somente neste dispositivo.")}</p>
    </div>`;
  }
  return `${draft.mode === "essence" ? slider("intensity", "Cor na interface") : pictureControlPanels()}
    <div class="photo-actions">
      ${pictureInput("Trocar imagem")}
      <button type="button" class="plain" data-remove>${t("Remover imagem")}</button>
      <button type="button" class="plain" data-restore>${t("Redefinir ajustes")}</button>
    </div>`;
}

function pictureControlPanels() {
  const tabs = Object.entries(photoPanels).map(
    ([value, label]) => `<button type="button" data-panel="${value}">${t(label)}</button>`,
  );
  return `<div class="photo-panels">${tabs.join("")}</div>
    <div class="panel-stack">
      <div class="ranges" data-ranges="frame">
        ${slider("zoom", "Zoom")}
        ${slider("dissolve", "Dissolução")}
        ${slider("x", "Horizontal")}
        ${slider("y", "Vertical")}
      </div>
      <div class="ranges" data-ranges="focus">
        ${slider("blur", "Desfoque", " px")}
        ${slider("extent", "Área nítida")}
        ${slider("focusX", "Foco horizontal")}
        ${slider("focusY", "Foco vertical")}
      </div>
      <div class="ranges" data-ranges="color">
        ${slider("brightness", "Luminosidade")}
        ${slider("saturation", "Saturação")}
        ${slider("visibility", "Opacidade")}
        ${slider("intensity", "Cor na interface")}
      </div>
      <div data-ranges="effect">
        <div class="samples">${sampleButtons("effect", photoEffects, draft.effect)}</div>
        <div class="ranges" ${draft.effect === "none" ? "hidden" : ""}>
          ${slider("grain", "Tamanho", " px")}
          ${slider("strength", "Força")}
        </div>
      </div>
    </div>`;
}

// The preview answers to the pointer according to the open panel.
function previewGesture() {
  if (draft.source === "prism" || draft.mode === "essence" || !draft.image) {
    return "";
  }
  return { frame: "drag", focus: "focus" }[photoPanel] || "";
}

function showPhotoPanel() {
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
  // Hidden panels keep their space, so the window never changes size between them.
  for (const panel of dialog.querySelectorAll("[data-ranges]")) {
    panel.inert = panel.dataset.ranges !== photoPanel;
  }
  for (const button of dialog.querySelectorAll("[data-panel]")) {
    button.setAttribute("aria-pressed", button.dataset.panel === photoPanel);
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
  photoPanel = "frame";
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
      <div class="bar"></div><main>${dashboard[concept]()}</main></div></div>`,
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

function previewDraft() {
  const waiting = draft.source === "image" && !draft.image;
  const loading = dialog.querySelector("input[type=file]")?.disabled;
  dialog.querySelector("[data-apply]").disabled = waiting || Boolean(loading);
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
  dialog.querySelector(".parameters").innerHTML =
    draft.source === "prism" ? prismControls() : photoControls();
  dialog.querySelector(".feedback").textContent = "";
  showPhotoPanel();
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
    photoPanel = button.dataset.panel;
    showPhotoPanel();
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
  input.disabled = true;
  dialog.querySelector("[data-apply]").disabled = true;
  try {
    const picture = await readPhoto(input.files[0]);
    if (!input.isConnected || !draft) {
      return;
    }
    draft = withPicture(draft, picture);
    refreshControls();
    dialog.querySelector(".file-select input").focus();
  } catch {
    if (input.isConnected && draft) {
      input.disabled = false;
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
