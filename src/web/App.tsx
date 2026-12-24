import { useState, type ReactNode } from 'react';
import { Verification } from './pages/Verification.tsx';
import { EquipmentDetail, EquipmentList } from './pages/Equipment.tsx';
import { Link, NavLink, Outlet, useLocation, useNavigate, type RouteObject } from 'react-router';
import { useSession, ROLE_LABELS, hasRole } from './session.tsx';
import { Avatar, cx } from './ui.tsx';
import { Login, Setup } from './pages/Login.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Procedures } from './pages/Procedures.tsx';
import { ProcedureDetail } from './pages/ProcedureDetail.tsx';
import { VersionPage } from './pages/VersionPage.tsx';
import { Runs } from './pages/Runs.tsx';
import { RunPage } from './pages/RunPage.tsx';
import { Units } from './pages/Units.tsx';
import { UnitDetail } from './pages/UnitDetail.tsx';
import { Anomalies } from './pages/Anomalies.tsx';
import { AnomalyDetail } from './pages/AnomalyDetail.tsx';
import { Telemetry } from './pages/Telemetry.tsx';
import { Admin } from './pages/Admin.tsx';
import { Account } from './pages/Account.tsx';
import { Guide } from './pages/Guide.tsx';

const ICONS: Record<string, ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z" />,
  doc: <path d="M6 2h9l5 5v15H6zM14 2v6h6M9 13h8M9 17h8" />,
  play: <path d="M6 4l14 8-14 8z" />,
  cube: <path d="M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10" />,
  alert: <path d="M12 3 2 21h20zM12 9v5M12 17.5v.5" />,
  signal: <path d="M2 20h2v-4H2zM7 20h2v-8H7zM12 20h2V8h-2zM17 20h2V4h-2z" />,
  gauge: <path d="M4 18a9 9 0 1116 0zM12 14l4-5" />,
  check: <path d="M4 4h16v16H4zM8 12l3 3 5-6" />,
  gear: <path d="M12 8a4 4 0 100 8 4 4 0 000-8zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4" />,
  book: <path d="M4 4h7a3 3 0 013 3v13a2 2 0 00-2-2H4zM20 4h-5a3 3 0 00-3 3v13a2 2 0 012-2h6z" />,
};

function Icon({ name, className = 'h-5 w-5' }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className}>
      {ICONS[name]}
    </svg>
  );
}

function Logo({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className}>
      <rect width="32" height="32" rx="7" fill="#4f46e5" />
      <path d="M9 23V9h3v14zM15 23l5-14h3l-5 14z" fill="#fff" />
      <circle cx="24.5" cy="22" r="2" fill="#a5b4fc" />
    </svg>
  );
}

function Layout() {
  const { user, config, logout } = useSession();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  if (!user) return <Login />;
  const items = [
    { to: '/', label: 'Dashboard', icon: 'home', end: true },
    { to: '/procedures', label: 'Procedures', icon: 'doc' },
    { to: '/runs', label: 'Runs', icon: 'play' },
    { to: '/units', label: 'Hardware', icon: 'cube' },
    { to: '/verification', label: 'Verification', icon: 'check' },
    { to: '/equipment', label: 'Equipment', icon: 'gauge' },
    { to: '/anomalies', label: 'Anomalies', icon: 'alert' },
    { to: '/telemetry', label: 'Telemetry', icon: 'signal' },
    ...(hasRole(user, 'admin', 'qa') ? [{ to: '/admin', label: 'Admin', icon: 'gear' }] : []),
    { to: '/guide', label: 'Guide', icon: 'book' },
  ];
  const isRun = /^\/runs\/[^/]+$/.test(loc.pathname);
  const sidebar = (
    <nav className="flex h-full flex-col gap-1 bg-slate-900 px-3 py-4 text-slate-300">
      <div className="mb-4 flex items-center gap-2 px-2">
        <Logo className="h-8 w-8" />
        <div className="leading-tight">
          <div className="text-sm font-semibold text-white">{config.appName}</div>
          <div className="text-[11px] text-slate-400">Procedures · Runs · I&amp;T</div>
        </div>
      </div>
      {items.map((it) => (
        <NavLink
          key={it.to}
          to={it.to}
          end={it.end}
          onClick={() => setOpen(false)}
          className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium', isActive ? 'bg-slate-800 text-white' : 'hover:bg-slate-800/60 hover:text-white')}
        >
          <Icon name={it.icon} />
          {it.label}
        </NavLink>
      ))}
      <div className="mt-auto border-t border-slate-800 pt-3">
        <button className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-slate-800/60" onClick={() => (setOpen(false), nav('/account'))}>
          <Avatar name={user.name} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-white">{user.name}</div>
            <div className="truncate text-[11px] text-slate-400">{user.roles.map((r) => ROLE_LABELS[r] ?? r).join(', ')}</div>
          </div>
        </button>
        <button className="mt-1 w-full rounded-lg px-3 py-1.5 text-left text-xs text-slate-400 hover:bg-slate-800/60 hover:text-white" onClick={() => logout().then(() => nav('/'))}>
          Sign out
        </button>
      </div>
    </nav>
  );
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-slate-900/50" />
          <aside className="absolute inset-y-0 left-0 w-64" onClick={(e) => e.stopPropagation()}>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        {config.browserDemo && (
          <div className="bg-indigo-600 px-4 py-1.5 text-center text-xs text-white">
            Live demo: everything runs in your browser and is saved only on this device. Telemetry is simulated.{' '}
            <button
              className="underline"
              onClick={async () => {
                if (!confirm('Erase this demo database and start over with fresh example data?')) return;
                const { resetDemo } = await import('./demo/boot.ts');
                await resetDemo();
              }}
            >
              Reset demo
            </button>
          </div>
        )}
        {config.bannerText && <div className="bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-amber-900">{config.bannerText}</div>}
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2 backdrop-blur lg:hidden">
          <button className="rounded p-1.5 text-slate-600 hover:bg-slate-100" onClick={() => setOpen(true)} aria-label="Menu">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <Logo className="h-6 w-6" />
          <span className="text-sm font-semibold">{config.appName}</span>
          {user.mustChangePassword && (
            <Link to="/account" className="ml-auto rounded-md bg-amber-100 px-2 py-2 text-xs font-semibold text-amber-900 underline">
              Change your password
            </Link>
          )}
        </header>
        <main className={cx('mx-auto w-full flex-1 px-4 py-5 sm:px-6', isRun ? 'max-w-7xl' : 'max-w-6xl')}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function Root() {
  const { user, config } = useSession();
  if (config.needsSetup) return <Setup />;
  if (!user) return <Login />;
  return <Layout />;
}

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <Root />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'procedures', element: <Procedures /> },
      { path: 'procedures/:id', element: <ProcedureDetail /> },
      { path: 'versions/:id', element: <VersionPage /> },
      { path: 'runs', element: <Runs /> },
      { path: 'runs/:id', element: <RunPage /> },
      { path: 'units', element: <Units /> },
      { path: 'units/:id', element: <UnitDetail /> },
      { path: 'verification', element: <Verification /> },
      { path: 'equipment', element: <EquipmentList /> },
      { path: 'equipment/:id', element: <EquipmentDetail /> },
      { path: 'anomalies', element: <Anomalies /> },
      { path: 'anomalies/:id', element: <AnomalyDetail /> },
      { path: 'telemetry', element: <Telemetry /> },
      { path: 'admin', element: <Admin /> },
      { path: 'account', element: <Account /> },
      { path: 'guide', element: <Guide /> },
      { path: '*', element: <div className="p-8 text-slate-500">Page not found.</div> },
    ],
  },
];
