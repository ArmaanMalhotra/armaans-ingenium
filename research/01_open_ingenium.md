# 01 — Open Ingenium: what's actually there

*Researched 2026-12-21 by cloning all 17 public repos at github.com/OpenIngenium, reading the code and docs, and running what could run on this Mac. Everything below is first-hand unless marked "inference".*

## Summary

- **The full application is public now, not just libraries.** Since Nov–Dec 2026 the org contains the web UI, every backend microservice, and a Docker Compose deployment toolkit. Release **15.1.0** (tag `r15_1_0`, announced 2026-11-10) is described as "complet[ing] our transition from internal development to open source development."
- **It's real, flight-proven software.** It was built at JPL from late 2017, first deployed in 2019, and cleared for flight hardware in 2021. It was used on the **Psyche** and **Europa Clipper** ATLO campaigns ([about page source](https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/about.md)).
- **It's heavy and JPL-shaped:**
  - **Stack:** about 20 containers across two servers, 7 data stores (ArangoDB, MySQL, 3× Redis, Elasticsearch, MinIO), a Vue 2 front end, and a **proprietary, paid rich-text editor (Froala)**.
  - **Built around JPL's ground system:** the execution model is "one test conductor drives a venue (a test-bench station)," built around JPL's AMPCS ground system, which is not open source.
- **It lacks several things our users need most:**
  - **Approval workflow:** none. It has only *"configuration management (versioning) and not configuration control (approval, formal release)"*, in the docs' own words.
  - **Sign-offs:** no named per-step sign-off or witness/QA sign-off.
  - **Tamper-evidence:** no audit log and no tamper-evidence.
  - **Devices:** no offline mode and no mobile/tablet focus.
- **Licence is clean (Apache-2.0)**, with one trap: the editor. The UI's own `NOTICE` says Froala "requires a paid license key for production use."
- **Community:** effectively three JPL maintainers, 0–2 stars per repo, no outside contributors or issues yet.
- **Verdict:** **don't fork the application; build fresh and borrow from it heavily.** Borrow its domain model (redline states, numbering, step types, version lifecycle, as-run comments and closeout), its documentation as a requirements spec, and possibly its COSMOS client code. Full reasoning is at the end.

## 1. Repo-by-repo inventory

All repos are Apache-2.0 and all pushed in Oct–Dec 2026. Commit histories are short (11–144 commits), which suggests code dumps from an internal repo with history squashed (inference). Nearly all commits are by Mahmudur Khan (services) or Chris Swan (libraries, docs).

