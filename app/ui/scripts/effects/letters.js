// Letters of glass for the title of Hoje. The shape of the text becomes a mask, a map that bends what
// is behind it and the light on its rim, so nothing but the letters is drawn.
const letterMargin = 14;
const drawnLetters = new Map();

function lettersOf(headline) {
  const box = headline.getBoundingClientRect();
  // The preview is scaled down, and the drawing is not.
  const scale = box.width / headline.offsetWidth;
  const nodes = document.createTreeWalker(headline, NodeFilter.SHOW_TEXT);
  const runs = [];
  while (nodes.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(nodes.currentNode);
    const { left, top } = range.getBoundingClientRect();
    const { font, letterSpacing } = getComputedStyle(nodes.currentNode.parentElement);
    runs.push({
      text: nodes.currentNode.data,
      font,
      letterSpacing,
      x: Math.round((left - box.left) / scale) + letterMargin,
      y: Math.round((top - box.top) / scale) + letterMargin,
    });
  }
  return runs;
}

function drawLetters(runs, width, height, density) {
  const canvas = newCanvas(Math.ceil(width * density), Math.ceil(height * density));
  const context = canvas.getContext("2d");
  context.scale(density, density);
  for (const { text, font, letterSpacing, x, y } of runs) {
    context.font = font;
    context.letterSpacing = letterSpacing;
    context.fillText(text, x, y + context.measureText(text).fontBoundingBoxAscent);
  }
  return canvas;
}

// The mean of the neighbors, along the rows and then along the columns.
function spread(values, width, height, radius) {
  let from = values;
  for (const [length, lines, step, jump] of [
    [width, height, 1, width],
    [height, width, width, 1],
  ]) {
    const to = new Float32Array(from.length);
    for (let line = 0; line < lines; line++) {
      const start = line * jump;
      let sum = 0;
      for (let place = -radius; place < length; place++) {
        sum += place + radius < length ? from[start + (place + radius) * step] : 0;
        sum -= place - radius > 0 ? from[start + (place - radius - 1) * step] : 0;
        if (place >= 0) {
          to[start + place * step] = sum / (radius * 2 + 1);
        }
      }
    }
    from = to;
  }
  return from;
}

// The surface rises from the outline like a drop. Its slope bends the picture and catches the light.
function carveLetters(shape, density, size, glow) {
  const { width, height } = shape;
  const pixels = shape.getContext("2d").getImageData(0, 0, width, height).data;
  const solid = new Float32Array(width * height);
  for (let at = 0; at < solid.length; at++) {
    solid[at] = pixels[at * 4 + 3] / 255;
  }
  const round = (radius) => {
    const reach = Math.max(1, Math.round(radius * density));
    return spread(spread(solid, width, height, reach), width, height, reach);
  };
  const surface = round(size * 0.035);
  const halo = round(5);
  const map = new ImageData(width, height);
  const light = new ImageData(width, height);
  const steep = size * 0.05 * density;
  for (let at = 0; at < solid.length; at++) {
    const column = at % width;
    const pixel = at * 4;
    map.data.fill(128, pixel, pixel + 3);
    map.data[pixel + 3] = 255;
    // Most of the drawing is empty.
    if (halo[at] < 0.002 && surface[at] < 0.002) {
      continue;
    }
    const inside = column > 0 && column < width - 1 && at >= width && at < solid.length - width;
    const slopeX = inside ? (surface[at + 1] - surface[at - 1]) * steep : 0;
    const slopeY = inside ? (surface[at + width] - surface[at - width]) * steep : 0;
    const slope = Math.min(1, Math.hypot(slopeX, slopeY));
    map.data[pixel] = 128 + slopeX * 127;
    map.data[pixel + 1] = 128 + slopeY * 127;
    // From the top left, and a little through the opposite rim.
    const facing = (slopeX + slopeY) / (Math.hypot(slopeX, slopeY) * Math.SQRT2 || 1);
    const shine = slope ** 1.6 * (facing > 0 ? 0.25 + facing * 0.75 : 0.12 - facing * 0.38);
    const around = Math.min(1, halo[at] * 2.4) * (1 - solid[at]) * 0.8;
    const lit = shine * solid[at] >= around;
    light.data[pixel] = lit ? 255 : glow[0];
    light.data[pixel + 1] = lit ? 255 : glow[1];
    light.data[pixel + 2] = lit ? 255 : glow[2];
    light.data[pixel + 3] = Math.max(shine * solid[at], around) * 255;
  }
  return { map, light };
}

function imageAddress(content, density = 1) {
  const full = newCanvas(content.width, content.height);
  full.getContext("2d").putImageData(content, 0, 0);
  if (density === 1) {
    return full.toDataURL();
  }
  const small = newCanvas(Math.ceil(full.width / density), Math.ceil(full.height / density));
  small.getContext("2d").drawImage(full, 0, 0, small.width, small.height);
  return small.toDataURL();
}

function glassLetters(runs, width, height, size) {
  const paper = document.body.style.getPropertyValue("--paper");
  const density = Math.min(3, Math.max(2, devicePixelRatio));
  // The bend and the light are soft, and need fewer points than the outline.
  const carved = 2;
  const key = JSON.stringify([runs, width, height, paper, density]);
  if (!drawnLetters.has(key)) {
    // Hoje and its preview, before and after a change.
    if (drawnLetters.size > 3) {
      const [oldest, { id }] = drawnLetters.entries().next().value;
      drawnLetters.delete(oldest);
      document.getElementById(id)?.remove();
    }
    const shape = drawLetters(runs, width, height, carved);
    const { map, light } = carveLetters(shape, carved, size, channels(paper));
    const id = `letters-${newId()}`;
    if (bendsBackdrop) {
      lensDefs.insertAdjacentHTML(
        "beforeend",
        `<filter id="${id}" color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse"
          x="0" y="0" width="${width}" height="${height}">
          <feImage href="${imageAddress(map, carved)}" x="0" y="0" width="${width}"
            height="${height}" result="map"/>
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.4" edgeMode="duplicate" result="soft"/>
          <feDisplacementMap in="soft" in2="map" scale="${Math.round(size * 0.55)}"
            xChannelSelector="R" yChannelSelector="G"/>
          <feColorMatrix type="saturate" values="1.5"/></filter>`,
      );
    }
    drawnLetters.set(key, {
      id,
      mask: drawLetters(runs, width, height, density).toDataURL(),
      light: imageAddress(light),
    });
  }
  return drawnLetters.get(key);
}

function fitLetters() {
  const { classList, dataset } = document.body;
  if (dataset.title !== "crystal" || classList.contains("solid")) {
    return;
  }
  for (const headline of document.querySelectorAll(".headline")) {
    if (!headline.offsetWidth) {
      continue;
    }
    const size = parseFloat(getComputedStyle(headline).fontSize);
    const [width, height] = [headline.offsetWidth, headline.offsetHeight].map(
      (side) => side + letterMargin * 2,
    );
    const { id, mask, light } = glassLetters(lettersOf(headline), width, height, size);
    headline.style.setProperty("--letters", `url(${mask})`);
    headline.style.setProperty("--letters-light", `url(${light})`);
    if (bendsBackdrop) {
      headline.style.setProperty("--letters-lens", `url(#${id})`);
    }
  }
}

document.fonts.addEventListener("loadingdone", fitLetters);
