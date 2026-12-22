// Who is signed in, app config, and role helpers.
import { createContext, useContext, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api.ts';

export interface User {
  id: string;
  name: string;
  email: string;
  roles: string[];
  active: boolean;
  mustChangePassword: boolean;
}
export interface AppConfig {
  appName: string;
  bannerText: string;
  needsSetup: boolean;
  roles: string[];
  browserDemo: boolean;
  demoAccounts: boolean;
  platform: 'node' | 'browser';
  dbKind: string;
}

interface SessionValue {
  user: User | null;
  config: AppConfig;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children, fallback }: { children: (s: SessionValue) => ReactNode; fallback: ReactNode }) {
  const qc = useQueryClient();
  const cfg = useQuery({ queryKey: ['config'], queryFn: () => api.get<AppConfig>('/api/config') });
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get<{ user: User | null }>('/api/auth/me') });
  if (!cfg.data || !me.data) return <>{fallback}</>;
  const value: SessionValue = {
    user: me.data.user,
    config: cfg.data,
    refresh: async () => {
      await qc.invalidateQueries();
    },
    logout: async () => {
      await api.post('/api/auth/logout');
      localStorage.removeItem('aig-demo-session');
      qc.clear();
      await qc.invalidateQueries();
    },
  };
  return <Ctx.Provider value={value}>{children(value)}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('No session');
  return v;
}

/** The signed-in user (pages under the authenticated layout can assume one). */
export function useUser(): User {
  const { user } = useSession();
  if (!user) throw new Error('Not signed in');
  return user;
}

export function hasRole(u: User | null | undefined, ...roles: string[]) {
  return !!u && roles.some((r) => u.roles.includes(r));
}

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  author: 'Author',
  approver: 'Approver',
  conductor: 'Test Conductor',
  operator: 'Operator',
  qa: 'QA',
  viewer: 'Viewer',
  instrument: 'Instrument / script',
};
