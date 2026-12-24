import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, openBlob } from '../api.ts';
import { hasRole, useUser } from '../session.tsx';
import { parseRequirements } from '../../shared/requirements.ts';
import { Badge, Button, Card, Empty, ErrorText, Field, Input, Loading, Modal, PageHeader, Select, Textarea, cx, fmtTime, runCode } from '../ui.tsx';

const STATUS: Record<string, { label: string; color: string }> = {
  verified: { label: 'Verified', color: 'green' },
  deviation: { label: 'Verified with deviation', color: 'amber' },
  partial: { label: 'Partly verified', color: 'amber' },
  failed: { label: 'Failed or open anomaly', color: 'red' },
  running: { label: 'Test running', color: 'blue' },
  open: { label: 'Not verified', color: 'gray' },
  waived: { label: 'Waived', color: 'purple' },
  not_applicable: { label: 'Not applicable', color: 'gray' },
};
const EVIDENCE: Record<string, [string, string]> = {
  pass: ['passed', 'text-emerald-700'],
  deviation: ['accepted with a deviation', 'text-amber-700'],
  fail: ['failed', 'text-red-700'],
  anomaly: ['open anomaly', 'text-red-700'],
  running: ['running', 'text-sky-700'],
  not_done: ['not done', 'text-slate-400'],
};

