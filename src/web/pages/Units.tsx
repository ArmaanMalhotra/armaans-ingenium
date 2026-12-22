import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api.ts';
import { hasRole, useUser } from '../session.tsx';
import { Badge, Button, Card, Empty, ErrorText, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Table, Textarea, cx, tdCls } from '../ui.tsx';

export const UNIT_KINDS = ['spacecraft', 'subsystem', 'assembly', 'component', 'gse'] as const;
export const UNIT_STATUSES = ['in_work', 'in_test', 'integrated', 'ready', 'flight', 'hold', 'failed', 'scrapped'] as const;
export const KIND_LABELS: Record<string, string> = { spacecraft: 'Spacecraft', subsystem: 'Subsystem', assembly: 'Assembly', component: 'Component', gse: 'GSE' };
export const STATUS_LABELS: Record<string, string> = {
  in_work: 'In work',
  in_test: 'In test',
  integrated: 'Integrated',
  ready: 'Ready',
  flight: 'Flight',
  hold: 'On hold',
  failed: 'Failed',
  scrapped: 'Scrapped',
};

export interface Unit {
  id: string;
  serial: string;
  partNumber: string;
  name: string;
  kind: string;
  status: string;
  parentId: string | null;
  parentSerial: string | null;
  location: string;
  notes: string;
  openAnomalies: number;
  runCount: number;
  lastRun: { runNo: number; result: string | null; status: string; title: string } | null;
}

export function canEditUnits(u: { roles: string[] }) {
  return hasRole(u as any, 'admin', 'author', 'conductor', 'qa', 'operator');
}

