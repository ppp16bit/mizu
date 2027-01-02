const palettes = {
  Orvalho: [207, 252, 167, 30],
  Aurora: [268, 331, 213, 26],
  Duna: [26, 348, 43, 164],
  Musgo: [156, 88, 190, 54],
  Névoa: [220, 220, 220, 220],
};

const defaults = {
  theme: "paper",
  typography: "mono",
  glass: "liquid",
  paperTheme: "atmosphere",
  inkTheme: "atmosphere",
  source: "prism",
  palette: "Orvalho",
  lenses: 68,
  reflections: 72,
  opacity: 95,
  count: 3,
  distribution: "flow",
  glow: 70,
  motion: true,
  mode: "horizon",
  zoom: 100,
  x: 50,
  y: 50,
  focusX: 50,
  focusY: 50,
  extent: 70,
  dissolve: 54,
  textRoom: 100,
  brightness: 100,
  saturation: 100,
  blur: 8,
  visibility: 100,
  intensity: 75,
  effect: "none",
  grain: 6,
  strength: 100,
  movement: "none",
  // The file of a GIF or a video. See animation.js.
  animation: "",
  accent: "auto",
  particles: "snow",
  titleStyle: "plain",
  iconStyle: "soft",
  iconColor: "auto",
  image: "",
  hues: [],
  framing: {},
  // How a picture from another device was framed there. See followView in photo.js.
  view: null,
};

// Where tall pictures start.
const tallY = 62;
// The header has another shape in each layout, so each one keeps its own framing of the picture.
const placeKeys = ["zoom", "x", "y", "focusX", "focusY", "textRoom"];

function placeOf(settings) {
  return Object.fromEntries(placeKeys.map((key) => [key, settings[key]]));
}

function inRange(key, value) {
  const [min, max] = ranges[key] || [0, 100];
  // The place follows the finger, without steps.
  const exact = placeKeys.includes(key) ? Number.isFinite : Number.isInteger;
  return exact(value) && value >= min && value <= max;
}

// One look for the whole app. The picture and the Prism can also belong to each layout.
const sharedSettings =
  "theme paperTheme inkTheme accent typography glass particles titleStyle iconStyle iconColor".split(
    " ",
  );

function splitAppearance(settings) {
  const { true: shared, false: own } = Object.groupBy(Object.entries(settings), ([key]) =>
    sharedSettings.includes(key),
  );
  return { shared: Object.fromEntries(shared ?? []), own: Object.fromEntries(own ?? []) };
}

function storedAppearance(layout) {
  const own = JSON.parse(localStorage.getItem(`mizu.appearance.${layout}`));
  let shared = JSON.parse(localStorage.getItem("mizu.appearance"));
  if (!shared) {
    // Each layout once had its own look. The one in use last becomes the look of the app.
    const last = JSON.parse(localStorage.getItem(`mizu.appearance.${savedLayout()}`));
    shared = last && splitAppearance(last).shared;
    if (shared) {
      localStorage.setItem("mizu.appearance", JSON.stringify(shared));
    }
  }
  return (own || shared) && { ...own, ...shared };
}

const ranges = {
  count: [2, 4],
  zoom: [15, 300],
  saturation: [0, 150],
  brightness: [40, 160],
  blur: [0, 36],
  grain: [4, 16],
};

// Families without their own monospaced numbers borrow them from Source Code Pro.
const typefaces = {
  mono: { name: "Source Code Pro", complete: true },
  fira: { name: "Fira Code", complete: true },
  hybrid: { name: "Source Sans 3" },
  cantarell: { name: "Cantarell" },
  round: { name: "Mizu Round" },
  serif: { name: "Noto Serif" },
  system: { name: "Fonte do sistema", family: "system-ui" },
};

const accents = {
  violet: { name: "Violeta", hue: 262 },
  pink: { name: "Rosa", hue: 330 },
  orange: { name: "Laranja", hue: 22 },
  amber: { name: "Âmbar", hue: 42 },
  green: { name: "Verde", hue: 145 },
  cyan: { name: "Ciano", hue: 188 },
  blue: { name: "Azul", hue: 214 },
};

// How Hoje writes its title, date or progress.
const titleStyles = {
  plain: "Simples",
  glass: "Janela",
  crystal: "Cristal",
  water: "Água",
  aurora: "Aurora",
};

const photoModes = {
  horizon: "Horizon",
  sumi: "Sumi",
  essence: "Essence",
};

