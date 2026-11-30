'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { AlertCircle, Lock, ShieldCheck } from 'lucide-react';

export function SignInForm() {
  const router = useRouter();

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [retryAfter, setRetryAfter] = React.useState<number | null>(null);

  // Clear credentials when unmounted to prevent memory retention of secrets
  React.useEffect(() => {
    return () => {
      setEmail('');
      setPassword('');
    };
  }, []);

  // Cooldown countdown when rate limited
  React.useEffect(() => {
    if (retryAfter === null || retryAfter <= 0) return;
    const interval = setInterval(() => {
      setRetryAfter((prev) => (prev && prev > 1 ? prev - 1 : null));
    }, 1000);
    return () => clearInterval(interval);
  }, [retryAfter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password || loading || retryAfter !== null) return;

    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/sign-in/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, application/problem+json',
        },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
        }),
      });

      if (response.ok) {
        // Clear sensitive input immediately
        setPassword('');
        router.push('/');
        router.refresh();
        return;
      }

      if (response.status === 429) {
        const retryHeader = response.headers.get('retry-after');
        const seconds = retryHeader ? parseInt(retryHeader, 10) : 60;
        setRetryAfter(isNaN(seconds) ? 60 : seconds);
        setError('Too many sign-in attempts. Please wait before trying again.');
        return;
      }

      // Generic authentication error message to prevent user enumeration
      setError('Invalid email or password.');
    } catch {
      setError('An unexpected connection error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="shadow-md">
      <CardHeader className="space-y-1 text-center">
        <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300">
          <ShieldCheck className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Vitaliq
        </h1>
        <CardDescription>Personal Health Intelligence Platform</CardDescription>
      </CardHeader>

      <form onSubmit={handleSubmit}>
        <CardContent className="space-y-4">
          {error && (
            <div
              role="alert"
              data-testid="sign-in-error"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p>{error}</p>
                {retryAfter !== null && (
                  <p className="mt-1 font-medium">Try again in {retryAfter} seconds.</p>
                )}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="email-input"
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Email address
            </label>
            <Input
              id="email-input"
              type="email"
              autoComplete="email"
              placeholder="owner@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              data-testid="sign-in-email"
              disabled={loading || retryAfter !== null}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="password-input"
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Password
            </label>
            <Input
              id="password-input"
              type="password"
              autoComplete="current-password"
              placeholder="••••••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              data-testid="sign-in-password"
              disabled={loading || retryAfter !== null}
            />
          </div>
        </CardContent>

        <CardFooter className="flex flex-col space-y-3">
          <Button
            type="submit"
            className="w-full gap-2 font-medium"
            disabled={loading || retryAfter !== null}
            data-testid="sign-in-submit"
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            <span>{loading ? 'Signing in...' : 'Sign in'}</span>
          </Button>

          <p className="text-center text-[11px] text-slate-500 dark:text-slate-400">
            Single-owner private platform. Public registration is disabled.
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
