import type { EquipmentItem } from './Equipment.tsx';
import { PHASES, PHASE_LABELS, type Phase } from '../../shared/run.ts';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api.ts';
import { hasRole, useUser } from '../session.tsx';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorText,
  Field,
  Input,
  Loading,
  Modal,
  PageHeader,
  Select,
  StatusBadge,
  Table,
  Textarea,
  fmtTime,
  runCode,
  tdCls,
} from '../ui.tsx';

export interface Approval {
  id: string;
  versionId: string;
  reviewRound: number;
  userId: string;
  userName: string;
  role: string;
  decision: 'approve' | 'reject';
  comment: string;
  contentHash: string;
  signedAt: string;
}

export interface VersionSummary {
  id: string;
  procedureId: string;
  versionNo: number;
  status: 'draft' | 'in_review' | 'released' | 'superseded';
  contentHash: string;
  changeSummary: string | null;
  basedOnVersionId: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  submittedBy: string | null;
  submittedByName: string | null;
  submittedAt: string | null;
  reviewRound: number;
  releasedAt: string | null;
  supersededAt: string | null;
  lockedBy: string | null;
  lockedByName: string | null;
  approvals?: Approval[];
}

export interface RunSummary {
  id: string;
  runNo: number;
  title: string;
  unitSerial: string;
  dryRun: boolean;
  versionNo: number;
  status: string;
  result: string | null;
  startedAt: string;
  endedAt: string | null;
  startedByName: string;
}

interface ProcedureData {
  redlinesNotReleased: { runNo: number; runId: string; step: string; reason: string }[];
  procedure: { id: string; number: string; title: string; description: string; createdByName: string; createdAt: string };
  versions: VersionSummary[];
  runs: RunSummary[];
}

