"use client";

// Read the site's static analyticsTags without a settings request. Only a
// production build may load vendors, subject to the site's privacy policy.
import { useEffect } from "react";
import { siteConfig } from "@/lib/site-config";
import measurementMode, { firstPartyOnly } from "@/lib/shipsite-measure-mode";
import { mayReport } from "@/lib/shipsite-events";

type ClarityFn = ((...args: unknown[]) => void) & { q?: unknown[] };
type GtagFn = (...args: unknown[]) => void;

// Every address below is a sanctioned analytics vendor host
// (scripts/csp-script-hosts.mjs is the single source of truth; the CSP
// allowlist and the QA self-containment gate both derive from it).
const GA4_SRC = "https://www.googletagmanager.com/gtag/js";
const GTM_SRC = "https://www.googletagmanager.com/gtm.js";
const CLARITY_SRC = "https://www.clarity.ms/tag/";
const CLOUDFLARE_BEACON_SRC = "https://static.cloudflareinsights.com/beacon.min.js";

// One script per address per document, ever: a repeat mount (StrictMode, a
// layout remount) must not duplicate a tag.
const appended = new Set<string>();

function appendScript(src: string, attrs: Record<string, string> = {}, initialize?: () => void): void {
  if (appended.has(src) || document.querySelector(`script[src="${src}"]`)) return;
  appended.add(src);
  // Guard the bootstrap as well as the script: a second config command can
  // produce another page view even when the script itself is already loaded.
  initialize?.();
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
  document.head.appendChild(script);
}

function watchConsent(load: (tags: NonNullable<typeof siteConfig.analyticsTags>) => void) {
  if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
  const tags = siteConfig.analyticsTags;
  if (!tags || firstPartyOnly || measurementMode === "none") return;

  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  const browser = window as typeof window & { doNotTrack?: string };
  const dnt = [nav.doNotTrack, nav.msDoNotTrack, browser.doNotTrack];
  if (nav.globalPrivacyControl === true || dnt.some(value => value === "1" || value === "yes")) return;

  if (mayReport()) load(tags);
  if (measurementMode !== "session") return;

  const onConsent = (event: Event) => {
    const granted = (event as CustomEvent<unknown>).detail === true;
    if (tags.ga4 && appended.has(`${GA4_SRC}?id=${encodeURIComponent(tags.ga4)}`)) {
      // Stop an already loaded GA destination on withdrawal without loading
      // another copy if the visitor subsequently grants consent again.
      const ga = window as typeof window & { [key: `ga-disable-${string}`]: boolean };
      ga[`ga-disable-${tags.ga4}`] = !granted;
    }
    if (granted) {
      // Let the measurement kit process the same consent event first.
      queueMicrotask(() => { if (mayReport()) load(tags); });
    }
  };
  window.addEventListener("shipsite:analytics-consent", onConsent);
  return () => window.removeEventListener("shipsite:analytics-consent", onConsent);
}

export function AnalyticsTags(): null {
  useEffect(() => watchConsent((tags) => {
    const win = window as typeof window & {
      dataLayer?: unknown[];
      gtag?: GtagFn;
      clarity?: ClarityFn;
    };

    const ga4 = tags.ga4;
    if (typeof ga4 === "string" && ga4) {
      appendScript(`${GA4_SRC}?id=${encodeURIComponent(ga4)}`, {}, () => {
        win.dataLayer = win.dataLayer || [];
        // Google's command queue expects an Arguments object, not an array.
        win.gtag = win.gtag || function () {
          win.dataLayer?.push(arguments);
        };
        if (measurementMode === "aggregate") {
          win.gtag("consent", "default", {
            analytics_storage: "denied",
            ad_storage: "denied",
            ad_user_data: "denied",
            ad_personalization: "denied",
          });
        }
        win.gtag("js", new Date());
        win.gtag("config", ga4);
      });
    }

    const clarity = tags.clarity;
    if (typeof clarity === "string" && clarity) {
      const bootstrap = ((...args: unknown[]) => {
        bootstrap.q = bootstrap.q || [];
        bootstrap.q.push(args);
      }) as ClarityFn;
      win.clarity = win.clarity || bootstrap;
      appendScript(`${CLARITY_SRC}${encodeURIComponent(clarity)}`);
    }

    const gtm = tags.gtm;
    if (typeof gtm === "string" && gtm) {
      appendScript(`${GTM_SRC}?id=${encodeURIComponent(gtm)}`, {}, () => {
        win.dataLayer = win.dataLayer || [];
        win.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      });
    }

    const cloudflare = tags.cloudflare;
    if (typeof cloudflare === "string" && cloudflare) {
      appendScript(CLOUDFLARE_BEACON_SRC, {
        "data-cf-beacon": JSON.stringify({ token: cloudflare }),
      });
    }

    const plausible = tags.plausible;
    if (plausible && typeof plausible.src === "string" && plausible.src) {
      try {
        const url = new URL(plausible.src);
        if (url.protocol === "https:") {
          const attrs: Record<string, string> = {};
          if (typeof plausible.domain === "string" && plausible.domain) {
            attrs["data-domain"] = plausible.domain;
          }
          appendScript(plausible.src, attrs);
        }
      } catch {
        // An invalid configured address contributes no script.
      }
    }
  }), []);

  return null;
}
