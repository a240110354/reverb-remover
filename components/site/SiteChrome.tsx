"use client";

// The site's shared chrome: one header and one footer that every page renders.
// The chrome contract this file keeps: SiteHeader and SiteFooter are named
// exports, each page passes its own config in as props (a client component
// never imports the runtime config), and the footer includes legal links.

import { usePathname } from "next/navigation";
import { Brand, Footer, Header } from "@/components/Layout";

import type { SiteConfig } from "@/lib/site-config";

export function SiteHeader({ config, currentPath }: { config: SiteConfig; currentPath?: string }) {
  const pathname = usePathname();
  const path = currentPath || pathname || "/";
  const base = (href: string) => (href !== "/" && href.endsWith("/") ? href.slice(0, -1) : href);
  const links = config.nav.map((item) => {
    const target = base(item.href);
    const active = target === "/" ? path === "/" : path === target || path.startsWith(`${target}/`);
    return (
      <a key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
        {item.label}
      </a>
    );
  });
  return (
    <>
      <a className="ss-skip" href="#main">Skip to content</a>
      <Header
        brand={<Brand name={config.brandName} logo={config.brandLogo ? <img className="brand-logo" src={config.brandLogo} alt="" width={32} height={32} /> : undefined} />}
        links={links}
        menuLabel="Menu"
      />
    </>
  );
}

export function SiteFooter({ config }: { config: SiteConfig }) {
  return (
    <Footer smallprint={config.footerNote}>
      {config.footerGroups?.map((group) => (
        <nav key={group.title} aria-label={group.title} className="ss-footer-group">
          <h2 className="ss-footer-title">{group.title}</h2>
          <ul className="ss-footer-links">
            {group.links.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      ))}
    </Footer>
  );
}
