# 08 — OpenC3 COSMOS integration and legal questions

*Research date: 21 December 2026. **This is not legal advice.** It is a plain-English research summary for planning. Before launch, run the licence, trademark and export-control points past a lawyer and your university's export control office or tech-transfer office.*

Labels used below: **[Fact]** means checked directly against a primary source (a licence file, the GitHub API, the regulation text). **[Inference]** means my reading or judgement.

---

## Summary: what matters most

1. **COSMOS is no longer AGPL.** [Fact] COSMOS 7 (released March 2026) moved from AGPL-3.0 to the **"OpenC3 Builder's License"**. That licence is *source-available*, not open source. It is based on the Elastic License 2.0 and it forbids (a) offering COSMOS "as any part of a hosted or managed service", (b) distributing changes commercially, and, since October 2026, (c) using the software "to develop, offer, or support a competing product" ([LICENSE.md](https://github.com/OpenC3/cosmos/blob/main/LICENSE.md), [PR #3991](https://github.com/OpenC3/cosmos/pull/3991)). The official Python and Ruby client libraries are under the same licence ([PyPI `openc3`](https://pypi.org/pypi/openc3/json) lists `LicenseRef-OpenC3-Builders-License`; the [gem](https://rubygems.org/gems/openc3) lists "OpenC3"). The current version is v7.7.0, released 18 Dec 2026 ([releases](https://github.com/OpenC3/cosmos/releases)).
2. **What this means for us** [Inference]: talk to COSMOS **only over its network API, with our own small client**. Do not import the `openc3` packages, copy COSMOS code into our repo, or offer hosted COSMOS. Ask OpenC3 for a short written confirmation that a procedure tool which integrates over the API is not a "competing product". That clause is new, it is undefined, and OpenC3's Enterprise edition now has its own script review and approval workflow, so the overlap is real.
3. **Open Ingenium already shows the safe pattern.** [Fact] Its `ingenium-lib-cosmos` (Apache-2.0, alpha) talks to COSMOS through plain HTTP JSON-RPC using the `requests` library. It has no dependency on COSMOS code.
4. **Use a generic "telemetry adapter" interface.** CubeSat teams use COSMOS, YAMCS (AGPL), F´ GDS (Apache-2.0) and others. COSMOS should be just the first adapter.
5. **Licence for our project: Apache-2.0** (recommended). It matches Open Ingenium, gives users a patent grant, and does not scare away the startups and primes that ban AGPL. OpenC3 itself said that "a lot of big companies won't touch anything that is AGPL licensed" ([comment](https://github.com/OpenC3/cosmos/pull/2716)).
6. **Crediting JPL/Caltech:** keep the Apache LICENSE file and carry forward the `ui` repo's NOTICE line, "Copyright (c) Jet Propulsion Laboratory, California Institute of Technology", together with "U.S. Government sponsorship acknowledged." Suggested text is in B3. Do **not** name the product "Ingenium", and do not imply that JPL, NASA, OpenC3 or Epsilon3 endorses it.
7. **Epsilon3:** you cannot use its name as your brand, logo or look. A factual line such as "an open-source alternative to Epsilon3" is generally fine under US nominative fair use. **Key catch:** Epsilon3's customer licence forbids using its service or documentation "to build a competitive product" and forbids copying "any part, feature, function or user interface". Anyone bound by that licence should not use their access to build ours.
8. **Export control:** publicly released open-source code is generally outside the EAR and ITAR. The real risk is **user content**: spacecraft procedures, telemetry dictionaries and test data can be controlled technical data. Make self-hosting the default, keep real procedures out of the public repo, and do not run a public hosted service for controlled data in version 1.

---

# PART A — OpenC3 COSMOS integration

## A1. What COSMOS is today, and its licence

**What it is.** [Fact] OpenC3 COSMOS is a command-and-control ("ground system") suite for spacecraft and test hardware. It talks to hardware, decodes telemetry, sends commands, checks limits, logs data, and runs scripts. It began life as Ball Aerospace COSMOS. The current release is **v7.7.0 (18 Dec 2026)**, and COSMOS 7 launched on 27 March 2026 ([news](https://openc3.com/news/cosmos-7-launch)).

**Architecture** [Fact, from [compose.yaml](https://github.com/OpenC3/cosmos/blob/main/compose.yaml)]: COSMOS runs as a set of Docker containers:
- `openc3-cosmos-cmd-tlm-api`: the main API (Ruby on Rails)
- `openc3-cosmos-script-runner-api`: runs scripts
- `openc3-operator`: runs the microservices that talk to hardware
- `openc3-redis` and `openc3-redis-ephemeral`: live state
- `openc3-tsdb`: a QuestDB time-series database, new in 7.x
- `openc3-buckets`: S3-compatible storage, which switched from MinIO to **versitygw** in 7.0 ([v7.0.0 notes](https://github.com/OpenC3/cosmos/releases/tag/v7.0.0))
- `openc3-traefik`: the web proxy
- `openc3-cosmos-init`

The backend is Ruby plus Python, the frontend is Vue, and WebSockets run through ActionCable/AnyCable.

**Editions** [Fact]:
- **Core** is free.
- **Enterprise** starts at about $35K per year per project ([pricing](https://openc3.com/pricing)). It adds user accounts and role-based access through Keycloak/SSO, LDAP, an audit log, scheduling and automation, critical-command approval by 1 to 10 distinct users ([docs](https://docs.openc3.com/docs/configuration/command)), and, since 7.3, a script lifecycle of "In Development → In Review → Approved" with version history ([Script Runner docs](https://docs.openc3.com/docs/tools/script-runner)).

**Licence: verified exactly** [Fact]:
- **Up to v6.10.x:** AGPL-3.0 with Section 7 addendums. You had to preserve OpenC3/Ball notices on UIs and files, mark modified files, and the addendums made trademark terms explicit ([v6.10.6 LICENSE.txt](https://github.com/OpenC3/cosmos/blob/v6.10.6/LICENSE.txt)). OpenC3 says there will be no more v6 releases unless a paying customer needs one ([issue #2946](https://github.com/OpenC3/cosmos/issues/2946)).
- **v7 onward:** the licence was first drafted in January 2026 as a "Non-Commercial License". It was changed in February 2026 to the "Builder's License" and became "Builder's License V2" in October 2026 ([commit history](https://github.com/OpenC3/cosmos/commits/main/LICENSE.md)). Current limitations, verbatim:
  - "You may not provide the software or its functionality to third parties as any part of a hosted or managed service."
  - "You may not distribute any changes made to the software on a commercial basis."
  - "You may not alter, remove, or obscure any licensing, copyright, or other notices…"
  - "You may not use the software, or any portion or modification of it, to develop, offer, or support a competing product."
- The licence also includes a contributor licence grant to OpenC3 and Delaware governing law, and it states that it is "based on the Elastic License 2.0".
- OpenC3's own explanation: "We primarily changed the license such that all plugins in the new App Store don't have to be AGPL compliant… The new license isn't viral… Basically no hosting, and no forking/modifying our code as part of a business… This doesn't cover plugins" ([PR #2716 comment](https://github.com/OpenC3/cosmos/pull/2716)). The [licences doc](https://docs.openc3.com/docs/meta/licenses) describes a tri-licence: Builder's, Evaluation & Education (used for their CFDP plugin), and Commercial.
- **Inconsistency to note:** the pricing page still calls Core "copyleft open source" ([pricing](https://openc3.com/pricing)). The LICENSE file in the repo is what counts.

**Is our app a derivative work if it only talks to COSMOS over the network?** [Inference]
- The usual reading under both the AGPL and Elastic-style licences is that **separate programs which communicate over a network or API are not derivative works** of each other. The [FSF's GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html#MereAggregation) draws the line at programs that are combined into one, as opposed to programs that communicate "at arms length". Under the AGPL (v6, and YAMCS/SatNOGS today), our app would not become AGPL just by sending JSON-RPC requests.
- Under the AGPL era, OpenC3 treated **plugins** (code loaded into COSMOS) as AGPL. That is why they changed the licence. Under v7, they say plugins are free of virality.
- **The new risk is not virality. It is the use-based clauses.** The Builder's licence controls how you *use* the software, not just how you copy it:
  - If we `pip install openc3` inside our app, we are "using the software". If we then offer our app as a hosted service, or OpenC3 decides our app is a "competing product", we would be in breach.
  - Even testing our integration against a local COSMOS during development could arguably be "using the software… to develop" a competing product, *if* our product were considered competing.
  - Whether a procedure-execution tool "competes" with COSMOS is undefined. COSMOS Enterprise's script approval workflow and Script Runner overlap with part of our scope.
- **Recommendations:**
  1. Write our own thin client (HTTP plus WebSocket) from the public API documentation. Do not import `openc3`.
  2. Never bundle COSMOS code, images or plugins in our repo.
  3. Do **not** build our integration as a COSMOS plugin.
  4. Each team runs its own COSMOS under its own licence. We never host COSMOS for anyone.
  5. Email sales@openc3.com (the address in the licence) and ask for written confirmation that "a free, Apache-licensed procedure-authoring and execution tool that integrates with COSMOS through its documented API is not a competing product". This takes one email and removes the biggest uncertainty.

## A2. The integration surface

**JSON-RPC API** [Fact, [docs](https://docs.openc3.com/docs/development/json-api)]:
- Send `POST` requests to `http(s)://<cosmos-host>:2900/openc3-api/api`. The body uses "relaxed" JSON-RPC 2.0: parameters are positional only, there is no batching, and the scope goes in `keyword_params`. Example: `{"jsonrpc":"2.0","method":"tlm","params":["INST HEALTH_STATUS TEMP1"],"id":2,"keyword_params":{"scope":"DEFAULT"}}`.
- Related endpoints: `/script-api/...` controls Script Runner, and `/openc3-api/cable` is the streaming WebSocket.

**Authentication** [Fact]:
- **Core** has one shared password. You exchange it at `/openc3-api/auth/verify` for a token, then send `Authorization: <token>`. Since v7.0, plaintext passwords are no longer accepted directly on the API.
- **Enterprise** uses Keycloak OpenID Connect. You fetch a token from `/auth/realms/openc3/protocol/openid-connect/token`, send `Authorization: Bearer <token>`, and refresh it as needed. Service accounts can use client-credentials.
- Sources: the COSMOS [Python authentication module](https://github.com/OpenC3/cosmos/blob/main/openc3/python/openc3/utilities/authentication.py) and Ingenium's [cosmos.py](https://github.com/OpenIngenium/ingenium-lib-cosmos/blob/main/ing_lib_cosmos/cosmos.py).
- [Inference] With Core, everyone shares one identity. **Our app must record *who* did what**, because COSMOS Core cannot.

**Key calls** [Fact, from [tlm_api.py](https://github.com/OpenC3/cosmos/blob/main/openc3/python/openc3/api/tlm_api.py), [limits_api.py](https://github.com/OpenC3/cosmos/blob/main/openc3/python/openc3/api/limits_api.py) and the [scripting guide](https://docs.openc3.com/docs/guides/scripting-api)]:

| Need | Server API method(s) |
|---|---|
| Read a value | `tlm` (converted), `tlm_raw`, `tlm_formatted` |
| Read many values plus their limit state | `get_tlm_values`, `get_tlm_packet` (returns name, value and limits state) |
| Limits | `get_limits`, `get_out_of_limits`, `get_overall_limits_state`, `limits_enabled`, `get_limits_events` |
| Send a command | `cmd`, `cmd_no_hazardous_check`, `cmd_no_range_check`, `cmd_no_checks`, `get_cmd_hazardous` |
| Command bookkeeping | `get_cmd_time`, `get_cmd_cnt` |
| Packet subscription | `subscribe_packets` / `get_packets` |

**Important detail** [Fact]: `check()`, `wait()` and `wait_check()` are **client-side helpers** in the Python library ([api_shared.py](https://github.com/OpenC3/cosmos/blob/main/openc3/python/openc3/script/api_shared.py)). They are not server methods. Our app would write its own comparisons, which is good, because then the limits logic lives in our audited code.

Hazardous commands work like this: the server rejects a plain `cmd` with a `HazardousError`. The official client then asks the operator for confirmation and resends using `cmd_no_hazardous_check` ([commands.py](https://github.com/OpenC3/cosmos/blob/main/openc3/python/openc3/script/commands.py)).

**Streaming** [Fact, [docs](https://docs.openc3.com/docs/development/streaming-api)]: an ActionCable WebSocket at `/openc3-api/cable`, on channel `StreamingChannel`. You `add` item keys such as `DECOM__TLM__INST__ADCS__Q1__CONVERTED`. With no `start_time` you get live data; with a `start_time` you get history followed by live data. Results arrive in batches of up to 100.

**Sketch of how a procedure step would work** [Inference; design only]:

(a) **Read a telemetry point and check it against limits**
1. The step definition says: `BATT VOLTAGE` must be within 7.0–8.4 V, and gives the source adapter and the specific point.
2. Our server calls `get_tlm_values` (or subscribes over the stream so the operator sees a live value).
3. Our code compares the value with the step's limits, and optionally also shows COSMOS's own limit colour.
4. The step shows PASS or FAIL. The operator signs off, or raises a deviation or redline if it failed.

(b) **Send a command with operator confirmation**
1. The step holds a command template, e.g. `EPS SET_HEATER with STATE 'ON'`.
2. Our app calls `get_cmd_hazardous`. The operator clicks "Send". If the command is hazardous, a second confirmation appears, optionally requiring a second named person.
3. Only then do we call `cmd` (or `cmd_no_hazardous_check` *after* our own confirmation).
4. We read back `get_cmd_cnt` or the relevant telemetry to verify the command took effect.

(c) **Log everything into the as-run record**
- Every request and response is written to the run's append-only event log with a timestamp, the named user, the step ID, the COSMOS host and scope, the command string, the raw and converted values, the limits used, and the result. Each entry is hash-chained to the previous one.
- The as-run PDF is generated from this log.

## A3. COSMOS Script Runner and Suite Runner: complement, don't duplicate

[Fact] Script Runner edits and runs Ruby or Python scripts with step, pause, breakpoints and retry. "Suite" files organise scripts into Suite → Group → Script with pause, continue or abort on error. Enterprise adds script review and approval plus version history ([docs](https://docs.openc3.com/docs/tools/script-runner)).

[Inference] Script Runner is **code-first and automation-first**. Our product is **people-first**. Most integration and test steps are manual: torque this, inspect that, attach a photo, two people sign. On top of that, our product adds named sign-offs, redlines, approvals of human-readable procedure versions, and an as-run PDF. Neither Core nor Enterprise targets that.

The best way to complement it is to let a step **call an existing COSMOS script** and record the outcome, rather than re-implementing scripting. Ingenium already does this: it locks and runs scripts via `/script-api/<path>/run`, then monitors or halts them ([cosmos.py](https://github.com/OpenIngenium/ingenium-lib-cosmos/blob/main/ing_lib_cosmos/cosmos.py)). Teams keep their automation in COSMOS and wrap it in a controlled, signed procedure in our tool.

## A4. How Open Ingenium integrates with COSMOS

[Fact, via the GitHub API]:

**`ingenium-lib-cosmos`**
- Apache-2.0, "Development Status :: 3 - Alpha", 10 commits, last push 15 Oct 2026.
- One 1,646-line module, `ing_lib_cosmos/cosmos.py`, plus tests. It has a PyPI publish workflow.
- Dependencies are only `requests`, `urllib3` and JPL's own `ingenium-lib` ([pyproject.toml](https://github.com/OpenIngenium/ingenium-lib-cosmos/blob/main/pyproject.toml)). **It bundles no COSMOS (AGPL or Builder's) code.**
- It implements:
  - Core and Enterprise (Keycloak) authentication with token refresh
  - `send_command` (mapped to `cmd` or `cmd_no_checks`)
  - `get_telemetry` (`tlm`) and `query_telemetry` (`get_tlm_values`)
  - `get_cmd_time` and `get_cmd_cnt`
  - Script Runner start, monitor and halt
  - helpers that translate Ingenium "verify" conditions into telemetry queries
- I found no WebSocket streaming code. It polls.

**`execution_server`**
- A Python Tornado service that runs step types: `CMD`, `MANUAL_INPUT`, `VERIFY_EHA`, `WAIT_EHA`, `BUS_1553`, `CUSTOM_SCRIPT` and others ([README](https://github.com/OpenIngenium/execution_server)).
- Its core library is built around JPL's AMPCS ground system (e.g. `venue_ampcs_address`). COSMOS support appears to come through the separate library and custom scripts. [Inference]

**`venue-agent` / `venue-agent-ampcs`**
- A REST "venue" abstraction that "connects a project's mission control software with Ingenium". AMPCS is the one implemented wrapper. The Open Ingenium docs say this removed the hard AMPCS dependency in R15.0 ([license page](https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/license.md)).

**Takeaway** [Inference]: Ingenium's COSMOS approach (a pure-HTTP client) is exactly the right *licence* pattern. Its code is small and Apache-licensed, so we could borrow or port it with attribution. It is alpha-quality and has no streaming, though, so expect to extend it.

## A5. Other ground systems and a generic adapter

| System | Licence | Notes |
|---|---|---|
| YAMCS | **AGPL-3.0** ([repo](https://github.com/yamcs/yamcs), v5.14.3) | Popular in Europe and with CubeSat teams. Talking to its REST/WebSocket API from a separate program is generally not a derivative work [Inference]. Check the licence of any client library before bundling it. |
| F´ (F Prime) and its GDS | **Apache-2.0** ([fprime](https://github.com/nasa/fprime), [fprime-gds](https://github.com/nasa/fprime-gds)) | Flight software framework with a ground system, widely used by university CubeSats. |
| NASA Open MCT | **Apache-2.0** ([LICENSE](https://github.com/nasa/openmct/blob/master/LICENSE.md)) | A display/dashboard framework, not a commanding system. Useful for embedding plots. |
| NASA cFS Ground System | Apache-2.0 ([repo](https://github.com/nasa/cFS-GroundSystem)) | Basic ground tool for cFS. |
| SatNOGS | **AGPL-3.0** ([client](https://gitlab.com/librespacefoundation/satnogs/satnogs-client)) | A ground-station *network* for receiving downlinks. Relevant after launch, not for lab integration and test. |

**Recommendation** [Inference]: define one small `TelemetryAdapter` interface in our code:
- `listPoints()` / `listCommands()` (dictionary)
- `read(points)` / `subscribe(points)`
- `getLimits(point)`
- `isHazardous(cmd)` / `send(cmd, confirmedBy)`
- `runScript(name)` (optional)

Build COSMOS first, add a "manual entry" adapter (which is effectively the default), then add YAMCS and F´ later. This is the same idea as Ingenium's venue-agent and keeps us neutral across ground systems.

---

# PART B — Legal

## B1. Naming and trademarks

**Epsilon3's marks.**
- [Partly verified] A third-party aggregator lists a December 2023 USPTO application by EPSILON3, Inc. (Santa Monica) for SaaS "for organizing, planning, managing and executing businesses' manufacturing and operations" ([Legalhoop listing via search](https://www.legalhoop.com/trademark/daily?fd=12/18/2023&pn=24)). I could not open the official record because the USPTO and aggregator sites blocked automated access.
- **Action:** search "EPSILON3" at the [USPTO Trademark Search](https://tmsearch.uspto.gov/) (the old TESS system has been replaced).
- [Inference] Registration does not change the advice. Unregistered marks are also protected against confusing use under US law (Lanham Act §43(a)).

**What we may not do:**
- use "Epsilon3", "E3", or a confusingly similar name (e.g. "Epsilon4", "OpenEpsilon", "Delta3")
- use its logo or colour scheme, or copy its distinctive UI layout ("trade dress")
- imply any affiliation with Epsilon3

**Comparative mention is generally OK.** [Fact/law] US courts allow *nominative fair use*: you may name a competitor's product to refer to it, as long as (1) the product is not readily identifiable without the name, (2) you use only as much of the mark as needed (plain text, no logo), and (3) you do nothing to suggest sponsorship or endorsement. This test comes from *New Kids on the Block v. News America* (9th Cir. 1992), the circuit covering California ([Harvard summary](https://cyber.harvard.edu/metaschool/fisher/domain/tmcases/newkids.htm)). Other circuits apply it differently ([Harrigan IP overview](https://harriganip.com/blog/nominative-fair-use-trademark-law/)).

Practical guidance:
- "An open-source alternative to Epsilon3-style procedure tools" or "for teams who can't afford tools like Epsilon3" in plain text is fine.
- Add "Epsilon3 is a trademark of Epsilon3, Inc.; this project is not affiliated with it."
- Avoid "Epsilon3" in the product name, domain, repo name or ads keywords.
- Make no false performance or comparison claims.

**Epsilon3's customer licence (important).** [Fact, document attributed to Epsilon3; PDF metadata dated May 2025] An Epsilon3 Software and Services License Agreement ([PDF](https://d7umqicpi7263.cloudfront.net/eula/-DfH-epIkUYOS_fm_Umx1U9YMTkujFZeMTBDCCl5B0A)), §3.4, bars customers from:
- "(g) copy the Services or Documentation or any part, feature, function or user interface thereof"
- "(h) access or use any Services or Documentation in order to build a competitive product or service"
- "(i) use web scraping…"

[Inference] Anyone on the team who has used Epsilon3 under this agreement (for example through an employer or a free trial) should not use that access, or non-public Epsilon3 docs, to design our product. Base the design on public marketing pages, public reviews, NASA/industry practice and Open Ingenium. Ideas and general functionality are not protected by copyright, but contract terms can still bind the people who signed them.

**"Ingenium".**
- [Fact] Apache-2.0 §6 grants **no** trademark rights ([licence text](https://www.apache.org/licenses/LICENSE-2.0)).
- I found no JPL/Caltech registration for "Ingenium", but many third-party "INGENIUM" marks exist (e.g. [serial 97214027](https://uspto.report/TM/97214027), "Ingenium Technologies").
- Using "Open Ingenium" as our name would also suggest JPL/NASA endorsement. Federal law separately bars using "NASA" in a way that falsely implies NASA's connection or endorsement ([51 U.S.C. §20141](https://www.law.cornell.edu/uscode/text/51/20141)).
- **Recommendation:** choose a new, distinct name, and say "based on Open Ingenium (JPL/Caltech)" only in the credits.

**How to check a name** (about one hour, free):
1. [USPTO Trademark Search](https://tmsearch.uspto.gov/): look for exact and similar marks in Class 9 (downloadable software) and Class 42 (SaaS).
2. A web search for "<name> software" and "<name> aerospace".
3. GitHub organisation and repo names, and npm and PyPI package names.
4. Domain availability (.org/.dev/.io).

Optional: register the name later. A USPTO filing costs a few hundred dollars per class.

## B2. Licence choice for our project

**If we fork or borrow Apache-2.0 code, our obligations** [Fact, [Apache-2.0 §4](https://www.apache.org/licenses/LICENSE-2.0)]:
- (a) give recipients a copy of the licence
- (b) put "prominent notices" in any **modified files** stating that we changed them
- (c) keep all existing copyright, patent, trademark and attribution notices
- (d) if the original has a **NOTICE** file, include its attribution notices in our NOTICE file. We may add our own lines.
- We may license our own changes under different terms, as long as we still follow Apache for the original code.

**Options compared** [Inference]:

| | Apache-2.0 | AGPL-3.0 | MIT |
|---|---|---|---|
| Startup and prime adoption | Best. Accepted almost everywhere. | Worst. Many firms ban it outright (OpenC3 cited this when leaving AGPL). | Very good |
| Stops a closed SaaS fork | No | **Yes.** Network users must be offered the source. | No |
| Patent grant from contributors | **Yes** | Yes | No explicit grant |
| Fits forked Ingenium code | Same licence, simplest | Allowed one way (Apache code can go into GPLv3/AGPLv3 projects, [ASF](https://www.apache.org/licenses/GPL-compatibility.html)), but the result is a mixed-licence codebase | Ingenium portions must stay Apache anyway |
| GPLv2 compatibility | No (FSF view, [ASF](https://www.apache.org/licenses/GPL-compatibility.html)) | n/a | Yes |

**Recommendation: Apache-2.0.**
- It is the same as upstream, so there is no licence mixing.
- It includes a patent grant and patent-retaliation clause, which reassures companies.
- It maximises adoption by the startups and CubeSat teams we are targeting.
- University tech-transfer offices understand it, and it is the licence JPL's own policy recommends ([PDS/JPL OSS policy](https://nasa-pds.github.io/collaborate/jpl-pds-oss-policy.html)).

The trade-off is that someone, Epsilon3 included, could build a closed hosted version on our code. If that worries you more than adoption does, AGPL-3.0 is the alternative. That is a decision only you can make. Use a lightweight **DCO** ("Signed-off-by") for contributions rather than a CLA, to keep contributing simple.

## B3. Crediting Open Ingenium and Caltech properly

**What the repos actually contain** [Fact, checked via the GitHub API]:
- **LICENSE files:** `ui`, `core_server`, `archive`, `deployment`, `ingenium-lib-cosmos`, `venue-agent`, `execution_server` and `auth-service` each contain the **unmodified Apache-2.0 text**. The appendix template ("Copyright [yyyy] [name of copyright owner]") has been left unfilled.
- **NOTICE file:** only **`ui`** has one. It reads: "Ingenium UI / Copyright (c) Jet Propulsion Laboratory, California Institute of Technology / Licensed under the Apache License, Version 2.0." It also warns that the UI depends on the **Froala editor, a proprietary licence that requires a paid key** ([NOTICE](https://github.com/OpenIngenium/ui/blob/main/NOTICE)). The Open Ingenium site lists Froala as a closed dependency "planned for removal in R16.0" ([license.md](https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/license.md)). **If we fork the UI, we must replace Froala.**
- **Website footer:** "© 2026 California Institute of Technology. Government sponsorship acknowledged." ([mkdocs.yml](https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/mkdocs.yml), [site](https://openingenium.github.io/))
- **Source file headers:** files I sampled (e.g. `execution_server`) have **no per-file copyright headers**.
- **Export notice:** **none** in any README, LICENSE or NOTICE I checked.
- **History:** released as open source on 31 July 2025; used on the Psyche and Europa Clipper assembly, test and launch campaigns ([about.md](https://github.com/OpenIngenium/OpenIngenium.github.io/blob/main/docs/about.md)).

**Recommended NOTICE file for our repo** (keep the top part even if we later rewrite most of the code, as long as any Ingenium-derived code remains):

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

Also:
1. Keep Apache's LICENSE at the repo root.
2. At the top of any file copied from Ingenium, add: `Originally from Open Ingenium (JPL/Caltech), Apache-2.0. Modified by <OurProjectName> contributors, <year>.`
3. Add an "Acknowledgements" section to the README.
4. If we borrow *ideas only* (no code), no NOTICE is legally needed, but a courtesy credit is good practice.

## B4. Export control

**The software itself.**
- [Fact] Under the EAR, unclassified software is "published", and therefore **not subject to the EAR**, when it is "made available to the public without restrictions upon its further dissemination", for example by posting it on a public website ([15 CFR §734.7](https://www.law.cornell.edu/cfr/text/15/734.7)).
- Encryption has a narrow exception. Publicly available encryption source code needs an email notice to BIS **only if it uses "non-standard cryptography"** ([§742.15(b)](https://www.law.cornell.edu/cfr/text/15/742.15)). [Inference] Ordinary TLS, password hashing and SHA-256 hash chains are standard, so no notice is needed.
- The ITAR similarly excludes "public domain" information, including university fundamental research that is "ordinarily published and shared broadly" ([22 CFR §120.34](https://www.law.cornell.edu/cfr/text/22/120.34)). The EAR has a parallel fundamental-research rule (§734.8).
- [Inference] A general-purpose procedure and checklist tool is not "specially designed" for spacecraft. It is unlikely to fall under ITAR USML Category XV or the EAR's 9D515 in the first place, and publishing it removes it from the EAR in any case.
- [Fact] JPL's software release process runs through its Office of Technology Transfer and Software Release Authority, and JPL notes its software is subject to export rules ([JPL OTT](https://ott.jpl.nasa.gov/software)). [Inference] Ingenium's public release on GitHub implies it passed JPL review, but the repos carry no explicit export statement.

**The real risk is user content.** [Inference]
- A team's procedures, command and telemetry dictionaries, test data and photos for a specific spacecraft can themselves be controlled technical data. Most commercial and university spacecraft items moved to the EAR (9x515 or EAR99) in 2014, and some payloads or defence-funded work remain under ITAR.
- A university's fundamental-research exclusion covers *research results meant for publication*. It does not automatically cover detailed build and test data, or projects that accept publication restrictions.
- Consequences for a **hosted SaaS**:
  - letting a foreign person (including a foreign administrator, contractor or cloud support engineer) access controlled data can be a "deemed export"
  - where data is stored matters
  - ITAR-regulated customers often require US-person-only administration and US-only hosting, e.g. AWS GovCloud, which costs more
- There is a helpful carve-out: storing or sending unclassified technical data is not an export if it is end-to-end encrypted with FIPS 140-validated modules and is not intentionally stored in proscribed countries ([22 CFR §120.54(a)(5)](https://www.law.cornell.edu/cfr/text/22/120.54); [summary](https://sanctionsnews.bakermckenzie.com/ddtc-issues-itar-rule-affecting-technology-transfers-encryption-and-cloud-computing/)). It is technically demanding, though.
- Epsilon3's own licence includes an export-compliance clause covering both the EAR and the Arms Export Control Act (the statute behind the ITAR) (EULA §11, PDF above). That shows commercial vendors treat this as a customer responsibility.

**Plain-English do's and don'ts:**
- **Do** make **self-hosting the default** (Docker on the team's own server or laptop). Then controlled data never leaves the team's control, and the team's export office governs who has access.
- **Do** put only fake, generic example procedures in the public repo and docs. Use "Example CubeSat EPS checkout", never real spacecraft data.
- **Do** build basic controls teams can use: per-project access lists, a "contains export-controlled data" flag or banner on procedures, and audit logs of who viewed what.
- **Do** ask the university's export control office (and tech transfer, if any university staff or students contribute code) to confirm that (a) contributing to an Apache-licensed public project is fine and (b) the team's integration and test data classification and storage plan is acceptable.
- **Don't** run a public multi-tenant hosted service for spacecraft teams in version 1. If you later offer hosting, do it only after legal review, with US-only regions and US-person administrators, and offer a GovCloud option.
- **Don't** accept contributions containing real controlled data. Add a CONTRIBUTING note saying so.
- **Don't** use non-standard or home-made cryptography.

---

## Decisions only you can make

1. Our project licence: Apache-2.0 (recommended) or AGPL-3.0.
2. Whether to email OpenC3 for written confirmation on the "competing product" clause before building the COSMOS adapter (recommended: yes).
3. The product name, after the availability check in B1.
4. Whether anyone on the team has signed or accepted an Epsilon3 agreement. If so, keep them out of design work that draws on that access.
5. Whether a hosted version is ever on the roadmap. If yes, budget for export-control review and US-only hosting.

## Sources (main)
- OpenC3 COSMOS: [LICENSE.md](https://github.com/OpenC3/cosmos/blob/main/LICENSE.md) · [licence history](https://github.com/OpenC3/cosmos/commits/main/LICENSE.md) · [PR #2716 (Builder's licence explanation)](https://github.com/OpenC3/cosmos/pull/2716) · [PR #3991 (competing-product clause)](https://github.com/OpenC3/cosmos/pull/3991) · [v6.10.6 AGPL licence](https://github.com/OpenC3/cosmos/blob/v6.10.6/LICENSE.txt) · [Licences doc](https://docs.openc3.com/docs/meta/licenses) · [COSMOS 7 launch](https://openc3.com/news/cosmos-7-launch) · [Pricing](https://openc3.com/pricing) · [JSON API](https://docs.openc3.com/docs/development/json-api) · [Streaming API](https://docs.openc3.com/docs/development/streaming-api) · [Scripting API](https://docs.openc3.com/docs/guides/scripting-api) · [Script Runner](https://docs.openc3.com/docs/tools/script-runner)
- Open Ingenium: [ingenium-lib-cosmos](https://github.com/OpenIngenium/ingenium-lib-cosmos) · [execution_server](https://github.com/OpenIngenium/execution_server) · [venue-agent](https://github.com/OpenIngenium/venue-agent) · [ui NOTICE](https://github.com/OpenIngenium/ui/blob/main/NOTICE) · [docs site repo](https://github.com/OpenIngenium/OpenIngenium.github.io)
- Law and regulations: [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) · [ASF GPL compatibility](https://www.apache.org/licenses/GPL-compatibility.html) · [15 CFR 734.7](https://www.law.cornell.edu/cfr/text/15/734.7) · [15 CFR 742.15](https://www.law.cornell.edu/cfr/text/15/742.15) · [22 CFR 120.34](https://www.law.cornell.edu/cfr/text/22/120.34) · [51 U.S.C. 20141](https://www.law.cornell.edu/uscode/text/51/20141) · [New Kids case summary](https://cyber.harvard.edu/metaschool/fisher/domain/tmcases/newkids.htm)
