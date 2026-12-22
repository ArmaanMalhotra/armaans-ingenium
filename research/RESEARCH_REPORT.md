# Research Report: an open-source procedure-execution tool for hardware teams

*Prepared 21 December 2026. No app code has been written. This report summarises seven detailed research files in this folder; each makes the claims below with inline source links. Where this report states something without a link, the detail and citation are in the file named in that section's heading.*

| File | Covers |
|---|---|
| [`01_open_ingenium.md`](01_open_ingenium.md) | Hands-on audit of all 17 Open Ingenium repos, including what happened when I tried to run it |
| [`02_epsilon3.md`](02_epsilon3.md) | Epsilon3: company, features, pricing, customers, reviews, how it's built |
| [`03_landscape.md`](03_landscape.md) | NASA, ESA/DLR, commercial MES and generic tools, with a 20-tool comparison table |
| [`04_open_source_attempts.md`](04_open_source_attempts.md) | Other open-source / AI-built attempts and reusable components |
| [`05_stack_options.md`](05_stack_options.md) | Tech stack, real-time/offline design, audit trail, hosting costs, data model |
| [`06_trust_standards.md`](06_trust_standards.md) | AS9100/IA9100, NASA, CubeSat 101, FDA Part 11, ALCOA+, redline practice, checklists |
| [`08_cosmos_and_legal.md`](08_cosmos_and_legal.md) | OpenC3 COSMOS integration and licence; naming, licence choice, credit, export control |

---

## TL;DR

1. **Build fresh. Don't fork the Open Ingenium app.** Borrow its ideas, vocabulary and COSMOS code, with credit.
   - **What JPL published:** the *whole* Ingenium application went public between July 2025 and December 2026, flight-proven on Psyche and Europa Clipper. But it's the wrong base for us:
     - **Heavy:** ~20 Docker containers, two servers, seven databases.
     - **Outdated:** written in Vue 2, a framework that has had no support since 2023.
     - **Not entirely free:** it depends on a **paid, proprietary text editor (Froala)**.
     - **Built for JPL's set-up:** a single test conductor driving JPL's own ground software.
     - **Missing what we need most:** no approval workflow, no per-step named sign-offs or QA witness, no audit trail, no offline mode.
   - **What I ran:** I installed and ran its backend test suites (all ~4,370 unit tests across seven services passed) and built the web UI. The login page loads, but the full system needs Docker, which this Mac doesn't have.
   - **What it's still worth:** its redline design and 21,000-word user guide are the best free requirements document in this field.
2. **The market gap is real.** Epsilon3 Basic is confirmed at **$100/user/month, minimum 10 seats = $12,000/year**, with no API, no SSO and no education discount. Every other serious option is either agency-internal (NASA, ESA, DLR), quote-only commercial software built for factory lines, or a generic checklist tool with no limits, redlines or trustworthy record. Nothing open-source covers authoring → approved versions → signed, limit-checked runs → redlines → as-run PDF.
   - **Closest open-source effort:** **procnote**, a new, Claude-assisted, MIT/Apache tool from a University of Tokyo space lab. It gets the as-run event log right but has no approvals, sign-off roles, redline fold-back or PDF, and it's pre-1.0 with one maintainer. It's worth studying, and its maintainer is worth contacting.
   - **AI-built "Epsilon3 clones":** the ones found are unlicensed demos and can't be forked.
3. **"Trustworthy" is concrete, and achievable in a v1.** NASA's CubeSat 101 asks for **"signed, as-run test procedures… along with pictures of the as-run test setup"** and **"all steps time stamped."** AS9100/IA9100 auditors want, for every step:
   - who did it, and when;
   - what was measured against which limit;
   - every change recorded along with who authorised it;
   - no silent edits afterwards.
   We meet that with:
   - one account per person;
   - signatures that show name, time and meaning;
   - approved versions that can't be edited;
   - an append-only, hash-chained event log;
   - a two-person rule for redlines;
   - a PDF that shows all of the above.
4. **Recommended stack:**
   - **Language:** TypeScript everywhere.
   - **App:** React web app that works on tablets, plus a small Node server.
   - **Data:** PostgreSQL.
   - **Deployment:** one `docker compose up`, on a lab computer or a $6–15/month server.
   - **Bad Wi-Fi:** best answered by a server *on the lab network*, plus a small offline queue for sign-offs and photos.
   - **Running cost:** roughly **$0–20/month**, plus ~$12/year for a domain.
5. **COSMOS changed its licence in 2026, and it matters.**
   - **What changed:** COSMOS 7 is no longer AGPL open source. It's under the "OpenC3 Builder's License", which forbids using it "to develop, offer, or support a competing product". I checked this in the licence file.
   - **What we should do:** talk to COSMOS *only* over its network API with our own client, never bundle its code, and **ask OpenC3 in writing** before building the integration.
6. **Legal basics:**
   - **Name:** pick a new name. Not "Epsilon3", not "Ingenium".
   - **Licence:** Apache-2.0.
   - **Credit:** credit JPL/Caltech in a NOTICE file (exact text in §9).
   - **Hosting and export control:** make self-hosting the default because teams' own procedures and test data may be export-controlled. Don't run a public hosted service in v1.
