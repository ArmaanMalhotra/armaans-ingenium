import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, createHashRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './styles.css';
import { routes } from './App.tsx';
import { SessionProvider } from './session.tsx';
import { Loading } from './ui.tsx';

const DEMO = import.meta.env.VITE_DEMO === '1';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5_000, retry: (n, e: any) => n < 2 && !(e?.status >= 400 && e?.status < 500), refetchOnWindowFocus: true } },
});

async function start() {
  const root = createRoot(document.getElementById('root')!);
  if (DEMO) {
    const { bootDemo } = await import('./demo/boot.ts');
    const ok = await bootDemo((msg) => root.render(<BootScreen msg={msg} />));
    if (!ok) return;
  }
  const router = DEMO ? createHashRouter(routes) : createBrowserRouter(routes);
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <SessionProvider fallback={<Loading />}>{() => <RouterProvider router={router} />}</SessionProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
}

function BootScreen({ msg }: { msg: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-900 p-6 text-center text-slate-200">
      <svg viewBox="0 0 32 32" className="h-14 w-14">
        <rect width="32" height="32" rx="7" fill="#4f46e5" />
        <path d="M9 23V9h3v14zM15 23l5-14h3l-5 14z" fill="#fff" />
        <circle cx="24.5" cy="22" r="2" fill="#a5b4fc" />
      </svg>
      <div className="text-lg font-semibold text-white">Armaan's Ingenium</div>
      <div className="flex items-center gap-2 text-sm text-slate-400">
        <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
        </svg>
        {msg}
      </div>
      <p className="max-w-md text-xs text-slate-500">The whole app — database included — runs inside your browser. The first load sets up a PostgreSQL database and example data on this device; later visits are instant.</p>
    </div>
  );
}

start();
