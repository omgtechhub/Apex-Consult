import type { Metadata, Viewport } from "next";
import { Lora, Roboto } from "next/font/google";
import "./globals.css";
import { Navigation } from "@/components/layout/Navigation";
import { Footer } from "@/components/layout/Footer";
import { WhatsAppFloat } from "@/components/ui/WhatsAppFloat";
import { AffiliateFloat } from "@/components/affiliate/AffiliateFloat";
import { SmoothScrollProvider } from "@/components/motion/SmoothScrollProvider";
import { ScrollProgress } from "@/components/motion/ScrollProgress";
import { ServiceWorkerRegistrar } from "@/components/pwa/ServiceWorkerRegistrar";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import {
  SITE_URL,
  SITE_NAME,
  SITE_DESCRIPTION,
  CONTACT_PHONE,
  CONTACT_WHATSAPP,
  absoluteUrl,
} from "@/lib/seo";

/**
 * Lora + Roboto — the pairing used by the reference design this brand follows.
 * Lora carries the display type, Roboto the body copy.
 *
 * ROBOTO IS REQUESTED AS A VARIABLE FONT ON PURPOSE — do not add `weight`.
 *
 * Roboto v51 carries a `wdth` axis alongside `wght`, and Google serves a
 * *pinned* weight of a multi-axis variable font from its instancing endpoint
 * rather than as a plain file:
 *
 *   weight: ["400","500","700"]  ->  gstatic.com/l/font?kit=…&skey=…&v=v51
 *   no weight (100..900)         ->  gstatic.com/s/roboto/v51/….woff2
 *
 * Turbopack cannot resolve the first form: the font URL carries its own query
 * string, and the resolver rejects it with "next/font/google queries have
 * exactly one entry" — 27 of them, one per @font-face, which failed every
 * production build. `next dev` kept working off a warm font cache, so the only
 * visible symptom was that the site could no longer be built or shared.
 *
 * It is also the better request: one variable file covering 100–900 replaces
 * three separate static downloads.
 *
 * Lora keeps its explicit weights — Google still serves those from `/s/` as
 * static instances, which Turbopack resolves. `font-light` and `font-extrabold`
 * appear nowhere in the codebase, so 300 and 800 are omitted. Lora tops out at
 * 700, while `font-black` (900) is used on 64 headings; a 900 request would ask
 * for a static instance that does not exist, so the clamp to 700 is deliberate
 * rather than a smeared faux-bold.
 *
 * `Inter` used to be loaded as `--font-sans` and was never referenced again —
 * not by globals.css, not by a `font-sans` utility, nowhere. It cost a whole
 * extra family on every page load for nothing, so it is gone.
 */
