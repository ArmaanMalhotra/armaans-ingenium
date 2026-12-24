import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useSession } from '../session.tsx';
import { Card, PageHeader } from '../ui.tsx';

const DEMO_ACCOUNTS: [string, string, string][] = [
  ['admin@example.org', 'Ada Admin', 'Admin + Author: users, tokens, audit'],
  ['author@example.org', 'Priya Author', 'Writes and revises procedures'],
  ['approver@example.org', 'Marcus Approver', 'Engineering approval of versions'],
  ['qa@example.org', 'Quinn QA', 'QA approvals, QA sign-offs, deviations, closes anomalies'],
  ['conductor@example.org', 'Theo Conductor', 'Starts and closes runs, approves redlines'],
  ['operator@example.org', 'Olivia Operator', 'Performs steps, records values and photos'],
  ['operator2@example.org', 'Sam Operator', 'Second operator (try two devices at once)'],
  ['viewer@example.org', 'Vic Viewer', 'Read-only'],
];

function H({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="scroll-mt-20 text-lg font-semibold text-slate-900">
      {children}
    </h2>
  );
}

function Concept({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="mb-1 text-sm font-semibold text-slate-900">{title}</h3>
      <div className="space-y-1.5 text-sm leading-relaxed text-slate-600">{children}</div>
    </div>
  );
}