export function Verification() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const unitId = params.get('unit') ?? '';
  const [filter, setFilter] = useState('');
  const [text, setText] = useState('');
  const [importing, setImporting] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const units = useQuery({ queryKey: ['units'], queryFn: () => api.get<any[]>('/api/units') });
  const q = useQuery({ queryKey: ['requirements', unitId], queryFn: () => api.get<any>(`/api/requirements${unitId ? `?unitId=${unitId}` : ''}`) });
  const canEdit = hasRole(user, 'author', 'qa', 'admin');
  const rows = useMemo(() => {
    const n = text.trim().toLowerCase();
    return (q.data?.rows ?? []).filter((r: any) => (!filter || r.status === filter) && (!n || `${r.identifier} ${r.title} ${r.text} ${r.source}`.toLowerCase().includes(n)));
  }, [q.data, filter, text]);

  return (
    <div>
      <PageHeader
        title="Verification"
        subtitle="Each requirement and the test evidence for it. Results come from the runs for record, so this page always matches them."
        actions={
          <>
            <Button onClick={() => (setErr(null), openBlob(`/api/requirements/matrix.csv${unitId ? `?unitId=${unitId}` : ''}`, 'verification-matrix.csv').catch(setErr))}>Export CSV</Button>
            {canEdit && (
              <Button variant="primary" onClick={() => setImporting(true)}>
                Add requirements
              </Button>
            )}
          </>
        }
      />
      <ErrorText error={err ?? q.error} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-80">
        <Select aria-label="Unit" value={unitId} onChange={(e) => setParams(e.target.value ? { unit: e.target.value } : {})}>
          <option value="">Evidence from any unit</option>
          {(units.data ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.serial} — {u.name} and its parts
            </option>
          ))}
        </Select>
        </div>
        <Input className="max-w-xs" placeholder="Search requirements…" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      {!unitId && !!q.data?.rows.length && <p className="mb-3 text-xs text-slate-500">This view mixes units: an engineering model’s pass counts here. Pick the flight unit to see only its own evidence.</p>}
      {q.data && q.data.rows.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          <button onClick={() => setFilter('')} className={cx('rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset', !filter ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-300')}>
            All {q.data.rows.length}
          </button>
          {Object.entries(STATUS)
            .filter(([k]) => q.data.counts[k])
            .map(([k, s]) => (
              <button key={k} onClick={() => setFilter(filter === k ? '' : k)} className={cx('rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset', filter === k ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-300')}>
                {s.label} {q.data.counts[k]}
              </button>
            ))}
        </div>
      )}
      {q.data?.unknown.length > 0 && (
        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Procedures refer to requirements that are not in this list: {q.data.unknown.join(', ')}. Add them, or correct the ID in the procedure.
        </div>
      )}
      {q.data?.looseAnomalies.length > 0 && (
        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Open anomalies that are not tied to a step, so no requirement below shows them:{' '}
          {q.data.looseAnomalies.map((a: any, i: number) => (
            <span key={a.id}>
              {i > 0 && ', '}
              <Link to={`/anomalies/${a.id}`} className="font-semibold underline">
                {a.code}
              </Link>{' '}
              {a.title}
            </span>
          ))}
          .
        </div>
      )}
      <Card padded={false}>
        {q.isLoading ? (
          <Loading />
        ) : rows.length === 0 ? (
          <div className="p-4">
            <Empty>{q.data?.rows.length ? 'No requirements match.' : 'No requirements yet. Add them from a spreadsheet or a Satsheet project, then name them in the steps that verify them.'}</Empty>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r: any) => (
              <li key={r.id}>
                <button className="flex w-full flex-wrap items-start gap-x-3 gap-y-1 px-4 py-2.5 text-left hover:bg-slate-50" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
                  <span className="w-28 shrink-0 break-all font-mono text-xs font-semibold leading-5 text-slate-700">{r.identifier}</span>
                  <span className="min-w-0 flex-1 basis-60 text-sm text-slate-900">
                    {r.title}
                    {r.gaps.length > 0 && (
                      <span className="block text-xs text-slate-500">
                        {r.gaps[0]}
                        {r.gaps.length > 1 && ` And ${r.gaps.length - 1} more.`}
                      </span>
                    )}
                  </span>
                  <span className="text-xs leading-5 text-slate-500">{r.methods.join(', ')}</span>
                  <Badge color={STATUS[r.status].color}>{STATUS[r.status].label}</Badge>
                </button>
                {open === r.id && <Detail r={r} />}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {importing && <ImportRequirements onClose={() => setImporting(false)} />}
    </div>
  );
}

function Detail({ r }: { r: any }) {
  const user = useUser();
  const qc = useQueryClient();
  const [closing, setClosing] = useState(false);
  const [closure, setClosure] = useState('verified');
  const [note, setNote] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['requirements'] });
  const close = useMutation({ mutationFn: (b: any) => api.post(`/api/requirements/${r.id}/closure`, b), onSuccess: () => (setClosing(false), refresh()) });
  const del = useMutation({ mutationFn: () => api.del(`/api/requirements/${r.id}`), onSuccess: refresh });
  const waiting = r.planned.filter((p: any) => !p.done);
  return (
    <div className="space-y-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-sm">
      {r.text && <p className="whitespace-pre-wrap text-slate-700">{r.text}</p>}
      {r.source && <p className="text-xs text-slate-500">Source: {r.source}</p>}
      <div>
        <div className="mb-1 text-xs font-semibold text-slate-500">Test evidence</div>
        {r.evidence.length === 0 && <p className="text-xs text-slate-500">None yet.</p>}
        <ul className="space-y-1">
          {r.evidence.map((e: any, i: number) => (
            <li key={i} className={cx('text-xs', e.superseded && 'opacity-60')}>
              <Link to={`/runs/${e.runId}`} className="font-mono font-semibold text-indigo-600 hover:underline">
                {runCode(e.runNo)}
              </Link>{' '}
              step {e.stepNumber} {e.stepTitle} · {e.unitSerial || 'no unit'} · <span className={cx('font-semibold', EVIDENCE[e.state][1])}>{EVIDENCE[e.state][0]}</span>
              {e.at && <span className="text-slate-400"> · {fmtTime(e.at)}</span>}
              {e.superseded && <span className="text-slate-500"> · replaced by a newer result</span>}
              {!e.superseded && e.concerns.map((c: string) => <span key={c} className="text-amber-700"> · {c}</span>)}
            </li>
          ))}
        </ul>
      </div>
      {r.gaps.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <div className="font-semibold">{r.status === 'open' ? 'Why this is not verified' : 'Why this is only partly verified'}</div>
          <ul className="mt-0.5 list-disc pl-4">
            {r.gaps.map((g: string) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </div>
      )}
      {waiting.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold text-slate-500">Released tests with no passing result yet</div>
          {waiting.map((p: any) => (
            <div key={p.versionId + p.stepNumber} className="text-xs">
              <Link to={`/versions/${p.versionId}`} className="text-indigo-600 hover:underline">
                {p.procedureNumber}
              </Link>{' '}
              step {p.stepNumber} {p.stepTitle}
            </div>
          ))}
        </div>
      )}
      {r.closure && (
        <div className="rounded-lg border border-purple-200 bg-purple-50 px-3 py-2 text-xs text-purple-900">
          Closed by QA as “{STATUS[r.closure.closure].label.toLowerCase()}”: {r.closure.note}
          <div className="text-purple-700">
            {r.closure.by}, {fmtTime(r.closure.at)}. Applies to every unit.
          </div>
        </div>
      )}
      <ErrorText error={close.error ?? del.error} />
      <div className="flex flex-wrap gap-2">
        {hasRole(user, 'qa') &&
          (r.closure ? (
            <Button size="sm" busy={close.isPending} onClick={() => close.mutate({ closure: null })}>
              Reopen
            </Button>
          ) : (
            <Button size="sm" onClick={() => setClosing(true)}>
              {r.status === 'partial' ? 'Accept the evidence so far…' : 'Close without a test…'}
            </Button>
          ))}
        {hasRole(user, 'author', 'qa', 'admin') && (
          <Button size="sm" variant="ghost" busy={del.isPending} onClick={() => confirm(`Delete ${r.identifier}? Runs keep their records.`) && del.mutate()}>
            Delete
          </Button>
        )}
      </div>
      <Modal
        open={closing}
        onClose={() => setClosing(false)}
        title={r.status === 'partial' ? `Accept the evidence for ${r.identifier}` : `Close ${r.identifier} without a test`}
        footer={
          <>
            <Button onClick={() => setClosing(false)}>Cancel</Button>
            <Button variant="primary" busy={close.isPending} disabled={note.trim().length < 3} onClick={() => close.mutate({ closure, note })}>
              Close requirement
            </Button>
          </>
        }
      >
        {r.status === 'partial' && <p className="text-sm text-slate-600">Use this when the open points are not needed, for example a test that only applies to another model. Say why.</p>}
        <Field label="Outcome">
          <Select value={closure} onChange={(e) => setClosure(e.target.value)}>
            <option value="verified">{r.status === 'partial' ? 'Verified: the evidence is enough' : 'Verified by analysis, inspection or review'}</option>
            <option value="waived">Waived</option>
            <option value="not_applicable">Not applicable</option>
          </Select>
        </Field>
        <Field label="Evidence or reason" hint="Your name and the time are recorded. Changing the requirement's wording reopens it.">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Thermal analysis TA-012 rev B, section 4" />
        </Field>
        <ErrorText error={close.error} />
      </Modal>
    </div>
  );
}

const SAMPLE = `ID,Title,Text,Method,Source
SYS-001,Total mass,The satellite shall have a mass of 6.00 kg or less,Test,Launch ICD rev B
SYS-002,RF silence,The satellite shall not transmit for 45 minutes after deployment,Test,Launch ICD rev B
`;

function ImportRequirements({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const parsed = useMemo(() => parseRequirements(text), [text]);
  const save = useMutation({
    mutationFn: () => api.post<any>('/api/requirements', { rows: parsed.rows }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['requirements'] }),
  });
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title="Add requirements"
      footer={
        save.data ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" busy={save.isPending} disabled={!parsed.rows.length} onClick={() => save.mutate()}>
              {parsed.rows.length ? `Save ${parsed.rows.length} requirement${parsed.rows.length === 1 ? '' : 's'}` : 'Save'}
            </Button>
          </>
        )
      }
    >
      {save.data ? (
        <p className="text-sm text-slate-700">
          {save.data.added} added, {save.data.updated} updated, {save.data.unchanged} unchanged.
          {save.data.reopened > 0 && ` ${save.data.reopened} had been closed without a test and are open again because their wording changed.`}
        </p>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            Choose a CSV file saved from a spreadsheet, or a project file exported from Satsheet. An ID that is already here is updated, never duplicated.{' '}
            <button className="text-indigo-600 underline" onClick={() => setText(SAMPLE)}>
              Load an example
            </button>
          </p>
          <input
            type="file"
            aria-label="Requirements file"
            accept=".csv,.tsv,.txt,.json"
            className="text-sm"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setText(await f.text());
            }}
          />
          <Textarea rows={7} className="font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder={SAMPLE} />
          {parsed.errors.map((m) => (
            <p key={m} className="text-xs text-red-700">
              {m}
            </p>
          ))}
          {parsed.warnings.slice(0, 12).map((m) => (
            <p key={m} className="text-xs text-amber-700">
              {m}
            </p>
          ))}
          {parsed.warnings.length > 12 && <p className="text-xs text-amber-700">…and {parsed.warnings.length - 12} more.</p>}
          {parsed.rows.length > 0 && (
            <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 text-xs">
              {parsed.rows.slice(0, 100).map((r) => (
                <li key={r.identifier} className="px-2 py-1">
                  <b className="font-mono">{r.identifier}</b> {r.title} <span className="text-slate-400">{r.methods.join(', ')}</span>
                </li>
              ))}
            </ul>
          )}
          <ErrorText error={save.error} />
        </>
      )}
    </Modal>
  );
}
