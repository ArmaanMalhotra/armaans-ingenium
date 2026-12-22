# 02 — Epsilon3: company, product, pricing, users, architecture

*Researched 2026-12-21. Sources are linked inline. **[Fact]** means a source says it outright. **[Inference]** means it is my reading of indirect evidence. Many Epsilon3 changelog pages show no year, and several carry a "Dec 19, 2025" metadata date that looks like a website migration date rather than when the post was written. Where a year is uncertain I say so.*

## Summary

- **What it is.** Epsilon3 (Los Angeles / El Segundo, founded 2021, YC S21) began as "supercharged checklists plus version control (like Asana + Github)" for space operations ([Launch HN, 2021](https://news.ycombinator.com/item?id=27906787)). By 2026 it sells itself as a full "lifecycle execution platform": procedures plus planning, MES/inventory, test management, issues, risks and even accounting ([llm-info page, updated Nov 2026](https://www.epsilon3.io/llm-info)). The procedure-execution core is now a small part of a large product.
- **Money and size.** It has raised about $18–19M: a $2.8M seed (Jan 2022) and a $15M Series A led by Lux Capital (Jun 2022) ([SpaceNews](https://spacenews.com/epsilon3-raises-15-million-for-space-project-management-platform/), [Tracxn](https://tracxn.com/d/companies/epsilon3/__PP7VEA50fY4O3zjoGmVd02K2HGI-w1JlVJoCSvs_nto/funding-and-investors)). No later round is public. Staff is roughly 37 people ([Dealroom](https://dealroom.co/companies/epsilon3/)). The company claims more than 135 customer organizations ([PR Newswire, Jun 2026](https://www.prnewswire.com/news-releases/epsilon3-launches-epsilon3-2-0--expanding-operational-coordination-across-the-worlds-most-high-stakes-industries-302787785.html)).
- **Pricing is verified.** Basic is **$100/user/month, billed annually, 10–50 seats**, which means at least **$12,000/year**. Pro is $200/user/month with a 10-seat minimum. Enterprise is quoted individually with a 20-seat minimum. View-only users are free. No refunds. No education or startup program is published ([pricing page](https://www.epsilon3.io/pricing), fetched 2026-12-21).
- **The public API docs are very useful to us.** [docs.epsilon3.io](https://docs.epsilon3.io/) publishes the full TypeScript-style data model for procedures, steps, content blocks, sign-offs, redlines, runs and conditionals. That is effectively a blueprint for our data model (section 6).
- **Reviews.** About 4.2/5 from about 265 G2 reviews. Praise centres on the audit trail, real-time progress and getting rid of paper. Complaints centre on the learning curve, clunky permissions, a basic mobile experience, price, limited data extraction and redline-approval edge cases. I found essentially no Reddit discussion.

---

## 1. Company basics

| Item | Detail | Source |
|---|---|---|
| Founded | 2021 (Feb 2021 per one profile); YC Summer 2021 | [YC profile](https://www.ycombinator.com/companies/epsilon3-inc), [llm-info](https://www.epsilon3.io/llm-info) |
| Founders | Three named in the 2021 Launch HN post: CEO (former senior mission operations engineer at SpaceX, "15+ years satellite and spacecraft operations", Crew Demo-2 operator and trainer), COO (serial entrepreneur and software engineer), and a founding principal software engineer. The llm-info page says the team "ran Dragon launch operations at SpaceX." | [Launch HN](https://news.ycombinator.com/item?id=27906787), [YC](https://www.ycombinator.com/companies/epsilon3-inc), [llm-info](https://www.epsilon3.io/llm-info) |
| HQ | Los Angeles area. The 2026 press release gives El Segundo, CA. | [PR Newswire](https://www.prnewswire.com/news-releases/epsilon3-launches-epsilon3-2-0--expanding-operational-coordination-across-the-worlds-most-high-stakes-industries-302787785.html) |
| Funding | $2.8M seed (Jan 2022); $15M Series A led by Lux Capital with Moore Strategic Ventures, Y Combinator and MaC Venture Capital (Jun 2022). Total about $18.9M. **No round after 2022 found.** | [SpaceNews](https://spacenews.com/epsilon3-raises-15-million-for-space-project-management-platform/), [company post](https://www.epsilon3.io/behind-the-console/epsilon3-grows-to-over-3-dozen-customers-announces-15m-series-a-to-fuel-growth), [Tracxn](https://tracxn.com/d/companies/epsilon3/__PP7VEA50fY4O3zjoGmVd02K2HGI-w1JlVJoCSvs_nto/funding-and-investors) |
| Headcount | Estimates range from 12 (YC, stale) to 56 (Latka). Dealroom and PitchBook both say about 37. | [Dealroom](https://dealroom.co/companies/epsilon3/), [YC](https://www.ycombinator.com/companies/epsilon3-inc) |
| Revenue | A third-party estimate puts it at about $7.7–12.4M. Unverified. | [Extruct](https://www.extruct.ai/hub/epsilon3-io/), [Latka](https://getlatka.com/companies/epsilon3.io) |
| Acquisitions | None found, in either direction. (Similarly named companies, such as Epsilon Industries bought by Everus, are unrelated.) | [Tracxn](https://tracxn.com/d/companies/epsilon3/__PP7VEA50fY4O3zjoGmVd02K2HGI-w1JlVJoCSvs_nto) |
| 2026 news | **Epsilon3 2.0** (Jun 2, 2026) added "Epsilon3 Connect" for sharing procedures and runs between organizations, Dashboards, and an MCP server. The company claims more than 135 organizations and programs behind about 30% of US orbital launches. The **MCP server preview** (Jul 2026) is read-only. Changelog #110 (Dec 16, 2026) added telemetry consoles. | [PR Newswire](https://www.prnewswire.com/news-releases/epsilon3-launches-epsilon3-2-0--expanding-operational-coordination-across-the-worlds-most-high-stakes-industries-302787785.html), [MCP post](https://www.epsilon3.io/behind-the-console/introducing-epsilon3-mcp-preview), [changelog index](https://www.epsilon3.io/behind-the-console/category/Changelog) |
| Release pace | 17 numbered changelogs in 2026 alone (#94–#110), roughly one every three weeks. App version was about v1.230 in Oct 2026. | [changelog index](https://www.epsilon3.io/behind-the-console/category/Changelog), [#107](https://www.epsilon3.io/behind-the-console/epsilon3-changelog-107) |

## 2. Product modules and features

**Module map [Fact]** ([llm-info](https://www.epsilon3.io/llm-info), [pricing](https://www.epsilon3.io/pricing)):

| Module | What it covers |
|---|---|
| Plan | Schedules, dependencies, critical path, Gantt |
| Build (MES/ERP) | Parts, BOMs, inventory, kitting, work orders, serial/lot traceability, purchase and sales orders, vendors, tools, shipments, accounting |
| Test | Test plans, requirements verification, live telemetry, pass/fail |
| Operate | Launch, mission and range ops, go/no-go gates, shift logs |
| Sustain | Maintenance against serialized assets |
| Cross-cutting | Issues and non-conformances, risks, documents, skills/training records, analytics, REST API |

### Procedure authoring [Fact, from the API schema at [docs.epsilon3.io](https://docs.epsilon3.io/) unless noted]

- **Structure.** Procedure → **sections** → **steps** → **content blocks**. Procedure-level **headers** and **variables** can be redlined. Section and step labels can be letters or numbers (A, A1, A1.1 or 1, 1.1).
- **Procedure types:** `procedure`, `testPlan`, `testSequence`, `reference`. Procedures can also be **templates**, tracked through `source_template_id` and template usage counts.
- **Step fields:** name, optional `timing`, `duration`, `location`, `channel`, `signoffs`, `dependencies`, `conditionals` and `requires_previous`. Custom step details are possible ([changelog #17](https://www.epsilon3.io/behind-the-console/epsilon3-changelog17-offline-start-email-notifications-more-sso)).
- **Content block types:**
  - **Static content:** text and alerts (note / caution / warning), attachment/image.
  - **Field inputs:** text, number (with units and a limit rule), checkbox, timestamp (date / time / datetime), attachment (photo), sketch, scan_code (barcode), select, multiple_choice, multi_select, settings lists, external data/search, and field-input tables.
  - **Other inputs and logic:** `table_input` (columns can be text, input, signoff or comment), `expression` (calculated values with a rule), `reference`, which displays a value entered in another step ([changelog #26](https://www.epsilon3.io/behind-the-console/epsilon3-changelog26-field-input-references)), `jump_to`, and `procedure_link`, which calls a section of another procedure.
  - **Integrations:** `telemetry`, `commanding`, `requirement` (manual, Jama or Epsilon3), test cases.
  - **Builds:** part build, kit, BOM view, inventory check-in and check-out, tool check-out, check-in and usage.
- **Limits and pass/fail.** Number inputs, telemetry and expressions carry a `rule`: `=`, `≠`, `<`, `>`, `≤`, `≥`, or `range` with min/max and inclusive or exclusive bounds.
- **Conditionals.** A rule's source can be a step or a content block, with variants `content_binary`, `content_ternary` and `duration`. The rule has a state such as completed or failed and points to a target step. Reviewers say the decision-tree logic is still limited ([G2 via search](https://www.g2.com/products/epsilon3/reviews?qs=pros-and-cons)).
- **Reuse and import.** **Snippets** are reusable steps or sections. As of 2026 they are versioned, and changes propagate ([changelog index](https://www.epsilon3.io/behind-the-console/category/Changelog)). Procedures can be imported from Word, Excel, PDF or CSV, and AI can generate drafts. Both are Pro-tier features ([pricing](https://www.epsilon3.io/pricing)).
- **Editing concurrency.** Originally one editor at a time: an **edit lock** with forced unlock ([changelog #23](https://www.epsilon3.io/behind-the-console/epsilon3-changelog23-editlock-procedure-variables-)). Live co-editing with per-section presence highlighting arrived only in **Oct 2026** ([changelog #107](https://www.epsilon3.io/behind-the-console/epsilon3-changelog-107)). The API's draft-steps endpoint is "last write wins at step granularity" ([docs](https://docs.epsilon3.io/)).

### Versioning, review and approval [Fact]

- A procedure's `state` is `draft` → `in_review` → `released`. The draft is a separate document whose ID has the form `index_<procedure-id>:pending`. Each release increments `procedure_rev_num`, alongside a user-defined `version` string and a `release_note` ([docs](https://docs.epsilon3.io/)).
- **Reviewer groups** contain reviewers, some marked required, and record `approvals` and a `reviewer_actions_history`. Reviewers can leave comments on a draft. A draft cannot be edited while it is in review (the API returns HTTP 409).
- **Multiple review types** (for example major versus minor) can each require different reviewers ([changelog #50](https://www.epsilon3.io/behind-the-console/epsilon3-changelog50-insight-into-anomalies-multiple-review-types-sketch-field-input-cosmos-and-yamcs), year not shown). Reviewers are notified by email ([#17](https://www.epsilon3.io/behind-the-console/epsilon3-changelog17-offline-start-email-notifications-more-sso)). A Versions tab lets users compare versions ([#20, ~2022](https://www.epsilon3.io/behind-the-console/epsilon3-changelog20-versions-notifications-ui-updates-print)).

### Execution ("Runs") [Fact]

- **A run snapshots a released procedure.** It records `procedure_rev`, `run_number`, `participants`, `operators`, `start_time`, `completedAt` and `started_by`.
- **Run states:** `running`, `paused`, `completed`. **End status:** `success`, `failure`, `abort`, with an optional comment. Run-level `actions` record pause, resume, change operation and reopen, each with user and timestamp ([docs](https://docs.epsilon3.io/)).
- **Step outcomes:** completed, skipped, failed or paused, each with user and timestamp. Skipping or failing a step can be made to require a comment ([#81](https://www.epsilon3.io/behind-the-console/changelog-81-real-time-redline-command-auto-up-revision)).
- **Repeating and adding work.** Steps and sections can be repeated, and the repeat is recorded with `repeat_of` and `repeated_at`. Steps can be added during a run and are flagged `created_during_run`.
- **Sign-offs.** Each step has one or more sign-off slots, each tied to **operator roles** (for example "QA" or "Mission Commander"). A completed sign-off records `user_id`, `operator`, `timestamp` and `signoff_id`.
  - Runs can require sign-offs to start and to end (`start_run_signoffs_groups` / `end_run_signoffs_groups`), and ending a run can be restricted to certain roles ([#37](https://www.epsilon3.io/behind-the-console/epsilon3-changelog37-persistent-redlines-end-procedure)).
  - An optional setting requires users to "participate" in a run before they can sign off ([#17](https://www.epsilon3.io/behind-the-console/epsilon3-changelog17-offline-start-email-notifications-more-sso)). "Strict signoffs" became optional in 2026 ([index](https://www.epsilon3.io/behind-the-console/category/Changelog)).
- **Timers and holds.** A run, a section or a single step can be paused and resumed, with configurable **pause reasons**. Steps have timing and expected duration. "Pause constraints" were added in 2026 ([docs](https://docs.epsilon3.io/), [index](https://www.epsilon3.io/behind-the-console/category/Changelog)).
- **Attachments and photos** are recorded through the API's `recorded-values` endpoint, either by multipart upload or by `attachment_id` ([docs](https://docs.epsilon3.io/)). Photos and files can also be added while offline ([#17](https://www.epsilon3.io/behind-the-console/epsilon3-changelog17-offline-start-email-notifications-more-sso)).
- **Comments.** Real-time comments can be threaded on steps.
- **Preview / test mode.** A procedure can be dry-run in a preview mode ([#43](https://www.epsilon3.io/behind-the-console/epsilon3-changelog43-bulk-invite-users-preview-test-mode)).

### Redlines (changes made during a run) [Fact]

- **What they are.** In Epsilon3 a redline is a **"suggested edit"** made inside a running procedure. Redlines can apply to text, step names, headers and field inputs, and can add whole steps ([#5](https://www.epsilon3.io/behind-the-console/epsilon3-changelog5-suggest-edits-redline-expand-contract-all), [#15](https://www.epsilon3.io/behind-the-console/epsilon3-changelog15-offline-comments-attachments-fancy-headers), [#29](https://www.epsilon3.io/behind-the-console/epsilon3-changelog29-field-input-conditionals-redline-headers)). Who may make them can be limited by role ([#37](https://www.epsilon3.io/behind-the-console/epsilon3-changelog37-persistent-redlines-end-procedure)).
- **Approval during the run.** An optional setting, "Require approval for new suggested edits", makes each new redline **Pending**. A pending redline is "not reflected in the current run" until someone accepts it into the run ([#26](https://www.epsilon3.io/behind-the-console/epsilon3-changelog26-field-input-references)).
- **Flow back to the master procedure.** *All* redlines, accepted or not, are carried into the next draft once the run ends, and they persist as long as the step they belong to exists ([#26](https://www.epsilon3.io/behind-the-console/epsilon3-changelog26-field-input-references), [#37](https://www.epsilon3.io/behind-the-console/epsilon3-changelog37-persistent-redlines-end-procedure)).
  - In the draft, each redline is resolved through a `RedlineAction` with state `accepted`, `rejected` or `resolved`, who resolved it, and the rev number it was resolved in or released in. Redline comments keep a `source_run_id` ([docs](https://docs.epsilon3.io/)).
  - A setting can require every redline to be acknowledged before a procedure is sent to review ([search summary of changelogs](https://www.epsilon3.io/behind-the-console/epsilon3-changelog40-expanding-field-inputs-create-edit-snippets)).
- **Real-time redlines (Jun 2025).** Once approved, a redline can be pushed to *all* active runs of that procedure and synced to the master ([#81](https://www.epsilon3.io/behind-the-console/changelog-81-real-time-redline-command-auto-up-revision)). A reviewer in Oct 2026 still complained that "approved redlines [are] not being applied to all active runs" ([AWS reviews](https://aws.amazon.com/marketplace/reviews/reviews-list/prodview-oqutuk6qal4cs)).

### Real-time collaboration

- **[Fact]** Many operators can work the same run at once and see each other's progress live. This is central to the pitch: "30–40 engineers… see exactly which step the team is on" ([Berkeley SSL case study](https://www.epsilon3.io/berkeley-ssl-case-study)), and Postgres-backed "Realtime" shows updates from running procedures ([Supabase story, Feb 2023](https://supabase.com/customers/epsilon3)).
- **[Fact]** Inter-organization sharing ("Connect") arrived in 2026.

### As-run records and export [Fact]

- As-run history can be queried as a database, and full as-run history is included even in Basic.
- **Print to PDF** goes through the browser's print dialog ([#20, ~2022](https://www.epsilon3.io/behind-the-console/epsilon3-changelog20-versions-notifications-ui-updates-print)), with custom print headers and footers.
- **Download CSV** exports a run's field-input data ([#18](https://www.epsilon3.io/behind-the-console/epsilon3-changelog18-data-export-rich-text-picture-sizing)). Bulk run-summary downloads were added in 2026 (#94).
- Test campaigns export as a package of plans, results and sign-offs ([test management](https://www.epsilon3.io/test-management)).
- **Gap:** I found no description of a formatted as-run *report* (cover page, sign-off table, deviations summary) beyond browser printing. Reviewers cite "lack of metrics and data extraction" ([AWS reviews](https://aws.amazon.com/marketplace/reviews/reviews-list/prodview-oqutuk6qal4cs)).

### Telemetry and commanding [Fact]

- **Telemetry in steps.** A telemetry block in a step shows a parameter live and checks it against a rule. Refresh was raised from every 10 s to every 1 s ([#1](https://www.epsilon3.io/behind-the-console/epsilon3-changelog-1-telemetry-commanding-and-access-permissions)).
- **Commanding blocks** send named commands with typed arguments (float, int, string, enum or file). Commands can run asynchronously for up to 5 hours, and a failed command can automatically fail its step ([docs](https://docs.epsilon3.io/), [#81](https://www.epsilon3.io/behind-the-console/changelog-81-real-time-redline-command-auto-up-revision)).
- **Integration mechanism: the "Realtime API".** It uses **Socket.IO namespaces or webhooks**. The customer runs a small Python client, which Epsilon3 supplies as a sample.
  - For telemetry, Epsilon3 sends `start_stream` with the parameter name, `stream_id`, refresh rate and run metadata. The client replies with `data_update` events.
  - Commands arrive on `/v1/commands/realtime`, and the client returns success, failure or timeout.
  - A **Telemetry Push API** accepts batches of timestamped samples tagged by source, such as a test stand ([docs](https://docs.epsilon3.io/)).
- **OpenC3 COSMOS.**
  - The commanding block's `key` can be `"command"` or `"COSMOS"` ([docs](https://docs.epsilon3.io/)).
  - A COSMOS v4 integration ships as a **Docker middleware container** that sits beside one or more COSMOS instances and proxies requests both ways. It exposes all telemetry parameters to procedure authors.
  - A **Yamcs** plugin talks to Epsilon3's Socket.IO server ([changelog #50](https://www.epsilon3.io/behind-the-console/epsilon3-changelog50-insight-into-anomalies-multiple-review-types-sketch-field-input-cosmos-and-yamcs), year not shown).
  - **[Inference]** COSMOS v4 is the old Ruby version; current OpenC3 COSMOS is v5/v6. The integration is not open-source and probably predates OpenC3.

### Other modules, briefly [Fact]

- **Issues and non-conformances:** stages, routes, sign-offs and release. **Risks:** a risk register with sign-offs.
- **Builds:** a full parts, inventory and work-order system with mate/demate, 3D CAD viewer, shelf life and TIR logs.
- **Planning:** events, swimlanes, dependencies, workback schedules and a locations callboard.
- **Insights:** anomaly detection on run durations ([#50](https://www.epsilon3.io/behind-the-console/epsilon3-changelog50-insight-into-anomalies-multiple-review-types-sketch-field-input-cosmos-and-yamcs)). **Skills/training:** personnel qualifications that can be required for roles ([docs](https://docs.epsilon3.io/), [index](https://www.epsilon3.io/behind-the-console/category/Changelog)).

### Platform features [Fact]

- **Identity and access:** SAML SSO (Okta, Azure AD) is Pro-only. MFA and role-based access control are available, and permissions became role-based in 2026 ([#17](https://www.epsilon3.io/behind-the-console/epsilon3-changelog17-offline-start-email-notifications-more-sso), [pricing](https://www.epsilon3.io/pricing)).
- **Logging:** a login-activity report (#97). Runs, steps and reviews all carry full user and timestamp fields.
- **Offline:**
  - A procedure marked "ready for offline" can be **started** offline, with photos and files added, and syncs when the connection returns ([#17](https://www.epsilon3.io/behind-the-console/epsilon3-changelog17-offline-start-email-notifications-more-sso)). Comments and attachments also work offline ([#15](https://www.epsilon3.io/behind-the-console/epsilon3-changelog15-offline-comments-attachments-fancy-headers)).
  - Conflict handling is not documented. A third-party review site lists "limited offline use" as a drawback ([via search](https://research.com/software/reviews/epsilon3)).
- **Mobile:** a web app only. No native app was found. Running procedures on phones and tablets is listed as "under consideration" on the public roadmap ([Productboard](https://portal.productboard.com/epsilon3/3-epsilon3-product-portal/c/116-usage-alerts)). Reviewers say "Mobile Experience Is Basic" ([AWS reviews](https://aws.amazon.com/marketplace/reviews/reviews-list/prodview-oqutuk6qal4cs)).
- **Hosting and compliance:**
  - AWS GovCloud (US), with UK and EU instances. On-premises, hybrid, air-gapped and classified deployments are offered. On-prem costs about $50k/year per site on AWS Marketplace.
  - The company claims FedRAMP High, SOC 2 Type II, NIST 800-171 and ITAR compliance ([llm-info](https://www.epsilon3.io/llm-info), [AWS Marketplace](https://aws.amazon.com/marketplace/pp/prodview-oqutuk6qal4cs)).
  - **AS9100:** Epsilon3 markets the product as *supporting* AS9100 and ISO 9001 audits, recording who performed and who verified each step ([blog](https://www.epsilon3.io/behind-the-console/as9100-iso-9001-without-the-binder-audit-ready-operations-by-default)). I found **no claim that Epsilon3 itself is AS9100-certified**, and no 21 CFR Part 11 claim.
- **AI:**
  - Procedure import and generation from prompts.
  - "Ask your data" Q&A that links answers back to source steps and runs.
  - A **read-only MCP server** with seven tools and OAuth sign-in. Write tools such as sign-offs and editing are planned ([MCP post, Jul 2026](https://www.epsilon3.io/behind-the-console/introducing-epsilon3-mcp-preview)).
  - Models run on Amazon Bedrock, and customer data is not used for training ([llm-info](https://www.epsilon3.io/llm-info)).
- **API:** REST at `api.epsilon3.io/v1`, with about 200 endpoints across about 20 families. Authentication is a per-workspace API key sent as the HTTP Basic username. Rate limit is 15k requests per 10 minutes ([docs](https://docs.epsilon3.io/), [APIs.io](https://apis.io/providers/epsilon3/)).

## 3. Pricing (fetched from [epsilon3.io/pricing](https://www.epsilon3.io/pricing) on 2026-12-21)

| Tier | Price | Seats | Includes |
|---|---|---|---|
| **Basic** ("up to 99 employees") | **$100/user/mo**, billed annually, credit card only | **min 10, max 50** → at least **$12,000/yr** | Create & run procedures, full as-run history, basic analytics, secure cloud, chat/email support |
| **Pro** ("most popular", up to 999 employees) | $200/user/mo, annual | min 10 → at least $24,000/yr | Adds planning, workflow automation, AI import and generation, test and requirements management, issues/NCRs, risk, parts and inventory, documents, anomaly detection, labor tracking, shift logs, multiple workspaces, **SAML SSO**, **API and integrations**, on-prem (extra fee), implementation help |
| **Enterprise** (1,000+ employees) | Quote | min 20 | Adds custom integrations and FedRAMP High deployment |

- **Basic has no API and no SSO.** Telemetry and commanding integration effectively need Pro. **[Inference]** This rests on "API & pre-built integrations" being listed only under Pro.
- **AWS Marketplace list prices:** Basic $12k/yr for 10 users, Pro $24k, FedRAMP $36k, on-prem site $50k/yr ([AWS](https://aws.amazon.com/marketplace/pp/prodview-oqutuk6qal4cs)).
- **Terms:** Unlimited view-only users are free. No refunds. Named seats, no floating licenses. Onboarding is advertised as taking about 2 weeks.
- **Trials:** A "Try for free" trial request form exists, but its length isn't stated. G2 says there is no free trial, so sources conflict.
- **Education and startup programs:** none published. "Epsilon3 University" is free product *training*, not a discount ([blog](https://www.epsilon3.io/behind-the-console/introducing-university)). **What a small team would pay:** a 10-person CubeSat team would face at least $12k/yr on Basic, without API access.

## 4. Customers

- **Named on company pages [Fact]:**
  - **Space:** NASA, Blue Origin, Sierra Space, Redwire, Axiom Space, Firefly Aerospace, Virgin Galactic, Impulse Space, Astrobotic, AstroForge, Inversion Space, ARKA, Vaya Space, ClearSpace, Orbex, Gilmour Space, Equatorial Launch Australia, Phantom Space, Privateer, Benchmark Space Systems, Venus Aerospace, Velontra, World View.
  - **Other industries:** AeroVironment, Commonwealth Fusion Systems, Shift4, Pachama, Optimax, PteroDynamics, Bedrock Ocean ([llm-info](https://www.epsilon3.io/llm-info), [success stories](https://www.epsilon3.io/success-stories)).
- **Defense:** the company works with the Air Force and Space Force and is listed on the AWS Intelligence Community Marketplace ([Per Aspera](https://peraspera.us/tribe/epsilon/)).
- **Case studies:** Berkeley SSL, Inversion, ARKA and Redwire ([index](https://www.epsilon3.io/case-studies-white-papers)). The case studies are mostly qualitative. The headline claims ("98% fewer errors, 20× faster") are self-reported against paper procedures.
- **Academic and student use [Fact]:**
  - **UC Berkeley Space Sciences Laboratory** uses it for mission operations, with live telemetry inside procedures, on NASA missions such as ESCAPADE ([case study](https://www.epsilon3.io/berkeley-ssl-case-study), ~2024).
  - **USC Racing**, a student club, is quoted on QA, testing and manufacturing ([success stories](https://www.epsilon3.io/success-stories)).
  - No formal student or CubeSat program was found. **[Inference]** Student teams most likely get special deals case by case.

## 5. What users praise and complain about

**Sources:** G2 has about 265 reviews averaging 4.2: 52% five-star, 34% four-star, 11% three-star ([via AWS listing](https://aws.amazon.com/marketplace/pp/prodview-oqutuk6qal4cs)). G2 and Capterra block automated fetching, so G2 snippets here come from search-result summaries. Some G2 reviews are marked "incentivized." There are **no Reddit threads**: several web searches, including `site:reddit.com Epsilon3`, returned nothing. Hacker News has only launch and funding posts from 2021–22 ([Launch HN](https://news.ycombinator.com/item?id=27906787)).

**Praise:**
- Audit trail and traceability: it "helps me keep a meticulous record of who did what" ([G2](https://www.g2.com/products/epsilon3/reviews)).
- Live progress monitoring: "Great Live Progress Monitoring" (Oct 2026, [AWS](https://aws.amazon.com/marketplace/reviews/reviews-list/prodview-oqutuk6qal4cs)).
- Going paperless and faster reviews: "cut review cycles by 50%" ([AWS listing](https://aws.amazon.com/marketplace/pp/prodview-oqutuk6qal4cs)).
- Quick onboarding: one customer was "running tests within a day" ([success stories](https://www.epsilon3.io/success-stories)).
- Fast procedure authoring, and "small learning curve" for some users.

**Complaints:**
- **Learning curve and navigation.** "the learning curve for new users" (Dec 2026, [AWS](https://aws.amazon.com/marketplace/reviews/reviews-list/prodview-oqutuk6qal4cs)). "can be a bit confusing… loads of different options to launch a run" ([G2](https://www.g2.com/products/epsilon3/reviews?qs=pros-and-cons)).
- **Permissions.** "Clunky user access & permission controls" (Oct 2026, [AWS](https://aws.amazon.com/marketplace/reviews/reviews-list/prodview-oqutuk6qal4cs)).
- **Mobile.** "Mobile Experience Is Basic" (Jul 2025). G2 says the interface should be "better optimized for small screen mobile platforms."
- **Price.** "I wish it was cheaper" (Feb 2026). "Pricing Not Transparent" (2025, [AWS](https://aws.amazon.com/marketplace/reviews/reviews-list/prodview-oqutuk6qal4cs)). Per-user cost is high for large operator pools ([G2 pricing](https://www.g2.com/products/epsilon3/pricing)).
- **Data.** "Lack of metrics and data extraction" and approved redlines not reaching active runs (Oct 2026).
- **Other:** limited branching and decision-tree logic, demand for more integrations, and occasional forced logouts ([G2 via search](https://www.g2.com/products/epsilon3/reviews)).

## 6. How it's built (public evidence)

- **Stack from job postings [Fact].** "Node.js, React, Llama, Postgres, AWS GovCloud, Docker, and Kubernetes". The role requires TypeScript and US citizenship ([YC job](https://www.ycombinator.com/companies/epsilon3-inc/jobs/mH1j8hL-software-engineer-epsilon3)). The posting also describes "Real-time synchronization of data and user interfaces."
- **Supabase [Fact, 2023].** A self-hosted Supabase API in front of AWS RDS Postgres, used for Realtime updates of running procedures, with Row Level Security planned. Self-hosting was chosen so on-prem deployment stays possible ([Supabase story, Feb 2023](https://supabase.com/customers/epsilon3)).
- **CouchDB/PouchDB [Inference, fairly strong].** Procedure and run objects in the API carry **`_id` and `_rev`** fields, and drafts have document IDs like **`index_<id>:pending`**. These are CouchDB/PouchDB conventions. Combined with offline start-and-sync, this suggests procedures and runs are stored as JSON documents, one per procedure, draft or run, in a CouchDB-style store with browser-side sync. Builds and other newer modules use integer and UUID IDs, which suggests Postgres. In short, it looks like a hybrid: document store for procedures and runs, relational for MES.
- **Document-shaped runs [Fact].** A run is one large JSON object that nests sections → steps → content → recorded actions ([Runs V2](https://docs.epsilon3.io/)).
- **Integrations [Fact].** Socket.IO and webhooks for realtime integrations, with Python sample clients and signed webhooks (`Epsilon3-Signature`).
- **Open source [Fact].** The only public repo in the GitHub org `epsilon3inc` is `epsilon3-python`, and it was **empty** when checked via `gh api` on 2026-12-21. Nothing is open source, though a third-party integration script exists ([valispace/epsilon3](https://github.com/valispace/epsilon3)).
- **Terminology to reuse:** procedure, draft, review, release, **run**, section, step, content block, **field input**, **sign-off** with operator roles, **suggested edit / redline**, snippet, procedure variable, operation, participant, pause reason, as-run.

## 7. The "core 20%" that delivers most of the value (my synthesis)

1. **Structured procedure editor.** Sections, steps and content blocks (text, warning/caution, images) with automatic numbering.
2. **Typed field inputs with limits.** Number with units and min/max giving automatic pass/fail, plus text, checkbox, select, timestamp and **photo attachment**.
3. **Role-based step sign-offs.** Named user, role and timestamp. Optionally several sign-offs per step, for example operator plus QA.
4. **Draft → review → release workflow.** Required approvers, version numbers, release notes and version diff. Released versions are immutable.
5. **Runs that snapshot a released version.** Run states and end status, plus step complete, skip or fail with a required comment, pause and resume with a reason, and repeat-step.
6. **Redlines during a run.** Suggested edits and added steps, recorded with who and when, optionally approved before they take effect in the run, and **automatically carried into the next draft** for accept or reject.
7. **Real-time multi-user run view.** Everyone sees step status, entered values, comments and who is participating, live.
8. **Immutable as-run record and export.** Full history plus a PDF report and CSV of entered data.
9. **Basic conditionals and jumps.** If a step fails, go to step X. Plus value references between steps.
10. **Offline tolerance.** At minimum, keep working through Wi-Fi drops and sync afterwards.

**Later (also in Epsilon3):** telemetry and commanding blocks through a sidecar such as COSMOS, snippets and templates, document import and AI drafting, issues and NCRs, SSO, and analytics. **Probably never needed for our users:** the Builds/MES/accounting suite, procurement and FedRAMP.

## Could not verify

- The exact layout and contents of the PDF as-run export.
- How offline conflicts are resolved.
- Whether the COSMOS integration supports current OpenC3 v5/v6, and whether it covers commanding.
- Current headcount and revenue.
- The true years of several changelogs.
- Full G2 and Capterra review text (both block automated fetching).
- Any discount for students or CubeSat teams.
