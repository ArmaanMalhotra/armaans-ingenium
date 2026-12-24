# 09: What a 5-50 person satellite startup would use next

*Researched 2026-12-23. Builds on [02](02_epsilon3.md), [03](03_landscape.md) and [06](06_trust_standards.md); it does not repeat them.*

**How to read this**
- **[Source]**: the linked page says it. Text in quotation marks is the source's wording.
- **[Via search]**: I saw only a search engine's extract, because the page was gone or refused automated reading. Treat as weaker.
- **[Inference]**: my reading. No source says it.

## Summary

1. **The main gap is what happens after a run, not during it.** Launch providers, customers and quality leads ask for evidence about a *unit* or a *requirement*. The app produces evidence about a *run*. The top three items close that gap. [Inference]
2. **The best single document is SpaceX's Rideshare Payload User's Guide (Version 11, August 2026).** It sets checkable rules that a small team must prove it met: frequency shift after vibration, reworked-fastener records, calibrated torque tools, a verification report.
3. **Evidence quality is uneven.** Demand for the *records* is well documented. Willingness to *pay* is indirect: Epsilon3 puts several of these features in its $200 tier. I found no interviews, no usable Reddit threads, and no small startup saying "we would pay for X".

| Rank | Capability | Evidence that the need exists | Evidence people pay | Relative size |
|---|---|---|---|---|
| 1 | Unit data package (EIDP) export | Strong | Medium | Medium |
| 2 | Compare a measurement with its baseline across runs | Strong | Medium | Medium |
| 3 | Verification matrix fed by run results | Strong | Medium | Medium to large |
| 4 | Hardware logs: connector mates, torque and fastener rework, operating hours | Strong | Medium | Medium |
| 5 | Equipment registry with calibration blocking | Medium to strong | Medium | Small |
| 6 | Import from Word and Excel | Medium | Medium | Medium |
| 7 | Dwell and elapsed-time timers | Medium | Weak | Small |
| 8 | Computed fields | Weak to medium | Weak | Small to medium |

Order reflects evidence, fit with the existing app, and how few free alternatives there are. The order is [Inference].

## What the app has today (checked in the code)

- Test equipment is typed in again at every run start (name, ID, calibration due). An overdue date shows a warning but there is no shared list. (`src/web/pages/ProcedureDetail.tsx`, `src/server/runs.ts`)
- The database has tables for units, unit history, runs and anomalies. It has none for requirements, equipment or hardware logs. (`src/server/migrations.ts`)
- A text search found no dwell timer, webhook or requirement feature.

---

## 1. Unit data package (EIDP / acceptance data package)

**User and moment.** The quality or I&T lead, the week a unit ships to a customer or the spacecraft goes to the launch site.

