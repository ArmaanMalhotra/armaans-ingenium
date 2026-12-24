import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, openBlob } from '../api.ts';
import { ROLE_LABELS, hasRole, useSession, useUser } from '../session.tsx';
import { Badge, Button, Card, Empty, ErrorText, Field, Input, Loading, Modal, PageHeader, Table, cx, fmtBytes, fmtTime, runCode, tdCls } from '../ui.tsx';
import { Code } from './Telemetry.tsx';

const ASSIGNABLE = ['admin', 'author', 'approver', 'conductor', 'operator', 'qa', 'viewer'];

export function Admin() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const isAdmin = hasRole(user, 'admin');
  if (!hasRole(user, 'admin', 'qa')) return <ErrorText error="Admin pages need the Admin or QA role." />;
  const tabs = [
    ...(isAdmin ? [{ key: 'users', label: 'Users' }, { key: 'tokens', label: 'API tokens' }] : []),
    { key: 'audit', label: 'Audit log' },
    { key: 'integrity', label: 'Integrity' },
    ...(isAdmin ? [{ key: 'backups', label: 'Backups' }] : []),
  ];
  const tab = tabs.some((t) => t.key === params.get('tab')) ? params.get('tab')! : tabs[0].key;
  return (
    <div>
      <PageHeader title="Admin" subtitle="Accounts, instruments, audit trail, record integrity and backups." />
      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setParams({ tab: t.key })}
            className={cx(
              '-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium',
              tab === t.key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'users' && <UsersTab />}
      {tab === 'tokens' && <TokensTab />}
      {tab === 'audit' && <AuditTab />}
      {tab === 'integrity' && <IntegrityTab />}
      {tab === 'backups' && <BackupsTab />}
    </div>
  );
}

