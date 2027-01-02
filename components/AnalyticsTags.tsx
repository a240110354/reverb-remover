"use client";

// The owner's public tags come from the static site configuration. Neither
// their bootstrap nor their consent checks depend on the event API or D1.
import { useLayoutEffect } from "react";
import { siteConfig } from "@/lib/site-config";
import { mayReport } from "@/lib/shipsite-events";
import measurementMode, { firstPartyOnly } from "@/lib/shipsite-measure-mode";

type ClarityFn = ((...args: unknown[]) => void) & { q?: unknown[] };
type GtagFn = (...args: unknown[]) => void;
type AnalyticsConfig = NonNullable<typeof siteConfig.analyticsTags>;

// The configured site URL can point to a preview even in a production build.
// Authorize only the site's actual HTTPS production origin.
const PRODUCTION_ORIGIN = "https://reverb-remover.a240110354.workers.dev";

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

function appendScript(src: string, attrs: Record<string, string> = {}): void {
  if (appended.has(src) || document.querySelector(`script[src="${src}"]`)) return;
  appended.add(src);
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
  document.head.appendChild(script);
}

function hasGoogleLoader(base: string, id: string): boolean {
  if (appended.has(`${base}?id=${encodeURIComponent(id)}`)) return true;
  return Array.from(document.scripts).some(({ src }) =>
    src.startsWith(`${base}?`) && new URL(src).searchParams.get("id") === id
  );
}

function privacyOptOut(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  const win = window as Window & { doNotTrack?: string };
  return nav.globalPrivacyControl === true ||
    [nav.doNotTrack, nav.msDoNotTrack, win.doNotTrack].some(value => value === "1" || value === "yes");
}

function loadTags(tags: AnalyticsConfig): void {
  const win = window as typeof window & {
    dataLayer?: unknown[];
    gtag?: GtagFn;
    clarity?: ClarityFn;
  };

  const ga4 = tags.ga4;
  if (typeof ga4 === "string" && ga4 && !hasGoogleLoader(GA4_SRC, ga4)) {
    win.dataLayer = win.dataLayer || [];
    const configured = win.dataLayer.some(entry => {
      const command = entry as ArrayLike<unknown> | null;
      return command?.[0] === "config" && command[1] === ga4;
    });
    // Google's command queue expects the arguments object, not a plain array.
    const gtag: GtagFn = function () {
      win.dataLayer?.push(arguments);
    };
    win.gtag = win.gtag || gtag;
    if (!configured) {
      if (measurementMode === "aggregate") {
        win.gtag("consent", "default", {
          analytics_storage: "denied",
          ad_storage: "denied",
          ad_user_data: "denied",
          ad_personalization: "denied",
        });
      }
      win.gtag("js", new Date());
      // SiteEvents owns page_view, including the first page and navigation.
      win.gtag("config", ga4, { send_page_view: false });
    }
    appendScript(`${GA4_SRC}?id=${encodeURIComponent(ga4)}`);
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
  if (typeof gtm === "string" && gtm && !hasGoogleLoader(GTM_SRC, gtm)) {
    win.dataLayer = win.dataLayer || [];
    win.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
    appendScript(`${GTM_SRC}?id=${encodeURIComponent(gtm)}`);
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
}

export function AnalyticsTags(): null {
  // Initialize the vendor queue before SiteEvents' passive page_view effect.
  useLayoutEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production" || window.location.origin !== PRODUCTION_ORIGIN) return;
    if (firstPartyOnly || measurementMode === "none") return;
    const tags = siteConfig.analyticsTags;
    if (!tags) return;

    const syncConsent = (event?: Event) => {
      const allowed = (!event || (event as CustomEvent<unknown>).detail === true) &&
        !privacyOptOut() && mayReport();
      // Only manage the disable flag for a GA loader installed here.
      if (tags.ga4 && appended.has(`${GA4_SRC}?id=${encodeURIComponent(tags.ga4)}`)) {
        Reflect.set(window, `ga-disable-${tags.ga4}`, !allowed);
      }
      if (allowed) loadTags(tags);
    };

    syncConsent();
    window.addEventListener("shipsite:analytics-consent", syncConsent);
    return () => window.removeEventListener("shipsite:analytics-consent", syncConsent);
  }, []);

  return null;
}
