// The editor and the applied scene use the same crop and focus coordinates.
function photoLayer(settings) {
  return `<mizu-photo class="photo ${settings.mode}" aria-hidden="true">
    <img alt="" src="${settings.image}"><canvas></canvas></mizu-photo>`;
}

// Layout position inside the page or the preview, unaffected by the transform of a moving screen.
function pagePosition(element, page = null) {
  const position = { x: 0, y: 0 };
  for (let parent = element; parent && parent !== page; parent = parent.offsetParent) {
    position.x += parent.offsetLeft;
    position.y += parent.offsetTop;
  }
  return position;
}

// The frame is relative to the header. "clear" marks where its text ends.
function photoFrame(header) {
  const width = header.clientWidth;
  const height = header.clientHeight;
  const titles = header.querySelectorAll(":scope > :is(.greeting, h1, span, strong)");
  const clear = Math.max(...Array.from(titles, (title) => title.offsetLeft + title.offsetWidth));
  if (header.matches(".pond")) {
    return { left: 0, top: 0, width, height, clear, card: true };
  }
  // Reach the top and right edges of the page, behind the floating controls.
  const page = header.closest(".stage");
  const { x, y } = pagePosition(header, page);
  const left = Math.max(-x, clear - 90);
  return {
    left,
    top: -y,
    width: (page || document.documentElement).clientWidth - x - left,
    height: y + height + 56,
    clear: clear - left,
  };
}

// Travel is the distance covered by the full range of each position control.
function fitPhoto(image, settings, width, height) {
  const cover = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  // Keep some picture beyond every edge, so both axes can always be reframed.
  const scale = cover * 1.12 * (settings.zoom / 100);
  const scaledWidth = image.naturalWidth * scale;
  const scaledHeight = image.naturalHeight * scale;
  const travel = { x: width - scaledWidth, y: height - scaledHeight };
  return {
    x: (travel.x * settings.x) / 100,
    y: (travel.y * settings.y) / 100,
    width: scaledWidth,
    height: scaledHeight,
    travel,
  };
}

// Composite continuous elliptical masks in local coordinates, without adding white.
function soften(context, x, y, radiusX, radiusY, core) {
  context.save();
  context.translate(x, y);
  context.scale(radiusX, radiusY);
  const fade = context.createRadialGradient(0, 0, 0, 0, 0, 1);
  fade.addColorStop(core, "black");
  fade.addColorStop(core + (1 - core) * 0.25, "rgba(0,0,0,.85)");
  fade.addColorStop(core + (1 - core) * 0.75, "rgba(0,0,0,.15)");
  fade.addColorStop(1, "transparent");
  context.globalCompositeOperation = "destination-in";
  context.fillStyle = fade;
  context.fillRect(-1, -1, 2, 2);
  context.restore();
}

// Fade one side with a smooth curve, from fully clear to fully visible.
function dissolveSide(context, startX, startY, endX, endY, floor = 0) {
  const mask = context.createLinearGradient(startX, startY, endX, endY);
  for (let step = 0; step <= 8; step++) {
    const amount = step / 8;
    const alpha = floor + (1 - floor) * amount * amount * (3 - 2 * amount);
    mask.addColorStop(amount, `rgba(0,0,0,${step ? alpha : 0})`);
  }
  context.save();
  context.globalCompositeOperation = "destination-in";
  context.fillStyle = mask;
  context.fillRect(0, 0, context.canvas.width, context.canvas.height);
  context.restore();
}

// Mirror the picture below a water line, with ripples that widen toward the viewer.
function reflectInWater(output, scale) {
  const { width, height } = output.canvas;
  const line = Math.round(height * 0.56);
  const still = newCanvas(width, height);
  still.getContext("2d").drawImage(output.canvas, 0, 0);
  output.clearRect(0, line, width, height - line);
  const step = Math.max(1, Math.round(scale));
  for (let y = line; y < height; y += step) {
    const depth = (y - line) / (height - line);
    const wave = Math.sin(depth * 46 - depth * depth * 22) + 0.5 * Math.sin(depth * 109 + 1);
    const shift = wave * (1 + depth * 9) * scale;
    const from = Math.max(0, line - (y - line) * 1.15 + wave * 2 * scale - step);
    output.globalAlpha = 0.74 - depth * 0.3 + wave * 0.1;
    // Slightly wider than the frame, so a shifted row never uncovers its edges.
    const bleed = 16 * scale;
    output.drawImage(still, 0, from, width, step, shift - bleed, y, width + bleed * 2, step);
  }
  output.globalAlpha = 1;
  const glint = output.createLinearGradient(0, line - 3 * scale, 0, line + 5 * scale);
  glint.addColorStop(0, "rgba(255,255,255,0)");
  glint.addColorStop(0.4, "rgba(255,255,255,.34)");
  glint.addColorStop(1, "rgba(255,255,255,0)");
  output.fillStyle = glint;
  output.fillRect(0, line - 3 * scale, width, 8 * scale);
}

