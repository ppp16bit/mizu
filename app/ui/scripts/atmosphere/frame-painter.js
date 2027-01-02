// Paints the effects and the ink over the frames of a GIF or a video with the graphics card. The still
// uses texture.js, drawing.js and painting.js, which take too long for each frame on a phone. These
// are the same rules, with the same numbers, for one pixel at a time.
const paintingStart = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec2 size;
uniform float scale;
uniform bool dark;
uniform vec2 tones;
out vec4 result;

// From the top, like a canvas.
vec2 pixel() {
  return vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
}
float light(vec3 color) {
  return dot(color, vec3(0.299, 0.587, 0.114));
}
float stretched(float tone) {
  return clamp((tone - tones.x) / tones.y, 0.0, 1.0);
}
float ease(float amount) {
  float inside = clamp(amount, 0.0, 1.0);
  return inside * inside * (3.0 - 2.0 * inside);
}
// Keeps the sign, like the remainder in JavaScript.
float scattered(vec2 place) {
  float value = sin(dot(place, vec2(12.9898, 78.233))) * 43758.5453;
  return value - trunc(value);
}
`;

const pictureShader = `
uniform sampler2D film;
uniform vec4 place;
uniform bool inked;
uniform bool papered;
uniform vec3 ink;
uniform vec3 paper;

void main() {
  vec2 at = (pixel() - place.xy) / place.zw;
  bool inside = all(greaterThanEqual(at, vec2(0.0))) && all(lessThanEqual(at, vec2(1.0)));
  vec4 color = inside ? texture(film, at) : vec4(0.0);
  if (inked) {
    float tone = stretched(light(color.rgb / max(color.a, 0.001)));
    vec2 point = floor(pixel() / scale);
    float fiber = sin(point.y * 1.7 + sin(point.x * 0.021 + point.y * 0.6) * 2.4) * 0.5;
    float mark = (fiber + scattered(point) * 0.5) * 0.05;
    float level = clamp((dark ? tone : 1.0 - tone) + mark, 0.0, 1.0) * 5.0;
    float wash = (floor(level) + ease((fract(level) - 0.3) / 0.4)) / 5.0;
    float strength = color.a * pow(wash, 1.15);
    color = vec4(ink * strength, strength);
    if (papered) {
      color += vec4(paper, 1.0) * (1.0 - color.a);
    }
  }
  result = color;
}`;

// What the effects share: the picture, averaged around a point, and how much of it is the subject.
const effectStart = `${paintingStart}
uniform sampler2D source;
uniform float cell;
uniform float strength;
uniform vec3 ink;
uniform vec2 focus;
uniform float reach;

vec4 around(vec2 at, float width) {
  return textureLod(source, vec2(at.x, size.y - at.y) / size, log2(max(width, 1.0)));
}
vec3 colorOf(vec4 color) {
  return color.rgb / max(color.a, 0.001);
}
// A wide and smooth blur, from four points of a small copy.
vec4 ground(vec2 at) {
  float level = max(0.0, ceil(log2(min(size.x, size.y) / 9.0)));
  vec2 copy = max(floor(size / exp2(level)), vec2(1.0));
  vec2 place = vec2(at.x, size.y - at.y) / size * copy - 0.5;
  vec2 part = fract(place);
  vec2 base = floor(place);
  vec2 back = (1.0 - part) * (1.0 - part) * (1.0 - part) / 6.0;
  vec2 front = part * part * part / 6.0;
  vec2 middle = (4.0 - 6.0 * part * part + 3.0 * part * part * part) / 6.0;
  vec2 first = back + middle;
  vec2 second = 1.0 - first;
  vec2 low = (base - 0.5 + middle / first) / copy;
  vec2 high = (base + 1.5 + front / second) / copy;
  return (textureLod(source, low, level) * first.x + textureLod(source, vec2(high.x, low.y), level) * second.x) * first.y
    + (textureLod(source, vec2(low.x, high.y), level) * first.x + textureLod(source, high, level) * second.x) * second.y;
}
float subject(vec2 at, float width) {
  float tone = light(colorOf(around(at, width)));
  float difference = tone - light(colorOf(ground(at)));
  float amount = dark ? stretched(tone) + difference * 2.4 : 1.0 - stretched(tone) - difference * 2.4;
  vec2 away = (at / size - focus) * vec2(min(size.x / size.y, 2.0), 1.0);
  return ease((amount - 0.42) / 0.75) * ease((1.0 - length(away) / reach) * 2.5);
}
// The ground of the dots and the words, with a still grain like the one of a film.
vec4 film(vec2 at) {
  vec4 color = ground(at);
  color = dark
    ? color * 0.7 + vec4(vec3(6.0, 8.0, 10.0) / 255.0 * 0.3, 0.3)
    : color * 0.58 + vec4(0.42);
  vec2 point = mod(floor(at / max(1.0, scale * 0.7)), 128.0);
  float grain = fract(scattered(point) + 1.0);
  float weight = abs(grain - 0.5) * 60.0 / 255.0;
  return color * (1.0 - weight) + vec4(vec3(step(0.5, grain)), 1.0) * weight;
}
// Marks over a ground that recedes from them: darker over Ink and lighter over Paper.
vec4 marked(vec4 color, float mark) {
  vec3 behind = dark ? vec3(6.0, 8.0, 10.0) / 255.0 : vec3(1.0);
  vec4 back = vec4(mix(color.rgb, behind * color.a, dark ? 0.55 : 0.66), color.a);
  vec4 front = vec4(mix(color.rgb, vec3(color.a), dark ? 0.2 : 0.0), color.a);
  return mix(back, front, mark);
}
`;
const effectEnd = `
void main() {
  vec4 color = texelFetch(source, ivec2(gl_FragCoord.xy), 0);
  vec4 textured = effect(pixel());
  result = textured * strength + color * (1.0 - textured.a * strength);
}`;

const effectShaders = {
  dither: `
