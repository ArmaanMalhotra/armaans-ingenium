# 03: Landscape of Procedure Authoring and Execution Tools

*Researched 2026-12-21. Tags used below: **[Fact]** is stated by the cited source. **[Vendor claim]** is marketing that hasn't been independently checked. **[Inference]** is our own reading. Where third-party price sites disagree, we give the range and say the figure is unverified.*

## Summary

- **No open-source, browser-based tool for procedure authoring and live execution has been maintained and adopted at scale. JPL's Ingenium (now public as Open Ingenium) is the nearest thing.** NASA's PRIDE and the ESA-side IPV+ / MOIS are commercial. The open-source agency tools (Open MCT, PLEXIL, Yamcs, SPELL, pluto-ecss) each cover one piece: telemetry display, an automation language, mission control, or a scripting language. None of them gives a test team "write a procedure, run it with sign-offs, redline it, and print the as-run record".
- **The NASA and ESA tools all landed on the same design.** There is one structured procedure format, kept separate from how it's displayed. Every step has a type (manual, command, verify-telemetry, wait, record a value). Execution can be manual or automated, called "adjustable autonomy". Several operators can work one run at the same time. All of that has decades of operational use behind it, so a v1 built this way is following proven practice rather than taking a risk.
- **Commercial "connected work instruction" and MES tools** (ION, Tulip, Dozuki, Process Street) cost roughly **$12 to $250 per seat or per screen per month**, usually with 5 to 50 seat minimums and annual contracts. Most no longer publish prices. They are aimed at production lines, not one-off test campaigns. Most do approvals and sign-offs reasonably well. They are weak on redlines-during-run, engineering limits checks, and links to telemetry and commanding.
- **Telemetry and test-data startups** (Nominal, Sift, Synnax) are neighbours and possible integrations, not competitors. They run automated test sequences or review data. None of them produces a step-level procedure record signed off by humans.
- **Generic tools** (Word, Excel, Confluence, Notion, Google Sheets) are what most small teams actually use. The pains people report are consistent: version drift, lost or illegible paper logs, no enforced sign-off order, no tamper-evident audit trail, and redlines that never make it into the next version.

---

## 1. NASA tools

