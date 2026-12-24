# Running a one-week pilot with a CubeSat team

A practical plan for a first team (e.g. a university CubeSat program) to try Armaan's Ingenium on real I&T work. It needs about 1 hour of setup and one real test.

## Day 0: look around (15 min, no install)
- Open the live demo: https://armaanmalhotra.github.io/armaans-ingenium/
- Sign in as **Theo Conductor**, open **RUN-0003**, and press **👥 Simulate a teammate**.
- Open **RUN-0001** and download its PDF report. That's what every run produces.
- Read the in-app **Guide**.

## Day 1: set up (30 min)
1. Pick a laptop that stays in the lab. Install Node 22.18+, then run `git clone …`, `npm ci` and `npm run serve`.
2. Create the admin account. Under **Admin → Users**, add each team member with their real roles:
   - Test Conductor (usually the subsystem lead);
   - Operators;
   - at least one QA person who isn't the conductor;
   - an Approver (e.g. the systems engineer).
3. Set `TIME_ZONE` to your lab's time zone (for example `America/Chicago`) if the server is not set to it. Calibration dates end at midnight there.
4. Optionally, set `BANNER_TEXT` (for example "Internal — do not upload export-controlled data").

## Day 2: bring in one real procedure (30 min)
1. Choose a procedure you run often, such as an EPS bench checkout, flatsat functional, deployment test or TVAC checkout.
2. Use **Procedures → Import** and open the Word or Excel file. Compare the preview with your document, limits first. If you have no procedure yet, **Use a template** gives you an outline to fill in.
3. If you have a requirement list, load it under **Verification**, and name the IDs in the steps that test them.
4. Refine it in the editor: hold points, hazardous steps, photo evidence, and who signs each step.
5. Submit it for review. The Approver and QA sign it, and it's released as v1.

## Day 3: hardware (15 min)
Under **Hardware**, add the spacecraft and the units under test with their serial numbers and parent assembly. Runs and anomalies link to them automatically. Under **Equipment**, add your meters, supplies and torque tools with their calibration dates.

## Day 4: run it for real
- The Test Conductor starts the run against the unit and lists the test equipment with its calibration dates.
- Operators work on tablets or phones:
  - values are checked against limits as they type;
  - photos come straight from the camera;
  - sign-offs go to the right roles in order.
- Something will be wrong in the procedure. Propose a **redline**; the Test Conductor and QA approve it on the spot.
- If something fails, open an **anomaly** from the step.
- Close the run and download the PDF.
- If this was a good functional test, start it with the phase **Baseline**. Run it again after vibration or thermal vacuum and every named measurement is compared.

## Day 5: close the loop
- The author starts v2. The redline from the run is waiting; incorporate it and resubmit.
- Work the anomaly to a disposition. For retest/rework, start the retest from the anomaly; it can't close until the retest passes.

- Add the unit's certificates or lab reports under **Documents** on its page.
- Open the unit and press **Data package**. Would your launch integrator accept it?
- Press **Admin → Backups → Download complete backup**, and practise the restore once (see the README).

## Optional: connect live data
**Admin → API tokens** creates a token for a script or instrument.
- [`clients/python/examples`](../clients/python/examples) has bridges for:
  - a SCPI multimeter (PyVISA)
  - serial `name=value` telemetry from the flatsat
  - UDP JSON
  - OpenC3 COSMOS
- Add `- Channel: eps.vbat` under a measurement and operators get a one-tap **Capture**.

## What to ask the team afterwards
- Which step took longer than on paper, and which was faster?
- Did anyone hit a rule that felt wrong (sign-off order, independence, re-entering the password)?
- Is the PDF something you'd file as the test record? What's missing?
- What would stop you from using it for the next campaign?
