# 10 — Test evidence, parameters and procedure templates

*Research date: 23 December 2026. Purpose: accurate inputs for (1) a library of ready-to-adapt procedure templates and (2) an acceptance data package a launch integrator would recognise.*

**How to read this file**

- **[P]** = read directly in the primary source named. **[S]** = secondary source only. **[N]** = not confirmed; do not ship as fact. **[I]** = our inference or suggestion.
- **[M]** = mission-specific. The number is a published default or example. The contract, ICD or launch-provider letter wins. CDS itself says so ([CDS] §1.4 p9, §3 p16).
- Page numbers are the *printed* page unless "PDF p" is written.
- Confidence: **High** = read in the current revision and cross-checked or unambiguous. **Medium** = read, but interpretation, applicability or clause number needs a check. **Low** = secondary or incomplete.
- ECSS clause *letters* are read from the document. Some ECSS clause *numbers* were rebuilt from tables and section order because automatic numbering was lost in text extraction. These are marked "(clause no. inferred)".

---

## 1. Summary

1. **There is no universal CubeSat vibration level or bakeout recipe.** The template must make the user type the level, its source document and its revision. Ship defaults only as labelled examples.
2. **Integrators ask for evidence, not just "pass".** NASA CubeSat 101 asks for time-stamped as-run procedures, setup photos, plots and proof of survival ([CS101] §6.9, p59–63). This is close to what the app already records.
3. **The hardest gap in the app is before-versus-after comparison.** First-mode frequency, battery OCV, mass and capacity, and functional results all need baseline, post-test value, delta and limit. See section 7.
4. **The most dangerous wrong default is random vibration for a CubeSat in a dispenser.** The current SpaceX guide sets protoflight at MPE + 0 dB for a *fully containerised* CubeSat, and MPE + 3 dB for the *integrated payload*. NASA LSP uses +3 dB for 2 minutes. See section 4.1.
5. **RF silence differs by route**: 45 min (CDS, NASA LSP), 30 min (ISS deployers), and an EIRP and separation-speed table plus band restrictions (SpaceX). See section 4.6.

---

## 2. Sources and revision status

| Tag | Document | Revision used | Status check | URL |
|---|---|---|---|---|
| [CDS] | CubeSat Design Specification | **14.1, Feb 2022** | Current on cubesat.org | https://static1.squarespace.com/static/5418c831e4b0fa4ecac1bacd/t/62193b7fc9e72e0053f00910/1645820809779/CDS+REV14_1+2022-02-09.pdf |
| [CIFP] | Cal Poly Inspection and Fit-Check Procedure | 2.0W, 31 Mar 2020 | Public version | https://static1.squarespace.com/static/5418c831e4b0fa4ecac1bacd/t/61427114e437672c6d7ae677/1631744277134/CP-CIFP-2.0W+(Public+Version).pdf |
| [CS101] | NASA CubeSat 101 | Oct 2017 | Still the NASA CSLI guide; its checklists reproduce **CDS Rev 13** values | https://www.nasa.gov/wp-content/uploads/2017/03/nasa_csli_CubeSat_101_508.pdf |
| [LSP] | NASA LSP-REQ-317.01 | **Rev B, 30 Jan 2014** | File name says "01A"; the content is Rev B | https://www.nasa.gov/wp-content/uploads/2018/01/627972main_lsp-req-317_01a.pdf |
| [GEVS] | GSFC-STD-7000 | **B, 28 Apr 2021** | Current; no Rev C found | https://standards.nasa.gov/sites/default/files/standards/GSFC/B/0/gsfc-std-7000b_signature_cycle_04_28_2021_fixed_links.pdf |
| [SMC] | SMC-S-016 | 5 Sep 2014 | No public successor found | https://explorers.larc.nasa.gov/2019APSMEX/MO/pdf_files/SMC-S-016_05SEP2014.pdf |
| [ECSS] | ECSS-E-ST-10-03C | **Rev.1, 31 May 2022** | Listed as active on ecss.nl, 23 Dec 2026 | https://ecss.nl/wp-content/uploads/2022/05/ECSS-E-ST-10-03-Rev.1(31May2022).pdf |
| [ESA-T] | ESA tailored ECSS for IOD CubeSats | Iss 1 Rev 3, 24 Nov 2016 | Tailors the *2012* issue of 10-03C, not Rev.1 | https://www.ntnu.no/wiki/download/attachments/112275035/IOD_CubeSat_ECSS_Eng_Tailoring_Iss1_Rev3.pdf |
| [SPX] | SpaceX Rideshare Payload User's Guide | **Version 11** (cover Aug 2026; change log says July 2026) | Current official file | https://storage.googleapis.com/rideshare-static/Rideshare_Payload_Users_Guide.pdf |
| [SPX22] | Same, October 2022 | Version 8 | **Superseded**; used only to show changes | https://experiorlabs.com/wp-content/uploads/2023/06/Rideshare_Payload_Users_Guide.pdf |
| [EXO] | Exolaunch EXOpod Nova User Manual | Rev 1.2, Jun 2024 | Public | https://exolaunch.com/documents/EXOpod_Nova_User_Manual_June_2024.pdf |
| [EXO-AIR] | Exolaunch EXOpod AIR 12U XL Manual | Rev 1.0, Mar 2026 | Public | https://exolaunch.com/documents/EXOpod_AIR_12UXL_User_Manual_March_2026.pdf |
| [NRCSD] | Nanoracks/Voyager CubeSat Deployer IDD, NR-NRCSD-S0003 | **Rev A, 19 Jan 2024** | Public link, marked proprietary: cite, do not reproduce | https://voyagertechnologies.com/wp-content/uploads/2025/10/Voyager-CubeSat-Deployer-IDD_2024.01.26.08.00.15.pdf |
| [JSSOD] | JAXA JX-ESPC-101133 | **Rev E, Apr 2023** (some pages E-1) | An older JAXA page still links Rev C | https://humans-in-space.jaxa.jp/kibouser/library/item/jx-espc_8e_en.pdf |
| [JSC] | JSC-20793 Crewed Space Vehicle Battery Safety | **Rev D, Mar 2017** | Public | https://standards.nasa.gov/sites/default/files/standards/JSC/D/0/jsc-20793_revd.pdf |

**ISISPACE:** no public dispenser ICD or test manual was found; it appears to be on request only. **[N]** Ship no ISISPACE-specific numbers.

---

## 3. What an integrator asks for, and when

Exact due dates sit in the contract or ICD **[M]**. The timings below are published examples.

### 3.1 Evidence checklist (merged)

