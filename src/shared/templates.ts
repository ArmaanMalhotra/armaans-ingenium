// Starting points for common CubeSat tests, in the same plain-text format as the importer.
// Limits come from public documents and are examples: a line marked EXAMPLE has to be checked
// against the mission's own ICD, and a draft that still says EXAMPLE cannot be sent for review.
// Sources and page numbers: research/10_test_evidence_and_templates.md
export interface Template {
  id: string;
  title: string;
  summary: string;
  source: string;
  text: string;
}

const axis = (x: string) => {
  const m = `vib.${x.toLowerCase()}`;
  return `
## Axis ${x}
### ${x}: low-level sine before
EXAMPLE sweep: at least 0.1 g, 3 oct/min or slower.
- Measure: ${x} first-mode frequency >= 40 Hz
- Metric: ${m}.f1.pre
- Measure: ${x} first-mode amplitude (g/g)
- Metric: ${m}.q1.pre
- Photo: ${x} sweep plot or data file

### ${x}: full-level random vibration [hold]
> WARNING: Clear the shaker area before applying full level.
Step up from low level. Abort if control goes out of tolerance.
EXAMPLE level: 5.57 gRMS ±10 % for 1 minute.
- Measure: ${x} achieved overall level = 5.01..6.13 gRMS
- Measure: ${x} time at full level = 60..66 s
- Check: No unplanned power-on, RF or deployment seen
- Photo: ${x} achieved spectrum against the specification
- Sign: operator, conductor

### ${x}: low-level sine after, and comparison
EXAMPLE limits: frequency moves less than 10 %, amplitude less than 30 %. Find the cause of any frequency change above 5 %.
- Measure: Frequency before (Hz)
- Metric: ${m}.f1.pre
- Measure: Frequency after >= 40 Hz
- Metric: ${m}.f1.post
- Calc: Frequency change = 100 * abs([Frequency after] - [Frequency before]) / [Frequency before] | <= 10 %
- Measure: Amplitude before (g/g)
- Metric: ${m}.q1.pre
- Measure: Amplitude after (g/g)
- Metric: ${m}.q1.post
- Calc: Amplitude change = 100 * abs([Amplitude after] - [Amplitude before]) / [Amplitude before] | <= 30 %
- Text: Cause of a frequency change above 5 % (write None if below)
- Photo: ${x} sweep plot after, overlaid on before
- Sign: operator, qa
`;
};