// Checked here because WebKit on Linux does not know the transparency query, and in CSS an unknown
// condition would turn the glass off for everyone.
const plainSurfaces = matchMedia(
  "(prefers-reduced-transparency: reduce), (prefers-contrast: more), (prefers-contrast: custom)",
);
const systemInk = matchMedia("(prefers-color-scheme: dark)");

function shownTheme(settings) {
  return settings.theme === "system" ? (systemInk.matches ? "ink" : "paper") : settings.theme;
}

let appearance;
let storageWarning = "";

// The app always opens without a route, so the chosen layout is stored apart from the URL.
function savedLayout() {
  try {
    const layout = localStorage.getItem("mizu.layout");
    return Object.hasOwn(concepts, layout) ? layout : "lago";
  } catch {
    return "lago";
  }
}

function rememberLayout(layout) {
  try {
    localStorage.setItem("mizu.layout", layout);
  } catch {
    storageWarning = t("Sem acesso ao armazenamento. O modo escolhido vale só até fechar.");
  }
}

// The layout whose picture and Prism are in use: always the same one, or each its own.
function lookOwner(layout) {
  const owner = localStorage.getItem("mizu.look");
  if (owner === "each") {
    return layout;
  }
  if (Object.hasOwn(concepts, owner)) {
    return owner;
  }
  const last = savedLayout();
  localStorage.setItem("mizu.look", last);
  return last;
}

function sharesLook() {
  try {
    return localStorage.getItem("mizu.look") !== "each";
  } catch {
    return false;
  }
}

// Nothing is copied or lost: each layout keeps what it had for when it shows its own again.
function toggleSharedLook() {
  try {
    localStorage.setItem("mizu.look", sharesLook() ? "each" : concept);
    dateLook(["owner"]);
    lookSent = false;
    storageWarning = "";
  } catch {
    storageWarning = t("Sem acesso ao armazenamento. A escolha vale só até fechar.");
  }
  appearance = readAppearance(concept);
  showAppearance();
}

function initialAppearance(layout) {
  const initial = { ...defaults };
  // Bending the backdrop slows the scrolling of a phone. Liquid is still there to choose.
  if (onAndroid) {
    initial.glass = "frosted";
  }
  if (layout === "caderno") {
    initial.palette = "Musgo";
    initial.distribution = "islands";
  } else if (layout === "mare") {
    initial.palette = "Aurora";
    initial.distribution = "orbit";
  }
  return initial;
}

