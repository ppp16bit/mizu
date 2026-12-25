function clamp(value) {
  return Math.min(1, Math.max(0, value));
}

function ease(amount) {
  return amount * amount * (3 - 2 * amount);
}

// Sumi: repaint the tones as a few washes of a single ink, with the grain of a dry brush.
function paintWithInk(output, settings, scale) {
  const { width, height } = output.canvas;
  const pixels = output.getImageData(0, 0, width, height);
  const { data } = pixels;
  const tones = stretchedTones(pixels);
  const dark = shownTheme(settings) === "ink";
  const { hues, saturation } = colors(settings);
  const ink = channels(`hsl(${hues[0]} ${saturation * 0.5}% ${dark ? 84 : 20}%)`);
  const washes = 5;
  for (let index = 0; index < tones.length; index++) {
    const x = Math.floor((index % width) / scale);
    const y = Math.floor(index / width / scale);
    // Long horizontal fibers, with a little fine grain.
    const fiber = Math.sin(y * 1.7 + Math.sin(x * 0.021 + y * 0.6) * 2.4) * 0.5;
    const grain = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) * 0.5;
    const amount = (dark ? tones[index] : 1 - tones[index]) + (fiber + grain) * 0.05;
    const level = clamp(amount) * washes;
    const base = Math.floor(level);
    const wash = (base + ease(clamp((level - base - 0.3) / 0.4))) / washes;
    data[index * 4] = ink[0];
    data[index * 4 + 1] = ink[1];
    data[index * 4 + 2] = ink[2];
    data[index * 4 + 3] *= wash ** 1.15;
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
