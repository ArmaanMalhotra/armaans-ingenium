# 05 — Technology Stack Options (checked 21 Dec 2026)

> How to read this: **[F]** = fact checked against a cited source in Dec 2026. **[I]** = my inference or recommendation. Prices change often, and several vendors changed licences or shut down in 2025–26 (noted below). Check the linked pricing page again before paying for anything.

## Summary: recommended stack

| Layer | Pick | Why |
|---|---|---|
| Language | **TypeScript everywhere** | AI assistants have seen the most TypeScript/React code, and the type checker catches many AI mistakes before you run anything [I] |
| Frontend | **React + Vite single-page app, installable as a PWA** (TanStack Router/Query, Tailwind + shadcn/ui) | A plain SPA is much easier to make work offline than Next.js server rendering [I] |
| API | **Node + Hono (or Fastify)** in one container, with **Zod** validation | Small, explicit and easy for an AI to read [I] |
| Database | **PostgreSQL 17/18** + **Drizzle ORM** (stay on the 0.45 stable line) or Prisma 7 | Mature, free, and lets the database itself make the audit log append-only [F/I] |
| Real-time | **Server-Sent Events or WebSockets, fed by Postgres `LISTEN/NOTIFY`** (build it ourselves) | Run updates are small, append-only events, so a sync engine isn't needed in v1 [I] |
| Offline | **IndexedDB (Dexie, Apache-2.0) outbox queue + service worker**. Runs are offline-capable. Authoring needs a connection and uses check-out locking | See §2 |
| Editor | **Tiptap (MIT core)**, with custom step "nodes" | See §3 |
| PDF | **Typst** (Apache-2.0, PDF/A built in) or headless Chromium via Playwright, then **@signpdf** to seal the PDF | See §4 |
| Auth | **Better Auth** (MIT): email + password, magic links, Google/Microsoft SSO, organisations/roles | Lucia is deprecated, and Auth.js is now maintained by the Better Auth team ([F](https://better-auth.com/blog/authjs-joins-better-auth)) |
| Files | **Local disk volume** by default, with any S3-compatible store optional (Garage, SeaweedFS, R2, B2). **Avoid MinIO** | MinIO community edition is archived ([F](https://github.com/minio/minio/issues/21714)) |
| Deployment | **One `docker-compose.yml`: `app` + `postgres` (+ optional `caddy` for HTTPS)** | Runs the same on a lab mini-PC, a €6 VPS or a laptop [I] |
| CI | GitHub Actions (free on public repos), Vitest, Playwright, `tsc --noEmit`, ESLint | See §9 |

**Expected cost for a 20-person team [I]:** $0–15/month. That is a lab mini-PC you already own ($0) or a single small VPS ($5–12), plus about $11–15/year for a domain. Supabase Cloud or Vercel-style hosting only becomes necessary if you want "zero servers", and it brings export-control and cost trade-offs.

**Runner-up:** Supabase self-hosted, if you want auth, storage and realtime pre-built. It is a reasonable choice but heavier: about 11 containers and a 4 GB RAM minimum ([F](https://supabase.com/docs/guides/self-hosting/docker)), and an AI writing row-level security policies can open subtle security holes. **PocketBase** is tempting because it is a single binary, but it moved off GitHub in Oct 2026 and is still pre-1.0 (§1c).

---

## 1. Candidate stacks

Scoring is out of 5 (5 = best) and is my judgement [I], based on the facts cited.

| | AI-friendliness | One `docker compose up` | Real-time | Offline | Licence | Ops burden | Verdict |
|---|---|---|---|---|---|---|---|
| (a) TS: React/Vite + Hono + Postgres + Drizzle | 5 | 5 (2–3 containers) | 4 (build it) | 4 (build it) | All MIT/Apache/PostgreSQL | 4 | **Recommended** |
| (a′) Same, using Next.js instead of Vite | 4 | 5 | 4 | 2–3 | MIT | 4 | OK, but server components and caching rules confuse both AI and offline work [I] |
| (b) Supabase self-hosted | 4 | 3 (≈11 containers, 4 GB+ RAM) | 5 (built-in) | 2 | Apache-2.0 | 3 | Runner-up |
| (b′) Supabase Cloud | 4 | n/a | 5 | 2 | — | 5 | Fine for a demo. Weak for export-controlled data [I] |
| (c) PocketBase | 3 (Go/JS hooks, fewer examples) | 5 (one binary) | 5 | 2 | MIT | 5 | Governance risk |
| (d) Convex self-hosted | 4 | 3 | 5 | 2 | FSL-1.1-Apache-2.0 (not OSI-approved) | 3 | Avoid as the core |
| (e) Rails or Django monolith | 4 | 5 | 3 (ActionCable/Channels) | 2 | MIT/BSD | 4 | Good, but a second language would be needed for the offline PWA |

**(a) TypeScript full stack [F/I].** Every component is permissively licensed. Drizzle's stable release is still 0.45.x, with 1.0 in release-candidate since April 2026. Prisma 7 removed its Rust engine, and Prisma 8 is in RC; a plain `npm install prisma` may now install the RC, so pin the version ([Drizzle vs Prisma 2026](https://makerkit.dev/blog/tutorials/drizzle-vs-prisma), [Prisma docs](https://www.prisma.io/docs/orm/v7/more/comparisons/prisma-and-drizzle)). [I] Pick Drizzle: its schema is plain TypeScript and stays close to SQL, which helps when we write database triggers for the audit log.

**(b) Supabase [F].** The whole platform is Apache-2.0 ([LICENSE](https://github.com/supabase/supabase/blob/master/LICENSE)). The current self-hosted compose file runs Studio, an Envoy gateway, Auth, PostgREST, Realtime, Storage, imgproxy, postgres-meta, Edge Runtime, Postgres and Supavisor. Minimum is 4 GB RAM and 2 cores, with 8 GB recommended ([docs](https://supabase.com/docs/guides/self-hosting/docker)). Realtime's own README says it "does not guarantee that every message will be delivered" ([repo](https://github.com/supabase/realtime)). [I] That is acceptable for live progress display but not as the record of truth, which must be the database rows. Supabase bought Triplit in Oct 2025 ([blog](https://supabase.com/blog/triplit-joins-supabase)) but has no first-party offline sync.

**(c) PocketBase [F].** MIT licence, Go, SQLite, built-in realtime and auth. The GitHub repo was **archived on 26 Oct 2026**, with development moved to ganigeorgiev.com. The README still warns that "full backward compatibility is not guaranteed before reaching v1.0.0" ([repo](https://github.com/pocketbase/pocketbase)). [I] It effectively has one maintainer and lives off GitHub. That is a poor foundation for software that will hold flight-hardware records for years, though it would make a fine prototype.

**(d) Convex [F].** Backend, dashboard and CLI are under **FSL-1.1-Apache-2.0**: any use except competing with Convex, and each release converts to Apache-2.0 after two years ([docs](https://docs.convex.dev/self-hosting), [LICENSE](https://github.com/convex/convex-backend/blob/main/LICENSE.md)). Convex says self-hosting "is not for everyone." [I] Building on it would technically be allowed, but it adds a non-OSI dependency to an Apache-2.0 project, plus a proprietary data model that is hard to export or audit.

**(e) Rails 8 or Django [I].** Both are excellent monoliths with strong admin tooling, and AI assistants know them well. Offline execution still needs a substantial JavaScript client, though, so we would end up maintaining two languages. Drop it.

---

## 2. Real-time collaboration and offline sync

### Status of the options (Dec 2026)

| Option | Licence / status [F] | Fit |
|---|---|---|
| **Postgres + SSE/WebSocket (build it ourselves)** | PostgreSQL licence | **v1 choice** |
| Supabase Realtime | Apache-2.0; delivery not guaranteed ([repo](https://github.com/supabase/realtime)) | Only if we pick Supabase |
| **ElectricSQL** | Apache-2.0, 1.0 since Mar 2025. Repo now under `neondatabase/` ([repo](https://github.com/electric-sql/electric)). Read-path only: "Electric does not do write-path sync" ([shapes guide](https://electric.ax/docs/sync/guides/shapes)). Needs `wal_level=logical` | Candidate for v2 read sync. Ownership is in flux |
| **PowerSync** | Server moved **from FSL to Apache-2.0 on 3 Nov 2026**; SDKs were already Apache-2.0 ([blog](https://powersync.com/blog/moving-the-powersync-service-to-apache)). Postgres support is GA | **Best v2 candidate** for true offline replicas (client-side SQLite, with writes uploaded through our API) |
| **Zero (Rocicorp)** | Apache-2.0, 1.0 stable in 2026 ([1.0 notes](https://zero.rocicorp.dev/docs/release-notes/1.0), [open source](https://zero.rocicorp.dev/docs/open-source)) | Very fast, but built around online query caching more than long offline periods [I] |
| Replicache | Now free and open-source (Apache-2.0), in maintenance mode; Rocicorp recommends Zero ([site](https://replicache.dev/)) | Don't start new work on it |
| Triplit | Acquired by Supabase Oct 2025, code being open-sourced ([blog](https://supabase.com/blog/triplit-joins-supabase)) | Uncertain future |
| Jazz | MIT; "Jazz 2" in alpha with API churn ([site](https://jazz.tools/)) | Too unstable |
| InstantDB | Apache-2.0, but **Instant Cloud shuts 31 Aug 2027** and the team joined OpenAI ([HN](https://news.ycombinator.com/item?id=49378706)) | Avoid |
| LiveStore | Apache-2.0, event-sourced SQLite ([repo](https://github.com/livestorejs/livestore)) | Its event-log model suits us, but it is young [I] |
| Yjs / Automerge / Loro | All MIT. Loro 1.x stable ([Loro 1.0](https://loro.dev/blog/v1.0)). Hocuspocus (Yjs server) is MIT, v4 ([repo](https://github.com/ueberdosis/hocuspocus)) | **Only** for co-editing procedure text (v2) |
| RxDB | Apache-2.0 core; key storage and replication plugins are paid ($99+/mo) ([premium](https://rxdb.info/premium/)) | Avoid the paywall |
| PouchDB/CouchDB | PouchDB is in the Apache Incubator, with no Apache release yet and npm releases stalled ([ASF](https://www.apache.org/foundation/board/minutes/PouchDB.html)) | Avoid |
| Dexie.js | Apache-2.0 ([licence](https://github.com/dexie/Dexie.js/blob/master/LICENSE)). Dexie Cloud server is proprietary | **Use Dexie (not Dexie Cloud)** as the IndexedDB layer |

### Core point: the two kinds of data behave differently [I]

- **Execution data** (sign-offs, entered values, photos, step state changes) is **append-only and attributable**. Each event has a client-generated UUID, the actor, a device timestamp and the procedure-version ID. Two offline tablets cannot really conflict, because their events are *unioned*: they simply both get added. The only real "conflicts" are business-rule questions, such as two people signing the same step. Those are resolved deterministically on the server: the first event received is accepted, the second is recorded and shown as a duplicate. **No CRDT is needed.**
- **Procedure authoring** has genuine conflicts, since two people may edit the same step text. But it happens at a desk, not on the test floor, and it is a gated workflow (draft → review → approve).

### Recommended approach

1. **v1 runs:** the client writes every action to an **IndexedDB outbox** (Dexie) and then POSTs it to `/runs/:id/events`. The server inserts it into the append-only `run_event` table (writes are idempotent by UUID), calls `NOTIFY`, and the SSE/WebSocket hub sends it to everyone viewing that run. When offline, the service worker serves the cached app and the procedure version. The UI shows "3 events pending sync" and replays them in order on reconnect. Each event records both **device time** and **server receipt time** (important for honesty in the record).
2. **v1 authoring:** online-only, with **check-out/lock per procedure draft**: "Alex is editing — request edit." Autosave and full version history come with it. It is simple and auditable, and it matches how controlled documents are traditionally handled.
3. **v2:** if teams want full offline browsing of every procedure, add **PowerSync** (now Apache-2.0) or **Electric** as a read replica into the browser. If teams want Google-Docs-style co-editing, add **Yjs + Hocuspocus** only inside the editor, and convert the result to a normal immutable `ProcedureVersion` when it is submitted for review.
4. **Best answer to bad Wi-Fi: a server in the lab** (§8). If the server sits on the lab LAN, "offline" only means "the building's internet is down", which then doesn't matter.

---

## 3. Procedure editor

| Editor | Licence [F] | Notes |
|---|---|---|
| **Tiptap** (ProseMirror) | Core MIT ([repo](https://github.com/ueberdosis/tiptap)). In June 2025, 10 former Pro extensions went MIT, including DragHandle, FileHandler, UniqueID, Details and TableOfContents ([blog](https://tiptap.dev/blog/release-notes/were-open-sourcing-more-of-tiptap)). Still paid: hosted Collaboration, Comments, AI, Track Changes, DOCX/PDF conversion ([extensions](https://tiptap.dev/docs/editor/extensions/overview)) | **Recommended.** Custom node types (`instructionStep`, `measurementStep`, `warning`) are well documented, and `UniqueID` gives every step a stable ID across versions, which redlines and diffs depend on [I] |
| BlockNote | Core MPL-2.0. `xl-*` packages (multi-column, PDF/DOCX export, AI) are **GPL-3.0 or commercial** ([pricing](https://www.blocknotejs.org/pricing)) | Nicest out-of-the-box "Notion" feel. Its MPL core works fine in an Apache-2.0 project; avoid the `xl-*` packages unless we accept GPL [I] |
| Lexical (Meta) | MIT, still 0.x (≈0.53/0.54) and moving towards 1.0 ([releases](https://github.com/meta/lexical/releases)) | Good, but has API churn and fewer structured-document examples |
| Plate (Slate + shadcn) | MIT packages; `@plate-pro/*` commercial ([repo](https://github.com/udecode/plate)) | Fits shadcn styling, but adds Slate's complexity |
| Slate | MIT | Low-level; more code for the AI to get wrong |

[I] **Important design choice:** do **not** store a procedure as one rich-text blob. Store it as **structured rows**: `section → step`, where each step has typed fields (limits, units, required sign-off roles). Use Tiptap only for the *body text* of each step, or as a whole-document editor whose custom nodes save back to those rows. Structured steps make execution, limit checks, diffs, redlines and PDF output straightforward. A free-form document makes all of them hard.

---

## 4. PDF as-run reports

| Approach | Licence [F] | Pros / cons [I] |
|---|---|---|
| **Typst** (CLI or `typst.ts` WASM) | Apache-2.0. **PDF/A-1 to PDF/A-4 and PDF/UA-1** since 0.14 ([PDF docs](https://typst.app/docs/reference/pdf/), [0.14](https://typst.app/blog/2025/typst-0.14/)); 0.15 hardened standards support ([0.15](https://typst.app/blog/2026/typst-0.15/)) | Small, fast, deterministic output, true PDF/A for archiving, embeds images easily. Template language is newer, so AI is less fluent in it |
| Headless Chromium (Playwright/Puppeteer) | Apache-2.0 | Reuses the app's HTML/CSS and AI knows it very well. But the Docker image grows by 400+ MB, and there is no native PDF/A (it needs a Ghostscript/veraPDF pass) |
| @react-pdf/renderer | MIT, v4.9.x ([npm](https://www.npmjs.com/package/@react-pdf/renderer)) | Pure JS and lightweight, but its layout is limited, it has no PDF/A, and its output is untagged |
| pdfmake | MIT | Simple tables, dated API |

**Recommendation [I]:** Generate with **Typst, PDF/A-2b or PDF/A-3b**. PDF/A-3 lets us *attach the raw as-run JSON and original photos inside the PDF*. Then apply a **PAdES-style signature** with **@signpdf** (MIT, v4.x, `ETSI.CAdES.detached` subFilter) ([npm](https://www.npmjs.com/package/@signpdf/signpdf), [repo](https://github.com/vbuch/node-signpdf)), using a per-installation certificate, plus optionally an RFC 3161 timestamp. Print the run's **audit-chain head hash** and a QR code verification link in the footer. Fallback: Playwright, if a Typst template proves too hard to maintain.

---

## 5. Audit trail and tamper-evidence

Patterns, from simplest to strongest [I, built from standard Postgres features]:

1. **Append-only tables.** `run_event`, `audit_event`, `approval` and `signature` get **no UPDATE or DELETE**: revoke those privileges from the app's DB role, and add a `BEFORE UPDATE OR DELETE` trigger that raises an exception. Corrections are *new* events (`value_corrected`, which references the original and states a reason). This matches the paper "single line through, initial and date" practice.
2. **Immutable released versions.** A trigger rejects changes to any `procedure_version` whose status is ≥ `approved`.
3. **Hash chain.** Each event stores `prev_hash` and `hash = SHA-256(prev_hash ‖ canonical_json(event))`, chained **per run** (and globally for `audit_event`). A nightly job, plus a "Verify" button, recomputes the chain. Any edit made directly in the database then becomes detectable.
4. **External anchoring.** Every hour or day, and at every run completion, send the head hash to an **RFC 3161 timestamp authority**. [FreeTSA](https://freetsa.org/index_en.php) is free but has no legal "qualified" status; it rotated certificates in Mar 2026, so store the matching certificates with each token. Optionally also commit the head hash to a public Git repo. This proves the records existed by a certain time and that even the server administrator didn't rewrite them later.
5. **pgaudit** ([pgaudit.org](https://www.pgaudit.org/)) logs DDL and privileged SQL at the database level. Turn it on in hosted deployments; it is optional in the lab.
6. **Row-level security** gives per-organisation isolation as defence-in-depth. Primary access control still lives in the API.

**Event sourcing or CRUD + audit table? [I]** Use a **hybrid**. Execution is truly event-sourced: `run_event` is the source of truth, and the current step state is a *projection* computed from it (with a cached `step_state` table that can be rebuilt). Everything else (users, procedures, drafts) is normal CRUD with a trigger-written `audit_event` row that stores a before/after diff. Full event sourcing everywhere is overkill and much harder for AI-written code to keep correct.

**Electronic signatures, Part 11-style [F].** 21 CFR 11 requires secure, computer-generated, time-stamped audit trails (§11.10(e)). Signed records must show the **printed name, date/time and meaning** of the signature (§11.50). Non-biometric signatures need two components (e.g. ID + password), and only one is required for later signings within a continuous session (§11.200) ([21 CFR 11, Cornell LII](https://www.law.cornell.edu/cfr/text/21/part-11)). CubeSat teams aren't FDA-regulated, but this is the best-known public model for e-signatures [I].

---

## 6. Authentication

| Option | Status [F] | Fit [I] |
|---|---|---|
| **Better Auth** | MIT, TypeScript, in-process (no extra container). Plugins cover organisations (owner/admin/member + custom access control), magic links, passkeys, 2FA and social SSO ([org plugin](https://better-auth.com/docs/plugins/organization)). Session "freshness" setting `freshAge` ([sessions](https://better-auth.com/docs/concepts/session-management)) | **Recommended** |
| Auth.js | Maintained by Better Auth since Sept 2025; new projects are steered to Better Auth ([blog](https://better-auth.com/blog/authjs-joins-better-auth)) | No |
| Lucia | **Deprecated Mar 2025**, now a learning resource ([discussion](https://github.com/lucia-auth/lucia/discussions/1707)) | No |
| Keycloak / Authentik | Apache-2.0 / MIT core. Separate Java/Python services | Too heavy for v1. Offer OIDC so a university IdP can plug in later |
| Supabase Auth (GoTrue) | Apache-2.0 | Only with Supabase |

**Design [I]:**
- Sign-in methods: email + password, magic links (needs an SMTP provider; the lab server must allow outbound SMTP, or we fall back to passwords), and **Google / Microsoft OIDC** (many universities use one of these; UChicago uses Google Workspace + Okta/Shibboleth, so verify which).
- **Signature-time re-authentication:** a sign-off modal requires re-entering the password or a passkey (WebAuthn) when the last authentication was more than *N* minutes ago (configurable; e.g. 0 minutes for approvals, 15 for step sign-offs). It records `auth_method` and `signature_meaning` ("Performed", "Verified", "QA witness", "Approved").
- Shared lab tablets need a fast **"switch user"** with PIN or passkey, so the wrong person is never left signed in.
- Roles per organisation: Admin, Author, Reviewer/Approver, Operator, QA/Witness, Viewer. Steps can require a specific role.

---

## 7. File and photo storage

- **MinIO [F]:** the community edition entered maintenance mode in Dec 2025, and its GitHub repo was archived in 2026, with no more security patches ([issue #21714](https://github.com/minio/minio/issues/21714), [timeline](https://ttlab.hopto.org/blog/2026-07-17-minio-archived-garage-seaweedfs-ceph-rgw?lang=en)). **Do not build on it.**
- **Alternatives [F]:** **Garage** (AGPL-3.0, v2.6 stable, built for small self-hosted clusters; [site](https://garagehq.deuxfleurs.fr/)), SeaweedFS (Apache-2.0), **Cloudflare R2** ($0.015/GB-month, 10 GB free, no egress fees; rising to **$0.0185 from Jan/Mar 2027**; [pricing](https://developers.cloudflare.com/r2/pricing/)), **Backblaze B2** ($6.95/TB-month since May 2026, first 10 GB free; [pricing](https://www.backblaze.com/cloud-storage/pricing)).
- **Recommendation [I]:** use a `StorageAdapter` interface with **local filesystem as the default**: a Docker volume, with files named by their SHA-256 hash (content-addressed). That avoids extra services, and the hash goes into the run event, so photos are covered by the tamper-evident chain too. Offer an S3 adapter (R2/B2/Garage) for cloud deployments. Back up the volume and Postgres together (e.g. `restic` to B2/R2 or an external drive).
- **Client-side compression [I]:** resize to about 2560 px and re-encode to JPEG/WebP (~85% quality) with `browser-image-compression` or a canvas *before* queueing offline. Optionally **keep the original** when the step is marked "evidence-grade". Strip GPS EXIF by default (an export-control and privacy precaution). Twenty people taking about 200 photos a day at ~0.5 MB each is roughly 3 GB/month, so storage is cheap.

---

## 8. Hosting and costs (Dec 2026 prices)

| Option | Price [F] | Notes [I] |
|---|---|---|
| **Lab server** (mini-PC N100/N150, old laptop, or Raspberry Pi 5) | One-off cost. **Pi 5 prices have roughly tripled because of the RAM shortage**: 8 GB ≈ $175, 16 GB ≈ $385 ([The Register, Nov 2026](https://www.theregister.com/personal-tech/2026/11/03/raspberry-pi-hikes-prices-again-barely-a-month-after-the-last-round/5307004), [RPi news](https://www.raspberrypi.com/news/more-memory-driven-price-rises/)) | **Best for flaky Wi-Fi and export control.** An **old laptop or a used mini-PC** is now cheaper than a Pi. Use a UPS, an SSD, and nightly off-box backups. Remote access via Tailscale (free tier) or Cloudflare Tunnel |
| Hetzner Cloud | Shared plans from **€5.49/mo** (Cost-Optimized €5.99, currently unavailable); prices went up in Apr and Jun 2026 ([hetzner.com/cloud](https://www.hetzner.com/cloud), [Northflank summary](https://northflank.com/blog/hetzner-cloud-server-price-increases)) | Best-value VPS; has US regions (Ashburn, Hillsboro) |
| DigitalOcean | Basic droplet from $4/mo, per-second billing since Jan 2026 ([pricing](https://www.digitalocean.com/pricing/droplets)) | Easy to use. A 2 GB droplet (~$12) is the realistic size |
| AWS Lightsail | $5/mo entry (512 MB) ([pricing](https://aws.amazon.com/lightsail/pricing/)) | AWS GovCloud only matters for ITAR/CUI later |
| Fly.io | Free plan with $5 usage; shared-cpu-1x 256 MB $2.19/mo; volumes $0.15/GB; managed Postgres from $4/mo ([pricing](https://fly.io/pricing.md)) | Good, but more moving parts |
| Railway | Hobby $5/mo including $5 usage ([pricing](https://railway.com/pricing)) | Easiest one-click deploy |
| Render | Starter web service ≈ $7 + Postgres ≈ $6 (third-party summary, [render.com/pricing](https://render.com/pricing)) | Free Postgres expires after 30 days |
| Vercel + Neon/Supabase | Free tiers exist | Serverless conflicts with long-lived SSE/WebSockets; not recommended for this app |

**20-person team, monthly [I]:** lab server $0 (plus ~$10/mo of R2/B2 backup at most). Or a 2–4 GB VPS at $6–15 + backups $1–3 = **about $10–20/month**. Supabase Cloud Pro, if chosen, is about $25+/mo. **Domain:** about $11–15/year for a `.com`/`.org` at cost price (e.g. Cloudflare Registrar) [I, approximate]. **Student offers:** the GitHub Student Developer Pack still lists Heroku credit ($13/mo for 24 months), Azure $100 and a free domain (Namecheap or Name.com). DigitalOcean's student credit reportedly **left the pack in 2026** ([pack](https://education.github.com/pack), [summary](https://perkstack.co/blog/github-student-pack-guide)). Verify on the pack page.

---

## 9. Testing and guardrails for AI-written code

- **GitHub Actions** is free for standard runners on **public** repos; the announced self-hosted-runner fee is postponed ([GitHub](https://github.com/resources/insights/2026-pricing-changes-for-github-actions), [docs](https://docs.github.com/en/billing/reference/actions-runner-pricing)) [F].
- Required checks on every PR [I]: `tsc --noEmit` (strict mode), ESLint, **Vitest** unit tests (limit checking, hash chain, event projection, permissions), **Playwright** end-to-end tests of the "golden path" (author → approve → run on two browsers with one going offline → redline → PDF), DB migration tests against real Postgres (service container), and `npm audit`/Dependabot.
- **Domain invariant tests** matter most: "released versions cannot change", "events cannot be updated or deleted" (test the DB trigger directly), "the hash chain verifies", "a sign-off without re-auth is rejected", "an out-of-limits value marks the step as failed unless overridden with a reason".
- Process: branch protection (PRs only, CI must pass), small PRs, a `CLAUDE.md`/`AGENTS.md` spelling out the invariants, an AI review pass on each PR, and **a human domain expert (a PULSE-A test lead) doing a dry-run campaign before real hardware**.
- Generate Zod schemas → TypeScript types → OpenAPI from one source, so the AI can't drift the client away from the server.

---

## 10. Proposed data model

Legend: **🔒 = immutable once written** (append-only or frozen); `→` = foreign key.

```
Organization 1─* Membership *─1 User
Organization 1─* Procedure 1─* ProcedureVersion 1─* Section 1─* Step
ProcedureVersion 1─* Approval
ProcedureVersion 1─* Run 1─* RunEvent ─* Attachment
Run 1─* Redline ─→ Step (target)          Redline *─→ ProcedureVersion (folded_into)
Run/Step 1─* Issue (nonconformance)       any entity 1─* Comment
everything ─→ AuditEvent (global hash chain)
```

| Entity | Key fields | Notes |
|---|---|---|
| **Organization** | id, name, slug, settings (re-auth minutes, export-control banner text) | Tenant boundary |
| **User** | id, name, email, auth identities, passkeys, status | Never hard-deleted (records must keep naming the person) |
| **Membership** | user→, org→, roles[] (admin, author, approver, operator, qa, viewer), active_from/to | |
| **Procedure** | id, org→, number (e.g. "PULSE-ITP-012"), title, owner→, tags, current_released_version→ | A container |
| **ProcedureVersion** | id, procedure→, version ("C", "1.3"), status (draft/in_review/approved/released/obsolete), based_on_version→, change_summary, content_hash, released_at | **🔒 once approved.** Edits create a new draft version |
| **Section** | id, version→, order, title, stable_key | Frozen with its version |
| **Step** | id, version→, section→, order, **stable_key** (UUID kept across versions), type (instruction / signoff / measurement / pass_fail / attachment / telemetry_check / command / conditional / note / caution / warning), body (rich text JSON), required_roles[], requires_witness, **measurement spec** {unit, nominal, min, max, inclusive, precision}, telemetry spec {source, mnemonic, limits}, command spec {target, cmd, params, requires_confirm}, branch spec {condition, goto_stable_key} | Frozen with its version. `stable_key` lets diffs and redlines follow a step across versions |
| **Approval** | id, version→, approver→, role, decision (approve/reject/comment), signature_meaning, reauth_method, signed_at, content_hash_signed | **🔒.** Signs a specific content hash |
| **Run** | id, version→ (pinned), org→, title, serial / unit under test, status (planned / in_progress / paused / completed / aborted), started_at, ended_at, chain_head_hash, tsa_token | Status changes are themselves RunEvents |
| **RunEvent** | id (client UUID), run→, seq (server), step_stable_key, type (step_started / signed_off / value_recorded / value_corrected / pass_fail / attachment_added / comment / skipped / redline_applied / run_paused…), actor→, on_behalf_of→, signature_meaning, value_num, unit, within_limits, payload JSON, device_id, device_time, server_time, auth_method, prev_hash, hash | **🔒 append-only, hash-chained per run.** Source of truth for the as-run record |
| **StepState** (projection) | run→, step_stable_key, status, last_value, signers | Rebuildable cache, not authoritative |
| **Attachment** | id, sha256, mime, bytes, storage_key, width/height, uploaded_by→, original_kept | **🔒** (content-addressed) |
| **Redline** | id, run→, target_step_stable_key, kind (edit / add / delete / reorder), proposed_content, reason, proposer→, approvals (in-run approval by authorised role), status (proposed / approved_for_run / rejected / incorporated / declined_for_next), folded_into_version→ | Approval events are 🔒. Feeds the next version's change log |
| **Issue / Nonconformance** | id, org→, run→, step_stable_key, title, description, severity, disposition (use-as-is / rework / repair / scrap / retest), status, owner→, closed_by→ | Lifecycle in audit events |
| **Comment** | id, entity_type, entity_id, author→, body, created_at | Edits create versions |
| **AuditEvent** | id, org→, actor→, action, entity_type, entity_id, before, after, ip, user_agent, at, prev_hash, hash | **🔒 global chain.** Anchored by RFC 3161 |

**Immutable parts [I]:** released ProcedureVersion with its Sections and Steps, Approval, RunEvent, Attachment bytes, AuditEvent. **Mutable:** drafts, Procedure metadata, User profile (changes audited), StepState (derived), Issue/Redline status (each change audited).

---

## Main caveats

1. Several 2026 facts here (PocketBase moving off GitHub, PowerSync's switch to Apache, Electric under Neon, Instant's shutdown, Hetzner, Pi and R2 price rises) are recent. Check the linked pages again before committing.
2. Building our own realtime and outbox code is the main engineering risk in v1. Keep it tiny: one event table, one SSE endpoint, one Dexie queue.
3. Tamper-evidence detects tampering but cannot prevent it: a root user can still rewrite the database. External anchoring is what makes rewrites provable.
4. Export control: self-hosting on the lab LAN or a US VPS keeps data under the team's control. Avoid AI or SaaS add-ons that send procedure content to third parties.
