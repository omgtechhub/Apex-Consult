import type { MetadataRoute } from "next";
import { SITE_DESCRIPTION, SITE_SHORT_NAME } from "@/lib/seo";

/**
 * Web app manifest, served at /manifest.webmanifest.
 * ----------------------------------------------------------------------------
 * A file convention, so Next emits the `<link rel="manifest">` itself — no tag
 * is added by hand in `layout.tsx`, and the URL can never drift out of step
 * with this file.
 *
 * WHY `theme_color` IS BRAND RED WHILE THE SITE'S `<meta name="theme-color">`
 * IS NOT
 *
 * They do different jobs, and making them agree would be the mistake:
 *
 *   - `viewport.themeColor` in `layout.tsx` tints the browser's own address
 *     bar while someone is visiting the website. It stays white/near-black so
 *     the browser chrome recedes and the page is what you look at.
 *   - `theme_color` here tints the INSTALLED app — its title bar, its entry in
 *     the task switcher, and the splash screen shown while it boots. There is
 *     no website chrome to blend with there, and an installed app that opens
 *     in brand red is unmistakably Altivance from the app switcher onward.
 *
 * `background_color` must be the page's own background (white), not the brand:
 * it fills the splash screen before the first paint, so any other value
 * produces a visible colour flash as the app hands over to the document.
 *
 * ICONS come from `scripts/pwa/make-icons.mjs`. The `maskable` entry is
 * separate from the `any` entries on purpose — declaring one icon as
 * `"any maskable"` tells Android it may crop artwork that has no safe-zone
 * padding, which crops the logo.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // Explicit `id` so the install identity is stable even if `start_url`
    // ever changes. Without it the browser derives the id from `start_url`,
    // and changing that URL later would register as a different app —
    // existing installs would stop receiving updates.
    id: "/",
    name: "Altivance Academic Consultancy",
    short_name: SITE_SHORT_NAME,
    description: SITE_DESCRIPTION,
    start_url: "/",
    scope: "/",
    display: "standalone",
    // Honoured by browsers that support it; the rest ignore it and fall back
    // to `display`. Lets the app use the full window on desktop while still
    // degrading to a normal standalone window.
    display_override: ["standalone", "minimal-ui"],
    background_color: "#ffffff",
    theme_color: "#630303",
    lang: "en",
    dir: "ltr",
    categories: ["education", "productivity", "books"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    /**
     * Long-press shortcuts on the installed icon.
     *
     * Four, because Android surfaces at most four and silently drops the rest.
     * Ordered by what someone who installed this app actually came back for:
     * booking first, then the two content surfaces that update, then pricing.
     */
    shortcuts: [
      {
        name: "Book a consultation",
        short_name: "Book",
        description: "Schedule a free consultation with a consultant",
        url: "/book",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Scholarships",
        short_name: "Scholarships",
        description: "Open scholarship opportunities",
        url: "/scholarships",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Blog",
        short_name: "Blog",
        description: "Academic insights and guides",
        url: "/blog",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Pricing",
        short_name: "Pricing",
        description: "Service pricing",
        url: "/pricing",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
    ],
  };
}