const float bayer[16] =
  float[](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
vec4 effect(vec2 at) {
  float width = max(1.0, round(cell / 3.0));
  vec2 point = floor(at / width);
  vec4 color = around((point + 0.5) * width, width);
  ivec2 step4 = ivec2(point) & 3;
  float threshold = (bayer[step4.x + step4.y * 4] + 0.5) / 16.0;
  return vec4(min(floor(colorOf(color) * 3.0 + threshold) / 3.0, 1.0) * color.a, color.a);
}`,
  halftone: `
vec4 effect(vec2 at) {
  float mark = 0.0;
  float nearest = round(at.y / (cell / 2.0));
  for (float row = nearest - 1.0; row <= nearest + 1.0; row++) {
    float shift = mod(row, 2.0) * 0.5;
    float middle = floor(at.x / cell - shift);
    for (float column = middle; column <= middle + 1.0; column++) {
      vec2 center = vec2(column + shift, row * 0.5) * cell;
      float tone = light(colorOf(around(center, cell * 0.7)));
      float radius = cell * 0.52 * sqrt(dark ? tone : 1.0 - tone);
      mark = max(mark, radius + 0.5 - distance(at, center));
    }
  }
  return marked(around(at, 1.0), clamp(mark, 0.0, 1.0));
}`,
  scanlines: `
vec4 effect(vec2 at) {
  float period = max(2.0, round(cell * 0.6));
  float line = max(1.0, round(period * 0.55));
  return marked(around(at, 1.0), step(mod(floor(at.y), period), line - 0.5));
}`,
  dots: `
vec4 effect(vec2 at) {
  float mark = 0.0;
  vec2 corner = floor(at / cell - 0.5);
  for (float index = 0.0; index < 4.0; index++) {
    vec2 center = (corner + vec2(mod(index, 2.0), floor(index / 2.0)) + 0.5) * cell;
    float tone = light(colorOf(around(center, cell)));
    float raised = stretched(tone) + tone - light(colorOf(ground(center)));
    float amount = clamp(dark ? raised : 1.0 - raised, 0.0, 1.0);
    if (amount >= 0.03) {
      mark = max(mark, cell * 0.56 * sqrt(amount) + 0.5 - distance(at, center));
    }
  }
  return mix(film(at), vec4(ink, 1.0), clamp(mark, 0.0, 1.0));
}`,
  // The lines of text stay in place and the subject uncovers them, or the words would run with it. A
  // letter shows whole or not at all, by what is at its middle.
  words: `
uniform sampler2D letters;
float line(float y, float middle, float first) {
  float width = cell / 2.0;
  float row = first + 3.0 * round((y / width - 0.5 - first) / 3.0);
  return subject(vec2(middle, (row + 0.5) * width), width);
}
vec4 effect(vec2 at) {
  vec4 text = texelFetch(letters, ivec2(at), 0);
  vec2 middle = at.x + 128.0 - round(text.ba * 255.0);
  float mark = max(text.r * step(0.12, line(at.y, middle.x, 1.0)),
    text.g * step(0.72, line(at.y, middle.y, 2.0)));
  return mix(film(at), vec4(ink, 1.0), mark);
}`,
  ascii: `
uniform sampler2D letters;
uniform sampler2D chosen;
uniform float tall;
vec4 effect(vec2 at) {
  ivec2 box = ivec2(cell, tall);
  ivec2 place = ivec2(at) / box;
  ivec2 inside = ivec2(at) - place * box;
  int glyph = int(round(texelFetch(chosen, place, 0).r * 255.0));
  float mark = texelFetch(letters, ivec2(glyph * box.x + inside.x, inside.y), 0).a;
  vec3 color = colorOf(around((vec2(place) + 0.5) * vec2(box), cell * 1.25));
  float brightest = max(max(color.r, max(color.g, color.b)), 70.0 / 255.0);
  float gain = dark ? pow(1.0 / brightest, 0.7) : min(1.0, 150.0 / 255.0 / brightest);
  vec4 back = dark
    ? around(at, 1.0) * 0.38 + vec4(vec3(5.0, 7.0, 9.0) / 255.0 * 0.62, 0.62)
    : around(at, 1.0) * 0.3 + vec4(0.7);
  return mix(back, vec4(min(color * gain, 1.0), 1.0), mark);
}`,
};

// The character of each cell, compared in the same zones as the still.
const glyphShader = `
uniform sampler2D shapes;
uniform float tall;
void main() {
  vec2 place = floor(gl_FragCoord.xy);
  float wanted[6];
  float peak = 0.01;
  for (int zone = 0; zone < 6; zone++) {
    vec2 part = vec2(zone % 2, zone / 2);
    vec2 center = (place + (part + 0.5) / vec2(2.0, 3.0)) * vec2(cell, tall);
    float tone = stretched(light(colorOf(around(center, cell * 0.5))));
    float noise = scattered(place * vec2(2.0, 3.0) + part) * 0.14;
    wanted[zone] = max(0.0, pow(dark ? tone : 1.0 - tone, 0.85) + noise);
    peak = max(peak, wanted[zone]);
  }
  for (int zone = 0; zone < 6; zone++) {
    wanted[zone] = round(peak * pow(wanted[zone] / peak, 1.5) * 8.0) / 8.0;
  }
  float least = 1e9;
  int best = 0;
  for (int glyph = 0; glyph < ${glyphs.length}; glyph++) {
    vec3 upper = texelFetch(shapes, ivec2(glyph * 2, 0), 0).rgb - vec3(wanted[0], wanted[1], wanted[2]);
    vec3 lower = texelFetch(shapes, ivec2(glyph * 2 + 1, 0), 0).rgb - vec3(wanted[3], wanted[4], wanted[5]);
    float away = dot(upper, upper) + dot(lower, lower);
    if (away < least) {
      least = away;
      best = glyph;
    }
  }
  result = vec4(float(best) / 255.0, 0.0, 0.0, 1.0);
}`;

// One triangle that covers the canvas.
const everyPixel = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(corner * 4.0 - 1.0, 0.0, 1.0);
}`;

class FramePainter {
  programs = new Map();
  textures = new Map();

  constructor() {
    this.canvas = newCanvas(1, 1);
    this.gl = this.canvas.getContext("webgl2", { antialias: false, depth: false });
    if (!this.gl) {
      throw new Error("No WebGL 2");
    }
    this.gl.pixelStorei(this.gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.frame = this.gl.createFramebuffer();
  }

  program(name) {
    if (!this.programs.has(name)) {
      const { gl } = this;
      const sources = {
        picture: paintingStart + pictureShader,
        glyphs: effectStart + glyphShader,
      };
      const program = gl.createProgram();
      for (const [type, source] of [
        [gl.VERTEX_SHADER, everyPixel],
        [gl.FRAGMENT_SHADER, sources[name] ?? effectStart + effectShaders[name] + effectEnd],
      ]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const logs = gl.getAttachedShaders(program).map((shader) => gl.getShaderInfoLog(shader));
        throw new Error([name, gl.getProgramInfoLog(program), ...logs].join(" "));
      }
      this.programs.set(name, program);
    }
    return this.programs.get(name);
  }

  // Binds a texture to its own unit and returns the unit.
  bind(name, filter = this.gl.NEAREST) {
    const { gl } = this;
    if (!this.textures.has(name)) {
      const texture = gl.createTexture();
      this.textures.set(name, { texture, unit: this.textures.size, key: "" });
      gl.activeTexture(gl.TEXTURE0 + this.textures.size - 1);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      const plain = filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, plain);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    const bound = this.textures.get(name);
    gl.activeTexture(gl.TEXTURE0 + bound.unit);
    return bound;
  }

  // Runs a program over the canvas, or over a texture of the given size.
  run(name, values, target = null, [width, height] = [this.canvas.width, this.canvas.height]) {
    const { gl } = this;
    const program = this.program(name);
    gl.useProgram(program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target && this.frame);
    if (target) {
      const { texture, key, unit } = this.bind(target);
      gl.activeTexture(gl.TEXTURE0 + unit);
      if (key !== `${width} ${height}`) {
        const format = [gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null];
        gl.texImage2D(gl.TEXTURE_2D, 0, ...format);
        this.textures.get(target).key = `${width} ${height}`;
      }
      gl.framebufferTexture2D(...[gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0]);
    }
    gl.viewport(0, 0, width, height);
    for (const [key, value] of Object.entries(values)) {
      const place = gl.getUniformLocation(program, key);
      if (this.textures.has(key)) {
        gl.uniform1i(place, this.textures.get(key).unit);
      } else if (typeof value === "boolean") {
        gl.uniform1i(place, Number(value));
      } else if (typeof value === "number") {
        gl.uniform1f(place, value);
      } else {
        gl[`uniform${value.length}f`](place, ...value);
      }
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Sends what only changes with the size of the cells or the words.
  keep(name, key, send) {
    const bound = this.bind(name);
    if (bound.key !== key) {
      send(this.gl);
      bound.key = key;
    }
  }

  // The brightness of the picture now and then, followed slowly so it does not flicker.
  followTones(film, [left, top, width, height], size) {
    const now = performance.now();
    if (this.film === film && now - this.probed < 400) {
      return;
    }
    const probe = newCanvas(64, (64 * size[1]) / size[0]);
    const context = probe.getContext("2d", { willReadFrequently: true });
    const scale = 64 / size[0];
    context.drawImage(film, left * scale, top * scale, width * scale, height * scale);
    const next = toneRange(context.getImageData(0, 0, probe.width, probe.height));
    const weight = this.film === film ? 0.3 : 1;
    this.tones = next.map(
      (tone, index) => tone * weight + (this.tones?.[index] ?? 0) * (1 - weight),
    );
    this.film = film;
    this.probed = now;
  }

  // Returns the canvas with the frame, which lasts until the next one.
  paint(film, place, settings, width, height, scale) {
    const { gl, canvas } = this;
    if (gl.isContextLost()) {
      throw new Error("The graphics card was lost");
    }
    if (canvas.width !== width || canvas.height !== height) {
      Object.assign(canvas, { width, height });
    }
    const size = [width, height];
    const { effect, mode } = settings;
    const dark = shownTheme(settings) === "ink";
    const inked = mode === "sumi";
    const textured = effect !== "none" && settings.strength > 0;
    this.followTones(film, place, size);
    this.bind("film", gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, film);
    const shared = { size, scale, dark };
    const ink = inked ? inkColor(settings, dark).map((part) => part / 255) : [0, 0, 0];
    const paper = channels(document.body.style.getPropertyValue("--paper")).map((c) => c / 255);
    const papered = textured;
    const picture = { ...shared, tones: this.tones, film: true, place, inked, papered, ink, paper };
    this.bind("source", gl.LINEAR_MIPMAP_LINEAR);
    this.run("picture", picture, textured ? "source" : null);
    if (!textured) {
      return canvas;
    }
    this.bind("source");
    gl.generateMipmap(gl.TEXTURE_2D);
    const cell = markSize(settings, scale, width);
    const { hues, saturation } = colors(settings);
    const inkTones = [ink, paper].map(([r, g, b]) => r * 0.299 + g * 0.587 + b * 0.114);
    const values = {
      ...shared,
      // The ink over its paper uses all of the tones between them.
      tones: inked
        ? [Math.min(...inkTones), Math.max(0.15, Math.abs(inkTones[0] - inkTones[1]))]
        : this.tones,
      source: true,
      cell,
      strength: settings.strength / 100,
      ink: channels(`hsl(${hues[0]} ${saturation}% ${dark ? 88 : 24}%)`).map((part) => part / 255),
      focus: [settings.focusX / 100, settings.focusY / 100],
      reach: 0.25 + (settings.extent / 100) * 1.1,
    };
    if (effect === "ascii") {
      this.chooseGlyphs(values, cell, size);
    } else if (effect === "words") {
      const words = pictureWords();
      this.keep("letters", JSON.stringify([words, cell, size]), () => {
        const lines = linesOfWords(words, cell, size);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, lines);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      });
      values.letters = true;
    }
    this.run(effect, values);
    return canvas;
  }

  chooseGlyphs(values, cell, [width, height]) {
    const { gl } = this;
    const tall = Math.round(cell * 1.6);
    const { ink, inkWidth, shapes } = measureGlyphs(cell, tall);
    const type = [0, gl.RGBA, gl.UNSIGNED_BYTE];
    // The font may still be another one the first time.
    const key = `${cell} ${ink.length} ${document.fonts.check('700 16px "Source Code Pro"')}`;
    this.keep("letters", key, () => {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, inkWidth, tall, ...type, new Uint8Array(ink));
    });
    this.keep("shapes", key, () => {
      const zonesOfGlyphs = new Uint8Array(glyphs.length * 8).fill(255);
      shapes.forEach((amount, index) => {
        zonesOfGlyphs[Math.floor(index / 3) * 4 + (index % 3)] = Math.round(amount * 255);
      });
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, glyphs.length * 2, 1, ...type, zonesOfGlyphs);
    });
    Object.assign(values, { tall, shapes: true, letters: true, chosen: true });
    this.bind("chosen");
    const places = [Math.ceil(width / cell), Math.ceil(height / tall)];
    this.run("glyphs", values, "chosen", places);
  }
}

// Every line full of words, the ones between them in another channel. The other two channels say how
// far each point is from the middle of its letter, from 128.
function linesOfWords(words, cell, [width, height]) {
  const canvas = newCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "black";
  context.fillRect(0, 0, width, height);
  context.font = `500 ${cell * 1.5}px "Noto Serif", serif`;
  context.textBaseline = "middle";
  context.globalCompositeOperation = "lighter";
  const letters = [...words.join(" "), " "];
  const widths = letters.map((letter) => context.measureText(letter).width);
  const middles = [1, 2].map(() => new Uint8Array(width * height));
  for (const [pass, color] of ["#f00", "#0f0"].entries()) {
    const first = pass + 1;
    context.fillStyle = color;
    for (let row = first, line = 0; (row - 1) * (cell / 2) < height; row += 3, line += 1) {
      const top = Math.max(0, Math.ceil((row - 1) * (cell / 2)));
      const bottom = Math.min(height, Math.ceil((row + 2) * (cell / 2)));
      let next = line * 17 + first * 7;
      for (let left = 0; left < width; next++) {
        const index = next % letters.length;
        const right = left + widths[index];
        context.fillText(letters[index], left, (row + 0.5) * (cell / 2));
        for (let x = Math.round(left); x < Math.min(width, Math.round(right)); x++) {
          const away = 128 + Math.round(x + 0.5 - (left + right) / 2);
          for (let y = top; y < bottom; y++) {
            middles[pass][y * width + x] = away;
          }
        }
        left = right;
      }
    }
  }
  const lines = context.getImageData(0, 0, width, height);
  for (let index = 0; index < width * height; index++) {
    lines.data[index * 4 + 2] = middles[0][index];
    lines.data[index * 4 + 3] = middles[1][index];
  }
  return lines;
}

// One for the whole app, because the engines only keep a few contexts.
let framePainter;

// The frame with its effect, or nothing when this device cannot do it.
function paintedFrame(...frame) {
  if (framePainter === null) {
    return null;
  }
  try {
    framePainter ??= new FramePainter();
    return framePainter.paint(...frame);
  } catch (error) {
    console.warn("frame painter", error);
    // A card that was lost can come back.
    framePainter = framePainter?.gl.isContextLost() ? undefined : null;
    return null;
  }
}