// Every rib of the glass is a small cylinder that squeezes a wider piece of the picture.
function lookThroughRibs(output, scale) {
  const { width, height } = output.canvas;
  const still = newCanvas(width, height);
  still.getContext("2d").drawImage(output.canvas, 0, 0);
  const rib = 30 * scale;
  const step = Math.max(1, Math.round(scale));
  output.clearRect(0, 0, width, height);
  for (let x = 0; x < width; x += step) {
    const center = (Math.floor(x / rib) + 0.5) * rib;
    const across = ((x - center) / rib) * 2;
    const from = center + (across + across ** 3 * 0.9) * rib * 0.75;
    output.drawImage(
      still,
      ...[Math.min(width - step, Math.max(0, from)), 0, step, height],
      ...[x, 0, step, height],
    );
  }
  for (let x = 0; x < width; x += rib) {
    const shade = output.createLinearGradient(x, 0, x + rib, 0);
    shade.addColorStop(0, "rgba(0,0,0,.34)");
    shade.addColorStop(0.16, "rgba(255,255,255,.2)");
    shade.addColorStop(0.42, "rgba(255,255,255,.03)");
    shade.addColorStop(0.8, "rgba(0,0,0,.05)");
    shade.addColorStop(1, "rgba(0,0,0,.3)");
    output.fillStyle = shade;
    output.fillRect(x, 0, rib, height);
  }
}

// Repaint the tones as a few washes of a single ink, with the grain of a dry brush.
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
    const level = Math.min(1, Math.max(0, amount)) * washes;
    const base = Math.floor(level);
    const edge = Math.min(1, Math.max(0, (level - base - 0.3) / 0.4));
    const wash = (base + edge * edge * (3 - 2 * edge)) / washes;
    data[index * 4] = ink[0];
    data[index * 4 + 1] = ink[1];
    data[index * 4 + 2] = ink[2];
    data[index * 4 + 3] *= wash ** 1.15;
  }
  output.putImageData(pixels, 0, 0);
  if (settings.effect !== "none") {
    // Textures read the tones, which here live in the transparency until they meet the page.
    output.globalCompositeOperation = "destination-over";
    output.fillStyle = document.body.style.getPropertyValue("--paper");
    output.fillRect(0, 0, width, height);
    output.globalCompositeOperation = "source-over";
  }
}

// Every mode shares the framing, a depth of field around the focus and the dissolving edges.
function composePhoto(canvas, image, settings, scale, frame = { clear: 0 }) {
  const { width, height } = canvas;
  const output = canvas.getContext("2d");
  output.imageSmoothingQuality = "high";
  output.clearRect(0, 0, width, height);
  const rect = fitPhoto(image, settings, width, height);
  const extent = settings.extent / 100;
  const edge = settings.dissolve / 100;
  const blur = settings.blur * scale;
  const focusX = (width * settings.focusX) / 100;
  const focusY = (height * settings.focusY) / 100;
  const layer = document.createElement("canvas");
  const context = layer.getContext("2d");
  const hasFilter = "filter" in context;

  // Render diffuse light at lower resolution. On engines without Canvas filters
  // the smaller buffers supply a progressive resampling blur.
  function paint(spread, focus) {
    const reduction = hasFilter ? Math.max(1, spread / 4) : Math.max(1, spread * 1.4);
    layer.width = Math.max(1, Math.ceil(width / reduction));
    layer.height = Math.max(1, Math.ceil(height / reduction));
    const density = layer.width / width;
    context.scale(density, layer.height / height);
    if (hasFilter && spread) {
      context.filter = `blur(${spread * density}px)`;
    }
    // Bleed past the frame so the blur never samples transparent edges.
    const bleed = spread * 2;
    const ratio = rect.height / rect.width;
    context.drawImage(
      image,
      rect.x - bleed,
      rect.y - bleed * ratio,
      rect.width + bleed * 2,
      rect.height + bleed * 2 * ratio,
    );
    context.filter = "none";
    if (focus) {
      const radius = height * (0.3 + extent * 0.95) * focus;
      soften(context, focusX, focusY, radius + width * extent * 0.34, radius, 0.2 + extent * 0.45);
    }
    output.drawImage(layer, 0, 0, width, height);
  }

  if (blur) {
    paint(blur * 0.9, 0);
    paint(blur * 0.3, 1.35);
  }
  paint(0, blur ? 1 : 0);
  if (settings.mode === "tide") {
    reflectInWater(output, scale);
  } else if (settings.mode === "reed") {
    lookThroughRibs(output, scale);
  } else if (settings.mode === "sumi") {
    paintWithInk(output, settings, scale);
  }
  // Texture first, so it dissolves together with the picture.
  texturePicture(output, settings, scale);
  const clear = frame.clear * scale;
  const run = Math.max(width - clear, 0) * (0.2 + edge * 0.6);
  dissolveSide(output, Math.max(0, clear - (frame.card ? 12 : 60) * scale), 0, clear + run, 0);
  if (!frame.card) {
    dissolveSide(output, 0, height, 0, height * (0.8 - edge * 0.66));
  }
  return rect.travel;
}