const lora = Lora({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

const roboto = Roboto({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // `"./"`, NOT `"/"`. Next resolves a relative canonical against the CURRENT
  // PATHNAME, so `"/"` resolves to the site root on every page and is then
  // inherited by every page that does not set its own `alternates` — which was
  // all of them bar `scholarships/[slug]`. The live site was telling Google
  // that /pricing, /services, /about, /contact and the rest were all duplicates
  // of the homepage, which is how real pages get dropped from the index.
  // `"./"` resolves to each page's own URL, which is what a canonical is for.
  // Confirmed against Next's own metadata e2e fixture for this exact case.
  alternates: { canonical: "./" },
  title: {
    default: "Altivance Academic Consultancy | Where Academic Excellence Meets Results",
    template: "%s | Altivance Academic Consultancy",
  },
  description:
    "Nigeria's premier academic consultancy. Expert project writing, editing, proofreading, research assistance, study abroad guidance, and more. Transform your academic journey today.",
  keywords: [
    "academic consultancy",
    "project writing",
    "thesis editing",
    "proofreading",
    "research assistance",
    "study abroad",
    "SPSS analysis",
    "assignment help",
    "scholarship guidance",
    "admission guidance",
    "Nigeria academic consultant",
  ],
  authors: [{ name: "Altivance Academic Consultancy" }],
  creator: "Altivance Academic Consultancy",
  publisher: "Altivance Academic Consultancy",
  openGraph: {
    type: "website",
    locale: "en_US",
    // Relative, for the same reason as `alternates.canonical` above: an
    // absolute SITE_URL here made every subpage's og:url claim to be the
    // homepage, so a shared /pricing link would be attributed to `/`.
    url: "./",
    siteName: "Altivance Academic Consultancy",
    // NO `title` or `description` HERE — DELIBERATE. Next inherits every
    // `openGraph` field into any page that does not declare its own
    // `openGraph`, and that inheritance is verbatim: it does NOT re-derive the
    // title from the page. Hardcoding them here therefore gave /about,
    // /pricing, /contact, /faq and the rest the HOMEPAGE's og:title and
    // og:description, so every link shared to WhatsApp, Facebook or LinkedIn
    // previewed as the homepage whichever page was actually sent.
    // Omitted, Next falls back to each page's own resolved `title` (template
    // applied) and `description`. Verified in build output across every page.
    // `siteName`, `type`, `locale`, `url` and the og:image stay — those are
    // genuinely site-wide, so inheriting them verbatim is correct.
  },
  twitter: {
    card: "summary_large_image",
    // No `title`/`description` here either, for the reason given above.
    creator: "@altivanceacademic",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },

  /**
   * iOS install metadata.
   * --------------------------------------------------------------------------
   * `src/app/manifest.ts` covers Android and desktop, and Next emits the
   * `<link rel="manifest">` for it from the file convention — there is no tag
   * for it here, deliberately, so the URL cannot drift.
   *
   * Safari on iOS still ignores most of the manifest and reads these legacy
   * `apple-mobile-web-app-*` meta tags instead. Without them an "Add to Home
   * Screen" install on an iPhone opens in a normal Safari tab with the address
   * bar visible, which is the one thing installing was meant to remove.
   *
   * `statusBarStyle: "default"` rather than `black-translucent`: translucent
   * makes the web content run *under* the status bar, and this site's fixed
   * header is not laid out for that — the nav would sit beneath the clock.
   */
  appleWebApp: {
    capable: true,
    title: "Altivance",
    statusBarStyle: "default",
  },
  applicationName: SITE_NAME,
  formatDetection: {
    // Stops iOS auto-linkifying strings in article prose that merely look like
    // a phone number, a date or an address — "2,800 hours", "28 days",
    // "+234-708…" inside a sentence — into blue text that opens the dialler or
    // the calendar. The site's real `tel:` links are explicit anchors and are
    // unaffected by this; only Safari's guessing is turned off.
    telephone: false,
    date: false,
    address: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${lora.variable} ${roboto.variable}`}
      /*
        The bootstrap script below adds `.dark` to this element while the
        browser is still parsing <head> — before React hydrates. That is the
        documented Next.js way to avoid a theme flash, and it necessarily means
        the client's className differs from the server's. `suppressHydrationWarning`
        tells React that difference is intentional *for this element only*; it
        does not extend to children, so a genuine mismatch anywhere else in the
        tree is still reported.
      */
      suppressHydrationWarning
    >
      <head>
        {/*
          Theme bootstrap. Must run before first paint and therefore cannot be
          a React effect — by the time an effect fires the browser has already
          painted, and a dark-mode user would see a white flash on every single
          navigation. `beforeInteractive` is not enough either; this has to be
          synchronous and inline in <head>.

          No longer flags `theme-ready`: the colour transition it used to gate
          is now applied only while a switch is actually in flight (see
          `.theme-transition` in globals.css and ThemeToggle). Leaving a live
          transition on every element for the whole session was costing a ~2.8x
          style-recalculation penalty on every frame.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var s=localStorage.getItem('theme');var d=s?s==='dark':window.matchMedia('(prefers-color-scheme: dark)').matches;if(d)document.documentElement.classList.add('dark');}catch(e){}})();`,
          }}
        />

        {/* Icons are no longer declared by hand. `src/app/icon.png` and
            `src/app/apple-icon.png` are picked up by Next's file conventions,
            which emit correctly-sized, content-hashed <link> tags. The previous
            manual tags pointed at /favicon.ico and /apple-touch-icon.png —
            neither file existed, so both 404'd on every page load. */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "EducationalOrganization",
              name: SITE_NAME,
              alternateName: "Altivance Academic",
              url: SITE_URL,
              logo: absoluteUrl("/logo.png"),
              description: SITE_DESCRIPTION,
              foundingDate: "2017",

              areaServed: { "@type": "Country", name: "Nigeria" },

              knowsLanguage: "en",

              address: {
                "@type": "PostalAddress",
                addressCountry: "NG",
              },
              contactPoint: {
                "@type": "ContactPoint",
                telephone: CONTACT_PHONE,
                contactType: "customer service",
                availableLanguage: "English",
              },
              sameAs: [CONTACT_WHATSAPP],
            }),
          }}
        />
      </head>
      <body className="bg-canvas text-ink-950 antialiased">
        {/*
          Failsafe for scroll-reveal content.

          Framer Motion serialises each reveal's `initial` state into the SSR
          HTML as an inline `opacity: 0`, which means every animated element
          depends on JavaScript to ever become visible. With JS disabled — or
          blocked by a proxy, or broken on an old browser — the page renders
          blank.

          `<noscript>` covers the JS-disabled case declaratively and costs
          nothing when scripts do run. `!important` is required: it has to beat
          the inline styles Framer wrote.
        */}
        <noscript>
          <style
            dangerouslySetInnerHTML={{
              __html: `
                [style*="opacity:0"],
                [style*="opacity: 0"] {
                  opacity: 1 !important;
                  transform: none !important;
                  filter: none !important;
                  clip-path: none !important;
                }
              `,
            }}
          />
        </noscript>

        {/* Keyboard users land here first; the fixed header would otherwise
            swallow several tab stops before any page content. */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-xl focus:bg-surface focus:px-5 focus:py-3 focus:text-sm focus:font-semibold focus:text-ink-950 focus:shadow-layered focus:outline-none focus:ring-2 focus:ring-brand-500"
        >
          Skip to content
        </a>

        {/* SmoothScrollProvider owns the rAF scroll loop and publishes scroll
            velocity/progress as MotionValues. It must wrap everything that
            reads scroll state — including the header and the progress bar. */}
        <SmoothScrollProvider>
          <ScrollProgress />
          <Navigation />
          <main id="main">{children}</main>
          <Footer />
          {/* Bottom-right at z-50. */}
          <WhatsAppFloat />
          {/* Bottom-left at z-40, and only after the visitor has read a
              little. The two floats deliberately take opposite corners and
              different layers — see the note in AffiliateFloat. */}
          <AffiliateFloat />

          {/* PWA. The registrar renders nothing and only registers in
              production; the prompt sits at z-[55] and is positioned to clear
              both floats above rather than cover them. Both are mounted here
              rather than in a page so an install can be offered from anywhere
              on the site — and both are inside the provider only because
              everything else is; neither reads scroll state. */}
          <ServiceWorkerRegistrar />
          <InstallPrompt />
        </SmoothScrollProvider>
      </body>
    </html>
  );
}
