// Reads the frames of a GIF. The engines only play one by themselves: they neither pause it nor give
// its frames to a canvas, which the effects need.
class GifFrames {
  constructor(buffer) {
    this.bytes = new Uint8Array(buffer);
    this.view = new DataView(buffer);
    const header = String.fromCharCode(...this.bytes.subarray(0, 4));
    if (header !== "GIF8" || this.bytes.length < 14) {
      throw new Error("Not a GIF");
    }
    this.canvas = newCanvas(this.view.getUint16(6, true), this.view.getUint16(8, true));
    this.context = this.canvas.getContext("2d", { willReadFrequently: true });
    this.frames = this.readFrames();
    this.next = 0;
  }

  // Where each frame is, how long it stays and what follows it. A file cut short keeps what it has.
  readFrames() {
    const { bytes, view } = this;
    const frames = [];
    const palette = (at, flags) =>
      flags & 128 ? { start: at, colors: 2 ** ((flags & 7) + 1) } : { start: at, colors: 0 };
    const shared = palette(13, bytes[10]);
    let at = 13 + shared.colors * 3;
    let control = { delay: 100, disposal: 0, clear: -1 };
    while (at < bytes.length && [0x21, 0x2c].includes(bytes[at])) {
      if (bytes[at] === 0x2c) {
        const own = palette(at + 10, bytes[at + 9]);
        const data = at + 10 + own.colors * 3;
        const [x, y, width, height] = [1, 3, 5, 7].map((side) =>
          at + side + 2 <= bytes.length ? view.getUint16(at + side, true) : 0,
        );
        const colors = this.readColors(own.colors ? own : shared);
        const interlaced = Boolean(bytes[at + 9] & 64);
        if (width && height && data < bytes.length) {
          frames.push({ x, y, width, height, interlaced, colors, data, ...control });
        }
        control = { delay: 100, disposal: 0, clear: -1 };
        at = data + 1;
      } else {
        if (bytes[at + 1] === 0xf9 && at + 7 < bytes.length) {
          const flags = bytes[at + 3];
          const delay = view.getUint16(at + 4, true) * 10;
          control = {
            // The browsers also slow down the files that ask for no wait.
            delay: delay < 20 ? 100 : delay,
            disposal: (flags >> 2) & 7,
            clear: flags & 1 ? bytes[at + 6] : -1,
          };
        }
        at += 2;
      }
      while (bytes[at]) {
        at += bytes[at] + 1;
      }
      at += 1;
    }
    return frames;
  }

  // One number for each color, in the order of the pixels of a canvas.
  readColors({ start, colors }) {
    const list = new Uint32Array(256);
    const parts = new Uint8Array(list.buffer);
    for (let index = 0; index < colors; index++) {
      parts.set(this.bytes.subarray(start + index * 3, start + index * 3 + 3), index * 4);
      parts[index * 4 + 3] = 255;
    }
    return list;
  }

  // Draws the next frame, and after the last one the first. Returns how long it stays.
  draw() {
    const { context, canvas } = this;
    if (this.next === 0) {
      context.clearRect(0, 0, canvas.width, canvas.height);
    } else {
      const { disposal, x, y, width, height } = this.frames[this.next - 1];
      if (disposal === 2) {
        context.clearRect(x, y, width, height);
      } else if (disposal === 3) {
        context.putImageData(this.before, 0, 0);
      }
    }
    const frame = this.frames[this.next];
    if (frame.disposal === 3) {
      this.before = context.getImageData(0, 0, canvas.width, canvas.height);
    }
    const area = context.getImageData(frame.x, frame.y, frame.width, frame.height);
    this.decode(frame, new Uint32Array(area.data.buffer));
    context.putImageData(area, frame.x, frame.y);
    this.next = (this.next + 1) % this.frames.length;
    return frame.delay;
  }

  // The LZW of the format: every code is one color after the run of an earlier code.
  decode({ data, width, height, interlaced, colors, clear }, pixels) {
    const { bytes } = this;
    const least = bytes[data];
    const reset = 1 << least;
    const before = new Uint16Array(4096);
    const last = new Uint8Array(4096);
    const run = new Uint8Array(4097);
    for (let code = 0; code < reset; code++) {
      last[code] = code;
    }
    // The rows of an interlaced frame come in four passes.
    const order = interlaced
      ? [
          [0, 8],
          [4, 8],
          [2, 4],
          [1, 2],
        ]
      : [[0, 1]];
    let pass = 0;
    let [row] = order[0];
    let to = row * width;
    let end = to + width;
    let at = data + 1;
    let left = 0;
    let bits = 0;
    let held = 0;
    let size = least + 1;
    let free = reset + 2;
    let previous = -1;
    let first = 0;
    for (;;) {
      while (held < size) {
        if (!left) {
          left = bytes[at++];
          if (!left) {
            return;
          }
        }
        bits |= bytes[at++] << held;
        held += 8;
        left -= 1;
      }
      const code = bits & ((1 << size) - 1);
      bits >>>= size;
      held -= size;
      if (code === reset) {
        size = least + 1;
        free = reset + 2;
        previous = -1;
        continue;
      }
      if (code === reset + 1 || code > free || (previous < 0 && code >= reset)) {
        return;
      }
      let length = 0;
      let from = code;
      if (code === free) {
        // The run of the code before, and its own first color again.
        run[length++] = first;
        from = previous;
      }
      while (from > reset) {
        run[length++] = last[from];
        from = before[from];
      }
      first = last[from];
      run[length++] = first;
      if (previous >= 0 && free < 4096) {
        before[free] = previous;
        last[free] = first;
        free += 1;
        if (free === 1 << size && size < 12) {
          size += 1;
        }
      }
      previous = code;
      while (length) {
        const color = run[--length];
        if (color !== clear) {
          pixels[to] = colors[color];
        }
        to += 1;
        if (to === end) {
          row += order[pass][1];
          while (row >= height) {
            pass += 1;
            if (pass >= order.length) {
              return;
            }
            [row] = order[pass];
          }
          to = row * width;
          end = to + width;
        }
      }
    }
  }
}
