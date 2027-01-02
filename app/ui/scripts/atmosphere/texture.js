const photoEffects = {
  none: "Nenhum",
  dither: "Dither",
  ascii: "ASCII",
  halftone: "Meio-tom",
  scanlines: "Linhas",
  dots: "Pontos",
  words: "Palavras",
};

// Every printable character. Each one is compared with the picture in two columns and three rows.
const glyphs = String.fromCharCode(...Array.from({ length: 95 }, (_, index) => index + 32));
const zones = { columns: 2, rows: 3, total: 6 };
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function newCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

// One averaged color per cell, read back for its brightness.
function sampleCells(source, columns, rows) {
  const cells = newCanvas(columns, rows);
  const context = cells.getContext("2d", { willReadFrequently: true });
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, columns, rows);
  return { cells, context, pixels: context.getImageData(0, 0, columns, rows) };
}

function brightness({ data }, index) {
  return (
    (data[index * 4] * 0.299 + data[index * 4 + 1] * 0.587 + data[index * 4 + 2] * 0.114) / 255
  );
}

// Ordered dithering keeps the hues and reduces each channel to four levels.
function ditherPicture(source, cell) {
  const { cells, context, pixels } = sampleCells(
    source,
    Math.ceil(source.width / cell),
    Math.ceil(source.height / cell),
  );
  const { data, width } = pixels;
  for (let index = 0; index < data.length / 4; index++) {
    const threshold =
      (bayer[((index % width) & 3) + (Math.floor(index / width) & 3) * 4] + 0.5) / 16;
    for (let channel = 0; channel < 3; channel++) {
      const level = (data[index * 4 + channel] / 255) * 3;
      data[index * 4 + channel] = Math.floor(level + threshold) * 85;
    }
  }
  context.putImageData(pixels, 0, 0);
  const result = newCanvas(source.width, source.height);
  const output = result.getContext("2d");
  output.imageSmoothingEnabled = false;
  output.drawImage(cells, 0, 0, cells.width * cell, cells.height * cell);
  return result;
}

// The last characters measured, which every frame of a video asks for again.
let measured = { cell: 0 };

// Draw the characters once and measure how much ink each has in every zone.
function measureGlyphs(cell, height) {
  if (measured.cell === cell) {
    return measured;
  }
  const atlas = newCanvas(cell * glyphs.length, height);
  const context = atlas.getContext("2d", { willReadFrequently: true });
  context.font = `700 ${cell * 1.66}px "Source Code Pro", monospace`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (let glyph = 0; glyph < glyphs.length; glyph++) {
    context.fillText(glyphs[glyph], (glyph + 0.5) * cell, height / 2);
  }
  const { data } = context.getImageData(0, 0, atlas.width, height);
  const shapes = new Float32Array(glyphs.length * zones.total);
  for (let y = 0; y < height; y++) {
    const row = Math.floor((y * zones.rows) / height);
    for (let x = 0; x < atlas.width; x++) {
      const column = Math.floor(((x % cell) * zones.columns) / cell);
      const zone = row * zones.columns + column;
      shapes[Math.floor(x / cell) * zones.total + zone] += data[(y * atlas.width + x) * 4 + 3];
    }
  }
  // Even the densest character leaves gaps, so its ink counts as full.
  for (let zone = 0; zone < zones.total; zone++) {
    let most = 1;
    for (let at = zone; at < shapes.length; at += zones.total) {
      most = Math.max(most, shapes[at]);
    }
    for (let at = zone; at < shapes.length; at += zones.total) {
      shapes[at] /= most;
    }
  }
  const glyphsOfCell = { cell, ink: data, inkWidth: atlas.width, shapes };
  // Until the font is open these are the characters of another one.
  if (document.fonts.check('700 16px "Source Code Pro"')) {
    measured = glyphsOfCell;
  }
  return glyphsOfCell;
}

function closestGlyph(shapes, wanted) {
  let best = 0;
  let least = Infinity;
  for (let glyph = 0; glyph < glyphs.length; glyph++) {
    let distance = 0;
    for (let zone = 0; zone < zones.total; zone++) {
      distance += (shapes[glyph * zones.total + zone] - wanted[zone]) ** 2;
    }
    if (distance < least) {
      least = distance;
      best = glyph;
    }
  }
  return best;
}

function tonesOf(pixels) {
  const tones = new Float32Array(pixels.data.length / 4);
  for (let index = 0; index < tones.length; index++) {
    tones[index] = brightness(pixels, index);
  }
  return tones;
}

