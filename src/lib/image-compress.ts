/**
 * Client-side image compression for admin uploads.
 * ============================================================================
 * Every thumbnail chosen in /admin/posts is resized, re-encoded and quality-
 * tuned IN THE BROWSER before a single byte reaches the server.
 *
 * WHY IN THE BROWSER
 *
 * 1. A phone camera photograph is 4–12 MB. Vercel caps a function's request
 *    body at 4.5 MB, so uploading the original does not merely cost
 *    bandwidth — above that line it fails outright, with an error that looks
 *    like a broken form rather than a file-size problem.
 * 2. Server-side resizing means `sharp`, a native binary dependency, in a
 *    project that currently has none.
 * 3. The work is free here. It happens on one idle device while the editor is
 *    looking at the preview, instead of on a billed function for every upload.
 *
 * "RETAINING THE IMAGE QUALITY" — WHAT THAT MEANS HERE
 *
 * Quality is not a single slider. Four decisions protect it, and each is
 * doing a specific job:
 *
 *   FORMAT   WebP, not JPEG. At matched visual quality WebP is roughly 25–35%
 *            smaller, so the same byte budget buys a visibly better image.
 *            JPEG is the fallback for a browser that cannot encode WebP.
 *
 *   SIZE     Capped at 2048px on the long edge, which matches the largest
 *            entry in `deviceSizes` in next.config.ts. Anything beyond that is
 *            pixels Next's optimizer will discard anyway, so keeping them
 *            costs storage and buys nothing.
 *
 *   SCALING  Halved repeatedly rather than scaled to the target in one step.
 *            A single large downscale point-samples the source and produces
 *            the aliased, crunchy look of a resized screenshot; successive
 *            halving lets the browser's bilinear filter average every source
 *            pixel into the result. This is the difference most "image
 *            compressors" get wrong.
 *
 *   QUALITY  Binary search, not a fixed number. A flat q=0.8 over-compresses a
 *            photograph with fine detail and wastes bytes on a flat graphic.
 *            This searches for the HIGHEST quality that still fits the budget
 *            and never goes below `MIN_QUALITY`, so a difficult image comes
 *            out larger rather than degraded.
 *
 * Nothing here trusts the result: the server re-validates type, dimensions and
 * size, because everything in this file runs on the client and can be skipped.
 */

/** Long-edge cap. Mirrors the largest `deviceSizes` entry in next.config.ts. */
const MAX_EDGE = 2048;

/** Target for the encoded result. Comfortable for a 2048px WebP photograph. */
const TARGET_BYTES = 300 * 1024;

/** Hard ceiling. The server rejects anything above this; see the upload route. */
export const MAX_UPLOAD_BYTES = 1024 * 1024;

/** Never degrade past this to hit the target — ship a bigger file instead. */
const MIN_QUALITY = 0.62;
const START_QUALITY = 0.9;

/** Binary-search steps. Six halvings resolve quality to ~0.005. */
const SEARCH_STEPS = 6;

/** Width of the inline blur placeholder. Tiny on purpose — it is a data URL. */
const BLUR_WIDTH = 16;

export const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;

export type CompressedImage = {
  blob: Blob;
  /** "image/webp", or "image/jpeg" where WebP encoding is unavailable. */
  type: string;
  width: number;
  height: number;
  bytes: number;
  originalBytes: number;
  /** Data URL of a 16px render, for `placeholder="blur"`. */
  blurDataUrl: string;
};

/** True if this browser can actually encode the given type on a canvas. */
function canEncode(type: string): boolean {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  // `toDataURL` falls back to PNG for a type it does not support, so the
  // prefix check is the only reliable feature test.
  return canvas.toDataURL(type).startsWith(`data:${type}`);
}

/**
 * Decode to a bitmap.
 *
 * `createImageBitmap` is preferred over an `<img>` for two reasons: it decodes
 * off the main thread, so a 12 MB photograph does not freeze the editor, and
 * `imageOrientation: "from-image"` applies the EXIF rotation. Without that,
 * a portrait phone photo uploads sideways — the browser shows it upright in an
 * `<img>` because it honours EXIF at paint time, but a canvas draw does not,
 * so the bug only appears after upload.
 */
async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      // Fall through — some browsers reject the options bag rather than
      // ignoring it.
    }
  }

  const url = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("The file could not be read as an image."));
      img.src = url;
    });
  } finally {
    // Revoked after the promise settles; the decoded image no longer needs it.
    URL.revokeObjectURL(url);
  }
}

