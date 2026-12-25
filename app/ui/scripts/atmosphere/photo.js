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

// A wider strip would crop heads and feet as the window grows, so it stops at this proportion.
const widestFrame = 3;
const textOverlap = 90;

// The frame is relative to the header and reaches the top and right edges of the page, behind the
// floating controls. "clear" marks where the text of the header ends.
function photoFrame(header) {
  const title = header.querySelector(":scope > :is(.greeting, h1)");
  const textEnd = title.offsetLeft + title.offsetWidth;
  const page = header.closest(".stage");
  const { x, y } = pagePosition(header, page);
  const right = (page || document.documentElement).clientWidth - x;
  const height = y + header.clientHeight + 56;
  const start = Math.max(-x, textEnd - textOverlap);
  const left = Math.max(start, right - height * widestFrame);
  const clear = left === start ? textEnd - left : textOverlap;
  return { left, top: -y, width: right - left, height, clear };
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
  paintPicture(output, settings, scale);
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
    // Past a certain width the header stops growing while the page still does.
    this.observer.observe(this.closest(".stage") || document.documentElement);
    this.observer.observe(this.parentElement);
    const title = this.parentElement.querySelector(".greeting, h1");
    if (title) {
      this.observer.observe(title);
    }
    const repaint = () => {
      this.decoded = true;
      this.painted = "";
      this.requestPaint();
    };
    // WebKit announces a picture before it can be drawn, and the canvas would stay empty. The ASCII
    // effect draws with this family even when the interface uses another one.
    this.image.onload = () =>
      Promise.all([this.image.decode(), document.fonts.load('700 16px "Source Code Pro"')]).then(
        repaint,
        repaint,
      );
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
    if (!this.decoded || !this.isConnected) {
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
