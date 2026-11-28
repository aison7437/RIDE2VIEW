'use client';

import { useEffect, useState } from 'react';

type Account = { name?: string; role?: string };

const modules = [
  { icon: '⌁', title: 'Health overview', description: 'A personal overview of health information you choose to add.' },
  { icon: '▤', title: 'Medical records', description: 'A secure place for your health documents and history.' },
  { icon: '⚗', title: 'Lab reports', description: 'Organize test reports and track results over time.' },
  { icon: '✧', title: 'AI health insights', description: 'Evidence-informed explanations with clear clinical limitations.' },
  { icon: '♡', title: 'Care plans', description: 'Keep clinician-approved care instructions and personal goals together.' },
  { icon: '▦', title: 'Appointments', description: 'A future home for finding and managing care appointments.' },
  { icon: '♧', title: 'Family health', description: 'Manage separately consented family profiles and caregiver access.' },
  { icon: '↗', title: 'Health trends', description: 'Review longitudinal information once you have connected records.' },
  { icon: '＋', title: 'Wellness', description: 'Lifestyle, nutrition and recovery resources.' },
];

export default function Ride2HealthPage() {
  const [status, setStatus] = useState<'loading' | 'ready' | 'signed-out' | 'forbidden' | 'error'>('loading');
  const [account, setAccount] = useState<Account | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (response.status === 401) { setStatus('signed-out'); return; }
        if (!response.ok) { setStatus('error'); return; }
        const data: Account = await response.json();
        if (controller.signal.aborted) return;
        setAccount(data);
        setStatus(data.role === 'customer' ? 'ready' : 'forbidden');
      })
      .catch(() => { if (!controller.signal.aborted) setStatus('error'); });
    return () => controller.abort();
  }, []);

  if (status !== 'ready') {
    return <main className="health-shell">
      <header className="health-topbar"><div className="health-brand"><span className="health-brand-mark">♡</span><div><strong>Ride2Health AI</strong><small>Part of Ride2View</small></div></div><a className="health-back" href="/customer">Back to Profile</a></header>
      <section className="health-hero"><p className="health-eyebrow">PERSONAL HEALTH INTELLIGENCE</p><h1>Ride2Health AI</h1>
        {status === 'loading' && <p role="status">Verifying your Ride2View account…</p>}
        {status === 'signed-out' && <p role="status">Please sign in to your Ride2View customer account to access this area.</p>}
        {status === 'forbidden' && <p role="alert">This health space is currently available only through a customer account.</p>}
        {status === 'error' && <p role="alert">We could not verify your account. Please try again.</p>}
      </section>
    </main>;
  }

  return <main className="health-shell">
    <header className="health-topbar">
      <div className="health-brand"><span className="health-brand-mark" aria-hidden="true">♡</span><div><strong>Ride2Health <span style={{color:'#65e9bb'}}>AI</span></strong><small>Within your Ride2View account</small></div></div>
      <a className="health-back" href="/customer">← Back to Profile</a>
    </header>
    <section className="health-hero">
      <p className="health-eyebrow">YOUR PERSONAL HEALTH SPACE</p>
      <h1>Hello{account?.name ? ', ' + account.name.split(' ')[0] : ''}.</h1>
      <p>A dedicated place to organize your health information, understand it and coordinate your wellness journey — while keeping your Ride2View marketplace experience focused.</p>
      <div className="health-notice" role="note"><strong>Early access foundation.</strong> Health records, laboratory integrations, clinical workflows and AI assessments are not connected yet. No medical information or sample results are being displayed. This experience does not diagnose, prescribe or replace a qualified clinician.</div>
    </section>
    <div className="health-section-heading"><h2>Your health centre</h2><p>Explore the planned areas of Ride2Health AI.</p></div>
    <section className="health-module-grid" aria-label="Ride2Health modules">
      {modules.map(item => <article className="health-module-link" key={item.title}>
        <span className="module-icon" aria-hidden="true">{item.icon}</span>
        <h3>{item.title}</h3><p>{item.description}</p>
        <span className="module-status">Foundation planned</span>
      </article>)}
    </section>
    <p className="health-footer">Your health information will require dedicated consent, access controls and audit trails. It will not be visible to property agents, drivers or merchants. Returning to Profile keeps you within the same Ride2View account.</p>
  </main>;
}