// ---------------------------------------------------------------- users
function UsersTab() {
  const me = useUser();
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<any[]>('/api/users') });
  const [editing, setEditing] = useState<any | null>(null);
  const [creating, setCreating] = useState(false);
  const people = (users.data ?? []).filter((u) => !u.roles.includes('instrument'));
  return (
    <Card
      title={`People (${people.length})`}
      padded={false}
      actions={
        <Button size="sm" variant="primary" onClick={() => setCreating(true)}>
          + Add user
        </Button>
      }
    >
      {users.isLoading ? (
        <Loading />
      ) : (
        <Table head={['Name', 'Email', 'Roles', 'Status', '']}>
          {people.map((u) => (
            <tr key={u.id} className={cx(!u.active && 'opacity-50')}>
              <td className={cx(tdCls, 'font-medium')}>
                {u.name} {u.id === me.id && <span className="text-xs text-slate-400">(you)</span>}
              </td>
              <td className={cx(tdCls, 'text-slate-600')}>{u.email}</td>
              <td className={tdCls}>
                <div className="flex flex-wrap gap-1">
                  {u.roles.map((r: string) => (
                    <Badge key={r} color={r === 'admin' ? 'purple' : r === 'qa' ? 'amber' : 'gray'}>
                      {ROLE_LABELS[r] ?? r}
                    </Badge>
                  ))}
                </div>
              </td>
              <td className={tdCls}>
                {u.active ? <Badge color="green">Active</Badge> : <Badge>Disabled</Badge>}
                {u.mustChangePassword && (
                  <Badge color="amber" className="ml-1">
                    Temp password
                  </Badge>
                )}
              </td>
              <td className={cx(tdCls, 'text-right')}>
                <Button size="sm" onClick={() => setEditing(u)}>
                  Edit
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <ErrorText error={users.error} />
      <UserModal open={creating} onClose={() => setCreating(false)} />
      <UserModal open={!!editing} user={editing} onClose={() => setEditing(null)} />
    </Card>
  );
}

function UserModal({ open, onClose, user }: { open: boolean; onClose: () => void; user?: any }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<string[]>(['operator']);
  const [password, setPassword] = useState('');
  const [active, setActive] = useState(true);
  const [was, setWas] = useState(false);
  if (open && !was) {
    setWas(true);
    setName(user?.name ?? '');
    setEmail(user?.email ?? '');
    setRoles(user?.roles ?? ['operator']);
    setActive(user?.active ?? true);
    setPassword('');
  }
  if (!open && was) setWas(false);
  const save = useMutation({
    mutationFn: () =>
      user
        ? api.patch(`/api/users/${user.id}`, { name, roles, active, ...(password ? { password } : {}) })
        : api.post('/api/users', { name, email, roles, password }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      onClose();
    },
  });
  const toggle = (r: string) => setRoles((rs) => (rs.includes(r) ? rs.filter((x) => x !== r) : [...rs, r]));
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={user ? `Edit ${user.name}` : 'Add user'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} disabled={!name.trim() || roles.length === 0 || (!user && (!email || password.length < 10))} onClick={() => save.mutate()}>
            {user ? 'Save' : 'Create account'}
          </Button>
        </>
      }
    >
      <Field label="Full name" hint="Shown on every signature in the as-run record.">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      {!user && (
        <Field label="Email">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
      )}
      <div>
        <div className="mb-1 text-sm font-medium text-slate-700">Roles</div>
        <div className="grid grid-cols-2 gap-2">
          {ASSIGNABLE.map((r) => (
            <label key={r} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <input type="checkbox" checked={roles.includes(r)} onChange={() => toggle(r)} />
              {ROLE_LABELS[r] ?? r}
            </label>
          ))}
        </div>
      </div>
      <Field label={user ? 'Reset password (optional)' : 'Temporary password'} hint="At least 10 characters. They'll be asked to change it.">
        <Input type="text" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
      </Field>
      {user && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Account active
        </label>
      )}
      <ErrorText error={save.error} />
    </Modal>
  );
}

// ---------------------------------------------------------------- tokens
function TokensTab() {
  const qc = useQueryClient();
  const tokens = useQuery({ queryKey: ['tokens'], queryFn: () => api.get<any[]>('/api/admin/tokens') });
  const [name, setName] = useState('');
  const [created, setCreated] = useState<{ token: string; name: string } | null>(null);
  const create = useMutation({
    mutationFn: () => api.post<{ id: string; token: string }>('/api/admin/tokens', { name }),
    onSuccess: (r) => {
      setCreated({ token: r.token, name });
      setName('');
      qc.invalidateQueries({ queryKey: ['tokens'] });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.del(`/api/admin/tokens/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tokens'] }),
  });
  return (
    <div className="space-y-4">
      <Card title="New API token">
        <p className="mb-3 text-sm text-slate-600">
          Tokens let scripts, lab instruments, serial bridges or a COSMOS poller publish{' '}
          <Link to="/telemetry" className="text-indigo-600 underline">
            telemetry
          </Link>{' '}
          and record measurements into runs. Each token gets its own instrument account; it can record values and attach files but can never sign a step.
        </p>
        <div className="flex flex-wrap gap-2">
          <Input className="max-w-sm" placeholder="e.g. Bench DMM, Flatsat bridge, COSMOS poller" value={name} onChange={(e) => setName(e.target.value)} />
          <Button variant="primary" busy={create.isPending} disabled={name.trim().length < 2} onClick={() => create.mutate()}>
            Create token
          </Button>
        </div>
        <ErrorText error={create.error} />
        {created && (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3">
            <div className="mb-2 text-sm font-medium text-amber-900">Token for “{created.name}” — copy it now, it will not be shown again.</div>
            <Code text={created.token} />
          </div>
        )}
      </Card>
      <Card title="Tokens" padded={false}>
        {tokens.isLoading ? (
          <Loading />
        ) : (tokens.data ?? []).length === 0 ? (
          <div className="p-4">
            <Empty>No tokens yet.</Empty>
          </div>
        ) : (
          <Table head={['Name', 'Created', 'Last used', 'Status', '']}>
            {(tokens.data ?? []).map((t) => (
              <tr key={t.id} className={cx(t.revoked_at && 'opacity-50')}>
                <td className={cx(tdCls, 'font-medium')}>
                  {t.name}
                  <div className="text-xs text-slate-400">records as “{t.user_name}”</div>
                </td>
                <td className={cx(tdCls, 'text-xs text-slate-600')}>
                  {fmtTime(t.created_at)}
                  <div className="text-slate-400">by {t.created_by_name}</div>
                </td>
                <td className={cx(tdCls, 'text-xs text-slate-600')}>{t.last_used_at ? fmtTime(t.last_used_at) : 'never'}</td>
                <td className={tdCls}>{t.revoked_at ? <Badge>Revoked</Badge> : <Badge color="green">Active</Badge>}</td>
                <td className={cx(tdCls, 'text-right')}>
                  {!t.revoked_at && (
                    <Button
                      size="sm"
                      variant="danger"
                      busy={revoke.isPending && revoke.variables === t.id}
                      onClick={() => confirm(`Revoke “${t.name}”? Scripts using it will stop working immediately.`) && revoke.mutate(t.id)}
                    >
                      Revoke
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
        <ErrorText error={revoke.error} />
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- audit
function AuditTab() {
  const [limit, setLimit] = useState(200);
  const [q, setQ] = useState('');
  const audit = useQuery({ queryKey: ['audit', limit], queryFn: () => api.get<any[]>(`/api/admin/audit?limit=${limit}`) });
  const needle = q.trim().toLowerCase();
  const rows = (audit.data ?? []).filter((r) => !needle || [r.actor_name, r.action, r.entity_type, JSON.stringify(r.details)].some((s) => String(s).toLowerCase().includes(needle)));
  return (
    <Card
      title="Audit log"
      padded={false}
      actions={<Input className="!py-1 text-xs" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} />}
    >
      <p className="border-b border-slate-100 px-4 py-2 text-xs text-slate-500">
        Every significant action, newest first. Append-only and hash-chained — see the Integrity tab to verify it.
      </p>
      {audit.isLoading ? (
        <Loading />
      ) : (
        <Table head={['#', 'Time', 'Who', 'Action', 'Entity', 'Details']}>
          {rows.map((r) => (
            <tr key={r.seq}>
              <td className={cx(tdCls, 'font-mono text-xs text-slate-400')}>{r.seq}</td>
              <td className={cx(tdCls, 'whitespace-nowrap text-xs text-slate-600')}>{fmtTime(r.at, true)}</td>
              <td className={cx(tdCls, 'whitespace-nowrap')}>{r.actor_name}</td>
              <td className={cx(tdCls, 'whitespace-nowrap font-mono text-xs')}>{r.action}</td>
              <td className={cx(tdCls, 'whitespace-nowrap text-xs text-slate-600')}>
                {r.entity_type} <span className="font-mono text-slate-400">{String(r.entity_id).slice(0, 8)}</span>
              </td>
              <td className={cx(tdCls, 'max-w-md break-all font-mono text-[11px] text-slate-500')}>{JSON.stringify(r.details)}</td>
            </tr>
          ))}
        </Table>
      )}
      <ErrorText error={audit.error} />
      {(audit.data ?? []).length >= limit && (
        <div className="border-t border-slate-100 p-3 text-center">
          <Button size="sm" onClick={() => setLimit((l) => Math.min(l * 2, 2000))}>
            Load more
          </Button>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- integrity
function IntegrityTab() {
  const verify = useQuery({ queryKey: ['verify'], queryFn: () => api.get<any>('/api/admin/verify'), enabled: false });
  const d = verify.data;
  const allOk = d && d.audit.ok && d.runs.every((r: any) => r.ok);
  return (
    <div className="space-y-4">
      <Card title="Verify records">
        <p className="mb-3 text-sm text-slate-600">
          Each run's events are chained with SHA-256 starting from the hash of the approved procedure; the audit log is chained the same way. Verification re-computes every hash
          and checks every link — any edit to the database, even by someone bypassing the app, shows up here.
        </p>
        <Button variant="primary" busy={verify.isFetching} onClick={() => verify.refetch()}>
          {d ? 'Verify again' : 'Verify all records'}
        </Button>
        <ErrorText error={verify.error} />
        {d && (
          <div className={cx('mt-4 rounded-lg px-4 py-3 text-sm font-medium', allOk ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800')}>
            {allOk
              ? `✓ All records intact — ${d.audit.checked} audit entries and ${d.runs.length} runs (${d.runs.reduce((s: number, r: any) => s + r.checked, 0)} events) verified.`
              : '✗ Problems found — see below.'}
          </div>
        )}
      </Card>
      {d && (
        <Card title="Results" padded={false}>
          <Table head={['Record', 'Checked', 'Result', 'Problems']}>
            <tr>
              <td className={cx(tdCls, 'font-medium')}>Audit log</td>
              <td className={tdCls}>{d.audit.checked}</td>
              <td className={tdCls}>{d.audit.ok ? <Badge color="green">Intact</Badge> : <Badge color="red">Broken</Badge>}</td>
              <td className={cx(tdCls, 'text-xs text-red-700')}>{d.audit.problems.join(' ')}</td>
            </tr>
            {d.runs.map((r: any) => (
              <tr key={r.runId}>
                <td className={tdCls}>
                  <Link to={`/runs/${r.runId}`} className="font-mono text-xs font-semibold text-indigo-600 hover:underline">
                    {runCode(r.runNo)}
                  </Link>
                </td>
                <td className={tdCls}>{r.checked}</td>
                <td className={tdCls}>{r.ok ? <Badge color="green">Intact</Badge> : <Badge color="red">Broken</Badge>}</td>
                <td className={cx(tdCls, 'text-xs text-red-700')}>{r.problems.join(' ')}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- backups
function BackupsTab() {
  const { config } = useSession();
  const qc = useQueryClient();
  const [full, setFull] = useState(false);
  const [fullErr, setFullErr] = useState<unknown>(null);
  const backups = useQuery({ queryKey: ['backups'], queryFn: () => api.get<any>('/api/admin/backups') });
  const run = useMutation({ mutationFn: () => api.post<{ file: string; bytes: number }>('/api/admin/backups'), onSuccess: () => qc.invalidateQueries({ queryKey: ['backups'] }) });
  const d = backups.data;
  return (
    <Card
      title="Backups"
      actions={
        <>
          <Button size="sm" busy={full} onClick={() => (setFull(true), setFullErr(null), openBlob('/api/admin/backups/full.zip', `ingenium-full-${new Date().toISOString().slice(0, 10)}.zip`).catch(setFullErr).finally(() => setFull(false)))}>
            {d?.dbKind === 'postgres' ? 'Download all files' : 'Download complete backup'}
          </Button>
          <Button size="sm" variant="primary" busy={run.isPending} onClick={() => run.mutate()} disabled={d?.dbKind === 'postgres'}>
            Back up now
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-600">
        {config.browserDemo ? (
          <p>In the browser demo, “Back up now” downloads a snapshot of this device's database (a compressed PostgreSQL data directory).</p>
        ) : d?.dbKind === 'postgres' ? (
          <p>This server uses a PostgreSQL server. Backups are made by the database's own tooling (the “backup” container in docker-compose.yml).</p>
        ) : (
          <p>
            {d?.everyHours === 0 ? (
              <b>Automatic backups are off.</b>
            ) : (
              <>
                The database is backed up every {d?.everyHours ?? '—'} hours into <code>data/backups</code>, on this same computer and <b>without photos</b>. If this computer is lost, so are they.
              </>
            )}{' '}
            Download a
            complete backup (database, photos and files) regularly and keep it somewhere else. <code>npm run restore</code> turns it back into a working server.
          </p>
        )}
        {run.data && (
          <div className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">
            Backup written: {run.data.file} ({fmtBytes(run.data.bytes)})
          </div>
        )}
        <ErrorText error={run.error || backups.error || fullErr} />
        {backups.isLoading ? (
          <Loading />
        ) : (d?.backups ?? []).length === 0 ? (
          <Empty>No backups stored{config.browserDemo ? ' (downloads are saved to your computer)' : ' yet'}.</Empty>
        ) : (
          <Table head={['File', 'Size', 'Created']}>
            {d.backups.map((b: any) => (
              <tr key={b.file}>
                <td className={cx(tdCls, 'font-mono text-xs')}>{b.file}</td>
                <td className={tdCls}>{fmtBytes(b.bytes)}</td>
                <td className={cx(tdCls, 'text-xs')}>{fmtTime(b.createdAt)}</td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </Card>
  );
}
