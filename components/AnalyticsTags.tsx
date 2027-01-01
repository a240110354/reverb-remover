"use client";

// The owner's analytics tags (lib/site-config.json → analyticsTags, kept
// current by Shipsite), mounted once in the rendered body. It renders nothing:
// on the production build its effect appends each configured tag to
// document.head with the vendor's ordinary bootstrap written as code, never as
// script text. Preview and local builds mount nothing, so reporting stays
// isolated from QA and development traffic.
import { useEffect } from "react";
import { siteConfig } from "@/lib/site-config";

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

function appendScript(src: string, attrs: Record<string, string> = {}): void {
  if (appended.has(src) || document.querySelector(`script[src="${src}"]`)) return;
  appended.add(src);
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
  document.head.appendChild(script);
}

export function AnalyticsTags(): null {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = siteConfig.analyticsTags;
    if (!tags) return;

    const win = window as typeof window & {
      dataLayer?: unknown[];
      gtag?: GtagFn;
      clarity?: ClarityFn;
    };

    const ga4 = tags.ga4;
    if (typeof ga4 === "string" && ga4) {
      win.dataLayer = win.dataLayer || [];
      const gtag: GtagFn = (...args) => {
        win.dataLayer?.push(args);
      };
      win.gtag = win.gtag || gtag;
      win.gtag("js", new Date());
      win.gtag("config", ga4);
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
    if (typeof gtm === "string" && gtm) {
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
  }, []);

  return null;
}
