"use client";

/**
 * ThumbnailPicker
 * ===============
 * Chooses a blog post's cover image: upload a new one, or pick from the
 * curated photographs and previous uploads.
 *
 * This replaces a `<select>` of nine filenames whose help text read "Upload
 * support comes later" — an editor could not see what they were choosing, and
 * could not use their own artwork at all.
 *
 * THE VALUE IT PRODUCES
 * A single string in a hidden `coverImage` input, which is exactly what the
 * existing server actions already read and store. Either a library key
 * ("student-focus") or an uploaded path ("/api/media/<uuid>"); `resolveCover`
 * in `src/lib/blog.ts` understands both. Nothing about the save path changed.
 *
 * COMPRESSION HAPPENS BEFORE UPLOAD, ALWAYS
 * `compressImage` runs on the chosen file first — resize to 2048px, re-encode
 * as WebP, binary-search the quality. A 6 MB phone photograph becomes ~200 KB
 * before a byte leaves the browser. That is not only a bandwidth saving: a
 * Vercel function's request body is capped at 4.5 MB, so uploading originals
 * would simply fail for most real photographs. The saving is shown to the
 * editor, because an invisible optimisation is one nobody trusts.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  Check,
  ImageIcon,
  Loader2,
  Trash2,
  Upload,
  AlertCircle,
  Sparkles,
} from "lucide-react";
import { ACCEPTED_TYPES, compressImage, formatBytes } from "@/lib/image-compress";
import { cn } from "@/lib/utils";

/** The curated photographs in /public/images. Mirrors `imageBlur.ts`. */
const LIBRARY = [
  "student-focus",
  "graduates-joy",
  "peer-review",
  "graduates-group",
  "library-desks",
  "caps-sky",
  "reading-room",
  "study-group",
  "hero-library",
] as const;

type Upload = {
  id: string;
  url: string;
  filename: string;
  width: number;
  height: number;
  size: number;
  originalSize: number | null;
};

type Phase = "idle" | "compressing" | "uploading" | "done";

