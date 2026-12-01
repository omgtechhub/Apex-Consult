import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { media } from "@/db/schema";
import { isMissingMediaTable } from "@/lib/media";

/**
 * Serves an uploaded thumbnail.
 * ----------------------------------------------------------------------------
 * PUBLIC, deliberately. These are blog cover images; the article they belong
 * to is public, so the picture on it has to be too. Nothing private is ever
 * written to this table — see the note on `media` in src/db/schema.ts.
 *
 * CACHING IS THE WHOLE DESIGN
 *
 * Without it, every thumbnail on the blog index would be a database read on
 * every page view. Three things prevent that:
 *
 *   `immutable` — the row is never updated in place. Replacing a post's cover
 *   inserts a new row with a new id, so a given URL's bytes can never change
 *   and the browser is free to never revalidate.
 *
 *   `s-maxage=31536000` — Vercel's CDN holds it at the edge, so a repeat
 *   request does not reach a function at all, let alone Postgres.
 *
 *   `ETag` + 304 — covers the case where a cache does revalidate anyway, so
 *   the image bytes are not re-sent.
 *
 * In practice this means one database read per image per deployment region.
 */

/** A year, the maximum any cache meaningfully honours. */
const ONE_YEAR = 31_536_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // Shape-check before touching the database. Postgres raises a type error on
  // a malformed uuid, which would surface as a 500 for what is really a 404.
  if (!UUID.test(id)) {
    return new NextResponse("Not found", { status: 404 });
  }

  let row;
  try {
    row = (
      await db
        .select({
          data: media.data,
          mimeType: media.mimeType,
          size: media.size,
        })
        .from(media)
        .where(eq(media.id, id))
        .limit(1)
    )[0];
  } catch (error) {
    // No table means no such image, which is a 404 and not a server fault.
    // This path is public, so it must not leak a stack trace either way.
    if (isMissingMediaTable(error)) {
      return new NextResponse("Not found", { status: 404 });
    }
    throw error;
  }

  if (!row) {
    return new NextResponse("Not found", { status: 404 });
  }

  // The id already identifies immutable bytes, so it IS the entity tag. No
  // hashing needed, and no risk of two different images sharing one.
  const etag = `"${id}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: { ETag: etag, "Cache-Control": `public, max-age=${ONE_YEAR}, immutable` },
    });
  }

  // `Buffer` is a `Uint8Array`; the copy into a fresh one gives the Response a
  // plain ArrayBuffer-backed body rather than a view into pg's pooled memory.
  const body = new Uint8Array(row.data);

  return new NextResponse(body, {
    headers: {
      "Content-Type": row.mimeType,
      "Content-Length": String(body.byteLength),
      "Cache-Control": `public, max-age=${ONE_YEAR}, s-maxage=${ONE_YEAR}, immutable`,
      ETag: etag,
      // These are images rendered in <img>, never documents. Both headers are
      // cheap insurance against a stored file being interpreted as anything
      // else by a browser that guesses.
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
