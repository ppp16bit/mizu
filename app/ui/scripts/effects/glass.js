// Liquid Glass bends the backdrop through a displacement map shaped like each control.
// Only Chromium renders SVG filters in backdrop-filter. Other engines get the same light and tint over a plain blur.
const bendsBackdrop = /Chrome\//.test(navigator.userAgent);
const lensDefs = document.createElementNS("http://www.w3.org/2000/svg", "svg");
lensDefs.setAttribute("aria-hidden", "true");
lensDefs.setAttribute("class", "lens-defs");
document.body.append(lensDefs);

// Blur keeps labels readable. Bezel and depth, in pixels, describe the curved rim.
const lenses = [
  { name: "nav", selector: "nav.glass", blur: 3, bezel: 24, depth: 60 },
  { name: "create", selector: ".create", blur: 2, bezel: 22, depth: 52 },
  { name: "settings", selector: ".settings-link", blur: 1.5, bezel: 18, depth: 40 },
  { name: "toast", selector: "#toast:not([hidden])", blur: 4, bezel: 18, depth: 40 },
  { name: "dialog", selector: "dialog:not(#picker)[open]", blur: 20, bezel: 26, depth: 60 },
  { name: "picker", selector: "#picker[open]", blur: 20, bezel: 26, depth: 60 },
  { name: "title", selector: "#app .plate", blur: 4, bezel: 30, depth: 84 },
  { name: "preview", selector: ".stage .plate", blur: 4, bezel: 30, depth: 84 },
];

// Snell's law for light entering a convex rim, from the outer edge (0) to the flat top (1).
function rimShift(position, bezel, depth) {
  const height = (t) => (1 - (1 - t) ** 4) ** 0.25;
  const step = 0.001;
  const slope = ((height(position + step) - height(position)) / step) * (depth / bezel);
  const incoming = Math.atan(slope);
  const bent = Math.asin(Math.sin(incoming) / 1.5);
  return Math.tan(incoming - bent) * height(position) * depth;
}

function lensMap(width, height, radius, bezel, depth) {
  const shifts = Array.from({ length: 128 }, (_, i) => rimShift((i + 0.5) / 129, bezel, depth));
  const strongest = Math.max(...shifts);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const map = context.createImageData(width, height);
  // Nothing bends inside the rim, which is almost all of a dialog, so only the rim is worked out.
  map.data.fill(128);
  const rim = Math.ceil(Math.max(bezel, radius));
  for (let row = 0; row < height; row++) {
    const crosses = row < rim || row >= height - rim;
    for (let column = 0; column < width; column++) {
      if (!crosses && column === rim) {
        column = Math.max(rim, width - rim);
      }
      const x = column + 0.5 - width / 2;
      const y = row + 0.5 - height / 2;
      const cornerX = Math.abs(x) - (width / 2 - radius);
      const cornerY = Math.abs(y) - (height / 2 - radius);
      const corner = Math.hypot(Math.max(cornerX, 0), Math.max(cornerY, 0));
      const inside = radius - corner - Math.min(Math.max(cornerX, cornerY), 0);
      let shiftX = 0;
      let shiftY = 0;
      if (inside >= 0 && inside < bezel) {
        const amount = shifts[Math.floor((inside / bezel) * shifts.length)] / strongest;
        // Point away from the nearest edge, following the arc in the corners.
        if (corner && cornerX > 0 && cornerY > 0) {
          shiftX = (-Math.sign(x) * cornerX * amount) / corner;
          shiftY = (-Math.sign(y) * cornerY * amount) / corner;
        } else if (cornerX > cornerY) {
          shiftX = -Math.sign(x) * amount;
        } else {
          shiftY = -Math.sign(y) * amount;
        }
      }
      const pixel = (row * width + column) * 4;
      map.data[pixel] = 128 + shiftX * 127;
      map.data[pixel + 1] = 128 + shiftY * 127;
    }
  }
  for (let alpha = 3; alpha < map.data.length; alpha += 4) {
    map.data[alpha] = 255;
  }
  context.putImageData(map, 0, 0);
  return { image: canvas.toDataURL(), scale: strongest * 2 };
}

function lensFilter(id, width, height, lens, radius) {
  const bezel = Math.min(lens.bezel, width / 2, height / 2);
  const { image, scale } = lensMap(width, height, radius, bezel, lens.depth);
  // Each channel bends by a slightly different amount, as in a real glass edge.
  const channels = [
    ["red", 1, "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"],
    ["green", 0.95, "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"],
    ["blue", 0.9, "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"],
  ].map(
    ([name, spread, matrix]) => `<feDisplacementMap in="soft" in2="map"
      scale="${(scale * spread).toFixed(2)}" xChannelSelector="R" yChannelSelector="G"/>
      <feColorMatrix values="${matrix}" result="${name}"/>`,
  );
  return `<filter id="${id}" data-lens="${lens.name}" color-interpolation-filters="sRGB"
      filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">
    <feImage href="${image}" x="0" y="0" width="${width}" height="${height}" result="map"/>
    <feGaussianBlur in="SourceGraphic" stdDeviation="${lens.blur}" edgeMode="duplicate" result="soft"/>
    ${channels.join("")}
    <feBlend in="red" in2="green" mode="screen" result="warm"/>
    <feBlend in="warm" in2="blue" mode="screen"/>
    <feColorMatrix type="saturate" values="1.25"/>
  </filter>`;
}

// Rebuild a lens only when its control changes size, and none for a glass that never bends. Building
// one takes as long as a few frames on a phone, right when a form opens.
function fitLenses() {
  const { classList, dataset } = document.body;
  if (!bendsBackdrop || classList.contains("solid")) {
    return;
  }
  for (const lens of lenses) {
    // The title is a choice of its own, and bends even over frosted controls.
    const plate = lens.selector.endsWith(".plate");
    if (plate ? dataset.title !== "glass" : !classList.contains("liquid")) {
      continue;
    }
    const element = document.querySelector(lens.selector);
    const width = element?.offsetWidth;
    const height = element?.offsetHeight;
    if (!width || !height) {
      continue;
    }
    const corner = parseFloat(getComputedStyle(element).borderTopLeftRadius);
    const radius = Math.round(Math.min(corner, width / 2, height / 2));
    const id = `lens-${lens.name}-${width}-${height}-${radius}`;
    if (!document.getElementById(id)) {
      lensDefs.querySelector(`[data-lens="${lens.name}"]`)?.remove();
      lensDefs.insertAdjacentHTML("beforeend", lensFilter(id, width, height, lens, radius));
    }
    element.style.setProperty("--lens-filter", `url(#${id})`);
  }
}

const lensObserver = new ResizeObserver(fitLenses);
for (const element of document.querySelectorAll("body, dialog, #toast")) {
  lensObserver.observe(element);
}
