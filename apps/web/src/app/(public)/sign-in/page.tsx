import { Metadata } from 'next';
import { SignInForm } from '@/components/auth/sign-in-form';

export const metadata: Metadata = {
  title: 'Sign in — Vitaliq',
  description: 'Sign in to your private Vitaliq personal health workspace.',
};

export default function SignInPage() {
  return <SignInForm />;
}
