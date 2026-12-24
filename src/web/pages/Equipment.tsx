import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api.ts';
import { hasRole, useUser } from '../session.tsx';
import { Badge, Button, Card, Empty, ErrorText, Field, Input, Loading, Modal, PageHeader, StatusBadge, Table, Textarea, cx, fmtTime, runCode, tdCls } from '../ui.tsx';

export interface EquipmentItem {
  id: string;
  assetId: string;
  name: string;
  serial: string;
  calRequired: boolean;
  calDue: string;
  location: string;
  notes: string;
  retired: boolean;
  cal: 'ok' | 'due_soon' | 'expired' | 'unknown' | 'not_required';
}

export function CalBadge({ e }: { e: Pick<EquipmentItem, 'cal' | 'retired'> }) {
  if (e.retired) return <Badge>Retired</Badge>;
  if (e.cal === 'ok') return <Badge color="green">In calibration</Badge>;
  if (e.cal === 'due_soon') return <Badge color="amber">Due within 30 days</Badge>;
  if (e.cal === 'expired') return <Badge color="red">Calibration expired</Badge>;
  if (e.cal === 'unknown') return <Badge color="red">No calibration date</Badge>;
  return <Badge>Calibration not required</Badge>;
}

const canEdit = (u: any) => hasRole(u, 'admin', 'qa', 'conductor');

