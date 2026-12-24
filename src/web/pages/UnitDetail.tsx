import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, openBlob } from '../api.ts';
import { useUser } from '../session.tsx';
import { Badge, Button, Card, Empty, ErrorText, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Table, Textarea, cx, fmtTime, runCode, tdCls } from '../ui.tsx';
import { KIND_LABELS, STATUS_LABELS, UNIT_STATUSES, UnitFormModal, canEditUnits, type Unit } from './Units.tsx';
import { HardwareLog } from './HardwareLog.tsx';
import { Siblings, UnitTrends } from './UnitTrends.tsx';
import { sendFile } from '../files.ts';
import { PHASE_LABELS } from '../../shared/run.ts';
import { NewAnomalyModal, canOpenAnomaly } from './Anomalies.tsx';

interface HistoryEvent {
  id: string;
  at: string;
  type: string;
  actorName: string;
  details: any;
}

export function UnitDetail() {
  const { id } = useParams();
  const user = useUser();
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['unit', id], queryFn: () => api.get<any>(`/api/units/${id}`) });
  const allUnits = useQuery({ queryKey: ['units'], queryFn: () => api.get<Unit[]>('/api/units') });
  const [editing, setEditing] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [anomalyOpen, setAnomalyOpen] = useState(false);
  const [note, setNote] = useState('');
  const [packing, setPacking] = useState(false);
  const [packErr, setPackErr] = useState<unknown>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['unit'] });
    qc.invalidateQueries({ queryKey: ['units'] });
  };
  const addNote = useMutation({
    mutationFn: () => api.post(`/api/units/${id}/notes`, { text: note }),
    onSuccess: () => {
      setNote('');
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (reason: string) => api.patch(`/api/units/${id}`, { parentId: null, reason }),
    onSuccess: refresh,
  });

  if (data.isLoading) return <Loading />;
  if (data.error) return <ErrorText error={data.error} />;
  const { unit, ancestors, children, history, runs, anomalies, partAnomalies, partRuns, documents } = data.data as {
    documents: UnitDocument[];
    partAnomalies: any[];
    partRuns: any[];
    unit: Unit;
    ancestors: { id: string; serial: string; name: string }[];
    children: Unit[];
    history: HistoryEvent[];
    runs: any[];
    anomalies: any[];
  };
  const editable = canEditUnits(user);

  return (
    <div>
      <PageHeader
        crumbs={[{ label: 'Hardware', to: '/units' }, ...ancestors.map((a) => ({ label: a.serial, to: `/units/${a.id}` })), { label: unit.serial }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{unit.serial}</span>
            <StatusBadge status={unit.status} />
            {partAnomalies.length > 0 && <Badge color="amber">{partAnomalies.length} open on installed parts</Badge>}
            {unit.openAnomalies > 0 && <Badge color="red">{unit.openAnomalies} open anomal{unit.openAnomalies === 1 ? 'y' : 'ies'}</Badge>}
          </span>
        }
        subtitle={
          <>
            {unit.name} · {KIND_LABELS[unit.kind] ?? unit.kind}
            {unit.partNumber && <> · P/N {unit.partNumber}</>}
          </>
        }
        actions={
          <>
          <Button busy={packing} onClick={() => (setPacking(true), setPackErr(null), openBlob(`/api/units/${unit.id}/package.zip`, `${unit.serial}_data-package.zip`).catch(setPackErr).finally(() => setPacking(false)))}>
            Data package
          </Button>
          {editable && (
            <>
              <Button onClick={() => setStatusOpen(true)}>Change status</Button>
              <Button onClick={() => setInstallOpen(true)}>{unit.parentId ? 'Move' : 'Install'}</Button>
              {unit.parentId && (
                <Button
                  busy={remove.isPending}
                  onClick={() => {
                    const reason = prompt(`Remove ${unit.serial} from ${unit.parentSerial}? Reason:`);
                    if (reason !== null) remove.mutate(reason || 'Removed');
                  }}
                >
                  Remove from {unit.parentSerial}
                </Button>
              )}
              <Button variant="primary" onClick={() => setEditing(true)}>
                Edit
              </Button>
            </>
          )}
          </>
        }
      />
      <ErrorText error={remove.error ?? packErr} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Details">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              <Detail label="Installed in">
                {unit.parentId ? (
                  <Link to={`/units/${unit.parentId}`} className="font-mono text-indigo-600 hover:underline">
                    {unit.parentSerial}
                  </Link>
                ) : (
                  '—'
                )}
              </Detail>
              <Detail label="Location">{unit.location || '—'}</Detail>
              <Detail label="Runs">{unit.runCount}</Detail>
              <Detail label="Requirements">
                <Link to={`/verification?unit=${unit.id}`} className="text-indigo-600 hover:underline">
                  Verification matrix
                </Link>
              </Detail>
              {unit.notes && (
                <div className="col-span-full">
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Notes</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap text-slate-800">{unit.notes}</dd>
                </div>
              )}
            </dl>
          </Card>

          <Card title={`Installed parts (${children.length})`} padded={children.length === 0}>
            {children.length === 0 ? (
              <p className="text-sm text-slate-500">Nothing is installed in this unit.</p>
            ) : (
              <Table head={['Serial', 'Name', 'Kind', 'Status', 'Anomalies']}>
                {children.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className={tdCls}>
                      <Link to={`/units/${c.id}`} className="font-mono text-xs font-semibold text-indigo-600 hover:underline">
                        {c.serial}
                      </Link>
                    </td>
                    <td className={tdCls}>{c.name}</td>
                    <td className={cx(tdCls, 'text-xs text-slate-600')}>{KIND_LABELS[c.kind] ?? c.kind}</td>
                    <td className={tdCls}>
                      <StatusBadge status={c.status} />
                    </td>
                    <td className={tdCls}>{c.openAnomalies > 0 ? <Badge color="red">{c.openAnomalies}</Badge> : <span className="text-slate-300">0</span>}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          {(partAnomalies.length > 0 || partRuns.length > 0) && (
            <Card title="Tests and open anomalies of installed parts">
              {partAnomalies.length > 0 && (
                <ul className="mb-3 space-y-1 text-sm">
                  {partAnomalies.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-2">
                      <Link to={`/anomalies/${a.id}`} className="font-mono text-xs font-semibold text-indigo-600 hover:underline">
                        AR-{String(a.number).padStart(4, '0')}
                      </Link>
                      <span className="font-mono text-xs text-slate-500">{a.serial}</span>
                      <span className="min-w-0 flex-1 truncate text-slate-800">{a.title}</span>
                      <StatusBadge status={a.severity} />
                      <StatusBadge status={a.status} />
                    </li>
                  ))}
                </ul>
              )}
              <ul className="space-y-1 text-sm">
                {partRuns.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2">
                    <Link to={`/runs/${r.id}`} className="font-mono text-xs font-semibold text-indigo-600 hover:underline">
                      {runCode(r.run_no)}
                    </Link>
                    <span className="font-mono text-xs text-slate-500">{r.serial}</span>
                    <span className="min-w-0 flex-1 truncate text-slate-800">{r.title}</span>
                    <StatusBadge status={r.result ?? r.status} />
                  </li>
                ))}
              </ul>
              {partRuns.length === 30 && <p className="mt-2 text-xs text-slate-500">The latest 30 runs are shown.</p>}
            </Card>
          )}

          <Card title={`Test history (${runs.length})`} padded={runs.length === 0}>
            {runs.length === 0 ? (
              <p className="text-sm text-slate-500">No runs yet. Pick this unit when you start a run and it shows up here.</p>
            ) : (
              <Table head={['Run', 'Procedure', 'Status', 'Result', 'Started']}>
                {runs.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className={cx(tdCls, 'whitespace-nowrap')}>
                      <Link to={`/runs/${r.id}`} className="font-mono text-xs font-semibold text-indigo-600 hover:underline">
                        {runCode(r.run_no)}
                      </Link>
                      {r.retest_of && (
                        <Badge color="indigo" className="ml-1.5">
                          Retest
                        </Badge>
                      )}
                      {r.dry_run && (
                        <Badge color="purple" className="ml-1.5">
                          Dry run
                        </Badge>
                      )}
                    </td>
                    <td className={tdCls}>
                      <div className="text-slate-800">{r.title}</div>
                      <div className="text-xs text-slate-500">
                        {r.procedure_number} v{r.version_no}
                        {r.phase && ` · ${PHASE_LABELS[r.phase as keyof typeof PHASE_LABELS]}`}
                        {r.typed_serial && ' · serial typed by hand before this unit was registered'}
                      </div>
                    </td>
                    <td className={tdCls}>
                      <StatusBadge status={r.status} />
                    </td>
                    <td className={tdCls}>{r.result ? <StatusBadge status={r.result} /> : <span className="text-slate-300">—</span>}</td>
                    <td className={cx(tdCls, 'whitespace-nowrap text-xs text-slate-600')}>{fmtTime(r.started_at)}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          <UnitTrends unitId={unit.id} />
          {unit.partNumber && <Siblings unitId={unit.id} partNumber={unit.partNumber} />}

          <Card
            title={`Anomalies (${anomalies.length})`}
            padded={anomalies.length === 0}
            actions={
              canOpenAnomaly(user) && (
                <Button size="sm" variant="danger" onClick={() => setAnomalyOpen(true)}>
                  Open anomaly
                </Button>
              )
            }
          >
            {anomalies.length === 0 ? (
              <p className="text-sm text-slate-500">No anomalies recorded against this unit.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {anomalies.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                    <Link to={`/anomalies/${a.id}`} className="font-mono text-xs font-semibold text-indigo-600 hover:underline">
                      AR-{String(a.number).padStart(4, '0')}
                    </Link>
                    <span className="min-w-0 flex-1 truncate text-slate-800">{a.title}</span>
                    <StatusBadge status={a.severity} />
                    <StatusBadge status={a.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Documents unitId={unit.id} documents={documents} canEdit={user.roles.some((r) => r !== 'viewer' && r !== 'instrument')} onChange={refresh} />
          <HardwareLog unitId={unit.id} />
          <Card title="Configuration history">
            {user.roles.some((r) => r !== 'viewer') && (
              <div className="mb-4 space-y-2">
                <Textarea rows={2} placeholder="Add a note (firmware loaded, rework done, moved to TVAC…)" value={note} onChange={(e) => setNote(e.target.value)} />
                <div className="flex justify-end">
                  <Button size="sm" variant="primary" busy={addNote.isPending} disabled={!note.trim()} onClick={() => addNote.mutate()}>
                    Add note
                  </Button>
                </div>
                <ErrorText error={addNote.error} />
              </div>
            )}
            {history.length === 0 ? (
              <Empty>No history yet.</Empty>
            ) : (
              <ol className="relative space-y-4 border-l border-slate-200 pl-4">
                {history.map((h) => (
                  <li key={h.id} className="relative">
                    <span className={cx('absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white', dotColor(h.type))} />
                    <div className="text-sm text-slate-800">{describe(h)}</div>
                    <div className="text-xs text-slate-500">
                      {h.actorName} · {fmtTime(h.at)}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>

      <UnitFormModal open={editing} onClose={() => setEditing(false)} units={allUnits.data ?? []} unit={unit} />
      <StatusModal open={statusOpen} onClose={() => setStatusOpen(false)} unit={unit} onDone={refresh} />
      <InstallModal open={installOpen} onClose={() => setInstallOpen(false)} unit={unit} units={allUnits.data ?? []} onDone={refresh} />
      <NewAnomalyModal open={anomalyOpen} onClose={() => setAnomalyOpen(false)} unitId={unit.id} />
    </div>
  );
}

interface UnitDocument {
  id: string;
  attachmentId: string;
  filename: string;
  mime: string;
  note: string;
  by: string;
  at: string;
}

/** Files from outside the app that go into this unit's data package. */
function Documents({ unitId, documents, canEdit, onChange }: { unitId: string; documents: UnitDocument[]; canEdit: boolean; onChange: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState('');
  const add = useMutation({
    mutationFn: async () => {
      for (const f of files) {
        await api.post(`/api/units/${unitId}/files`, { ...(await sendFile(f, true)), note });
        setFiles((l) => l.filter((x) => x !== f)); // a second try only sends what is left
      }
    },
    onSuccess: () => setNote(''),
    onSettled: onChange,
  });
  const withdraw = useMutation({ mutationFn: (b: { documentId: string; reason: string }) => api.post(`/api/units/${unitId}/files/withdraw`, b), onSuccess: onChange });
  return (
    <Card title={`Documents (${documents.length})`}>
      {documents.length === 0 && <p className="text-sm text-slate-500">Add certificates, lab reports or drawings. They go into the data package.</p>}
      <ul className="space-y-2 text-sm">
        {documents.map((d) => (
          <li key={d.id}>
            <button className="break-all text-left text-indigo-600 hover:underline" onClick={() => openBlob(`/api/attachments/${d.attachmentId}`, d.mime.startsWith('image/') ? undefined : d.filename).catch(() => {})}>
              {d.filename}
            </button>
            {d.note && <div className="text-xs text-slate-600">{d.note}</div>}
            <div className="flex gap-2 text-xs text-slate-500">
              {d.by} · {fmtTime(d.at)}
              {canEdit && (
                <button
                  className="text-slate-400 hover:text-red-600 hover:underline"
                  onClick={() => {
                    const reason = prompt(`Take ${d.filename} out of the data package? The history keeps it. Reason:`);
                    if (reason?.trim()) withdraw.mutate({ documentId: d.id, reason });
                  }}
                >
                  Withdraw
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
          <input key={documents.length} type="file" multiple aria-label="Documents" className="w-full text-sm" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
          {files.length > 0 && (
            <div className="flex gap-2">
              <Input aria-label="Note about the documents" placeholder="Note, e.g. vibration lab report" value={note} onChange={(e) => setNote(e.target.value)} />
              <Button variant="primary" busy={add.isPending} onClick={() => add.mutate()}>
                Add
              </Button>
            </div>
          )}
        </div>
      )}
      <ErrorText error={add.error ?? withdraw.error} />
    </Card>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-800">{children}</dd>
    </div>
  );
}

function dotColor(type: string) {
  if (type.startsWith('anomaly_opened')) return 'bg-red-500';
  if (type.startsWith('anomaly_closed')) return 'bg-emerald-500';
  if (type.startsWith('run_')) return 'bg-sky-500';
  if (type === 'status_changed') return 'bg-amber-500';
  if (type.includes('install') || type.includes('removed')) return 'bg-indigo-500';
  if (type === 'note') return 'bg-slate-400';
  return 'bg-slate-300';
}

const st = (s: string) => STATUS_LABELS[s] ?? s;

function describe(h: HistoryEvent): ReactNode {
  const d = h.details ?? {};
  const unitLink = (id: string, serial: string) =>
    id ? (
      <Link to={`/units/${id}`} className="font-mono text-indigo-600 hover:underline">
        {serial}
      </Link>
    ) : (
      <span className="font-mono">{serial}</span>
    );
  const runLink = () =>
    d.runId ? (
      <Link to={`/runs/${d.runId}`} className="font-mono text-indigo-600 hover:underline">
        {runCode(d.runNo)}
      </Link>
    ) : (
      'a run'
    );
  const reason = d.reason ? <span className="text-slate-500"> — {d.reason}</span> : null;
  switch (h.type) {
    case 'created':
      return (
        <>
          Created as <b>{st(d.status)}</b> {d.partNumber ? <>(P/N {d.partNumber})</> : null}
        </>
      );
    case 'updated':
      return (
        <>
          Updated{' '}
          {Object.entries(d.changes ?? {}).map(([k, c]: [string, any], i) => (
            <span key={k}>
              {i > 0 && ', '}
              <b>{k}</b>{' '}
              {k === 'Notes' ? (
                'edited'
              ) : (
                <>
                  <span className="text-slate-500 line-through">{String(c.from ?? '') || '∅'}</span> → {String(c.to ?? '') || '∅'}
                </>
              )}
            </span>
          ))}
          {reason}
        </>
      );
    case 'status_changed':
      return (
        <>
          Status <b>{st(d.from)}</b> → <b>{st(d.to)}</b>
          {reason}
        </>
      );
    case 'installed':
      return (
        <>
          Installed in {unitLink(d.parentId, d.parentSerial)}
          {reason}
        </>
      );
    case 'removed':
      return (
        <>
          Removed from {unitLink(d.parentId, d.parentSerial)}
          {reason}
        </>
      );
    case 'document':
      return (
        <>
          Document added: <b>{d.filename}</b>
          {d.note && <span className="text-slate-500"> — {d.note}</span>}
        </>
      );
    case 'document_withdrawn':
      return (
        <>
          Document withdrawn: <b>{d.filename}</b>
          {reason}
        </>
      );
    case 'child_installed':
      return (
        <>
          {unitLink(d.childId, d.childSerial)} installed
          {reason}
        </>
      );
    case 'child_removed':
      return (
        <>
          {unitLink(d.childId, d.childSerial)} removed
          {reason}
        </>
      );
    case 'run_started':
      return (
        <>
          {runLink()} started — {d.procedure} v{d.versionNo}
          {d.dryRun && ' (dry run)'}
        </>
      );
    case 'run_completed':
      return (
        <>
          {runLink()} completed{' '}
          {d.result && <StatusBadge status={d.result} className="ml-1" />}
          {d.dryRun && ' (dry run)'}
        </>
      );
    case 'run_aborted':
      return <>{runLink()} aborted</>;
    case 'anomaly_opened':
      return (
        <>
          Anomaly{' '}
          <Link to={`/anomalies/${d.anomalyId}`} className="font-mono text-indigo-600 hover:underline">
            {d.code}
          </Link>{' '}
          opened ({d.severity}): {d.title}
        </>
      );
    case 'anomaly_closed':
      return (
        <>
          Anomaly{' '}
          <Link to={`/anomalies/${d.anomalyId}`} className="font-mono text-indigo-600 hover:underline">
            {d.code}
          </Link>{' '}
          closed{d.disposition ? ` (${String(d.disposition).replace(/_/g, ' ')})` : ''}
        </>
      );
    case 'note':
      return <span className="whitespace-pre-wrap">📝 {d.text}</span>;
    default:
      return h.type.replace(/_/g, ' ');
  }
}

function StatusModal({ open, onClose, unit, onDone }: { open: boolean; onClose: () => void; unit: Unit; onDone: () => void }) {
  const [status, setStatus] = useState(unit.status);
  const [reason, setReason] = useState('');
  const [was, setWas] = useState(false);
  if (open && !was) {
    setWas(true);
    setStatus(unit.status);
    setReason('');
  }
  if (!open && was) setWas(false);
  const save = useMutation({
    mutationFn: () => api.patch(`/api/units/${unit.id}`, { status, reason: reason || undefined }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Change status of ${unit.serial}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} disabled={status === unit.status} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-2">
        {UNIT_STATUSES.map((s) => (
          <button
            key={s}
            onClick={() => setStatus(s)}
            className={cx('rounded-lg px-3 py-1.5 text-sm ring-1 ring-inset', status === s ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50')}
          >
            {STATUS_LABELS[s]}
          </button>
        ))}
      </div>
      <Field label="Reason" hint="Recorded in the configuration history.">
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <ErrorText error={save.error} />
    </Modal>
  );
}

function InstallModal({ open, onClose, unit, units, onDone }: { open: boolean; onClose: () => void; unit: Unit; units: Unit[]; onDone: () => void }) {
  const [parent, setParent] = useState('');
  const [reason, setReason] = useState('');
  const [was, setWas] = useState(false);
  if (open && !was) {
    setWas(true);
    setParent(unit.parentId ?? '');
    setReason('');
  }
  if (!open && was) setWas(false);
  const save = useMutation({
    mutationFn: () => api.patch(`/api/units/${unit.id}`, { parentId: parent || null, reason: reason || undefined }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  const options = units.filter((u) => u.id !== unit.id && u.kind !== 'component');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Install ${unit.serial}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} disabled={(parent || null) === (unit.parentId ?? null)} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <Field label="Install into">
        <Select value={parent} onChange={(e) => setParent(e.target.value)}>
          <option value="">— not installed —</option>
          {options.map((u) => (
            <option key={u.id} value={u.id}>
              {u.serial} · {u.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Reason">
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Integration per traveler step 12" />
      </Field>
      <ErrorText error={save.error} />
    </Modal>
  );
}