### PRIDE (Procedure Integrated Development Environment): TRACLabs for NASA JSC
- **What it is [Fact]:** A suite with four parts: Author (drag-and-drop editor), Automate (executor), Monitor, and **PRIDE View**, a browser-based step-by-step operator view. All four share one XML **Procedure Representation Language (PRL)**, which was derived from the ISS iPV format. The step palette includes *Command, Verify, Wait, Condition, GoTo, Record, Warnings, Figures*. Users drag telemetry and command items from a database straight into steps. Telemetry is shown inline beside the procedure. Steps are checked off by a human or by automation, and "multiple operators can collaborate on one procedure at once" ([TRACLabs PRIDE page](https://traclabs.com/projects/pride/)).
- **Who uses it [Fact/Vendor claim]:** Built under NASA SBIRs from 2008. It was used to write more than 100 ISS medical procedures and to prototype Orion procedures. Sierra Nevada Corp. also uses it. An oil-field services company licensed it for **$3.3M**, with about 3,000 users and 7,000 procedures, and more than 2 million completed runs by 2020 ([NASA SBIR success story](https://ntrs.nasa.gov/api/citations/20205007531/downloads/19-007_TRACLabs_SuccessStory_91020.pdf); [Business Wire 2014](https://www.businesswire.com/news/home/20140506006583/en/PRIDE-Suite-from-TRACLabs-Inc.-Developed-for-NASA-Used-on-International-Space-Station)).
- **Licence:** Commercial and proprietary. Prices are by consultation.
- **What to borrow:** The typed step palette. The "drag a telemetry point in and it becomes a Verify step" interaction. Adjustable autonomy controls at the top of the run view. TRACLabs' framing is also worth noting: "like giving someone Microsoft Word and they can use it however they want", meaning the tool should be domain-agnostic.

### WebPD, Orion eProc, PRL and the Procedure Authoring Tool (JSC ER6)
- **[Fact]** A 2016 JSC talk traces how procedures evolved: paper for Apollo and Shuttle, PDF on early ISS, **IPV/XML** on current ISS ("no automation or computer oversight"), then **Orion's enhanced XML (PRL)** with computer oversight and automation. It sets out requirements to automate commands, telemetry and safety conditions "without losing human readability" and to "interleave human actions with automated scripts". The authoring tool was rebuilt on HTML5 with drag-and-drop. Its viewers include **Orion eProc** (edge-key, keyboard-less cockpit display), **WebPD** (focused on caution-and-warning integration), and AR/Google Glass prototypes ([Wang, NASA JSC, AIAA Space 2016](https://ntrs.nasa.gov/api/citations/20160011222/downloads/20160011222.pdf)).
- **[Fact]** WebPD is an HTML5 browser app. It was used in the AMO EXPRESS experiment to activate and deactivate an ISS EXPRESS rack. Procedure status was downlinked at 1 Hz, and a "focus bar" followed the step currently being performed ([AMO EXPRESS, NTRS](https://ntrs.nasa.gov/citations/20150021418)).
- **Licence:** Internal NASA software. It is not in the public catalog as open source, as far as we found.
- **What to borrow:** One source format rendered to many viewers ("capture rich procedure content once and use it everywhere"). A focus bar showing the current step. A clear separation between the procedure format and the execution engine.

### International Procedure Viewer (iPV) and IPV+ (Skytek)
- **[Fact]** ISS Operations Data File procedures are written in a Procedure Authoring Tool and stored as XML. The iPV is the web-based client/server viewer crews use on board, and it can also show PDF ([ResearchGate: Authoring and Viewing of Electronic ISS Crew Procedures](https://www.researchgate.net/publication/252940571_Authoring_and_Viewing_of_Electronic_ISS_Crew_Procedures); [ODF paper, Acta Astronautica](https://www.sciencedirect.com/science/article/abs/pii/S0094576517300279)).
- **[Vendor claim]** Skytek (Ireland) now sells **IPV+**, a web-based SaaS. It advertises version control, collaborative authoring and review workflows, a validation engine, and telemetry and telecommand integration. Skytek says it is used by ESA, NASA, CSA and JAXA ([Skytek IPV+](https://www.skytek.pl/space/ipv/)). It is commercial, and prices are not public.

### Playbook (NASA Ames)
- **[Fact]** A crew planning and execution tool. Timeline activities link to procedures, it tracks activity status, and procedures can embed video and audio. It flew as an ISS tech demo in 2015 (CAST). OPTIMIS Viewer is the operational ISS timeline tool, and Playbook is used mostly in analogs ([Ames HCI Playbook](https://hci.arc.nasa.gov/work/playbook.html); [NTRS 2019](https://ntrs.nasa.gov/citations/20190018055); [Karasinski 2022, NTRS](https://ntrs.nasa.gov/api/citations/20220005614/downloads/2022_Karasinski_SpaceCHI.pdf)).
- **What to borrow:** Linking procedures to a schedule or campaign plan, which is a "later" feature for us. Rich media inside steps.
- We could not verify that tools called "Score" or "ProcTool" exist publicly as procedure tools.

### PLEXIL (NASA Ames/JPL): open source
- **[Fact]** A synchronous language plus executive for commanding and monitoring autonomous systems. It ships with plan viewers, a static checker and simulators. ISS operations automation was modelled in PLEXIL, in simulation only ([PLEXIL docs](https://plexil-group.github.io/plexil_docs/); [PLEXIL manual, NTRS](https://ntrs.nasa.gov/archive/nasa/casi.ntrs.nasa.gov/20190025961.pdf)). The source is on GitHub ([plexil-group/plexil](https://github.com/plexil-group/plexil)). PLEXIL-V uses the NASA Open Source Agreement ([nasa/PLEXIL-V](https://github.com/nasa/PLEXIL-V)). We did not confirm the core licence; check the repository.
- **[Inference]** Too heavy and too developer-oriented for a v1. Its node and condition semantics (start, end, skip and invariant conditions) are a useful reference if we add automated steps later.

### Open MCT (NASA Ames): Apache-2.0
- **[Fact]** A web-based mission-control display framework under Apache-2.0. It is extended through plugins (`openmct.install()`) and takes historical and real-time telemetry adapters ([GitHub nasa/openmct](https://github.com/nasa/openmct); [plugins](https://nasa.github.io/openmct/plugins/); [NASA Software Catalog ARC-15256-1D](https://software.nasa.gov/software/ARC-15256-1D)). JPL's AMMOS released AMPCS and Open MCT for MCWS as open source, and they are used through ATLO ([Choi, SpaceOps 2023](https://publications.spaceops.org/2023/download_by_id.php?id=0352)).
- **Relevance [Inference]:** The licence is compatible with Apache-2.0 or MIT. It's a strong candidate for the "live telemetry inside a step" feature later on: embed an Open MCT plot or a value widget next to a Verify step. It is not needed for v1.

---

## 2. JPL Ingenium (papers and talks only)

- **[Fact]** IEEE Aerospace Conference 2023: *"Enabling standardized, efficient system level test campaigns via the Ingenium electronic procedure system"*. Ingenium was built at JPL to standardise system-level test. Test engineers write procedures that run on venues from simulators to flight vehicles. It talks directly to the ground system, runs in manual or fully automatic modes, and links to spacecraft dictionaries and V&V artifacts. **It handled most system-level testing on Psyche and Europa Clipper** ([IEEE Xplore 10115555](https://ieeexplore.ieee.org/document/10115555/); [proceedings TOC](https://www.proceedings.com/content/069/069072webtoc.pdf)).
- **[Fact]** The Open Ingenium site describes a "multi-mission, executable electronic procedure system" that "looks and feels like paper procedure". It lists drag-and-drop, copy-paste and search-and-replace; command and telemetry dictionary integration; automation without writing code; and **"enforcement of procedure policy for tactical change management (redlines and bluelines)"** ([openingenium.github.io](https://openingenium.github.io/)).
- **[Fact]** The public repositories show a microservice design: a Vue 2 UI, a core REST server, a Python/Tornado execution server (step types such as CMD, MANUAL_INPUT, VERIFY_EHA, BUS_1553), an ArangoDB graph archive of versioned procedures and executions, and a Puppeteer report server for **as-run PDFs, HTML diff reports and Excel exports** ([GitHub OpenIngenium](https://github.com/OpenIngenium/ui); [report_server](https://github.com/OpenIngenium/report_server); [archive](https://github.com/OpenIngenium/archive)). Code-level analysis is in a separate report.
- **[Fact — corrected from the Ingenium user guide]** Ingenium's docs define **redlines** as "a permanent change to the procedure that should be reflected in the configuration controlled version" and **bluelines** as "a change to the procedure because of the specific circumstances of the test. Will not be reflected in the configuration controlled version"; the two are functionally identical in the software ([executing_a_procedure.md](https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/documentation/user_guide/executing_a_procedure.md)). See `01_open_ingenium.md`. Ingenium is the only system in this survey that is (a) open source, (b) proven on flagship missions, and (c) aimed at I&T rather than flight operations, which makes it the closest match to our goal.

---

## 3. ESA, DLR and other agency systems

### MOIS (RHEA, now Starion Group)
- **[Fact]** The Manufacturing and Operations Information System is an integrated toolset for preparing and running missions, and is independent of any one mission control system. **Writer** edits procedures as linear steps or as a flowchart. **Executor** runs procedures in Java. A Function Editor holds reusable functions. It "is the standard tool at ESOC for the preparation and maintenance of Flight Operations Plans" and can export PLUTO for ESA's MATIS automation ([AIAA 2012](https://arc.aiaa.org/doi/pdf/10.2514/6.2012-1293551); [AIAA 2014, MOIS/PLUTO automation chain](https://arc.aiaa.org/doi/pdf/10.2514/6.2014-1833)). The 2024 MOIS-NG added synchronised script and flowchart views. ASTRAL-Prepare is described as its successor.
- **[Fact]** RHEA offered a free **MOIS Student Edition** to *European* educational establishments ([AIAA 2012, MOIS Student Edition and the Flying Laptop](https://arc.aiaa.org/doi/pdfplus/10.2514/6.2012-1295921)). **[Inference]** A US university team probably doesn't qualify. The 2012 terms may also have changed.
- **Licence:** Commercial.
- **What to borrow:** Synchronised list and flowchart views of the same procedure. Keeping the procedure format independent of the ground system.

### ESA SCOS-2000, MATIS and EGS-CC
- **[Fact]** SCOS-2000 is ESOC's mission control system. MATIS runs PLUTO procedures through a service framework. ESOC's next mission control system is based on **EGS-CC**, which enters operations in 2026, and SCOS end of life is no earlier than 2033 ([SpaceOps 2025, Towards EGS-CC at ESOC](https://publications.spaceops.org/2025/download_by_id.php?id=0477)).
- **[Fact]** EGS-CC is distributed through ESA's software repository under the **ESA Community Licence v2.4, Weak Copyleft (Type 2)** ([ESSR EGS-CC](https://essr.esa.int/project/egs-cc)). ESOC says the core will become "freely available to all European entities" ([ESOC OPS portal](https://esoc.esa.int/content/egos-cc-commanding-satellites-shadows)). **[Inference]** It is restricted to the European community, so it isn't open source in the sense a US team could fork. Treat it as a reference only.

### DLR GSOC: ProToS
- **[Fact]** The Procedure Tool Suite has a central procedure and mission database, a graphical editor driven by the TM/TC database, an executor for "real-time" interaction with procedure flow, and an automation engine. It is client-server: several clients collaborate on authoring with "version control and release management", and **only one client in a control room actively commands while the others are read-only observers**. It runs from AIT (Eu:CROPIS) through to operations (EDRS-C) and interfaces with GECCOS, a SCOS-2000 derivative. It is built on Eclipse RCP, EMF and CDO ([Beck et al., DLR, SpaceOps 2016](https://elib.dlr.de/110571/1/ProToS_Next_Generation_Procedure_Tool_Suite.pdf)). Before ProToS, GSOC authored procedures in MOIS, which is Office/VBA-based ([OpsJournal](https://www.opsjournal.org/DocumentLibrary/Uploads/id1293551-Paper-001.pdf)).
- **[Inference]** It is not publicly released, despite using EPL-licensed libraries. Its main lesson is the **single active controller plus observers** model for commanding, which is safer than "anyone can click" once commanding exists.

### CNES and JAXA
- **[Fact]** CNES's ISIS product line includes an AIT test bench and a procedure-execution simulator, and follows ECSS-E-70-32 ([CNES roadmap, AIAA 2018](https://arc.aiaa.org/doi/pdf/10.2514/6.2018-2628)). We found no public JAXA electronic procedure tool. JAXA uses IPV+ for human spaceflight, per Skytek's claim.

### ECSS standards
- **[Fact]** **ECSS-E-ST-70-32C** defines **PLUTO**, the Procedure Language for Users in Test and Operations. **ECSS-E-ST-70-11C** covers space segment operability. A 2019 Open Source CubeSat Workshop talk said no open-source PLUTO parser existed ([LibreCube PLUTO slides](https://events.libre.space/event/3/contributions/49/attachments/45/66/librecube_pluto.pdf)). There is now **pluto-ecss**, an MIT-licensed PLUTO-to-Python transpiler with a browser playground. It has a single maintainer, has no ECSS endorsement, and its 2026 revival was AI-assisted ([GitHub stzifkas/pluto-ecss](https://github.com/stzifkas/pluto-ecss); [Libre Space forum](https://community.libre.space/t/pluto-ecss-open-source-implementation-of-ecss-e-st-70-32c-pluto-transpiler/14867)).
- **[Inference]** PLUTO targets automated procedures. Human-signed I&T checklists are a poor fit for it. A **PLUTO export** could be a nice-to-have for European partners, but it shouldn't shape the v1 data model.

### Other open-source mission-control software with "procedures"
- **Yamcs** (Space Applications Services): mission control with "command stacks, procedures, and distributed operations", licensed **AGPL** ([yamcs.org](https://yamcs.org/)). **SPELL** (SES): a satellite procedure language and executor under **GPL-3.0** ([GitHub](https://github.com/Spacecraft-Code/SPELL)). **[Inference]** Both are copyleft and focused on commanding. Code can't be copied into a permissively licensed project, and neither handles human sign-offs or redlines.

---

## 4. Commercial MES, work-instruction and test-data tools

| Tool | What it is / who uses it | Procedure-relevant features | Price (public?) | Notes |
|---|---|---|---|---|
| **First Resonance ION** | "Factory OS" for aerospace, defense and EV; 60+ companies [Vendor claim] | Work instructions, routers, as-built genealogy, nonconformances, revision control ([ION](https://www.firstresonance.io/ion)) | Quote-only: Essentials/Pro/Enterprise ([plans](https://www.firstresonance.io/plans)). The CEO quoted $100/user/mo in 2021 ([LA TechWatch](https://www.latechwatch.com/2021/12/first-resonance-operating-system-factories-os-ion-manufacturing-karan-talati/)) | Reviewers call the editor clunky with images and the UI slow ([Capterra](https://www.capterra.com/p/205019/ion/), [G2](https://www.g2.com/products/first-resonance-ion-factory-os/reviews)). Built for production, not test campaigns |
| **Tulip** | No-code "frontline operations" app builder | Work-instruction apps, sign-offs, machine and computer-vision add-ons | Priced per active interface, not per user. **Essentials was retired and list prices withdrawn in Dec 2026** ([Tulip plans](https://tulip.co/plans/)). Last published: $100 or $250 per interface/mo, 10-interface minimum (~$12k/yr) ([ERP Research](https://www.erpresearch.com/erp-add-ons/manufacturing-mes-plm/tulip/pricing)) | No free tier. You build your own procedure app |
| **Dozuki** | Visual work-instruction and SOP platform | Step-by-step photo instructions, sign-offs, training | Quote-only. 2021 rate card: $17/user/mo with a 50-user minimum (~$850/mo) ([SOPX](https://sopx.io/insights/dozuki-pricing/)) | Reviewers call it pricey for small teams ([G2](https://www.g2.com/products/dozuki/pricing)) |
| **SwipeGuide** | Mobile work instructions | Similar to Dozuki | Not found | Not researched in depth |
| **ProShop** | ERP/QMS for AS9100 job shops | Document control, QMS | Quote; ~$500/mo starting per SelectHub, via [WorkCell](https://workcell.ai/alternatives/epsilon3) | A machining shop tool, not I&T |
| **Duro / Arena** (PLM) | BOM and change management | ECOs, approvals; no execution | Duro: $200 to $9k/user/yr (sources conflict); **acquired by Altium in 2025**. Arena: quote, est. $1.2k to $2.5k/user/yr ([oroForge](https://www.oroforge.com/blog/duro-plm-alternatives); [SelectHub](https://www.selecthub.com/plm-software/arena-plm-vs-duro-plm/)) | Upstream of procedures (part revisions) |
| **Instrumental / Retrocausal** | AI visual inspection, assembly-step monitoring | Camera detects missed steps; video linked to serials | Quote; Retrocausal est. $2k to $3k per line/mo ([Software Finder](https://softwarefinder.com/manufacturing-software/retrocausal)) | Production-line focus |
| **WorkCell** | ERP for job shops | Quoting through ledger; says "signed procedure steps remain Epsilon3's territory" | From $995/mo ([WorkCell](https://workcell.ai/alternatives/epsilon3)) | Its comparison page is marketing |
| **Nominal** | Hardware test-data platform; $75M Series B (Sequoia, 2025) | Telemetry, logs and video; Python test sequencing ("Connect") | Quote-only; Instro and the Python client are Apache-2.0 ([Galois comparison](https://www.galoislabs.ai/blog/hardware-test-data-platforms); [PR Newswire](https://www.prnewswire.com/news-releases/nominal-raises-75-million-led-by-sequoia-capital-to-modernize-hardware-testing-302479991.html)) | Does not do step-level human procedures |
| **Sift** | Telemetry observability; GovCloud and air-gapped | Rules and checks over runs; test-report API with steps, bounds and pass flags | Base plus usage ([AWS Marketplace](https://aws.amazon.com/marketplace/pp/prodview-2y25666vuzhr6)) | A possible integration target for measured values |
| **Synnax** (YC S24) | DAQ, hardware control and telemetry (NI, LabJack, EtherCAT) | Control sequences, plotting | Source-available, **BSL 1.1** (not open source); free under 3 server instances ([GitHub](https://github.com/synnaxlabs/synnax); [HN launch](https://news.ycombinator.com/item?id=41227369)) | Neighbour for test stands |
| **Revel** | Software for operating complex hardware; $30M, 2025 | Control software tooling | n/a ([Semiengineering Q2 2025](https://semiengineering.com/startup-funding-q2-2025/)) | Adjacent |

**[Fact]** Aggregator "Epsilon3 alternatives" lists mostly name ERP and SOP tools (MaintainX, Scribe, Process Street, MasterControl, Jama), not true peers ([G2](https://www.g2.com/products/epsilon3/competitors/alternatives); [WorkCell](https://workcell.ai/alternatives/epsilon3)). **[Inference]** Outside the agency-built tools, nobody sells a close peer to Epsilon3 for I&T procedures with signed steps, limits and redlines. We could not verify "Stell" or "Unify" as products in this space. Plex (Rockwell) is an enterprise MES that is quote-only and out of scope for small teams.

---

## 5. Generic tools teams actually use

| Tool | How it's used for procedures | Where it breaks (sources and inference) |
|---|---|---|
| **Word + PDF + paper** | Procedure written in Word, printed, hand-signed and redlined in pen, then scanned to a shared drive | Epsilon3's launch post said "most companies still do this on paper or Microsoft Word". Commenters described "lost paper records or illegible handwriting on test logs" and "a lot of red lining and colour coding" ([HN Launch Epsilon3, 2021](https://news.ycombinator.com/item?id=27906787)). There is no live visibility, no limits checking, and transcribing redlines into the next revision by hand is slow and error-prone [Inference] |
| **Excel / Google Sheets** | One row per step, columns for value, limits, initials and date | Version history exists but it isn't a signature: anyone with edit rights can change past cells [Inference]. Sign-off order isn't enforced. Photos are awkward |
| **Confluence** | Procedure pages with task checklists | E-signatures and approval audit trails need paid add-ons such as Comala ([Appfire Comala Part 11 statement](https://appfire.atlassian.net/wiki/spaces/COMALACDCLS/pages/649630624/)). There's no notion of a "run" separate from the template [Inference] |
| **Notion / Airtable / Monday / Jira** | Checklists or databases copied per run | No native e-signatures and no locked as-run record. Duplicating a template per run makes versioning drift [Inference] |
| **Process Street** | Checklist templates with run instances, approvals and conditional logic | Closest generic fit. Prices are no longer public; third parties estimate ~$12.50 to $25/user/mo, and new orgs now pay for all user types ([Process Street pricing](https://www.process.st/pricing/); [Hack'celeration](https://hackceleration.com/labs/process-street-pricing)). It has no engineering limits, units, telemetry or redline model [Inference] |

**What good evidence requires [Fact]:** Regulated-records guidance calls for "secure, computer-generated, time-stamped audit trails" that record operator entries independently, signatures that carry printed name, date/time and *meaning*, and "operational system checks to enforce permitted sequencing of steps" ([21 CFR 11.10](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11/subpart-B/section-11.10)). Aerospace test guidance asks programs to "identify procedures for red-lining or modifying as-run test procedures" and the approvals required ([Aerospace Corp TOR-2010(8591)-20](https://aerospace.org/sites/default/files/maiw/TOR-2010(8591)-20.pdf); [Test Like You Fly guide](https://aerospace.org/sites/default/files/2024-06/TOR-2014-02537-REV%20A%20-%20The%20Test%20Like%20You%20Fly%20Process%20Guide%20for%20Space,%20Launch,%20and%20Ground%20Systems.pdf)). None of the generic tools does all of this out of the box.

**Adoption warning [Vendor blogs]:** Operators reject digital tools that take longer than paper. Run paper and digital in parallel for a pilot. The digital record must "meet or exceed" the paper traveler as the official record ([Connect981](https://connect981.com/faqs/how-can-a-small-aerospace-machine-shop-move-away-from-paper-travelers-without-disrupting-production); [Guidance](https://www.guidance.tools/en/blog/digitize-shop-floor-procedures-5-steps)).

Note: searches for Reddit threads on this topic returned nothing usable. The practitioner evidence above comes mainly from HN and vendor or sponsored blogs ([satsearch x Epsilon3, sponsored](https://blog.satsearch.co/2025-12-17-spotlight-the-procedural-debt-in-drafting-work-instructions-thats-killing-space-missions)).

---

## 6. Comparison table

Key: Y = yes, P = partial or add-on, N = no, ? = unknown or not public. Ratings are based on the public sources above and are partly **[Inference]**.

| Tool | Authoring | Versions / approvals | Live exec + named sign-offs | Limits check | Redlines | Real-time collab | As-run PDF | Telemetry / commanding | Offline | Open source? | Price |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Epsilon3 (reference) | Y | Y | Y | Y | Y | Y | Y | Y | ? (see Epsilon3 report) | N | $100 to $200/user/mo (per [WorkCell](https://workcell.ai/alternatives/epsilon3)) |
| JPL Ingenium / Open Ingenium | Y | Y | Y | Y (verify steps) | Y (red/bluelines) | Y? | Y | Y (JPL GDS) | N? | **Y (Apache-2.0, verified; but UI uses paid Froala editor)** | Free |
| NASA PRIDE (TRACLabs) | Y | ? | Y | Y | ? | Y | ? | Y | ? | N | Quote |
| Skytek IPV+ | Y | Y | Y | ? | ? | ? | ? | Y | ? | N | Quote |
| NASA WebPD / eProc | P (via PAT) | ? | Y | Y | ? | ? | ? | Y | ? | N (internal) | n/a |
| MOIS / MOIS-NG | Y | Y | Y (Executor) | Y | ? | P | ? | Y | ? | N | Quote |
| DLR ProToS | Y | Y | Y | Y | ? | Y (observers) | ? | Y | Standalone mode | N (internal) | n/a |
| Yamcs | P (scripts/stacks) | N | P | Y (TM limits) | N | P | N | Y | N | Y (AGPL) | Free |
| PLEXIL | P (code) | N | P | Y | N | N | N | P | Y | Y (NOSA/check) | Free |
| Open MCT | N | N | N | Y (display) | N | P | N | Telemetry display only | N | Y (Apache-2.0) | Free |
| pluto-ecss | P (code) | N | P | P | N | N | N | Hooks | Y | Y (MIT) | Free |
| First Resonance ION | Y | Y | Y | Y | P | P | Y | P (API) | ? | N | Quote |
| Tulip | Y (build-your-own) | Y | Y | Y | P | P | P | P (machines) | P | N | ~$100 to $250/interface/mo (historic) |
| Dozuki | Y | Y | Y | P | N | N | P | N | P (app) | N | ~$850/mo minimum (2021) |
| Process Street | Y | Y | Y | P (form validation) | N | P | P | N | N | N | ~$12.50 to $25/user/mo (est.) |
| Nominal / Sift / Synnax | N (code sequences) | N | N | Y (data rules) | N | P | P | Y | P | N / partial / BSL | Quote / BSL |
| Word + paper | Y | Manual | Wet ink | Manual | Pen | N | Scan | N | Y | n/a | ~Free |
| Excel / Sheets | Y | Manual | Initials | Formulas | N | Y (Sheets) | Export | N | P | n/a | ~Free |
| Confluence / Notion | Y | P (add-ons) | P | N | N | Y | Export | N | N | N | $ to $$ |

---

## 7. Takeaways

### Gaps an open-source tool would fill [Inference]
1. **No free, self-hostable tool covers the whole loop** of authoring, approval, signed live run with limits, redlines and as-run PDF. The agency tools are internal or region-locked. The open-source tools are commanding frameworks. Commercial tools charge per seat with minimums that exceed a CubeSat team's budget.
2. **Test campaigns differ from production lines.** MES tools (ION, Tulip, Dozuki) assume repeated, stable work instructions. I&T needs frequent in-run deviations, redlines, and as-run records tied to a specific hardware serial and configuration.
3. **Telemetry linkage is missing everywhere except agency tools and Epsilon3.** An open adapter layer to OpenC3 COSMOS, Yamcs or Open MCT would be unique among free tools.
4. **Trust needs tamper-evidence.** Spreadsheets and wikis can't show that a record wasn't edited after sign-off.

### Design ideas worth borrowing
- **Typed steps** from PRIDE and Ingenium: Manual, Record/Input, Verify (value against limits), Command, Wait, Conditional/GoTo, Caution/Warning, Figure. Start v1 with Manual, Record, Verify, Caution and Figure. Add Command and telemetry-backed Verify later.
- **One canonical structured format, many views** (NASA PRL, Ingenium JSON graph): editor, run view, print/PDF view, diff view. Keep the format in plain JSON so it's exportable. A PLUTO or PRL export is optional.
- **"Looks and feels like paper"** (Ingenium): numbered steps and familiar layout lower resistance from technicians and QA.
- **Focus bar or current-step tracking** (WebPD, PRIDE View), visible to all viewers in real time.
- **Adjustable autonomy and a single active controller** (PRIDE, ProToS): when commanding arrives, one person holds the "conn" for each run and others observe or sign off.
- **Redlines vs. bluelines** (Ingenium): separate permanent fixes that must flow into the next revision (redlines) from one-off, test-specific deviations (bluelines). Then "fold accepted redlines into the next version" with a diff report, as Ingenium's report server does with HTML diffs.
- **Synchronised list and flowchart views** (MOIS-NG): later, for branching procedures.
- **Embed Open MCT** (Apache-2.0) for telemetry plots inside steps, rather than writing our own plotting.
- **Rich media in steps** (Playbook, Dozuki): photos are required evidence, and video is a nice-to-have.
- **Pilot in parallel with paper.** Make the digital run faster than paper for the technician, or adoption will fail.