export const TEMPLATES: Template[] = [
  {
    id: 'vibration',
    title: 'Random vibration with sine surveys',
    summary: 'Three axes, each with a low-level sine before and after. Frequency and amplitude change are calculated.',
    source: 'SpaceX Rideshare Payload User’s Guide V11, Tables 4-6, 6-2 and 6-3 (containerised CubeSat)',
    text: `# Random vibration with sine surveys

## Setup
### Record the requirement source [hold]
> WARNING: Levels are mission-specific. Replace every EXAMPLE limit with the value in your ICD.
The example limits are for a fully containerised CubeSat in the SpaceX Rideshare Payload User's Guide V11.
- Text: Governing document, revision and table
- Text: Approved random vibration level and duration
- Choose: Test category (Protoflight|Acceptance|Qualification)
- Sign: conductor, qa

### Confirm the test configuration
> CAUTION: No power-on, no RF transmission and no deployment during this test.
- Check: Batteries at flight-like state of charge
- Check: RBF and ground-only inhibits set as the test plan says
- Check: Functional test before vibration passed
- Photo: Setup showing accelerometer locations
- Sign: operator, qa
${axis('X')}${axis('Y')}${axis('Z')}
## After the test
### Inspect and test the unit
- Check: No loose parts, cracks or damaged cells or coatings
- Check: Functional test after vibration passed with the same limits as before
- Check: Inhibits and separation switches still work
- Photo: All six faces
- Sign: operator, qa
`,
  },
  {
    id: 'bakeout',
    title: 'Thermal vacuum bakeout',
    summary: 'Pump down, ramp, dwell and return to ambient, with functional tests before and after.',
    source: 'NASA LSP-REQ-317.01B, Table 1',
    text: `# Thermal vacuum bakeout

## Setup
### Record the requirement source [hold]
> WARNING: Never exceed the lowest qualification temperature of any part, including the battery.
- Text: Governing document, revision and table
- Text: Part with the lowest upper temperature limit, and that limit
- Text: When the unit counts as stabilised, from the test plan
- Sign: conductor, qa

### Install and instrument
- Check: Functional test before bakeout passed
- Text: Thermocouple IDs and locations
- Photo: Thermocouple locations and unit in the chamber

## Bakeout
### Pump down
EXAMPLE limit: 1e-4 Torr.
- Measure: Chamber pressure before heating <= 0.0001 Torr

### Heat and stabilise
EXAMPLE limit: slower than 5 °C/min.
- Measure: Highest ramp rate <= 5 °C/min
- Text: Time stabilised (UTC)

### Dwell [hold]
EXAMPLE limits: 70 °C for 3 h. The same document also allows 60 °C for 6 h.
- Measure: Lowest control temperature during dwell >= 70 °C
- Timer: Dwell time, started once every sensor is stable >= 3 h
- Measure: Highest chamber pressure during dwell <= 0.0001 Torr
- Photo: Temperature and pressure plot or data file
- Sign: operator, qa

## Return to ambient
### Backfill and check
> CAUTION: Keep every surface above the dew point before backfilling.
- Measure: Lowest sensor temperature before backfill (°C)
- Check: Functional test after bakeout passed
- Check: No damage or deposits seen
- Photo: Unit after bakeout
- Sign: operator, qa
`,
  },
  {
    id: 'tvac',
    title: 'Thermal vacuum cycling with functional tests',
    summary: 'Hot and cold plateaus with functional tests and switch-on. Duplicate the cycle section for each cycle.',
    source: 'No universal CubeSat values exist, so the limits are left empty for your test plan',
    text: `# Thermal vacuum cycling with functional tests

## Setup
### Record the approved profile [hold]
> WARNING: Temperatures, cycles and dwell are mission-specific. Add your limits to the plateau steps before release.
- Text: Governing document and revision
- Measure: Hot plateau target (°C)
- Measure: Cold plateau target (°C)
- Measure: Number of cycles required (cycles)
- Text: When the unit counts as stabilised, and the required dwell
- Sign: conductor, qa

### Baseline before closing the chamber
- Check: Reduced functional test passed in the chamber configuration
- Photo: Thermocouple locations

## Cycle 1
### Hot plateau
- Text: Time stabilised and time dwell ended (UTC)
- Measure: Temperature at end of dwell (°C)
- Measure: Chamber pressure (Torr)
- Choose: Hot functional test (Pass|Fail) = Pass
- Sign: operator

### Cold plateau
- Text: Time stabilised and time dwell ended (UTC)
- Measure: Temperature at end of dwell (°C)
- Measure: Chamber pressure (Torr)
- Choose: Cold functional test (Pass|Fail) = Pass
- Sign: operator

## Switch-on and close-out
### Hot and cold switch-on [hold]
- Choose: Switch-on when hot, from off (Pass|Fail) = Pass
- Choose: Switch-on when cold, from off (Pass|Fail) = Pass
- Sign: operator, qa

### Return to ambient
> CAUTION: Keep every sensor above the dew point before backfilling.
- Check: Final functional test passed with the same limits as the baseline
- Photo: Full temperature and pressure history
- Sign: operator, qa
`,
  },
  {
    id: 'inhibits',
    title: 'Inhibits, RBF, separation switches and timers',
    summary: 'Opens one inhibit at a time, then times the first deployment and first transmission after release.',
    source: 'CubeSat Design Specification Rev 14.1, §2.3.7, 2.4.4 and 2.4.5',
    text: `# Inhibits, RBF, separation switches and timers

## Setup
### Record the requirement source [hold]
> WARNING: A software timer is not an inhibit.
- Text: Governing document, revision and clauses
- Text: Required RF silence and deployment delay
- Text: Flight software version and hash
- Check: RF output goes to a load or a licensed shielded setup
- Sign: conductor, qa

## Inhibits
### Check RBF and each inhibit alone
Open one inhibit at a time with the others closed.
- Choose: RBF installed keeps the unit unpowered (Yes|No) = Yes
- Choose: Inhibit 1 alone blocks the hazard (Yes|No) = Yes
- Choose: Inhibit 2 alone blocks the hazard (Yes|No) = Yes
- Choose: Inhibit 3 alone blocks the hazard (Yes|No) = Yes
- Measure: Bus voltage with all switches pressed (V)
- Photo: Oscilloscope trace or boot log
- Sign: operator, qa

## Timers
### Release the switches and time what happens
EXAMPLE limits: deployables 30 minutes or later, RF 45 minutes or later.
- Text: Switch release time (UTC)
- Measure: Release to first deployment command >= 30 min
- Measure: Release to first RF output >= 45 min
- Photo: Timer log or recorder trace

### Press the switch again before the timer ends [hold]
- Choose: Unit powers off and returns to its pre-launch state (Yes|No) = Yes
- Choose: Timer restarts from zero on the next release (Yes|No) = Yes
- Sign: operator, qa
`,
  },
  {
    id: 'mass',
    title: 'Mass and centre of gravity (3U)',
    summary: 'Repeat weighing with corrections for items that do not fly. Flight mass is calculated.',
    source: 'CubeSat Design Specification Rev 14.1, Tables 1 and 2',
    text: `# Mass and centre of gravity

## Setup
### Record limits and configuration [hold]
> WARNING: Your dispenser's limit overrides the CubeSat Design Specification.
- Text: Governing document, revision and table
- Text: Items installed that will not fly (write None if none)
- Text: Flight items not installed yet (write None if none)
- Sign: operator, qa

## Measurement
### Weigh the unit
EXAMPLE limit: 6.00 kg for a 3U.
- Check: Scale zeroed and reference mass checked
- Measure: Reading 1 (kg)
- Measure: Reading 2 (kg)
- Measure: Items that will not fly (kg)
- Measure: Flight items still to add (kg)
- Calc: Flight mass = avg([Reading 1], [Reading 2]) - [Items that will not fly] + [Flight items still to add] | <= 6.00 kg
- Metric: mass.flight
- Photo: Unit on the scale with the reading visible

### Centre of gravity from geometric centre
EXAMPLE limits: ±2 cm in X and Y, ±7 cm in Z for a 3U.
- Choose: Method (Measured|Calculated from as-built CAD)
- Measure: CG X = -2..2 cm
- Metric: cg.x
- Measure: CG Y = -2..2 cm
- Metric: cg.y
- Measure: CG Z = -7..7 cm
- Metric: cg.z
- Text: Coordinate frame and CAD revision
- Sign: operator, qa
`,
  },
  {
    id: 'dimensions',
    title: 'Dimensional inspection and fit check (1U)',
    summary: 'Rail widths and lengths, protrusions, and a dispenser or gauge fit check. Do it before and after environmental tests.',
    source: 'NASA CubeSat 101, Appendix C; CubeSat Design Specification §2.2.3',
    text: `# Dimensional inspection and fit check

## Setup
### Prepare the unit
> NOTE: Do this before and after environmental testing. Start each as its own run so the two can be compared.
- Text: Governing drawing and revision
- Check: Wrist strap grounded and RBF pin installed

## Inspection
### Rail widths
Measure at top, middle and bottom on all four sides. Record the extremes. EXAMPLE limits: 100 ±0.1 mm.
- Measure: Smallest rail-to-rail width >= 99.9 mm
- Metric: dim.width.min
- Measure: Largest rail-to-rail width <= 100.1 mm
- Metric: dim.width.max

### Rail lengths
Do not rest the calipers on springs or switches. EXAMPLE limits: 113.5 ±0.1 mm for a 1U.
- Measure: Shortest rail >= 113.4 mm
- Metric: dim.length.min
- Measure: Longest rail <= 113.6 mm
- Metric: dim.length.max

### Standoffs, protrusions and rails
EXAMPLE limits: standoffs at least 6.5 mm, protrusions at most 6.5 mm.
- Measure: Smallest standoff side >= 6.5 mm
- Measure: Largest protrusion past the rail plane <= 6.5 mm
- Check: Separation springs and switches are flush when pressed
- Photo: All six faces
- Sign: operator, qa

## Fit check
### Insert into the dispenser or gauge [hold]
- Text: Dispenser or gauge model and serial number
- Choose: Slides fully in and out without binding (Yes|No) = Yes
- Choose: Switches stay pressed when stowed (Yes|No) = Yes
- Photo: Unit stowed
- Sign: operator, qa
`,
  },
  {
    id: 'battery',
    title: 'Flight battery acceptance',
    summary: 'Voltage, mass and capacity before and after vibration and vacuum. Changes are calculated.',
    source: 'JSC-20793 Rev D, §6.4.3.3 (a crewed-vehicle standard; many launches ask for less)',
    text: `# Flight battery acceptance

## Setup
### Record identity and limits [hold]
> WARNING: Stop at any swelling, smell, heat or leak. Follow the site's battery emergency plan.
- Text: Part number, lot and serial number
- Text: Approved test plan, vibration level and vacuum level
- Text: Rest time and temperature for voltage readings
- Sign: conductor, qa

## Before
### Measure before the tests [hazard]
- Measure: Open-circuit voltage (V)
- Metric: batt.ocv.pre
- Measure: Mass (g)
- Metric: batt.mass.pre
- Measure: Capacity (Ah)
- Metric: batt.cap.pre
- Check: No dents, leaks, swelling or damaged seals
- Photo: Battery and label
- Sign: operator, qa

## Tests
### Vibrate [hazard]
EXAMPLE for lithium cells: 9.65 gRMS, at least 1 minute per axis.
- Measure: Achieved level (gRMS)
- Measure: Shortest time on an axis >= 60 s
- Check: No swelling or leak

### Expose to vacuum [hazard]
- Text: Pressure, temperature and duration achieved
- Check: No swelling or leak

## After
### Measure again and compare [hazard] [hold]
EXAMPLE limits: voltage and mass change less than 1 %, capacity less than 3 %.
- Measure: Voltage before (V)
- Metric: batt.ocv.pre
- Measure: Voltage after (V)
- Metric: batt.ocv.post
- Calc: Voltage change = 100 * abs([Voltage after] - [Voltage before]) / [Voltage before] | <= 1 %
- Measure: Mass before (g)
- Metric: batt.mass.pre
- Measure: Mass after (g)
- Metric: batt.mass.post
- Calc: Mass change = 100 * abs([Mass after] - [Mass before]) / [Mass before] | <= 1 %
- Measure: Capacity before (Ah)
- Metric: batt.cap.pre
- Measure: Capacity after (Ah)
- Metric: batt.cap.post
- Calc: Capacity change = 100 * abs([Capacity after] - [Capacity before]) / [Capacity before] | <= 3 %
- Photo: Battery after the tests
- Sign: operator, qa
`,
  },
  {
    id: 'ditl',
    title: 'Day in the life with end-to-end communications',
    summary: 'Release, deployment and radio timers, first contact, modes and recovery, on final flight software.',
    source: 'NASA CubeSat 101 §6.9.1; GEVS §2.5.2.5.4.1 for the 6 dB uplink margin',
    text: `# Day in the life with end-to-end communications

## Setup
### Freeze the configuration [hold]
> NOTE: Do not change flight code after this test without a recorded decision on retesting.
- Text: Flight software version and hash
- Text: Ground software version
- Text: Planned duration and orbits simulated, with the source
- Text: Differences from flight and who approved them (write None if none)
- Check: RF test is licensed, shielded or cabled
- Sign: conductor, qa

## Deployment sequence
### Simulate deployment
EXAMPLE limits: deployables 30 minutes or later, RF 45 minutes or later.
- Text: Switch release time (UTC)
- Choose: Separation switches started the sequence (Yes|No) = Yes
- Measure: Release to first deployment >= 30 min
- Measure: Release to first transmission >= 45 min
- Photo: Time-stamped log or data file

## Operations
### First contact and commands
EXAMPLE limit: 6 dB, a NASA Goddard practice rather than a launch requirement.
- Choose: Ground station decodes the beacon (Yes|No) = Yes
- Choose: Uplink command accepted and confirmed (Yes|No) = Yes
- Measure: Uplink still works this far below the link budget minimum >= 6 dB
- Choose: Payload data received and checked (Yes|No) = Yes

### Modes, power and recovery
- Choose: All planned mode changes completed (Yes|No) = Yes
- Choose: Safe mode entry and recovery (Pass|Fail) = Pass
- Measure: Lowest battery voltage (V)
- Metric: eps.vbat.min
- Choose: Receiver disturbed by other equipment (No|Yes) = No

## Close-out
### Review the run [hold]
- Text: Unexpected resets and anomalies (write None if none)
- Photo: Full telemetry plot or data file
- Sign: operator, conductor, qa
`,
  },
];

/** Steps that still carry an unchecked template value. */
export function exampleSteps(content: { sections: { steps: { title: string; body: string; inputs: { label: string }[]; callouts: { text: string }[] }[] }[] }): string[] {
  const re = /\bEXAMPLE\b/;
  return content.sections.flatMap((s) => s.steps.filter((t) => re.test([t.title, t.body, ...t.inputs.map((i) => i.label), ...t.callouts.map((c) => c.text)].join('\n'))).map((t) => t.title));
}