/** Depth-first ordering of units by parent, with depth for indentation. */
function treeOrder(units: Unit[]): { unit: Unit; depth: number }[] {
  const ids = new Set(units.map((u) => u.id));
  const kids = new Map<string | null, Unit[]>();
  for (const u of units) {
    const p = u.parentId && ids.has(u.parentId) ? u.parentId : null;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p)!.push(u);
  }
  const kindRank = (k: string) => UNIT_KINDS.indexOf(k as any);
  for (const list of kids.values()) list.sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || a.serial.localeCompare(b.serial));
  const out: { unit: Unit; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (p: string | null, depth: number) => {
    for (const u of kids.get(p) ?? []) {
      if (seen.has(u.id)) continue;
      seen.add(u.id);
      out.push({ unit: u, depth });
      walk(u.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function Units() {
  const user = useUser();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const units = useQuery({ queryKey: ['units'], queryFn: () => api.get<Unit[]>('/api/units') });

  const rows = useMemo(() => {
    const list = units.data ?? [];
    const needle = q.trim().toLowerCase();
    if (!needle) return treeOrder(list);
    return list
      .filter((u) => [u.serial, u.name, u.partNumber, u.location, u.kind, u.status].some((s) => (s ?? '').toLowerCase().includes(needle)))
      .map((unit) => ({ unit, depth: 0 }));
  }, [units.data, q]);

  return (
    <div>
      <PageHeader
        title="Hardware"
        subtitle="Serial-numbered units, how they are assembled, and their test history."
        actions={
          canEditUnits(user) && (
            <Button variant="primary" onClick={() => setAdding(true)}>
              + Add unit
            </Button>
          )
        }
      />
      <div className="mb-3 flex">
        <Input className="max-w-xs" placeholder="Search serial, name, part number…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Card padded={false}>
        {units.isLoading ? (
          <Loading />
        ) : units.error ? (
          <div className="p-4">
            <ErrorText error={units.error} />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-4">
            <Empty>{q ? 'No units match.' : 'No hardware yet. Add your spacecraft and its parts to track serial numbers and test history.'}</Empty>
          </div>
        ) : (
          <Table head={['Serial', 'Name', 'Part number', 'Kind', 'Status', 'Location', 'Anomalies', 'Last run']}>
            {rows.map(({ unit: u, depth }) => (
              <tr key={u.id} className="hover:bg-slate-50">
                <td className={cx(tdCls, 'whitespace-nowrap')}>
                  <div className="flex items-center" style={{ paddingLeft: depth * 20 }}>
                    {depth > 0 && <span className="mr-1.5 text-slate-300">└</span>}
                    <Link to={`/units/${u.id}`} className="font-mono text-xs font-semibold text-indigo-600 hover:underline">
                      {u.serial}
                    </Link>
                  </div>
                </td>
                <td className={tdCls}>
                  <Link to={`/units/${u.id}`} className="text-slate-800 hover:text-indigo-600">
                    {u.name}
                  </Link>
                </td>
                <td className={cx(tdCls, 'whitespace-nowrap text-xs text-slate-600')}>{u.partNumber || '—'}</td>
                <td className={cx(tdCls, 'text-xs text-slate-600')}>{KIND_LABELS[u.kind] ?? u.kind}</td>
                <td className={tdCls}>
                  <StatusBadge status={u.status} />
                </td>
                <td className={cx(tdCls, 'text-xs text-slate-600')}>{u.location || '—'}</td>
                <td className={tdCls}>{u.openAnomalies > 0 ? <Badge color="red">{u.openAnomalies} open</Badge> : <span className="text-slate-300">0</span>}</td>
                <td className={cx(tdCls, 'whitespace-nowrap')}>
                  {u.lastRun ? (
                    <span className="flex items-center gap-1.5 text-xs">
                      <StatusBadge status={u.lastRun.result ?? u.lastRun.status} />
                      <span className="text-slate-400">#{u.lastRun.runNo}</span>
                    </span>
                  ) : (
                    <span className="text-xs text-slate-300">none</span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <UnitFormModal open={adding} onClose={() => setAdding(false)} units={units.data ?? []} />
    </div>
  );
}

/** Create (no `unit`) or edit (with `unit`) a hardware unit. */
export function UnitFormModal({ open, onClose, units, unit }: { open: boolean; onClose: () => void; units: Unit[]; unit?: Unit }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const blank = { serial: '', partNumber: '', name: '', kind: 'component', status: 'in_work', parentId: '', location: '', notes: '', reason: '' };
  const [f, setF] = useState(blank);
  const [lastOpen, setLastOpen] = useState(false);
  if (open && !lastOpen) {
    setLastOpen(true);
    setF(
      unit
        ? { serial: unit.serial, partNumber: unit.partNumber, name: unit.name, kind: unit.kind, status: unit.status, parentId: unit.parentId ?? '', location: unit.location, notes: unit.notes, reason: '' }
        : blank,
    );
  }
  if (!open && lastOpen) setLastOpen(false);
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const save = useMutation({
    mutationFn: async () => {
      const body: any = { serial: f.serial, partNumber: f.partNumber, name: f.name, kind: f.kind, status: f.status, parentId: f.parentId || null, location: f.location, notes: f.notes };
      if (unit) return api.patch(`/api/units/${unit.id}`, { ...body, reason: f.reason || undefined });
      return api.post('/api/units', body);
    },
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ['units'] });
      qc.invalidateQueries({ queryKey: ['unit'] });
      onClose();
      if (!unit && r?.id) nav(`/units/${r.id}`);
    },
  });

  const parents = units.filter((u) => u.id !== unit?.id && u.kind !== 'component');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={unit ? `Edit ${unit.serial}` : 'Add hardware unit'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} disabled={!f.serial.trim() || !f.name.trim()} onClick={() => save.mutate()}>
            {unit ? 'Save changes' : 'Add unit'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Serial number">
          <Input value={f.serial} onChange={set('serial')} placeholder="e.g. EPS-FM-0001" autoFocus />
        </Field>
        <Field label="Part number">
          <Input value={f.partNumber} onChange={set('partNumber')} placeholder="e.g. DS-EPS-200 rev C" />
        </Field>
        <Field label="Name" className="sm:col-span-2">
          <Input value={f.name} onChange={set('name')} placeholder="e.g. EPS board" />
        </Field>
        <Field label="Kind">
          <Select value={f.kind} onChange={set('kind')}>
            {UNIT_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Status">
          <Select value={f.status} onChange={set('status')}>
            {UNIT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Installed in" hint="The assembly or spacecraft this unit is part of.">
          <Select value={f.parentId} onChange={set('parentId')}>
            <option value="">— not installed —</option>
            {parents.map((p) => (
              <option key={p.id} value={p.id}>
                {p.serial} · {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Location">
          <Input value={f.location} onChange={set('location')} placeholder="e.g. Clean room bench 2" />
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <Textarea value={f.notes} onChange={set('notes')} />
        </Field>
        {unit && (
          <Field label="Reason for change" hint="Recorded in the unit's configuration history." className="sm:col-span-2">
            <Input value={f.reason} onChange={set('reason')} placeholder="e.g. Reworked per AR-0002" />
          </Field>
        )}
      </div>
      <ErrorText error={save.error} />
    </Modal>
  );
}