7. **Timeline:** about **4–5 months of part-time vibecoding (10–15 hrs/week)** to a version PULSE-A can pilot alongside paper, and ~6 months to one they'd trust on a real campaign. COSMOS telemetry would add ~2 months after that.
   - **The hard part is not writing the code.** It is *verifying* that AI-written code records things correctly, and making a run faster than paper for a technician in gloves.

---

## 1. Open Ingenium (JPL/Caltech) → [`01_open_ingenium.md`](01_open_ingenium.md)

**What's in the 17 public repos.** Every repo is Apache-2.0 and was pushed in Oct–Dec 2026. Release 15.1.0 (Nov 2026) "completes our transition… to open source development."
- **The full web app is there**, not just libraries:
  - **UI:** Vue 2 plus an Express server.
  - **Core API, archive and execution server:** Node, plus Python/Tornado for execution, with ArangoDB 3.9 as the database.
  - **Supporting services:** auth (MySQL 5.6, LDAP/RSA), dictionary service, live execution monitor (Socket.IO), report server (PDF/diff/Excel), and search (Elasticsearch).
  - **Deployment:** a deployment wizard (Docker Compose, two servers).
- **Libraries and agents:** `ingenium-lib`, **`ingenium-lib-cosmos`** (a COSMOS client), reference steps, venue agents, and the docs site.
- **Missing from the public org:** three "MCP" (AI-agent) services that the deployment wizard references are not public.

**Maintainers.** Effectively three people at JPL: Chris Swan (product manager), Hongman Kim (architect) and Mahmudur Khan (lead developer). Repos have 0–2 stars each, there are no outside contributors yet, and the commit histories look like squashed internal code dumps.

**How complete and runnable it is.** Mature in features, since it was built from 2017 and used on Psyche and Europa Clipper ATLO. When I ran it locally:
- **What worked:**
  - All backend unit tests pass: 2,255 for core, 715 archive, 583 execution, 339 auth, 215 report, 207 dictionary, 54 monitor.
  - The UI builds in 34 seconds.
  - The UI server serves its "Europa Clipper Ingenium" login page.
- **What didn't:** logging in fails (HTTP 403) because the backend services run in Docker, which isn't installed on this Mac.
- **What full deployment expects:** Linux server VMs, SSL certificates and `/data` directories.
- **Caveat on the tests:** they are *mocked* unit tests, so they don't prove the whole system works end-to-end.

**Gaps against our needs:**
- **Approvals:** the docs say it has *"configuration management (versioning) and not configuration control (approval, formal release)"*.
- **Execution model:** one test conductor executes and other participants can't. There's no per-step QA/witness sign-off.
- **Redline fold-back:** redlines don't flow into the next version yet.
- **Not present at all:** an audit log, offline support, and tablet photo capture.
- **Licensing and age:** the editor needs a paid Froala licence (to be removed "in R16.0", no date given), and the database versions are years old.

**Fork or borrow?** **Build fresh and borrow.** Full reasoning is in §1 of the detail file; the short version is in the TL;DR. Worth borrowing:
- **Redlines:** the redline/blueline model, i.e. permanent fixes vs one-off, test-specific deviations; modify/add/delete with justification and approval *before* execution; `10-2.a` / `10-2.1` numbering.
- **Procedure and run model:** the working-copy → immutable-version model; the execution states (Idle/Running/Paused/Halted/Suspended, suspend/resume across shifts); re-executions kept as history; the step-type catalogue; as-run closeout comment categories.
- **Code:** the Apache-2.0 COSMOS client.
- **Requirements:** the user guide's "Idiosyncrasies" section, a list of real-world complaints from two flagship campaigns.

---

## 2. Epsilon3 → [`02_epsilon3.md`](02_epsilon3.md)

- **Company:**
  - **Founding and funding:** founded 2021 by former SpaceX mission-ops engineers (YC S21). It has raised ~$19M, the last round being a $15M Series A from Lux in June 2022.
  - **Size:** ~37 staff and ">135 customer organisations".
  - **Direction:** in 2026 it expanded into a broad "lifecycle execution platform" covering manufacturing/inventory, planning, test management, issues, risks and even accounting. "Epsilon3 2.0" (June 2026) added cross-company sharing and dashboards.
- **Pricing (verified 2026-12-21):**
  - **Basic:** $100/user/month, annual, 10–50 seats, so **at least $12k/year**. It has **no API, no SSO and no integrations**.
  - **Pro:** $200/user/month.
  - **Enterprise:** quoted, minimum 20 seats.
  - View-only users are free. There are no refunds and no student or startup discount.
- **Core features:** I mined these from its *public* API docs, which effectively describe its data model.
  - **Procedures:** draft → in review → released, with required reviewer groups and version diffs.
  - **Runs:** each run snapshots a released version. Every step can carry several sign-offs tied to roles (e.g. QA), and field inputs have limits and automatic pass/fail.
  - **During a run:** photos (even offline), pause with reasons, repeat steps, and add steps mid-run.
  - **Redlines:** "suggested edits" that can require approval before they take effect in the run, and *all* of which carry into the next draft for accept/reject.
  - **Live and export:** live multi-user progress, CSV export and browser-print PDF.
  - **Integrations:** a closed COSMOS add-on.
