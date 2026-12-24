# Armaan’s Ingenium

Hardware teams need a record of what actually happened on the test bench. Ingenium connects the approved procedure to the measurements, deviations and signatures from each run. Inspired by JPL’s Open Ingenium.

**[Try a live test](https://armaanmalhotra.github.io/armaans-ingenium/#/runs)** · [Sample run report (PDF)](docs/sample-report.pdf) · [Pilot guide](docs/PILOT.md)

1. Choose **Try as operator**. The demo runs a local PostgreSQL database in your browser using PGlite.
2. Open the in-progress **Flatsat comms** run. Use **Capture** to record a simulated instrument reading.
3. Choose **Simulate a teammate** to watch another operator work, or select **Closed** and open **RUN-0001** for a completed example with corrections and QA review.

The demo uses fictional hardware. All sample roles use `ingenium-demo` for re-authentication. Keep real lab data in a private deployment.

![Dashboard](docs/dashboard.png)

## What it does

| | |
|---|---|
| **Write procedures** | Sections and steps in Markdown, with cautions/warnings, typed inputs (numbers with limits and units, checkboxes, choices with an expected answer, photos), sign-off roles, hold points and hazardous-step flags. Inputs can be bound to a live telemetry/instrument channel. |
| **Import what you already have** | Open a Word or Excel test sheet: its headings, numbered steps and limit tables become steps with typed inputs, and the preview says what was left out. Or paste a plain outline (`## Section`, `### Step`, `- Measure: 3V3 rail = 3.135..3.465 V`, `- Check: …`, `- Photo: …`, `- Sign: operator, qa`). |
| **Start from a template** | Eight outlines for common small-satellite tests, including vibration, thermal vacuum bakeout, mass and centre of gravity, and inhibits and separation switches. Each cites its sources. The limits are marked EXAMPLE, and a procedure can't go to review until someone has checked and replaced them. |
| **Calculate and time** | A field can be calculated from others (`100 * [Vout] * [Iout] / ([Vin] * [Iin])`) with its own limits. Timers for soaks and dwells use the server's clock and check the elapsed time. |
| **Version control and approval** | Draft → in review → released → superseded. Release needs two signatures (Approver + QA), each with the password re-entered; the submitter can't approve their own work. Every version is diffed against the one before it, by stable step key. |
| **Run live, together** | Tablet-first run screen. Everyone sees values, photos and signatures appear in real time, plus who's looking at which step. Hold points block later steps. Sign-offs are ordered and made by different people. QA signatures and closing the run need the password again. "Sign as…" lets a second person sign on a shared tablet. |
| **Before and after** | Mark a functional test as the baseline. Later runs on the same unit, for example after vibration, are compared with it reading by reading, and a step can fail on a shift (say ±10 %) even when the value is inside its absolute limits. You can also compare a board with every other serial number of the same part; one that is unlike the rest is marked, even if it passes. |
| **Limits, deviations, corrections** | Values turn PASS/FAIL as you type. An out-of-limit value blocks sign-off until it's re-measured or QA/the Test Conductor accepts it with a deviation. Rework, retest and stop-test dispositions are recorded but don't let the step pass. A run that passes on an accepted value says so: PASS with 1 deviation. Corrections need a reason, and the original value stays in the record. |
| **Redlines and bluelines** | Propose a change mid-run (modify, add or delete a step). It needs Test Conductor + QA approval, from two different people, before work continues. Redlines are carried into the next revision, where the author incorporates or declines each one. Bluelines apply to that run only. |
| **Hardware and anomalies** | Serial-numbered units in an assembly tree (spacecraft → subsystem → part), with an append-only configuration history. Runs link to units. Anomaly reports move open → investigating → dispositioned → closed, with root cause and corrective action. A retest, rework or repair disposition can't close until a linked retest run passes. Photos and files can be added to an anomaly. |
| **Verification matrix** | Load requirements from CSV or a [Satsheet](https://github.com/ArmaanMalhotra/satsheet) project and name them in the steps that test them. The matrix for a satellite and its parts is worked out from the run records. It also says why something is only partly verified: an untested identical board, limits that changed since the test, an analysis still to come. |
| **Test equipment** | A shared list with calibration dates. An overdue instrument can't be used for record unless QA accepts it with a reason. One that was forgotten at the start can be added during the run, and the record shows when. If one comes back out of tolerance, one page lists every run that used it. |
| **Hardware log** | Connector mates against a limit, torque with a calibrated tool, operating hours, second-person checks, photos. Reworked fasteners are counted over the whole satellite, because SpaceX rideshare asks for another vibration test above 20. Mistakes are struck out, never erased. |
| **Data package** | One button gives a ZIP for a unit and everything installed in it: summary PDF, verification matrix, measurements, run reports, photos, anomalies, hardware log, the certificates and lab reports you added, a page for release signatures, and a SHA-256 list of every file. |
| **Instruments and telemetry** | Scripts, serial bridges, SCPI instruments or a COSMOS poller publish channels to `POST /api/telemetry`. Operators capture the live value into a bound input with one tap, or a script records it straight into the run (`POST /api/runs/:id/measurements`). The value is attributed to that instrument in the record. See [`clients/python`](clients/python). |
| **A record you can trust** | Each run is an append-only event log, hash-chained with SHA-256 starting from the approved procedure's fingerprint. Database triggers refuse edits and deletes, and there's a separate hash-chained audit log. One click verifies the chain, the attached files, and that the run's unit and result still match its log. This shows careless or partial tampering; someone with full control of the database could rebuild both logs, so keep the PDF, which prints the closing fingerprint, somewhere else too. |
| **Reports** | A professional as-run PDF ([sample](docs/sample-report.pdf)) (approvals, equipment, every value with limits and corrections, photos, deviations, signatures with how each was authenticated, redlines, full event log, integrity fingerprint) and a CSV of values. |
| **Works offline** | If a tablet drops off Wi-Fi, values, checks and photos are kept on the device and sent when it reconnects; resending can't record anything twice. Timers and signatures that need a password wait for the connection. |

## Use it with your team today (one laptop, lab Wi-Fi)

1. Install Node 22.18 or newer on any laptop that stays in the lab.
2. Clone and start the app:
   ```bash
   git clone https://github.com/ArmaanMalhotra/armaans-ingenium && cd armaans-ingenium
   npm ci && npm run serve
   ```
3. Find the laptop's address (`ipconfig getifaddr en0` on a Mac).
4. Everyone on the same network opens `http://<that-address>:3000` on a tablet, phone or laptop.
5. The first person creates the admin account, then adds the team under **Admin → Users**.

Everything is stored in `./data` on that laptop, so keep a copy somewhere else: **Admin → Backups → Download complete backup** gives one ZIP with the database and every photo. To explore with example data first, run `npm run serve:demo-data` instead.

Planning a trial? See [docs/PILOT.md](docs/PILOT.md) for a one-week pilot plan.

## Run it for your team

```bash
# Node 22.18+ (runs TypeScript directly; no build step for the server)
npm ci
npm run build          # build the web app
npm start              # http://localhost:3000 — create the admin account on first visit
```

Data lives in `./data` (embedded PostgreSQL via PGlite, uploaded photos, automatic daily database snapshots). To restore a complete backup into a new, empty folder:

```bash
npm run restore -- ingenium-backup.zip ./data-restored
DATA_DIR=./data-restored npm start
```

- **Real PostgreSQL:** set `DATABASE_URL=postgres://…`.
- **Docker:** `docker compose up -d` runs the app, PostgreSQL 17 and daily `pg_dump` backups.
- **Example data:** `SEED_DEMO=true npm start`.
- **Simulated flatsat telemetry:** add `SIM_TELEMETRY=true`.

Other settings:

| Variable | Default | |
|---|---|---|
| `PORT` | 3000 | |
| `DATA_DIR` | `data` | embedded database, photos, backups |
| `DATABASE_URL` | — | use a PostgreSQL server |
| `COOKIE_SECURE` | false | set `true` behind HTTPS |
| `BANNER_TEXT` | — | e.g. an export-control notice shown on every page |
| `WEBHOOK_URL` | — | posts a short notice to a chat channel (Slack-style incoming webhook) when a signature, decision or review is needed, a run closes or an anomaly opens. It sends numbers and titles, never measured values. |
| `PUBLIC_URL` | — | the address people open the app at, for links in those notices |
| `TIME_ZONE` | the server's | the lab's time zone, e.g. `America/Los_Angeles`. A calibration runs out at midnight there. Set it when you use Docker, which runs in UTC. |
| `PDF_FONT` | built-in | path to a TrueType font for PDFs, if you write in Chinese, Japanese, Korean, Arabic, Hebrew or Hindi |
| `BACKUP_EVERY_HOURS` / `BACKUP_KEEP` | 24 / 14 | embedded-database backups |

**Development:** `npm run dev` runs the API and Vite together. Other commands:
- `npm run dev:demo` — the in-browser demo build;
- `npm run check` — typecheck and tests;
- `node e2e/demo-smoke.mjs <url>` — a browser smoke test of the demo;
- `node e2e/campaign.mjs <url>` and `node e2e/offline.mjs <url>` — browser walks of a server started with `npm run serve:demo-data`.

## Connect your lab

1. In the app: **Admin → API tokens → New token**. Each token is its own *instrument* account. It can publish telemetry and record values, but it can never sign.
2. Publish:

```python
from ingenium_client import IngeniumClient
c = IngeniumClient("http://localhost:3000", token="aig_…")
c.publish({"eps.vbat": 7.91, "obc.temp": 24.2}, source="flatsat bridge")
c.record(run_id, 3.301, channel="dmm.v1")   # into the first open step bound to dmm.v1
```

Ready-made bridges are in [`clients/python/examples`](clients/python/examples):
- PyVISA/SCPI multimeter
- serial/UART `name=value` lines
- UDP JSON
- OpenC3 COSMOS (polled over its JSON-RPC API)
- a simulator

## Architecture

- **One TypeScript codebase.** The run engine (`src/shared/run.ts`) is a pure function that turns the procedure snapshot plus the event log into the run state. The server uses the same rules to refuse invalid actions that the browser uses to grey out buttons.
- **Server:** Hono, PostgreSQL (PGlite embedded or a real server) and plain SQL with append-only triggers. Live updates go over Server-Sent Events.
- **Web:** React 19, TanStack Query, Tailwind 4.
- **Tests:** `npm test` uses an in-memory database. Set `TEST_DATABASE_URL=postgres://…` (a server where you may create databases) to run the same tests on PostgreSQL.
- **Demo mode:** the same Hono app and PGlite run in the page (IndexedDB storage). That's how GitHub Pages hosts a fully working instance with no backend.

Research behind the design — Open Ingenium, Epsilon3, standards, COSMOS licensing — is in [`research/`](research/RESEARCH_REPORT.md).

## Status and caveats

This is an early release for pilot testing. The templates and their example limits come from public documents and have not been reviewed by a test engineer: check every limit against your own requirements. It is not validated for regulated (e.g. 21 CFR Part 11 / AS9100) use. Demo procedures and values are invented examples, not flight data. Do not put export-controlled data in the public demo: it stays in your browser, but the demo has no access control beyond your device.

Licensed under Apache-2.0. See [NOTICE](NOTICE) for credits.
