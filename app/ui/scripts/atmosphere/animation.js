// An animated picture of Hoje, a GIF or a video. The settings keep a still of it, which every other
// part uses, and the id of the whole file, which lives in SQLite because the preferences have no
// room for it.
const animationLimit = 20 * 1024 * 1024;
const animationPiece = 1024 * 1024;
const animationFiles = new Map();

const isVideo = ({ type }) => type.startsWith("video/");

function unreadableFile(file) {
  return isVideo(file)
    ? t("Não foi possível abrir o vídeo. Tente um arquivo MP4 ou WebM.")
    : t("Não foi possível abrir a imagem. Tente um arquivo JPEG, PNG ou WebP.");
}

function dataAddress(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// Keeps the two last files open: the one in use and the one in the editor.
function rememberFile(id, file) {
  animationFiles.delete(id);
  animationFiles.set(id, file);
  if (animationFiles.size > 2) {
    const [[oldest, unused]] = animationFiles;
    animationFiles.delete(oldest);
    unused.then(
      (found) => found && URL.revokeObjectURL(found.address),
      () => {},
    );
  }
  return file;
}

// One message for each piece, so a large file does not stop the interface.
async function storeAnimation(id, file) {
  for (let piece = 0; piece * animationPiece < file.size; piece += 1) {
    const start = piece * animationPiece;
    const data = await dataAddress(file.slice(start, start + animationPiece, file.type));
    await invoke("save_animation", { id, piece, data });
  }
}

// The whole file, or nothing when it is not on this device.
async function loadAnimation(id) {
  const parts = [];
  let type = "";
  for (;;) {
    const data = await invoke("animation", { id, piece: parts.length });
    if (data === null) {
      break;
    }
    const [header, contents] = data.split(",");
    type = header.slice("data:".length, -";base64".length);
    parts.push(Uint8Array.from(atob(contents), (letter) => letter.charCodeAt(0)));
  }
  if (!parts.length) {
    animationFiles.delete(id);
    return null;
  }
  const blob = new Blob(parts, { type });
  return { blob, address: URL.createObjectURL(blob) };
}

function animationFile(id) {
  return rememberFile(id, animationFiles.get(id) ?? loadAnimation(id));
}

// Resolves once the event arrives, or fails with the video.
function videoEvent(video, name) {
  return new Promise((resolve, reject) => {
    video.addEventListener(name, resolve, { once: true });
    video.addEventListener("error", () => reject(video.error), { once: true });
  });
}

async function openVideo(address) {
  const video = document.createElement("video");
  Object.assign(video, { muted: true, loop: true, playsInline: true, preload: "auto" });
  const opened = videoEvent(video, "loadeddata");
  video.src = address;
  await opened;
  return video;
}

// The first instants of a video are often black.
async function readVideo(address) {
  const video = await openVideo(address);
  const moved = videoEvent(video, "seeked");
  video.currentTime = Number.isFinite(video.duration) ? Math.min(1, video.duration / 3) : 0.1;
  await moved;
  const picture = pictureFrom(video, video.videoWidth, video.videoHeight);
  video.removeAttribute("src");
  video.load();
  return picture;
}

async function isAnimated(file) {
  if (file.type !== "image/gif") {
    return isVideo(file);
  }
  return new GifFrames(await file.arrayBuffer()).frames.length > 1;
}

// A picture for Hoje, and why it does not move when it should.
async function readBackground(file) {
  const address = URL.createObjectURL(file);
  let picture;
  try {
    picture = await (isVideo(file) ? readVideo(address) : readPhoto(file));
    if (!(await isAnimated(file))) {
      URL.revokeObjectURL(address);
      return { picture, problem: "" };
    }
  } catch (error) {
    URL.revokeObjectURL(address);
    throw error;
  }
  if (file.size > animationLimit) {
    URL.revokeObjectURL(address);
    return { picture, problem: t("Este arquivo passa de 20 MB. A imagem ficou parada.") };
  }
  const id = newId();
  try {
    await storeAnimation(id, file);
  } catch (error) {
    console.error("save_animation", error);
    URL.revokeObjectURL(address);
    return { picture, problem: t("Não foi possível guardar a animação. A imagem ficou parada.") };
  }
  rememberFile(id, Promise.resolve({ blob: file, address }));
  return { picture: { ...picture, animation: id }, problem: "" };
}

// A file can still be wanted by an undo or an open editor, so the unused ones leave when the app
// starts. Rust also keeps the ones of the saved looks.
async function dropUnusedAnimations() {
  try {
    const used = Object.keys(concepts)
      .map((layout) => JSON.parse(localStorage.getItem(`mizu.appearance.${layout}`))?.animation)
      .filter(Boolean);
    await invoke("keep_animations", { used });
  } catch (error) {
    console.error("keep_animations", error);
  }
}

// The choice as this picture can follow it. Only an animated one has frames, and it has no other
// movement.
function chosenMovement({ animation, movement }) {
  if (animation) {
    return movement === "none" ? "none" : "loop";
  }
  return movement === "loop" ? "none" : movement;
}

// An effect paints every frame again, with fewer pixels than the still on a dense screen or in a large
// window. Without the graphics card it uses at most a third of the time.
const framePause = 33;
const frameDensity = 2;
const framePixels = 1200000;

// The frames play over the canvas, in the same place and with the same dissolution, which arrives as
// the transparency of a canvas painted with a plain picture of the same shape.
class AnimatedLayer {
  ready = false;

  constructor(photo) {
    this.photo = photo;
    this.element = document.createElement("div");
    this.element.className = "animation";
    this.canvas = newCanvas(1, 1);
    this.element.append(this.canvas);
    photo.append(this.element);
  }

  place(settings, frame) {
    const { image, canvas } = this.photo;
    const full = frame.width + frame.margin;
    const plain = newCanvas(image.naturalWidth, image.naturalHeight);
    const context = plain.getContext("2d");
    context.fillRect(0, 0, plain.width, plain.height);
    const mask = newCanvas(full / 2, frame.height / 2);
    composePhoto(mask, plain, { ...settings, mode: "horizon", effect: "none" }, 0.5, frame);
    this.element.style.cssText = canvas.style.cssText;
    this.element.style.maskImage = `url(${mask.toDataURL()})`;
    const { x, y, width, height } = fitPhoto(image, settings, frame.width, frame.height);
    this.rect = { left: x + frame.margin, top: y, width, height };
    this.painted = settings.mode === "sumi" || settings.effect !== "none";
    this.scale = Math.min(
      ...[devicePixelRatio, frameDensity, Math.sqrt(framePixels / (full * frame.height))],
    );
    this.canvas.width = Math.round(full * this.scale);
    this.canvas.height = Math.round(frame.height * this.scale);
    this.canvas.hidden = !this.painted;
    this.settings = focusInCanvas(settings, full, frame.margin);
    this.arrange();
  }

  // The frames show by themselves, or only feed the ones painted with the effect. In WebKit a video in
  // the page, even hidden, makes each of those take five times longer.
  arrange() {
    if (!this.film) {
      return;
    }
    for (const [side, size] of Object.entries(this.rect)) {
      this.film.style[side] = size + "px";
    }
    if (this.painted) {
      this.film.remove();
    } else if (!this.film.isConnected) {
      this.element.prepend(this.film);
    }
    this.paint();
  }

  async open(id) {
    if (this.id === id) {
      return;
    }
    this.id = id;
    this.ready = false;
    this.missing = false;
    try {
      const file = await animationFile(id);
      if (this.id !== id) {
        return;
      }
      if (!file) {
        this.missing = true;
        // It can still be on its way from another device, and the sync says so.
        if (syncChoice === "off" || !lookTravels) {
          this.photo.warn(t("Não foi possível abrir a animação. A imagem ficou parada."));
        }
        return;
      }
      const { blob, address } = file;
      const gif = blob.type === "image/gif" ? new GifFrames(await blob.arrayBuffer()) : null;
      const film = gif ? gif.canvas : await openVideo(address);
      if (this.id !== id) {
        return;
      }
      this.film?.remove();
      Object.assign(this, { gif, film, due: 0 });
      gif?.draw();
      this.arrange();
      this.ready = true;
      this.photo.movement.showFrames();
    } catch (error) {
      console.error("animation", error);
      this.photo.warn(t("Não foi possível abrir a animação. A imagem ficou parada."));
    }
  }

  // Tries again after the file arrived.
  reopen() {
    if (this.missing) {
      const { id } = this;
      this.id = "";
      this.open(id);
    }
  }

  play() {
    if (!this.gif && this.film?.paused) {
      this.film.play().catch((error) => {
        // A pause right after is not a problem.
        if (error.name !== "AbortError") {
          console.error("play", error);
        }
      });
    }
  }

  pause() {
    if (!this.gif) {
      this.film?.pause();
    }
  }

  paint() {
    if (!this.painted) {
      return;
    }
    const { canvas, film, settings, scale } = this;
    const { left, top, width, height } = this.rect;
    const place = [left, top, width, height].map((side) => side * scale);
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, canvas.width, canvas.height);
    const frame = paintedFrame(film, place, settings, canvas.width, canvas.height, scale);
    if (frame) {
      context.drawImage(frame, 0, 0);
    } else {
      context.drawImage(film, ...place);
      paintPicture(context, settings, scale);
      texturePicture(context, settings, scale);
    }
  }

  // Shows what is due, and returns how long until the next time.
  step(now) {
    if (!this.ready) {
      return 200;
    }
    this.play();
    let wait = 1000;
    let fresh = !this.gif;
    if (this.gif) {
      if (now >= this.due) {
        // After a pause it goes on from here. A short delay skips frames instead of slowing down.
        this.due = now - this.due > 1000 ? now : this.due;
        while (now >= this.due) {
          this.due += this.gif.draw();
        }
        fresh = true;
      }
      wait = this.due - now;
    }
    if (this.painted && fresh) {
      this.paint();
      const cost = performance.now() - now;
      wait = Math.max(this.gif ? wait : framePause, framePainter ? 0 : cost * 3) - cost;
    }
    return Math.max(0, wait);
  }
}
