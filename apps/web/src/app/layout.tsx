import type { Metadata } from 'next';
import { headers } from 'next/headers';
import './globals.css';

export const metadata: Metadata = {
  title: 'Vitaliq',
  description: 'Personal Health Intelligence Platform',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Read request headers to opt root layout into dynamic rendering per request
  // and ensure Next.js runtime propagates the x-nonce to hydration scripts.
  const headersList = await headers();
  const _nonce = headersList.get('x-nonce') ?? undefined;

  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
