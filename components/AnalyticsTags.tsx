"use client";

// The owner's analytics tags (lib/site-config.json → analyticsTags, kept
// current by Shipsite), mounted once in the rendered body. It renders nothing:
// on the production build its effect appends each configured tag to
// document.head with the vendor's ordinary bootstrap written as code, never as
// script text. Preview and local builds mount nothing, so reporting stays
// isolated from QA and development traffic.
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

function appendScript(src: string, attrs: Record<string, string> = {}, bootstrap?: () => void): void {
  if (appended.has(src) || document.querySelector(`script[src="${src}"]`)) return;
  appended.add(src);
  // Guard queued vendor commands as well as the script itself on remount.
  bootstrap?.();
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
  document.head.appendChild(script);
}

function bindTags(tags: NonNullable<typeof siteConfig.analyticsTags>) {
  const win = window as typeof window & {
    dataLayer?: unknown[];
    gtag?: GtagFn;
    clarity?: ClarityFn;
    doNotTrack?: string;
    [key: `ga-disable-${string}`]: boolean | undefined;
  };
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  const ga4 = tags.ga4;
  const ga4Src = typeof ga4 === "string" && ga4 ? `${GA4_SRC}?id=${encodeURIComponent(ga4)}` : null;

  const sync = (event?: Event) => {
    const optedOut = nav.globalPrivacyControl === true ||
      [nav.doNotTrack, nav.msDoNotTrack, win.doNotTrack].some(value => value === "1" || value === "yes");
    const allowed = !optedOut && (!event || (event as CustomEvent).detail === true) && mayReport();
    // Withdrawal must also stop the already-loaded GA destination.
    if (measurementMode === "session" && ga4Src && appended.has(ga4Src)) {
      win[`ga-disable-${ga4}`] = !allowed;
    }
    if (!allowed) return;

    if (ga4Src) {
      appendScript(ga4Src, {}, () => {
        win.dataLayer = win.dataLayer || [];
        // gtag.js expects an arguments object for each queued command.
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
      appendScript(`${CLARITY_SRC}${encodeURIComponent(clarity)}`, {}, () => {
        const bootstrap = ((...args: unknown[]) => {
          bootstrap.q = bootstrap.q || [];
          bootstrap.q.push(args);
        }) as ClarityFn;
        win.clarity = win.clarity || bootstrap;
      });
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
  };

  sync();
  if (measurementMode !== "session") return;
  window.addEventListener("shipsite:analytics-consent", sync);
  return () => window.removeEventListener("shipsite:analytics-consent", sync);
}

export function AnalyticsTags(): null {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production" || firstPartyOnly || measurementMode === "none") return;
    const tags = siteConfig.analyticsTags;
    if (tags) return bindTags(tags);
  }, []);

  return null;
}
