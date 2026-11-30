"use client";

import { BookOpen, Car, Gauge } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

type SiteHeaderProps = {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
};

const NAV_ITEMS = [
  { href: "/", label: "Comparison Lab", icon: Gauge },
  { href: "/vehicles", label: "Vehicle catalog", icon: Car },
  { href: "/api/docs", label: "API Reference", icon: BookOpen },
] as const;

export function SiteHeader({ title, subtitle, actions }: SiteHeaderProps) {
  const pathname = usePathname();

  return (
    <header className="site-header">
      <div className="site-header-brand">
        <div className="site-brand-row">
          <Link className="site-brand-mark" href="/" aria-label="EV vs ICE Intelligence Lab home">
            <svg width="24" height="24" viewBox="0 0 64 64" aria-hidden="true">
              <rect width="64" height="64" rx="14" fill="#0f766e" />
              <path d="M16 40h32l-4-12H20l-4 12Z" fill="#f8faf8" />
              <path d="M31 14h8l-5 10h7L29 38l4-11h-7l5-13Z" fill="#facc15" />
            </svg>
          </Link>
          <div>
            <h1>{title}</h1>
            {subtitle ? <p className="site-subtitle">{subtitle}</p> : null}
          </div>
        </div>
        <nav className="site-nav" aria-label="Primary sections">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const isActive =
              href === "/"
                ? pathname === "/"
                : pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={isActive ? "page" : undefined}
                className={isActive ? "site-nav-link active" : "site-nav-link"}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
      {actions ? (
        <div className="site-header-actions" aria-label="Workspace actions">
          {actions}
        </div>
      ) : null}
    </header>
  );
}
