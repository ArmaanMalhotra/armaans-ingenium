import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../api.ts';
import { importMarkdown, IMPORT_EXAMPLE } from '../../../shared/import.ts';
import { describeLimits } from '../../../shared/limits.ts';
import { stepNumbers } from '../../../shared/schema.ts';
import { Badge, Button, ErrorText, Field, Input, Modal, Textarea } from '../../ui.tsx';

/** Paste an existing procedure (Markdown / plain outline) and get a structured draft. */
export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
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
      const p = await api.post<{ id: string; draftVersionId: string }>('/api/procedures', { number, title: effectiveTitle, description: 'Imported from text.' });
      await api.post(`/api/versions/${p.draftVersionId}/lock`, {});
      await api.put(`/api/versions/${p.draftVersionId}/content`, { content: result.content, changeSummary: 'Imported from text.' });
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
      title="Import a procedure from text"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={!result?.content || !number.trim() || !effectiveTitle.trim()} onClick={create}>
            Create draft
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-600">
        Paste a procedure from a doc. Use <code>## Section</code> and <code>### Step</code> headings; lines like <code>- Measure: 3V3 rail = 3.135..3.465 V</code>, <code>- Check: …</code>,{' '}
        <code>- Choose: Result (Pass|Fail) = Pass</code>, <code>- Photo: …</code>, <code>- Sign: operator, qa</code> become structured inputs; <code>[hold]</code> / <code>[hazard]</code> in a step title set
        those flags. Everything else becomes the step's instructions. You can refine it in the editor afterwards.{' '}
        <button className="text-indigo-600 underline" onClick={() => setText(IMPORT_EXAMPLE)}>
          Load an example
        </button>
      </p>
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
                <Badge color="indigo">{result.stats.sections} sections</Badge>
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
    </Modal>
  );
}