**Evidence**
- [Source] The Aerospace Corporation defines the EIDP as "the document assembled by the flight unit provider at the completion of manufacture and testing that is delivered to a customer". Its checklist includes: test equipment list; "Test Procedures as Executed and Change Summary"; test reports; retest reports; as-built versus as-tested versus as-designed records; non-conformances with open/closed status; limited life item log; total unit operation time; connector mate/demate log. ([TOR-2010(8591)-20, table 4-7 and glossary](https://aerospace.org/sites/default/files/maiw/TOR-2010(8591)-20.pdf))
- [Source] SpaceX rideshare customers must deliver an environmental test approach summary and "a summary of the verification test results", and must use SpaceX's report template "to summarize data into a single report". ([Guide v11, section 6.4 and deliverables appendix](https://storage.googleapis.com/rideshare-static/Rideshare_Payload_Users_Guide.pdf))
- [Via search] Proteus Space advertised a quality lead whose duties include "End Item Data Package (EIDP) reviews, and verification compliance". ([posting, now removed](https://www.dreamworkhq.com/job/15ec21d8-32dc-488a-a7e3-5793b00b4c23)) PitchBook's extract puts the company at 21 employees. ([PitchBook](https://pitchbook.com/profiles/company/515948-68)) This is the best in-segment evidence I found.
- [Via search] Astranis's supplier quality role reviews supplier End Item Data Packages. ([posting](https://jobs.venrock.com/companies/astranis-2/jobs/95666838-senior-supplier-quality-engineer-mechanical)) So component startups are on the sending side too. [Inference]
- [Source, vendor story] AGILE Space Industries says First Resonance ION is the basis of its customer-deliverable data packages. ([case study](https://www.firstresonance.io/case-studies/agile-to-the-moon))
- [Source, vendor] Epsilon3 advertises "Export the campaign as one package for the review." ([test management](https://www.epsilon3.io/test-management))

**Not found.** Any measured figure for how long a package takes to assemble by hand.

**Minimal useful version**
- One button on a unit: a ZIP with an index PDF, every as-run PDF, a CSV of all values, photos, anomalies with status, equipment used, and configuration history. Child units included.
- The index shows what is **missing or open**: runs not closed, open anomalies, unapproved deviations.
- The user can attach outside files (certificate of conformance, vibration lab report).
- A file list with SHA-256 fingerprints, matching the app's existing integrity approach.
- Do not claim it meets a given contract. Contents are set by each customer.

## 2. Compare a measurement with its baseline across runs

**User and moment.** The test conductor, minutes after vibration or during TVAC, deciding whether the unit changed.

**Evidence**
- [Source] SpaceX requires a low-level sine sweep before and after full-level testing. Pass criteria: under 10% shift in first mode frequency and under 30% shift in response amplitude. Shifts over 5% in frequency must be investigated and root cause established. ([Guide v11, section 6.7.1, table 6-3](https://storage.googleapis.com/rideshare-static/Rideshare_Payload_Users_Guide.pdf)) **An absolute min/max limit cannot express this rule.** [Inference]
- [Source] SpaceX also requires separation detection circuits to be functionally verified before and after dynamic tests. (same guide, section 6.1.2)
- [Source] NASA GEVS: the first comprehensive performance test "serves as a technical baseline against which the results of all later CPTs can be readily compared". Limited tests run before, during and after environments to show capability "has not been degraded". ([GSFC-STD-7000B, sections 2.3.2 and 2.3.3](https://standards.nasa.gov/sites/default/files/standards/GSFC/B/0/gsfc-std-7000b_signature_cycle_04_28_2021_fixed_links.pdf))
- [Source] ECSS: "A database of parameters shall be established for trend analysis" and trend analysis "shall be performed using test data acquired across test sequences". ([ECSS-E-ST-10-03C, 4.3.5](https://s3vi.ndc.nasa.gov/ssri-kb/static/resources/ECSS-E-ST-10-03C.pdf)) This is the 2012 issue; check for a later revision before quoting it in the product.
- [Source] NASA's small-satellite knowledge base advises functional testing before and after vibration and comparing the results to find damage. ([SSRI](https://s3vi.ndc.nasa.gov/ssri-kb/topics/43/))
- [Source] Epsilon3 lists "Anomaly & Trend Detection" only from its $200 tier. ([pricing](https://www.epsilon3.io/pricing))

**Not found.** A small-satellite case where a missed before/after shift was later proven to be the cause of an on-orbit failure.

**Minimal useful version**
- Give an input a stable measurement name, so the same quantity matches across procedures and versions.
- Tag each run with a phase: baseline, post-vibe, TVAC hot, TVAC cold, final.
- Show baseline value and percent change beside the entry field **during** the run, not only in a later chart.
- Optional rule: "fail if it moves more than X% from baseline", plus a softer "investigate" threshold.
- A per-unit table and plot across runs. Then across serial numbers of the same part.

## 3. Verification matrix fed by run results

**User and moment.** The systems engineer before a readiness review, answering "which requirements are still open?"

**Evidence**
- [Source] AST SpaceMobile's posting for an Epsilon3 developer covers dashboards for test coverage, requirements verification, non-conformances and test readiness. ([posting, closed](https://jobs.spacecapital.com/companies/ast-spacemobile/jobs/86027433-integration-test-systems-engineer-epsilon3-developer)) AST is far larger than our target.
- [Via search] Aerospacelab asks for experience mapping requirements to specifications and managing verification matrices. ([posting](https://www.aerospacelab.com/jobs/all-satellite-verification-validation-engineer-mission-leading-test-specifications-429)) Also larger (350+ staff).
- [Via search] AFRL's university satellite guide calls the requirements verification matrix the chief engineer's "primary tool". ([UNP guide](https://www.universitynanosat.org/downloads/resources/user-guides-and-technical-documents/unp-nanosatellite-user-guide.pdf))
- [Source, vendor story] The KSat team called its spreadsheet system "inherently fragile" and "an intimidating wall of text that team members actively avoided maintaining". ([ReqView](https://www.reqview.com/blog/ksat-story/))
- [Source] ECSS test review boards must address the item's compliance status against the relevant requirement. ([ECSS-E-ST-10-03C, 4.3.2.4](https://s3vi.ndc.nasa.gov/ssri-kb/static/resources/ECSS-E-ST-10-03C.pdf))
- [Source] Epsilon3 sells this: import requirements by CSV, and "as points pass, each requirement moves to verified". ([test management](https://www.epsilon3.io/test-management)) Requirements management starts in the $200 tier. ([pricing](https://www.epsilon3.io/pricing))

**Minimal useful version**
- CSV import: ID, text, method (test, analysis, inspection, demonstration), owner.
- Link requirements to steps or inputs by ID.
- A passing linked result proposes **"evidence ready"**. A named person closes it. A test having run is not proof that a requirement is met.
- A later failure, or an accepted deviation, flags the requirement again. History is kept.
- Analysis and inspection items accept an attached file.
- Export to CSV or Excel with links to the runs.
- Do not build requirement authoring. Teams that outgrow a spreadsheet have dedicated tools.

## 4. Hardware logs: connector mates, torque and fastener rework, operating hours

**User and moment.** The technician, at the instant of mating a connector or torquing a fastener. Later, the person writing the launch report.

**Evidence**
- [Source] SpaceX requires details of **all** fasteners reworked after environmental testing in the final verification report. Depending on the hole type this includes diameter, hole depth or grip length, protrusion, retention method, a close-up photo and a location picture. (Guide v11, section 6.7.11)
- [Source] "If more than twenty fasteners are reworked on a Payload" within the guide's limits, "a penalty vibe acceptance test will be required". Some fasteners are exempt, including access panels on fully containerised CubeSats. (Guide v11, section 5.2.1) **A live count against twenty is a small feature with an expensive consequence.** [Inference]
- [Source] Fasteners reworked after environmental testing, and fasteners attaching to SpaceX hardware, must be installed with "a calibrated torque tool" and the installation torque measured. (Guide v11, sections 5.2.1 and 5.2.2; all three: [guide](https://storage.googleapis.com/rideshare-static/Rideshare_Payload_Users_Guide.pdf))
- [Source] A NASA Goddard paper traces a Mars Exploration Rover test failure to "a connector that was recorded as mated, but was actually not connected". It blames failing to pause after each mate/demate and log it with QA verification. It says mate/demate and red/green tag logs "should be maintained on a real-time basis". ([SpaceOps 2018](https://ntrs.nasa.gov/api/citations/20180003229/downloads/20180003229.pdf))
- [Source] Startup job ads assign this work. Astranis: "Maintain paperwork - work instructions, connector mate logs, test logs". ([posting, closed](https://jobs.spacecapital.com/companies/astranis-2/jobs/30522646-assembly-integration-and-test-technician)) Varda: "Record torque values, serial numbers, lot numbers, and nonconformances as required." ([posting](https://www.dreamworkhq.com/job/d0a82353-a37e-48f6-a695-e14472b6790c)) Both are probably above 50 staff. [Inference]
- [Source] GEVS sets a guideline of 1,000 powered hours on flight electronics and 350 failure-free hours, to be tailored to the mission. (GSFC-STD-7000B, section 2.3.4) A CubeSat handbook tailors this down, using 200 hours minimum and a 500-hour goal in a worked example. ([GSFC-HDBK-8007](https://s3vi.ndc.nasa.gov/ssri-kb/static/resources/gsfc-hdbk-8007_mission_success_handbook_cubesat_missions.pdf))

**Minimal useful version**
- Three input types inside a step that also write to the unit's permanent log:
  - **Connector:** ID, mate or demate, second-person check. Shows cycle count against an optional limit, and what is currently mated.
  - **Torque:** fastener location, target range, measured value, wrench chosen from the equipment list, original or rework, photo.
  - **Power on / off:** adds to operating hours; optional reset of the failure-free clock on failure.
- Allow entries outside a run, because troubleshooting rarely follows a procedure. [Inference]
- Unit page: open mates, rework count, total hours. All of it flows into the data package.

## 5. Equipment registry with calibration blocking

**User and moment.** The test conductor at run start; the quality lead when an instrument comes back out of tolerance.

**Evidence**
- [Source] Measurement traceability (7.1.5.2) ranked third among cited AS91XX clauses in 2019 Americas audits. ([simpleQuE, from IAQG data](https://www.simpleque.com/as9100-standards-major-and-minor-nonconformances-for-2019/)) This covers all of aerospace, is seven years old, and many small startups are not certified.
- [Source] The GEVS EMI report contents include each instrument's serial number and calibration due date. (GSFC-STD-7000B, EMI test report section)
- [Source] First Resonance ION marks a tool Unavailable when its maintenance date passes, and a field can be limited to available tools. ([ION manual](https://manual.firstresonance.io/features/tools))

**Minimal useful version**
- A shared list: asset ID, model, serial, calibration due, certificate file.
- Pick from the list at run start. Snapshot the values into the run so later edits cannot change history.
- Expired items block the step or run start unless QA records a reason. Make this configurable, and allow "calibration not required".
- **Reverse lookup:** every run and value that used a given instrument since a date. This is the part a spreadsheet does badly. [Inference]

## 6. Import from Word and Excel

**User and moment.** The engineer trying the tool for the first time with an existing procedure.

**Evidence**
- [Source] Epsilon3 advertises importing Word, PDF and spreadsheets so teams can move their "entire library of existing procedures". ([changelog 71](https://www.epsilon3.io/behind-the-console/changelog-71-ai-powered-procedure-import-risks)) It is a $200-tier feature. ([pricing](https://www.epsilon3.io/pricing))
- [Source, vendor story] Phase Four built procedures across a PLM system, PowerPoint and Jira before ION, and reports saving 50% of the time to release them. ([case study](https://firstresonance.io/case-studies/supercharging-satellite-phasefour))
- Word and Excel as the normal starting point is covered in [03](03_landscape.md), section 5.

**Minimal useful version**
- Read .docx headings, numbered lists and **tables**, and .xlsx rows with column mapping. Feed the existing text-import preview.
- Detect "3.3 ± 0.1 V", "between", "min/max" by plain rules. Highlight every guess and every line that was not understood.
- Never drop text silently. Always create a draft, never a released version.
- Keep it working offline, with no AI service.

## 7. Dwell and elapsed-time timers

**User and moment.** The night-shift operator in a TVAC campaign.

**Evidence**
- [Source] EIRSAT-1's CubeSat team lengthened a dwell mid-test: "the dwell time for this and all future dwells was increased to three hours". They also relied on manually saved facility data, and called their three-week schedule optimistic. ([Aerospace, 2022](https://www.mdpi.com/2226-4310/9/2/99))
- [Source] GSFC-HDBK-8007 says CubeSat dwells should depend on temperature stabilisation and how long performance testing takes, not a fixed 24 hours. ([handbook](https://s3vi.ndc.nasa.gov/ssri-kb/static/resources/gsfc-hdbk-8007_mission_success_handbook_cubesat_missions.pdf))

**Minimal useful version**
- A step with a minimum duration. The server records start and stop, so a closed tablet does not lose it.
- The clock starts when the operator declares stability, or when a bound channel enters a band. It restarts or pauses if the channel leaves the band.
- Early sign-off needs a deviation. Changing the duration mid-run is a redline.

## 8. Computed fields

**User and moment.** The operator calculating efficiency or insertion loss on a phone and typing in the answer.

**Evidence**
- [Source] Epsilon3 has an `expression` content block with a pass/fail rule. ([API docs](https://docs.epsilon3.io/))
- [Inference] The practitioner evidence is thin. I rank it here because it removes a transcription error and because percent change (item 2) needs the same machinery.

**Minimal useful version**
- `+ - * /`, brackets, `min`, `max`, `abs`, `log10` over inputs in the same run. Units are a label. No scripting.
- Show the formula and inputs in the report. Recompute after a correction, and keep the old result.
- A missing input gives "not computed", never zero.

---

## Smaller additions worth considering

- **A SpaceX-rideshare starter pack.** [Inference] Example procedures for the before/after sine check, reworked fasteners, separation-switch verification and harness checks, each naming the guide section. The guide also asks for harness verification reports and launch-site electrical measurements on separation devices. Write our own wording, link to the guide, and state the version. The guide changes often.
- **A plain outgoing webhook.** See below.

## Recommended NOT to build

| Idea | Why not |
|---|---|
| Parts, inventory, BOM, purchasing | [Source] K2 Space technicians work "in the MES system" for scanning, material consumption and traceability ([posting](https://www.dreamworkhq.com/job/60f1514a-7836-40b9-889e-ded6dc6e520c)). AST keeps assembly in Tulip and test in Epsilon3, per a [search extract](https://jobs.spacecapital.com/companies/ast-spacemobile/jobs/86027433-integration-test-systems-engineer-epsilon3-developer). [Inference] It is a separate, large product; link to InvenTree instead. |
| AI-written procedures or AI sign-off help | [Inference] No practitioner asked for it in what I read. It adds a trust problem and may send controlled data to outside services. |
| On-orbit pass planning and commanding | [Via search] Vendor material says teams use spreadsheets and PDFs for passes ([Epsilon3](https://www.epsilon3.io/behind-the-console/satellite-operations-software-evaluation-checklist)). [Inference] Different users, different hours, and it leads to commanding, where a mistake can lose a satellite. Existing procedures already work as checklists on console. |
| A Slack app | I found no practitioner evidence. [Inference] One generic webhook (hold point waiting, anomaly opened, run closed) covers most of it. Send titles and links only, never values. |
| High-rate test data storage and plotting | Nominal, Sift and Synnax do this; see [03](03_landscape.md). Attach the file or link to it. |
| Requirement authoring and change control | Dedicated tools exist. Import by CSV. |
| Compliance claims (AS9100, contract-ready EIDP) | Contents vary by contract, and compliance depends on the team's own process. |

## Suggested order of work [Inference]

1. **Equipment registry (5) and computed fields (8).** Small, and items 2 and 4 rely on them.
2. **Baseline comparison (2)** and **hardware logs (4).** These create data that does not exist yet.
3. **Data package (1).** Start with runs, anomalies and equipment; logs join as they land.
4. **Verification matrix (3)**, then **timers (7)** and **Word/Excel import (6).** Move import earlier if first users stall on getting procedures in.

This differs from the value ranking because of dependencies.

## Confidence and limits

- **High** that these records are required or expected: I read the SpaceX, GEVS, ECSS, Aerospace and Goddard texts directly.
- **Medium** on the order. It would change with five real interviews.
- **Low to medium** on willingness to pay. The evidence is competitor tiers and vendor-published stories.
- **Segment mismatch.** Most job ads come from companies above 50 people. Proteus Space is the main exception, and I saw that ad only as a search extract.
- **Not read:** several SmallSat papers (the library blocked automated access), NASA lesson 1619 itself (cited through the Goddard paper), and the AFRL guide's full text.
- **Best next check:** ask two or three teams for a redacted copy of their last data package and their verification spreadsheet.