export function ProcedureDetail() {
  const { id = '' } = useParams();
  const user = useUser();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [startOpen, setStartOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const q = useQuery({ queryKey: ['procedure', id], queryFn: () => api.get<ProcedureData>(`/api/procedures/${id}`) });

  const newRevision = useMutation({
    mutationFn: () => api.post<{ id: string }>(`/api/procedures/${id}/drafts`, {}),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['procedure', id] });
      qc.invalidateQueries({ queryKey: ['procedures'] });
      nav(`/versions/${r.id}`);
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorText error={q.error ?? 'Not found'} />;
  const { procedure: p, versions, runs, redlinesNotReleased: missing } = q.data;
  const released = versions.find((v) => v.status === 'released');
  const open = versions.find((v) => v.status === 'draft' || v.status === 'in_review');
  const isAuthor = hasRole(user, 'author');
  const isConductor = hasRole(user, 'conductor');

  return (
    <div className="space-y-5">
      <PageHeader
        crumbs={[{ label: 'Procedures', to: '/procedures' }, { label: p.number }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-indigo-700">{p.number}</span>
            <span>{p.title}</span>
          </span>
        }
        subtitle={
          <span>
            {released ? (
              <>
                Released <Badge color="green">v{released.versionNo}</Badge> {fmtTime(released.releasedAt)}
              </>
            ) : (
              'No released version yet'
            )}
            {' · '}created by {p.createdByName}
          </span>
        }
        actions={
          <>
            {isAuthor && !editing && (
              <Button variant="ghost" onClick={() => setEditing(true)}>
                Edit details
              </Button>
            )}
            {isAuthor &&
              (open ? (
                <Link to={`/versions/${open.id}`}>
                  <Button>
                    Open v{open.versionNo} ({open.status === 'draft' ? 'draft' : 'in review'})
                  </Button>
                </Link>
              ) : (
                <Button busy={newRevision.isPending} onClick={() => newRevision.mutate()}>
                  Start new revision
                </Button>
              ))}
            {isConductor && (
              <Button variant="primary" size="lg" onClick={() => setStartOpen(true)} disabled={versions.length === 0}>
                ▶ Start run
              </Button>
            )}
          </>
        }
      />
      {newRevision.error && (
        <ErrorText
          error={
            newRevision.error instanceof ApiError && newRevision.error.status === 409 && open
              ? `${newRevision.error.message}`
              : newRevision.error
          }
        />
      )}

      {editing ? (
        <EditDetails procedure={p} onDone={() => setEditing(false)} />
      ) : (
        p.description && (
          <Card>
            <p className="whitespace-pre-wrap text-sm text-slate-700">{p.description}</p>
          </Card>
        )
      )}

      {missing.length > 0 && released && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <b>
            {missing.length} approved change{missing.length === 1 ? ' is' : 's are'} not in v{released.versionNo}.
          </b>{' '}
          Anyone who runs it now gets the old text. {open ? `Finish v${open.versionNo}` : 'Start a new revision'} to bring {missing.length === 1 ? 'it' : 'them'} in.
          <ul className="mt-1 list-disc pl-5 text-xs">
            {missing.slice(0, 6).map((r, i) => (
              <li key={i}>
                Step {r.step}: {r.reason} (
                <Link to={`/runs/${r.runId}`} className="underline">
                  {runCode(r.runNo)}
                </Link>
                )
              </li>
            ))}
            {missing.length > 6 && <li>and {missing.length - 6} more</li>}
          </ul>
        </div>
      )}

      <Card title="Versions" padded={false}>
        {versions.length === 0 ? (
          <div className="p-4">
            <Empty>No versions.</Empty>
          </div>
        ) : (
          <Table head={['Version', 'Status', 'Approvals', 'Change summary', 'Updated', '']}>
            {versions.map((v) => {
              const round = (v.approvals ?? []).filter((a) => a.reviewRound === v.reviewRound);
              return (
                <tr key={v.id} className="hover:bg-slate-50">
                  <td className={tdCls}>
                    <Link to={`/versions/${v.id}`} className="font-semibold text-indigo-700 hover:underline">
                      v{v.versionNo}
                    </Link>
                  </td>
                  <td className={tdCls}>
                    <StatusBadge status={v.status} />
                    {v.lockedByName && v.status === 'draft' && <div className="mt-1 text-xs text-amber-700">✎ {v.lockedByName} editing</div>}
                  </td>
                  <td className={tdCls}>
                    <div className="flex flex-wrap gap-1">
                      {round.length === 0 && <span className="text-xs text-slate-400">—</span>}
                      {round.map((a) => (
                        <Badge key={a.id} color={a.decision === 'approve' ? 'green' : 'red'}>
                          {a.decision === 'approve' ? '✓' : '✕'} {a.userName} ({a.role === 'qa' ? 'QA' : 'Approver'})
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td className={tdCls}>
                    <span className="line-clamp-2 max-w-md text-xs text-slate-600">{v.changeSummary || <span className="text-slate-400">—</span>}</span>
                  </td>
                  <td className={tdCls}>
                    <span className="whitespace-nowrap text-xs text-slate-500">{fmtTime(v.releasedAt ?? v.submittedAt ?? v.updatedAt)}</span>
                  </td>
                  <td className={tdCls}>
                    <Link to={`/versions/${v.id}`} className="text-xs font-medium text-indigo-600 hover:underline">
                      {v.status === 'draft' && isAuthor ? 'Edit' : 'View'} →
                    </Link>
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>

      <Card title={`Runs (${runs.length})`} padded={false}>
        {runs.length === 0 ? (
          <div className="p-4">
            <Empty>This procedure has not been run yet.</Empty>
          </div>
        ) : (
          <Table head={['Run', 'Title', 'Unit', 'Version', 'Status', 'Started', 'By']}>
            {runs.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className={tdCls}>
                  <Link to={`/runs/${r.id}`} className="font-mono text-sm font-semibold text-indigo-700 hover:underline">
                    {runCode(r.runNo)}
                  </Link>
                  {r.dryRun && (
                    <Badge color="purple" className="ml-1">
                      Dry run
                    </Badge>
                  )}
                </td>
                <td className={tdCls}>
                  <Link to={`/runs/${r.id}`} className="text-slate-800 hover:text-indigo-700">
                    {r.title}
                  </Link>
                </td>
                <td className={tdCls}>
                  <span className="font-mono text-xs">{r.unitSerial || '—'}</span>
                </td>
                <td className={tdCls}>v{r.versionNo}</td>
                <td className={tdCls}>
                  <span className="flex gap-1">
                    <StatusBadge status={r.status} />
                    {r.result && r.status === 'completed' && <StatusBadge status={r.result} />}
                  </span>
                </td>
                <td className={tdCls}>
                  <span className="whitespace-nowrap text-xs text-slate-500">{fmtTime(r.startedAt)}</span>
                </td>
                <td className={tdCls}>
                  <span className="text-xs text-slate-600">{r.startedByName}</span>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <StartRunDialog open={startOpen} onClose={() => setStartOpen(false)} procedureId={id} versions={versions} missing={missing.length} />
    </div>
  );
}

function EditDetails({ procedure, onDone }: { procedure: ProcedureData['procedure']; onDone: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState(procedure.title);
  const [description, setDescription] = useState(procedure.description);
  const save = useMutation({
    mutationFn: () => api.patch(`/api/procedures/${procedure.id}`, { title, description }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['procedure', procedure.id] });
      qc.invalidateQueries({ queryKey: ['procedures'] });
      onDone();
    },
  });
  return (
    <Card title="Edit procedure details">
      <div className="space-y-3">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Description">
          <Textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <ErrorText error={save.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onDone}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} disabled={!title.trim()} onClick={() => save.mutate()}>
            Save
          </Button>
        </div>
      </div>
    </Card>
  );
}

interface UnitOption {
  id: string;
  serial: string;
  name: string;
  partNumber: string;
  status: string;
}

interface EquipRow {
  equipmentId?: string;
  calOverride?: string;
  name: string;
  id: string;
  calDue: string;
}

/** Start a run of a procedure version: pick version, unit under test, test equipment. */
export function StartRunDialog({
  open,
  onClose,
  procedureId,
  versions,
  retestOf,
  missing = 0,
}: {
  open: boolean;
  onClose: () => void;
  procedureId: string;
  versions: VersionSummary[];
  /** The run re-tests this anomaly, on the same unit. */
  retestOf?: { id: string; code: string; title: string; unitId: string | null; unitSerial: string | null; phase?: Phase; equipment?: EquipRow[] };
  /** Approved redlines that the released version does not have. */
  missing?: number;
}) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const runnable = versions;
  const released = versions.find((v) => v.status === 'released');
  const [versionId, setVersionId] = useState('');
  const [unitMode, setUnitMode] = useState<'list' | 'free'>('list');
  const [unitId, setUnitId] = useState('');
  const [serial, setSerial] = useState('');
  const [title, setTitle] = useState('');
  const [dryRun, setDryRun] = useState(false);
  const [equipment, setEquipment] = useState<EquipRow[]>([]);
  const [phase, setPhase] = useState<Phase | ''>('');
  const [baseline, setBaseline] = useState('auto');
  const [qa, setQa] = useState({ email: '', password: '' });
  const user = useUser();
  const units = useQuery({ queryKey: ['units'], queryFn: () => api.get<UnitOption[]>('/api/units'), enabled: open });
  const registry = useQuery({ queryKey: ['equipment'], queryFn: () => api.get<EquipmentItem[]>('/api/equipment'), enabled: open });
  const unitRuns = useQuery({ queryKey: ['unit', unitId], queryFn: () => api.get<any>(`/api/units/${unitId}`), enabled: open && unitMode === 'list' && !!unitId });
  const comparable = ((unitId && unitRuns.data?.runs) || []).filter((r: any) => r.status === 'completed' && !r.dry_run);
  const autoBaseline = comparable.filter((r: any) => r.phase === 'baseline' && r.result === 'pass').sort((a: any, b: any) => b.run_no - a.run_no)[0];
  // Does this procedure have a limit that only works with a baseline?
  const needsBaseline = useQuery({
    queryKey: ['version-shift', versionId],
    queryFn: async () => {
      const v = await api.get<any>(`/api/versions/${versionId}`);
      const fields = ((v.version?.content ?? v.content)?.sections ?? []).flatMap((s: any) => s.steps.flatMap((t: any) => t.inputs));
      return { shift: fields.some((f: any) => f.maxShiftPct !== undefined), numbers: fields.some((f: any) => f.type === 'number') };
    },
    enabled: open && !!versionId,
  });
  const noBaseline = needsBaseline.data?.shift && phase !== 'baseline' && (baseline === 'none' || (baseline === 'auto' && !autoBaseline));

  useEffect(() => {
    if (open) {
      setVersionId(released?.id ?? versions[0]?.id ?? '');
      setUnitId(retestOf?.unitId ?? '');
      setSerial('');
      setTitle(retestOf ? `Retest for ${retestOf.code}: ${retestOf.title}`.slice(0, 200) : '');
      setQa({ email: '', password: '' });
      setDryRun(!released);
      // A retest normally repeats the same setup. The calibration of each instrument is checked again.
      setEquipment((retestOf?.equipment ?? []).map(({ equipmentId, name, id, calDue }) => ({ equipmentId, name, id, calDue })));
      setPhase(retestOf?.phase ?? '');
      setBaseline('auto');
      setUnitMode('list');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, procedureId]);

  const chosen = versions.find((v) => v.id === versionId);
  const forcedDry = !!chosen && chosen.status !== 'released';
  const effectiveDry = forcedDry || dryRun;

  const start = useMutation({
    mutationFn: () =>
      api.post<{ id: string; runNo: number }>('/api/runs', {
        versionId,
        title: title.trim() || undefined,
        unitId: unitMode === 'list' && unitId ? unitId : undefined,
        unitSerial: unitMode === 'free' ? serial.trim() : '',
        equipment: equipment
          .filter((e) => e.name.trim())
          .map((e) => ({ name: e.name.trim(), id: e.id.trim(), calDue: e.calDue.trim(), equipmentId: e.equipmentId, calOverride: e.calOverride?.trim() || undefined })),
        phase: phase || undefined,
        baselineRunId: baseline === 'auto' ? undefined : baseline === 'none' ? null : baseline,
        dryRun: effectiveDry,
        retestOf: retestOf?.id,
        qa: !hasRole(user, 'qa') && qa.email.trim() && qa.password ? { email: qa.email.trim(), password: qa.password } : undefined,
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['procedure', procedureId] });
      qc.invalidateQueries({ queryKey: ['runs'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
      nav(`/runs/${r.id}`);
    },
  });

  const today = new Date().toISOString().slice(0, 10);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={retestOf ? `Start a retest for ${retestOf.code}` : 'Start a run'}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={start.isPending} disabled={!versionId} onClick={() => start.mutate()}>
            {effectiveDry ? 'Start dry run' : 'Start run for record'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Procedure version">
          <Select value={versionId} onChange={(e) => setVersionId(e.target.value)}>
            {runnable.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.versionNo} — {v.status.replace('_', ' ')}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Run title (optional)" hint="Defaults to the procedure number and title.">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. EM unit — post-rework retest" />
        </Field>
      </div>
      {missing > 0 && !forcedDry && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {missing} approved change{missing === 1 ? ' from an earlier run is' : 's from earlier runs are'} not in this version yet. They are listed on the procedure page.
        </div>
      )}
      {forcedDry && (
        <div className="rounded-lg border border-purple-200 bg-purple-50 px-3 py-2 text-sm text-purple-900">
          v{chosen?.versionNo} is <b>{chosen?.status.replace('_', ' ')}</b>, not released. It can only be run as a <b>dry run</b> (to rehearse or validate the procedure); dry
          runs are watermarked "not for record".
        </div>
      )}

      <div>
        <div className="mb-1 flex items-center justify-between">
          <span className="text-sm font-medium text-slate-700">Unit under test</span>
          {!retestOf?.unitId && <button className="text-xs text-indigo-600 hover:underline" onClick={() => (setUnitMode(unitMode === 'list' ? 'free' : 'list'), setUnitId(''), setBaseline('auto'))}>
            {unitMode === 'list' ? 'Type a serial number instead' : 'Pick from tracked hardware'}
          </button>}
        </div>
        {unitMode === 'list' ? (
          <Select value={unitId} disabled={!!retestOf?.unitId} onChange={(e) => (setUnitId(e.target.value), setBaseline('auto'))}>
            <option value="">— No specific unit —</option>
            {(units.data ?? [])
              .filter((u) => u.status !== 'scrapped')
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.serial} — {u.name}
                  {u.partNumber ? ` (${u.partNumber})` : ''}
                </option>
              ))}
          </Select>
        ) : (
          <Input value={serial} onChange={(e) => setSerial(e.target.value)} placeholder="Serial number" />
        )}
        <p className="mt-1 text-xs text-slate-500">Linking a tracked unit adds this run to its configuration history.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Test phase (optional)" hint="Mark the first good functional test as the baseline.">
          <Select value={phase} onChange={(e) => setPhase(e.target.value as Phase | '')}>
            <option value="">— Not set —</option>
            {PHASES.map((p) => (
              <option key={p} value={p}>
                {PHASE_LABELS[p]}
              </option>
            ))}
          </Select>
        </Field>
        {unitMode === 'list' && unitId && (
          <Field label="Compare measurements with">
            <Select value={baseline} onChange={(e) => setBaseline(e.target.value)}>
              <option value="auto">{autoBaseline ? `Latest baseline (${runCode(autoBaseline.run_no)})` : 'Latest baseline (this unit has none yet)'}</option>
              {comparable.map((r: any) => (
                <option key={r.id} value={r.id}>
                  {runCode(r.run_no)} — {r.title}
                </option>
              ))}
              <option value="none">Nothing</option>
            </Select>
          </Field>
        )}
      </div>
      {noBaseline && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This procedure limits how far some values may move from the baseline, and there is no baseline to compare with. Those limits will not be checked.
        </div>
      )}

      <div>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium text-slate-700">Test equipment</span>
          <span className="flex items-center gap-1">
            {(registry.data ?? []).some((r) => !r.retired) && (
              <Select
                className="w-auto max-w-64 py-1 text-xs"
                aria-label="Add from the equipment list"
                value=""
                onChange={(ev) => {
                  const r = registry.data!.find((x) => x.id === ev.target.value);
                  if (r) setEquipment([...equipment, { equipmentId: r.id, name: r.name, id: r.assetId, calDue: r.calDue }]);
                }}
              >
                <option value="">+ Add from the list…</option>
                {registry
                  .data!.filter((r) => !r.retired && !equipment.some((e) => e.equipmentId === r.id))
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.assetId} — {r.name}
                      {r.cal === 'expired' ? ' (calibration expired)' : r.cal === 'unknown' ? ' (no calibration date)' : ''}
                    </option>
                  ))}
              </Select>
            )}
            <Button size="sm" variant="ghost" onClick={() => setEquipment([...equipment, { name: '', id: '', calDue: '' }])}>
              + Type one in
            </Button>
          </span>
        </div>
        {equipment.length === 0 ? (
          <p className={needsBaseline.data?.numbers && !effectiveDry ? 'rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900' : 'text-xs text-slate-500'}>{needsBaseline.data?.numbers && !effectiveDry ? 'This procedure records measurements. List the instruments, or the report cannot show what measured them. You can also add them during the run.' : 'List the instruments, so the report shows what was used and when its calibration ran out.'}</p>
        ) : (
          <div className="space-y-2">
            {equipment.map((e, i) => {
              const listed = e.equipmentId ? registry.data?.find((r) => r.id === e.equipmentId) : undefined;
              const overdue = listed ? listed.cal === 'expired' || listed.cal === 'unknown' : !!e.calDue && e.calDue < today;
              const set = (patch: Partial<EquipRow>) => setEquipment(equipment.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div key={i} className="grid grid-cols-12 items-center gap-2">
                  <Input className="col-span-12 sm:col-span-5" placeholder="Name / model" disabled={!!listed} value={e.name} onChange={(ev) => set({ name: ev.target.value })} />
                  <Input className="col-span-5 sm:col-span-3" placeholder="Asset ID" disabled={!!listed} value={e.id} onChange={(ev) => set({ id: ev.target.value })} />
                  <Input
                    className={`col-span-5 sm:col-span-3 ${overdue ? 'ring-red-400' : ''}`}
                    type="date"
                    title="Calibration due"
                    disabled={!!listed}
                    value={e.calDue}
                    onChange={(ev) => set({ calDue: ev.target.value })}
                  />
                  <button className="col-span-2 text-sm text-slate-400 hover:text-red-600 sm:col-span-1" onClick={() => setEquipment(equipment.filter((_, j) => j !== i))} aria-label="Remove">
                    ✕
                  </button>
                  {overdue && (
                    <div className="col-span-12 -mt-1 space-y-1 text-xs text-red-600">
                      <div>
                        {listed?.cal === 'unknown' ? 'No calibration date is recorded.' : 'Calibration is overdue.'}
                        {!effectiveDry && !hasRole(user, 'qa') && ' Use another instrument, or have QA accept it below.'}
                      </div>
                      {!effectiveDry && <Input value={e.calOverride ?? ''} placeholder="QA: why is it acceptable to use? (goes in the record)" onChange={(ev) => set({ calOverride: ev.target.value })} />}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {!effectiveDry && !hasRole(user, 'qa') && equipment.some((e) => e.calOverride?.trim()) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="mb-2 text-sm text-amber-900">QA signs here to accept the equipment above. This does not sign you out.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input aria-label="QA email" type="email" autoComplete="off" placeholder="QA email" value={qa.email} onChange={(e) => setQa({ ...qa, email: e.target.value })} />
            <Input aria-label="QA password" type="password" autoComplete="new-password" placeholder="QA password" value={qa.password} onChange={(e) => setQa({ ...qa, password: e.target.value })} />
          </div>
        </div>
      )}
      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-0.5" checked={effectiveDry} disabled={forcedDry} onChange={(e) => setDryRun(e.target.checked)} />
        <span>
          Dry run <span className="text-slate-500">— a rehearsal that is not part of the official record.</span>
        </span>
      </label>
      <ErrorText error={start.error} />
    </Modal>
  );
}
