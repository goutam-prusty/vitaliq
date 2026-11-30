'use client';

import * as React from 'react';
import { DateRangePicker } from './date-range-picker';
import { UserMenu, type UserMenuProps } from './user-menu';
import { MobileDrawer } from './mobile-drawer';

export interface ShellHeaderProps {
  user: UserMenuProps['user'];
  workspace: UserMenuProps['workspace'];
}

export function ShellHeader({ user, workspace }: ShellHeaderProps) {
  return (
    <header className="sticky top-0 z-30 flex h-14 w-full items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
      <div className="flex items-center gap-3">
        <MobileDrawer />
        <DateRangePicker />
      </div>

      <div className="flex items-center gap-2">
        <UserMenu user={user} workspace={workspace} />
      </div>
    </header>
  );
}