// Completes what was stored, or throws when this app would not know how to show it.
function checkedAppearance(stored, shown, initial) {
  // Options added after a save start from their initial value.
  const saved = { ...initial, ...stored };
  // The position was once measured between the edges, in the opposite direction. This is exact for
  // the side that fills the frame, and leaves no gap beside the other one.
  if (!stored.framing) {
    const room = 1 - 100 / (1.12 * Math.max(saved.zoom, 100));
    saved.x = 50 + (50 - saved.x) * room;
    saved.y = 50 + (50 - saved.y) * room;
  }
  // Glass was once a switch.
  if (typeof saved.glass === "boolean") {
    saved.glass = saved.glass ? "liquid" : "opaque";
  }
  // These modes were replaced. Their pictures continue in Horizon, which starts at full size.
  if (["spotlight", "ambient", "gallery", "tide", "reed", "mizue", "riso"].includes(saved.mode)) {
    saved.mode = "horizon";
    saved.zoom = Math.max(saved.zoom, 100);
  }
  // The frames of a GIF once had their own name.
  if (saved.movement === "gif") {
    saved.movement = "loop";
  }
  const choices = {
    theme: ["system", "paper", "ink"],
    typography: Object.keys(typefaces),
    glass: ["liquid", "frosted", "opaque"],
    source: ["prism", "image"],
    palette: Object.keys(palettes),
    mode: Object.keys(photoModes),
    distribution: ["flow", "islands", "orbit"],
    effect: Object.keys(photoEffects),
    movement: Object.keys(photoMovements),
    particles: Object.keys(particleKinds),
    titleStyle: Object.keys(titleStyles),
    accent: ["auto", ...Object.keys(accents)],
    iconStyle: Object.keys(iconStyles),
  };
  for (const [key, allowed] of Object.entries(choices)) {
    if (!allowed.includes(saved[key])) {
      throw new Error("Invalid option");
    }
  }
  for (const [key, value] of Object.entries(initial)) {
    if (typeof value !== typeof saved[key]) {
      throw new Error("Invalid setting");
    }
    if (typeof value === "number" && !inRange(key, saved[key])) {
      throw new Error("Invalid range");
    }
  }
  for (const place of Object.values(saved.framing)) {
    // Older versions always kept all of the room.
    place.textRoom ??= initial.textRoom;
    if (!placeKeys.every((key) => inRange(key, place[key]))) {
      throw new Error("Invalid framing");
    }
  }
  if (saved.view) {
    const { zoom, x, height } = saved.view;
    if (!inRange("zoom", zoom) || !inRange("x", x) || !(height > 0 && height < 100)) {
      throw new Error("Invalid view");
    }
  }
  Object.assign(saved, saved.framing[shown]);
  if (
    !(
      ["auto", ...Object.keys(accents)].includes(saved.iconColor) ||
      /^#[0-9a-f]{6}$/i.test(saved.iconColor)
    ) ||
    !/^([0-9a-f]{32})?$/.test(saved.animation) ||
    !Array.isArray(saved.hues) ||
    ![0, 4].includes(saved.hues.length) ||
    !saved.hues.every((value) => Number.isInteger(value) && value >= 0 && value < 360) ||
    (saved.source === "image" && !saved.image) ||
    (saved.image && !/^data:image\/(webp|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(saved.image))
  ) {
    throw new Error("Invalid composition");
  }
  return saved;
}

function readAppearance(shown) {
  let layout = shown;
  try {
    layout = lookOwner(shown);
  } catch {
    // Without storage every layout starts from its own defaults, and the read below warns.
  }
  const initial = initialAppearance(layout);
  try {
    const stored = storedAppearance(layout);
    return stored ? checkedAppearance(stored, shown, initial) : initial;
  } catch {
    storageWarning = t("Não foi possível ler as preferências locais. Usando a aparência inicial.");
    return initial;
  }
}

function saveAppearance(changes) {
  const before = appearance;
  appearance = { ...appearance, ...changes };
  try {
    const { shared, own } = splitAppearance(appearance);
    const owner = lookOwner(concept);
    localStorage.setItem("mizu.appearance", JSON.stringify(shared));
    localStorage.setItem(`mizu.appearance.${owner}`, JSON.stringify(own));
    dateChanges(before, appearance, owner);
    lookSent = false;
    storageWarning = "";
  } catch {
    storageWarning = t("Sem espaço ou acesso ao armazenamento. Alterações válidas só nesta aba.");
  }
  showAppearance();
}

function showAppearance() {
  if (shownTheme(appearance) === document.body.dataset.theme) {
    render();
  } else {
    changeTheme(() => render());
  }
}

plainSurfaces.addEventListener("change", () => {
  if (appearance) {
    render();
  }
});

systemInk.addEventListener("change", () => {
  if (appearance?.theme === "system") {
    showAppearance();
  }
});

// Soft accents are independent of the neutral lightness scale used for readable content.
function colors(settings) {
  const isPhoto = settings.source === "image";
  const hues = isPhoto ? settings.hues : palettes[settings.palette];
  const strength = isPhoto ? settings.intensity : 80;
  const saturation = hues.length && (isPhoto || settings.palette !== "Névoa") ? strength : 0;
  return { hues: hues.length ? hues : palettes.Névoa, saturation };
}

function paintTheme(settings) {
  const theme = shownTheme(settings);
  const dark = theme === "ink";
  const chosen = chosenTheme(settings, theme);
  // The picture theme also colors the activities, even while the Prism is on screen.
  const source = chosen?.id === "picture" ? "image" : settings.source;
  const { hues, saturation } = colors({ ...settings, source });
  const isPhoto = source === "image";
  const tone = (scale, light, shadow) =>
    `hsl(${hues[0]} ${Math.round(saturation * scale)}% ${dark ? shadow : light}%)`;
  const tokens = {
    paper: tone(0.36, 97, 6),
    panel: tone(0.12, 99.9, 11),
    ink: tone(0.2, 12, 96),
    quiet: tone(0.08, 32, 77),
    line: tone(0.22, 90, 23),
    edge: tone(0.25, 91, 19),
    control: tone(0.32, 95, 17),
    accent: tone(0.5, 29, 78),
    indicator: tone(0.42, 33, 76),
  };
  if (isPhoto) {
    // Keep text and progress on separate lightness scales, even on a colorful backdrop.
    tokens.paper = tone(0.58, 96, 7);
    tokens.panel = tone(0.38, 99, 12);
    tokens.control = tone(0.42, 93, 19);
    tokens.indicator = tone(0.62, 31, 76);
    tokens.quiet = tone(0.09, 28, 79);
    tokens.frost = `color-mix(in srgb, ${tone(0.52, 98, 15)} 80%, transparent)`;
    tokens.shine = `color-mix(in srgb, ${tone(0.45, 87, 68)} ${dark ? 26 : 54}%, transparent)`;
  }
  tokens.selected = tokens.ink;
  if (chosen) {
    Object.assign(tokens, themeTokens(chosen));
    tokens.frost = `color-mix(in srgb, ${tokens.panel} 80%, transparent)`;
  }
  if (settings.accent !== "auto") {
    const { hue } = accents[settings.accent];
    const grounds = [tokens.paper, tokens.panel].map(channels);
    const strongest = dark ? [255, 255, 255] : [0, 0, 0];
    const color = channels(dark ? `hsl(${hue} 68% 74%)` : `hsl(${hue} 58% 32%)`);
    tokens.selected = `rgb(${legible(color, grounds, strongest).join(" ")})`;
    tokens.accent = tokens.selected;
    tokens.indicator = tokens.selected;
  }
  document.body.style.removeProperty("--frost");
  document.body.style.removeProperty("--shine");
  for (const [name, color] of Object.entries(tokens)) {
    document.body.style.setProperty("--" + name, color);
  }
  hues.forEach((hue, i) => {
    const chroma = Math.round(saturation * (isPhoto ? 0.8 - i * 0.055 : 0.8));
    const lightness = (dark ? 67 : 77) + (isPhoto ? [0, 3, -4, 1][i] : 0);
    document.body.style.setProperty(`--tint-${i}`, `hsl(${hue} ${chroma}% ${lightness}%)`);
  });
  document.body.dataset.theme = theme;
  document.body.dataset.typography = settings.typography;
  document.body.dataset.title = settings.titleStyle;
  document.body.classList.toggle("solid", settings.glass === "opaque" || plainSurfaces.matches);
  document.body.classList.toggle("liquid", settings.glass === "liquid");
  document.querySelector('meta[name="theme-color"]').content = tokens.paper;
  paintBars();
}

// Center offsets and diameters relative to a 100-unit header height.
const positions = {
  flow: [
    [-37, 0, 92],
    [13, -8, 76],
    [56, 13, 61],
    [-8, 20, 50],
  ],
  islands: [
    [-2, 0, 93],
    [57, 8, 70],
    [-56, -12, 62],
    [-32, 22, 44],
  ],
  orbit: [
    [20, -4, 84],
    [-27, 13, 66],
    [-12, -18, 50],
    [28, 19, 43],
  ],
};

// Moving light keeps a core busy, so it rests while nobody is looking at the window.
let restedTime = 0;
let restingSince = null;
// Set where every movement costs a redraw of the whole screen: see android.js.
let untouched = false;

function lightTime() {
  return (restingSince ?? performance.now()) - restedTime;
}

function restLight() {
  const resting = untouched || document.hidden || !document.hasFocus();
  if (resting === (restingSince !== null)) {
    return;
  }
  if (resting) {
    restingSince = performance.now();
  } else {
    restedTime += performance.now() - restingSince;
    restingSince = null;
  }
  document.body.classList.toggle("resting", resting);
}

window.addEventListener("focus", restLight);
window.addEventListener("blur", restLight);
document.addEventListener("visibilitychange", restLight);

function prism(settings) {
  const discs = positions[settings.distribution].slice(0, settings.count);
  const shapes = discs.map(([x, y, diameter], index) => {
    // Trace the rims behind this pane from its local center, then offset them through the glass.
    const edges = discs
      .slice(0, index)
      .map(
        ([backX, backY, size]) =>
          `<span style="--dx:${backX - x};--dy:${backY - y};--size:${size}"></span>`,
      );
    return `<i class="prism-disc" style="--x:${x};--y:${y};--diameter:${diameter}">
      ${edges.join("")}</i>`;
  });
  // Sharp glass on one side of the focus, the same discs dissolving into light on the other.
  const haze = discs
    .map(
      ([x, y, diameter]) =>
        `<i class="prism-haze" style="--x:${x};--y:${y};--diameter:${diameter}"></i>`,
    )
    .join("");
  const layers = settings.glow
    ? [
        ["sharp", shapes.join("")],
        ["soft", haze],
        ["wide", haze],
      ]
    : [["plain", shapes.join("")]];
  // A shared clock keeps the light in phase when the view is rebuilt.
  return `<div aria-hidden="true" class="prism ${settings.motion ? "drift" : ""}"
    style="--glint:${settings.reflections / 100};--lens:${settings.lenses / 100};
      --glow:${settings.glow / 100};--clock:${(-lightTime() / 1000).toFixed(2)}s;
      opacity:${settings.opacity / 100}">
    ${layers
      .map(
        ([name, content]) =>
          `<span class="veil ${name}"><span class="still">${content}</span></span>`,
      )
      .join("")}</div>`;
}

function scene(settings = appearance) {
  if (settings.source === "prism") {
    return prism(settings);
  }
  return settings.mode === "essence" ? "" : photoLayer(settings);
}

// Weight visible midtones above highlights, near-black detail and transparent margins.
function paletteFromPixels(pixels) {
  const weights = new Array(24).fill(0);
  let coverage = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const red = pixels[i];
    const green = pixels[i + 1];
    const blue = pixels[i + 2];
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    const range = max - min;
    const alpha = pixels[i + 3] / 255;
    coverage += alpha;
    if (range < 16 || max < 32 || !alpha) {
      continue;
    }
    let hue;
    if (max === red) {
      hue = (green - blue) / range;
    } else if (max === green) {
      hue = (blue - red) / range + 2;
    } else {
      hue = (red - green) / range + 4;
    }
    const lightness = (max + min) / 510;
    const weight = alpha * range * Math.sin(Math.PI * lightness);
    weights[(Math.round(hue * 4) + 24) % 24] += weight;
  }
  const ranked = weights
    .map((weight, bin) => ({
      hue: bin * 15,
      weight: weight + 0.38 * (weights[(bin + 23) % 24] + weights[(bin + 1) % 24]),
    }))
    .filter((item) => item.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  if (!ranked.length || ranked[0].weight < coverage * 1.4) {
    return [];
  }

  // Prefer distinct accents over repeating adjacent bins of a single dominant color.
  const hues = [];
  for (const candidate of ranked) {
    if (candidate.weight < ranked[0].weight * 0.045 || hues.length === 4) {
      break;
    }
    const distinct = hues.every((hue) => {
      const distance = Math.abs(hue - candidate.hue);
      return Math.min(distance, 360 - distance) >= 30;
    });
    if (distinct) {
      hues.push(candidate.hue);
    }
  }
  for (const offset of [15, -15, 30, -30]) {
    const hue = (hues[0] + offset + 360) % 360;
    if (hues.length < 4 && !hues.includes(hue)) {
      hues.push(hue);
    }
  }
  return hues;
}

// The preferences have little room, so a detailed picture gives up quality before size.
function storedPhoto(canvas) {
  // WebKit answers with another type where it cannot write WebP.
  const webp = newCanvas(1, 1).toDataURL("image/webp").startsWith("data:image/webp;");
  const type = webp ? "image/webp" : "image/jpeg";
  let image = "";
  for (const [longest, quality] of [
    [2400, 0.88],
    [2400, 0.76],
    [2000, 0.76],
    [1600, 0.74],
  ]) {
    const scale = Math.min(1, longest / Math.max(canvas.width, canvas.height));
    const smaller = newCanvas(Math.ceil(canvas.width * scale), Math.ceil(canvas.height * scale));
    const context = smaller.getContext("2d");
    if (!webp) {
      context.fillStyle = "white";
      context.fillRect(0, 0, smaller.width, smaller.height);
    }
    context.imageSmoothingQuality = "high";
    context.drawImage(canvas, 0, 0, smaller.width, smaller.height);
    image = smaller.toDataURL(type, quality);
    if (image.length <= 800000) {
      break;
    }
  }
  return image;
}

async function readPhoto(file) {
  if (!/^image\/(jpeg|png|webp|avif|gif|bmp|heic|heif)$/i.test(file.type)) {
    throw new Error("Unsupported image type");
  }
  const bitmap = await createImageBitmap(file);
  try {
    return pictureFrom(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

// What the settings keep of a picture or of one frame of a video.
function pictureFrom(source, width, height) {
  const scale = Math.min(1, 2400 / Math.max(width, height));
  const canvas = newCanvas(width * scale, height * scale);
  canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
  const sample = document.createElement("canvas");
  sample.width = 48;
  sample.height = 48;
  const sampleContext = sample.getContext("2d");
  sampleContext.drawImage(canvas, 0, 0, 48, 48);
  const hues = paletteFromPixels(sampleContext.getImageData(0, 0, 48, 48).data);
  return { image: storedPhoto(canvas), hues, aspect: canvas.width / canvas.height };
}