- **What users praise:** the audit trail, live progress, and dropping paper.
- **What users complain about:** learning curve, clunky permissions, a basic mobile experience, price, limited data export, and approved redlines not reaching runs already in progress. Real-time *co-editing* of procedures only arrived in Oct 2026.
- **How it's built:** Node/React/TypeScript/Postgres on AWS GovCloud. A 2023 case study shows self-hosted Supabase. The API's IDs suggest CouchDB-style offline documents (my inference). Nothing is open source.

**Caution:** Epsilon3's customer licence forbids using its service or docs "to build a competitive product". Design only from *public* sources. See §9.

---

## 3. Other tools in this space → [`03_landscape.md`](03_landscape.md)

- **NASA:**
  - **PRIDE** (TRACLabs, JSC) and **WebPD / Orion eProc / IPV+** are commercial or agency-internal.
  - **Playbook** (Ames) is an ops-planning tool.
  - **PLEXIL** is a plan-automation language.
  - **Open MCT** (Apache-2.0) is a telemetry display we could *embed* later. It does no procedures or sign-offs.
- **ESA/DLR:**
  - **MOIS** (RHEA/Starion) is commercial.
  - **DLR ProToS** is internal; its model is one active controller plus observers.
  - **EGS-CC** has an EU-only community licence.
  - **SPELL** is GPL-3.0 and **Yamcs** is AGPL. Both are command-automation tools whose code we can't copy into a permissive project.
  - **ECSS-E-ST-70-32C (PLUTO)** is the procedure-language standard. `pluto-ecss` (MIT) implements it.
- **Commercial MES / work-instruction tools:** First Resonance ION, Tulip, Dozuki, SwipeGuide, Process Street. These are built for repeatable *production* lines, not one-off test campaigns. Most have no in-run redlines, engineering limits or telemetry, and are now quote-only. The last public prices ranged from about $12 to $250 per seat (or screen) per month, with minimum seat counts.
- **Test-data platforms:** Nominal, Sift and Synnax are neighbours to integrate with later, not competitors. Synnax is source-available (BSL), not open source.
- **Generic tools (Word/Excel/Notion/Confluence/Sheets):** fail in the same ways every time — version drift, lost or illegible logs, no enforced sign-off order, no tamper-evident trail, and redlines that never reach the next revision.
- **Adoption lesson from rollout guides:** pilot digital *alongside* paper, and make the digital run faster than paper for the technician.

---

## 4. Who else has tried to build an open-source version? → [`04_open_source_attempts.md`](04_open_source_attempts.md)

**Nobody has built a mature open-source Epsilon3.** No project combines approved versions, signed and limit-checked live runs, redlines folded into the next version, and an as-run PDF. NASA-AMMOS's open mission-software catalogue has no procedure-execution category. Licences below were checked against each repo's LICENSE file.