/** Resolve a stored value to something renderable in the preview. */
function previewSrc(value: string): string | null {
  if (!value) return null;
  if (value.startsWith("/api/media/")) return value;

  const key = value.replace(/^\/?images\//, "").replace(/\.(jpe?g|png|webp|avif)$/i, "");
  return (LIBRARY as readonly string[]).includes(key) ? `/images/${key}.jpg` : null;
}

export function ThumbnailPicker({ name = "coverImage", defaultValue = "" }: {
  name?: string;
  defaultValue?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  /**
   * Open on the tab that matches what is already selected, so editing a post
   * that has an uploaded cover does not look as though nothing is chosen.
   *
   * Decided in the initialiser rather than corrected by an effect: the effect
   * version renders the wrong tab, commits it, then immediately re-renders —
   * a visible flash of the stock grid and a cascading render the React lint
   * rules flag.
   */
  const [tab, setTab] = useState<"library" | "uploads">(() =>
    defaultValue.startsWith("/api/media/") ? "uploads" : "library"
  );
  const [uploads, setUploads] = useState<Upload[]>([]);
  /** Bumped after an upload to re-run the library fetch below. */
  const [refreshKey, setRefreshKey] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<{ before: number; after: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

  /**
   * Previously uploaded images, re-fetched whenever `refreshKey` changes.
   *
   * `cancelled` guards the late response: close the editor while this is in
   * flight and the `.then` would otherwise set state on an unmounted
   * component. A failure is swallowed deliberately — the stock-photo tab and
   * the uploader both still work, so an error banner over a secondary listing
   * would be noise.
   */
  useEffect(() => {
    let cancelled = false;

    fetch("/api/admin/media")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: Upload[] } | null) => {
        if (!cancelled && data) setUploads(data.items ?? []);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const handleFile = useCallback(
    async (file: File) => {
      setError(null);
      setSaving(null);

      try {
        setPhase("compressing");
        const compressed = await compressImage(file);

        setPhase("uploading");
        const form = new FormData();
        // Re-extension the name to match what compression actually produced,
        // so the admin library does not list a WebP called "photo.jpg".
        const base = file.name.replace(/\.[^.]+$/, "");
        const extension = compressed.type === "image/webp" ? "webp" : "jpg";
        form.append("file", compressed.blob, `${base}.${extension}`);
        form.append("width", String(compressed.width));
        form.append("height", String(compressed.height));
        form.append("originalSize", String(compressed.originalBytes));
        form.append("blurDataUrl", compressed.blurDataUrl);

        const res = await fetch("/api/admin/media", { method: "POST", body: form });
        const data = await res.json();

        // A resolved fetch is not a successful request — the same mistake the
        // public forms on this site were fixed for.
        if (!res.ok) throw new Error(data?.error || "The upload failed.");

        setValue(data.url);
        setSaving({ before: compressed.originalBytes, after: compressed.bytes });
        setTab("uploads");
        setPhase("done");
        setRefreshKey((key) => key + 1);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Something went wrong.");
        setPhase("idle");
      }
    },
    []
  );

  function onDrop(event: React.DragEvent) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  }

  const busy = phase === "compressing" || phase === "uploading";
  const src = previewSrc(value);

  return (
    <div className="space-y-4">
      {/* The only thing the form actually submits. */}
      <input type="hidden" name={name} value={value} />

      <p className="text-xs font-semibold text-ink-600">Cover image</p>

      {/* ── Current selection ─────────────────────────────────────────────── */}
      {src ? (
        <div className="relative overflow-hidden rounded-2xl border border-ink-200 bg-ink-100">
          <div className="relative aspect-[16/9]">
            <Image
              src={src}
              alt="Selected cover"
              fill
              sizes="400px"
              className="object-cover"
              // Uploads are already compressed and sized; the admin preview is
              // small and seen by two people. Re-optimising it would create a
              // cache entry per upload for no benefit.
              unoptimized={src.startsWith("/api/media/")}
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setValue("");
              setSaving(null);
            }}
            className="absolute right-2 top-2 flex items-center gap-1.5 rounded-lg bg-canvas/90 px-2.5 py-1.5 text-xs font-semibold text-ink-700 shadow-sm backdrop-blur transition-colors hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Remove
          </button>
        </div>
      ) : (
        <div className="flex aspect-[16/9] items-center justify-center rounded-2xl border border-dashed border-ink-300 bg-surface text-center">
          <span className="flex flex-col items-center gap-1.5 text-xs text-ink-500">
            <ImageIcon className="h-5 w-5 text-ink-400" aria-hidden="true" />
            No cover chosen
          </span>
        </div>
      )}

      {saving && saving.before > saving.after && (
        <p className="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            Compressed {formatBytes(saving.before)} → <strong>{formatBytes(saving.after)}</strong>{" "}
            ({Math.round((1 - saving.after / saving.before) * 100)}% smaller) with no visible
            quality loss.
          </span>
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      {/* ── Upload ────────────────────────────────────────────────────────── */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "rounded-2xl border border-dashed px-4 py-5 text-center transition-colors duration-200",
          dragging ? "border-brand-500 bg-brand-50" : "border-ink-300 bg-surface"
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_TYPES.join(",")}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            // Reset, so choosing the same file twice in a row still fires.
            e.target.value = "";
          }}
        />

        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-4 py-2 text-xs font-semibold text-on-brand shadow-layered-brand disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {phase === "compressing"
            ? "Compressing…"
            : phase === "uploading"
              ? "Uploading…"
              : "Upload an image"}
        </button>

        <p className="mt-2 text-[11px] leading-relaxed text-ink-500">
          Or drag one here. JPEG, PNG, WebP or AVIF — resized to 2048px and
          compressed automatically before upload.
        </p>

        {/* Announced for screen-reader users, who get no visual cue that a
            multi-second compression is under way. */}
        <span aria-live="polite" className="sr-only">
          {phase === "compressing"
            ? "Compressing image"
            : phase === "uploading"
              ? "Uploading image"
              : phase === "done"
                ? "Image uploaded"
                : ""}
        </span>
      </div>

      {/* ── Choose an existing image ──────────────────────────────────────── */}
      <div>
        <div className="mb-2 flex gap-1 rounded-xl bg-ink-100 p-1" role="group" aria-label="Image source">
          {(
            [
              ["library", "Stock photos"],
              ["uploads", `Uploads${uploads.length ? ` (${uploads.length})` : ""}`],
            ] as const
          ).map(([key, labelText]) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                "flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors duration-200",
                tab === key
                  ? "bg-surface text-ink-950 shadow-sm"
                  : "text-ink-600 hover:text-ink-950"
              )}
            >
              {labelText}
            </button>
          ))}
        </div>

        <div className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto rounded-xl p-0.5">
          {tab === "library"
            ? LIBRARY.map((key) => (
                <ThumbButton
                  key={key}
                  src={`/images/${key}.jpg`}
                  label={key.replace(/-/g, " ")}
                  selected={value === key}
                  onSelect={() => {
                    setValue(key);
                    setSaving(null);
                  }}
                />
              ))
            : uploads.length > 0
              ? uploads.map((item) => (
                  <ThumbButton
                    key={item.id}
                    src={item.url}
                    label={item.filename}
                    sublabel={formatBytes(item.size)}
                    unoptimized
                    selected={value === item.url}
                    onSelect={() => {
                      setValue(item.url);
                      setSaving(null);
                    }}
                  />
                ))
              : (
                  <p className="col-span-3 py-6 text-center text-xs text-ink-500">
                    Nothing uploaded yet.
                  </p>
                )}
        </div>
      </div>
    </div>
  );
}

function ThumbButton({
  src,
  label,
  sublabel,
  selected,
  unoptimized,
  onSelect,
}: {
  src: string;
  label: string;
  sublabel?: string;
  selected: boolean;
  unoptimized?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      title={sublabel ? `${label} — ${sublabel}` : label}
      className={cn(
        "group relative aspect-[4/3] overflow-hidden rounded-lg border-2 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2",
        selected ? "border-brand-500" : "border-transparent hover:border-ink-300"
      )}
    >
      <Image
        src={src}
        alt={label}
        fill
        sizes="120px"
        unoptimized={unoptimized}
        className="object-cover"
      />
      {selected && (
        <span className="absolute inset-0 grid place-items-center bg-brand-500/35">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-500 text-on-brand">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </span>
      )}
    </button>
  );
}
