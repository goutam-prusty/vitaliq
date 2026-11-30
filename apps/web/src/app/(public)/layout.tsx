import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveAuthContext } from '@/server/auth';

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const headersList = await headers();

  let isAuthenticated = false;
  try {
    const authContext = await resolveAuthContext(headersList);
    if (authContext?.session && authContext?.workspace) {
      isAuthenticated = true;
    }
  } catch {
    isAuthenticated = false;
  }

  if (isAuthenticated) {
    redirect('/');
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
      <div className="w-full max-w-sm">{children}</div>
    </main>
  );
}
