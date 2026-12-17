import { redirect } from 'next/navigation';

// Clerk's default sign-in path; the app's own page lives at /modern-sign-in.
export default async function SignInRedirect({ searchParams }: SearchParamProps) {
  const query = new URLSearchParams((await searchParams) as Record<string, string>).toString();
  redirect(`/modern-sign-in${query ? `?${query}` : ''}`);
}
