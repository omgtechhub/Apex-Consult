"use client";

/**
 * ServiceWorkerRegistrar
 * ----------------------
 * Registers `/sw.js` in production, and actively cleans up after service
 * workers in development. Renders nothing.
 *
 * WHY DEVELOPMENT IS TREATED AS A HAZARD AND NOT JUST "SKIPPED"
 *
 * Service workers and Cache Storage are scoped to an ORIGIN, not to a project.
 * Every local project on this machine is served from `http://localhost:3000`,
 * so a worker registered by one project keeps intercepting requests for
 * whichever project runs on that port next — including after the first
 * project's folder is deleted.
 *
 * That is not hypothetical here. A leftover worker from an unrelated project
 * on this port once served its cached JavaScript chunks to this site, and the
 * symptoms were nothing like the cause: a hydration mismatch where the server
 * HTML was correct and the client was wrong, a stack frame pointing into a
 * different project's `.next` folder, and a half-initialised module graph.
 * Two Next projects on one port both request `/_next/static/chunks/...`, the
 * names collide, and the wrong project's module is served for a correctly
 * named URL.
 *
 * So this component does three things in development:
 *   1. Never registers. Nothing below is worth that risk locally.
 *   2. Unregisters every worker on the origin — ours from a previous
 *      production build opened locally, or another project's.
 *   3. Warns, by name, about Cache Storage entries that do not belong to this
 *      project. It does not delete them: they are another project's data, and
 *      the warning tells the developer exactly what to do about it.
 *
 * `navigator.serviceWorker.getRegistrations()` returning `[]` does NOT mean
 * the origin is clean — a stale cache alone is enough to poison it, which is
 * why step 3 exists separately from step 2.
 */

import { useEffect } from "react";

/** Cache Storage keys this project is responsible for. Mirrors `public/sw.js`. */
const OWN_CACHE_PREFIX = "altivance-";

export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    if (process.env.NODE_ENV !== "production") {
      void (async () => {
        const registrations = await navigator.serviceWorker.getRegistrations();
        if (registrations.length) {
          await Promise.all(registrations.map((r) => r.unregister()));
          console.warn(
            `[pwa] Unregistered ${registrations.length} service worker(s) on this origin. ` +
              "Service workers are origin-scoped, so one left behind by another localhost " +
              "project will serve its code to this one. Hard-reload (Ctrl+Shift+R) to be sure."
          );
        }

        if (!("caches" in window)) return;

        const foreign = (await caches.keys()).filter((key) => !key.startsWith(OWN_CACHE_PREFIX));
        if (foreign.length) {
          console.warn(
            `[pwa] Cache Storage on this origin holds entries from another project: ` +
              `${foreign.join(", ")}. These can serve stale chunks to this site even with no ` +
              "service worker registered. Clear them with: " +
              "caches.keys().then(k => Promise.all(k.map(n => caches.delete(n)))) " +
              "then hard-reload."
          );
        }
      })();
      return;
    }

    /**
     * Registration waits for `load`.
     *
     * Registering during hydration makes the worker's install compete with the
     * page's own critical requests for bandwidth on exactly the connections
     * this feature is meant to help. The first visit is slightly slower with
     * no offline benefit; every visit after that gets both.
     */
    const register = () => {
      void navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((registration) => {
          /**
           * Adopt a new worker as soon as it is installed.
           *
           * Without this a deployed fix sits in the "waiting" state until
           * every tab of the site is closed — which for an installed PWA on a
           * phone can be weeks. Telling it to skip waiting, then reloading
           * once it takes control, means a redeploy reaches people.
           */
          registration.addEventListener("updatefound", () => {
            const installing = registration.installing;
            if (!installing) return;

            installing.addEventListener("statechange", () => {
              if (installing.state === "installed" && navigator.serviceWorker.controller) {
                installing.postMessage("SKIP_WAITING");
              }
            });
          });
        })
        .catch((error) => {
          // A failed registration must never break the page. The site works
          // without a service worker; it is an enhancement.
          console.error("[pwa] Service worker registration failed:", error);
        });
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });

    /**
     * Reload exactly once when a REPLACEMENT worker takes over, so the page is
     * not left running against assets the new worker no longer has.
     *
     * `hadController` is captured before registration and is the whole guard.
     * `controllerchange` also fires on a first-ever registration — the worker
     * calls `clients.claim()`, this page goes from uncontrolled to controlled
     * — and at that moment `navigator.serviceWorker.controller` is already
     * set, so testing it inside the handler proves nothing. Reloading there
     * would reload every single first-time visitor, mid-read, for no reason.
     */
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;

    const onControllerChange = () => {
      if (reloading || !hadController) return;
      reloading = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  return null;
}
