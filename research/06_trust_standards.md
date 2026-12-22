# 06 — What "trustworthy" means for as-run records and approvals

*Research date: 2026-12-21. Question 6 of the research brief. Plain-English summary first, then the evidence.*

**How to read this file:** **[Fact]** means a source says it directly (linked). **[Inference]** is my reading or recommendation. **[Paywalled]** means I could not read the primary text and relied on reputable summaries.

---

## Summary (read this if nothing else)

1. **No single "aerospace e-records law" applies to a CubeSat team.** AS9100 (now being replaced by **IA9100:2026**, published 18 Dec 2026) is a voluntary quality-system certification. NASA rules bind NASA projects and their contractors. CubeSat teams answer mainly to their **launch integrator**. All of them ask for the same things, though, and auditors check the same things.
2. **What every source agrees on.** Each step must show **who** did it, **when**, **what was measured against which limit**, and **that it was finished as planned**. Any deviation has to be recorded with the person who authorised it. A finished record must not be quietly editable. IAQG's own clarification says AS9100 needs *evidence that every operation and inspection step was completed*, and that this evidence can be "stamps, electronic signatures, initials, or names" ([IAQG clarifications, Feb 2024](https://iaqg.org/wp-content/uploads/2023/04/9100-2016-Series-Clarification-Table-2024-02-12.pdf)).
3. **CubeSat-specific bar.** NASA's CubeSat 101 says test reports must include "a copy of the **signed, as-run test procedures**… along with pictures of the as-run test setup". For the Day-In-The-Life test it asks for "as-run procedures with **all steps time stamped**" ([CubeSat 101 §6.9](https://www.nasa.gov/wp-content/uploads/2017/03/nasa_csli_CubeSat_101_508.pdf)). That describes our core product almost exactly.
4. **Best model for e-signatures: FDA 21 CFR Part 11** (pharma, but widely copied). It requires one account per person with no sharing, and a signature that shows *printed name + date/time + meaning* ("performed", "verified", "approved"). The signature must be locked to the record it signs. A computer-generated audit trail must never hide earlier values. The FAA's aviation guidance ([AC 120-78B](https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC_120-78B_FAA_Web.pdf)) asks for nearly the same properties.
5. **Redlines are a known danger.** The NASA Systems Engineering Handbook says redlines need approval from the **responsible hardware manager and QA at a minimum**. It cites "improper use of procedure redlines" as a cause of the **NOAA N-Prime mishap**, where a satellite fell off its cart ([SP-2007-6105 Rev1 §6.5.2.2, p.157](https://soma.larc.nasa.gov/mmx/pdf_files/NASA-SP-2007-6105-Rev-1-Final-31Dec2007.pdf)). The tool should make redlines easy to record and hard to abuse.
6. **Tamper-evidence: keep it in proportion.** For v1: an append-only event log, server-side timestamps, a simple hash chain, and a SHA-256 fingerprint printed on every PDF. Later: a third-party RFC 3161 timestamp and WORM storage. Blockchain, per-user PKI smart cards and formal Part 11 validation are overkill for this audience.

---

## 1. AS9100D / IA9100 — what auditors look for

**Status.** [Fact] AS9100 Rev D (2016) is still the certifiable standard. On 18 Dec 2026 IAQG published its successor under a new name, **IA9100:2026** (sometimes informally called "Rev E"). It references ISO 9001:2026 but does not reproduce it, and IAQG expects to publish a transition plan in 2027 ([PR Newswire, 18 Dec 2026](https://www.prnewswire.co.uk/news-releases/iaqg-publishes-ia91002026-302972091.html); [NASA SMA status note](https://sma.nasa.gov/news/articles/newsitem/2024/04/17/status-of-the-development-of-ia9100-quality-management-systems-requirements-for-aviation-space-and-defense-organizations)). Existing Rev D certificates remain valid for now. [Inference] The clauses below are core QMS concepts and will almost certainly carry over. Re-check the clause numbers once IA9100 text is available.

**[Paywalled]** The AS9100D text is sold by [SAE](https://www.sae.org/standards/as9100d-quality-management-systems-requirements-aviation-space-defense-organizations). What follows comes from IAQG's free official clarification table (which quotes clause text), plus [Richard Randall's clause analysis](https://www.richardrandall.com/doku.php?id=articles%3Aas9100d_oe_requirements-2) and [AS9100 Store's summary](https://as9100store.com/as9100d-requirements/operation/).

| Clause | What it says (plain English) | What it means for our tool |
|---|---|---|
| **7.5 Documented information** | Controlled documents must be protected from "loss of integrity", and records kept as evidence must be "protected from unintended alterations" (7.5.3.1/7.5.3.2, quoted in [IAQG clarifications](https://iaqg.org/wp-content/uploads/2023/04/9100-2016-Series-Clarification-Table-2024-02-12.pdf)). IAQG ruled that **pencil is not acceptable** because it can be erased, and that changing records "without a record of who authorized the change" violates the standard. | Approved procedures and completed runs must be locked. Every edit is attributed and leaves the old value visible. This is the digital version of "no pencil, no white-out". |
| **8.5.1 Production/service provision** (items c, i, m, n) | Work must follow controlled instructions. Item **n**, per IAQG, "requires evidence that all production and inspection/verification operation steps have been completed as planned or otherwise documented and authorized. Examples of evidence can include stamps, electronic signatures, initials, or names." | **Every step needs a sign-off.** Skipped or changed steps need a recorded authorisation, which is a redline or deviation. |
| **8.5.1.3 Production process verification / FAI (AS9102)** | A representative first item has to prove that the process, documentation and tooling can produce conforming parts. IAQG notes that small-quantity "Space industry" organisations may use alternative process verification methods. | Later feature: tag a run as "first article" and link it to the procedure version it validated. |
| **8.5.2 Identification & traceability** | IAQG: 8.5.2 is about tracing the *product*. Traceability to the operator and inspector comes through 8.5.1n, which "typically includes identification of the operator performing the work and the inspector that buys-off the work". | Each run records which serial number or unit it was performed on. Each sign-off records the person. |
| **8.5.6 Control of changes** | The organisation must "retain documented information describing the results of the review of changes, the person(s) authorizing the change, and any necessary actions". | Redlines and new versions record the reason, the approver and the follow-up action. |
| **8.6 Release** | Kept records must include "evidence of conformity with the acceptance criteria" and "traceability to the person(s) authorizing the release" ([Randall](https://www.richardrandall.com/doku.php?id=articles%3Aas9100d_oe_requirements-2)). | Measured values are checked against limits. A final "run accepted / released" signature closes the run. |
| **8.7 Nonconforming outputs** | Records must describe the nonconformity, the actions taken, any concessions, and identify "the authority deciding the action". | Out-of-limit values must lead to a recorded disposition (retest, use-as-is with approval, open a discrepancy report), with a named decider. |
| **Record retention** | AS9100D sets **no fixed period**. The organisation decides, subject to customer and contract terms ([Randall on Annex A.6](https://www.richardrandall.com/doku.php?id=articles%3Aas9100d_oe_requirements-2)). [Fact] US federal contractors generally keep records 3 years after final payment ([FAR 4.703](https://www.acquisition.gov/far/4.703)). Primes often flow down longer periods. | Records are never auto-deleted. Exports must stay readable for 10+ years. |

**What an auditor actually does with an electronic as-run record.** [Fact] NASA Marshall's audit procedure tells auditors to "conduct a **line-by-line evaluation of the as-run test procedure** and compare with the test plan and appropriate specification". They verify calibrated test equipment, check that nonconformances are documented "prior to, during, and after testing", and confirm that records are "accurate and in sufficient detail". It describes an operator's or inspector's stamp or signature as "a **personal warranty** that work performed satisfies the literal requirements of the work documents" ([MSFC MPR 5330.2 F-4, §2.1 and App. G.1.4](https://dml.msfc.nasa.gov/documents/20124//34213//MPR-5330.2.pdf)).

[Inference] In plain English, an auditor will:
- pick a finished run;
- check that it was run against the **approved version** of the procedure;
- check that every step has a name and time, every measurement is within limits or has a documented disposition, and every redline has an approver;
- check that test equipment IDs and calibration dates were recorded;
- then try to find a way someone could have changed it afterwards without leaving a trace.

---

## 2. NASA practice

**NPR 8735.2C (Hardware Quality Assurance, 2021–2030).** [Fact] Chapter 4 ([nodis](https://nodis3.gsfc.nasa.gov/displayDir.cfm?Internal_ID=N_PR_8735_002C_&page_name=Chapter4)) requires:
- QA records to be preserved with traceability to "the personnel who performed the function", "the date the assurance work was performed", the results, item identifiers and related paper and electronic records (4.4.1.c);
- production instructions to include step sequence, acceptance criteria, and first- and second-party "**hold and inspection points**" (4.4.1.h);
- engineering changes ("red lines") to flow down effectively (4.4.1.j);
- any worker to be able to **stop work** for threats to people or hardware (4.4.1.o).

For I&T, QA surveillance plans list mandatory inspection points (MIPs) that need **QA sign-off before the next step** (4.6.1.c). The acceptance data package includes records of departures (deviations and waivers), nonconformances, and "photographs of subassemblies before they can no longer be inspected" (4.5.2.a). A **GMIP** (Government Mandatory Inspection Point) is a point where a government inspector must finish surveillance before work continues. GMIPs "are not substitutes for first-party inspections" ([NPR 8735.2C](https://nodis3.gsfc.nasa.gov/displayDir.cfm?t=NPR&c=8735&s=2C)). [Inference] In product terms, this is a **"hold point" step type** that blocks progress until a specific role signs.

**NASA Systems Engineering Handbook (SP-2016-6105 Rev2).** [Fact] Table 5.3-1 (p.94) lists what verification procedures and reports should contain. Procedures need step sequences, "values with tolerances for acceptance or rejection", measuring equipment "specifying range, accuracy, and type", "provision for recording equipment calibration or software version data", hazards and safety precautions, and instructions for nonconformances. Reports need deviations and discrepancies, nonconformance summaries with dispositions, a "**copy of the as-run procedure (may include redlines)**", and "authentication of test results and authorization of acceptability". When a discrepancy is seen, "verification activities should stop and a discrepancy report should be generated" (§5.3.1.2.2) ([handbook PDF](https://www.nasa.gov/wp-content/uploads/2018/09/nasa_systems_engineering_handbook_0.pdf)).

**GSFC-STD-7000B (GEVS).** [Fact] §2.1.1.4 says test procedures should contain "instrumentation monitoring, facility control sequences, test article functions, test parameters, pass/fail criteria, quality control checkpoints, data collection and reporting requirements", plus safety and contamination provisions. §2.1.1.5 says "as-run verification procedures and all test and analysis data should be retained for review". The sample Verification Test Report (Fig. 2.1-2) logs dates and times (times are required for thermal tests), "deviations from the planned procedure" (with an explicit "state if there were no deviations"), and malfunction report numbers. It is signed by **QA and the person responsible for the test**. GEVS also says EMI reports should include "as run" procedures "showing all red-lines" plus test setup photographs ([GEVS 7000B](https://standards.nasa.gov/sites/default/files/standards/GSFC/B/0/gsfc-std-7000b_signature_cycle_04_28_2021_fixed_links.pdf)).

**Center work-authorization systems.**
- [Fact] Goddard mandates the **Work Order Authorization (WOA, GSFC Form 4-30)** for hardware processing under GPR 5330.1 ([GlobalSpec listing; GPR text is internal](https://standards.globalspec.com/std/1036343/NASA%20GPR%205330.1%20REV%20F)).
- At KSC, **Work Authorization Documents (WADs)** run in paper, Solumina or Maximo. Each change repeats the full engineering/safety/QA buy-off, and "context from alterations often gets lost" (secondary source: [CMU student field study](https://www.melodieyashar.com/nasa-work-auth)).
- Shuttle-era KSC split *requirements* (**OMRSD**) from *instructions* (**OMI**). Deviations affecting critical items needed design-center approval ([Rogers Commission vol. 6 ch. 9](https://www.nasa.gov/history/rogersrep/v6ch9.htm)).
- [Inference] The lesson: keep "what must be verified" separate from "how we do it", and make a redline's context travel with it into the next version. The CMU study names that as the pain point.

**Workmanship (NASA-STD-8739.x).** [Fact] NASA-STD-8739.6 sets training and quality requirements for soldering, cabling and similar workmanship. Search excerpts state that workmanship operators "shall not inspect their own work" ([NTRS 8739.6B](https://ntrs.nasa.gov/api/citations/20210010458/downloads/NASA-STD-8739.6B-signed.pdf); verify against the current revision). [Inference] This supports enforcing **"performer ≠ verifier"** on QA/inspection sign-offs.

**CubeSat-specific (what PULSE-A will actually be held to).**
- [Fact] NASA CubeSat 101 ([PDF](https://www.nasa.gov/wp-content/uploads/2017/03/nasa_csli_CubeSat_101_508.pdf)):
  - "KEEP EXCELLENT RECORDS OF EVERYTHING YOU DO… in the form of photographic evidence" (Ch. 2);
  - test reports must state which requirement each test verifies and include **signed as-run procedures with setup photos**;
  - DITL reports need **all steps time-stamped**;
  - procedures "must be approved by the mission integrator prior to testing";
  - on an anomaly, "stop the test, notify the mission integrator immediately";
  - changing flight code after DITL invalidates the test (§6.9).
- [Fact] **LSP-REQ-317.01** (Rev B) sets dispenser and CubeSat requirements. LSP verifies the ICD requirements before signing the Certification of Flight Readiness ([LSP-REQ-317.01](https://www.nasa.gov/wp-content/uploads/2018/01/627972main_lsp-req-317_01a.pdf?emrc=4e0f87)). Deviations go through a formal waiver process whose ground rule is "no increase above baseline risk for the primary mission" ([LSP waiver process](https://soma.larc.nasa.gov/SIMPLEx/pdf_files/Dispenser_and_CubeSat_Program_Level_Requirements_Violation_and_Waiver_Process.pdf)).
- [Fact] The **SpaceX Rideshare Payload User's Guide** requires customer test reports for "Required" tests and a signed risk-acceptance letter if "Advised" tests are skipped. It also requires use of SpaceX's environmental verification report template and measured mass properties ([guide](https://storage.googleapis.com/rideshare-static/Rideshare_Payload_Users_Guide.pdf); check the Customer Portal for the current version). [Inference] Exolaunch, Maverick and other integrators publish similar ICDs. Our PDF export must be clean enough to attach to their templates. We do not need to reproduce their templates.

**ESA/ECSS (for completeness).** [Fact] ECSS-E-ST-10-03C defines the Test Procedure (TPRO) document. Its test report contains "the test results including the **as-run test procedures**" and deviations ([ECSS-E-ST-10-03C](https://everyspec.com/ESA/download.php?spec=ECSS-E-ST-10-03C.048162.pdf)).

---

## 3. Electronic records and signatures

**FDA 21 CFR Part 11** (pharma/medical; the clearest written rulebook):
- §11.10(e) "secure, computer-generated, time-stamped audit trails" of create/modify/delete actions. "Record changes shall not obscure previously recorded information." The audit trail is kept as long as the record ([11.10](https://www.law.cornell.edu/cfr/text/21/11.10)).
- §11.10(d) and (g): access limited to authorised people, with authority checks on who may sign. §11.10(f): "operational system checks to enforce permitted sequencing of steps".
- §11.50: every signed record shows the signer's **printed name**, the **date and time**, and the **meaning** of the signature ("review, approval, responsibility, or authorship"). These must appear on any printout ([11.50](https://www.law.cornell.edu/cfr/text/21/11.50)).
- §11.70: signatures must be **linked** to their records so they "cannot be excised, copied" or moved ([11.70](https://www.law.cornell.edu/cfr/text/21/11.70)).
- §11.100(a): each e-signature is "unique to one individual and shall not be reused by, or reassigned" ([11.100](https://www.law.cornell.edu/cfr/text/21/11.100)).
- §11.200: two components (e.g. ID + password) for the first signing in a session, and at least one component for later signings in the same session ([11.200](https://www.law.cornell.edu/cfr/text/21/11.200)).
- FDA's [Data Integrity Q&A (Dec 2018)](https://www.fda.gov/media/119267/download): **shared logins are unacceptable** ("a unique individual cannot be identified"). Writing data on scrap paper and transcribing it later is unacceptable. A system that "automatically save[s] after each entry" is the electronic version of contemporaneous ink.

**EU GMP Annex 11** ([2011 text, still in force](https://health.ec.europa.eu/system/files/2016-11/annex11_01-2011_en_0.pdf)):
- §9: a risk-based audit trail, with **the reason documented** for changes or deletions of relevant data;
- §14: e-signatures permanently linked to the record, with time and date.
- [Fact] A 2025 draft revision adds mandatory who/what/when/**why** audit trails, MFA for remote access and a ban on shared accounts. It was still in draft as of late 2026 ([EC consultation page](https://health.ec.europa.eu/consultations/stakeholders-consultation-eudralex-volume-4-good-manufacturing-practice-guidelines-chapter-4-annex_en)).

**ALCOA+** ([PIC/S PI 041-1, 2021](https://picscheme.org/docview/4234); [FDA Q&A](https://www.fda.gov/media/119267/download)). Each principle, translated for a procedure tool:

| Principle | Meaning in our tool |
|---|---|
| **A**ttributable | Every entry is tied to one named, logged-in person. |
| **L**egible | Readable on screen and in the PDF, forever. |
| **C**ontemporaneous | Recorded when it happened, with a real timestamp. |
| **O**riginal | The first capture is kept, e.g. the original photo and not just a thumbnail. |
| **A**ccurate | Limits are checked automatically and units are explicit. |
| **C**omplete | Nothing is deleted, and failed or aborted attempts are kept. |
| **C**onsistent | Events are in time order and versions are clear. |
| **E**nduring | Survives server loss, with exportable archives. |
| **A**vailable | Retrievable for an audit years later. |

**Does aerospace have an equivalent?**
- [Fact] For FAA-regulated maintenance and operations, **AC 120-78B** (Dec 2024) describes acceptable e-signatures: unique to the signer, **scope** (it clearly shows what is attested, and the signer can review before signing), **non-repudiation**, and traceability to the individual ([AC 120-78B](https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC_120-78B_FAA_Web.pdf)). It is guidance, not a mandate, and is aimed at Flight Standards (not manufacturing).
- AS9100 does not prescribe Part 11. IAQG simply accepts "electronic signatures" as evidence ([IAQG](https://iaqg.org/wp-content/uploads/2023/04/9100-2016-Series-Clarification-Table-2024-02-12.pdf)).
- [Inference] Defense primes and DCMA quality reps commonly expect Part 11-like controls (stamp control, no shared accounts, audit trails) through supplier quality clauses. I found no single public aerospace e-records regulation. Part 11 + ALCOA+ is the de facto checklist, and building to it is the safest marketing claim: "designed around Part 11 / ALCOA+ principles". Do **not** claim "Part 11 compliant", because compliance also requires the *user's* validation and procedures.

---

## 4. Tamper-evidence: what's proportionate

The goal is *tamper-evident*, not *tamper-proof*. If someone with server access changes history, it should be detectable.

| Technique | What it is | Verdict for a student/startup tool |
|---|---|---|
| **Append-only event log** | Every action (step signed, value entered, redline proposed) is a new row. Nothing is updated or deleted, and the database user the app runs as has no UPDATE/DELETE rights on that table. | **v1 must-have.** Cheap. Meets Part 11 §11.10(e) "do not obscure" and ALCOA "complete". |
| **Server-side timestamps** | The server stamps the time an event is received. | **v1.** For offline work, record *both* device time and server receipt time, and flag large gaps. [Inference: this reconciles "contemporaneous" with bad lab Wi-Fi.] |
| **Hash chain** | Each event stores a SHA-256 hash of its content plus the previous event's hash. Altering any past event breaks every later hash. Certificate Transparency logs use the same idea at internet scale ([RFC 6962](https://www.rfc-editor.org/rfc/rfc6962)). | **v1 (per run).** A few dozen lines of code. A "verify integrity" button re-checks the chain. |
| **Fingerprint on the PDF** | The final run's hash is printed on every page of the as-run PDF and stored separately. | **v1.** Anyone can later prove a PDF matches the database. |
| **RFC 3161 trusted timestamp** | A third-party Time Stamping Authority signs "this hash existed at time T" ([RFC 3161](https://www.rfc-editor.org/rfc/rfc3161)). Free public TSAs exist. | **Later (v1.x).** Timestamp the hash when a run is closed and when a version is approved. Low cost, high credibility with auditors. |
| **Digital signatures on the PDF (PAdES)** | The server signs exported PDFs with an organisation certificate, so Adobe shows "signed, unmodified". | **Later.** Useful once teams send reports to integrators. |
| **WORM storage** | Write-once object storage, e.g. [S3 Object Lock in compliance mode](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html). | **Later, optional.** Good for archived PDFs and exports. Self-hosters may not have it. |
| **Per-user PKI / smart cards, HSMs, blockchain anchoring, formal IQ/OQ/PQ validation** | Heavy pharma/defense machinery. | **Overkill** for CubeSat teams. Revisit only if a regulated customer pays for it. |

---

## 5. Redline practice

**Who may redline and who approves.**
- [Fact] NASA SE Handbook: "All redlines require the approval of the responsible hardware manager and quality assurance manager at a minimum. These managers will determine whether redlines are to be incorporated into the plan or procedure… each project must have a controlled procedure for redlines that specifies redline procedures and approvals" ([SP-2007-6105 Rev1 §6.5.2.2](https://soma.larc.nasa.gov/mmx/pdf_files/NASA-SP-2007-6105-Rev-1-Final-31Dec2007.pdf)).
- [Fact] A real flight-program example (Gravity Probe B, procedure P1036, 2003):
  - redline authority is given "solely to the [Test Director] or his designate and shall be approved by the QA Representative";
  - the hardware manager must also approve if mission functionality may be affected;
  - in hazardous sections, "out-of-sequence work or redlines shall be approved by NASA Safety prior to their performance";
  - each step records "Completed by" and "Witnessed by", and each section ends with a QA initial ([GP-B P1036](https://einstein.stanford.edu/content/tech_docs/pdocs/system/P1036B.pdf)).
- [Fact] NASA's Software Engineering Handbook recommends allowing redlines during execution so that minor changes don't need a configuration-management cycle. The redlines become part of the official record, initialled by assurance ([SWE-114](https://swehb.nasa.gov/pages/viewpage.action?pageId=16449688)).

**Classification.** [Fact] GP-B used three tiers:
1. minimal effect: documented in the procedure, which includes redlines;
2. affects the procedure but not flight hardware: logged, with resolution approved by QA;
3. affects flight hardware fit or function: formal Discrepancy Report.

[Inference] Industry commonly speaks of **editorial/minor redlines** (typos, clarifications, step order that doesn't matter) versus **technical/major redlines** (changed values, limits, configuration or hazards). The second kind needs more approvers, and hazardous steps may need safety sign-off. "Blackline" is commonly used for the clean, incorporated next revision. I found no public NASA-wide standard fixing these terms. Treat them as configurable labels.

**The failure mode to design against.** [Fact] In the NOAA N-Prime mishap the satellite was operated with "a heavily redlined procedure that required considerable 'jumping' from step to step", and investigators found "routine misuse of procedure redlines" ([SE Handbook Rev1, p.157](https://soma.larc.nasa.gov/mmx/pdf_files/NASA-SP-2007-6105-Rev-1-Final-31Dec2007.pdf)). [Inference] Product implications:
- show a redline count per run;
- warn when a procedure has accumulated many unincorporated redlines;
- make "fold redlines into the next version" a first-class workflow, with each redline marked accepted, rejected or deferred and linked to the version that absorbed it.

---

## 6. Concrete checklists (mapped to sources)

### "An as-run record from our tool should contain…"

| # | Item | Motivating source(s) | v1? |
|---|---|---|---|
| R1 | Procedure ID, **exact approved version**, and who approved it and when | AS9100 8.5.1/7.5; MPR 5330.2 G.1.4.2 | **Must** |
| R2 | Unit/serial number or configuration under test, and test article identification | AS9100 8.5.2; NPR 8735.2C 4.4.1.c(4); SE HB Table 5.3-1 | **Must** |
| R3 | Run start/end times, and a **timestamp on every step** | CubeSat 101 §6.9 (DITL); GEVS Fig 2.1-2; Part 11 §11.10(e) | **Must** |
| R4 | Per step: performer's printed name, time, and meaning ("performed", "verified/witnessed", "QA accepted") | AS9100 8.5.1n (IAQG); Part 11 §11.50; GP-B P1036 | **Must** |
| R5 | Measured values with units, the limits in force, and an automatic pass/fail | AS9100 8.6; SE HB Table 5.3-1; GEVS 2.1.1.4 | **Must** |
| R6 | For any out-of-limit value or anomaly: what happened, the disposition, and the named decider (or a link to a discrepancy report) | AS9100 8.7; SE HB §5.3.1.2.2; CubeSat 101 §6.9 | **Must** |
| R7 | Every redline: original text, new text, reason, who proposed it, who approved it, when | AS9100 8.5.6; SE HB §6.5.2.2; GEVS EMI "red-lines" | **Must** |
| R8 | Photos and attachments as originals, with uploader and time | CubeSat 101 Ch. 2 and §6.9; NPR 8735.2C 4.5.2.a; ALCOA "original" | **Must** |
| R9 | Complete audit trail, including corrections where the old value stays visible, and aborted or repeated steps | Part 11 §11.10(e); FDA DI Q&A; IAQG "no pencil" | **Must** |
| R10 | Final acceptance/release signature, plus an explicit "no deviations" statement if none occurred | AS9100 8.6; GEVS Fig 2.1-2; SE HB "authorization of acceptability" | **Must** |
| R11 | PDF export with names, times and meanings visible, plus an integrity hash | Part 11 §11.50(b); CubeSat 101 "signed as-run procedures" | **Must** |
| R12 | Test equipment used: ID, calibration due date, software/firmware versions | SE HB Table 5.3-1; MPR 5330.2 G.1.4.3; CubeSat 101 (no code change after DITL) | Should (simple fields in v1) |
| R13 | Requirement IDs that each step or run verifies | CubeSat 101 §6.9; GEVS verification matrix | Later |
| R14 | Live telemetry values pulled automatically, with their source | GEVS "instrumentation monitoring" | Later (COSMOS) |
| R15 | Third-party timestamp (RFC 3161) and signed PDF | RFC 3161; AC 120-78B non-repudiation | Later |

### "An approval workflow should enforce…"

| # | Rule | Source(s) | v1? |
|---|---|---|---|
| A1 | **One account per person**, no shared logins (read-only kiosk view is OK) | Part 11 §11.100; FDA DI Q&A Q5; Annex 11 draft | **Must** |
| A2 | Re-enter a credential (password/PIN) to sign approvals and QA buy-offs | Part 11 §11.200; AC 120-78B | **Must** for approvals; optional per step |
| A3 | Roles: author, approver(s), test conductor, operator, QA. Only authorised roles can sign certain steps | Part 11 §11.10(g); NPR 8735.2C 4.6.1.c | **Must** |
| A4 | A procedure can only be run once it is **approved**. Released versions are frozen, and changes create a new version | AS9100 7.5/8.5.6; CubeSat 101 "approved prior to testing" | **Must** |
| A5 | **Hold points**: a step that blocks progress until a named role (QA, safety, customer) signs | NPR 8735.2C 4.4.1.h, 4.6.1.c (MIPs/GMIPs) | **Must** |
| A6 | Performer cannot verify their own step where a step requires independent verification | NASA-STD-8739.6 (operators don't inspect own work); GP-B "Completed by"/"Witnessed by" | **Must** (configurable) |
| A7 | Redlines during a run need test conductor + QA approval before the redlined step is executed. Technical redlines on hazardous steps need extra approval (e.g. safety) | SE HB §6.5.2.2; GP-B P1036 C.2 | **Must** (2-person rule); safety tier later |
| A8 | Out-of-limit values cannot be silently passed. They require a disposition | AS9100 8.7; SE HB §5.3.1.2.2 | **Must** |
| A9 | Step sequencing enforced where required, with out-of-sequence work recorded and authorised | Part 11 §11.10(f); GP-B "worked in sequence" | Should |
| A10 | Redline-incorporation workflow: every redline gets accepted, rejected or deferred into version N+1, with approvers | SE HB §6.5.2.2; NOAA N-Prime lessons | v1 basic, richer later |
| A11 | Signer sees exactly what they are signing before signing | AC 120-78B "scope" | **Must** |
| A12 | Formal waiver/deviation and discrepancy-report objects with their own approval chain | LSP waiver process; NPR 8735.2C 4.5.2 | Later |
| A13 | MFA / SSO login | Annex 11 draft; general security | Later (cheap if the auth provider supports it) |

---

## Caveats and gaps

- AS9100D and IA9100:2026 texts are paywalled. Clause wording above comes from the IAQG clarification table and reputable summaries. Re-verify once someone buys IA9100.
- I found no single public NASA-wide standard defining "red-line vs black-line" or "major vs minor" redline classes. The terms vary by center and contractor. GP-B and the SE Handbook are the best public examples.
- NASA I&T work-order documents (GSFC WOA procedures, KSC WAD procedures) are mostly internal, so this file relies on public directives and secondary accounts.
- Launch-provider documentation requirements are mission-specific. PULSE-A should get its integrator's actual deliverables list and test-report template early. That will be the real acceptance bar for our PDF export.
