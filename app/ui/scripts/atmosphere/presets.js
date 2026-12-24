// Palettes known from code editors name their own card color.
function codeTheme(id, name, mode, [paper, panel, ink, accent]) {
  return { id, name, mode, paper, panel, ink, accent, code: true };
}

// A theme is a page color, a text color and an accent. Everything else derives from them.
const builtInThemes = [
  { id: "neve", name: "Neve", mode: "paper", paper: "#eef2f7", ink: "#17212e", accent: "#2563a8" },
  {
    id: "linho",
    name: "Linho",
    mode: "paper",
    paper: "#f8f6f1",
    ink: "#26241f",
    accent: "#5f5a4d",
  },
  {
    id: "areia",
    name: "Areia",
    mode: "paper",
    paper: "#f4eee2",
    ink: "#2e261b",
    accent: "#9a5b1e",
  },
  {
    id: "pessego",
    name: "Pêssego",
    mode: "paper",
    paper: "#fbeee6",
    ink: "#33211a",
    accent: "#b8502c",
  },
  { id: "rosa", name: "Rosa", mode: "paper", paper: "#f9ecef", ink: "#33191f", accent: "#b03a5b" },
  {
    id: "lavanda",
    name: "Lavanda",
    mode: "paper",
    paper: "#f0edf8",
    ink: "#262038",
    accent: "#6d4bb8",
  },
  { id: "ceu", name: "Céu", mode: "paper", paper: "#e6f1f8", ink: "#13262f", accent: "#0f6f93" },
  {
    id: "salvia",
    name: "Sálvia",
    mode: "paper",
    paper: "#e9f0e8",
    ink: "#1b2a20",
    accent: "#2f7350",
  },
  {
    id: "limao",
    name: "Limão",
    mode: "paper",
    paper: "#f3f5dc",
    ink: "#262a12",
    accent: "#667213",
  },
  {
    id: "jornal",
    name: "Jornal",
    mode: "paper",
    paper: "#ebebe8",
    ink: "#161616",
    accent: "#b3261e",
  },
  { id: "noite", name: "Noite", mode: "ink", paper: "#0b0e14", ink: "#dfe3ea", accent: "#e6b450" },
  { id: "breu", name: "Breu", mode: "ink", paper: "#000000", ink: "#f2f2f2", accent: "#ffffff" },
  {
    id: "carvao",
    name: "Carvão",
    mode: "ink",
    paper: "#141414",
    ink: "#ededed",
    accent: "#c9c9c9",
  },
  {
    id: "oceano",
    name: "Oceano",
    mode: "ink",
    paper: "#071722",
    ink: "#d9ecf5",
    accent: "#58c4e8",
  },
  { id: "anil", name: "Anil", mode: "ink", paper: "#10132a", ink: "#e0e4fb", accent: "#8fa2ff" },
  {
    id: "ameixa",
    name: "Ameixa",
    mode: "ink",
    paper: "#17111d",
    ink: "#ece3f3",
    accent: "#cf9bf0",
  },
  { id: "vinho", name: "Vinho", mode: "ink", paper: "#1d0d13", ink: "#f6e2e7", accent: "#f0819c" },
  { id: "brasa", name: "Brasa", mode: "ink", paper: "#1a100b", ink: "#f7e7dc", accent: "#ff9457" },
  { id: "cafe", name: "Café", mode: "ink", paper: "#1b1511", ink: "#f0e6da", accent: "#d6a772" },
  {
    id: "floresta",
    name: "Floresta",
    mode: "ink",
    paper: "#0c1512",
    ink: "#dcebe2",
    accent: "#5fd39a",
  },
  codeTheme("solarizedLight", "Solarized Light", "paper", [
    "#eee8d5",
    "#fdf6e3",
    "#586e75",
    "#268bd2",
  ]),
  codeTheme("zeronDark", "Zeron Dark", "ink", ["#060606", "#0d0d0d", "#ececec", "#8b7cf6"]),
  codeTheme("darkPlus", "Dark+", "ink", ["#181818", "#1e1e1e", "#d4d4d4", "#007acc"]),
  codeTheme("catppuccinMocha", "Catppuccin Mocha", "ink", [
    "#181825",
    "#1e1e2e",
    "#cdd6f4",
    "#cba6f7",
  ]),
  codeTheme("tokyoNight", "Tokyo Night", "ink", ["#16161e", "#1a1b26", "#c0caf5", "#7aa2f7"]),
  codeTheme("dracula", "Dracula", "ink", ["#21222c", "#282a36", "#f8f8f2", "#bd93f9"]),
  codeTheme("githubDark", "GitHub Dark", "ink", ["#010409", "#0d1117", "#e6edf3", "#2f81f7"]),
  codeTheme("ayuDark", "Ayu Dark", "ink", ["#0d1017", "#10141c", "#bfbdb6", "#e6b450"]),
  codeTheme("ayuMirage", "Ayu Mirage", "ink", ["#1f2430", "#242936", "#cccac2", "#ffcc66"]),
  codeTheme("gruvboxDark", "Gruvbox Dark", "ink", ["#1d2021", "#282828", "#ebdbb2", "#8ec07c"]),
  codeTheme("rosePineMoon", "Rosé Pine Moon", "ink", ["#1f1d2e", "#232136", "#e0def4", "#c4a7e7"]),
  codeTheme("nord", "Nord", "ink", ["#292e39", "#2e3440", "#e5e9f0", "#88c0d0"]),
  codeTheme("oneDarkPro", "One Dark Pro", "ink", ["#21252b", "#282c34", "#d7dae0", "#528bff"]),
  codeTheme("atomOneDark", "Atom One Dark", "ink", ["#21252b", "#282c34", "#abb2bf", "#528bff"]),
  codeTheme("nightOwl", "Night Owl", "ink", ["#01111d", "#011627", "#d6deeb", "#82aaff"]),
  codeTheme("winterIsComing", "Winter is Coming", "ink", [
    "#01111d",
    "#011627",
    "#a7dbf7",
    "#219fd5",
  ]),
  codeTheme("palenight", "Palenight", "ink", ["#232635", "#292d3e", "#bfc7d5", "#82aaff"]),
  codeTheme("synthwave84", "SynthWave ’84", "ink", ["#241b2f", "#262335", "#ffffff", "#ff7edb"]),
  codeTheme("shadesOfPurple", "Shades of Purple", "ink", [
    "#222244",
    "#2d2b55",
    "#ffffff",
    "#fad000",
  ]),
  codeTheme("cobalt2", "Cobalt2", "ink", ["#15232d", "#193549", "#ffffff", "#ffc600"]),
  codeTheme("andromeda", "Andromeda", "ink", ["#1e2027", "#23262e", "#d5ced9", "#00e8c6"]),
  codeTheme("solarizedDark", "Solarized Dark", "ink", ["#002b36", "#073642", "#93a1a1", "#268bd2"]),
];

