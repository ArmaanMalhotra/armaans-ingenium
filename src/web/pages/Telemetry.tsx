import { useState } from 'react';
import { Link } from 'react-router';
import { useSession } from '../session.tsx';
import { useTelemetry, useTick } from '../live.ts';
import { Button, Card, Empty, PageHeader, Sparkline, Table, cx, tdCls } from '../ui.tsx';

function fmtValue(v: number | string) {
  if (typeof v !== 'number') return v;
  if (v !== 0 && (Math.abs(v) < 1e-3 || Math.abs(v) >= 1e6)) return v.toExponential(2);
  return String(v);
}

export function Telemetry() {
  const channels = useTelemetry();
  const { config } = useSession();
  useTick(1000);
  const list = [...channels.values()].sort((a, b) => a.channel.localeCompare(b.channel));
  const now = Date.now();
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const base = config.browserDemo ? 'https://your-ingenium-server' : origin;

  return (
    <div>
      <PageHeader
        title="Telemetry"
        subtitle={
          <>
            Live values from scripts, instruments, serial bridges and ground software. Inputs bound to a channel show these values during a run.
            {config.browserDemo && ' In this demo, a simulated flatsat publishes them.'}
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <Card title={`Live channels (${list.length})`} padded={list.length === 0} className="xl:col-span-3">
          {list.length === 0 ? (
            <Empty>No telemetry yet. Publish values with an API token (see right) and they appear here instantly.</Empty>
          ) : (
            <Table head={['Channel', 'Value', 'Trend', 'Source', 'Updated']}>
              {list.map((c) => {
                const age = (now - Date.parse(c.at)) / 1000;
                const stale = age > 10;
                return (
                  <tr key={c.channel} className={cx(stale && 'opacity-50')}>
                    <td className={cx(tdCls, 'whitespace-nowrap font-mono text-xs font-semibold text-slate-700')}>{c.channel}</td>
                    <td className={cx(tdCls, 'whitespace-nowrap font-mono tabular-nums')}>
                      <span className="text-base font-semibold text-slate-900">{fmtValue(c.value)}</span> <span className="text-xs text-slate-500">{c.unit}</span>
                    </td>
                    <td className={tdCls}>
                      <Sparkline points={c.history.slice(-90)} className="h-7 w-32" />
                    </td>
                    <td className={cx(tdCls, 'text-xs text-slate-600')}>{c.source}</td>
                    <td className={cx(tdCls, 'whitespace-nowrap text-xs', stale ? 'text-amber-700' : 'text-slate-500')}>
                      {age < 2 ? 'now' : age < 120 ? `${Math.round(age)} s ago` : `${Math.round(age / 60)} min ago`}
                      {stale && ' · stale'}
                    </td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Card>

        <div className="space-y-4 xl:col-span-2">
          <Card title="How to connect instruments">
            <div className="space-y-3 text-sm text-slate-700">
              <p>
                1. An admin creates an API token in{' '}
                <Link to="/admin?tab=tokens" className="text-indigo-600 underline">
                  Admin → API tokens
                </Link>
                . Each token is its own named instrument account, so everything it records is attributed to it in the as-run record.
              </p>
              <p>2. Publish readings (any number of channels per request):</p>
              <Code
                text={`curl -X POST ${base}/api/telemetry \\
  -H "Authorization: Bearer $INGENIUM_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"source":"Bench DMM","points":[{"channel":"dmm.v1","value":3.301,"unit":"V"}]}'`}
              />
              <p>
                3. Or record a measurement straight into a run. Give just the <code>channel</code> and it fills the first open step whose input is bound to that channel; limits are checked
                exactly as if an operator typed it:
              </p>
              <Code
                text={`curl -X POST ${base}/api/runs/<run-id>/measurements \\
  -H "Authorization: Bearer $INGENIUM_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"channel":"eps.vbat","value":7.91}'`}
              />
              <p>From Python (no dependencies — see clients/python in the repository):</p>
              <Code
                text={`from ingenium_client import IngeniumClient
ing = IngeniumClient("${base}", token)
ing.publish({"eps.vbat": 7.91, "obc.temp": 24.5}, source="flatsat")
ing.record(run_id, 7.91, channel="eps.vbat")`}
              />
              <p className="text-xs text-slate-500">
                Ready-made bridges: SCPI multimeters (PyVISA), serial/UART "name=value" lines, UDP JSON datagrams, and OpenC3 COSMOS telemetry via its JSON-RPC API.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function Code({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 pr-16 text-xs leading-relaxed text-slate-100">
        <code>{text}</code>
      </pre>
      <Button
        size="sm"
        variant="ghost"
        className="absolute right-1.5 top-1.5 !text-slate-300 hover:!bg-slate-700"
        onClick={() => {
          navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}
