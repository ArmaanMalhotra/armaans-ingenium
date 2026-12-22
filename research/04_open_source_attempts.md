# 04: Other open-source and vibecoded attempts at electronic procedures

*Research date: 2026-12-21. Read-only research: GitHub search and API (`gh`), web search, Hacker News (Algolia API), and project docs. Nothing was cloned or run. Licences were checked against each repo's LICENSE file through `gh api repos/<repo>/license` unless marked otherwise. Star counts and dates are as of today.*

*Labels: **[Fact]** means checked in the source. **[Inference]** means my judgement. Open Ingenium is covered in `01_open_ingenium.md` and appears here only briefly.*

---

## Summary

1. **Nobody has built a mature, open-source Epsilon3.** No project offers the whole set: versioned and approved procedures, live multi-user runs with named sign-offs, limit checks, redlines folded back into the next version, and an as-run PDF. The NASA-AMMOS "Open Mission Software Landscape" has no procedure-execution category at all ([landscape.yml](https://github.com/NASA-AMMOS/landscape)). Commercial "Epsilon3 alternatives" lists name no open-source option ([WorkCell](https://workcell.ai/alternatives/epsilon3)). **[Fact]** The gap is real.
2. **The closest match by far is `procnote`** from the University of Tokyo's Intelligent Space Systems Lab ([ut-issl/procnote](https://github.com/ut-issl/procnote)). It is dual-licensed **MIT or Apache-2.0**, written in Rust and React, and under very active development (last push 2026-12-21). What it already has:
   - Markdown/YAML procedure templates with measurement limits.
   - An append-only, event-sourced as-run log that records who did each action.
   - Live updates in the browser over a WebSocket.
   - Offline recording in the browser, with sync and conflict handling.
   - Collaborative template editing (Yjs/Hocuspocus with BlockNote).
   - Phone photo upload links, and PostgreSQL plus S3 storage.

   What it lacks: approvals, role-based sign-off gates, a redline-to-next-version workflow, a PDF report, and its own login (it relies on Cloudflare Access). It is still pre-1.0 (v0.0.5), has essentially one human maintainer, and says it may change "without notice". **[Fact]** It is the strongest fork or borrow candidate after Open Ingenium, and it may be a better architectural base. **[Inference]**
3. **Carbon** ([crbnos/carbon](https://github.com/crbnos/carbon), about 2.9k stars) is an open-core manufacturing ERP, MES and QMS. Its procedures are versioned, have Draft, Active and Archived states, and use step types such as Measurement, Checkbox, Person and File. It even ships a "satellite" demo dataset. Its core is **AGPL-3.0-only**, and its enterprise files (for example `ApprovalRuleForm.ee.tsx`) are under a commercial licence. **[Fact]** It is too heavy to fork for our purpose, and the AGPL would bind our licence. It is a good source of ideas, or a system a team might run alongside ours for parts and inventory. **[Inference]**
4. **Licence warning: OpenC3 COSMOS is no longer open source.** COSMOS 7 (released in 2026) moved from AGPL-3.0 to the **"OpenC3 Builder's License"**, a modified Elastic License 2.0. It forbids offering COSMOS as a hosted service and forbids commercial distribution of changes. On 2026-10-03 it added a clause: you may not use the software "to develop, offer, or support a competing product". Its Python client package is under the same licence. ([LICENSE.md](https://github.com/OpenC3/cosmos/blob/main/LICENSE.md), [license history](https://github.com/OpenC3/cosmos/commits/main/LICENSE.md), [OpenC3 docs](https://docs.openc3.com/docs/meta/licenses)) **[Fact]** This affects how we integrate: talk to COSMOS over its network API with our own client code, and never bundle COSMOS code. Get the competing-product clause reviewed. **[Inference]**
5. **The "vibecoded" attempts found are all demos or portfolio pieces, and none has a licence.** Five are listed in §3.6. Without a licence the code is all rights reserved, so **none can legally be forked**. **[Fact]** One is useful as a warning: a sales demo of an Epsilon3-style app shows a real bug where a step's status advances with no saved audit record ([aghlichl/Epsilon3-Cursor-Demo](https://github.com/aghlichl/Epsilon3-Cursor-Demo)).
6. **Other open-source projects in the space do not fit.** Mission-control frameworks (Yamcs, AGPL; Open MCT, Apache-2.0) do automated scripts or telemetry display, not manual signed-off procedures. MES, electronic lab notebook (ELN) and LIMS projects (OpenMES, eLabFTW, SENAITE) are mostly copyleft. Their main value is design patterns, especially eLabFTW's tamper-evidence: RFC 3161 timestamps, Ed25519 signatures and entry locking. **[Fact/Inference]**
7. **Permissive building blocks exist for every major piece.** Yjs, Hocuspocus, TipTap core, ProseMirror, Dexie, PowerSync, Supabase, PocketBase, Better Auth, react-pdf, Typst, Gotenberg, pdfmake, Uppy, signature_pad, pgaudit and InvenTree are all MIT, Apache or similar. Three traps: **BlockNote's "XL" packages (including its PDF exporter) are GPL-3.0**, **immudb is BSL**, and **Convex is FSL**. See §5.

---

## 1. Ranked table: most relevant projects

Fit is scored against our v1 needs: authoring, versioning and approvals, execution with sign-offs, limits, redlines, real-time collaboration, offline use, and an as-run PDF.

| # | Project | Licence (verified) | Stars | Last push | Stack | Fit to our needs | Fork / borrow? |
|---|---|---|---|---|---|---|---|
| 1 | [ut-issl/procnote](https://github.com/ut-issl/procnote) | **MIT OR Apache-2.0** (dual: `LICENSE-MIT`, `LICENSE-APACHE`) | 15 | 2026-12-21 | Rust (axum, Tauri 2), React, Vite, WASM, PostgreSQL, Node Hocuspocus/Yjs, BlockNote | **High on execution**: steps, checkboxes, measurement limits, attachments, notes, attribution per event, live view, offline-first, collaborative template editing. **Missing**: approvals, sign-off roles, redline merge, PDF, own auth | **Serious fork candidate or primary reference.** Permissive licence. Pre-1.0 and has one maintainer |
| 2 | [OpenIngenium](https://github.com/OpenIngenium) (JPL) | Apache-2.0 (17 repos) | 0–few | 2026-12-21 | Vue 2, Node, Python microservices | See `01_open_ingenium.md` | See `01_open_ingenium.md` |
| 3 | [crbnos/carbon](https://github.com/crbnos/carbon) | **AGPL-3.0-only** core plus **commercial** `.ee` files | 2,915 | 2026-12-21 | React Router 7, Supabase/Postgres, Inngest, TipTap, React PDF | **Medium**: versioned procedures with Measurement, Checkbox, Person and File steps run inside manufacturing jobs; inspections, NCR/CAPA, serial traceability. It is a whole ERP, and approval rules are enterprise-only | **Borrow ideas only.** A fork would force AGPL on us and bring a huge ERP with it |
| 4 | [Mes-Open/OpenMes](https://github.com/Mes-Open/OpenMes) | AGPL-3.0 | 231 | 2026-12-17 | PHP Laravel, PostgreSQL | **Low–medium**: process templates, step-by-step operator guidance, immutable audit log enforced in Postgres, roles. Shop-floor production focus, no limits or redlines | Ideas only (AGPL, PHP) |
| 5 | [AudacySpace/quantum](https://github.com/AudacySpace/quantum) | MIT | 2 | 2022-01-04 | MEAN (AngularJS 1.6, Express, MongoDB) | **Medium on concept**: "Electronic Procedures" for space mission ops, with roles, sections and steps, running and archived instances, Excel-template upload. Abandoned, and the stack is end-of-life | Ideas only (Excel import, roles). Do not fork |
| 6 | [yamcs/yamcs](https://github.com/yamcs/yamcs) | AGPL-3.0 | 348 | 2026-12-16 | Java, Angular web UI | **Low**: "Procedures" means running server-side scripts; command stacks for commanding. No manual sign-off checklists | Integrate later as a telemetry/command source over its API; do not fork |
| 7 | [nasa/openmct](https://github.com/nasa/openmct) | Apache-2.0 (`LICENSE.md`) | 13,255 | 2026-12-19 | JavaScript, Vue | **Low for procedures, high for telemetry display**: plots, LAD tables, notebook, operator-status plugins | Embed components for live telemetry in steps (later phase) |
| 8 | [OpenC3/cosmos](https://github.com/OpenC3/cosmos) | **OpenC3 Builder's License V2** (source-available; not OSI) | 281 | 2026-12-21 | Ruby, Python, Vue | **Low as a base, important as an integration target** (Script Runner, telemetry/command API) | **Do not fork or bundle.** Integrate over the network API only. Legal check needed |
| 9 | [elabftw/elabftw](https://github.com/elabftw/elabftw) | AGPL-3.0 | 1,521 | 2026-12-21 | PHP, MySQL | **Low** (lab notebook), but a **strong model for tamper-evidence**: RFC 3161 timestamps, Ed25519 signatures, locking, revisions | Copy the *design* of signing and timestamping, not the code |
| 10 | [inventree/InvenTree](https://github.com/inventree/InvenTree) | MIT | 8,235 | 2026-12-21 | Python Django, React | **Complementary**: parts, serial numbers, builds, per-stock-item test templates and results with required value or attachment | Integrate later (link procedure runs to serial numbers). MIT, so we could also borrow code |
| 11 | [spacecompute/SPELL](https://github.com/spacecompute/SPELL) | GPL-3.0 | 7 | 2015-09-15 | Java (Eclipse RCP), Python | **Low**: the SES "Satellite Procedure Execution Language" is for *automated* procedures | Historical reference only |
| 12 | [shengsheng-cai/dqa-lab-platform](https://github.com/shengsheng-cai/dqa-lab-platform) | MIT | 3 | 2026-12-19 | FastAPI, React, SQLite | **Low–medium**: environmental-test lab SOP execution and ISO 17025 reports. AI-assisted build (README credits Claude Code and Codex) | Ideas only. Small, single-author portfolio project |
| 13 | [hrijul-tif/legion](https://github.com/hrijul-tif/legion) | **None** (all rights reserved) | 0 | 2026-10-22 | Next.js 16, Supabase, Pyodide | **Medium on lifecycle**: snapshot → review → test → approve, separation of duties enforced in Postgres, audited moves, Supabase Realtime presence | **Cannot fork.** Good architecture write-up for ideas |
| 14 | [rudolph-nck/ProcedureRunner](https://github.com/rudolph-nck/ProcedureRunner) | **None** | 0 | 2026-04-20 | Next.js, Prisma, SQLite | Claims a block builder, immutable published versions, runner mode, branded PDF export | **Cannot fork**. Unverified claims |
| 15 | [EmplifAI/showhow-work-spec](https://github.com/EmplifAI/showhow-work-spec) | Apache-2.0 | 2 | 2026-07-16 | JavaScript (no dependencies) | **Component**: work instructions as versioned JSON, with stable step IDs, canonical SHA-256 hashes, structural diffs, and flags when safety constraints are removed | Borrow the *idea* (diffs and hashes for versions and redlines). Too small to depend on |

Not ranked but checked: [nasa/maestro](https://github.com/nasa/maestro), "Procedure authoring tool" for EVA/IVA. It is only a placeholder README (2021) with no licence and no code. **[Fact]**

---

## 2. Licence implications (plain English)

| Licence type | Examples here | What it means for us |
|---|---|---|
| **Permissive** (MIT, Apache-2.0, BSD, PostgreSQL) | procnote, Open Ingenium, Open MCT, InvenTree, Quantum, most libraries in §5 | We can fork, modify, host and relicense our combined work under MIT or Apache. We must keep copyright and licence notices, and Apache's NOTICE file. Apache also grants a patent licence. |
| **Weak copyleft** (MPL-2.0, LGPL-3.0, EPL) | BlockNote core (MPL), Odoo (LGPL-3), Olog (EPL-1.0) | We can use them as libraries in a permissively licensed app. Changes to *those files* must stay open under the same licence. |
| **Strong / network copyleft** (GPL-3.0, AGPL-3.0) | Carbon core, OpenMES, Yamcs, eLabFTW, SENAITE (GPL-2), SciLog (GPL-3), BlockNote XL packages (GPL-3), SPELL | If we copy their code, our project must use the same licence. For AGPL, anyone using our hosted app must be offered the source. That is allowed if we choose AGPL for ourselves, but it rules out MIT or Apache. Talking to them over a network API does not trigger this. **[Inference; standard reading]** |
| **Source-available, not open source** (BSL, FSL, Elastic-style, "Builder's License") | OpenC3 COSMOS 7, immudb (BSL), Convex backend (FSL-1.1) | We cannot fork these into an open-source project. COSMOS also bans hosted use and "competing products". Use them only as separate systems we connect to, if at all. |
| **No licence at all** | legion, ProcedureRunner, the Epsilon3 portfolio clones, Epsilon3's own Python SDK | All rights reserved. **Do not copy code.** Reading them for ideas is fine. |

**OpenC3 COSMOS in more detail:**
- **Old versions:** COSMOS 5 and 6 were "AGPL v3 with a few addendums". The addendums require keeping OpenC3 notices on derivative UIs and limit use of the trademark. ([old LICENSE.txt at the parent of commit c0e87d99](https://github.com/OpenC3/cosmos/commit/c0e87d99)) **[Fact]**
- **The switch:** COSMOS 7 moved to the Builder's License in January 2026. OpenC3 says the reason is compatibility with its planned app store, and that plugins can now be built "free of AGPL licensing restrictions" ([COSMOS 7 launch](https://openc3.com/news/cosmos-7-launch), [v7.0.0 release](https://github.com/OpenC3/cosmos/releases/tag/v7.0.0)). **[Fact]**
- **The competing-product clause:** added on 2026-10-03 (commit `0cdd00cc`, "Add limitation on deriving a competing product"). **[Fact]**
- **Client library:** `openc3/python/pyproject.toml` declares `license = "LicenseRef-OpenC3-Builders-License"`. **[Fact]** If we want our project to be purely open source, we should write our own small HTTP/JSON-RPC client rather than ship the `openc3` package. **[Inference]**
- **Older versions stay AGPL:** releases published under AGPL (v6.x) can still be used under AGPL. **[Inference; general licence principle, confirm with counsel]**

---

## 3. Per-project notes

### 3.1 procnote (ut-issl): closest existing analogue

- **What it is:** "A procedure execution tool for tracking step-by-step procedures with checkboxes, data inputs, attachments, and notes." It started as an event-sourced Tauri 2 desktop app and now also runs in a browser through `procnote-server` ([README](https://github.com/ut-issl/procnote), [CLAUDE.md](https://github.com/ut-issl/procnote/blob/main/CLAUDE.md)). Its homepage is `space.t.u-tokyo.ac.jp/procnote`. **[Fact]**
- **Maturity:** releases v0.0.3 (2026-04), v0.0.4 and v0.0.5 (2026-07). A warning in the README says the CLI, template grammar, event log schema and storage layout "are all subject to change without notice". Created 2026-02-01. One human contributor (136 commits) plus Renovate's dependency-update bot (391 commits). It has CI, pre-commit hooks, CodeRabbit review and Rust plus frontend tests. **[Fact]**
- **AI-assisted development:** the repo has a `CLAUDE.md` with Claude-specific instructions. About 20 large feature PRs were merged on 2026-10-17 alone, covering the server, Postgres storage, WASM offline mode, collaboration, live updates and Cloudflare Access ([PR list](https://github.com/ut-issl/procnote/pulls?q=is%3Apr+is%3Aclosed)). **[Fact]** This is probably the most serious public example of an AI-assisted build in this exact niche. **[Inference]**
- **Template format:** Markdown with YAML frontmatter (`id`, `title`, `version`, `equipment`, `requirement_traces`).
  - `##` headings are steps.
  - Task-list items are checkboxes.
  - Fenced `inputs` blocks define typed inputs: `measurement` (with `unit` and `expected.min`/`max`), `text`, `selection` (with an expected value) and `attachment` (stored with a SHA-256 hash).
  - Markdown table cells can be inputs (PR #518). **[Fact]**
  - It is git-friendly and easy for an AI to generate. Worth adopting or staying compatible with for import and export. **[Inference]**
- **Execution model:**
  - Every execution is an append-only JSONL event log. There are 13+ event types: ExecutionStarted, Completed (Pass, Fail or Aborted), Aborted, Reopened, StepAdded, StepSkipped, StepUnskipped, CheckboxToggled, InputRecorded, InputCleared, NoteAdded and others, plus attachment events.
  - Reversals are explicit events, never edits. Log files are "never modified after creation".
  - Each event carries `recorded_by` (the email from the verified Cloudflare Access token, which overrides anything the client sends), a device and an event ID.
  - A snapshot of the template is stored with each execution. **[Fact]**
- **Real-time:** `GET /api/executions/{id}/live` is a WebSocket that sends a sequence number after each write, and clients then refetch. "Show other operators' records live" (PR #487). **[Fact]**
- **Offline:**
  - The browser records locally first: IndexedDB, with the same Rust state machine compiled to WASM.
  - A service worker caches the app shell.
  - It syncs on startup, when the connection returns, every 30 s and after each action.
  - Conflicting events are kept for a person to resolve and never dropped.
  - There is backup and restore of unsynced records. **[Fact]** This matches our "bad lab Wi-Fi" requirement unusually well.
- **Storage:** filesystem by default, or PostgreSQL plus an S3-compatible object store such as Cloudflare R2. There is import and export between the two. **[Fact]**
- **Collaborative authoring:** a Node Hocuspocus service stores Yjs documents of templates in Postgres and edits them with BlockNote. Templates can be archived but their IDs are never reused. **[Fact]**
- **Photos:** each execution can have a phone upload link that works without logging in. Files land in an inbox and are assigned to steps on the execution screen. **[Fact]**
- **Gaps against our v1:**
  - No review or approval workflow for procedure versions. A template is either a workspace file or a shared, editable document.
  - No role-based or required sign-offs per step; there is only attribution of who did each action.
  - No formal redline object. StepAdded during a run exists, but nothing feeds redlines back into a new version.
  - No PDF as-run report.
  - No built-in user management (it needs Cloudflare Access with Google login).
  - No leases or checkouts yet.
  - No telemetry or COSMOS hooks. **[Fact, from the code tree and docs; absence of evidence]**
- **Fork assessment:** **[Inference]**
  - *For:* a permissive licence, a strong event-sourced audit core, and offline sync and live updates already solved, which are two of the hardest parts.
  - *Against:* five moving parts (Rust core, WASM build, axum server, Node collab service, React SPA, plus optional Tauri desktop). That is a lot for a non-technical founder to run and debug, even with AI help. It depends on Cloudflare Access for identity. It is pre-1.0, with one maintainer and churning formats.
  - *Options:* (a) fork and add approvals, sign-offs, redlines, PDF and auth; (b) work with the maintainer upstream and build on top; (c) build fresh in TypeScript and copy its *design*: event types, template format, offline outbox and conflict rules. Licensed MIT or Apache, so even code-level borrowing is allowed with attribution.

### 3.2 Carbon (crbnos/carbon): open-core manufacturing ERP, MES and QMS

- **Licence:** AGPL-3.0-only, except `packages/ee/` and any `*.ee.*` file, which are under the Carbon Commercial License ([LICENSE](https://github.com/crbnos/carbon/blob/main/LICENSE)). **[Fact]**
- **Procedures:**
  - The `procedure` table has a `version`, a status (`Draft`/`Active`/`Archived`; activating one version archives the previous one) and JSON content.
  - The `procedureStep` table has types `Value`, `Measurement`, `Checkbox`, `Timestamp`, `Person`, `List` and `File`.
  - Procedures attach to job operations and run on operator terminals ([migration](https://github.com/crbnos/carbon/blob/main/packages/database/supabase/migrations/20250216192838_procedures.sql), [lifecycle](https://github.com/crbnos/carbon/blob/main/packages/database/src/lifecycle/procedure.ts)). **[Fact]**
- **Other relevant pieces:** digital travelers, inspections, FAI, nonconformance and CAPA, calibration, lot and serial genealogy, realtime subscriptions, TipTap and React PDF documents, Postgres row-level security, and seed datasets that include `satellite` ([README](https://github.com/crbnos/carbon)). **[Fact]**
- **Assessment:** it is the most production-grade open-source neighbour, but it is a full ERP built around manufacturing jobs rather than test campaigns. Approval rules sit behind the commercial line. A fork would make our project AGPL. Useful as a reference for schema and Supabase patterns, and possibly as a recommendation to teams who also need inventory and ERP. **[Inference]**

### 3.3 Space mission-control frameworks (integrate with, don't fork)

- **Yamcs** (AGPL-3.0, Java):
  - The web UI's "Procedures" section only offers "Run a script" from `etc/scripts`, with arguments supplied up front. Runs show as Activities that pass or fail by exit code ([docs](https://docs.yamcs.org/yamcs-server-manual/web-interface/procedures/)).
  - Command stacks run commands in order, with arming, skip and restart ([commanding](https://docs.yamcs.org/yamcs-server-manual/web-interface/commanding/), [Studio command stack](https://docs.yamcs.org/yamcs-studio/display-runner/command-stack/)).
  - No manual sign-offs, limits or as-run records. **[Fact]**
  - A possible later telemetry source alongside COSMOS. **[Inference]**
- **Open MCT** (Apache-2.0):
  - Its plugins include `notebook`, `plot`, `LADTable`, `telemetryTable`, `operatorStatus`, `planExecutionMonitoring`, `activityStates` and `faultManagement` ([src/plugins](https://github.com/nasa/openmct/tree/master/src/plugins)).
  - The marketing site says it shows "procedures", but the repo has no procedure-execution plugin. **[Fact]**
  - Embedding its plots or tables inside steps is a realistic way to add live telemetry later. **[Inference]**
- **OpenC3 COSMOS:** see §2. COSMOS Script Runner runs automated Ruby or Python procedures. The licence makes it an integration target only. **[Fact/Inference]**
- **F´ GDS** ([nasa/fprime-gds](https://github.com/nasa/fprime-gds), Apache-2.0, Python): a ground data system for F´ flight software. It is relevant only if the CubeSat's flight software is F´. **[Fact/Inference]**
- **SPELL** (SES, GPL-3.0, 2015): an automated satellite procedure language and executor on Eclipse RCP, with procedures written in Python ([repo](https://github.com/spacecompute/SPELL), [SourceForge wiki](http://sourceforge.net/p/spell-sat/wiki/Home/)). Dormant. **[Fact]**

### 3.4 MES and work-instruction projects

- **OpenMES** ([Mes-Open/OpenMes](https://github.com/Mes-Open/OpenMes), AGPL-3.0, PHP Laravel and Postgres, created 2026-02):
  - Features: process templates, step-by-step guidance, problem reporting from any step, an "immutable audit log" enforced in PostgreSQL, Admin, Supervisor and Operator roles, and a tablet-first UI.
  - Its README claims "ISO 9001, AS9100 compatible audit trail". **[Fact; the claim is the project's own, unverified]**
  - Many look-alike forks exist on GitHub. Use the `Mes-Open` upstream.
- **Other MES repos:** [SMEWebify/WebErpMesv2](https://github.com/SMEWebify/WebErpMesv2) (LGPL-3.0), [iplus-framework/iPlusMES](https://github.com/iplus-framework/iPlusMES) (GPL-3.0) and [factorysemantics/factorysemantics-mes](https://github.com/factorysemantics/factorysemantics-mes) (Apache-2.0, OPC UA and OEE). All focus on production lines, not test procedures. **[Fact, from repo descriptions]**
- **qcadoo MES** ([qcadoo/mes](https://github.com/qcadoo/mes), AGPL-3.0) and **Odoo** ([odoo/odoo](https://github.com/odoo/odoo), community edition LGPL-3.0): general manufacturing. Odoo's Quality and MRP work-order modules are mostly in its proprietary Enterprise edition. **[Fact for the licences; Odoo editions per general knowledge, verify]**
- **ERPNext** ([frappe/erpnext](https://github.com/frappe/erpnext), GPL-3.0, 42k stars): has Quality Inspection templates and procedures. A community pharma app adds "21 CFR Part 11 eBR, dual sign-off" ([repo](https://github.com/shyampandey1104/erpnext-pharmaceutical-batch-recall-21cfr11), licence listed as "other"). **[Fact; I did not deep-dive the features]**
- **Passdown** ([nanwer/passdown](https://github.com/nanwer/passdown), AGPL-3.0, alpha 2026-09): visual step-by-step guides with drafts and immutable published releases, annotated photos, and a tools and materials catalogue. No execution, approvals or collaborative editing yet. **[Fact]** Good UX reference for authoring. **[Inference]**
- **DigitME2/work_instructions_webapp** ([repo](https://github.com/DigitME2/work_instructions_webapp), Apache-2.0, Flask, dormant since 2023): displays work instructions and takes operator input. Tiny. **[Fact]**
- **Gopi-MES/digital-work-instructions-app** (no licence, 2026-11): a "Tulip-style" demo with measurements checked against spec limits that gate quality. Cannot fork. **[Fact]**
- **Sequences as Code** ([dxc-technology/Sequences-as-Code](https://github.com/dxc-technology/Sequences-as-Code), MPL-2.0, dormant since 2023): guided sequences stored as code in GitHub. Mostly for training. **[Fact]**

### 3.5 ELN, logbook and LIMS projects (patterns for audit and signing)

- **eLabFTW** (AGPL-3.0, about 1.5k stars, very active):
  - Hashes a JSON export of an entry and gets an RFC 3161 token from a timestamp authority. The archive is immutable and can be checked with `openssl ts -verify`.
  - Creates detached Ed25519ph signatures with signed metadata about who signed, when and why.
  - Supports entry locking, a full audit log and revisions ([traceability docs](https://doc.elabftw.net/docs/edge/usage/traceability-and-auditability/)).
  - Its docs say compliance depends on how a lab configures, validates and uses it. **[Fact]**
  - This is the best open-source model for "tamper-evident as-run record" features. **[Inference]**
- **SENAITE LIMS** (GPL-2.0): per-object audit snapshots recording the user, time and changed fields. A core maintainer says it has *no* 21 CFR Part 11 e-signatures ([SENAITE](https://www.senaite.com/), [Riding Bytes guide](https://ridingbytes.com/insights/what-is-senaite-lims/)). **[Fact]**
- **Electronic logbooks from physics labs:** Olog ([Olog/phoebus-olog](https://github.com/Olog/phoebus-olog), EPL-1.0, from Brookhaven, Oak Ridge and Michigan State), SciLog ([paulscherrerinstitute/scilog](https://github.com/paulscherrerinstitute/scilog), GPL-3.0), BELY ([AdvancedPhotonSource/BELY](https://github.com/AdvancedPhotonSource/BELY), custom licence) and RSpace ([rspace-os/rspace-web](https://github.com/rspace-os/rspace-web), AGPL-3.0). These are shift and experiment logs, not step execution. **[Fact]** At most, they could be a "run log" pattern for us.

### 3.6 Vibecoded, portfolio and demo attempts (none can be forked)

| Repo | What it is | Licence | Notes |
|---|---|---|---|
| [larrytzhang/Epsilon3](https://github.com/larrytzhang/Epsilon3) | "Procedure Compliance Checker": a prototype of Epsilon3's "Adapt with AI" feature. Upload a procedure and Claude scores it against eight criteria (AS9100, MIL-STD-882, etc.). Next.js 15 | None | Portfolio piece. AI-review idea for later, not core execution |
| [aghlichl/Epsilon3-Cursor-Demo](https://github.com/aghlichl/Epsilon3-Cursor-Demo) | "High-fidelity mock of the Epsilon3 procedure-execution platform" for a Cursor sales demo | None | Shows a real class of bug: `Promise.all` writes the status and the audit log together and swallows audit failures, so a step can advance with no audit record. **Lesson: the state change and the audit write must be one atomic transaction or one event.** |
| [hrijul-tif/legion](https://github.com/hrijul-tif/legion) | "MOS prototype" for automated Python procedures. Browser IDE (Monaco, Pyodide), snapshot → review → test → approve lifecycle in a Postgres `SECURITY DEFINER` function with separation of duties, Supabase Realtime presence. Seeded with demo procedures | None | Approval state-machine design worth studying ([ARCHITECTURE.md](https://github.com/hrijul-tif/legion/blob/main/docs/ARCHITECTURE.md)) |
| [rudolph-nck/ProcedureRunner](https://github.com/rudolph-nck/ProcedureRunner) | "Procedure Builder": drag-and-drop blocks (checklists, approvals, signatures), immutable published versions, runner mode, PDF export. Next.js, Prisma, SQLite | None | Single commit day. Claims unverified |
| [skytek2026/ares](https://github.com/skytek2026/ares) | "Complex procedure authoring system for the space sector" | None | HTML only, no README |

Other searches turned up no vibecoded Epsilon3 clone: GitHub, HN Algolia (for "epsilon3", "electronic procedures", "procedure execution" and "checklist execution"), and the [vibecoded-clone directory](https://vibecodedapps.vercel.app/). The only HN items about Epsilon3 are its own [Launch HN (YC S21)](https://news.ycombinator.com/item?id=27906787) and funding news. Its founders said there that most teams "still do this on paper or Microsoft Word". Closest general-purpose hit: [Show HN: Steplist](https://steplist.app/) (2024), a repeatable-checklist SaaS that is not open source. **[Fact]**

### 3.7 Generic workflow and BPM engines (not recommended as a base)

Budibase, ProcessMaker CE, Joget, Flowable and Camunda come up as "open-source Process Street alternatives" ([SaaSHub](https://www.saashub.com/open-source/process-street-alternatives), [AlternativeTo](https://alternativeto.net/software/process-street/?license=opensource)). They model BPMN approvals well but have no concept of as-run hardware procedures, limits or redlines. Camunda's self-managed production use also needs a licence. **[Fact for the listings; licences not individually verified here]** Using one as a base would cost more than building the domain model directly. **[Inference]**

---

## 4. What nobody has built (our opening)

Across everything found, **no open-source project combines** these four things:
1. A controlled document lifecycle: draft → review → approved release, with e-signatures.
2. Live execution with role-gated, named sign-offs and limit checks.
3. Redlines captured during a run and merged into the next approved version.
4. A tamper-evident, exportable as-run package (PDF plus raw data).

procnote covers most of item 2 and the data side of item 4. Carbon covers item 1 inside an ERP under AGPL. eLabFTW shows how to do the signing and timestamping part of item 4. **[Inference]**

---

## 5. Reusable components (licences verified via `gh api` on 2026-12-21)

### Real-time collaboration and offline sync
| Component | Licence | Use |
|---|---|---|
| [Yjs](https://github.com/yjs/yjs) | MIT | CRDT for collaborative editing of procedure documents |
| [Hocuspocus](https://github.com/ueberdosis/hocuspocus) | MIT | Yjs WebSocket server with a database extension. procnote uses it |
| [y-indexeddb](https://github.com/yjs/y-indexeddb) | MIT | Offline persistence for Yjs docs in the browser |
| [Automerge](https://github.com/automerge/automerge) | MIT | Alternative CRDT |
| [Dexie.js](https://github.com/dexie/Dexie.js) | Apache-2.0 | IndexedDB wrapper for an offline outbox of run events |
| [PowerSync service](https://github.com/powersync-ja/powersync-service) | Apache-2.0 (repo LICENSE) | Postgres to SQLite-in-browser sync. Also sold as a hosted service. Confirm the self-host terms of client SDKs |
| [Electric](https://github.com/neondatabase/electric) | Apache-2.0 | Postgres sync. The repo now lives under `neondatabase` and is re-described as "agent platform built on sync", so the project's direction is shifting **[Fact; implications are inference]** |
| [RxDB](https://github.com/pubkey/rxdb) | Apache-2.0 core | Offline-first DB. Some plugins are paid "premium" **[per vendor; verify]** |
| [Zero / rocicorp mono](https://github.com/rocicorp/mono) | Apache-2.0 | Sync engine (newer) |
| [InstantDB](https://github.com/instantdb/instant) | Apache-2.0 | Realtime and offline backend |
| [TinyBase](https://github.com/tinyplex/tinybase) | MIT | Small reactive store with sync |
| ~~[Convex backend](https://github.com/convex/convex-backend)~~ | **FSL-1.1-Apache-2.0** (source-available, becomes Apache after 2 years) | Avoid if we want a purely open-source dependency tree |

### Backend, auth and database
| Component | Licence | Use |
|---|---|---|
| [Supabase](https://github.com/supabase/supabase) | Apache-2.0 | Postgres, auth, storage and realtime. Self-hostable. Used by Carbon and legion |
| [PocketBase](https://github.com/pocketbase/pocketbase) | MIT | Single-binary backend (SQLite, auth, files, realtime). Very easy to run on one lab laptop or server |
| [Better Auth](https://github.com/better-auth/better-auth) | MIT | Auth library (email, OAuth, passkeys, organisations) |
| [Drizzle ORM](https://github.com/drizzle-team/drizzle-orm) | Apache-2.0 | Type-safe SQL |
| [pgaudit](https://github.com/pgaudit/pgaudit) | PostgreSQL licence | Database-level audit logging |
| [supa_audit](https://github.com/supabase/supa_audit) | Apache-2.0 | Table change history in Postgres. Dormant since 2024 |

### Authoring: rich text and form or step builders
| Component | Licence | Use |
|---|---|---|
| [ProseMirror](https://github.com/ProseMirror/prosemirror-model) | MIT | Editor foundation |
| [TipTap](https://github.com/ueberdosis/tiptap) | MIT core | Editor on ProseMirror with Yjs collaboration. Some "Pro" extensions and the hosted collaboration service are paid **[per vendor; verify each extension used]** |
| [BlockNote](https://github.com/TypeCellOS/BlockNote) | MPL-2.0 core; **`@blocknote/xl-*` packages GPL-3.0** (or commercial) | Notion-like block editor (procnote uses it). **Its XL packages, including the PDF and DOCX exporters, are GPL-3.0. Don't use them in a permissively licensed app** |
| [SurveyJS form library](https://github.com/surveyjs/survey-library) | MIT (runtime) | Renders forms. The visual "Creator" builder is commercial **[per vendor]** |
| [JSON Forms](https://github.com/eclipsesource/jsonforms) | MIT | Forms driven by JSON Schema (data-entry fields in steps) |
| [react-jsonschema-form](https://github.com/rjsf-team/react-jsonschema-form) | Apache-2.0 | Same idea |
| [showhow-work-spec](https://github.com/EmplifAI/showhow-work-spec) | Apache-2.0 | Idea source: canonical hashes and structural diffs of versioned work instructions |

### Execution: photos, signatures and inventory
| Component | Licence | Use |
|---|---|---|
| [Uppy](https://github.com/transloadit/uppy) | MIT | Photo and file upload with resumable uploads, camera capture and offline-friendly retries |
| [signature_pad](https://github.com/szimek/signature_pad) | MIT | Drawn signatures. Optional: the legal weight comes from authenticated identity plus intent, not the drawing **[Inference]** |
| [InvenTree](https://github.com/inventree/InvenTree) | MIT | Parts, serial numbers, builds and test results. Test templates can require a value or an attachment ([docs](https://docs.inventree.org/en/stable/part/test/)). Link runs to serial numbers through its REST API |
| [Open MCT](https://github.com/nasa/openmct) | Apache-2.0 | Embeddable telemetry plots and tables for later telemetry-in-steps |

### As-run report and PDF generation
| Component | Licence | Use |
|---|---|---|
| [react-pdf](https://github.com/diegomura/react-pdf) | MIT | Build PDFs from React components. Carbon uses it |
| [Typst](https://github.com/typst/typst) | Apache-2.0 | Fast, high-quality typeset reports from templates |
| [Gotenberg](https://github.com/gotenberg/gotenberg) | MIT | Docker service that turns HTML into PDF (Chromium) |
| [pdfmake](https://github.com/bpampuch/pdfmake) | MIT | Client-side PDF generation, so it works offline |

### Tamper-evidence and audit
| Component | Licence | Use |
|---|---|---|
| Hash-chained append-only event log (our own code, as in procnote's JSONL events) | n/a | Each event stores the previous event's hash, so a run's log is self-verifying **[design suggestion]** |
| RFC 3161 timestamping (e.g. via `openssl ts`, or a free or public timestamp authority) | n/a | Timestamp the final as-run package hash, as eLabFTW does |
| [Trillian](https://github.com/google/trillian) | Apache-2.0 | Verifiable append-only log (Merkle tree). Probably overkill for v1 |
| [Sigstore Rekor](https://github.com/sigstore/rekor) | Apache-2.0 | Public transparency log. Overkill for v1 and possibly unsuitable for sensitive data |
| ~~[immudb](https://github.com/codenotary/immudb)~~ | **BSL** (Business Source License) | Not open source. Avoid |

---

## 6. Recommendations from this strand

1. **Shortlist two fork candidates, not one:** Open Ingenium (see `01`) and **procnote**. Run a hands-on test of both against the v1 checklist before deciding. procnote's licence (MIT/Apache) and offline, event-sourced core are strong. Its Rust, WASM and Node complexity and its reliance on Cloudflare Access are the main risks. **[Inference]**
2. **Whatever we choose, adopt procnote's proven ideas.** **[Inference]**
   - An append-only event log per run, with explicit "undo" events.
   - A snapshot of the template stored with each run.
   - Attribution of every event to a verified identity.
   - An offline outbox, with conflicts kept for a human to resolve.
   - A Markdown/YAML template format with typed inputs and limits, which is AI-friendly and git-friendly.
   - Phone upload links for photos.
3. **Consider contacting the procnote maintainer** (through the repo's issues or discussions) about collaborating or upstreaming approvals, sign-offs, redlines and PDF. Joining forces could beat a hostile fork for a small open-source community. **[Inference; a decision for the founder]**
4. **Don't fork AGPL projects (Carbon, OpenMES, Yamcs, eLabFTW) unless we deliberately choose AGPL** for our own licence. Borrow designs, not code. **[Inference]**
5. **Treat COSMOS as an external system:** use a network API client we write ourselves, ship no COSMOS code, and have the competing-product clause reviewed before promoting the integration. **[Inference]**
6. **Make the audit write atomic with the state change.** The aghlichl demo bug is exactly what an auditor would catch. With event sourcing it comes for free, because the event *is* the state change. **[Inference]**
7. **Library choices:** stay with MIT or Apache dependencies, and specifically avoid BlockNote XL, immudb and Convex if we want a fully open-source stack.

---

## 7. Method and limits

- **Searches run:** GitHub repo search (keyword and topic: procedure execution, electronic procedures, epsilon3, work instructions, checklist execution, electronic batch record, SOP execution, electronic logbook, MES, mission operations, ELN, test traveler, redlines, and others), Hacker News (Algolia API) and general web search.
- **Partial coverage:** GitHub's search rate limit (30 per minute) cut a few queries short. Coverage of GitHub is broad but not exhaustive. Private, GitLab-hosted and university-internal tools would not appear.
- **Features stated from READMEs and code trees** were not run or tested. Where a feature is described as absent, that means I found no evidence of it, not that its absence was proven.
- **Individuals and teams:** no search was made for any individual or specific university team. Repos are cited by URL only.
