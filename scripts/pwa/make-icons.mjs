/**
 * PWA icon generator.
 * ----------------------------------------------------------------------------
 * Produces the three icons `src/app/manifest.ts` declares, from the single
 * 512x512 brand mark at `src/app/icon.png`:
 *
 *   public/icons/icon-192.png           any       legacy + notification badge
 *   public/icons/icon-512.png           any       splash screen, install sheet
 *   public/icons/icon-maskable-512.png  maskable  the Android launcher icon
 *
 * WHY A MASKABLE ICON IS NOT OPTIONAL
 * Android applies its own shape mask to the launcher icon. Given only an `any`
 * icon it refuses to crop it — it shrinks the whole image into a white circle
 * instead, so a carefully-made brand mark ships as a small picture floating in
 * a blob. A `maskable` icon tells Android it MAY crop, on the promise that
 * everything important sits inside the central 80% "safe zone". That is what
 * the padding below is for: the mark is scaled to 76% and centred, so whatever
 * shape the launcher masks to cuts only background.
 *
 * WHY THIS IS HAND-ROLLED
 * `sharp` is not a dependency of this project and three static icons are not
 * worth adding a native-binary one for. PNG is a format Node can already read
 * and write with `zlib` alone: inflate the IDAT, undo the per-scanline filters,
 * resample, re-filter, deflate.
 *
 * Run with: node scripts/pwa/make-icons.mjs
 * Re-run only when the brand mark changes; the output is committed.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SOURCE = resolve(ROOT, "src/app/icon.png");
const OUT_DIR = resolve(ROOT, "public/icons");

/**
 * The safe-zone fill behind the maskable mark. The brand mark is drawn on white
 * in the source artwork, so white is the only ground that does not leave a
 * visible rectangle behind it.
 */
const MASKABLE_BG = [255, 255, 255, 255];

/**
 * Fraction of the canvas the mark occupies. The maskable spec guarantees the
 * centre 80% survives any mask; 76% leaves a little margin on top of that.
 */
const MASKABLE_SCALE = 0.76;

/* ── PNG decode ───────────────────────────────────────────────────────────── */

function decodePng(buffer) {
  if (buffer.readUInt32BE(0) !== 0x89504e47) throw new Error("Not a PNG");

  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let palette = null;
  let trns = null;
  const idat = [];

  while (pos < buffer.length) {
    const length = buffer.readUInt32BE(pos);
    const type = buffer.toString("ascii", pos + 4, pos + 8);
    const data = buffer.subarray(pos + 8, pos + 8 + length);

    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[12] !== 0) throw new Error("Interlaced PNG not supported");
    } else if (type === "PLTE") {
      palette = Buffer.from(data);
    } else if (type === "tRNS") {
      trns = Buffer.from(data);
    } else if (type === "IDAT") {
      idat.push(Buffer.from(data));
    } else if (type === "IEND") {
      break;
    }

    pos += 12 + length;
  }

  if (bitDepth !== 8) throw new Error(`Unsupported bit depth ${bitDepth}`);

  // Bytes per pixel in the STORED data, which is what the filters operate on.
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`Unsupported colour type ${colorType}`);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(width * height * 4);
  const line = Buffer.alloc(stride);
  const prev = Buffer.alloc(stride);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    raw.copy(line, 0, rowStart + 1, rowStart + 1 + stride);

    // Undo the scanline filter. Each byte is predicted from its left (a), above
    // (b) and above-left (c) neighbours — PNG spec section 9.2.
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let value = line[i];

      if (filter === 1) {
        value += a;
      } else if (filter === 2) {
        value += b;
      } else if (filter === 3) {
        value += (a + b) >> 1;
      } else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }

      line[i] = value & 0xff;
    }

    line.copy(prev);

    // Normalise every colour type to straight RGBA so the rest of the script
    // only ever deals with one layout.
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const s = x * channels;

      if (colorType === 6) {
        line.copy(out, o, s, s + 4);
      } else if (colorType === 2) {
        out[o] = line[s];
        out[o + 1] = line[s + 1];
        out[o + 2] = line[s + 2];
        out[o + 3] = 255;
      } else if (colorType === 0) {
        out[o] = out[o + 1] = out[o + 2] = line[s];
        out[o + 3] = 255;
      } else if (colorType === 4) {
        out[o] = out[o + 1] = out[o + 2] = line[s];
        out[o + 3] = line[s + 1];
      } else if (colorType === 3) {
        const idx = line[s];
        out[o] = palette[idx * 3];
        out[o + 1] = palette[idx * 3 + 1];
        out[o + 2] = palette[idx * 3 + 2];
        out[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
      }
    }
  }

  return { width, height, data: out };
}

