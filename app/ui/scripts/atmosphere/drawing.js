// Redraws the subject of the picture over a blur of the picture itself, with dots or words of a
// single color.

// Each step only doubles or halves the size, so the blur stays smooth without Canvas filters.
function blurredCopy(source, smallest) {
  const sizes = [];
  let copy = source;
  while (Math.min(copy.width, copy.height) > smallest) {
    sizes.push([copy.width, copy.height]);
    copy = resizedCopy(copy, copy.width / 2, copy.height / 2);
  }
  return sizes.reduceRight((small, [width, height]) => resizedCopy(small, width, height), copy);
}

function resizedCopy(source, width, height) {
  const copy = newCanvas(width, height);
  const context = copy.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, copy.width, copy.height);
  return copy;
}

// How much each cell belongs to the subject, from 0 to 1. It is what stands out from its
// surroundings around the focus: the light parts over Ink and the dark ones over Paper.
function subjectCells(source, ground, columns, rows, settings, dark) {
  const { pixels } = sampleCells(source, columns, rows);
  const around = sampleCells(ground, columns, rows).pixels;
  const tones = stretchedTones(pixels);
  const [focusX, focusY] = [settings.focusX / 100, settings.focusY / 100];
  const ratio = source.width / source.height;
  const reach = 0.25 + (settings.extent / 100) * 1.1;
  return tones.map((tone, index) => {
    const x = ((index % columns) + 0.5) / columns - focusX;
    const y = (Math.floor(index / columns) + 0.5) / rows - focusY;
    const away = Math.hypot(x * Math.min(ratio, 2), y) / reach;
    const difference = brightness(pixels, index) - brightness(around, index);
    const amount = dark ? tone + difference * 2.4 : 1 - tone - difference * 2.4;
    return ease(clamp((amount - 0.42) / 0.75)) * ease(clamp((1 - away) * 2.5));
  });
}

// Dots over the whole picture, larger where it has more light over Ink or more shadow over Paper.
// What stands out from its surroundings counts a little more, so the outlines stay clear.
function drawDots(output, source, ground, settings, cell, dark) {
  const columns = Math.ceil(source.width / cell);
  const rows = Math.ceil(source.height / cell);
  const { pixels } = sampleCells(source, columns, rows);
  const around = sampleCells(ground, columns, rows).pixels;
  const dots = stampDots(source.width, source.height, (stamp) => {
    stretchedTones(pixels).forEach((tone, index) => {
      const raised = tone + brightness(pixels, index) - brightness(around, index);
      const amount = clamp(dark ? raised : 1 - raised);
      if (amount >= 0.03) {
        const radius = cell * 0.56 * Math.sqrt(amount);
        stamp(((index % columns) + 0.5) * cell, (Math.floor(index / columns) + 0.5) * cell, radius);
      }
    });
  });
  const ink = dots.getContext("2d");
  ink.globalCompositeOperation = "source-in";
  ink.fillStyle = output.fillStyle;
  ink.fillRect(0, 0, dots.width, dots.height);
  output.drawImage(dots, 0, 0);
}

// The words of the picture are the habits of the user. They never leave the device with the look.
function pictureWords() {
  const names = habits.filter((habit) => habit.plans.at(-1).active).map(({ name }) => name);
  return names.length ? names : [t("Hoje"), t("Hábitos"), t("Tarefas"), t("Agenda")];
}

// Lines of text run while the subject does and break inside a word where it ends. A second pass
// between the lines makes the strongest parts denser.
function drawWords(output, source, ground, settings, cell, dark) {
  const size = cell * 1.5;
  const step = cell / 2;
  const columns = Math.ceil(source.width / step);
  const rows = Math.ceil(source.height / step);
  const amounts = subjectCells(source, ground, columns, rows, settings, dark);
  const letters = [...pictureWords().join(" ")];
  letters.push(" ");
  output.font = `500 ${size}px "Noto Serif", serif`;
  output.textBaseline = "middle";
  const widths = new Map(letters.map((letter) => [letter, output.measureText(letter).width]));
  let next = 0;
  const write = (row, from, to) => {
    let text = "";
    for (let left = (to - from) * step; left > 0; next = (next + 1) % letters.length) {
      const letter = letters[next];
      left -= widths.get(letter);
      // No line starts with a space.
      text += text || letter !== " " ? letter : "";
    }
    output.fillText(text, from * step, (row + 0.5) * step);
  };
  for (const [first, least] of [
    [1, 0.12],
    [2, 0.72],
  ]) {
    for (let row = first; row < rows; row += 3) {
      let start = -1;
      for (let column = 0; column <= columns; column++) {
        const inside = column < columns && amounts[row * columns + column] > least;
        if (inside && start < 0) {
          start = column;
        } else if (!inside && start >= 0) {
          if (column - start > 1) {
            write(row, start, column);
          }
          start = -1;
        }
      }
    }
  }
}

let filmGrain;

function filmGrainTile() {
  const tile = newCanvas(128, 128);
  const drawing = tile.getContext("2d");
  const noise = drawing.createImageData(128, 128);
  for (let index = 0; index < 128 * 128; index++) {
    const wave = Math.sin((index % 128) * 12.9898 + Math.floor(index / 128) * 78.233) * 43758.5453;
    const value = wave - Math.floor(wave);
    noise.data.fill(value > 0.5 ? 255 : 0, index * 4, index * 4 + 3);
    noise.data[index * 4 + 3] = Math.abs(value - 0.5) * 60;
  }
  drawing.putImageData(noise, 0, 0);
  return tile;
}

// A still noise, like the one of a film.
function addFilmGrain(context, scale) {
  filmGrain ??= filmGrainTile();
  context.save();
  context.scale(Math.max(1, scale * 0.7), Math.max(1, scale * 0.7));
  context.fillStyle = context.createPattern(filmGrain, "repeat");
  context.fillRect(0, 0, context.canvas.width, context.canvas.height);
  context.restore();
}

const subjectMarks = { dots: drawDots, words: drawWords };

function drawSubject(source, settings, cell, scale, dark) {
  const ground = blurredCopy(source, 9);
  const result = newCanvas(source.width, source.height);
  const output = result.getContext("2d");
  output.drawImage(ground, 0, 0);
  output.fillStyle = dark ? "rgba(6,8,10,.3)" : "rgba(255,255,255,.42)";
  output.fillRect(0, 0, result.width, result.height);
  addFilmGrain(output, scale);
  const { hues, saturation } = colors(settings);
  output.fillStyle = `hsl(${hues[0]} ${saturation}% ${dark ? 88 : 24}%)`;
  subjectMarks[settings.effect](output, source, ground, settings, cell, dark);
  return result;
}