// "Cores da imagem" follows the stored picture even while the Prism or Essence is on screen. Its
// strongest color sets the page and the second one stands out from it.
function pictureTheme({ image, hues, intensity }, mode) {
  if (!image) {
    return undefined;
  }
  const [page, detail] = hues;
  const tone = (hue, saturation, lightness) =>
    `hsl(${hue ?? 0} ${hues.length ? Math.round((saturation * intensity) / 75) : 0}% ${lightness}%)`;
  const theme = { id: "picture", name: "Cores da imagem", mode };
  return mode === "ink"
    ? { ...theme, paper: tone(page, 48, 9), ink: tone(page, 40, 93), accent: tone(detail, 78, 70) }
    : {
        ...theme,
        paper: tone(page, 52, 91),
        ink: tone(page, 45, 13),
        accent: tone(detail, 70, 36),
      };
}

function chosenTheme(settings, mode) {
  const id = settings[mode + "Theme"];
  if (id === "picture") {
    return pictureTheme(settings, mode);
  }
  return builtInThemes.find((theme) => theme.id === id && theme.mode === mode);
}

const colorProbe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });

function channels(color) {
  colorProbe.fillStyle = color;
  colorProbe.fillRect(0, 0, 1, 1);
  return [...colorProbe.getImageData(0, 0, 1, 1).data].slice(0, 3);
}

function luminance(color) {
  const [red, green, blue] = color.map((value) =>
    value <= 10 ? value / 3294 : ((value / 255 + 0.055) / 1.055) ** 2.4,
  );
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

function contrast(first, second) {
  const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

function blend(from, to, amount) {
  return from.map((value, index) => Math.round(value + (to[index] - value) * amount));
}

// Move a color toward a stronger one only as far as reading requires.
function legible(color, grounds, stronger) {
  for (let amount = 0; amount < 1; amount += 0.1) {
    const candidate = blend(color, stronger, amount);
    if (grounds.every((ground) => contrast(candidate, ground) >= 4.6)) {
      return candidate;
    }
  }
  return stronger;
}

function themeTokens({ mode, ...theme }) {
  const dark = mode === "ink";
  const strongest = dark ? [255, 255, 255] : [0, 0, 0];
  const paper = channels(theme.paper);
  const panel = theme.panel
    ? channels(theme.panel)
    : blend(paper, [255, 255, 255], dark ? 0.055 : 0.7);
  const ink = legible(channels(theme.ink), [paper, panel], strongest);
  const control = blend(panel, ink, 0.08);
  const accent = legible(channels(theme.accent), [paper, panel], strongest);
  const tokens = {
    ...{ paper, panel, ink, control, accent },
    quiet: legible(blend(panel, ink, 0.66), [paper, panel, control], ink),
    line: blend(panel, ink, 0.14),
    edge: blend(panel, ink, 0.1),
    indicator: accent,
    selected: accent,
  };
  return Object.fromEntries(
    Object.entries(tokens).map(([name, color]) => [name, `rgb(${color.join(" ")})`]),
  );
}