export function EquipmentList() {
  const user = useUser();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const list = useQuery({ queryKey: ['equipment'], queryFn: () => api.get<EquipmentItem[]>('/api/equipment') });
  const needle = q.trim().toLowerCase();
  const rows = (list.data ?? []).filter((e) => !needle || [e.assetId, e.name, e.serial, e.location].some((s) => s.toLowerCase().includes(needle)));
  return (
    <div>
      <PageHeader
        title="Test equipment"
        subtitle="Instruments and their calibration. A run for record refuses an instrument that is out of calibration unless QA accepts it."
        actions={
          canEdit(user) && (
            <Button variant="primary" onClick={() => setAdding(true)}>
              + Add equipment
            </Button>
          )
        }
      />
      <div className="mb-3 flex">
        <Input className="max-w-xs" placeholder="Search asset ID, name, serial…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Card padded={false}>
        {list.isLoading ? (
          <Loading />
        ) : list.error ? (
          <div className="p-4">
            <ErrorText error={list.error} />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-4">
            <Empty>{q ? 'No equipment matches.' : 'No equipment yet. Add your multimeters, supplies and shakers once, then pick them when a run starts.'}</Empty>
          </div>
        ) : (
          <Table head={['Asset ID', 'Name', 'Serial', 'Calibration', 'Due', 'Location']}>
            {rows.map((e) => (
              <tr key={e.id} className={cx('hover:bg-slate-50', e.retired && 'opacity-60')}>
                <td className={cx(tdCls, 'whitespace-nowrap')}>
                  <Link to={`/equipment/${e.id}`} className="font-mono text-xs font-semibold text-indigo-600 hover:underline">
                    {e.assetId}
                  </Link>
                </td>
                <td className={tdCls}>{e.name}</td>
                <td className={cx(tdCls, 'text-xs text-slate-600')}>{e.serial || '—'}</td>
                <td className={tdCls}>
                  <CalBadge e={e} />
                </td>
                <td className={cx(tdCls, 'whitespace-nowrap text-xs')}>{e.calRequired ? e.calDue || '—' : '—'}</td>
                <td className={cx(tdCls, 'text-xs text-slate-600')}>{e.location || '—'}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {adding && <EquipmentForm onClose={() => setAdding(false)} />}
    </div>
  );
}

function EquipmentForm({ item, onClose }: { item?: EquipmentItem; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    assetId: item?.assetId ?? '',
    name: item?.name ?? '',
    serial: item?.serial ?? '',
    calRequired: item?.calRequired ?? true,
    calDue: item?.calDue ?? '',
    location: item?.location ?? '',
    notes: item?.notes ?? '',
    retired: item?.retired ?? false,
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const save = useMutation({
    // Only what was changed here, so an old page cannot bring back a retired instrument.
    mutationFn: () => (item ? api.patch(`/api/equipment/${item.id}`, Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== (item as any)[k]))) : api.post('/api/equipment', f)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['equipment'] });
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={item ? `Edit ${item.assetId}` : 'Add test equipment'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} disabled={!f.assetId.trim() || !f.name.trim()} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Asset ID">
          <Input autoFocus value={f.assetId} onChange={set('assetId')} placeholder="e.g. LAB-DMM-05" />
        </Field>
        <Field label="Manufacturer serial">
          <Input value={f.serial} onChange={set('serial')} />
        </Field>
        <Field label="Name / model" className="sm:col-span-2">
          <Input value={f.name} onChange={set('name')} placeholder="e.g. Digital multimeter (Fluke 87V)" />
        </Field>
        <Field label="Calibration due" hint={f.calRequired ? 'Usable through this day.' : undefined}>
          <Input type="date" disabled={!f.calRequired} value={f.calDue} onChange={set('calDue')} />
        </Field>
        <Field label="Location">
          <Input value={f.location} onChange={set('location')} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
          <input type="checkbox" checked={!f.calRequired} onChange={(e) => setF({ ...f, calRequired: !e.target.checked })} /> Calibration not required (indication only)
        </label>
        {item && (
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
            <input type="checkbox" checked={f.retired} onChange={(e) => setF({ ...f, retired: e.target.checked })} /> Retired (cannot be used in new runs)
          </label>
        )}
        <Field label="Notes" className="sm:col-span-2">
          <Textarea value={f.notes} onChange={set('notes')} />
        </Field>
      </div>
      <ErrorText error={save.error} />
    </Modal>
  );
}

const FIELD_LABEL: Record<string, string> = { assetId: 'asset ID', name: 'name', serial: 'serial', calRequired: 'calibration required', calDue: 'calibration due', location: 'location', notes: 'notes', retired: 'retired' };

export function EquipmentDetail() {
  const { id } = useParams();
  const user = useUser();
  const [editing, setEditing] = useState(false);
  const data = useQuery({
    queryKey: ['equipment', id],
    queryFn: () => api.get<{ equipment: EquipmentItem; runs: any[]; history: any[] }>(`/api/equipment/${id}`),
  });
  if (data.isLoading) return <Loading />;
  if (!data.data) return <ErrorText error={data.error} />;
  const { equipment: e, runs, history } = data.data;
  const show = (v: unknown) => (v === true ? 'yes' : v === false ? 'no' : v === '' ? 'empty' : String(v));
  return (
    <div>
      <PageHeader
        crumbs={[{ label: 'Test equipment', to: '/equipment' }, { label: e.assetId }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{e.assetId}</span>
            <CalBadge e={e} />
          </span>
        }
        subtitle={[e.name, e.serial && `S/N ${e.serial}`, e.calRequired && e.calDue && `calibration due ${e.calDue}`, e.location].filter(Boolean).join(' · ')}
        actions={
          canEdit(user) && (
            <Button variant="primary" onClick={() => setEditing(true)}>
              Edit
            </Button>
          )
        }
      />
      {e.notes && <p className="mb-4 whitespace-pre-wrap text-sm text-slate-700">{e.notes}</p>}
      <div className="space-y-4">
        <Card title={`Runs that used it (${runs.length})`} padded={runs.length === 0}>
          {runs.length === 0 ? (
            <p className="text-sm text-slate-500">Not used in a run yet. If this instrument is ever found out of tolerance, every affected run and unit is listed here.</p>
          ) : (
            <Table head={['Run', 'Unit', 'Result', 'Started', 'Cal due at the time']}>
              {runs.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className={tdCls}>
                    <Link to={`/runs/${r.id}`} className="font-mono text-xs font-semibold text-indigo-600 hover:underline">
                      {runCode(r.runNo)}
                    </Link>
                    <span className="ml-2 text-slate-700">{r.title}</span>
                    {r.dryRun && (
                      <Badge color="purple" className="ml-1.5">
                        Dry run
                      </Badge>
                    )}
                  </td>
                  <td className={cx(tdCls, 'font-mono text-xs')}>
                    {r.unitId ? (
                      <Link to={`/units/${r.unitId}`} className="text-indigo-600 hover:underline">
                        {r.unitSerial}
                      </Link>
                    ) : (
                      r.unitSerial || '—'
                    )}
                  </td>
                  <td className={tdCls}>
                    <StatusBadge status={r.result ?? r.status} />
                  </td>
                  <td className={cx(tdCls, 'whitespace-nowrap text-xs text-slate-600')}>{fmtTime(r.startedAt)}</td>
                  <td className={cx(tdCls, 'text-xs')}>
                    {r.calDueThen || '—'}
                    {r.override && <div className="text-amber-700">QA accepted: {r.override}</div>}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <Card title="Changes">
          <ul className="space-y-2 text-sm">
            {history.map((h, i) => (
              <li key={i}>
                <span className="text-slate-800">
                  {h.action === 'equipment.created'
                    ? 'Added to the list'
                    : Object.entries(h.changes ?? {})
                        .map(([k, c]: any) => `${FIELD_LABEL[k] ?? k}: ${show(c.from)} → ${show(c.to)}`)
                        .join('; ')}
                </span>
                <span className="ml-2 text-xs text-slate-500">
                  {h.actorName} · {fmtTime(h.at)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {editing && <EquipmentForm item={e} onClose={() => setEditing(false)} />}
    </div>
  );
}
