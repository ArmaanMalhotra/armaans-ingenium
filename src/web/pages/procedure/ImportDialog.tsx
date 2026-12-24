import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../api.ts';
import { importMarkdown, IMPORT_EXAMPLE } from '../../../shared/import.ts';
import { officeToOutline } from '../../../shared/office.ts';
import { TEMPLATES } from '../../../shared/templates.ts';
import { describeLimits } from '../../../shared/limits.ts';
import { stepNumbers } from '../../../shared/schema.ts';
import { Badge, Button, ErrorText, Field, Input, Modal, Textarea } from '../../ui.tsx';

/** Paste an existing procedure (Markdown / plain outline) and get a structured draft. */
export function ImportDialog({ open, onClose, templates = false }: { open: boolean; onClose: () => void; templates?: boolean }) {
  const [notes, setNotes] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const choosing = templates && !picked;
  const template = TEMPLATES.find((t) => t.id === picked);
  const nav = useNavigate();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [number, setNumber] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const result = useMemo(() => (text.trim() ? importMarkdown(text) : null), [text]);
  const nums = result?.content ? stepNumbers(result.content) : null;
  const effectiveTitle = title || result?.title || '';

  const create = async () => {
    if (!result?.content) return;
    setBusy(true);
    setErr(null);
    try {
      const p = await api.post<{ id: string; draftVersionId: string }>('/api/procedures', { number, title: effectiveTitle, description: template ? `Started from the "${template.title}" template. Source of the example limits: ${template.source}.` : 'Imported from text.' });
      await api.post(`/api/versions/${p.draftVersionId}/lock`, {});
      await api.put(`/api/versions/${p.draftVersionId}/content`, { content: result.content, changeSummary: template ? `Started from the "${template.title}" template.` : 'Imported from text.' });
      await api.del(`/api/versions/${p.draftVersionId}/lock`).catch(() => {});
      await qc.invalidateQueries({ queryKey: ['procedures'] });
      onClose();
      nav(`/versions/${p.draftVersionId}`);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={templates ? 'Start from a template' : 'Import a procedure'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={!result?.content || !number.trim() || !effectiveTitle.trim()} onClick={create}>
            Create draft
          </Button>
        </>
      }
    >
      {choosing ? (
        <>
          <p className="text-sm text-slate-600">
            Starting points for common CubeSat tests. The limits come from public documents and are examples only: check each against your own ICD. A draft that still says EXAMPLE cannot be sent for review.
          </p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {TEMPLATES.map((t) => (
              <li key={t.id}>
                <button
                  className="h-full w-full rounded-lg border border-slate-200 p-3 text-left hover:border-indigo-400 hover:bg-indigo-50/40"
                  onClick={() => {
                    setPicked(t.id);
                    setText(t.text);
                  }}
                >
                  <div className="text-sm font-semibold text-slate-900">{t.title}</div>
                  <div className="mt-0.5 text-xs text-slate-600">{t.summary}</div>
                  <div className="mt-1 text-[11px] text-slate-400">{t.source}</div>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
      <>
      {template && (
        <p className="text-sm text-slate-600">
          <button
            className="text-indigo-600 underline"
            onClick={() => {
              setPicked(null);
              setText('');
            }}
          >
            ← All templates
          </button>{' '}
          Example limits from: {template.source}. Give it a number, then change it in the editor.
        </p>
      )}
      {!template && <p className="text-sm text-slate-600">
        Open the Word or Excel file you already use, or paste text. In the text, use <code>## Section</code> and <code>### Step</code> headings; lines like <code>- Measure: 3V3 rail = 3.135..3.465 V</code>, <code>- Check: …</code>,{' '}
        <code>- Choose: Result (Pass|Fail) = Pass</code>, <code>- Photo: …</code>, <code>- Sign: operator, qa</code> become structured inputs; <code>[hold]</code> / <code>[hazard]</code> in a step title set
        those flags. Everything else becomes the step's instructions. You can refine it in the editor afterwards.{' '}
        <button className="text-indigo-600 underline" onClick={() => setText(IMPORT_EXAMPLE)}>
          Load an example
        </button>
      </p>}
      {!template && (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2">
          <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
            <span className="font-medium">Word, Excel or text file:</span>
            <input
              type="file"
              accept=".docx,.xlsx,.xlsm,.md,.txt"
              className="text-sm"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setErr(null);
                setNotes([]);
                try {
                  if (/\.(docx?|xls[xm]?)$/i.test(f.name)) {
                    const r = await officeToOutline(f.name, new Uint8Array(await f.arrayBuffer()));
                    setText(r.text);
                    setNotes(r.notes);
                    if (r.text.startsWith('# ')) return setTitle('');
                  } else {
                    const t = await f.text();
                    setText(t);
                    if (/^# /m.test(t)) return setTitle('');
                  }
                  setTitle(f.name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' '));
                } catch (x) {
                  setErr(x);
                }
              }}
            />
          </label>
          {notes.map((m) => (
            <p key={m} className="mt-1 text-xs text-amber-700">
              {m}
            </p>
          ))}
          {notes.length > 0 && <p className="mt-1 text-xs text-slate-600">Compare the preview with your document, limits first, before you create the draft.</p>}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Procedure number">
          <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="e.g. PRC-ADCS-004" />
        </Field>
        <Field label="Title" className="sm:col-span-2" hint={!title && result?.title ? 'Taken from the "# Title" line' : undefined}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={result?.title ?? 'Procedure title'} />
        </Field>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Textarea rows={16} value={text} onChange={(e) => setText(e.target.value)} placeholder={IMPORT_EXAMPLE} className="font-mono text-xs" />
        <div className="max-h-[22rem] overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
          {!result ? (
            <p className="text-slate-500">A preview appears here as you paste.</p>
          ) : (
            <>
              <div className="mb-2 flex flex-wrap gap-1.5">
                <Badge color="indigo">{result.stats.sections} section{result.stats.sections === 1 ? '' : 's'}</Badge>
                <Badge color="indigo">{result.stats.steps} steps</Badge>
                <Badge color="indigo">{result.stats.inputs} inputs</Badge>
              </div>
              {result.errors.map((e, i) => (
                <div key={i} className="mb-1 text-xs text-red-700">
                  ✗ {e}
                </div>
              ))}
              {result.warnings.map((w, i) => (
                <div key={i} className="mb-1 text-xs text-amber-700">
                  ! {w}
                </div>
              ))}
              {result.content?.sections.map((sec, si) => (
                <div key={sec.key} className="mt-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {si + 1}. {sec.title}
                  </div>
                  {sec.steps.map((st) => (
                    <div key={st.key} className="mt-1 rounded border border-slate-200 bg-white px-2 py-1.5">
                      <div className="font-medium text-slate-800">
                        <span className="mr-1 font-mono text-xs text-slate-400">{nums?.get(st.key)}</span>
                        {st.title} {st.holdPoint && <Badge color="amber">Hold</Badge>} {st.hazardous && <Badge color="red">Hazard</Badge>}
                      </div>
                      {st.inputs.map((f) => (
                        <div key={f.key} className="text-xs text-slate-600">
                          • {f.label} <span className="text-slate-400">({f.type})</span> {describeLimits(f)} {f.channel && <span className="font-mono text-indigo-600">⚡{f.channel}</span>}
                        </div>
                      ))}
                      <div className="text-[11px] text-slate-400">Sign-offs: {st.signoffs.map((s) => s.role).join(' → ')}</div>
                    </div>
                  ))}
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      <ErrorText error={err} />
      </>
      )}
    </Modal>
  );
}