| # | Evidence | Who asks | Published timing | What must be in it |
|---|---|---|---|---|
| 1 | **Compliance matrix / verification matrix** with waivers | [JSSOD] App. C; [LSP] §5.1.12 (waivers) | Phase 0/I to III safety reviews | Requirement, method, evidence, status |
| 2 | **Environmental test approach** (before testing) | [SPX] §6.4 p35, App. G p94–97 | Analysis-input stage, before tests | Which tests, levels, durations, test article configuration, test-like-you-fly exceptions |
| 3 | **Random vibration report** incl. low-level sine | [CS101] §6.9.2 p60–61; [SPX] §6.4, §6.7.1; [NRCSD] Table 4.6.2-1 p46 | [NRCSD] tests at about L-5 months | Time-stamped as-run, photos showing accelerometers, level and duration plots, pre/post sweep comparison, post-vibe functional and inspection |
| 4 | **Bakeout or thermal vacuum report** | [CS101] §6.9.3 p62–63 | Before delivery | Time-stamped temperature and vacuum logs, thermocouple photos, plots, proof of survival |
| 5 | **Day-in-the-life (DITL) report** | [CS101] §6.9.1 p59–60 | Usually *before* environmental tests; no code changes after | As-run with timestamps, separation-switch proof, timer proof, simulated deployable release, time of deployment, time of first transmission |
| 6 | **Mass properties** | [CS101] §6.4 p56; [SPX] App. G | Draft early, final measured. SpaceX: about ±15 % early; ±5 % (<10 kg) or ±1 % (≥10 kg flyaway) at final integration | Mass, CG, inertia; what was installed when weighed |
| 7 | **Dimensional verification / acceptance checklist** | [CS101] §6.6 p57–58, App. C p79–83; [CIFP] | After assembly and before env. tests; at minimum before *and* after env. tests | Rail widths, lengths, standoffs, protrusions, RBF, switches, anodise, mass |
| 8 | **Fit check record** | [CDS] §2.4.7; [NRCSD] §3.4.2.1; [EXO] §2.3.1 p16; [EXO-AIR] §2.3.1 p11 | [NRCSD] L-5 months | Which dispenser or gauge, insertion result, photos |
| 9 | **Electrical / inhibit report** | [CS101] §6.7 p58; [NRCSD] Table 4.6.2-1; [SPX] §6.7.7 p41–42 | Early design, then verified by test | Inhibit diagram, functional proof of each inhibit, RBF, separation switches, RTC. SpaceX examples: boot logs or oscilloscope traces |
| 10 | **Battery report** | [CS101] §6.5 p57; [NRCSD] §4.4.7 p38–42; [JSSOD] §4.2 | Early; test report before final safety review | Cell and pack ID, UL number, configuration, charge/discharge data, protection circuit, acceptance test data |
| 11 | **Materials list / outgassing** | [CS101] §6 p54; [SPX] §6.7.12 p42–43; [NRCSD] §4.4.13.3 p44 | Before integration | Material, vacuum-exposed area or mass, TML or RML, CVCM, rationale |
| 12 | **Transmitter survey and licences** | [CS101] p54; [CDS] §2.4.1; [SPX] App. F p93, App. G | [SPX] about L-2 months for licence letter and copies | Bands, EIRP, turn-on delay, licence numbers |
| 13 | **Orbital debris inputs (ODAR)** | [CS101] p54 and App. C; [NRCSD] §4.5.2 (>5 kg) | Early | Materials, area-to-mass, re-entry casualty inputs |
| 14 | **Venting analysis** | [CS101] §6.8; [CDS] §2.1.9; [SPX] §4.1.8 | Design stage | Vented volume ÷ vent area |
| 15 | **Safety package** (MSPSP, SDP, SAR) | [CS101] §6.11 p64; [NRCSD] §3.4.1; [JSSOD] §5.4 p40–41; [SPX] App. G | [CS101] at least 45 days before arrival at the range; [NRCSD] phases from L-11 to L-3.5 months | Hazards, controls, verification |
| 16 | **Hazardous procedures** | [SPX] App. G | About L-2 months; submit ≥45 days before hardware arrives encouraged | Steps, controls, personnel |
| 17 | **Compliance letter** signed by PI | [CS101] §6.10 p64 | One of the last items | Statement of compliance with the ICD |
| 18 | **Closeout photos and readiness letters** | [SPX] App. D p90–91 | At encapsulation and launch readiness | RBF removed, arm-before-flight items installed, photos reviewed, battery charge still valid for at least 45 days after encapsulation |
| 19 | **Rework and non-conformance record** | [SPX] §6.7.11 p42 (reworked fastener photos); [ECSS] §4.3.2 p25–28 | Before delivery | What changed after test, retest decision, waivers |

[CS101] p53–54 says the first deliverables are due about **10 months before CubeSat delivery**. It lists 11 deliverables. **[P, M]**

[NRCSD] §3.4.1 Table 3.4.1-1 p12–13 gives this ISS timeline: L-12 kickoff, L-11 baseline ICA and Phase 0/I data, L-6 ICA signed, L-5 fit check and environmental tests, L-4.5 Phase 3 data, L-3.5 Phase 3 review, licences and delivery, L-3 handover to NASA (months). **[P, M]**

### 3.2 A data package structure an integrator would recognise [I]

This order is our synthesis. The contents follow [CS101] §6.9, [ECSS] §4.3.2–4.3.3, [GEVS] Fig. 2.1-2 and [SPX] §6.4.

1. Cover: unit name, serial number, configuration (hardware and software revision), dates, signatures.
2. Verification matrix: requirement ID, source document **and revision**, method, evidence link, status.
3. Test summary: one row per test with specified level, achieved level, duration, facility, result.
4. Before-versus-after comparison table (section 5).
5. One section per test: approved procedure revision, as-run record, photos, plots and raw data files, instrument list with calibration due dates.
6. Deviations, anomalies, non-conformances, waivers and retests, including closed ones.
7. Risk acknowledgement for tests advised but not done. The current SpaceX guide wants this **inside the summary report** ([SPX] §6.4 p35).
8. As-delivered configuration: installed and removed items, RBF status, battery state of charge and charge date, last connector mate, software hash.
9. Rework since last environmental test. State "none" explicitly.

---

## 4. Test types and parameters

### 4.1 Random vibration

**Levels relative to MPE (maximum predicted environment)**

| Source | Applies to | Qualification | Protoflight | Acceptance | Conf. |
|---|---|---|---|---|---|
| [SPX] §6.6 Table 6-2 p37 | **Fully containerised CubeSat** | MPE +3 dB, 2 min/axis | **MPE (+0 dB), 1 min/axis** | MPE, 1 min/axis | High |
| [SPX] §6.5 Table 6-1 p36 | Integrated payload, dispenser, non-containerised CubeSat | MPE +6 dB, 2 min/axis | **MPE +3 dB, 1 min/axis** | MPE, 1 min/axis | High |
| [LSP] Table 1 p11 | CubeSat on NASA LSP missions | MPE +6 dB, 3 min/axis | **MPE +3 dB, 2 min/axis** | MPE, 1 min/axis | High |
| [GEVS] Table 2.2-2 p2.2-5 | GSFC payloads | limit +3 dB, 2 min/axis | limit +3 dB, 1 min/axis | limit, 1 min/axis | High |
| [ECSS] Table 6-6 p104–106 | Space segment element | max expected +3 dB, 2 min/axis (Table 6-2 from p90) | max expected +3 dB, 1 min/axis | max expected +0 dB, 1 min/axis (Table 6-4 from p97) | High |
| [SMC] §8.3.6 p103–104 | Vehicle | +6 dB, 3 min/axis | +3 dB, 2 min/axis | envelope of MPE and minimum workmanship, 1 min/axis | High |
| [NRCSD] §4.3.2.1 p30–31 | ISS soft-stow | n/a | 5.76 gRMS (flight envelope +3 dB), 60 s/axis | n/a | High |
| [NRCSD] §4.3.2.1 p30–31 | ISS hard-mount | n/a | 9.47 gRMS, 60 s/axis | n/a | High |
| [JSSOD] §2.4.1 Table 2.4.1-1 p18 | ISS, hard-mounted, 60 s/axis | n/a | HTV-X 4.05, Dragon2 3.41, Cygnus 2.44 gRMS | n/a | High; the table gives the environment of each vehicle, applied for safety-design verification |