export function Guide() {
  const { config } = useSession();
  return (
    <div className="max-w-4xl">
      <PageHeader title="Guide" subtitle="How a small satellite team uses this tool from first procedure to flight acceptance." />

      <nav className="mb-6 flex flex-wrap gap-2 text-sm">
        {[
          ['try', 'Try it in 5 minutes'],
          ['concepts', 'Concepts'],
          ['lab', 'Connect your lab'],
          ['deploy', 'Run it for your team'],
        ].map(([id, label]) => (
          <a key={id} href={`#${id}`} onClick={(e) => (e.preventDefault(), document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }))} className="rounded-full bg-white px-3 py-1 text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">
            {label}
          </a>
        ))}
      </nav>

      <div className="space-y-8">
        <section className="space-y-3">
          <H id="try">Try it in 5 minutes</H>
          {(config.demoAccounts || config.browserDemo) && (
            <Card title="Demo accounts — every one uses the password ingenium-demo" padded={false}>
              <table className="min-w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {DEMO_ACCOUNTS.map(([email, name, what]) => (
                    <tr key={email}>
                      <td className="px-4 py-2 font-mono text-xs text-slate-700">{email}</td>
                      <td className="px-4 py-2 font-medium">{name}</td>
                      <td className="px-4 py-2 text-slate-500">{what}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
            <li>
              Open <Link to="/runs" className="text-indigo-600 underline">Runs</Link> → <b>RUN-0001</b> (completed EPS test). Scroll through: corrected values with reasons, photos, a
              redline approved by two people, an out-of-limit board temperature with a QA deviation, and named signatures. Click <b>PDF report</b> for the as-run record.
            </li>
            <li>
              Sign in as <b>operator@example.org</b> and open the in-progress <b>Flatsat comms</b> run. Inputs bound to telemetry channels show live values — press <b>Capture</b>, then
              sign the step. The forward-power step is hazardous and needs the Test Conductor too.
            </li>
            <li>
              Press <b>👥 Simulate a teammate</b> on the run: Sam Operator joins, appears on the step he's working, and his values, photos and signatures land on your screen live. On a
              real server, just open the run on two devices as different people.
            </li>
            <li>
              Type a value outside its limits: it turns red and the step can't be signed until <b>qa@</b> records a deviation with a disposition.
            </li>
            <li>
              Propose a <b>redline</b> on a step that's wrong. The Test Conductor and QA each approve it with their password; then it's carried into the next version for the author to
              incorporate.
            </li>
            <li>
              As <b>author@</b>, open procedure <b>EX-EPS-001</b> → draft v2: the RUN-0001 redline is waiting. Incorporate it, submit for review, then approve as <b>approver@</b> and{' '}
              <b>qa@</b>. v2 is released and v1 superseded.
            </li>
            <li>
              Visit <Link to="/units" className="text-indigo-600 underline">Hardware</Link> → <b>EPS-EM-0007</b> to see its configuration history and test record, and{' '}
              <Link to="/anomalies" className="text-indigo-600 underline">Anomalies</Link> → <b>AR-0001</b> to start a retest from a dispositioned anomaly.
            </li>
          </ol>
        </section>

        <section className="space-y-3">
          <H id="concepts">Concepts</H>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Concept title="Procedures and versions">
              <p>
                A procedure (e.g. <i>EPS functional test</i>) is a list of sections and steps. Each step can have instructions, cautions/warnings, inputs (numbers with limits, checkboxes,
                choices, photos) and sign-off slots for specific roles.
              </p>
              <p>Versions move draft → in review → released → superseded. Only released versions can be run for record; anything else runs as a clearly watermarked dry run.</p>
            </Concept>
            <Concept title="Approval">
              <p>
                Releasing a version needs an <b>Approver</b> and <b>QA</b> signature, each with password re-entry, and neither can be the person who submitted it. Reviewers see a
                step-by-step diff against the previous version. Rejection sends it back to draft with comments.
              </p>
            </Concept>
            <Concept title="Runs and sign-offs">
              <p>
                A run executes a frozen copy of a released version against a specific serial-numbered unit. Steps are signed in order by named people in the required roles; a second
                signature (e.g. QA witness) must come from a different person. QA signatures require the password again.
              </p>
            </Concept>
            <Concept title="Hold points">
              <p>A hold point stops the run: nothing after it can be worked until it's signed (typically QA confirming setup before power is applied).</p>
            </Concept>
            <Concept title="Limits and deviations">
              <p>
                Numeric inputs carry min/max/nominal limits and turn green or red as you type. A failed value blocks sign-off until a <b>deviation</b> is recorded by QA or the Test
                Conductor — what happened and why it is acceptable — or the step is repeated. Choosing rework, retest or stop test records the decision but doesn't let the step pass. Corrections keep the old value and need a reason.
              </p>
            </Concept>
            <Concept title="Before and after a test">
              <p>
                Give a measurement a name (e.g. <code>eps.idle_current</code>) and start the first good functional test with the phase <b>Baseline</b>. Later runs on that unit show how far
                each reading moved. A shift limit fails the step even when the value is inside its other limits. Try <b>RUN-0004</b>: idle current is up 15 % after vibration.
              </p>
            </Concept>
            <Concept title="Requirements and verification">
              <p>
                Load your requirements under <Link to="/verification" className="text-indigo-600 underline">Verification</Link> and name their IDs in the steps that test them. Status comes
                only from run records. Pick the flight unit to see its own evidence. <b>Partly verified</b> always says what is missing. QA closes requirements that an analysis covers.
              </p>
            </Concept>
            <Concept title="Test equipment">
              <p>
                Keep instruments and calibration dates in <Link to="/equipment" className="text-indigo-600 underline">Equipment</Link>. An overdue one can't be used for record unless QA
                accepts it, with a reason. Open an instrument to see every run that used it.
              </p>
            </Concept>
            <Concept title="Hardware log and data package">
              <p>
                On a unit's page, log connector mates, torque and operating hours, with photos. Add certificates and lab reports under <b>Documents</b>. <b>Data package</b> collects all of it, with the reports, matrix and measurements, in one ZIP for a customer or
                launch integrator.
              </p>
            </Concept>
            <Concept title="Redlines vs bluelines">
              <p>
                Both change the procedure during a run and need Test Conductor + QA approval. A <b>redline</b> is a permanent fix: it's carried into the next draft, where the author
                must incorporate or decline it before review. A <b>blueline</b> applies to this run only (e.g. a lab-specific workaround).
              </p>
            </Concept>
            <Concept title="Anomalies and retest">
              <p>
                Discrepancies become anomaly reports (AR-0001…): open → investigating → dispositioned → closed. A critical anomaly puts the unit on hold. Dispositions of retest, rework
                or repair require a passing retest run — started from the anomaly — before QA can close it.
              </p>
            </Concept>
            <Concept title="Hardware tracking">
              <p>
                Every unit has a serial, part number, status and location, and can be installed in a parent (spacecraft → subsystem → part). Installs, removals, status changes,
                runs and anomalies are written to an append-only configuration history.
              </p>
            </Concept>
            <Concept title="Telemetry-bound inputs">
              <p>
                An input can be bound to a channel (e.g. <code>eps.vbat</code>). During the run the live value appears beside it; <b>Capture</b> records it with its source. Scripts and
                instruments can also record directly — but only people can sign.
              </p>
            </Concept>
            <Concept title="As-run record and integrity">
              <p>
                Every action is an event in an append-only log; the database refuses edits and deletes. Events are chained with SHA-256 starting from the approved procedure's hash, so
                any tampering is detectable (Admin → Integrity). The PDF report includes every value, photo, signature with authentication method, deviation and redline, plus the
                fingerprint.
              </p>
            </Concept>
          </div>
        </section>

        <section className="space-y-3">
          <H id="lab">Connect your lab</H>
          <div className="space-y-2 text-sm leading-relaxed text-slate-700">
            <p>
              Create an API token in <Link to="/admin?tab=tokens" className="text-indigo-600 underline">Admin → API tokens</Link>, then use the dependency-free Python client in{' '}
              <code>clients/python</code>:
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                <b>SCPI instruments</b> (multimeters, supplies, loads) via PyVISA: <code>examples/scpi_dmm.py</code> publishes <code>MEAS:VOLT:DC?</code> once a second.
              </li>
              <li>
                <b>Serial / UART</b> from GSE or a flatsat debug port: <code>examples/serial_bridge.py</code> turns <code>name=value</code> lines into channels.
              </li>
              <li>
                <b>UDP</b> JSON datagrams from your ground software: <code>examples/udp_telemetry.py</code>.
              </li>
              <li>
                <b>OpenC3 COSMOS</b>: <code>examples/cosmos_bridge.py</code> polls COSMOS telemetry over its JSON-RPC API and republishes it (it talks to COSMOS only through its API).
              </li>
            </ul>
            <p>
              Live values show on the <Link to="/telemetry" className="text-indigo-600 underline">Telemetry</Link> page and next to bound inputs in runs.
            </p>
          </div>
        </section>

        <section className="space-y-3">
          <H id="deploy">Run it for your team</H>
          <div className="space-y-2 text-sm leading-relaxed text-slate-700">
            <p>
              One small server on the lab network is enough: <code>npm install && npm run build && npm start</code> (Node 22+) with an embedded PostgreSQL database in{' '}
              <code>data/</code>, or <code>docker compose up</code> with a PostgreSQL server. Tablets and laptops connect with a browser.
            </p>
            <p>
              Set <code>COOKIE_SECURE=true</code> behind HTTPS, download a complete backup from <b>Admin</b> regularly and keep it on another machine (automatic database snapshots are kept in{' '}
              <code>data/backups</code>, without photos), and use{' '}
              <code>BANNER_TEXT</code> for an export-control notice if your data needs one.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