// The darkest tone and how far the lightest is from it, without the extremes.
function toneRange(pixels, tones = tonesOf(pixels)) {
  // A regular sample is enough to find the extremes of a large picture.
  const every = Math.ceil(tones.length / 20000);
  const ordered = tones.filter((_, index) => index % every === 0).sort();
  const low = ordered[Math.floor(ordered.length * 0.03)];
  return [low, Math.max(ordered[Math.floor(ordered.length * 0.97)] - low, 0.15)];
}

// Stretch the tones so a dim or washed-out picture still uses every character.
function stretchedTones(pixels) {
  const tones = tonesOf(pixels);
  const [low, range] = toneRange(pixels, tones);
  return tones.map((tone) => Math.min(1, Math.max(0, (tone - low) / range)));
}

// Each cell becomes the character most like that piece of the picture, in one color.
function asciiPicture(source, cell, dark) {
  const height = Math.round(cell * 1.6);
  const columns = Math.ceil(source.width / cell);
  const rows = Math.ceil(source.height / height);
  const { pixels } = sampleCells(source, columns, rows);
  const detail = sampleCells(source, columns * zones.columns, rows * zones.rows);
  const tones = stretchedTones(detail.pixels);
  const { ink, inkWidth, shapes } = measureGlyphs(cell, height);
  const result = newCanvas(source.width, source.height);
  const output = result.getContext("2d");
  // Thousands of small copies are slow in WebKit, so the characters are written as pixels.
  const marks = output.createImageData(columns * cell, rows * height);
  const wanted = new Float32Array(zones.total);
  // Similar cells share a character, so each kind of cell is compared only once.
  const matches = new Map();
  for (let index = 0; index < columns * rows; index++) {
    const column = index % columns;
    const row = Math.floor(index / columns);
    for (let zone = 0; zone < zones.total; zone++) {
      const x = column * zones.columns + (zone % zones.columns);
      const y = row * zones.rows + Math.floor(zone / zones.columns);
      const tone = tones[y * columns * zones.columns + x];
      // A small fixed variation keeps flat areas from repeating a single character.
      const noise = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) * 0.14;
      wanted[zone] = Math.max(0, (dark ? tone : 1 - tone) ** 0.85 + noise);
    }
    // Deepen the difference inside the cell so characters follow the contours.
    const peak = wanted.reduce((most, value) => Math.max(most, value), 0.01);
    let kind = 0;
    for (let zone = 0; zone < zones.total; zone++) {
      const level = Math.round(peak * (wanted[zone] / peak) ** 1.5 * 8);
      wanted[zone] = level / 8;
      kind = kind * 16 + level;
    }
    let glyph = matches.get(kind);
    if (glyph === undefined) {
      glyph = closestGlyph(shapes, wanted);
      matches.set(kind, glyph);
    }
    // Density already carries the tone, so the color can stay vivid.
    const color = pixels.data.subarray(index * 4, index * 4 + 3);
    const brightest = Math.max(...color, 70);
    const gain = dark ? (255 / brightest) ** 0.7 : Math.min(1, 150 / brightest);
    for (let y = 0; y < height; y++) {
      const to = ((row * height + y) * marks.width + column * cell) * 4;
      const from = (y * inkWidth + glyph * cell) * 4;
      for (let x = 0; x < cell * 4; x += 4) {
        marks.data[to + x] = color[0] * gain;
        marks.data[to + x + 1] = color[1] * gain;
        marks.data[to + x + 2] = color[2] * gain;
        marks.data[to + x + 3] = ink[from + x + 3];
      }
    }
  }
  output.putImageData(marks, 0, 0);
  output.globalCompositeOperation = "destination-over";
  output.fillStyle = dark ? "rgba(5,7,9,.62)" : "rgba(255,255,255,.7)";
  output.fillRect(0, 0, result.width, result.height);
  output.drawImage(source, 0, 0);
  return result;
}

// Thousands of arcs are slow in WebKit too, so the dots are written as pixels. Where two of them
// touch, the stronger one counts.
function stampDots(width, height, place) {
  const canvas = newCanvas(width, height);
  const context = canvas.getContext("2d");
  const marks = context.createImageData(canvas.width, canvas.height);
  place((x, y, radius) => {
    const [top, bottom] = [Math.max(0, Math.floor(y - radius)), Math.min(height, y + radius + 1)];
    const [left, right] = [Math.max(0, Math.floor(x - radius)), Math.min(width, x + radius + 1)];
    for (let row = top; row < bottom; row++) {
      const down = (row + 0.5 - y) ** 2;
      for (let column = left; column < right; column++) {
        const inside = radius + 0.5 - Math.sqrt((column + 0.5 - x) ** 2 + down);
        const at = (row * marks.width + column) * 4 + 3;
        if (inside * 255 > marks.data[at]) {
          marks.data[at] = inside * 255;
        }
      }
    }
  });
  context.putImageData(marks, 0, 0);
  return canvas;
}

