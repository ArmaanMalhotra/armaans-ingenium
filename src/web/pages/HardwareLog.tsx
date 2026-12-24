import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api.ts';
import { sendFile } from '../files.ts';
import { AttachmentTile } from './run/StepCard.tsx';
import { hasRole, useUser } from '../session.tsx';
import { torqueOk, type LogLine, type LogSummary } from '../../shared/hardware-log.ts';
import { parseNumber } from '../../shared/limits.ts';
import type { EquipmentItem } from './Equipment.tsx';
import { Badge, Button, Card, ErrorText, Field, Input, Modal, Select, cx, fmtTime, runCode } from '../ui.tsx';

const TITLE: Record<string, string> = { mate: 'Mated', demate: 'Demated', mate_limit: 'Mate limit set', torque: 'Torque', hours: 'Operating time' };

/** Connector mates, torque and operating hours of one unit. */
export function HardwareLog({ unitId, runId, compact }: { unitId: string; runId?: string; compact?: boolean }) {
  const user = useUser();
  const qc = useQueryClient();
  const [adding, setAdding] = useState<{ kind: string; item?: string } | null>(null);
  const [voiding, setVoiding] = useState<LogLine | null>(null);
  const [reason, setReason] = useState('');
  const [all, setAll] = useState(false);
  const log = useQuery({ queryKey: ['hwlog', unitId], queryFn: () => api.get<LogSummary & { reworked: number }>(`/api/units/${unitId}/log`) });
  const add = useMutation({
    mutationFn: async ({ photos, ...b }: any) => {
      const files = [];
      for (const f of photos ?? []) files.push(await sendFile(f));
      return api.post(`/api/units/${unitId}/log`, { ...b, ...(files.length ? { files } : {}), runId });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hwlog', unitId] });
      setAdding(null);
      setVoiding(null);
    },
  });
  const can = hasRole(user, 'operator', 'conductor', 'qa');
  const d = log.data;
  if (!d) return <ErrorText error={log.error} />;
  const lines = all ? d.lines : d.lines.slice(0, compact ? 4 : 8);
  return (
    <Card
      title="Hardware log"
      actions={
        can && (
          <Button size="sm" onClick={() => (add.reset(), setAdding({ kind: 'mate' }))}>
            Add entry
          </Button>
        )
      }
    >
      {!d.lines.length && <p className="text-sm text-slate-500">Log connector mates, torque and operating hours here as they happen.</p>}
      {d.connectors.length > 0 && (
        <ul className="space-y-1.5 text-sm">
          {d.connectors.map((c) => (
            <li key={c.item} className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-slate-800">{c.item}</span>
              {c.lastAt && <Badge color={c.mated ? 'green' : 'gray'}>{c.mated ? 'Mated' : 'Demated'}</Badge>}
              <span className={cx('text-xs', c.limit !== null && c.mates >= c.limit ? 'font-semibold text-red-700' : c.limit !== null && c.mates >= 0.8 * c.limit ? 'text-amber-700' : 'text-slate-500')}>
                {c.mates}
                {c.limit !== null && ` of ${c.limit}`} mate{c.mates === 1 && c.limit === null ? '' : 's'}
              </span>
              {c.unchecked && c.mates > 0 && <span className="text-xs text-amber-700">not checked by a second person</span>}
              {can && (
                <Button size="sm" variant="ghost" className="ml-auto" busy={add.isPending} onClick={() => add.mutate({ kind: c.mated ? 'demate' : 'mate', item: c.item })}>
                  {c.mated ? 'Demate' : 'Mate'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {(d.hours > 0 || d.fasteners.length > 0) && (
        <p className="mt-2 text-xs text-slate-600">
          {d.hours > 0 && `${d.hours} operating hours. `}
          {d.fasteners.length > 0 && `${d.fasteners.length} fastener${d.fasteners.length === 1 ? '' : 's'} torqued, ${d.fasteners.filter((f) => f.rework).length} reworked, ${d.fasteners.filter((f) => f.ok === false).length} out of range.`}
        </p>
      )}
      {d.reworked > 0 && (
        <p className={cx('mt-2 rounded-lg px-3 py-2 text-xs', d.reworked > 20 ? 'bg-red-50 text-red-800' : 'bg-slate-50 text-slate-600')}>
          <b>
            {d.reworked} fastener{d.reworked === 1 ? '' : 's'} reworked
          </b>{' '}
          on this unit and its parts. On SpaceX rideshare, more than 20 reworked after environmental testing means another vibration test for the payload (guide V11, section 5.2.1; some fasteners are exempt).
        </p>
      )}
      {!adding && !voiding && <ErrorText error={add.error} />}
      {lines.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100 text-xs">
          {lines.map((e) => (
            <li key={e.id} className="py-1.5">
              <div className={cx('text-slate-800', e.voided && 'text-slate-400 line-through')}>
                {TITLE[e.kind]}
                {e.item && <b className="ml-1 font-mono">{e.item}</b>}
                {e.kind === 'mate_limit' && `: ${e.value}`}
                {e.kind === 'hours' && `: ${e.value} h`}
                {e.kind === 'torque' && (
                  <>
                    : {e.value} {e.valueUnit}
                    {(e.min !== null || e.max !== null) && ` (target ${e.min ?? '…'} to ${e.max ?? '…'})`}
                    {torqueOk(e) === false && <span className="font-semibold text-red-700"> out of range</span>}
                    {e.rework && ' · rework'} · {e.equipment?.id}
                  </>
                )}
                {e.note && <span className="text-slate-500"> · {e.note}</span>}
              </div>
              {e.files.length > 0 && (
                <div className="my-1 flex flex-wrap gap-1.5">
                  {e.files.map((f) => (
                    <AttachmentTile key={f.attachmentId} a={f} />
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-2 text-slate-500">
                {e.actorName} · {fmtTime(e.at)}
                {e.runNo && ` · ${runCode(e.runNo)}`}
                {e.checkedBy && <span className="text-emerald-700">✓ checked by {e.checkedBy}</span>}
                {e.voided && (
                  <span>
                    struck out by {e.voided.by}: {e.voided.reason}
                  </span>
                )}
                {can && !e.voided && e.kind !== 'mate_limit' && !e.checkedBy && e.actorId !== user.id && (
                  <button className="text-indigo-600 hover:underline" onClick={() => add.mutate({ kind: 'check', refId: e.id })}>
                    I checked this
                  </button>
                )}
                {can && !e.voided && (
                  <button className="text-slate-400 hover:text-red-600 hover:underline" onClick={() => (add.reset(), setReason(''), setVoiding(e))}>
                    Strike out
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {d.lines.length > lines.length && (
        <button className="mt-2 text-xs text-indigo-600 hover:underline" onClick={() => setAll(true)}>
          Show all {d.lines.length}
        </button>
      )}
      {adding && <EntryForm start={adding} busy={add.isPending} error={add.error} known={[...d.connectors, ...d.fasteners].map((x) => x.item)} last={d.lines.find((l) => l.kind === 'torque' && !l.voided)} onClose={() => setAdding(null)} onSave={(b) => add.mutate(b)} />}
      <Modal
        open={!!voiding}
        onClose={() => setVoiding(null)}
        title="Strike out this entry"
        footer={
          <>
            <Button onClick={() => setVoiding(null)}>Cancel</Button>
            <Button variant="danger" busy={add.isPending} disabled={reason.trim().length < 3} onClick={() => add.mutate({ kind: 'void', refId: voiding!.id, note: reason })}>
              Strike out
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">The entry stays visible with your name and reason, and stops counting.</p>
        <Field label="Reason">
          <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <ErrorText error={add.error} />
      </Modal>
    </Card>
  );
}

function EntryForm({ start, busy, error, known, last, onClose, onSave }: { last?: { valueUnit: string; min: number | null; max: number | null; equipment: { id: string } | null }; start: { kind: string; item?: string }; busy: boolean; error: unknown; known: string[]; onClose: () => void; onSave: (b: any) => void }) {
  const [f, setF] = useState({ kind: start.kind, item: start.item ?? '', value: '', valueUnit: last?.valueUnit || 'N·m', min: String(last?.min ?? ''), max: String(last?.max ?? ''), rework: false, equipmentId: '', note: '' });
  const [sure, setSure] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const tools = useQuery({ queryKey: ['equipment'], queryFn: () => api.get<EquipmentItem[]>('/api/equipment') });
  const sameTool = tools.data?.find((t) => t.assetId === last?.equipment?.id && !t.retired && t.cal !== 'expired' && t.cal !== 'unknown')?.id;
  useEffect(() => {
    if (sameTool) setF((s) => (s.equipmentId ? s : { ...s, equipmentId: sameTool }));
  }, [sameTool]);
  const n = (s: string) => (s.trim() === '' ? null : parseNumber(s));
  // Bolts on a panel are done one after another, so the form starts with the last target and tool.
  const far = f.kind === 'torque' && n(f.value) !== null && ((n(f.max) !== null && n(f.value)! > n(f.max)! * 2) || (n(f.min) !== null && n(f.value)! < n(f.min)! / 2));
  const bad = [f.value, f.min, f.max].some((s) => s.trim() !== '' && parseNumber(s) === null);
  const needsValue = f.kind === 'torque' || f.kind === 'hours' || f.kind === 'mate_limit';
  const ready = !bad && (f.kind === 'hours' || f.item.trim()) && (!needsValue || n(f.value) !== null) && (f.kind !== 'torque' || f.equipmentId) && (!far || sure);
  return (
    <Modal
      open
      onClose={onClose}
      title="Add to the hardware log"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!ready}
            onClick={() =>
              onSave({
                kind: f.kind,
                note: f.note,
                photos,
                ...(f.kind !== 'hours' ? { item: f.item } : {}),
                ...(needsValue ? { value: n(f.value) } : {}),
                ...(f.kind === 'torque' ? { valueUnit: f.valueUnit, min: n(f.min), max: n(f.max), rework: f.rework, equipmentId: f.equipmentId } : {}),
              })
            }
          >
            Add
          </Button>
        </>
      }
    >
      <Field label="What happened">
        <Select value={f.kind} onChange={set('kind')}>
          <option value="mate">Connector mated</option>
          <option value="demate">Connector demated</option>
          <option value="mate_limit">Set a connector’s mate limit</option>
          <option value="torque">Fastener torqued</option>
          <option value="hours">Operating hours added</option>
        </Select>
      </Field>
      {f.kind !== 'hours' && (
        <Field label={f.kind === 'torque' ? 'Fastener' : 'Connector'}>
          <Input autoFocus list="hwlog-items" value={f.item} onChange={set('item')} placeholder={f.kind === 'torque' ? 'e.g. +X panel, bolt 3' : 'e.g. EPS J7'} />
          <datalist id="hwlog-items">
            {known.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        </Field>
      )}
      {needsValue && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={f.kind === 'torque' ? 'Measured torque' : f.kind === 'hours' ? 'Hours to add' : 'Most mates allowed'}>
            <Input inputMode="decimal" value={f.value} onChange={set('value')} />
          </Field>
          {f.kind === 'torque' && (
            <>
              <Field label="Unit">
                <Input value={f.valueUnit} onChange={set('valueUnit')} />
              </Field>
              <Field label="Target from">
                <Input inputMode="decimal" value={f.min} onChange={set('min')} />
              </Field>
              <Field label="Target to">
                <Input inputMode="decimal" value={f.max} onChange={set('max')} />
              </Field>
            </>
          )}
        </div>
      )}
      {f.kind === 'torque' && (
        <>
          <Field label="Torque tool">
            <Select value={f.equipmentId} onChange={set('equipmentId')}>
              <option value="">Choose from the equipment list</option>
              {(tools.data ?? [])
                .filter((t) => !t.retired)
                .map((t) => (
                  <option key={t.id} value={t.id} disabled={t.cal === 'expired' || t.cal === 'unknown'}>
                    {t.assetId} — {t.name}
                    {t.cal === 'expired' || t.cal === 'unknown' ? ' (not in calibration)' : ''}
                  </option>
                ))}
            </Select>
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={f.rework} onChange={(e) => setF({ ...f, rework: e.target.checked })} /> Rework (this fastener was torqued before)
          </label>
        </>
      )}
      <Field label="Note (optional)">
        <Input value={f.note} onChange={set('note')} />
      </Field>
      {f.kind !== 'mate_limit' && f.kind !== 'hours' && (
        <Field label="Photos (optional)" hint={f.kind === 'torque' && f.rework ? 'The SpaceX rideshare guide asks for a close-up and a location picture of each reworked fastener.' : undefined}>
          <input type="file" accept="image/*" multiple aria-label="Photos" className="text-sm" onChange={(e) => setPhotos(Array.from(e.target.files ?? []))} />
        </Field>
      )}
      {far && (
        <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <input type="checkbox" className="mt-0.5" checked={sure} onChange={(e) => setSure(e.target.checked)} />
          {f.value} {f.valueUnit} is far from the target. Check the unit and the decimal point. Tick this if the reading is right.
        </label>
      )}
      {bad && <p className="text-xs text-red-600">Use a point for decimals, for example 0.65.</p>}
      <ErrorText error={error} />
    </Modal>
  );
}
