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
// floating controls. The picture covers it at first and can move past it, over the "margin" that is
// left until the other edge of the page. "clear" marks where the text of the header ends, and "text"
// the area it covers.
function photoFrame(header) {
  const title = header.querySelector(":scope > :is(.greeting, h1)");
  const textEnd = title.offsetLeft + title.offsetWidth;
  const page = header.closest(".stage");
  const { x, y } = pagePosition(header, page);
  const right = (page || document.documentElement).clientWidth - x;
  if (!header.matches(".journal-head")) {
    return openFrame(title, { x, y, right, bottom: header.clientHeight });
  }
  const height = y + header.clientHeight + 56;
  const start = Math.max(-x, textEnd - textOverlap);
  const left = Math.max(start, right - height * widestFrame);
  const clear = left === start ? textEnd - left : textOverlap;
  return { left, top: -y, width: right - left, height, margin: left + x, clear };
}

// Without a card to end behind, the picture stops above the first heading. It crosses the page and
// opens around the text instead of staying beside it.
function openFrame(title, { x, y, right, bottom }) {
  const height = y + bottom + 36;
  const left = Math.max(-x, right - height * widestFrame);
  const text = {
    x: x + title.offsetLeft,
    y: y + title.offsetTop,
    width: title.offsetWidth,
    height: title.offsetHeight,
  };
  return { left, top: -y, width: right - left, height, margin: left + x, text };
}

// Clears an oval behind the text, just large enough for the longest line. Its edge is long and soft
// even without dissolution, or it would look like a hole in the picture. With less room it shrinks
// and lets the picture through.
function clearText(context, text, edge, room, scale) {
  const core = 0.66 - edge * 0.18;
  const size = (0.7 + room * 0.3) / core;
  const strength = 1 - (1 - room) ** 2;
  context.save();
  context.scale(scale, scale);
  context.translate(text.x, text.y + text.height * 0.6);
  context.scale(text.width * 1.08 * size, text.height * 0.85 * size);
  const oval = context.createRadialGradient(0, 0, 0, 0, 0, 1);
  oval.addColorStop(core * 0.9, `rgba(0,0,0,${strength})`);
  for (let step = 1; step <= 12; step++) {
    const amount = step / 12;
    const alpha = strength * (1 - amount ** 3 * (amount * (amount * 6 - 15) + 10));
    oval.addColorStop(core * 0.9 + (1 - core * 0.9) * amount, `rgba(0,0,0,${alpha})`);
  }
  context.globalCompositeOperation = "destination-out";
  context.fillStyle = oval;
  context.fillRect(-1, -1, 2, 2);
  context.restore();
}

// The plate of glass keeps the text readable by itself, and needs the picture to bend.
function roomForText({ titleStyle, textRoom }) {
  return titleStyle === "glass" ? 0 : textRoom;
}

// A picture, or the light copy of it that is a canvas.
function imageSize({ naturalWidth, naturalHeight, width, height }) {
  return [naturalWidth ?? width, naturalHeight ?? height];
}