function dimensionsOf(source: ImageBitmap | HTMLImageElement) {
  return source instanceof HTMLImageElement
    ? { width: source.naturalWidth, height: source.naturalHeight }
    : { width: source.width, height: source.height };
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable in this browser.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

/**
 * Downscale by repeated halving.
 *
 * See the SCALING note at the top of the file: drawing a 6000px source
 * straight into a 2048px canvas samples rather than averages, and the result
 * looks sharpened and noisy. Halving until within 2x of the target, then doing
 * the final partial step, keeps every source pixel contributing.
 */
function resample(
  source: ImageBitmap | HTMLImageElement,
  targetWidth: number,
  targetHeight: number
): HTMLCanvasElement {
  const { width: sourceWidth, height: sourceHeight } = dimensionsOf(source);

  let canvas = makeCanvas(sourceWidth, sourceHeight);
  context(canvas).drawImage(source, 0, 0, sourceWidth, sourceHeight);

  let currentWidth = sourceWidth;
  let currentHeight = sourceHeight;

  while (currentWidth > targetWidth * 2) {
    const nextWidth = Math.max(targetWidth, Math.round(currentWidth / 2));
    const nextHeight = Math.max(targetHeight, Math.round(currentHeight / 2));

    const next = makeCanvas(nextWidth, nextHeight);
    context(next).drawImage(canvas, 0, 0, nextWidth, nextHeight);

    canvas = next;
    currentWidth = nextWidth;
    currentHeight = nextHeight;
  }

  if (currentWidth !== targetWidth || currentHeight !== targetHeight) {
    const final = makeCanvas(targetWidth, targetHeight);
    context(final).drawImage(canvas, 0, 0, targetWidth, targetHeight);
    canvas = final;
  }

  return canvas;
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The image could not be encoded."))),
      type,
      quality
    );
  });
}

/**
 * Highest quality that fits the budget.
 *
 * Starts at `START_QUALITY` and returns immediately if that already fits —
 * the common case for an already-reasonable image, and it avoids six needless
 * encodes. Otherwise it binary-searches between `MIN_QUALITY` and the starting
 * point, keeping the best fitting result seen. If nothing fits, the
 * `MIN_QUALITY` encode is returned rather than degrading further: a slightly
 * large file is recoverable, a mushy thumbnail on the blog index is not.
 */
async function encodeWithinBudget(
  canvas: HTMLCanvasElement,
  type: string
): Promise<{ blob: Blob; quality: number }> {
  let best = await encode(canvas, type, START_QUALITY);
  if (best.size <= TARGET_BYTES) return { blob: best, quality: START_QUALITY };

  let low = MIN_QUALITY;
  let high = START_QUALITY;
  let bestQuality = MIN_QUALITY;
  let found: Blob | null = null;

  for (let step = 0; step < SEARCH_STEPS; step++) {
    const mid = (low + high) / 2;
    const candidate = await encode(canvas, type, mid);

    if (candidate.size <= TARGET_BYTES) {
      // Fits — keep it and try for better quality.
      found = candidate;
      bestQuality = mid;
      low = mid;
    } else {
      high = mid;
    }
  }

  if (found) return { blob: found, quality: bestQuality };

  best = await encode(canvas, type, MIN_QUALITY);
  return { blob: best, quality: MIN_QUALITY };
}

/** A 16px-wide render of the same image, inlined for `placeholder="blur"`. */
async function makeBlurDataUrl(source: ImageBitmap | HTMLImageElement, ratio: number) {
  const height = Math.max(1, Math.round(BLUR_WIDTH / ratio));
  const canvas = resample(source, BLUR_WIDTH, height);
  // JPEG, not WebP: this is embedded in a server-rendered attribute and read
  // by every browser Next supports, including ones that cannot decode WebP.
  return canvas.toDataURL("image/jpeg", 0.5);
}

/**
 * Compress a user-selected file into something worth storing.
 *
 * Throws with a message intended to be shown to the editor verbatim — these
 * are the only errors the upload UI surfaces, so they have to say what to do
 * rather than what went wrong internally.
 */
export async function compressImage(file: File): Promise<CompressedImage> {
  if (!file.type.startsWith("image/")) {
    throw new Error("That file is not an image.");
  }

  if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
    throw new Error("Use a JPEG, PNG, WebP or AVIF image.");
  }

  const source = await decode(file);
  const { width, height } = dimensionsOf(source);

  if (!width || !height) throw new Error("That image appears to be empty.");

  // Scale the LONG edge, so a portrait image is capped by its height and is
  // not left at 2048px tall after a width-only cap.
  const longEdge = Math.max(width, height);
  const scale = longEdge > MAX_EDGE ? MAX_EDGE / longEdge : 1;
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const type = canEncode("image/webp") ? "image/webp" : "image/jpeg";

  const canvas = resample(source, targetWidth, targetHeight);
  const { blob } = await encodeWithinBudget(canvas, type);
  const blurDataUrl = await makeBlurDataUrl(source, width / height);

  // Release the decoded bitmap now rather than waiting for GC. A handful of
  // uploads in one editing session is tens of megabytes of retained pixels.
  if (!(source instanceof HTMLImageElement)) source.close();

  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      "That image is still too large after compression. Try one with fewer fine details, or crop it first."
    );
  }

  return {
    blob,
    type,
    width: targetWidth,
    height: targetHeight,
    bytes: blob.size,
    originalBytes: file.size,
    blurDataUrl,
  };
}

/** "1.4 MB", "312 KB". For the before/after readout in the picker. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