| Repo | What it is | Stack | Notes |
|---|---|---|---|
| `ui` | Web front end: 11 separate Vue apps (dashboard, authoring, execution, as-run, executions list, venue detail, project config, reporting, search, admin, header) plus an Express "backend-for-frontend" for login, CSRF and proxying | **Vue 2** (end-of-life since Dec 2023), Vuex, Bootstrap-Vue 4, webpack 5, **Froala editor (proprietary)**, Tabulator, socket.io v2 | ~53k lines of `.vue` and ~108k lines of JS (some vendored). Default branding is "Europa Clipper Ingenium". |
| `core_server` | Main REST API for procedure and execution management; orchestrates the other services | Node/Express, Swagger 2.0, JWT | 2,255 mocked unit tests, all pass |
| `archive` | Storage service: procedures and executions as versioned graphs | Node/Express + **ArangoDB 3.9.3** | 715 tests pass. ArangoDB 3.9 is old; 3.12+ moved to the BSL licence (inference from public licence change — see stack research) |
| `execution_server` | Runs each step's logic (commands, telemetry verifications, manual input, 1553 bus…) using a worker pool | Python/Tornado + Redis | 583 tests pass |
| `execution-monitor-service` | Pushes live execution events to browsers | Node + Socket.IO | 54 tests pass. This provides the "real-time" behaviour |
| `auth-service` | Login and role-based access control; issues JWTs | Node/Express + **MySQL 5.6** + Redis; LDAP, RSA SecurID, or a test-user bypass | 339 tests pass. MySQL 5.6 has been end-of-life since 2021 |
| `dict_service` | Command/telemetry dictionaries, verification items, custom scripts, step palette | Node/Fastify + ArangoDB | 207 tests pass |
| `report_server` | PDF as-run reports, HTML diff reports, Excel exports via a job queue | Node + BullMQ/Redis | 215 tests pass |
| `search_server` + `data_sync_service` | Copies data from ArangoDB into Elasticsearch for cross-procedure search | Node + **Elasticsearch 8.6** | "Analytics server" — optional for core function |
| `venue-agent`, `venue-agent-ampcs` | Agent on the test-bench machine that relays commands/telemetry from Ingenium to the ground system and runs custom scripts | Python + nginx + Redis | AMPCS (JPL's ground software) is **not** open source; the generic agent is the extension point |
| `ingenium-lib` | Python helpers for custom-script steps, reports and dictionary parsing (XTCE) | Python; published to PyPI as `ingenium-lib` | Most active repo (144 commits; 4 from `devin-ai-integration[bot]`) |
| `ingenium-lib-cosmos` | **OpenC3 COSMOS client**: authentication (Core and Enterprise), JSON-RPC telemetry/commands, Script Runner control | Python, ~1.7k lines, depends only on `requests` and `ingenium-lib` | Talks to COSMOS **over its network API** — no AGPL COSMOS code bundled. Directly reusable for our phase 2 |
| `ingenium-ref` | Reference custom steps, including COSMOS query/telemetry steps | Python | |
| `deployment` | Interactive Python wizard: clones repos, builds images on your server, generates secrets, runs Docker Compose (Main + Analytics servers) | Python + Docker Compose | References three **`mcp_*_service` repos that are not public** (they return 404 — AI-agent/MCP interfaces added 17–21 Dec 2026) |
| `OpenIngenium.github.io` | MkDocs site with user guide (~21k words), architecture, publications, news | MkDocs Material | Many "Screenshot needed" / "Content needed" placeholders — the docs are mid-migration |

Container images pinned in `deployment/project_instance_template/ing_envs.sh`: `mysql:5.6`, `redis:7.0.8` (×3), `arangodb:3.9.3`, `minio/minio:RELEASE.2018-07-13…`, `elasticsearch:8.6.0`, plus about 14 Ingenium images. Several are years out of date.

## 2. How it works (from the docs and code)

- **Procedures** have one editable *working version* (v0). Saving it creates immutable numbered versions. Only one person can edit at a time (lock). A version can be marked SUBMITTED → APPROVED → RELEASED → OBSOLETE, but these are just timestamp flags anyone with permission can set. Real approval happens "in your project's procedure approval system" outside Ingenium. ([procedure_creation_cm.md](https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/documentation/user_guide/procedure_creation_cm.md), [archive Data-Model.md](https://github.com/OpenIngenium/archive/blob/main/docs/Data-Model.md))
- **Executions** run on a **venue**: a software simulator (WSTS), a testbed, or ATLO, i.e. the flight hardware campaign.
  - **Who runs it:** one **Test Conductor** executes steps, manually or automatically, with breakpoints, pause, halt, and suspend/resume across shifts. Invited **participants** can enter data and propose redlines but *cannot execute steps*. **Redline approvers** approve redlines, and test conductors may self-approve. ([executing_a_procedure.md](https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/documentation/user_guide/executing_a_procedure.md))
  - **Execution record:** procedures are *copied into* an execution (via a "Run Procedure" step), so the as-run is its own tree of elements. Re-executing a step keeps all previous attempts as run records.
- **Redlines are the best-designed part and worth copying:**
  - **Formal mode:** "Run for Score" mode locks procedure text.
  - **Kinds of change:** Modify, Add or Delete. Each needs a justification and approval before the redlined step can execute.
  - **Redline vs blueline:** redlines (permanent fixes) and bluelines (one-off, test-specific) are distinguished.
  - **Numbering:** `10-2.a` for modified steps, `10-2.1` for added ones.
  - **Status values:** `ORIGINAL / MODIFIED / MODIFYING / MODIFYING_OLD / DELETED / ADDED`.
  - **Review tools:** diffs and bulk redlines.
  - **Known gap:** redlines *don't* automatically flow back into the next procedure version. The docs say this is planned.
- **Step types:**
  - **Manual and structural steps:** Section, Text, Run Procedure, Manual Input (value + type + verification against "predicts", i.e. limits), Manual Verification (yes/no), Environment (temperature/humidity), Wait, Verification Item.
  - **Command, telemetry and other steps:** FSW/SSE/hardware commands, telemetry verification (EHA/EVR), 1553 bus, data products, EIP (electrical connectivity tables pasted from Excel), Custom Script.
  - **Attachments:** files and images can be added to any description (50 MB images / 100 MB files).
- **Review and closeout:** comment threads on read-only procedure versions; as-run comments in three categories (General, Activity Report, Data Review/Closeout); PDF as-run, diff report, Excel summary; Elasticsearch search across everything.
- **Real-time:** the execution-monitor pushes state to everyone watching, with optional notification sounds.

## 3. Trying to run it locally — what happened

Environment: macOS, Node 26 (via nvm), Python 3.13 (via uv). **Docker is not installed** on this machine, and the full system needs it (about 20 containers including ArangoDB, MySQL, Redis, Elasticsearch, MinIO).

| Attempt | Result |
|---|---|
| Clone all 17 repos | ✅ OK (~110 MB) |
| `core_server` install + Jest | ✅ 39 suites / **2,255 tests pass** in 1.8 s |
| `archive`, `dict_service`, `report_server`, `auth-service`, `execution-monitor-service` | ✅ 715 / 207 / 215 / 339 / 54 tests pass |
| `execution_server` (Python) pytest | ✅ **583 pass** |
| UI: `npm run install:all` + production webpack build | ✅ Builds in 34 s (102 MB of bundles); many Sass deprecation warnings, no errors |
| UI server (`node server.js`) | ✅ Serves "Welcome to Europa Clipper Ingenium" login page; login POST returns **403**, as expected with no auth service running |
| Full stack (log in, author, execute) | ❌ **Not attempted — needs Docker.** The deployment wizard also assumes Linux server VMs with `/data` directories, SSL certificates and `sudo` |

**What this tells us:**
- **Test suites:** the services are tidy and have large *mocked* unit-test suites, added in 2026 when they moved off JPL's Jenkins.
- **Live database:** these tests do **not** prove the system works end-to-end against real databases.
- **Effort to a working demo (inference):** a day or two for a technical person with Docker; for a non-technical founder, the wizard, two-server model, certificates and 7 data stores are a real barrier. If you want to see it with your own eyes, install Docker Desktop (or OrbStack) and run `deployment/docker-compose-local.yml` with a test user. I can do this in a follow-up session.

## 4. Fit against our requirements

| Our requirement | Open Ingenium | Gap |
|---|---|---|
| Write procedures with versions | ✅ Working copy + immutable versions, templates via "Revert to", tags, nested procedures | Rich text depends on paid Froala |
| **Approvals** | ⚠️ Status flags only; no reviewer assignment, no e-signature, no enforced workflow | **Must build** |
| Run live, **each step signed off by a named person** | ⚠️ System records who executed (test conductor), but there's no per-step sign-off by different roles (operator / QA witness) | **Must build** — central to I&T and audits |
| Measured values checked against limits | ✅ Manual Input with verification conditions; Environment step | Units handling is basic (inference) |
| Photos attached | ⚠️ Images/files in descriptions; no "take photo" from a tablet camera as step evidence | Build |
| **Redlines** recorded and folded into next version | ✅ Recorded, approved, diffed — best in class | ❌ Fold-back not implemented |
| Real-time multi-user | ✅ Socket.IO monitor; participants | Only the test conductor executes; no parallel-crew model |
| As-run record + PDF | ✅ PDF, diff, Excel, comments/closeout | No tamper-evidence; no audit log |
| Offline / flaky Wi-Fi | ❌ None | Build |
| Telemetry + commands via COSMOS | ✅ `ingenium-lib-cosmos` (Apache-2.0, API-only) | Reusable |
| Easy self-hosting for a student team | ❌ ~20 containers, 2 servers, old database versions | Major |
| Modern, AI-friendly codebase | ❌ Vue 2 end-of-life, multi-app webpack, mixed Node/Python microservices, graph database | Major |

## 5. Fork or build fresh?

**Recommendation: build fresh, borrow deliberately. Don't fork the application.**

**Why not fork:**
1. **The editor:** the UI depends on Froala, a paid proprietary editor. Shipping a "free" tool means ripping it out of the core editing experience first.
2. **Vue 2:** Vue 2 has been end-of-life for three years. Moving 266 components to Vue 3 is a large rewrite in itself, and AI assistants are weaker on Vue 2 + Bootstrap-Vue 2 + Vuex than on a modern stack (inference).
3. **Operations:** 14 microservices + 7 data stores is the wrong shape for a CubeSat team with no ops staff. Collapsing it is harder than starting with one app + Postgres.
4. **Wrong data model:**
   - **Missing pieces:** the things we most need (approvals, multi-person sign-offs, audit trail, offline, tablet capture) are exactly what's missing.
   - **JPL assumptions:** the core is built around the test-conductor/venue/AMPCS model.
   - **Bolting on:** adding these means changing the graph data model at its heart.
5. **Upstream:** JPL now develops in the open. A deep fork would drift from upstream immediately, so we'd get no shared maintenance anyway. Contributing small things back (bug reports, COSMOS improvements) is still possible and nice.
6. **Vibecoding:** you'll be steering AI assistants, not reading code. A small, single-language, conventional codebase you fully control is far easier to steer and verify than 160k lines of someone else's multi-language system.

**What to borrow (with attribution, per Apache-2.0):**
- **Domain model and vocabulary:**
  - **Version lifecycle:** working copy → immutable versions.
  - **Redline system:** redline vs blueline; modify/add/delete with justification and approval before execution; numbering `10-2.a` / `10-2.1`; status values.
  - **Re-executions:** kept as run records.
  - **Execution states:** Idle / Running / Paused / Halted / Suspended; suspend/resume across shifts.
  - **Closeout:** as-run comment categories.
  - **Tags:** e.g. "Hazardous" tags highlighted red.
- **The user guide as a requirements checklist:** 21k words of lessons from two flagship ATLO campaigns, including the "Idiosyncrasies" section of what went wrong. Read it as "what users will ask for."
- **`ingenium-lib-cosmos`:** a working, Apache-2.0 COSMOS client (authentication + JSON-RPC + Script Runner). For phase 2 we can call it from a small Python sidecar, or port its logic to TypeScript.
- **Step-type catalog and verification options:** e.g. verify by count/number, value conditions, time references like `LAST_STEP_END`.
- **Credibility:** "inspired by and borrowing from JPL's Open Ingenium" is a strong signal to aerospace users. Ask the maintainers (Chris Swan, Hongman Kim, Mahmudur Khan) whether they'd welcome this. They might advise, cross-link, or even want a lighter "Ingenium Lite."

**When forking *would* make sense:** if your users were JPL-like (large I&T teams with AMPCS, a dedicated ops person, and telemetry-driven automated steps as the core need). For a CubeSat team doing hands-on I&T with sign-offs, photos and limits, it's the wrong base.

## Sources

- Repos: https://github.com/OpenIngenium (all 17 listed above; cloned 2026-12-21)
- About / history: https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/about.md
- Contributors: https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/contributors.md
- Architecture: https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/documentation/architecture.md
- R15.1 release note: https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/blog/posts/15_1_released.md
- User guide (CM, execution, redlines, steps): https://github.com/OpenIngenium/OpenIngenium.github.io/tree/main/docs/documentation/user_guide
- Data model: https://github.com/OpenIngenium/archive/blob/main/docs/Data-Model.md
- UI README & NOTICE (Froala licence): https://github.com/OpenIngenium/ui/blob/main/README.md, https://github.com/OpenIngenium/ui/blob/main/NOTICE
- Deployment toolkit: https://github.com/OpenIngenium/deployment
- COSMOS library: https://github.com/OpenIngenium/ingenium-lib-cosmos
- Papers: Swan & Kim, "Enabling standardized, efficient system-level test campaigns via the Ingenium electronic procedure system," IEEE Aerospace Conf. 2023; Kim & Swan, "Development of a Web-based Test Procedure Authoring and Execution Environment for Space Systems," AIAA SciTech 2023 (AIAA-2023-2585). PDFs are hosted in the docs repo under `docs/assets/docs/`.
