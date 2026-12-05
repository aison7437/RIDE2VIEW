'use client';
import { useEffect, useState } from 'react';

type Props = { role: 'agent' | 'driver' | 'admin'; title: string; subtitle: string; endpoints: string[] };
export default function WorkspaceDashboard({ role, title, subtitle, endpoints }: Props) {
  const [account, setAccount] = useState<{name?:string;role?:string}|null>(null);
  const [data, setData] = useState<Record<string, unknown>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    const headers = { 'x-r2v-workspace': role };
    async function load() {
      try {
        const identity = await fetch('/api/auth/me', { credentials:'same-origin', cache:'no-store', headers });
        if (!identity.ok) throw new Error('This workspace is not approved for the signed-in account.');
        const user = await identity.json();
        if (alive) setAccount(user);
        const results = await Promise.all(endpoints.map(async endpoint => {
          const response = await fetch(endpoint, { credentials:'same-origin', cache:'no-store', headers });
          const body = await response.json();
          if (!response.ok) throw new Error(body.error || 'Workspace data could not be loaded.');
          return [endpoint, body] as const;
        }));
        if (alive) setData(Object.fromEntries(results));
      } catch (e) { if (alive) setError(e instanceof Error ? e.message : 'Workspace unavailable'); }
      finally { if (alive) setLoading(false); }
    }
    load();
    return () => { alive = false; };
  }, [role, endpoints.join('|')]);
  return <main className="workspace">
    <header><strong>Ride2View</strong><span>{account?.name || 'Workspace'} · {role}</span></header>
    <section className="workspace-hero"><p>ROLE-ISOLATED WORKSPACE</p><h1>{title}</h1><p>{subtitle}</p></section>
    <nav className="workspace-nav" aria-label="Workspace navigation">
      <a href="/">Customer</a><a href="/agent">Agent</a><a href="/ride2go/driver">Ride2Go Driver</a><a href="/admin">Admin</a><a href="/ride2go">Ride2Go booking</a>
    </nav>
    {loading ? <p role="status">Loading authorized workspace data…</p> : error ? <p role="alert">{error}</p> :
      <section className="workspace-data"><h2>Operational data</h2>
        {Object.entries(data).map(([endpoint, value]) => <article key={endpoint}><h3>{endpoint}</h3><pre>{JSON.stringify(value, null, 2)}</pre></article>)}
      </section>}
    <footer>Workspace access is enforced by the Ride2View backend. Changing this page or its navigation does not grant a role.</footer>
  </main>;
}
