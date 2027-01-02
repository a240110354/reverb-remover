"use client";

// Public IDs come from the static export, independently of the event API.
// Only the site's production host may bootstrap external measurement.
import { useEffect } from "react";
import { siteConfig } from "@/lib/site-config";
import { automated, mayReport } from "@/lib/shipsite-events";
import measurementMode, { firstPartyOnly } from "@/lib/shipsite-measure-mode";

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
let initialized = false;

function hasScript(src: string): boolean {
  return appended.has(src) || !!document.querySelector(`script[src="${src}"]`);
}

function appendScript(src: string, attrs: Record<string, string> = {}): void {
  if (hasScript(src)) return;
  appended.add(src);
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
  document.head.appendChild(script);
}

export function AnalyticsTags(): null {
  function syncTags(): void {
    const buildEnv = process.env.NEXT_PUBLIC_BUILD_ENV;
    if (window.location.hostname !== "reverbremover.online" || window.location.port ||
        (buildEnv && buildEnv !== "production") || firstPartyOnly || automated()) return;
    const tags = siteConfig.analyticsTags;
    if (!tags) return;
    const allowed = mayReport();
    if (measurementMode === "session" && tags.ga4) {
      Reflect.set(window, `ga-disable-${tags.ga4}`, !allowed);
    }
    if (!allowed || initialized) return;
    initialized = true;

    const win = window as typeof window & {
      dataLayer?: unknown[];
      gtag?: GtagFn;
      clarity?: ClarityFn;
    };

    const ga4 = tags.ga4;
    if (typeof ga4 === "string" && ga4) {
      const src = `${GA4_SRC}?id=${encodeURIComponent(ga4)}`;
      const configured = win.dataLayer?.some(entry => {
        const command = entry as ArrayLike<unknown> | null;
        return command?.[0] === "config" && command[1] === ga4;
      });
      if (!hasScript(src)) {
        win.dataLayer ||= [];
        // Google's queue consumes the bootstrap's arguments object.
        win.gtag ||= function () { win.dataLayer?.push(arguments); };
        if (!configured) {
          if (measurementMode === "aggregate") {
            win.gtag("consent", "default", {
              analytics_storage: "denied", ad_storage: "denied",
              ad_user_data: "denied", ad_personalization: "denied",
            });
          }
          win.gtag("js", new Date());
          // The loader owns GA4's single automatic view. Do not hand it the
          // visitor's query, fragment, referrer URL or a build marker.
          const path = siteConfig.routes.find(route => route.path === window.location.pathname)?.path ?? "/";
          win.gtag("config", ga4, {
            page_location: window.location.origin + path,
            page_referrer: "",
            allow_google_signals: false,
            allow_ad_personalization_signals: false,
          });
        }
        appendScript(src);
      }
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
      const src = `${GTM_SRC}?id=${encodeURIComponent(gtm)}`;
      if (!hasScript(src)) {
        win.dataLayer = win.dataLayer || [];
        win.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
        appendScript(src);
      }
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

  useEffect(() => {
    syncTags();
    if (measurementMode !== "session") return;
    window.addEventListener("shipsite:analytics-consent", syncTags);
    window.addEventListener("shipsite:measurement-change", syncTags);
    return () => {
      window.removeEventListener("shipsite:analytics-consent", syncTags);
      window.removeEventListener("shipsite:measurement-change", syncTags);
    };
  }, []);

  return null;
}
