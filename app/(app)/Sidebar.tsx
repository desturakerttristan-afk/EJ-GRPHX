'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { SELL_ROLES, STOCK_ROLES } from '@/lib/format';
import { logout } from '../login/actions';
import SubmitButton from '../SubmitButton';

type SidebarProps = {
  fullName: string;
  role: string;
  position: string | null;
  departments: string[];
  branchName?: string;
};

export default function Sidebar({
  fullName,
  role,
  position,
  departments,
  branchName,
}: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const navigationFallback = useRef<number | null>(null);
  const lastCountsRefreshAt = useRef(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [counts, setCounts] = useState({ lowStock: 0, pendingApproval: 0, partialPayment: 0 });
  const schedulePrefetch = (href: string) => {
    if (pathname === href) return;
    router.prefetch(href);
  };
  const prefetchOnFocus = (href: string) => {
    if (pathname === href) return;
    router.prefetch(href);
  };
  useEffect(() => {
    setNavigating(false);
    if (navigationFallback.current) clearTimeout(navigationFallback.current);
    navigationFallback.current = null;
  }, [pathname]);
  useEffect(() => () => {
    if (navigationFallback.current) clearTimeout(navigationFallback.current);
  }, []);
  useEffect(() => {
    const hasVisibleCount = SELL_ROLES.includes(role) || !['production', 'designer'].includes(role);
    if (!hasVisibleCount || Date.now() - lastCountsRefreshAt.current < 30_000) return;
    lastCountsRefreshAt.current = Date.now();
    fetch('/api/sidebar-counts', { cache: 'no-store' })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        if (data) setCounts({
          lowStock: Number(data.lowStock) || 0,
          pendingApproval: Number(data.pendingApproval) || 0,
          partialPayment: Number(data.partialPayment) || 0,
        });
      })
      .catch((error) => {
        if (error.name !== 'AbortError') console.error('Could not refresh navigation counts:', error);
        lastCountsRefreshAt.current = 0;
      });
  }, [pathname, role]);
  const groups = [
    {
      label: 'Operations',
      links: [
        { href: '/', label: 'Dashboard', show: true },
        { href: '/customers', label: 'Customers', show: role !== 'designer' && role !== 'inventory' },
        { href: '/job-orders', label: 'Job Orders', count: counts.partialPayment, countLabel: 'partially paid Job Orders', countTone: 'low', show: role !== 'inventory' },
        { href: '/production', label: 'Production', show: true },
        { href: '/calendar', label: 'Calendar', show: true },
        { href: '/inventory', label: 'Inventory', count: counts.lowStock, countLabel: 'low-stock items', countTone: 'low', show: role !== 'production' && role !== 'designer' },
        { href: '/inventory/new', label: 'Add Item', show: STOCK_ROLES.includes(role) },
      ],
    },
    {
      label: 'Finance',
      links: [
        { href: '/payments', label: 'Payment Search', show: SELL_ROLES.includes(role) },
        { href: '/expenses', label: 'Expenses', count: counts.pendingApproval, countLabel: 'expenses need approval', countTone: 'approval', show: ['owner', 'manager', 'cashier'].includes(role) },
        { href: '/cash-flow', label: 'Cash Flow', show: ['owner', 'manager', 'cashier'].includes(role) },
        { href: '/reports', label: 'Reports', show: ['owner', 'manager'].includes(role) },
      ],
    },
    {
      label: 'Management',
      links: [
        { href: '/activity', label: 'Activity Log', show: role === 'owner' },
        { href: '/staff', label: 'Staff', show: role === 'owner' },
        { href: '/settings', label: 'Settings', show: role === 'owner' },
      ],
    },
  ].map((group) => ({ ...group, links: group.links.filter((link) => link.show) }))
    .filter((group) => group.links.length);
  const displayRole = role === 'owner' ? 'admin' : role;

  return (
    <>
      {navigating && <div className="route-progress" role="status" aria-label="Loading page" />}
      <header className="mobile-topbar">
        <Link
          href="/"
          className="mobile-brand"
          aria-label="EJ GRPHX dashboard"
          prefetch={false}
          onPointerEnter={() => schedulePrefetch('/')}
          onTouchStart={() => schedulePrefetch('/')}
          onFocus={() => prefetchOnFocus('/')}
        >
          <span className="brand-mark"><Image src="/ej-grphx-logo.jpg" alt="" width={52} height={52} priority /></span>
          <span>EJ GRPHX</span>
        </Link>
        <button
          type="button"
          className="btn secondary menu-toggle"
          aria-expanded={menuOpen}
          aria-controls="primary-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span className="menu-toggle-icon" aria-hidden="true">{menuOpen ? '×' : '☰'}</span>
          <span>{menuOpen ? 'Close' : 'Menu'}</span>
        </button>
      </header>
      <nav className="sidebar" aria-label="Main navigation">
        <Link
          href="/"
          className="brand"
          prefetch={false}
          onPointerEnter={() => schedulePrefetch('/')}
          onTouchStart={() => schedulePrefetch('/')}
          onFocus={() => prefetchOnFocus('/')}
        >
          <span className="brand-mark"><Image src="/ej-grphx-logo.jpg" alt="" width={52} height={52} priority /></span>
          <span>EJ GRPHX<small>ORDERS &amp; SALES</small></span>
        </Link>
        <div id="primary-navigation" className={`nav-links${menuOpen ? ' is-open' : ''}`}>
          {groups.map(({ label: groupLabel, links: groupLinks }) => (
            <section className="nav-section" key={groupLabel}>
              <h2 className="nav-section-title">{groupLabel}</h2>
              <div className="nav-section-links">
                {groupLinks.map(({ href, label, count, countLabel, countTone }) => {
                  const active = href === '/'
                    ? pathname === '/'
                    : href === '/inventory'
                      ? pathname === href || (pathname.startsWith(`${href}/`) && pathname !== '/inventory/new')
                      : href === '/inventory/new'
                        ? pathname === href
                        : pathname.startsWith(href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      prefetch={false}
                      onPointerEnter={() => schedulePrefetch(href)}
                      onTouchStart={() => schedulePrefetch(href)}
                      onFocus={() => prefetchOnFocus(href)}
                      className={active ? 'active' : undefined}
                      aria-current={active ? 'page' : undefined}
                      onClick={(event) => {
                        setMenuOpen(false);
                        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                        if (!active) {
                          setNavigating(true);
                          if (navigationFallback.current) clearTimeout(navigationFallback.current);
                          navigationFallback.current = window.setTimeout(() => {
                            if (window.location.pathname !== href) window.location.assign(href);
                          }, 8_000);
                        }
                      }}
                    >
                      {label}
                      {count !== undefined && count > 0 && (
                        <span className={`nav-count nav-count-${countTone}`} aria-label={`${count} ${countLabel}`}>
                          {count > 99 ? '99+' : count}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
        <div className="user">
          <strong>{fullName}</strong>
          <span>{position || displayRole}{departments.length ? ` · ${departments.join(', ')}` : ''}{branchName ? ` · ${branchName}` : ''}</span>
          <form action={logout}><SubmitButton className="sidebar-signout btn secondary small" pendingText="Signing out…">Sign out</SubmitButton></form>
        </div>
      </nav>
    </>
  );
}
