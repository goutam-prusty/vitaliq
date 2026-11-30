'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  TrendingUp,
  Activity,
  Droplet,
  Scale,
  Flame,
  Apple,
  FlaskConical,
  Database,
  Settings,
  HeartPulse,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { title: 'Overview', href: '/', icon: LayoutDashboard },
  { title: 'Trends', href: '/trends', icon: TrendingUp },
  { title: 'Blood pressure', href: '/blood-pressure', icon: Activity },
  { title: 'Glucose', href: '/glucose', icon: Droplet },
  { title: 'Body', href: '/body', icon: Scale },
  { title: 'Activity', href: '/activity', icon: Flame },
  { title: 'Nutrition', href: '/nutrition', icon: Apple },
  { title: 'Labs', href: '/labs', icon: FlaskConical },
  { title: 'Data', href: '/data', icon: Database },
  { title: 'Settings', href: '/settings', icon: Settings },
] as const;

export interface SidebarNavProps {
  onNavigate?: () => void;
  className?: string;
}

export function SidebarNav({ onNavigate, className }: SidebarNavProps) {
  const pathname = usePathname();

  return (
    <nav aria-label="Main Navigation" className={cn('flex flex-col space-y-1 py-4', className)}>
      <div className="px-4 pb-4">
        <Link
          href="/"
          onClick={onNavigate}
          className="flex items-center gap-2 font-bold tracking-tight text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500 rounded-md dark:text-slate-100"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-600 text-white">
            <HeartPulse className="h-5 w-5" aria-hidden="true" />
          </div>
          <span className="text-lg">Vitaliq</span>
        </Link>
      </div>

      <div className="space-y-0.5 px-2">
        {NAV_ITEMS.map((item) => {
          const isActive = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-sky-500',
                isActive
                  ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100',
              )}
            >
              <Icon
                className={cn(
                  'h-4 w-4 shrink-0',
                  isActive ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400',
                )}
              />
              <span>{item.title}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
