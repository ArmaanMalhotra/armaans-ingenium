import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api.ts';
import { Badge, Card, Empty, ErrorText, Input, Loading, PageHeader, StatusBadge, Table, cx, fmtTime, runCode, tdCls } from '../ui.tsx';

type Filter = 'active' | 'completed' | 'all';

export function Runs() {
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const runs = useQuery({ queryKey: ['runs'], queryFn: () => api.get<any[]>('/api/runs'), refetchInterval: 10_000 });

  const rows = useMemo(() => {
    const list = runs.data ?? [];
    const needle = q.trim().toLowerCase();
    return list.filter((r) => {
      if (filter === 'active' && !(r.status === 'in_progress' || r.status === 'paused')) return false;
      if (filter === 'completed' && !(r.status === 'completed' || r.status === 'aborted')) return false;
      if (!needle) return true;
      return [runCode(r.runNo), r.title, r.procedureNumber, r.procedureTitle, r.unitSerial, r.startedByName].some((s) => String(s ?? '').toLowerCase().includes(needle));
    });
  }, [runs.data, filter, q]);

  const counts = useMemo(() => {
    const list = runs.data ?? [];
    return {
      all: list.length,
      active: list.filter((r) => r.status === 'in_progress' || r.status === 'paused').length,
      completed: list.filter((r) => r.status === 'completed' || r.status === 'aborted').length,
    };
  }, [runs.data]);

  return (
    <div>
      <PageHeader title="Runs" subtitle="Every execution of a procedure, with its as-run record." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(['active', 'completed', 'all'] as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={cx(
              'rounded-full px-3 py-1 text-sm font-medium ring-1 ring-inset',
              filter === f ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50',
            )}
          >
            {f === 'active' ? 'Active' : f === 'completed' ? 'Closed' : 'All'} <span className="opacity-70">({counts[f]})</span>
          </button>
        ))}
        <Input className="ml-auto max-w-xs" placeholder="Search runs, units, procedures…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Card padded={false}>
        {runs.isLoading ? (
          <Loading />
        ) : runs.error ? (
          <div className="p-4">
            <ErrorText error={runs.error} />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-4">
            <Empty>No runs match. Start a run from a released procedure.</Empty>
          </div>
        ) : (
          <Table head={['Run', 'Title', 'Procedure', 'Unit', 'Status', 'Result', 'Started', 'Ended']}>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className={cx(tdCls, 'whitespace-nowrap font-mono text-xs')}>
                  <Link to={`/runs/${r.id}`} className="font-semibold text-indigo-600 hover:underline">
                    {runCode(r.runNo)}
                  </Link>
                </td>
                <td className={tdCls}>
                  <Link to={`/runs/${r.id}`} className="font-medium text-slate-800 hover:text-indigo-600">
                    {r.title}
                  </Link>
                  {r.dryRun && (
                    <Badge color="purple" className="ml-2">
                      Dry run
                    </Badge>
                  )}
                </td>
                <td className={cx(tdCls, 'whitespace-nowrap')}>
                  <Link to={`/procedures/${r.procedureId}`} className="hover:text-indigo-600">
                    {r.procedureNumber}
                  </Link>{' '}
                  <span className="text-slate-400">v{r.versionNo}</span>
                </td>
                <td className={cx(tdCls, 'whitespace-nowrap font-mono text-xs')}>{r.unitSerial || '—'}</td>
                <td className={tdCls}>
                  <StatusBadge status={r.status} />
                </td>
                <td className={tdCls}>{r.result ? <StatusBadge status={r.result} /> : <span className="text-slate-400">—</span>}</td>
                <td className={cx(tdCls, 'whitespace-nowrap text-xs text-slate-600')}>
                  {fmtTime(r.startedAt)}
                  <div className="text-slate-400">{r.startedByName}</div>
                </td>
                <td className={cx(tdCls, 'whitespace-nowrap text-xs text-slate-600')}>{fmtTime(r.endedAt)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
