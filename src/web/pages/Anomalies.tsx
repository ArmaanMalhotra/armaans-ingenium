import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api.ts';
import { hasRole, useUser } from '../session.tsx';
import { Button, Card, Empty, ErrorText, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Table, Textarea, cx, fmtAgo, runCode, tdCls } from '../ui.tsx';

export const DISPOSITION_LABELS: Record<string, string> = {
  use_as_is: 'Use as is',
  rework: 'Rework',
  repair: 'Repair',
  retest: 'Retest',
  scrap: 'Scrap',
  return_to_vendor: 'Return to vendor',
};

export function canOpenAnomaly(u: { roles: string[] }) {
  return hasRole(u as any, 'admin', 'author', 'conductor', 'qa', 'operator', 'approver');
}

type Filter = 'active' | 'closed' | 'all';

export function Anomalies() {
  const user = useUser();
  const [filter, setFilter] = useState<Filter>('active');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ['anomalies', 'all'], queryFn: () => api.get<any[]>('/api/anomalies') });

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (list.data ?? []).filter((a) => {
      if (filter === 'active' && a.status === 'closed') return false;
      if (filter === 'closed' && a.status !== 'closed') return false;
      if (!needle) return true;
      return [a.code, a.title, a.unitSerial, a.description].some((s) => String(s ?? '').toLowerCase().includes(needle));
    });
  }, [list.data, filter, q]);

  return (
    <div>
      <PageHeader
        title="Anomalies"
        subtitle="Discrepancies found during build and test, worked to a disposition and closure."
        actions={
          canOpenAnomaly(user) && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              + New anomaly
            </Button>
          )
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(['active', 'closed', 'all'] as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={cx(
              'rounded-full px-3 py-1 text-sm font-medium ring-1 ring-inset',
              filter === f ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50',
            )}
          >
            {f === 'active' ? 'Active' : f === 'closed' ? 'Closed' : 'All'}
          </button>
        ))}
        <Input className="ml-auto max-w-xs" placeholder="Search anomalies…" value={q} onChange={(e) => setQ(e.target.value)} />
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
            <Empty>{filter === 'active' ? 'No open anomalies. 🎉' : 'No anomalies match.'}</Empty>
          </div>
        ) : (
          <Table head={['ID', 'Title', 'Severity', 'Status', 'Unit', 'Found in', 'Opened']}>
            {rows.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50">
                <td className={cx(tdCls, 'whitespace-nowrap font-mono text-xs')}>
                  <Link to={`/anomalies/${a.id}`} className="font-semibold text-indigo-600 hover:underline">
                    {a.code}
                  </Link>
                </td>
                <td className={tdCls}>
                  <Link to={`/anomalies/${a.id}`} className="font-medium text-slate-800 hover:text-indigo-600">
                    {a.title}
                  </Link>
                  {a.disposition && <div className="text-xs text-slate-500">Disposition: {DISPOSITION_LABELS[a.disposition] ?? a.disposition}</div>}
                </td>
                <td className={tdCls}>
                  <StatusBadge status={a.severity} />
                </td>
                <td className={tdCls}>
                  <StatusBadge status={a.status} />
                </td>
                <td className={cx(tdCls, 'whitespace-nowrap font-mono text-xs')}>
                  {a.unitId ? (
                    <Link to={`/units/${a.unitId}`} className="hover:text-indigo-600">
                      {a.unitSerial}
                    </Link>
                  ) : (
                    '—'
                  )}
                </td>
                <td className={cx(tdCls, 'whitespace-nowrap text-xs')}>
                  {a.runId ? (
                    <Link to={`/runs/${a.runId}`} className="text-indigo-600 hover:underline">
                      {runCode(a.runNo)}
                      {a.stepNumber ? ` step ${a.stepNumber}` : ''}
                    </Link>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className={cx(tdCls, 'whitespace-nowrap text-xs text-slate-600')}>
                  {fmtAgo(a.openedAt)}
                  <div className="text-slate-400">{a.openedBy}</div>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <NewAnomalyModal open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

/** Open a new anomaly report. Pre-fill unit/run/step when opened from elsewhere. */
export function NewAnomalyModal({
  open,
  onClose,
  unitId,
  runId,
  stepKey,
  stepNumber,
  defaultTitle,
}: {
  open: boolean;
  onClose: () => void;
  unitId?: string | null;
  runId?: string | null;
  stepKey?: string | null;
  stepNumber?: string | null;
  defaultTitle?: string;
}) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState('major');
  const [unit, setUnit] = useState('');
  const [wasOpen, setWasOpen] = useState(false);
  if (open && !wasOpen) {
    setWasOpen(true);
    setTitle(defaultTitle ?? '');
    setDescription('');
    setSeverity('major');
    setUnit(unitId ?? '');
  }
  if (!open && wasOpen) setWasOpen(false);
  const units = useQuery({ queryKey: ['units'], queryFn: () => api.get<any[]>('/api/units'), enabled: open && !unitId && !runId });

  const create = useMutation({
    mutationFn: () =>
      api.post<{ id: string; code: string }>('/api/anomalies', {
        title,
        description,
        severity,
        unitId: unitId ?? (unit || null),
        runId: runId ?? null,
        stepKey: stepKey ?? null,
        stepNumber: stepNumber ?? null,
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['anomalies'] });
      qc.invalidateQueries({ queryKey: ['unit'] });
      qc.invalidateQueries({ queryKey: ['units'] });
      onClose();
      nav(`/anomalies/${r.id}`);
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Open anomaly report"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" busy={create.isPending} disabled={title.trim().length < 3} onClick={() => create.mutate()}>
            Open anomaly
          </Button>
        </>
      }
    >
      <Field label="Title" hint="One line: what was observed, where.">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="e.g. 3V3 rail reads 3.05 V at TP10 (limit 3.135 V)" />
      </Field>
      <Field label="Description">
        <Textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What happened, conditions, immediate actions taken…" />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Severity" hint="Critical puts the unit on hold.">
          <Select value={severity} onChange={(e) => setSeverity(e.target.value)}>
            <option value="minor">Minor</option>
            <option value="major">Major</option>
            <option value="critical">Critical</option>
          </Select>
        </Field>
        {!unitId && !runId && (
          <Field label="Unit (optional)">
            <Select value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="">— none —</option>
              {(units.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.serial} · {u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      {(runId || stepNumber) && <p className="text-xs text-slate-500">Linked to {stepNumber ? `step ${stepNumber} of ` : ''}this run.</p>}
      <ErrorText error={create.error} />
    </Modal>
  );
}