SpaceX defines "fully containerised" as no dispenser hole larger than 6.35 mm and holes under 10 % of its surface area ([SPX] §6.6 p37). SpaceX strongly advises levels derived from a test of the full assembly. If they are not used, the test must be flagged as a possible under-test in the summary report (Table 6-2 note 1).

**Published spectra (all [M])**

| Spectrum | Breakpoints (Hz : g²/Hz) | gRMS | Source |
|---|---|---|---|
| SpaceX rideshare MPE (P95/50, all axes) | 20:0.01, 50:0.015, 700:0.015, 800:0.03, 925:0.03, 2000:0.00644 | 5.57 | [SPX] §4.1.6 Table 4-6 p21 |
| GEVS workmanship minimum | 20:0.01, 80:0.04, 500:0.04, 2000:0.01 | 6.8 | [GEVS] Table 2.4-4 p2.4-20 |
| GEVS generalised component, acceptance (≤22.7 kg) | 20:0.013, 50:0.08, 800:0.08, 2000:0.013 | 10.0 | [GEVS] Table 2.4-3 p2.4-19 |
| GEVS generalised component, qualification | 20:0.026, 50:0.16, 800:0.16, 2000:0.026 | 14.1 | same |
| NRCSD hard-mount | 20:0.057, 153:0.057, 190:0.099, 250:0.099, 750:0.055, 2000:0.018 | 9.47 | [NRCSD] §4.3.2.1 p30–31 |
| SMC minimum vehicle | 20:0.002, 100:0.01, 1000:0.01, 2000:0.0025 | 3.8 | [SMC] §8.3.6 p103–104 |

We integrated each spectrum with log-log interpolation. All six give the stated gRMS to rounding. SpaceX MPE +3 dB works out to 7.86 gRMS (computed, not quoted).

**Tolerances**

| Item | [GEVS] §2.4.2.3 p2.4-15/16 | [ECSS] Table 4-1 p32–33 | [SMC] Table 4.7-1 p28–29 |
|---|---|---|---|
| Spectral density | ±3 dB | −1/+3 dB (20–1000 Hz), ±3 dB above | ±1.5 dB (20–1000 Hz), ±3 dB above |
| Overall gRMS | ±10 % | ±10 % | ±1 dB |
| Duration | n/a | −0/+10 % | −0/+10 % |

**Rules during and after the test**

- CubeSat must stay off, with RF and deployables shown inhibited during random vibration: [SPX] §6.1.2 p34, Table 6-2; [CS101] §6.9.2; [GEVS] App. B. Batteries should be at flight-like charge with RBF and ground inhibits removed ([SPX] §6.7.7 p41–42).
- Functional test before and after each vibration test: [GEVS] §2.4.2.3; [ECSS] §6.5.1.2.1e p109.
- No disassembly or modification after protoflight test without approval: [CDS] §3.5.2 p18; [CS101] §6.9.2. SpaceX lists permitted post-test work. Outside it, a random retest at acceptance level is needed, 3 axes, 30 s ([SPX] §6.3).
- After rework, GEVS wants at least a single-axis workmanship test (§2.4.2.8).

### 4.2 Low-level sine survey and frequency shift

| Source | Requirement | Conf. |
|---|---|---|
| [SPX] §6.7.1 Table 6-3 p38 | **REQUIRED before and after** full-level test. ≥0.1 g, ≤3 oct/min, 3 axes. All modes >40 Hz. **First-mode frequency shift <10 %. First-mode amplitude shift <30 %. Investigate and root-cause any frequency shift >5 %.** | High |
| [ECSS] random clause i–j p118; sine clause g–h p119 | Resonance search before and after. **Frequency shift <5 % and amplitude shift <20 % for modes with effective mass >10 %.** | High for values; random clause 6.5.2.7 confirmed from the tables, sine 6.5.2.8 from [ESA-T] |
| [ESA-T] p20 | Keeps ECSS 6.5.2.7 i–j for CubeSats (only e, h and k removed) | Medium |
| [CS101] §6.9.2 p60–61 | Pre/post sine sweeps, no numeric limit | High |
| [GEVS] §2.4.1.2, App. B p B-3 | Signature test before and after; **no numeric limit found** | High |
| [LSP], [CDS], [SMC] | No numeric limit found | Medium (text search) |

Common values such as "5 %" or "10 %" therefore have sources, but "GEVS says 5 %" does not. We found no SpaceX shift criterion in the October 2022 guide by text search.

Sweep rate and level for a non-SpaceX campaign are **[M]**. Do not default 0.1 g without saying it is the SpaceX minimum.

### 4.3 Sine, shock, quasi-static, acoustic

- SpaceX, fully containerised CubeSat: quasi-static, sine and acoustic **not required**; shock **advised** ([SPX] Table 6-2 p37).
- SpaceX, integrated payload: quasi-static **required** (qual 1.25×, acceptance 1.1×, protoflight 1.25× limit load); sine, acoustic and shock advised (Table 6-1 p36).
- [LSP] Table 1 p11: sine needed only for content not covered by random; shock has waiver conditions.
- [NRCSD] §4.3.3: no shock test. [CDS] §3 p16–18: shock typically not required.
- [GEVS] App. B: sine generally not required unless the first mode is under 1.5× the launch vehicle's upper sine frequency.

### 4.4 Thermal vacuum cycling

| Parameter | Value | Source | Conf. |
|---|---|---|---|
| Is it needed? | SpaceX: **Advised**, not required | [SPX] Table 6-1/6-2 p36–37 | High |
| Is it needed? | NASA LSP: cycling is **dispenser only**; the CubeSat gets a bakeout | [LSP] Table 1 p11 | High |
| SpaceX acceptance range | Envelope of predicted range and −24…+61 °C, 14 cycles total | [SPX] Table 6-2 | High |
| SpaceX protoflight | Acceptance ±5 °C, 20 cycles total | same | High |
| SpaceX qualification | Acceptance ±10 °C, 27 cycles total | same | High |
| Vacuum share | Cycles may mix air and vacuum; at least 4 in vacuum recommended | same, note 4 | High |
| ECSS protoflight element | 3 cycles + 1 backup | [ECSS] Table 6-6 p104–106 | High |
| GEVS margin | Protoflight and qual ±10 °C, acceptance ±5 °C | [GEVS] Table 2.2-2 p2.2-5 | High |
| GEVS cycles | ≥12 TV cycles in total before flight, 4 at system level (2 alternate) | [GEVS] Table 2.6-1 p2.6-17 | High; tailorable |
| GEVS plateau dwell | Unit 4 h, subsystem 12 h, system 24 h. CubeSats need not dwell 24 h (App. B) | [GEVS] §2.6.3.2, App. B | High |
| SMC protoqual vehicle | ±5 °C, 4 cycles; ≥8 h soak first and last, ≥4 h others | [SMC] §8.3.8.3 p108 | High |

