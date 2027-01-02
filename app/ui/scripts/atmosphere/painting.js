function clamp(value) {
  return Math.min(1, Math.max(0, value));
}

function ease(amount) {
  return amount * amount * (3 - 2 * amount);
}

// The strength of the ink for each amount from 0 to 1, in five washes with soft borders.
const washes = 5;
const inkTones = Float32Array.from({ length: 4097 }, (_, index) => {
  const level = (index / 4096) * washes;
  const base = Math.floor(level);
  return ((base + ease(clamp((level - base - 0.3) / 0.4))) / washes) ** 1.15;
});

let brush = { columns: 0, rows: 0 };

// The marks of the brush only depend on the place, so moving the picture reuses them.
function brushMarks(columns, rows) {
  if (brush.columns !== columns || brush.rows !== rows) {
    const marks = new Float32Array(columns * rows);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        // Long horizontal fibers, with a little fine grain.
        const fiber = Math.sin(y * 1.7 + Math.sin(x * 0.021 + y * 0.6) * 2.4) * 0.5;
        const grain = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) * 0.5;
        marks[y * columns + x] = (fiber + grain) * 0.05;
      }
    }
    brush = { columns, rows, marks };
  }
  return brush.marks;
}

function inkColor(settings, dark) {
  const { hues, saturation } = colors(settings);
  return channels(`hsl(${hues[0]} ${saturation * 0.5}% ${dark ? 84 : 20}%)`);
}

// Sumi: repaint the tones as a few washes of a single ink, with the grain of a dry brush.
function paintWithInk(output, settings, scale) {
  const { width, height } = output.canvas;
  const pixels = output.getImageData(0, 0, width, height);
  const { data } = pixels;
  const tones = stretchedTones(pixels);
  const dark = shownTheme(settings) === "ink";
  const ink = inkColor(settings, dark);
  const columns = Math.ceil(width / scale) + 1;
  const marks = brushMarks(columns, Math.ceil(height / scale) + 1);
  for (let row = 0, index = 0; row < height; row++) {
    const start = Math.floor(row / scale) * columns;
    for (let column = 0; column < width; column++, index++) {
      const tone = dark ? tones[index] : 1 - tones[index];
      const amount = clamp(tone + marks[start + Math.floor(column / scale)]);
      data[index * 4] = ink[0];
      data[index * 4 + 1] = ink[1];
      data[index * 4 + 2] = ink[2];
      data[index * 4 + 3] *= inkTones[Math.round(amount * 4096)];
    }
  }
  output.putImageData(pixels, 0, 0);
}

function paintPicture(output, settings, scale) {
  if (settings.mode !== "sumi") {
    return;
  }
  paintWithInk(output, settings, scale);
  if (settings.effect !== "none") {
    // Textures read the tones, which here live in the transparency until they meet the page.
    output.globalCompositeOperation = "destination-over";
    output.fillStyle = document.body.style.getPropertyValue("--paper");
    output.fillRect(0, 0, output.canvas.width, output.canvas.height);
    output.globalCompositeOperation = "source-over";
  }
}
