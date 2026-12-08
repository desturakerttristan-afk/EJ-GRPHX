'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition, type MouseEvent } from 'react';

type DashboardPeriodSwitcherProps = {
  periods: readonly (readonly [string, string])[];
  activePeriod: string;
  from: string;
  to: string;
};

export default function DashboardPeriodSwitcher({
  periods,
  activePeriod,
  from,
  to,
}: DashboardPeriodSwitcherProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const navigate = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (isPending) return;
    startTransition(() => router.push(href));
  };

  return (
    <>
      {isPending && <div className="route-progress" role="status" aria-label="Loading dashboard period" />}
      <nav className="row chips noprint dashboard-periods" aria-label="Dashboard date range" aria-busy={isPending}>
        {periods.map(([key, label]) => {
          const href = key === 'custom' ? `/?period=custom&from=${from}&to=${to}` : `/?period=${key}`;
          const active = activePeriod === key;
          return (
            <Link
              key={key}
              className={active ? 'on' : ''}
              href={href}
              prefetch={false}
              aria-current={active ? 'page' : undefined}
              onClick={(event) => navigate(event, href)}
            >
              {label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
