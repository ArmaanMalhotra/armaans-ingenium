import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api.ts';
import { useSession } from '../session.tsx';
import { Button, ErrorText, Field, Input } from '../ui.tsx';

const DEMO_ACCOUNTS = [
  { email: 'conductor@example.org', name: 'Theo Conductor', role: 'Test Conductor — starts and closes runs, approves redlines' },
  { email: 'operator@example.org', name: 'Olivia Operator', role: 'Operator — performs steps, records values and photos' },
  { email: 'qa@example.org', name: 'Quinn QA', role: 'QA — witnesses, dispositions deviations, closes anomalies' },
  { email: 'author@example.org', name: 'Priya Author', role: 'Author — writes and revises procedures' },
  { email: 'approver@example.org', name: 'Marcus Approver', role: 'Approver — releases procedure versions' },
  { email: 'admin@example.org', name: 'Ada Admin', role: 'Admin — users, instrument tokens, audit & integrity' },
  { email: 'operator2@example.org', name: 'Sam Operator', role: 'Second operator — try collaborating in two windows' },
  { email: 'viewer@example.org', name: 'Vic Viewer', role: 'Viewer — read-only' },
];
const DEMO_PASSWORD = 'ingenium-demo';

function Shell({ children }: { children: React.ReactNode }) {
  const { config } = useSession();
  return (
    <div className="flex min-h-screen">
      <div className="relative hidden w-[44%] flex-col justify-between overflow-hidden bg-slate-900 p-10 text-slate-300 lg:flex">
        <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'radial-gradient(circle at 20% 20%, #4f46e5 0, transparent 40%), radial-gradient(circle at 80% 70%, #0ea5e9 0, transparent 35%)' }} />
        <div className="relative flex items-center gap-3">
          <svg viewBox="0 0 32 32" className="h-10 w-10">
            <rect width="32" height="32" rx="7" fill="#4f46e5" />
            <path d="M9 23V9h3v14zM15 23l5-14h3l-5 14z" fill="#fff" />
            <circle cx="24.5" cy="22" r="2" fill="#a5b4fc" />
          </svg>
          <span className="text-lg font-semibold text-white">{config.appName}</span>
        </div>
        <div className="relative space-y-5">
          <h1 className="text-3xl font-semibold leading-tight text-white">From test procedure to signed hardware record.</h1>
          <ul className="space-y-2 text-sm">
            {[
              'Write procedures with limits, photos, hold points and sign-off roles',
              'Release versions with two-person approval; redlines fold into the next revision',
              'Run live on tablets with everyone seeing each step update in real time',
              'Values from instruments and telemetry, checked against limits instantly',
              'Serial-number tracking, anomaly reports and retests, linked to every run',
              'Tamper-evident, hash-chained as-run record and one-click PDF report',
            ].map((t) => (
              <li key={t} className="flex gap-2">
                <span className="mt-0.5 text-indigo-400">✓</span>
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative text-xs text-slate-500">Open source (Apache-2.0). Inspired by JPL's Open Ingenium.</div>
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-center p-5">{children}</div>
    </div>
  );
}

export function Login() {
  const { config } = useSession();
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  const login = async (e: string, p: string) => {
    setBusy(e);
    setError(null);
    try {
      await api.post('/api/auth/login', { email: e, password: p });
      await qc.invalidateQueries();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Shell>
      <div className="w-full max-w-md">
        {config.browserDemo ? (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-5">
            <h2 className="text-xl font-semibold text-slate-900">Run a satellite bench test</h2>
            <p className="my-3 text-sm leading-6 text-slate-700">
              Open the Flatsat comms run and capture a simulated reading. Sample data stays in this browser.
            </p>
            <Button type="button" variant="primary" className="w-full" disabled={!!busy}
              onClick={() => login('operator@example.org', DEMO_PASSWORD)}>
              {busy === 'operator@example.org' ? 'Opening…' : 'Try as operator →'}
            </Button>
            <ErrorText error={error} />
          </div>
        ) : (<>
        <h2 className="text-2xl font-semibold text-slate-900">Sign in</h2>
        <p className="mt-1 text-sm text-slate-500">Use your own account — signatures in the record are tied to it.</p>
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            login(email, password);
          }}
        >
          <Field label="Email">
            <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label="Password">
            <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          <ErrorText error={error} />
          <Button type="submit" variant="primary" className="w-full" busy={busy === email}>
            Sign in
          </Button>
        </form>
        </>)}
        {config.demoAccounts && (
          <div className="mt-8">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-700">Demo accounts</h3>
              <span className="text-xs text-slate-500">
                password <code className="rounded bg-slate-100 px-1">{DEMO_PASSWORD}</code>
              </span>
            </div>
            <div className="grid gap-2">
              {DEMO_ACCOUNTS.map((a) => (
                <button
                  key={a.email}
                  onClick={() => login(a.email, DEMO_PASSWORD)}
                  disabled={!!busy}
                  className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-left shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50/40 disabled:opacity-60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900">{a.name}</div>
                    <div className="truncate text-xs text-slate-500">{a.role}</div>
                  </div>
                  {busy === a.email ? <span className="text-xs text-indigo-600">Signing in…</span> : <span className="text-xs text-slate-400">→</span>}
                </button>
              ))}
            </div>
            {config.browserDemo && (
              <p className="mt-3 text-xs text-slate-500">
                Can't sign in?{' '}
                <button
                  type="button"
                  className="font-medium text-indigo-700 underline"
                  onClick={async () => {
                    if (!confirm('Start the demo again with fresh example data? Anything you added in this browser will be deleted.')) return;
                    const { resetDemo } = await import('../demo/boot.ts');
                    await resetDemo();
                  }}
                >
                  Reset the demo
                </button>
              </p>
            )}
          </div>
        )}
      </div>
    </Shell>
  );
}

export function Setup() {
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Shell>
      <form
        className="w-full max-w-md space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api.post('/api/setup', form);
            await qc.invalidateQueries();
          } catch (err) {
            setError(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2 className="text-2xl font-semibold text-slate-900">Set up your workspace</h2>
        <p className="text-sm text-slate-500">Create the first administrator account. You can add your team afterwards under Admin → Users.</p>
        <Field label="Your name">
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        </Field>
        <Field label="Email">
          <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        </Field>
        <Field label="Password" hint="At least 10 characters.">
          <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        </Field>
        <ErrorText error={error} />
        <Button type="submit" variant="primary" className="w-full" busy={busy}>
          Create admin account
        </Button>
      </form>
    </Shell>
  );
}