class AtmospherePhoto extends HTMLElement {
  connectedCallback() {
    this.image = this.querySelector("img");
    this.canvas = this.querySelector("canvas");
    this.preview = Boolean(this.closest(".stage"));
    this.observer = new ResizeObserver(() => this.requestPaint());
    this.observer.observe(this.parentElement);
    const title = this.parentElement.querySelector(".greeting, h1, .trail");
    if (title) {
      this.observer.observe(title);
    }
    const repaint = () => {
      this.painted = "";
      this.requestPaint();
    };
    // The ASCII effect draws with this family even when the interface uses another one.
    this.image.onload = () =>
      document.fonts.load('700 16px "Source Code Pro"').then(repaint, repaint);
    this.image.onerror = () => {
      const message = t("Não foi possível ler a imagem. Escolha outra em Ajustes.");
      if (this.preview) {
        dialog.querySelector(".feedback").textContent = message;
        dialog.querySelector("[data-apply]").disabled = true;
      } else {
        const warning = document.querySelector("#warning");
        warning.textContent = message;
        warning.hidden = false;
      }
    };
    // WebKit on Linux shows a canvas that returns to the page as empty until something is drawn.
    if (this.painted) {
      const context = this.canvas.getContext("2d");
      context.fillStyle = "transparent";
      context.fillRect(0, 0, 1, 1);
    }
    this.update(appearance);
  }

  disconnectedCallback() {
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
    this.image.onload = null;
    this.image.onerror = null;
  }

  update(settings) {
    this.settings = settings;
    this.className = "photo " + settings.mode;
    this.canvas.style.opacity = settings.visibility / 100;
    this.style.setProperty("--focus-x", settings.focusX + "%");
    this.style.setProperty("--focus-y", settings.focusY + "%");
    this.canvas.style.filter = `saturate(${settings.saturation}%) brightness(${settings.brightness}%)`;
    this.requestPaint();
  }

  requestPaint() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.paint());
  }

  paint() {
    if (!this.image.naturalWidth || !this.isConnected) {
      return;
    }
    const frame = photoFrame(this.parentElement);
    const { width, height } = frame;
    if (!width || !height) {
      return;
    }
    for (const side of ["left", "top", "width", "height"]) {
      this.style[side] = frame[side] + "px";
    }
    const density = Math.min(devicePixelRatio, 1800 / Math.max(width, height));
    const { image, ...choices } = this.settings;
    const painted = JSON.stringify([choices, shownTheme(choices), density, frame]);
    if (painted === this.painted) {
      return;
    }
    this.painted = painted;
    this.canvas.width = Math.max(1, Math.round(width * density));
    this.canvas.height = Math.max(1, Math.round(height * density));
    this.travel = composePhoto(this.canvas, this.image, this.settings, density, frame);
    if (!this.shown && !this.preview && !calm.matches) {
      this.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: "ease-out" });
    }
    this.shown = true;
  }
}
customElements.define("mizu-photo", AtmospherePhoto);
