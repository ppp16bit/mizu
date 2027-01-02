// A slow movement over the finished picture. The composition is never painted again: the drift is a
// transform, the waves and the shine copy the still picture with few draws, and the frames of a GIF
// or a video play over it.
const photoMovements = {
  none: "Nenhum",
  drift: "Deslize",
  waves: "Ondas",
  shine: "Brilho",
  loop: "Loop",
};
const movementPause = 46;
const shineCycle = 9;

// Thin strips of the lower part slide to the sides like a reflection on water, more and more towards
// the bottom. What is above, where the subject usually is, keeps its shape. The strips are a little
// wider than the picture, so no edge shows.
function drawWaves(context, still, time, scale) {
  const { width, height } = still;
  const strip = Math.max(2, Math.round(scale * 2));
  context.clearRect(0, 0, width, height);
  const shore = Math.round(height * 0.42);
  context.drawImage(still, 0, 0, width, shore, 0, 0, width, shore);
  for (let y = shore; y < height; y += strip) {
    const swing = 9 * scale * ((y - shore) / (height - shore)) ** 1.3;
    const row = y / scale;
    const side = Math.sin(row / 9 + time * 1.3) * 0.6 + Math.sin(row / 4.1 - time) * 0.4;
    const from = Math.max(0, Math.min(height - strip, y + Math.sin(row / 7 - time) * swing * 0.3));
    context.drawImage(
      still,
      ...[0, from, width, strip],
      ...[side * swing - swing, y, width + swing * 2, strip],
    );
  }
}

// A soft band of light crosses the picture, and the next one takes a while to come.
function drawShine(context, still, time) {
  const { width, height } = still;
  const way = (time % shineCycle) / (shineCycle * 0.6);
  context.clearRect(0, 0, width, height);
  context.drawImage(still, 0, 0);
  if (way >= 1) {
    return;
  }
  const reach = height * 0.9;
  const middle = -reach + (width + reach * 2) * way;
  const light = context.createLinearGradient(
    ...[middle - reach / 2, 0],
    ...[middle + reach / 2, reach * 0.4],
  );
  light.addColorStop(0, "rgba(255,255,255,0)");
  light.addColorStop(0.5, "rgba(255,255,255,.26)");
  light.addColorStop(1, "rgba(255,255,255,0)");
  context.globalCompositeOperation = "source-atop";
  context.fillStyle = light;
  context.fillRect(0, 0, width, height);
  context.globalCompositeOperation = "source-over";
}

// Moves one picture while somebody is there. Like the particles, it slows down and rests a while
// after the last touch or movement of the mouse, so an idle window costs nothing. Only a GIF or a video
// goes on while the window is in use, and waits at the same frame when it is not.
class PhotoMovement {
  kind = "none";
  time = 0;
  running = false;

  constructor(photo) {
    this.photo = photo;
  }

  get held() {
    return document.hidden || !document.hasFocus() || (dialog.open && !this.photo.preview);
  }

  // The canvas that receives the composition.
  target(kind) {
    this.stop();
    this.drift?.cancel();
    this.drift = null;
    this.kind = calm.matches ? "none" : kind;
    this.showFrames();
    this.still = ["waves", "shine"].includes(this.kind) ? newCanvas(1, 1) : null;
    return this.still ?? this.photo.canvas;
  }

  // Called once the composition is ready.
  begin(scale) {
    this.scale = scale;
    if (this.still) {
      this.photo.canvas.width = this.still.width;
      this.photo.canvas.height = this.still.height;
      this.draw();
    } else if (this.kind === "drift") {
      // From the corner of the text, so the room behind it stays in place.
      this.drift = this.photo.canvas.animate(
        [{ transform: "scale(1)" }, { transform: "scale(1.07)" }],
        { duration: 16000, direction: "alternate", easing: "ease-in-out", iterations: Infinity },
      );
      this.drift.currentTime = this.time * 1000;
      this.drift.pause();
    }
    this.stir();
  }

  draw() {
    const context = this.photo.canvas.getContext("2d");
    if (this.kind === "waves") {
      drawWaves(context, this.still, this.time, this.scale);
    } else {
      drawShine(context, this.still, this.time);
    }
  }

  stir() {
    this.last = performance.now();
    if (this.kind === "none" || this.running || this.held) {
      return;
    }
    this.running = true;
    this.drawn = this.last;
    this.drift?.play();
    this.step(this.last);
  }

  // The frames replace the still once they are open.
  showFrames() {
    const playing = this.kind === "loop" && Boolean(this.photo.animated?.ready);
    this.photo.toggleAttribute("data-playing", playing);
  }

  step(now) {
    const left = this.kind === "loop" ? Infinity : this.last + patience - now;
    if (left <= 0 || this.held) {
      this.stop();
      return;
    }
    if (this.kind === "loop") {
      const wait = Math.min(this.photo.animated.step(now), 1000);
      this.rest = setTimeout(() => this.step(performance.now()), wait);
      return;
    }
    if (!this.still) {
      // The engine moves it, so here only the time to rest matters.
      this.rest = setTimeout(() => this.step(performance.now()), Math.min(left, 1000));
      return;
    }
    this.frame = requestAnimationFrame((next) => this.step(next));
    const elapsed = now - this.drawn;
    if (elapsed >= movementPause) {
      this.drawn = now;
      this.time += (Math.min(elapsed, 200) / 1000) * Math.min(1, left / 2000);
      this.draw();
    }
  }

  stop() {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.rest);
    this.running = false;
    this.photo.animated?.pause();
    if (this.drift) {
      this.drift.pause();
      this.time = this.drift.currentTime / 1000;
    }
  }
}