function halftoneMarks(mask, source, cell, dark) {
  const columns = Math.ceil(source.width / cell) + 1;
  const rows = Math.ceil(source.height / (cell / 2)) + 1;
  const { pixels } = sampleCells(source, columns, rows);
  const dots = stampDots(source.width, source.height, (stamp) => {
    for (let index = 0; index < columns * rows; index++) {
      const light = brightness(pixels, index);
      const radius = cell * 0.52 * Math.sqrt(dark ? light : 1 - light);
      const row = Math.floor(index / columns);
      // Alternate rows shift by half a cell, like a screen turned 45 degrees.
      stamp(((index % columns) + (row % 2 ? 0.5 : 0)) * cell, (row * cell) / 2, radius);
    }
  });
  mask.drawImage(dots, 0, 0);
}

function scanlineMarks(mask, source, cell) {
  const period = Math.max(2, Math.round(cell * 0.6));
  for (let y = 0; y < source.height; y += period) {
    mask.fillRect(0, y, source.width, Math.max(1, Math.round(period * 0.55)));
  }
}

function markPicture(source, draw, cell, dark) {
  const marks = newCanvas(source.width, source.height);
  const mask = marks.getContext("2d");
  draw(mask, source, cell, dark);
  mask.globalCompositeOperation = "source-in";
  mask.drawImage(source, 0, 0);
  if (dark) {
    // Thin marks lose light to the ground around them, so give some back.
    mask.globalCompositeOperation = "source-atop";
    mask.fillStyle = "rgba(255,255,255,.2)";
    mask.fillRect(0, 0, marks.width, marks.height);
  }
  // The ground recedes from the marks: darker over Ink and lighter over Paper.
  const result = newCanvas(source.width, source.height);
  const output = result.getContext("2d");
  output.drawImage(source, 0, 0);
  output.globalCompositeOperation = "source-atop";
  output.fillStyle = dark ? "rgba(6,8,10,.55)" : "rgba(255,255,255,.66)";
  output.fillRect(0, 0, result.width, result.height);
  output.globalCompositeOperation = "source-over";
  output.drawImage(marks, 0, 0);
  return result;
}

// The side of a mark. The same one covers far more of the picture on a phone, as if the effect were
// enlarged, so it shrinks with the width. Large dots would lose the picture, so theirs grow by half.
function markSize({ effect, grain }, scale, width) {
  const narrow = clamp((900 - width / scale) / 500);
  const fitting = grain - (grain - 3) * 0.6 * narrow;
  const size = Math.max(3, Math.round((effect === "dots" ? 2 + fitting / 2 : fitting) * scale));
  // Characters read well below the size of the other marks, and more of them show more detail.
  return effect === "ascii" ? Math.max(4, Math.round(size * 0.8)) : size;
}

// Texture one region of the composition in place. An active clip still applies.
function texturePicture(context, settings, scale) {
  if (settings.effect === "none" || !settings.strength) {
    return;
  }
  const { width, height } = context.canvas;
  const source = newCanvas(width, height);
  source.getContext("2d").drawImage(context.canvas, 0, 0);
  const dark = shownTheme(settings) === "ink";
  // Small previews keep cells large enough to recognize the effect.
  const cell = markSize(settings, scale, width);
  const marks = { halftone: halftoneMarks, scanlines: scanlineMarks };
  let textured;
  if (Object.hasOwn(subjectMarks, settings.effect)) {
    textured = drawSubject(source, settings, cell, scale, dark);
  } else if (settings.effect === "dither") {
    textured = ditherPicture(source, Math.max(1, Math.round(cell / 3)));
  } else if (settings.effect === "ascii") {
    textured = asciiPicture(source, cell, dark);
  } else {
    textured = markPicture(source, marks[settings.effect], cell, dark);
  }
  context.save();
  context.globalAlpha = settings.strength / 100;
  context.drawImage(textured, 0, 0);
  context.restore();
}

// Each option shows its own result over the current picture.
