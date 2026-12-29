// Snow or stars behind Hoje. Nearby ones react to the mouse or the finger.
const particleKinds = { none: "Nenhuma", snow: "Neve", stars: "Estrelas" };
const sky = document.querySelector("#particles");
const reach = 150;
// Without the mouse, the motion settles so an idle window costs nothing. A phone saves its battery.
const patience = matchMedia("(hover: hover)").matches ? 30000 : 12000;

const breeze = { x: -reach, y: -reach, pushX: 0, pushY: 0, at: 0 };
let flakes = [];
let flakeFrame = 0;
let flakeTime = 0;
let skyTop = 0;

function scatterFlakes() {
  sky.width = innerWidth;
  sky.height = innerHeight;
  // The cards of a phone cover most of them.
  const room = innerWidth <= 760 ? 1100 : 2300;
  const amount = Math.min(900, Math.round((innerWidth * innerHeight) / room));
  flakes = Array.from({ length: amount }, () => ({
    x: Math.random() * innerWidth,
    y: Math.random() * innerHeight,
    speedX: 0,
    speedY: 0,
    depth: Math.random(),
    phase: Math.random() * Math.PI * 2,
  }));
}

// What leaves one side comes back on the other, just out of sight.
function wrapFlake(value, size) {
  const room = size + 40;
  return ((((value + 20) % room) + room) % room) - 20;
}

function moveFlake(flake, step, pace) {
  const snow = appearance.particles === "snow";
  const sway = Math.sin(flakeTime / 1600 + flake.phase);
  const driftX = (snow ? sway * 0.3 : 0.05 + flake.depth * 0.08) * pace;
  const driftY = (snow ? 0.35 + flake.depth * 0.75 : sway * 0.05) * pace;
  const x = flake.x - breeze.x;
  const y = flake.y - breeze.y;
  const distance = Math.hypot(x, y) || 1;
  const force = Math.max(0, 1 - distance / reach) ** 2;
  // Part around the cursor and follow the wind of its movement.
  flake.speedX += ((x / distance) * 0.5 + breeze.pushX * 0.05) * force * step;
  flake.speedY += ((y / distance) * 0.5 + breeze.pushY * 0.05) * force * step;
  flake.speedX += (driftX - flake.speedX) * 0.045 * step;
  flake.speedY += (driftY - flake.speedY) * 0.045 * step;
  flake.x = wrapFlake(flake.x + flake.speedX * step, sky.width);
  flake.y = wrapFlake(flake.y + flake.speedY * step, sky.height);
}

// Crisp pixels, mostly faint. They light up near the cursor.
function drawFlakes(canvas = sky, kind = appearance.particles) {
  const context = canvas.getContext("2d");
  const snow = kind === "snow";
  context.clearRect(0, 0, canvas.width, canvas.height);
  for (const { x, y, depth, phase } of flakes) {
    const near = Math.max(0, 1 - Math.hypot(x - breeze.x, y - breeze.y) / reach);
    const twinkle = snow ? 1 : 0.6 + Math.sin(flakeTime / 900 + phase) * 0.4;
    const size = depth > 0.72 ? 2 : 1;
    context.globalAlpha = (0.24 + depth * 0.3) * twinkle + near * 0.45;
    context.fillRect(Math.round(x), Math.round(y), size, size);
  }
}

function stepFlakes(now) {
  flakeFrame = requestAnimationFrame(stepFlakes);
  const elapsed = now - flakeTime;
  // Every frame repaints the window. Follow the mouse at 30 a second and drift at 20.
  if (elapsed < (now - breeze.at < 1000 ? 30 : 46)) {
    return;
  }
  flakeTime = now;
  const pace = Math.min(1, Math.max(0, (breeze.at + patience - now) / 2000));
  const step = Math.min(elapsed / 16, 4);
  for (const flake of flakes) {
    moveFlake(flake, step, pace);
  }
  breeze.pushX *= 0.8;
  breeze.pushY *= 0.8;
  drawFlakes();
  if (!pace || particlesHeld()) {
    stopFlakes();
  }
}

function stopFlakes() {
  cancelAnimationFrame(flakeFrame);
  flakeFrame = 0;
}

function particlesHeld() {
  return document.hidden || !document.hasFocus() || dialog.open || picker.open;
}

function particlesAvailable() {
  return !calm.matches;
}

// The canvas stays in the window and its particles move with the page, even while they are at rest.
function scrollFlakes() {
  const moved = scrollY - skyTop;
  skyTop = scrollY;
  if (sky.hidden || !moved) {
    return;
  }
  for (const flake of flakes) {
    flake.y = wrapFlake(flake.y - moved, sky.height);
  }
  drawFlakes();
}

// Follows the preference, the window and the open dialogs.
function updateParticles() {
  // The window can gain focus while the page loads, before there is a screen.
  const onToday = app.dataset.screen?.endsWith("/hoje");
  const shown = particlesAvailable() && onToday && appearance.particles !== "none";
  sky.hidden = !shown;
  if (!shown || particlesHeld()) {
    stopFlakes();
  } else if (!flakeFrame) {
    breeze.at = performance.now();
    flakeFrame = requestAnimationFrame(stepFlakes);
  }
  if (!shown) {
    return;
  }
  // The keyboard of a phone shortens the window for a while, which must not shuffle them.
  if (sky.width !== innerWidth || sky.height < innerHeight || !flakes.length) {
    scatterFlakes();
  }
  sky.getContext("2d").fillStyle = flakeColor(appearance);
  drawFlakes();
}

function flakeColor(settings) {
  return document.body.style.getPropertyValue(
    shownTheme(settings) === "ink" ? "--ink" : "--accent",
  );
}

// A still picture of the same particles behind the miniature of Hoje.
function previewParticles(canvas, settings) {
  canvas.hidden = !particlesAvailable() || settings.particles === "none";
  if (canvas.hidden) {
    return;
  }
  if (!flakes.length) {
    scatterFlakes();
  }
  canvas.width = sky.width;
  canvas.height = sky.height;
  canvas.getContext("2d").fillStyle = flakeColor(settings);
  drawFlakes(canvas, settings.particles);
}

function feelPointer(event) {
  // A finger lands anywhere, without the wind of a way until there.
  if (event.type === "pointerdown") {
    breeze.x = event.clientX;
    breeze.y = event.clientY;
  }
  breeze.pushX = Math.max(-30, Math.min(30, event.clientX - breeze.x));
  breeze.pushY = Math.max(-30, Math.min(30, event.clientY - breeze.y));
  breeze.x = event.clientX;
  breeze.y = event.clientY;
  breeze.at = performance.now();
  if (!flakeFrame && !sky.hidden && !particlesHeld()) {
    updateParticles();
  }
}

for (const type of ["pointerdown", "pointermove"]) {
  window.addEventListener(type, feelPointer);
}
window.addEventListener("scroll", scrollFlakes, { passive: true });
document.documentElement.addEventListener("pointerleave", () => {
  breeze.x = -reach;
  breeze.y = -reach;
});
for (const type of ["focus", "blur", "resize"]) {
  window.addEventListener(type, updateParticles);
}
document.addEventListener("visibilitychange", updateParticles);
calm.addEventListener("change", updateParticles);
for (const element of document.querySelectorAll("dialog")) {
  element.addEventListener("close", updateParticles);
}
