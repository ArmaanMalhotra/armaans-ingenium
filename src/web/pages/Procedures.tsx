import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api.ts';
import { ImportDialog } from './procedure/ImportDialog.tsx';
import { hasRole, useUser } from '../session.tsx';
import { Badge, Button, Card, Empty, ErrorText, Field, Input, Loading, Modal, PageHeader, StatusBadge, Table, Textarea, fmtAgo, fmtTime, tdCls } from '../ui.tsx';

export interface ProcedureListItem {
  id: string;
  number: string;
  title: string;
  description: string;
  createdByName: string;
  released: { id: string; versionNo: number; releasedAt: string } | null;
  working: { id: string; versionNo: number; status: string; updatedAt: string } | null;
  runs: number;
  activeRuns: number;
}

export function Procedures() {
  const user = useUser();
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [templating, setTemplating] = useState(false);
  const list = useQuery({ queryKey: ['procedures'], queryFn: () => api.get<ProcedureListItem[]>('/api/procedures') });

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (list.data ?? []).filter((p) => !s || `${p.number} ${p.title} ${p.description}`.toLowerCase().includes(s));
  }, [list.data, q]);

  return (
    <div>
      <PageHeader
        title="Procedures"
        subtitle="Controlled, versioned test and integration procedures. Only released versions can be run for the record."
        actions={
          hasRole(user, 'author') && (
            <>
              <Button onClick={() => setTemplating(true)}>Use a template</Button>
              <Button onClick={() => setImporting(true)}>Import</Button>
              <Button variant="primary" onClick={() => setCreating(true)}>
                + New procedure
              </Button>
            </>
          )
        }
      />
      {importing && <ImportDialog open onClose={() => setImporting(false)} />}
      {templating && <ImportDialog open templates onClose={() => setTemplating(false)} />}
      <Card padded={false}>
        <div className="border-b border-slate-100 p-3">
          <Input placeholder="Search by number, title or description…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-md" />
        </div>
        {list.isLoading ? (
          <Loading />
        ) : list.error ? (
          <div className="p-4">
            <ErrorText error={list.error} />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-4">
            <Empty>{q ? 'No procedures match your search.' : 'No procedures yet. Authors can create the first one.'}</Empty>
          </div>
        ) : (
          <Table head={['Number', 'Title', 'Released', 'In work', 'Runs']}>
            {rows.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50">
                <td className={tdCls}>
                  <Link to={`/procedures/${p.id}`} className="whitespace-nowrap font-mono text-sm font-semibold text-indigo-700 hover:underline">
                    {p.number}
                  </Link>
                </td>
                <td className={tdCls}>
                  <Link to={`/procedures/${p.id}`} className="font-medium text-slate-900 hover:text-indigo-700">
                    {p.title}
                  </Link>
                  {p.description && <div className="mt-0.5 line-clamp-1 max-w-xl text-xs text-slate-500">{p.description}</div>}
                </td>
                <td className={tdCls}>
                  {p.released ? (
                    <Link to={`/versions/${p.released.id}`} className="inline-flex items-center gap-1.5">
                      <Badge color="green">v{p.released.versionNo}</Badge>
                      <span className="text-xs text-slate-500">{fmtTime(p.released.releasedAt)}</span>
                    </Link>
                  ) : (
                    <span className="text-xs text-slate-400">Not released</span>
                  )}
                </td>
                <td className={tdCls}>
                  {p.working ? (
                    <Link to={`/versions/${p.working.id}`} className="inline-flex items-center gap-1.5">
                      <span className="text-xs font-medium text-slate-600">v{p.working.versionNo}</span>
                      <StatusBadge status={p.working.status} />
                      <span className="text-xs text-slate-400">{fmtAgo(p.working.updatedAt)}</span>
                    </Link>
                  ) : (
                    <span className="text-xs text-slate-400">—</span>
                  )}
                </td>
                <td className={tdCls}>
                  <span className="text-sm text-slate-700">{p.runs}</span>
                  {p.activeRuns > 0 && (
                    <Badge color="blue" className="ml-2">
                      {p.activeRuns} active
                    </Badge>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <NewProcedureModal open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function NewProcedureModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [number, setNumber] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const create = useMutation({
    mutationFn: () => api.post<{ id: string; draftVersionId: string }>('/api/procedures', { number, title, description }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['procedures'] });
      onClose();
      nav(`/versions/${r.draftVersionId}`);
    },
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New procedure"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={create.isPending} disabled={!number.trim() || !title.trim()} onClick={() => create.mutate()}>
            Create draft
          </Button>
        </>
      }
    >
      <Field label="Procedure number" hint="Your document number, e.g. TP-EPS-003. Must be unique.">
        <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="TP-EPS-003" autoFocus />
      </Field>
      <Field label="Title">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="EPS board functional test" />
      </Field>
      <Field label="Description" hint="Scope, applicability, and anything a reader should know first.">
        <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <ErrorText error={create.error} />
    </Modal>
  );
}
