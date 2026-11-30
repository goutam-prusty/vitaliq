'use client';

import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { SidebarNav } from './sidebar-nav';
import { X, Menu } from 'lucide-react';
import { cn } from '@/lib/utils';

export function MobileDrawer() {
  const [open, setOpen] = React.useState(false);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label="Open navigation menu"
          className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 lg:hidden dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
      </DialogPrimitive.Trigger>

      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs animate-in fade-in-0 duration-200" />
        <DialogPrimitive.Content
          className={cn(
            'fixed inset-y-0 left-0 z-50 w-3/4 max-w-xs border-r border-slate-200 bg-white shadow-xl duration-200 animate-in slide-in-from-left dark:border-slate-800 dark:bg-slate-900',
          )}
        >
          <div className="flex h-14 items-center justify-between border-b border-slate-100 px-4 dark:border-slate-800">
            <span className="font-bold text-slate-900 dark:text-slate-100">Vitaliq Navigation</span>
            <DialogPrimitive.Close className="rounded-md p-1 text-slate-400 hover:text-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500 dark:hover:text-slate-200">
              <X className="h-5 w-5" aria-hidden="true" />
              <span className="sr-only">Close navigation</span>
            </DialogPrimitive.Close>
          </div>

          <SidebarNav onNavigate={() => setOpen(false)} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
