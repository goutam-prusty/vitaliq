import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveAuthContext, type AuthContext } from '@/server/auth';
import { SidebarNav } from '@/components/shell/sidebar-nav';
import { ShellHeader } from '@/components/shell/shell-header';

export default async function AuthenticatedAppLayout({ children }: { children: React.ReactNode }) {
  const headersList = await headers();

  let authContext: AuthContext;
  try {
    authContext = await resolveAuthContext(headersList);
  } catch {
    redirect('/sign-in');
  }

  const { user, workspace } = authContext;

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* Desktop Sidebar (visible on lg screens >= 1024px) */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-slate-900">
        <div className="sticky top-0 h-screen overflow-y-auto">
          <SidebarNav />
        </div>
      </aside>

      {/* Main App Container */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <ShellHeader user={user} workspace={workspace} />
        <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