**Stabilisation criteria differ. Make the user choose one.**

| Source | Stabilised when | Conf. |
|---|---|---|
| [GEVS] §2.6.3.2.3 p2.6-19, unit | Control temperature within 2 °C of target | High |
| same, system | 98 % of sensors within 2 °C, or changing <0.1 °C/h | High |
| [GEVS] §2.6.4.2.5, thermal *balance* | <0.1 °C/h for 4 consecutive hours | High |
| [SMC] §8.3.8.3 p108 | In tolerance and changing <3 °C/h | High |
| [SMC] §8.3.7, thermal *balance* | <1 °C over 5 h | High |
| [ECSS] §6.5.4.1 p123–124 | **No fixed number**; the test specification must define it | High |
| [LSP] Table 1 (bakeout) | Dwell starts "after stabilisation"; no rate given | High |

**Pressure limits are not the same**

| Source | Limit |
|---|---|
| [LSP] Table 1; [SMC] §8.3.8.3 | 1×10⁻⁴ Torr (13.3 mPa) |
| [GEVS] §2.6.3.2.4 p2.6-20 | 1×10⁻⁵ Torr (1.33 mPa) |
| [ECSS] §6.5.4.2 p125 | 1×10⁻⁵ hPa (= 1 mPa ≈ 7.5×10⁻⁶ Torr) |

Functional checks: [ECSS] §6.5.4.1 asks for a reduced functional before the chamber closes, functionals at hot and cold plateaux, and a demonstrated switch-on. [GEVS] App. B asks for a comprehensive test before, at hot, at cold and at the end, plus hot and cold turn-on (§2.6.3.3.1). Keep all sensors above the dew point before backfilling (§2.6.3.3.1.7). ECSS starts *equipment* functionals only after ≥2 h dwell (p81, clause g; clause no. inferred 5.5.4.1).

### 4.5 Bakeout and outgassing

| Parameter | Value | Source | Conf. |
|---|---|---|---|
| Temperature / time | **≥70 °C, ≥3 h after stabilisation, 1 cycle** | [LSP] Table 1 p11 | High |
| Alternative | **≥60 °C for ≥6 h** | same, note 5 | High |
| Ramp / pressure | <5 °C/min; 1×10⁻⁴ Torr | same | High |
| Upper bound | Must not exceed qualification temperature. LSP attaches this note to the *dispenser* bakeout; applying it to the CubeSat is our inference | same, note 7 | High for text; [I] for CubeSat |
| Waiver | Required unless LSP removes it for that CubeSat, based on material selection, quantities and manifesting | same, note 8 | High |
| ISS via Nanoracks | **"A bake-out is not required"** | [NRCSD] §4.4.13.3 p44 | High |
| GSFC | Quantitative criteria (e.g. QCM); **no fixed temperature or duration** | [GEVS] §2.8.1.10 p2.8-11 | High |
| GSFC CubeSats | System bakeout generally required; QCM not needed if time at temperature is met | [GEVS] App. B | High |
| CDS | Per launch provider | [CDS] §3 p16–18 | High |

**Outgassing limits**

| Limit | Source |
|---|---|
| TML ≤1.0 %, CVCM ≤0.1 % | [CDS] §2.1.7 p10; [NRCSD] §4.4.13.3 p44 |
| **RML (= TML − WVR) ≤1.0 %**, CVCM ≤0.1 % | [SPX] §5.3 Table 5-5 p28 |