// Each position control moves the center of the picture. Its range covers the frame or the picture,
// whichever is larger, so the same part stays at the middle when the size of the frame changes.
function fitPhoto(image, settings, width, height) {
  const [imageWidth, imageHeight] = imageSize(image);
  const cover = Math.max(width / imageWidth, height / imageHeight);
  // Keep some picture beyond every edge at the initial zoom.
  const scale = cover * 1.12 * (settings.zoom / 100);
  const scaledWidth = imageWidth * scale;
  const scaledHeight = imageHeight * scale;
  const travel = { x: Math.max(width, scaledWidth), y: Math.max(height, scaledHeight) };
  return {
    x: (width - scaledWidth) / 2 + travel.x * (settings.x / 100 - 0.5),
    y: (height - scaledHeight) / 2 + travel.y * (settings.y / 100 - 0.5),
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
function dissolveSide(context, startX, startY, endX, endY) {
  const mask = context.createLinearGradient(startX, startY, endX, endY);
  for (let step = 0; step <= 8; step++) {
    const amount = step / 8;
    mask.addColorStop(amount, `rgba(0,0,0,${amount * amount * (3 - 2 * amount)})`);
  }
  context.save();
  context.globalCompositeOperation = "destination-in";
  context.fillStyle = mask;
  context.fillRect(0, 0, context.canvas.width, context.canvas.height);
  context.restore();
}

// The zoom that shows the whole picture.
function wholeZoom(image, width, height) {
  const [imageWidth, imageHeight] = imageSize(image);
  const sides = [width / imageWidth, height / imageHeight];
  return Math.floor((Math.min(...sides) / Math.max(...sides) / 1.12) * 100);
}

// The sides of the picture that stand inside the frame dissolve too. The fade grows with the
// distance to the edge, so nothing changes at once while the picture moves.
function dissolvePicture(context, { x, y, width, height }, edge, least = 0) {
  const longest = Math.min(width, height) * (0.1 + edge * 0.5);
  const fade = (inset, most = longest) => Math.min(most, inset * 8);
  const [right, bottom] = [x + width, y + height];
  const [left, top] = [fade(x, Math.max(longest, least)), fade(y)];
  const [rightFade, bottomFade] = [
    fade(context.canvas.width - right),
    fade(context.canvas.height - bottom),
  ];
  if (left > 0) {
    dissolveSide(context, x, 0, x + left, 0);
  }
  if (rightFade > 0) {
    dissolveSide(context, right, 0, right - rightFade, 0);
  }
  if (top > 0) {
    dissolveSide(context, 0, y, 0, y + top);
  }
  if (bottomFade > 0) {
    dissolveSide(context, 0, bottom, 0, bottom - bottomFade);
  }
}

// The effects measure the focus in the whole canvas, and not in the area beside its margin.
function focusInCanvas(settings, width, margin) {
  const focusX = margin + ((width - margin) * settings.focusX) / 100;
  return { ...settings, focusX: (focusX / width) * 100 };
}

// Every mode shares the framing, a depth of field around the focus and the dissolving edges.
function composePhoto(canvas, image, choices, scale, frame = { clear: 0 }) {
  const { width, height } = canvas;
  const margin = (frame.margin ?? 0) * scale;
  const area = { width: width - margin, height };
  const settings = focusInCanvas(choices, width, margin);
  const focusX = (width * settings.focusX) / 100;
  const output = canvas.getContext("2d");
  output.imageSmoothingQuality = "high";
  output.clearRect(0, 0, width, height);
  const rect = fitPhoto(image, settings, area.width, height);
  rect.x += margin;
  const extent = settings.extent / 100;
  const edge = settings.dissolve / 100;
  const room = roomForText(settings) / 100;
  const blur = settings.blur * scale;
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
      soften(
        context,
        focusX,
        focusY,
        radius + area.width * extent * 0.34,
        radius,
        0.2 + extent * 0.45,
      );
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
  if (frame.text) {
    if (room) {
      clearText(output, frame.text, edge, room, scale);
    }
    dissolveSide(output, 0, height, 0, height * (0.9 - edge * 0.6));
  } else {
    // With less room the whole fade moves out of the page.
    const clear = margin + frame.clear * scale;
    const end = clear + Math.max(width - clear, 0) * (0.2 + edge * 0.6);
    const start = Math.max(0, clear - (frame.card ? 12 : 60) * scale);
    if (room) {
      dissolveSide(output, start - end * (1 - room), 0, end * room, 0);
    }
    if (!frame.card) {
      dissolveSide(output, 0, height, 0, height * (0.9 - edge * 0.76));
    }
  }
  // In a wide window the picture starts inside the page, so that side is always soft.
  dissolvePicture(output, rect, edge, margin && Math.min(180 * scale, rect.width * 0.4));
  return { travel: rect.travel, area };
}

function lightCopy(image) {
  const [width, height] = imageSize(image);
  const scale = Math.min(1, 900 / Math.max(width, height));
  const copy = newCanvas(Math.ceil(width * scale), Math.ceil(height * scale));
  copy.getContext("2d").drawImage(image, 0, 0, copy.width, copy.height);
  return copy;
}

class AtmospherePhoto extends HTMLElement {
  connectedCallback() {
    this.image = this.querySelector("img");
    this.canvas = this.querySelector("canvas");
    this.preview = Boolean(this.closest(".stage"));
    this.movement ??= new PhotoMovement(this);
    this.attention = new AbortController();
    const { signal } = this.attention;
    for (const type of ["pointermove", "pointerdown", "focus"]) {
      window.addEventListener(type, () => this.movement.stir(), { signal });
    }
    // A window that closes uncovers the picture.
    document.addEventListener("close", () => this.movement.stir(), { capture: true, signal });
    document.addEventListener("visibilitychange", () => this.movement.stir(), { signal });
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
      this.light = null;
      this.painted = "";
      this.requestPaint();
    };
    // WebKit announces a picture before it can be drawn, and the canvas would stay empty. The ASCII
    // effects draw with these families even when the interface uses another one.
    this.image.onload = () =>
      Promise.all([
        this.image.decode(),
        document.fonts.load('700 16px "Source Code Pro"'),
        document.fonts.load('500 16px "Noto Serif"'),
      ]).then(repaint, repaint);
    this.image.onerror = () => {
      this.warn(t("Não foi possível ler a imagem. Escolha outra em Ajustes."));
      if (this.preview) {
        dialog.querySelector("[data-apply]").disabled = true;
      }
    };
    // WebKit on Linux shows a canvas that returns to the page as empty until something is drawn.
    if (this.painted) {
      const context = this.canvas.getContext("2d");
      context.fillStyle = "transparent";
      context.fillRect(0, 0, 1, 1);
    }
    this.update(appearance);
    this.movement.stir();
  }

  disconnectedCallback() {
    this.observer.disconnect();
    this.attention.abort();
    this.movement.stop();
    cancelAnimationFrame(this.frame);
    this.image.onload = null;
    this.image.onerror = null;
  }

  warn(message) {
    const warning = this.preview
      ? dialog.querySelector(".feedback")
      : document.querySelector("#warning");
    warning.textContent = message;
    warning.hidden = false;
  }

  // While the picture moves it is painted from a small copy and with fewer pixels, or it could not
  // follow the finger. The last change comes without "moving" and paints all of it.
  update(settings, moving = false) {
    this.settings = settings;
    this.moving = moving;
    this.className = "photo " + settings.mode;
    this.canvas.style.opacity = settings.visibility / 100;
    // What stands behind the text needs a halo in the color of the paper.
    this.parentElement.style.setProperty(
      "--halo",
      settings.titleStyle === "glass" ? "0%" : 100 - settings.textRoom + "%",
    );
    this.style.setProperty("--focus-x", settings.focusX + "%");
    this.style.setProperty("--focus-y", settings.focusY + "%");
    this.canvas.style.filter = `saturate(${settings.saturation}%) brightness(${settings.brightness}%)`;
    this.requestPaint();
  }

  // How the picture stands in the header, for a device whose header has another shape. One that was
  // never framed has nothing to tell.
  view() {
    const { zoom, x, y } = this.settings;
    if (zoom === defaults.zoom && x === defaults.x && [defaults.y, tallY].includes(y)) {
      return null;
    }
    const { width, height } = this.space;
    const rect = fitPhoto(this.image, this.settings, width, height);
    return { zoom, x, height: rect.height / height, filled: rect.x + rect.width >= width };
  }

  // A picture framed on a phone would be almost twice as large in the wide header of a computer. Until
  // it is framed here, it takes no more of the height than it does there, and still reaches the side.
  followView() {
    const { view, framing } = this.settings;
    if (!view || framing[concept]) {
      return;
    }
    const { width, height } = this.space;
    const full = fitPhoto(this.image, { zoom: 100, x: 50, y: 50 }, width, height);
    const [least] = ranges.zoom;
    const zoom = Math.max(least, Math.min(view.zoom, (view.height * height * 100) / full.height));
    const gap = width - (full.width * zoom) / 100;
    const x = view.filled && gap > 0 ? Math.max(view.x, 50 + (gap / 2 / width) * 100) : view.x;
    if (this.preview) {
      setPlace({ zoom, x });
      draft.framing = { ...framing, [concept]: placeOf(draft) };
    } else {
      Object.assign(this.settings, { zoom, x });
    }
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
    this.space = frame;
    this.followView();
    for (const side of ["left", "top", "width", "height"]) {
      this.style[side] = frame[side] + "px";
    }
    const full = width + frame.margin;
    this.canvas.style.width = full + "px";
    this.canvas.style.marginLeft = -frame.margin + "px";
    let density = Math.min(devicePixelRatio, 2600 / Math.max(full, height));
    if (this.moving) {
      density = Math.min(density, this.getBoundingClientRect().width / width);
      this.light ??= lightCopy(this.image);
    }
    const { image, ...choices } = this.settings;
    const words = choices.effect === "words" && pictureWords();
    const look = [choices, shownTheme(choices), density, frame, this.moving, words];
    const painted = JSON.stringify(look);
    if (painted === this.painted) {
      return;
    }
    this.painted = painted;
    const movement = chosenMovement(choices);
    // The frames are as sharp as the file, so their still is too.
    const settings = movement === "loop" ? { ...this.settings, blur: 0 } : this.settings;
    const canvas = this.movement.target(this.moving ? "none" : movement);
    canvas.width = Math.max(1, Math.round(full * density));
    canvas.height = Math.max(1, Math.round(height * density));
    const source = this.moving ? this.light : this.image;
    Object.assign(this, composePhoto(canvas, source, settings, density, frame));
    if (this.movement.kind === "loop") {
      this.animated ??= new AnimatedLayer(this);
      this.animated.place(settings, frame);
      this.animated.open(choices.animation);
    }
    this.movement.begin(density);
    if (!this.shown && !this.preview && !calm.matches) {
      this.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: "ease-out" });
    }
    this.shown = true;
  }
}
customElements.define("mizu-photo", AtmospherePhoto);
