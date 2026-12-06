import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

export default async function WorkspaceGate({ role, children }: { role: 'agent' | 'driver' | 'admin'; children: ReactNode }) {
  const incoming = await headers();
  const cookie = incoming.get('cookie') || '';
  const origin = process.env.RIDE2VIEW_API_ORIGIN?.trim() || (process.env.NODE_ENV !== 'production' ? 'http://127.0.0.1:3000' : '');
  if (!cookie || !origin) redirect('/');
  let response: Response;
  try {
    response = await fetch(`${origin}/api/auth/me`, {
      headers: { cookie, 'x-r2v-workspace': role },
      cache: 'no-store',
    });
  } catch {
    redirect('/');
  }
  if (!response.ok) redirect('/');
  const account = await response.json() as { id?: string; name?: string; role?: string };
  if (account.role !== role) redirect('/');
  return <>{children}</>;
}