SpaceX exempts fully containerised CubeSats from several cleanliness and material items in Table 5-5. The test method is ASTM E595 ([SPX] §5.3; NASA outgassing database, https://outgassing.nasa.gov/). The usual conditions, 125 °C for 24 h, were **not confirmed** in a primary source here **[N]**.

Trap: TML and CVCM are *material sample* results. A satellite bakeout does not measure them.

### 4.6 Inhibits, RBF, switches, timers and RF silence

| Item | CDS 14.1 | NASA LSP Rev B | Nanoracks Rev A | JAXA Rev E | SpaceX V11 |
|---|---|---|---|---|---|
| Deployables | ≥30 min after switch (§2.4.4 p15) | n/a found | ≥30 min where hazard (§4.2.1 p27) | ≥30 min (§2.3 p17) | ≥120 s (§3.3.4 p17) |
| First RF | ≥45 min (§2.4.5 p15) | ≥45 min (§6.2.10 p8–9) | ≥30 min where hazard (§4.2.1) | ≥30 min (§2.3 p17) | Table 4-10 p23 by EIRP and speed, plus band holds |
| RF inhibits | ≥3 independent (§2.3.7); notes some providers need fewer | ≥3 (§6.2.11) | 3 + RBF/ABF (§4.2.1) | Two-fault tolerant or below limits (§4.2) | Mechanical separation signal, not a software delay (§6.7.7) |
| Switches | ≥1 (§2.3.2) | n/a | **≥3** (§4.1.4 p26) | See §2.2.1 p13–16 | n/a |
| Switch re-press | Must reset to pre-launch, incl. timers (§2.3.2.4) | n/a | Reset within first 30 min (§4.1.4) | Resets timer (§2.3) | n/a |
| RBF | Cuts all power, ≤6.5 mm protrusion (§2.3.5) | n/a | RBF/ABF (§4.2.1) | n/a | Removed before encapsulation (App. D) |

- **A timer is not an inhibit** ([CDS] §2.3.7; [CS101] glossary p66).
- [CDS] §2.4.5.1 lets the CubeSat power on straight after deployment. The delays cover deployables and RF.
- SpaceX examples: 1 W EIRP at 1.0 m/s waits 6 s; 1 W at 0.3 m/s waits 19 s; 1000 W at 0.3 m/s waits 578 s. Named S-band ranges (including 2206–2216 and 2267.5–2277.5 MHz) wait until end of mission, usually at least 1 h after first deployment ([SPX] §4.1.7.3 Table 4-10 p23). Secondary deployments and propulsive manoeuvres wait ≥7 days (§3.3.4).
- GEVS App. B calls 30 min "typical".

### 4.7 Mass, centre of gravity and dimensions

**Maximum mass (kg)**

| Size | [CDS] Table 1 p12 | [EXO] Nova Table 1 p15 | [NRCSD] §4.1.2 p25 | Old CDS Rev 13 |
|---|---|---|---|---|
| 1U | 2.00 | 2.5 | 2.40 | 1.33 |
| 1.5U | 3.00 | n/a | n/a | 2.00 |
| 2U | 4.00 | 4.5 | 3.60 | 2.66 |
| 3U | 6.00 | 7.0 | 4.80 | 4.00 |
| 6U | 12.00 | 14 | 8.40 (**1×6 long, not 2×3**) | n/a |
| 12U | 24.00 | 26 | n/a | n/a |

Rev 13 values are quoted in the CDS 14.1 change log (App. A p24). JAXA Rev E uses 0.13–1.33 kg per U for the 10 cm class ([JSSOD] §2.1.5 p11).

**Centre of gravity, from geometric centre**

| Size | [CDS] Table 2 p12, X/Y/Z (cm) | [NRCSD] §4.1.2, X/Y/Z (cm) |
|---|---|---|
| 1U | ±2 / ±2 / ±2 | ±2 / ±2 / ±2 |
| 1.5U | ±2 / ±2 / ±3 | n/a |
| 2U | ±2 / ±2 / ±4.5 | ±2 / ±2 / ±4 |
| 3U | ±2 / ±2 / ±7 | ±2 / ±2 / ±6 |
| 6U | ±4.5 / ±2 / ±7 | ±2 / ±2 / ±12 (1×6) |
| 12U | ±4.5 / ±4.5 / ±7 | n/a |

Exolaunch gives similar values as *guidelines* ([EXO] Table 2 p16). JAXA has no CG requirement for the 10 cm class ([JSSOD] §2.1.5).

Accuracy: [ECSS] Table 4-2 p35 gives mass ±0.05 % or 1 g. [ESA-T] p20 limits system-level measurement to mass, with CG and inertia by CAD analysis. [NRCSD] Table 4.6.2-1 p46 accepts measured mass and calculated CG.

**Dimensions**

| Item | Value | Source |
|---|---|---|
| Rail-to-rail width | 100 ± 0.1 mm, measured top, middle, bottom, 4 sides | [CS101] App. C p79–83; method [CIFP] steps 12–13 |
| Rail length 1U / 1.5U / 2U / 3U | 113.5 ± 0.1 / 170.2 ± 0.1 / 227.0 ± 0.2 / 340.5 ± 0.3 mm | [CS101] App. C p79–83 (Rev 13 checklist) |
| Rail length, Nanoracks | 113.5 / 227 / 340.5 mm, each **±0.1** | [NRCSD] §4.1.1 |
| 6U/12U length, Exolaunch | Standard 340.5 mm; XL 365.9 mm | [EXO] §2 Table 1 (±0.5 mm on rail length) |
| Rail width | ≥8.5 mm; Nanoracks ≥6 mm | [CDS] §2.2.5; [NRCSD] §4.1.1 |
| Standoff end area | ≥6.5 × 6.5 mm | [CDS] §2.2.8; [CS101] App. C |
| Protrusion past rail plane | ≤6.5 mm | [CDS] §2.2.3 p11 |
| Rail roughness | <1.6 µm (CDS: "should") | [CDS] §2.2.6; [NRCSD] §4.1.1 |
| Anodise check | Multimeter reads open loop on each rail | [CIFP] step 10 |
| Vent volume ÷ area | CDS and LSP <50.8 m (2000 in); SpaceX ≤400 m | [CDS] §2.1.9; [LSP] §6.2.13; [SPX] §4.1.8 |

The CDS 14.1 drawing dimensions (App. B) are images and were not extracted. **Read them by eye before shipping 6U and 12U lengths [N].**

### 4.8 Batteries

All from [JSC], written for crewed vehicles. It applies to ISS deployers ([NRCSD] §4.4.7, [JSSOD] §4.2). For uncrewed rideshare it is good practice, not a stated requirement.

| Item | Value | Clause | Conf. |
|---|---|---|---|
| Flight battery sequence | Baseline (OCV, mass, capacity, internal resistance, visual) → vibration → recheck → vacuum → recheck | §4.2.3 p20 | High |
| Vacuum, pressurised use | About 0.1 psi for ≥6 h | §4.2.3 p20 | High |
| Vacuum, unpressurised use | Thermal vacuum cycles below **1×10⁻⁴ Torr** | §4.2.3 p20 | High |
| Pass/fail example, COTS *acceptance* | **<1 % change in OCV and mass, <3 % in capacity** | §6.4.3.3 j p68 | High ("for example") |
| Pass/fail example, COTS *qualification* | <0.5 % OCV and mass, <3 % capacity | §6.4.3.2 b p65 | High for value; clause no. inferred |
| Cell matching for custom packs | ≤0.1 % OCV and mass, ≤5 % capacity, ≤10 % resistance | Fig. 6.4.3-2 p67 | High |
| Lot uniformity (±3σ range ÷ mean) | OCV <1 %, mass <2 %, capacity <5 %, resistance <15 % | §6.4.3.3 f p65–66 | High |
| Lot rejection | >15 % of cells fail (custom); >3 % of batteries fail (COTS) | §6.4.3.3 p66, p68 | High |
| Charge/discharge cycles | ≥10 in total, vendor cycles count | §6.4.3.3 b p65 | High |
| Soft-short check | 14-day OCV watch after deep, slow discharge, if long storage data is absent | §6.4.3.3 h p68 | High |
| Acceptance vibration, **intolerant of internal shorts** (most lithium) | 20:0.0288, 40:0.0288, 70:0.072, 700:0.072, 2000:0.01872 g²/Hz; **9.65 gRMS, ≥1 min/axis** | App. A.4 p98 | High |
| Acceptance vibration, tolerant | 6.06 gRMS, ≥1 min/axis | App. A.3 p96 | High |
| Qualification, intolerant | 13.65 gRMS, ≥5 min/axis or total acceptance time, whichever is greater | App. A.2 p95 | High |

**Trap:** some web templates quote "OCV within 0.1 %, capacity within 5 %, mass within 0.1 %" as the *before-versus-after* limit (e.g. https://www.tofupilot.com/templates/battery-cell-screening-with-vacuum **[S]**). In JSC-20793D, very similar numbers are the **cell-matching** criteria. The before-versus-after examples are 1 % and 3 %.

Nanoracks points to its own test plan, NR-SRD-139, which is not public. **[N]** Ask for it.

### 4.9 EMC and RF self-compatibility

- [SPX] §4.1.7.2 Table 4-9: maximum radiated emissions, with 6 dB margin by test or 12 dB by analysis already included. Notable notches: 33 dBµV/m by test at 1127–1327 and 1475–1675 MHz.
- EMC is **Advised** for containerised CubeSats in V11 (Table 6-2 p37). It was **REQUIRED** in October 2022 ([SPX22] Table 3-16 p21).
- No transmitting while mated. Open-air RF checkouts are prohibited at the SpaceX site ([SPX] §9.5.2 p56).
- [GEVS] §2.5.2.5.4.1 p2.5-53/54: run the mission sequence with the uplink 6 dB below the minimum link-budget level; run the transmitter in its most emissive mode with all equipment on. App. B adds a full-power transmit test and uplink-band noise measurement.
- [SMC] §8.3.3 p98–99: self-compatibility through flight antennas, no antenna hats.
- [ECSS] §6.5.5.3 p126: auto-compatibility with RF links in free space, anechoic chamber. [ESA-T] p21 leaves the CubeSat EMC approach to the project AIV plan.

### 4.10 Day-in-the-life and end-to-end communications

- [CS101] §6.9.1 p59–60: final flight software; integrator approves the procedure; normally before environmental tests; no code changes after. Minimum contents are in section 3.1 row 5.
- [SPX] §6.2: test-like-you-fly exceptions need approval. Software changes are acceptable if they do not affect power, deployment timing or inhibits.
- [GEVS] §2.9 p2.9-1; [ECSS] §6.5.1.4 p111–112; [SMC] §8.3.1.3 p96 (end-to-end before and after environments).
- [ESA-T] p20 marks the ECSS *mission test* "not applicable" for IOD CubeSats and covers mode changes and safe-mode recovery in functional tests. It keeps the **polarity test** for sensors, actuators and solar array.
- No primary source found gives a universal DITL **duration**. Do not ship "24 hours" as a requirement. **[N, M]**
- [GEVS] §2.3.4: 1000 h operating, 350 h failure-free, tailorable. App. B offers 500 h burn-in for CubeSats.

---

## 5. What must be compared before versus after

| Quantity | When | Limit | Source | Conf. |
|---|---|---|---|---|
| First-mode frequency | Pre/post each full-level vibration axis | <10 %, investigate >5 % (SpaceX); <5 % for modes >10 % effective mass (ECSS) | [SPX] Table 6-3; [ECSS] p118–119 | High |
| First-mode amplitude | same | <30 % (SpaceX); <20 % (ECSS) | same | High |
| Functional test | Before and after each environment and transport | Same limits; no unexplained trend | [ECSS] §6.5.1.2.1e p109, §4.3.5; [GEVS] §2.3.2–2.3.3 | High |
| Separation switches, inhibits | Before and after dynamic tests | Works, no inadvertent power | [SPX] §6.1.2 p34 | High |
| Separation system, mechanisms | After env. campaign (SpaceX); before and after (ECSS) | Actuates | [SPX] §6.1.1; [ECSS] §6.5.1.2.2d | High |
| Dimensions | Before and after env. testing | In spec both times | [CS101] §6.6 p57–58 | High |
| Mass, dimensions, clearances, torques | Post-test inspection | In spec | [SMC] §4.6.2 p28 | High |
| Battery OCV and mass | Before/after vibration and vacuum | <1 % (acceptance example) | [JSC] §6.4.3.3 j | High |
| Battery capacity | same | <3 % | same | High |
| Battery internal resistance | same | No before/after limit found | n/a | [N] |
| End-to-end comms | Before and after env. | Link closes | [SMC] §8.3.1.3 p96 | High |
| Visual condition, shatterables, coatings | After vibration | No damage | [CS101] §6.9.2; [JSSOD] §4.2 | High |
| Software version/hash | DITL to delivery | Identical, or change approved | [CS101] §6.9.1; [SPX] §6.2 | High; "hash" is our method [I] |

---

## 6. Eight draft templates

These use the app's plain-text import format. Values marked `EXAMPLE` in the body must be replaced from the user's ICD. Because the app has no computed fields, the operator types the shift or delta. Every template starts with a requirement-source step. That step is our design choice **[I]**; the numeric limits are sourced in section 4.

Order of value [I]: vibration, inhibits and timers, DITL, dimensional and fit check, mass properties, bakeout, battery, thermal vacuum functional.

### T1. Random vibration, containerised CubeSat, SpaceX example

```text
# Random Vibration with Pre/Post Low-Level Sine (SpaceX V11 containerised CubeSat example)

## Setup
### Record the requirement source [hold]
> WARNING: Levels are mission-specific. Replace every EXAMPLE limit with the value in your ICD.
EXAMPLE limits come from the SpaceX Rideshare Payload User's Guide V11, Tables 4-6, 6-2 and 6-3.
- Text: Governing document, revision and table
- Text: Approved random vibration level (gRMS) and duration
- Choose: Test category (Protoflight|Acceptance|Qualification)
- Choose: CubeSat is fully containerised per launch provider definition (Yes|No) = Yes
- Sign: conductor, qa

### Confirm test configuration
> CAUTION: No power-on, no RF transmission and no deployment are allowed during this test.
- Check: Batteries at flight-like state of charge
- Check: RBF and ground-only inhibits set per the approved test configuration
- Check: Pre-test functional test passed
- Text: Shaker, controller and accelerometer IDs with calibration due dates
- Photo: Setup showing accelerometer locations
- Sign: operator, qa

## Axis X (repeat this section for Y and Z)
### Pre-test low-level sine sweep
EXAMPLE sweep: at least 0.1 g, 3 oct/min or slower.
- Measure: X pre-test first-mode frequency >= 40 Hz
- Measure: X pre-test first-mode amplitude (g/g)
- Photo: X pre-test sweep plot

### Full-level random vibration [hold]
> WARNING: Clear the shaker area before applying full level.
Step up from low level. Abort if control goes out of tolerance.
- Measure: X achieved overall level = 5.01..6.13 gRMS
- Measure: X full-level duration = 60..66 s
- Check: No unplanned power-on, RF or deployment seen
- Photo: X achieved spectrum against specification and tolerance
- Sign: operator, conductor

### Post-test low-level sine sweep
Shift % = 100 x (post - pre) / pre, sign ignored.
- Measure: X post-test first-mode frequency >= 40 Hz
- Measure: X post-test first-mode amplitude (g/g)
- Measure: X first-mode frequency shift <= 10 %
- Measure: X first-mode amplitude shift <= 30 %
- Choose: Frequency shift above 5 % (No|Yes with root cause recorded)
- Photo: X post-test sweep plot
- Sign: operator, qa

## Post-test
### Inspect and test the unit
- Check: No loose parts, cracks or damaged cells or coatings
- Check: Post-test functional test passed with the same limits as before
- Check: Inhibits and separation switches still work
- Photo: All six faces after test
- Text: Anomalies and non-conformance numbers (write None if none)
- Sign: operator, qa
```

The 5.01–6.13 gRMS window is 5.57 ±10 % (tolerance from [GEVS] §2.4.2.3 and [ECSS] Table 4-1; SpaceX tolerance not checked). 60–66 s is 1 min −0/+10 % ([ECSS] Table 4-1). Use `<=` in the app means "up to and including", while the source says "<".

### T2. Thermal vacuum bakeout, NASA LSP example

```text
# Thermal Vacuum Bakeout (NASA LSP-REQ-317.01B example)

## Setup
### Record the requirement source [hold]
> WARNING: Do not exceed the lowest qualification temperature of any part, including the battery.
- Text: Governing document, revision and table
- Text: Lowest component upper temperature limit and the component name
- Choose: Bakeout option (70 C for 3 h|60 C for 6 h|Other approved)
- Sign: conductor, qa

### Install and instrument
- Check: Pre-test functional test passed
- Text: Thermocouple IDs, locations and calibration due dates
- Text: Stabilisation criterion from the approved test plan
- Photo: Thermocouple locations and unit in chamber

## Bakeout
### Pump down
- Measure: Chamber pressure before heating <= 0.0001 Torr

### Heat and stabilise
- Measure: Highest ramp rate <= 5 °C/min
- Text: Time stabilisation criterion was met (UTC)

### Dwell [hold]
> NOTE: These limits are for the 70 C option. Change them for the 60 C option.
- Measure: Lowest control temperature during dwell >= 70 °C
- Measure: Dwell time after stabilisation >= 3 h
- Measure: Highest chamber pressure during dwell <= 0.0001 Torr
- Photo: Temperature and pressure plot for the full run
- Sign: operator, qa

## Return to ambient
### Backfill and check
> CAUTION: Keep all surfaces above the dew point before backfilling.
- Measure: Lowest sensor temperature before backfill (°C)
- Check: Post-test functional test passed
- Check: Visual inspection shows no damage or deposits
- Photo: Unit after bakeout
- Sign: operator, qa
```

### T3. Thermal vacuum cycling with functional tests

```text
# Thermal Vacuum Cycling with Hot and Cold Functional Tests

## Setup
### Record the approved profile [hold]
> WARNING: Temperatures, cycles, dwell and stabilisation are mission-specific. There is no universal CubeSat value.
- Text: Governing document and revision
- Measure: Hot plateau target (°C)
- Measure: Cold plateau target (°C)
- Measure: Number of vacuum cycles required (cycles)
- Text: Stabilisation criterion, with its source
- Text: Required dwell and pressure limit
- Sign: conductor, qa

### Baseline before closing the chamber
- Check: Reduced functional test passed in the chamber configuration
- Photo: Thermocouple locations

## Cycle (repeat for each cycle)
### Hot plateau
- Text: Time stabilised and time dwell ended (UTC)
- Measure: Control temperature at end of dwell (°C)
- Measure: Chamber pressure (Torr)
- Choose: Hot functional test (Pass|Fail|Not required this cycle)

### Cold plateau
- Text: Time stabilised and time dwell ended (UTC)
- Measure: Control temperature at end of dwell (°C)
- Measure: Chamber pressure (Torr)
- Choose: Cold functional test (Pass|Fail|Not required this cycle)

## Switch-on and close-out
### Hot and cold turn-on [hold]
- Choose: Hot turn-on from off (Pass|Fail) = Pass
- Choose: Cold turn-on from off (Pass|Fail) = Pass
- Sign: operator, qa

### Return to ambient
> CAUTION: Keep all sensors above the dew point before backfilling.
- Check: Final functional test passed with the baseline limits
- Photo: Full temperature and pressure history
- Sign: operator, qa
```

### T4. Mass properties, 3U CDS example

```text
# Mass and Centre of Gravity (3U, CDS 14.1 example)

## Setup
### Record limits and configuration [hold]
> WARNING: Your dispenser limit overrides CDS. The Nanoracks 3U limit is 4.80 kg.
- Text: Governing document, revision and table
- Text: Items installed that will not fly (write None if none)
- Text: Flight items not installed (write None if none)
- Text: Scale ID and calibration due date
- Sign: operator, qa

## Measurement
### Weigh the unit
- Check: Scale zeroed and reference mass checked
- Measure: Reading 1 (kg)
- Measure: Reading 2 (kg)
- Measure: Mass of non-flight items (kg)
- Measure: Flight mass after adjustments <= 6.00 kg
- Photo: Unit on scale with reading visible

### Centre of gravity from geometric centre
- Choose: Method (Measured|Calculated from as-built CAD)
- Measure: CG X = -2..2 cm
- Measure: CG Y = -2..2 cm
- Measure: CG Z = -7..7 cm
- Text: Coordinate frame and CAD revision
- Sign: operator, qa
```

### T5. Dimensional inspection and fit check, 1U example

```text
# Dimensional Inspection and Dispenser Fit Check (1U example)

## Setup
### Prepare the unit
> NOTE: Do this before and after environmental testing.
- Text: Governing drawing and revision
- Choose: Inspection point (Before environmental tests|After environmental tests|Final before integration)
- Text: Caliper ID and calibration due date
- Check: Wrist strap grounded and RBF pin installed

## Inspection
### Rail widths
Measure at top, middle and bottom on all four sides. Record the extremes.
- Measure: Smallest rail-to-rail width >= 99.9 mm
- Measure: Largest rail-to-rail width <= 100.1 mm

### Rail lengths
Do not rest the calipers on springs or switches.
- Measure: Shortest rail length >= 113.4 mm
- Measure: Longest rail length <= 113.6 mm

### Standoffs, protrusions and rails
- Measure: Smallest standoff side >= 6.5 mm
- Measure: Largest protrusion past rail plane <= 6.5 mm
- Measure: RBF pin protrusion <= 6.5 mm
- Check: Every rail reads open loop on a multimeter
- Check: Separation springs and switches are flush when pressed
- Photo: All six faces
- Sign: operator, qa

## Fit check
### Insert into dispenser or gauge [hold]
- Text: Dispenser or gauge model and serial number
- Choose: Slides fully in and out without binding (Yes|No) = Yes
- Choose: Switches stay pressed when stowed (Yes|No) = Yes
- Photo: Unit stowed
- Sign: operator, qa
```

### T6. Inhibits, RBF, separation switches and timers, CDS example

```text
# Inhibit, RBF, Separation Switch and Timer Verification (CDS 14.1 timer example)

## Setup
### Record the requirement source [hold]
> WARNING: A software timer is not an inhibit.
- Text: Governing document, revision and clauses
- Text: Required RF silence and deployable delay
- Text: Flight software version and hash
- Check: RF output goes to a load or licensed shielded setup
- Sign: conductor, qa

## Inhibits
### Verify RBF and each inhibit alone
Open one inhibit at a time with the others closed. Repeat for each inhibit.
- Choose: RBF installed keeps the unit unpowered (Yes|No) = Yes
- Choose: Inhibit 1 alone blocks the hazard (Yes|No) = Yes
- Choose: Inhibit 2 alone blocks the hazard (Yes|No) = Yes
- Choose: Inhibit 3 alone blocks the hazard (Yes|No|Not required by ICD) = Yes
- Measure: Bus voltage with all switches pressed (V)
- Photo: Oscilloscope trace or boot log
- Sign: operator, qa

## Timers
### Release switches and time events
- Text: Switch release time (UTC)
- Measure: Release to first deployable command >= 30 min
- Measure: Release to first RF output >= 45 min
- Photo: Timer log or recorder trace

### Re-press the switch before the timer ends [hold]
- Choose: Unit powers off and returns to pre-launch state (Yes|No) = Yes
- Choose: Timer restarts from zero on next release (Yes|No) = Yes
- Sign: operator, qa
```

### T7. Flight battery acceptance, JSC-20793D example

```text
# Flight Battery Acceptance (JSC-20793 Rev D COTS example)

## Setup
### Record identity and limits [hold]
> WARNING: Stop at any swelling, smell, heat or leakage. Follow the site battery emergency plan.
- Text: Cell or pack part number, lot and serial number
- Text: Approved test plan, vibration level and vacuum level
- Text: Rest time and temperature for OCV readings
- Sign: conductor, qa

## Baseline
### Baseline measurements [hazard]
- Measure: Baseline OCV (V)
- Measure: Baseline mass (g)
- Measure: Baseline capacity (Ah)
- Measure: Baseline internal resistance (mΩ)
- Check: No dents, leaks, swelling or damaged seals
- Photo: Battery and label

## Vibration
### Vibrate and recheck [hazard]
EXAMPLE for lithium types intolerant of internal shorts: 9.65 gRMS, 1 min per axis or longer.
- Measure: Achieved level (gRMS)
- Measure: Shortest axis duration >= 60 s
- Measure: OCV change from baseline <= 1 %
- Measure: Mass change from baseline <= 1 %
- Measure: Capacity change from baseline <= 3 %
- Measure: Internal resistance after vibration (mΩ)
- Sign: operator, qa

## Vacuum
### Vacuum exposure and recheck [hazard] [hold]
- Choose: Exposure type (Pressurised use at 0.1 psi for 6 h|Thermal vacuum below 1e-4 Torr)
- Text: Achieved pressure, temperature and duration
- Measure: Final OCV change from baseline <= 1 %
- Measure: Final mass change from baseline <= 1 %
- Measure: Final capacity change from baseline <= 3 %
- Check: No swelling or leakage
- Photo: Battery after test
- Sign: operator, qa
```

### T8. Day-in-the-life with end-to-end communications

```text
# Day in the Life and End-to-End Communications

## Setup
### Freeze the configuration [hold]
> NOTE: Do not change flight code after this test without a documented retest decision.
- Text: Flight software version and hash
- Text: Ground software version
- Text: Integrator approval reference for this procedure
- Text: Planned duration and orbits simulated, with source
- Text: Test-like-you-fly exceptions and approvals (write None if none)
- Check: RF test is licensed, shielded or cabled
- Sign: conductor, qa

## Deployment sequence
### Simulate deployment
- Text: Switch release time (UTC)
- Choose: Separation switches started the sequence (Yes|No) = Yes
- Text: Time of first deployable release (UTC)
- Text: Time of first transmission (UTC)
- Measure: Release to first deployable >= 30 min
- Measure: Release to first transmission >= 45 min
- Photo: Time-stamped log

## Mission operations
### First contact and commanding
- Choose: Ground station decodes beacon (Yes|No) = Yes
- Choose: Uplink command accepted and confirmed (Yes|No) = Yes
- Measure: Uplink level below minimum link budget >= 6 dB
- Choose: Payload data received and checked (Yes|No) = Yes

### Modes, power and recovery
- Choose: All planned mode changes completed (Yes|No) = Yes
- Choose: Safe mode entry and recovery (Pass|Fail) = Pass
- Measure: Lowest battery voltage (V)
- Choose: Receiver degraded by other equipment (No|Yes) = No

## Close-out
### Review the run [hold]
- Text: Unexpected resets and anomalies (write None if none)
- Photo: Full telemetry plot
- Sign: operator, conductor, qa
```

The 6 dB line follows [GEVS] §2.5.2.5.4.1. It is GSFC practice, not a CubeSat launch requirement.

---

## 7. Product gaps these requirements expose [I]

In priority order:

1. **Compared fields:** baseline, post value, automatic % change and limit. Needed by T1 and T7, and by nearly every report.
2. **Data-file attachments** (CSV, PDF, controller plots), not only photos. Integrators ask for plots and logs.
3. **Requirement reference per field:** document, revision, clause, and "example" or "approved" status. It should block release while an example limit is still in use.
4. **Elapsed time between two timestamps**, for RF silence, deployable delay and dwell.
5. **Repeat blocks** for axes, cycles and serial numbers.
6. **Configuration lock:** record software hash and rework since last test on the unit.
7. **Strict inequality** (`<` against `<=`) in limits. Both currently import as inclusive.

---

## 8. Traps: misquoted or superseded values

1. **"Protoflight is always MPE + 3 dB."** Not for a fully containerised CubeSat under SpaceX V11: it is MPE. This was also true in October 2022 ([SPX22] Table 3-16 p21).
2. **"Protoflight lasts 1 minute."** LSP and SMC say 2 minutes per axis.
3. **"GEVS 14.1 gRMS is the CubeSat level."** It is a generalised *component qualification* level for unknown environments.
4. **"GEVS limits frequency shift to 5 %."** No such number found. ECSS has 5 %; SpaceX has 10 % with investigation above 5 %.
5. **"All CubeSats wait 45 minutes for RF."** ISS routes use 30 min; SpaceX uses a table plus band holds.
6. **"1.33 kg per U" and "3U = 4 kg."** CDS Rev 13. CDS 14.1 is 2 kg per U. The dispenser limit wins.
7. **LSP's −14…+71 °C, 4 cycles** is for the *dispenser*, not the CubeSat.
8. **"Bakeout is always required."** Nanoracks says it is not. LSP may waive.
9. **TML and RML are not the same.** SpaceX uses RML, which removes water vapour.
10. **"0.1 % OCV change"** is a cell-*matching* figure, not a before/after limit.
11. **Torr and hPa mix-ups:** ECSS 1×10⁻⁵ hPa is stricter than GEVS 1×10⁻⁵ Torr.
12. **SpaceX: EMC was required for containerised CubeSats in 2022 and is advised in V11.** Mirrors of old guides are common. Always record the version.
13. **GEVS Rev A** is superseded by Rev B, although CDS 14.1 still cites 7000A.
14. **LSP-REQ-317.01 file named "01A" is Rev B.**
15. **Nanoracks "6U" is 1×6**, not the 2×3 CDS 6U. Rev "-" (2018) is still circulating; Rev A is current.
16. **A timer is not an inhibit.** CDS asks for one switch or more; Nanoracks asks for three or more.
17. **SpaceX risk acknowledgement** goes in the verification summary report. research/06 describes a signed risk-acceptance letter; check it against V11 §6.4.

---

## 9. Not confirmed

- ISISPACE dispenser requirements; Exolaunch vibration, bakeout and timer values (none public).
- Nanoracks battery test plan NR-SRD-139 (not public).
- ASTM E595 conditions (125 °C, 24 h): not read in a primary source.
- CDS 14.1 App. B drawing dimensions, especially 6U and 12U lengths: images, not read.
- A primary source for DITL duration; a before/after limit for battery internal resistance.
- SpaceX control tolerances for random vibration: not checked.
- SpaceX contract due dates: in each customer's statement of work.
- Whether SMC-S-016 has a restricted-distribution successor.