/* ── PNG encode ───────────────────────────────────────────────────────────── */

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");

  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);

  return Buffer.concat([head, data, crc]);
}

function encodePng({ width, height, data }) {
  const stride = width * 4;

  // Filter 1 (Sub) on every scanline. Flat brand artwork is mostly horizontal
  // runs of one colour, which Sub turns into runs of zero — it costs nothing
  // and compresses far better than filter 0.
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1);
    raw[o] = 1;
    for (let i = 0; i < stride; i++) {
      const left = i >= 4 ? data[y * stride + i - 4] : 0;
      raw[o + 1 + i] = (data[y * stride + i] - left) & 0xff;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ── Resampling ───────────────────────────────────────────────────────────── */

/**
 * Box filter (area average) rather than nearest-neighbour.
 *
 * 512 -> 192 is a non-integer 2.67x reduction. Nearest-neighbour throws away
 * two of every three pixels, which on a mark made of thin diagonal strokes —
 * the pen nib — produces visible stair-stepping and drops parts of the outline
 * entirely. Averaging the source area behind each destination pixel keeps the
 * strokes continuous.
 *
 * The average is alpha-weighted, so a transparent source pixel cannot bleed its
 * undefined colour into the result and grey out the edges.
 */
function resize(src, size) {
  const out = Buffer.alloc(size * size * 4);
  const ratio = src.width / size;

  for (let y = 0; y < size; y++) {
    const y0 = Math.floor(y * ratio);
    const y1 = Math.min(src.height, Math.ceil((y + 1) * ratio));

    for (let x = 0; x < size; x++) {
      const x0 = Math.floor(x * ratio);
      const x1 = Math.min(src.width, Math.ceil((x + 1) * ratio));

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;

      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * src.width + sx) * 4;
          const alpha = src.data[i + 3];
          r += src.data[i] * alpha;
          g += src.data[i + 1] * alpha;
          b += src.data[i + 2] * alpha;
          a += alpha;
          n++;
        }
      }

      const o = (y * size + x) * 4;
      if (a === 0) {
        out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0;
        continue;
      }

      out[o] = Math.round(r / a);
      out[o + 1] = Math.round(g / a);
      out[o + 2] = Math.round(b / a);
      out[o + 3] = Math.round(a / n);
    }
  }

  return { width: size, height: size, data: out };
}

/** Composite `mark` centred on an opaque `size` x `size` field filled with `bg`. */
function pad(mark, size, bg) {
  const data = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) data.set(bg, i * 4);

  const offset = Math.round((size - mark.width) / 2);

  for (let y = 0; y < mark.height; y++) {
    for (let x = 0; x < mark.width; x++) {
      const s = (y * mark.width + x) * 4;
      const alpha = mark.data[s + 3] / 255;
      if (alpha === 0) continue;

      const d = ((y + offset) * size + (x + offset)) * 4;
      // Source-over against an already-opaque destination.
      for (let c = 0; c < 3; c++) {
        data[d + c] = Math.round(mark.data[s + c] * alpha + data[d + c] * (1 - alpha));
      }
      data[d + 3] = 255;
    }
  }

  return { width: size, height: size, data };
}

/* ── Run ──────────────────────────────────────────────────────────────────── */

const source = decodePng(readFileSync(SOURCE));
mkdirSync(OUT_DIR, { recursive: true });

const outputs = [
  ["icon-192.png", resize(source, 192)],
  ["icon-512.png", resize(source, 512)],
  [
    "icon-maskable-512.png",
    pad(resize(source, Math.round(512 * MASKABLE_SCALE)), 512, MASKABLE_BG),
  ],
];

for (const [name, image] of outputs) {
  const png = encodePng(image);
  writeFileSync(resolve(OUT_DIR, name), png);
  console.log(
    `${name.padEnd(24)} ${image.width}x${image.height}  ${(png.length / 1024).toFixed(1)} KB`
  );
}