| Project | Licence | What it is | Can we fork it? |
|---|---|---|---|
| **procnote** (University of Tokyo space-systems lab, [ut-issl/procnote](https://github.com/ut-issl/procnote)) | **MIT or Apache-2.0** | **The closest match.** Rust + React; started Feb 2026, v0.0.5, pushed today; 15 stars; one human maintainer (136 commits), visibly built with Claude. **Has:** Markdown/YAML templates with measurement limits; an append-only, event-sourced as-run log with who did each action; live multi-user view; offline-first browser recording; collaborative template editing; photo upload from a phone; Postgres + S3. **Lacks:** approvals, role-based sign-off gates, redline fold-back, PDF report, its own login (relies on Cloudflare Access). It says formats will change "without notice" | **Legally yes.** Practically risky: pre-1.0, single maintainer, Rust desktop app (Tauri) plus a separate collaboration server, which is more moving parts than we want. **Best use: study its event log and template format, and contact the maintainer about collaborating.** I checked the repo myself (GitHub metadata, README, contributors) |
| **Open Ingenium** (JPL) | Apache-2.0 | See §1 | Legally yes; practically no (see §1) |
| **Carbon** ([crbnos/carbon](https://github.com/crbnos/carbon), ~2.9k stars) | **AGPL-3.0** core + commercial "enterprise" files | Open-core manufacturing ERP/MES/QMS with versioned procedures (measurement, checkbox, person and file steps). Approval rules are enterprise-only | No. Too big, and AGPL would bind our licence. Ideas only |
| OpenMES, eLabFTW, SENAITE | AGPL / GPL | Shop-floor MES and lab notebooks. eLabFTW's tamper-evidence (RFC 3161 timestamps, Ed25519 signatures, locking) is the best design model | Ideas only |
| Yamcs (AGPL), Open MCT (Apache), SPELL (GPL) | — | Mission-control automation and telemetry display, not manual signed procedures | Integrate (Yamcs/Open MCT) later; don't fork |
| AudacySpace "quantum" | MIT | 2018–22 electronic procedures for space ops; AngularJS/MongoDB; abandoned | Ideas only (Excel template import) |
| **AI-built ("vibecoded") Epsilon3-style apps** (five found, e.g. demos and portfolio pieces) | **No licence** (all rights reserved) | Demos. One shows a classic bug: a step's status advances with no saved audit record | **No, legally.** Lesson: the audit record and the state change must be saved together or not at all |
| InvenTree | MIT | Parts, serial numbers, builds, per-item test results | Integrate later for serial-number traceability |

**Reusable building blocks (permissive):**
- **Editing and sync:** Yjs, Hocuspocus, TipTap core, Dexie, PowerSync.
- **Platform:** Supabase, Better Auth.
- **PDF and files:** react-pdf, Typst, Gotenberg, Uppy, signature_pad.
- **Traceability:** InvenTree.

**Traps to avoid:**
- BlockNote's "XL" packages, including its PDF exporter, are GPL-3.0.
- immudb is BSL.
- Convex is FSL.
- COSMOS 7 is source-available, not open source (see §8).

---

## 5. How we'd build it → [`05_stack_options.md`](05_stack_options.md)

**Recommended stack** (every part permissively licensed; links in the detail file):

| Layer | Choice | Why |
|---|---|---|
| Language | **TypeScript** front to back | The language AI assistants know best. The type checker catches AI mistakes |
| Front end | **React + Vite**, installable as a tablet web app (PWA), Tailwind + shadcn/ui | A plain single-page app is the easiest kind to make offline-tolerant |
| Server | **Node + Hono** (one container), Zod validation | Small and readable |
| Database | **PostgreSQL** + Drizzle ORM | Free, mature, and lets the database itself refuse edits to records |
| Auth | **Better Auth** | Email/password and magic links, Google/Microsoft sign-in later, roles, re-entering a password at signature time |
| Procedure editor | **Tiptap** (free MIT core) with custom "step" blocks; procedures stored as structured rows, not one blob | |
| PDF | **Typst** (archival PDF/A) or headless Chromium, then a digital seal (`@signpdf`) | |
| Files/photos | Local disk by default; any S3-compatible store optional. **Avoid MinIO** (community edition archived 2025–26) | |
| Deployment | One `docker-compose.yml`: app + Postgres (+ Caddy for HTTPS) | Same set-up on a lab mini-PC, a VPS or a laptop |
| Quality | GitHub Actions CI, Vitest, Playwright end-to-end tests, type-checking | Guardrails for AI-written code |

**Runner-up:** self-hosted Supabase. It's good, but it needs ~11 containers and 4 GB+ RAM, and security policies written by an AI are risky. **Avoid as the core:**
- **PocketBase:** moved off GitHub in Oct 2026, pre-1.0, one maintainer.
- **Convex:** non-OSI licence.
- **Next.js:** harder to make work offline.

**Data model.** Full table in §10 of the detail file.
- **The main records:**
  - `Organization`, `User` and `Membership(roles)`.
  - `Procedure` → `ProcedureVersion` (draft/in-review/approved/released/obsolete; **frozen once approved**) → `Section` → `Step`. Steps carry a type, rich text, required roles, a witness flag, units and limits, and a *stable key* that follows a step across versions.
  - `Approval`: signs a specific content hash and can't be changed afterwards.
  - `Run`: pinned to one version, with the serial number of the unit under test.
  - **`RunEvent`:** **append-only and hash-chained** — the single source of truth for the as-run. It covers sign-offs, values entered, corrections (old value kept), photos, skips, pauses, and redlines applied.
  - `Redline`: proposed → approved-for-run → incorporated/declined in the next version.
  - Plus `Attachment` (content-addressed), `Issue`/nonconformance, `Comment`, and a global `AuditEvent` chain.
- **What is frozen once written:** released versions, approvals, run events, attachments and audit events.

**Real-time collaboration.** During a run, almost everything is an *addition*: "Alex signed 4.2", "value 7.92 V entered", "photo attached". Additions merge cleanly. So:
- **Live updates:** Postgres LISTEN/NOTIFY → server-sent events to every open browser, with presence ("who's on which step").
- **Editing procedures:** one editor per draft at a time (check-out lock), as Ingenium and pre-2026 Epsilon3 both do.
- **Later:** true co-editing (Yjs/Hocuspocus).

**Audit trail and tamper-evidence:**
- **In the database:** triggers refuse UPDATE/DELETE on event tables.
- **Hash chain:** each event stores the hash of the previous one.
- **On the report:** the run's final hash is printed on the PDF.
- **Later:** an external RFC 3161 timestamp (e.g. FreeTSA) anchors the chain.
- **Limit:** this *detects* tampering; a server admin could still try to rewrite history, and external anchoring is what makes that provable.

**Offline / bad lab Wi-Fi:**
1. **Put the server on the lab network.** A spare laptop or mini-PC means the whole system works with *no internet at all*. A Raspberry Pi 5 now costs ~$175 for 8 GB, so an old laptop is cheaper.
2. **Make the tablet tolerate drops.** Every run action goes into a browser-side queue (IndexedDB) with its own ID and device time, then replays when the connection returns. Duplicates are ignored, so nothing is lost or double-counted.
3. **Authoring needs a connection** in v1. Full offline copies (PowerSync, which became Apache-2.0 in Nov 2026) come later if needed.

---

## 6. What "trustworthy" means → [`06_trust_standards.md`](06_trust_standards.md)

- **Which rules apply:** no single law governs a CubeSat team's records. The bar comes from:
  - **the launch integrator**, the real acceptance bar — PULSE-A should get its deliverables list and report template early;
  - **NASA practice:** CubeSat 101, GEVS, the Systems Engineering Handbook, NPR 8735.2 hold points;
  - **AS9100D**, being replaced by **IA9100:2026**, published 18 Dec 2026 — a voluntary certification that customers often expect;
  - **FDA 21 CFR Part 11 and ALCOA+**, the clearest public definition of a trustworthy electronic record, also mirrored in the FAA's AC 120-78B.
- **What they all agree on:** every step shows *who*, *when*, *what was measured against which limit*, and *that it was completed as planned or otherwise documented and authorised* (IAQG's official AS9100 clarification). Electronic signatures and names are acceptable evidence, and records must not be "pencil-like" (changeable without trace).
- **Electronic signatures:** one account per person and no shared logins. Each signature shows **printed name + date/time + meaning** ("performed", "verified", "approved"), is locked to the exact content signed, and appears on the PDF. A password is re-entered for approvals.
- **Redlines are a known hazard:**
  - **The cautionary case:** NASA's handbook cites redline misuse in the **NOAA N-Prime mishap**, where a satellite fell off its cart.
  - **The rule:** require **test conductor + QA** approval before a redlined step runs, with extra approval for hazardous steps.
  - **No standard classification:** none exists across NASA ("red vs black lines", "major vs minor"), so make the labels configurable.
- **Proportionate tamper-evidence:** append-only log + server timestamps + hash chain + a fingerprint on the PDF in v1. RFC 3161 timestamps and signed PDFs later. **Overkill:** blockchain, smart cards, formal Part 11 validation.
- **Wording:** say *"designed around Part 11 / ALCOA+ principles"*, never "compliant". Compliance also depends on the team's own procedures.
- **Checklists:** the detail file has a 15-item as-run checklist and a 13-rule approval checklist, each mapped to sources and marked v1 or later. They feed §7 below.

---

## 7. Features: version 1 vs later, and the main bottlenecks

### Recommended version 1 scope ("pilot-ready")

Goal: PULSE-A can write, approve and run real I&T procedures *in parallel with paper*, and hand an integrator a signed, time-stamped as-run PDF with photos.

1. **Accounts and roles:**
   - One account per person.
   - Roles: admin, author, approver, test conductor, operator, QA, viewer.
   - Email/password or magic link.
   - Password re-entry when signing approvals and QA steps.
2. **Procedure editor:**
   - Sections and steps with automatic numbering; rich text with images; note/caution/warning blocks.
   - **Step types:** instruction, sign-off, measured value (units, nominal, min/max → automatic pass/fail), pass/fail, checkbox/text/select input, photo/file, hold point.
   - Required roles per step, and "performer ≠ verifier" where a witness is required.
   - "Hazardous" tag.
   - Copy a procedure as a template.
3. **Versions and approvals:**
   - Draft → in review → approved/released → obsolete, with required approvers.
   - Electronic signatures on a content hash.
   - Released versions frozen; side-by-side diff between versions.
4. **Runs:**
   - Start only from a released version. Draft "dry runs" are clearly watermarked.
   - Record the unit/serial under test and the test equipment (ID, calibration due date).
   - **Per step:** complete, skip or fail, with a comment required for skip or fail.
   - **Values:** automatic pass/fail; **an out-of-limit value can't be passed without a named disposition**.
   - **Run controls:** repeat a step (history kept), pause/resume with a reason, end status, final acceptance sign-off.
   - **Photos:** straight from a tablet camera.
5. **Real-time:** everyone on a run sees step status, values, sign-offs, comments and who's present, live.
6. **Redlines:**
   - During a run: propose edit/add/delete with a reason, marked redline (permanent) or blueline (this run only).
   - Two-person approval before the changed step can run.
   - **All redlines carried into the next draft** for accept/reject, with a record of who decided.
7. **As-run record:**
   - Append-only, hash-chained events.
   - **PDF report:** cover page, approved version and approvers, signature table (name/time/meaning), every value with its limits, deviations and redlines, photos, an explicit "no deviations" statement, and the integrity hash.
   - CSV export of values.
8. **Ops and reliability:**
   - One-command install.
   - Works entirely on a lab network.
   - Run actions survive Wi-Fi drops.
   - **Automatic nightly backups** (losing an as-run is the worst failure).
   - An admin page showing backup status.
9. **Quality:**
   - A demo dataset ("Example CubeSat EPS checkout").
   - Automated end-to-end tests for the critical paths: sign-off, limits, redline, PDF.
   - CI on every change.

### Later (v1.5 → v2+)
- **v1.5:**
  - **Import procedures from Word/Excel** (AI-assisted). This is a big adoption lever, because teams' procedures already live in Word.
  - Conditionals ("if fail, go to step X") and references between values.
  - Notifications.
  - Google/Microsoft sign-in.
  - MFA.
- **v2 — telemetry and commanding through COSMOS:**
  - **Steps:** a telemetry-check step reads a live value and checks it against limits; a command step sends with operator confirmation and a second person for hazardous commands.
  - **Logging:** everything goes into the as-run.
  - **Scripts:** existing COSMOS scripts can be called from a step.
  - **Architecture:** built behind a generic "telemetry adapter" so Yamcs and F´ can follow.
- **v2+:**
  - **Records and data:** issues/nonconformance reports with dispositions; requirement-to-step traceability; parts/serial tracking (e.g. integrate InvenTree, MIT); analytics; scheduling.
  - **Integrity:** RFC 3161 timestamps and digitally signed PDFs.
  - **Collaboration and devices:** true co-editing; full offline copies of procedures.
  - **Integrations:** an Open MCT telemetry view.
- **Probably never:** the MES, accounting and procurement suite; FedRAMP; a hosted multi-tenant service without legal review.

### Main bottlenecks, ranked

| # | Bottleneck | Why it's hard | Mitigation |
|---|---|---|---|
| 1 | **Verifying AI-written code you can't read** | A bug that silently loses or mislabels a sign-off destroys trust permanently | Enforce immutability *in the database*, not just the app. Write end-to-end tests that replay a whole run and check the PDF. Recruit one technical reviewer (a PULSE-A software member). Pilot alongside paper and compare |
| 2 | **Lab-floor usability** | If a run is slower than paper on a tablet, technicians in gloves will quietly go back to paper | Tablet-first design; big touch targets; one tap to sign; test in the actual lab early and often |
| 3 | **Bad Wi-Fi and real-time sync correctness** | Duplicate or lost events, and out-of-order sign-offs | Lab-network server; append-only events with client IDs; a small, well-tested queue |
| 4 | **Redline semantics and fold-back** | The most complex part of the data model (Ingenium itself never finished fold-back) | Stable step keys from day 1; copy Ingenium's status model; keep v1 to edit/add/delete |
| 5 | **Running it with no IT staff** | Backups, upgrades, certificates, a server that dies | One container + Postgres; automatic backups with a visible status; documented restore |
| 6 | **Approvals and e-signature design** | Easy to get subtly wrong (signing the wrong content, shared accounts) | Sign a content hash; re-authenticate; the checklists in `06` |
| 7 | **PDF report matching integrator expectations** | Each integrator has its own template | Get PULSE-A's integrator template early; make the report configurable |
| 8 | **Export control and hosting** | Teams' data may be controlled | Self-hosting by default; no public hosted service in v1; export office sign-off |
| 9 | **COSMOS licence ambiguity** | "Competing product" is undefined | API-only client; written confirmation from OpenC3; this is v2 anyway |
| 10 | **Sustainability (bus factor)** | One part-time founder | Simple stack, good docs, Apache licence, engage Open Ingenium and the CubeSat community early |

---

## 8. Access, accounts and costs

| Need | What | Cost |
|---|---|---|
| Code hosting and CI | GitHub (you're logged in as yourself), a new **GitHub organisation** for the project, GitHub Actions | Free for public repos |
| Local development | Docker Desktop (free for personal/education/small business) or OrbStack; Node (already installed via nvm) | Free |
| AI coding | Your existing Claude subscription | Existing |
| Domain | e.g. `<name>.dev` / `.org` | ~$11–15/year |
| Pilot server for PULSE-A | A spare laptop or used mini-PC on the lab network (**recommended**), **or** a university VM, **or** a VPS (Hetzner/DigitalOcean) | $0, or ~$6–15/month |
| Public demo instance (fake data only) | Small VPS | ~$6/month (optional) |
| Offsite backups | Backblaze B2 / Cloudflare R2 | ~$1–6/month at our scale |
| Email (magic links, notifications) | University SMTP, or a transactional email free tier | Free at pilot scale |
| Tablets | PULSE-A's existing iPads or Android tablets | Existing |
| Trademark | Free search at tmsearch.uspto.gov; optional registration later | Free; ~$350 per class to file |
| People and approvals | UChicago **export control office**; UChicago **IP / tech-transfer policy** check; OpenC3 (licence question); optionally the Open Ingenium maintainers | Free |

**Expected total for the pilot: under $25/month**, most likely ~$1/month (domain amortised plus backups) if a lab machine is used.

### How the OpenC3 COSMOS integration would work → [`08_cosmos_and_legal.md`](08_cosmos_and_legal.md) Part A
- **Licence (verified against the `LICENSE.md` file on GitHub):**
  - **COSMOS 7** (current v7.7.0, 18 Dec 2026) uses the **OpenC3 Builder's License V2**: source-available, *not* open source. It forbids hosted or managed services, commercial distribution of changes, and use "to develop, offer, or support a competing product".
  - **Client libraries:** the official `openc3` Python and Ruby libraries are under the same licence.
  - **v6:** stays AGPL but gets no new releases.
- **What that means for us:**
  1. Write our own small client for COSMOS's documented **JSON-RPC API** (`/openc3-api/api`) and **streaming WebSocket**.
  2. Never import `openc3`, never bundle COSMOS code, never write a COSMOS plugin, never host COSMOS for anyone. Each team runs its own COSMOS.
  3. Email OpenC3 for written confirmation that an API-integrated procedure tool isn't a "competing product". Their Enterprise edition added script review and approval, so the overlap is real.
  4. Open Ingenium's `ingenium-lib-cosmos` (Apache-2.0) already follows this safe pattern and can be borrowed.
- **API calls a step would use:**
  - **Telemetry:** `get_tlm_values` / `tlm` to read a value.
  - **Commands:** `get_cmd_hazardous` to check, then `cmd` after our own confirmation, then `get_cmd_cnt` / telemetry to verify.
  - **Comparisons:** done in *our* code, because COSMOS's `check()`/`wait_check()` are client-side helpers. That's good: our code then owns the limits logic and its audit record.
  - **Who did it:** COSMOS Core has one shared login, so **our app must record who did what.**
- **Positioning:** COSMOS Script Runner is code-first automation. We're people-first (manual steps, sign-offs, redlines, approvals, PDF). A step can *call* an existing COSMOS script and record the result.

---

## 9. Legal → [`08_cosmos_and_legal.md`](08_cosmos_and_legal.md) Part B

*Not legal advice. Confirm with UChicago's export control and tech-transfer offices.*

- **Naming:**
  - **Epsilon3:** don't use its name, logo, colours or distinctive UI anywhere in the brand, domain, repo or ad keywords. A plain-text comparative line, e.g. *"a free, open-source alternative to tools like Epsilon3"*, is generally allowed under US nominative fair use, together with *"Epsilon3 is a trademark of Epsilon3, Inc.; this project is not affiliated with it."*
  - **Ingenium:** don't call the product "Ingenium" or "Open Ingenium". That implies JPL/NASA endorsement, and Apache-2.0 grants no trademark rights.
  - **Checking a new name:** about an hour, free — USPTO search in classes 9 and 42, then GitHub, npm and domains.
- **Epsilon3's licence:** its customer agreement (§3.4) bans using its service or docs to build a competing product or copying "any part, feature, function or user interface". **Anyone who has used Epsilon3 under that agreement should not draw on it for our design.** Ideas and general functionality aren't protected, so design from public pages, public reviews, NASA practice and Open Ingenium.
- **Licence for our project: Apache-2.0 (recommended).**
  - **Why:** the same licence as Open Ingenium, a patent grant, and the friendliest choice for startups and big companies, many of which ban AGPL outright.
  - **Trade-off:** someone could build a closed hosted version on our code.
  - **The alternative:** AGPL-3.0, which prevents that at the cost of adoption.
  - **Contributions:** use a lightweight DCO ("Signed-off-by") rather than a CLA.
- **Crediting Open Ingenium and Caltech.** Keep the Apache LICENSE file and add a NOTICE file:
  ```
  <OurProjectName>
  Copyright 2027 The <OurProjectName> contributors

  This product includes software derived from Open Ingenium
  (https://github.com/OpenIngenium), developed at the Jet Propulsion
  Laboratory, California Institute of Technology, and licensed under the
  Apache License, Version 2.0.
    Copyright (c) Jet Propulsion Laboratory, California Institute of Technology.
    U.S. Government sponsorship acknowledged.

  <OurProjectName> is an independent project. It is not affiliated with,
  sponsored by, or endorsed by JPL, Caltech, NASA, OpenC3, Inc., or
  Epsilon3, Inc. All trademarks belong to their respective owners.
  ```
  - **Copied files:** any file copied from Ingenium gets a header saying so and that we changed it.
  - **If we borrow only ideas** (no code), a NOTICE isn't legally required, but keep an Acknowledgements section anyway. It's good practice and good credibility.
- **Export control:**
  - **The code itself:** published open-source code is generally outside the EAR (§734.7) and the ITAR (§120.34 public domain). Use only standard cryptography, which avoids even the encryption notice.
  - **The real risk is user content:** a team's spacecraft procedures, command and telemetry dictionaries, and test data can be controlled technical data. So:
    - self-hosting is the default;
    - only fake example data goes in the public repo, and contributors are told not to submit real data;
    - add per-project access lists and an optional "export-controlled" banner;
    - **no public hosted service in v1**.
  - **Confirm with UChicago's export control office.**
- **University IP (flag):** if any of this is built using university resources, funding or employment, check UChicago's IP policy before choosing the licence and copyright holder. *(This is a gap the research didn't fully cover. It's a quick question for UChicago's Polsky Center / tech transfer.)*

---

## Fork-or-build-fresh recommendation

**Build fresh. Borrow from Open Ingenium with credit. Engage its maintainers.**

| | Fork Open Ingenium | Build fresh, borrow (recommended) |
|---|---|---|
| Time to first usable demo | Days to stand up *their* system (with Docker) | ~6–8 weeks part-time |
| Time to *our* v1 | Long: replace Froala, migrate Vue 2→3, add approvals, sign-offs, audit trail and offline, collapse ~20 containers | ~4–5 months part-time |
| Fits CubeSat I&T (manual steps, sign-offs, photos) | Poorly (test-conductor/venue/AMPCS model) | Designed for it |
| Self-hosting by a student team | Hard (2 servers, 7 data stores) | One command, 2–3 containers |
| AI-assistant friendliness | Low (160k+ lines of legacy, mixed languages) | High (small, single-language, conventional) |
| Credibility | "Fork of JPL's tool" | "Inspired by and borrowing from JPL's Open Ingenium" (nearly as strong) |
| Licence risk | Must remove the paid Froala editor | None (all MIT/Apache parts) |

**What about forking procnote?** It's permissively licensed and its execution core (event-sourced as-run log, offline recording, limits) matches our direction better than Ingenium's. But it is v0.0.5 with one maintainer and unstable formats. It is a Rust desktop app plus a separate Node collaboration server. And it lacks the same trust features we'd have to build anyway (approvals, sign-off roles, redline fold-back, PDF, login). Building on a fast-moving one-person codebase in a language that's harder to steer is riskier than starting clean in TypeScript. **Recommendation: study it closely, borrow ideas (Markdown/YAML templates that work well in git, its event-log compatibility rules), and email its maintainer.** A shared format or a joint project could serve both teams.

Change the recommendation to "fork Open Ingenium" only if your target users turn out to be JPL-like: large teams whose core need is automated, telemetry-driven steps against an AMPCS-style ground system.

---

## Realistic timeline (part-time vibecoding, ~10–15 hrs/week)

**Assumptions:**
- You steer Claude Code and test every feature yourself in the browser.
- One PULSE-A member gives ~1–2 hrs/week of feedback and technical review.
- No major scope creep.
- Add 30–50% if weeks are thinner than planned.

| Phase | Weeks | Outcome |
|---|---|---|
| **0. Set-up and decisions** | 1–2 | Name chosen, GitHub org, Docker installed. Pick one real PULSE-A procedure to pilot. Get the integrator's report template. Export-office email sent. Data model and screen sketches agreed |
| **1. Walking skeleton** | 3–8 | Log in; write a procedure (sections, steps, measured values with limits, sign-offs, photos); save versions; run it on a tablet with live updates; basic PDF. *Usable for dry runs with fake data* |
| **2. Trust features** | 9–14 | Approval workflow with e-signatures; frozen released versions; hash-chained event log; redlines with two-person approval and fold-back into the next draft; out-of-limit dispositions; hold points; Wi-Fi-drop queue; backups; full PDF report; end-to-end test suite |
| **3. Pilot in parallel with paper** | 15–20 | Install on a lab machine; PULSE-A runs 2–3 real procedures in both systems; fix everything they hit; a technical reviewer audits the record-keeping code |
| **4. "Trusted for a real campaign"** | ~21–26 | Paper retired for the procedures where the team agrees; v1.0 tagged; public repo, docs and demo |
| **5. COSMOS (v2)** | +8 | OpenC3 confirmation, API client, telemetry-check and command steps, tested against a COSMOS demo instance |

**Bottom line:** roughly **5 months to a pilot and ~6 months to v1.0**, then COSMOS. If PULSE-A's I&T campaign starts sooner, scope phase 2 down rather than skipping the parallel-with-paper pilot.

---

## Decisions only you can make

1. **Approve "build fresh, borrow from Open Ingenium"** rather than forking.
2. **Project name**, after the free availability check in §9.
3. **Licence:** Apache-2.0 (recommended) or AGPL-3.0, depending on whether you care more about adoption or about blocking closed hosted forks.
4. **Clean-room status:** has anyone on the team, including you, accepted Epsilon3's terms (trial, employer, demo)? If so, they shouldn't draw on that access for design.
5. **PULSE-A details:**
   - who the champion and technical reviewer are;
   - which procedure to pilot first;
   - when their I&T campaign actually starts (this sets the deadline);
   - who their launch integrator is, and what report format it wants.
6. **Pilot hosting:** a lab machine (recommended), a university VM, or a cloud VPS, and who the admin is.
7. **University relationship:** is this a personal project, a PULSE-A project or a UChicago project? This affects IP ownership, the copyright line and the export-office conversation.
8. **Outreach:** whether to contact
   - (a) the Open Ingenium maintainers at JPL — recommended: yes, a friendly heads-up and an offer to share back;
   - (b) the procnote maintainer (University of Tokyo) — recommended: yes, possible collaboration or a shared format;
   - (c) OpenC3 about the licence — recommended: yes, before COSMOS work.
9. **Long-term ambition:** pure community open source, or eventually a hosted or paid support offering? This affects licence choice and export-control planning now.
10. **Scope trade-offs for v1:** whether tablet camera capture and the Wi-Fi-drop queue are v1 (recommended) or can slip; whether Word import should move into v1 to speed adoption.

---

## Sources

Each detail file has its full source list with inline links. The most load-bearing sources:

- **Open Ingenium:**
  - repos: https://github.com/OpenIngenium
  - about/history: https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/about.md
  - CM docs (no approval workflow): https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/documentation/user_guide/procedure_creation_cm.md
  - Froala NOTICE: https://github.com/OpenIngenium/ui/blob/main/NOTICE
- **Epsilon3:**
  - pricing: https://www.epsilon3.io/pricing (fetched 2026-12-21)
  - API docs: https://docs.epsilon3.io/
  - customer licence: linked in `08_cosmos_and_legal.md` §B1
- **COSMOS licence:** https://github.com/OpenC3/cosmos/blob/main/LICENSE.md (verified 2026-12-21); PR #3991: https://github.com/OpenC3/cosmos/pull/3991
- **Standards and practice:**
  - NASA CubeSat 101: https://www.nasa.gov/wp-content/uploads/2017/03/nasa_csli_CubeSat_101_508.pdf
  - IAQG 9100 clarification table: https://iaqg.org/wp-content/uploads/2023/04/9100-2016-Series-Clarification-Table-2024-02-12.pdf
  - NASA SE Handbook (redlines, N-Prime): https://soma.larc.nasa.gov/mmx/pdf_files/NASA-SP-2007-6105-Rev-1-Final-31Dec2007.pdf
  - FAA AC 120-78B: https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC_120-78B_FAA_Web.pdf
- **Export control:** 15 CFR §734.7 https://www.law.cornell.edu/cfr/text/15/734.7; 22 CFR §120.34 https://www.law.cornell.edu/cfr/text/22/120.34
- **Licences:** Apache-2.0 https://www.apache.org/licenses/LICENSE-2.0; ASF GPL compatibility https://www.apache.org/licenses/GPL-compatibility.html
