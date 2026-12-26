"use client";

// The site's shared chrome: one header and one footer that every page renders.
// The chrome contract this file keeps: SiteHeader and SiteFooter are named
// exports, each page passes its own config in as props (a client component
// never imports lib/site-config), the header's links carry aria-current, the
// account control sits at the right end of the row, the skip link targets
// #main, and the footer lists every top-level page, the legal ones included.

import { usePathname } from "next/navigation";
import { Brand, Footer, Header } from "@/components/Layout";
import { AccountArea } from "@/components/AccountArea";

export type ChromeNavItem = { label: string; href: string };

export type SiteChromeProps = {
  brand: string;
  logo?: string;
  nav: readonly ChromeNavItem[];
  footerGroups: readonly { title: string; links: readonly ChromeNavItem[] }[];
  footerNote?: string;
  menuLabel?: string;
};

export function SiteHeader({ brand, logo, nav, menuLabel = "Menu" }: SiteChromeProps) {
  const path = usePathname() || "/";
  const base = (href: string) => (href !== "/" && href.endsWith("/") ? href.slice(0, -1) : href);
  const links = nav.map((item) => {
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
        brand={<Brand name={brand} logo={logo} />}
        links={links}
        actions={<AccountArea />}
        menuLabel={menuLabel}
      />
    </>
  );
}

export function SiteFooter({ footerGroups, footerNote }: SiteChromeProps) {
  return (
    <Footer smallprint={footerNote}>
      {footerGroups.map((group) => (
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
