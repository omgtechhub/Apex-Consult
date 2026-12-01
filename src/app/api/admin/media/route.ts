import { NextRequest, NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { db } from "@/db";
import { media, activityLog } from "@/db/schema";
import { can, getStaffUser } from "@/lib/auth";
import { MEDIA_SETUP_MESSAGE, isMissingMediaTable } from "@/lib/media";

/**
 * Thumbnail upload and library listing, for /admin/posts.
 * ----------------------------------------------------------------------------
 * STAFF ONLY. An open image-upload endpoint is free hosting for whoever finds
 * it, so every request here is authenticated and capability-checked before
 * anything is read from the body.
 *
 * EVERYTHING THE CLIENT SENDS IS RE-VALIDATED HERE
 *
 * `src/lib/image-compress.ts` caps size, dimensions and format before upload,
 * and none of that counts as a control: it runs in the browser, and anyone who
 * can sign in can also send whatever they like straight to this URL. So the
 * checks below are deliberately a repeat of the client's, not a complement to
 * them.
 *
 * The important one is the magic-byte check. `file.type` is a string the
 * client chooses — it is trivially set to "image/webp" on a file that is not
 * an image at all. Reading the actual container signature is what stops this
 * table becoming a way to host arbitrary bytes behind a URL this site serves.
 */

/** Hard ceiling. Mirrors MAX_UPLOAD_BYTES in src/lib/image-compress.ts. */
const MAX_BYTES = 1024 * 1024;

/** Mirrors MAX_EDGE, with headroom so a rounding difference is not a rejection. */
const MAX_EDGE = 2200;

const ALLOWED = new Set(["image/webp", "image/jpeg", "image/png"]);

/**
 * Identify a container from its leading bytes.
 *
 * Returns the type the FILE claims to be by its own structure, which is then
 * compared with the declared one. Deliberately a short list: these are the
 * three formats `compressImage` can emit.
 */
function sniff(bytes: Uint8Array): string | null {
  // WebP: "RIFF" .... "WEBP"
  if (
    bytes.length > 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  // JPEG: FF D8 FF
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length > 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  return null;
}

/** Trim a filename to something safe to store and show. Never used as a path. */
function cleanFilename(name: string): string {
  return (
    name
      .replace(/[\\/]/g, "-")
      .replace(/[^\w.\- ]/g, "")
      .trim()
      .slice(0, 200) || "upload"
  );
}

function parseDimension(value: FormDataEntryValue | null): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= MAX_EDGE ? n : null;
}

export async function POST(request: NextRequest) {
  const actor = await getStaffUser();
  if (!can(actor, "manage-posts")) {
    return NextResponse.json({ error: "Not permitted" }, { status: 403 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Could not read the upload." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file was received." }, { status: 400 });
  }

  if (file.size === 0) {
    return NextResponse.json({ error: "That file is empty." }, { status: 400 });
  }

  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: "That image is too large. It should be compressed before upload." },
      { status: 413 }
    );
  }

  if (!ALLOWED.has(file.type)) {
    return NextResponse.json({ error: "Unsupported image format." }, { status: 415 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  // The check that actually matters — see the header note.
  const sniffed = sniff(buffer);
  if (!sniffed || sniffed !== file.type) {
    return NextResponse.json(
      { error: "That file is not the image format it claims to be." },
      { status: 415 }
    );
  }

  const width = parseDimension(form.get("width"));
  const height = parseDimension(form.get("height"));
  if (!width || !height) {
    return NextResponse.json({ error: "Image dimensions were missing or invalid." }, { status: 400 });
  }

  const originalSizeRaw = Number(form.get("originalSize"));
  const originalSize =
    Number.isFinite(originalSizeRaw) && originalSizeRaw > 0 ? Math.round(originalSizeRaw) : null;

  /**
   * The blur placeholder is a data URL the client generated, so it is bounded
   * and prefix-checked before storage. It ends up in a `blurDataURL` attribute
   * rendered into HTML by `next/image`; an unchecked string there would be an
   * injection point, and an unbounded one would bloat every page that shows
   * the thumbnail.
   */
  const blurRaw = String(form.get("blurDataUrl") || "");
  const blurDataUrl =
    blurRaw.startsWith("data:image/jpeg;base64,") && blurRaw.length <= 4000 ? blurRaw : null;

  let id: string;
  try {
    const inserted = await db
      .insert(media)
      .values({
        filename: cleanFilename(file.name),
        mimeType: file.type,
        width,
        height,
        size: buffer.byteLength,
        originalSize,
        blurDataUrl,
        data: buffer,
        uploadedBy: actor!.id,
      })
      .returning({ id: media.id });
    id = inserted[0].id;
  } catch (error) {
    // Deploying this code and running the migration are two separate steps.
    // Between them, say which one is missing instead of returning a bare 500.
    if (isMissingMediaTable(error)) {
      return NextResponse.json({ error: MEDIA_SETUP_MESSAGE }, { status: 503 });
    }
    throw error;
  }

  await db.insert(activityLog).values({
    userId: actor!.id,
    action: "uploaded media",
    entityType: "media",
    entityId: id,
    detail: `${cleanFilename(file.name)} — ${Math.round(buffer.byteLength / 1024)} KB`,
  });

  return NextResponse.json({
    id,
    // The ONLY identifier the rest of the app stores or knows about. If these
    // bytes ever move to object storage, this is the single thing that changes.
    url: `/api/media/${id}`,
    width,
    height,
    size: buffer.byteLength,
    blurDataUrl,
  });
}

/**
 * The library listing for the picker's "Uploads" tab.
 *
 * Selects every column EXCEPT `data`. Listing twenty thumbnails would
 * otherwise pull several megabytes of image bytes out of Postgres and through
 * a JSON response to render a grid of 120px previews.
 */
export async function GET() {
  const actor = await getStaffUser();
  if (!can(actor, "manage-posts")) {
    return NextResponse.json({ error: "Not permitted" }, { status: 403 });
  }

  try {
    const rows = await db
      .select({
        id: media.id,
        filename: media.filename,
        width: media.width,
        height: media.height,
        size: media.size,
        originalSize: media.originalSize,
        blurDataUrl: media.blurDataUrl,
        createdAt: media.createdAt,
      })
      .from(media)
      .orderBy(desc(media.createdAt))
      .limit(60);

    return NextResponse.json({
      items: rows.map((row) => ({ ...row, url: `/api/media/${row.id}` })),
    });
  } catch (error) {
    // Before the migration runs, an empty library is the honest answer for a
    // listing — the uploader itself reports the setup problem properly.
    if (isMissingMediaTable(error)) {
      return NextResponse.json({ items: [], setupRequired: true });
    }
    throw error;
  }
}
