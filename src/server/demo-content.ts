// Example procedures for the demo. Generic, invented values — NOT flight data.
import type { ProcedureContent } from '../shared/schema.ts';

const op = (key = 'op') => ({ key, role: 'operator' as const });
const qa = (key = 'qa', label?: string) => ({ key, role: 'qa' as const, ...(label ? { label } : {}) });
const tc = (key = 'tc') => ({ key, role: 'conductor' as const });
const step = (s: Partial<ProcedureContent['sections'][0]['steps'][0]> & { key: string; title: string }) => ({
  body: '',
  callouts: [],
  inputs: [],
  signoffs: [op()],
  holdPoint: false,
  hazardous: false,
  ...s,
});

export const EPS_TEST: ProcedureContent = {
  sections: [
    {
      key: 'eps-prep',
      title: 'Preparation',
      steps: [
        step({
          key: 'eps-esd',
          title: 'Verify ESD controls',
          body: 'Put on a grounded wrist strap and check it with the wrist-strap tester. All work is done on the grounded ESD mat. Keep the EPS board in its ESD bag until step 1.4.',
          inputs: [{ key: 'strap', label: 'Wrist-strap tester shows PASS', type: 'checkbox', required: true }],
        }),
        step({
          key: 'eps-env',
          title: 'Record lab environment',
          body: 'Read the calibrated thermo-hygrometer at the test bench.',
          inputs: [
            { key: 'temp', label: 'Room temperature', type: 'number', unit: '°C', min: 18, max: 28, required: true },
            { key: 'rh', label: 'Relative humidity', type: 'number', unit: '%RH', min: 30, max: 60, required: true },
          ],
        }),
        step({
          key: 'eps-id',
          title: 'Identify unit under test',
          body: 'Record the serial number printed on the EPS board label. Confirm the bench power supply, multimeter (DMM) and electronic load listed at run start are within calibration.',
          inputs: [
            { key: 'sn', label: 'EPS board serial number', type: 'text', required: true },
            { key: 'cal', label: 'All test equipment within calibration', type: 'checkbox', required: true },
          ],
        }),
        step({
          key: 'eps-visual',
          title: 'Visual inspection of EPS board and battery pack',
          body: 'Remove the board from its ESD bag. Inspect both sides under magnification for:\n\n- physical damage, lifted pads or cracked components\n- foreign object debris (FOD)\n- bent or recessed connector pins\n- swollen, dented or leaking battery cells\n\nPhotograph both sides of the board.',
          inputs: [
            { key: 'result', label: 'Inspection result', type: 'select', options: ['No anomalies', 'Anomaly found'], expected: 'No anomalies', required: true },
            { key: 'photo-top', label: 'Photo — top side', type: 'photo', required: true },
            { key: 'photo-bottom', label: 'Photo — bottom side', type: 'photo', required: false },
          ],
          signoffs: [op(), qa('qa', 'Witnessed by (QA)')],
        }),
        step({
          key: 'eps-hold',
          title: 'QA hold point — pre-power review',
          body: 'QA confirms the setup matches the test configuration drawing and that all previous steps are complete before any power is applied.',
          holdPoint: true,
          callouts: [{ level: 'warning', text: 'No power may be applied to the unit until this hold point is released by QA.' }],
          signoffs: [qa()],
        }),
      ],
    },
    {
      key: 'eps-batt',
      title: 'Battery pack checks (EPS unpowered)',
      steps: [
        step({
          key: 'eps-ocv',
          title: 'Measure battery pack open-circuit voltage',
          body: 'Measure at the battery pack test connector J7 with the DMM on the 20 V DC range.',
          hazardous: true,
          callouts: [{ level: 'caution', text: 'Lithium-ion pack. Do not short the terminals. Use insulated probes only.' }],
          inputs: [
            { key: 'vpack', label: 'Pack voltage', type: 'number', unit: 'V', min: 7.0, max: 8.4, nominal: 7.4, required: true, metric: 'batt.ocv' },
            { key: 'v1', label: 'Cell 1 voltage', type: 'number', unit: 'V', min: 3.5, max: 4.2, required: true },
            { key: 'v2', label: 'Cell 2 voltage', type: 'number', unit: 'V', min: 3.5, max: 4.2, required: true },
            { key: 'dv', label: 'Cell imbalance', type: 'calc', formula: '1000 * abs({v1} - {v2})', unit: 'mV', max: 50, required: true },
            { key: 'dmm', label: 'Photo of DMM reading', type: 'photo', required: false },
          ],
          signoffs: [op(), qa()],
        }),
        step({
          key: 'eps-inhibit',
          title: 'Verify launch inhibits (RBF pin and deployment switches)',
          verifies: ['SYS-004'],
          body: 'With the Remove-Before-Flight (RBF) pin inserted and the deployment switches depressed in the fixture, measure resistance across the inhibit path at test points TP3–TP4.',
          inputs: [
            { key: 'r', label: 'Inhibit path resistance (RBF inserted)', type: 'number', unit: 'kΩ', min: 1000, required: true },
            { key: 'sw', label: 'Deployment switch state', type: 'select', options: ['Depressed (inhibited)', 'Released'], expected: 'Depressed (inhibited)', required: true },
          ],
          signoffs: [op(), tc()],
        }),
      ],
    },
    {
      key: 'eps-func',
      title: 'Bench-powered functional test',
      steps: [
        step({
          key: 'eps-psu',
          title: 'Configure bench power supply',
          body: 'Set the bench supply to **8.0 V** with a **0.5 A** current limit. Output OFF. Connect to the EPS external power input J1 (red = +, black = return).',
          inputs: [{ key: 'set', label: 'Supply set to 8.0 V / 0.5 A limit, output OFF', type: 'checkbox', required: true }],
        }),
        step({
          key: 'eps-inrush',
          title: 'Apply bench power and record inrush',
          body: 'Arm the current probe on the oscilloscope (single trigger), then switch the supply output ON. Record the peak inrush and the steady-state current after 10 s.',
          inputs: [
            { key: 'peak', label: 'Peak inrush current', type: 'number', unit: 'A', max: 0.45, required: true, channel: 'psu.i_peak' },
            { key: 'iss', label: 'Steady-state input current', type: 'number', unit: 'mA', min: 40, max: 120, required: true, channel: 'psu.i_ma', metric: 'eps.i_idle' },
          ],
          signoffs: [op(), tc()],
        }),
        step({
          key: 'eps-rails',
          title: 'Measure regulated output rails',
          verifies: ['EPS-001'],
          body: 'Measure each rail at its test point with the DMM.',
          inputs: [
            { key: 'v33', label: '3V3 rail (TP10)', type: 'number', unit: 'V', min: 3.135, max: 3.465, nominal: 3.3, required: true, channel: 'dmm.v1', metric: 'eps.3v3' },
            { key: 'v5', label: '5V rail (TP11)', type: 'number', unit: 'V', min: 4.75, max: 5.25, nominal: 5.0, required: true, channel: 'dmm.v2', metric: 'eps.5v' },
            { key: 'vbat', label: 'Battery bus (TP12)', type: 'number', unit: 'V', min: 7.0, max: 8.4, required: true, channel: 'eps.vbat' },
          ],
          signoffs: [op(), qa()],
        }),
        step({
          key: 'eps-load',
          title: 'Load test 5 V rail',
          verifies: ['EPS-002'],
          body: 'Apply a 1.0 A constant-current load to the 5 V rail for 60 s using the electronic load. Measure the rail voltage at the end of the 60 s, then the hottest point on the board with the IR thermometer.',
          inputs: [
            { key: 'v5load', label: '5V rail under 1 A load', type: 'number', unit: 'V', min: 4.75, max: 5.25, required: true, metric: 'eps.5v_load' },
            { key: 'tboard', label: 'Board hot-spot temperature after 60 s', type: 'number', unit: '°C', max: 60, required: true },
          ],
        }),
        step({
          key: 'eps-hk',
          title: 'Verify housekeeping telemetry',
          verifies: ['EPS-003'],
          body: 'Request a housekeeping (HK) packet from the ground-station software. Compare the reported battery voltage with the DMM reading from step 3.3.',
          inputs: [
            { key: 'tlmv', label: 'Reported battery voltage (telemetry)', type: 'number', unit: 'V', min: 7.0, max: 8.4, required: true, channel: 'eps.vbat' },
            { key: 'diff', label: 'Difference vs DMM', type: 'number', unit: 'mV', max: 100, required: true },
            { key: 'crc', label: 'HK packet CRC', type: 'select', options: ['Valid', 'Invalid'], expected: 'Valid', required: true },
          ],
        }),
      ],
    },
    {
      key: 'eps-close',
      title: 'Safe-down and close-out',
      steps: [
        step({
          key: 'eps-off',
          title: 'Power down',
          body: 'Switch the bench supply output OFF and disconnect the leads from J1.',
          inputs: [{ key: 'off', label: 'Supply OFF and leads disconnected', type: 'checkbox', required: true }],
        }),
        step({
          key: 'eps-rbf',
          title: 'Confirm RBF pin installed',
          inputs: [
            { key: 'rbf', label: 'RBF pin installed and flagged', type: 'checkbox', required: true },
            { key: 'rbfphoto', label: 'Photo of RBF pin', type: 'photo', required: true },
          ],
          signoffs: [op(), qa('qa', 'Witnessed by (QA)')],
        }),
        step({
          key: 'eps-accept',
          title: 'Final QA acceptance',
          body: 'QA reviews every value, deviation and redline in this run and accepts the unit for the next integration step.',
          signoffs: [qa('qa', 'Accepted by (QA)')],
        }),
      ],
    },
  ],
};

export const DEPLOY_TEST: ProcedureContent = {
  sections: [
    {
      key: 'dep-setup',
      title: 'Setup',
      steps: [
        step({
          key: 'dep-mount',
          title: 'Mount spacecraft in deployment fixture',
          body: 'Mount the spacecraft in the deployment test fixture with the antenna face up. Confirm the 1 m keep-out zone is marked on the floor.',
          inputs: [{ key: 'photo', label: 'Photo of fixture setup', type: 'photo', required: true }],
        }),
        step({
          key: 'dep-res',
          title: 'Measure burn-wire resistor',
          body: 'Measure the burn resistor at the deployment board test header.',
          inputs: [{ key: 'r', label: 'Burn resistor', type: 'number', unit: 'Ω', min: 9, max: 11, nominal: 10, required: true }],
          signoffs: [op(), qa()],
        }),
        step({
          key: 'dep-clear',
          title: 'Hold point — keep-out zone clear',
          holdPoint: true,
          hazardous: true,
          callouts: [{ level: 'warning', text: 'Deploying antenna elements are spring steel and can cut. Everyone must be outside the 1 m keep-out zone, wearing safety glasses.' }],
          signoffs: [tc()],
        }),
      ],
    },
    {
      key: 'dep-run',
      title: 'Deployment',
      steps: [
        step({
          key: 'dep-arm',
          title: 'Arm deployment circuit',
          hazardous: true,
          body: 'Remove the RBF pin and close the arm switch on the ground support equipment.',
          inputs: [{ key: 'armed', label: 'Deployment circuit armed', type: 'checkbox', required: true }],
          signoffs: [op(), tc()],
        }),
        step({
          key: 'dep-fire',
          title: 'Command deployment and observe',
          hazardous: true,
          body: 'Send the deployment command. Record the burn current from the GSE display and time the deployment with a stopwatch.',
          inputs: [
            { key: 'i', label: 'Burn current', type: 'number', unit: 'A', min: 1.5, max: 2.5, required: true },
            { key: 't', label: 'Time to full deployment', type: 'number', unit: 's', max: 20, required: true },
            { key: 'all', label: 'All four elements deployed', type: 'select', options: ['Yes', 'No'], expected: 'Yes', required: true },
            { key: 'photo', label: 'Photo of deployed configuration', type: 'photo', required: true },
          ],
          signoffs: [op(), qa()],
        }),
        step({
          key: 'dep-safe',
          title: 'Safe the deployment circuit',
          inputs: [{ key: 'safe', label: 'Arm switch open and RBF pin re-installed', type: 'checkbox', required: true }],
        }),
      ],
    },
  ],
};

/**
 * A flatsat / integrated-spacecraft functional test whose measurements come from
 * live telemetry channels (simulated in the demo; in a real lab a script, serial
 * bridge or COSMOS poller publishes them — see clients/python).
 */
export const COMMS_TEST: ProcedureContent = {
  sections: [
    {
      key: 'com-setup',
      title: 'Setup',
      steps: [
        step({
          key: 'com-config',
          title: 'Confirm test configuration',
          body: 'Spacecraft on the flatsat stand, powered from the bench supply through the umbilical. UHF antenna port terminated into a **30 dB attenuator** and the ground-station SDR. RBF pin **installed**.\n\nOpen the ground-station software and confirm the telemetry bridge is publishing (the live values beside each input should be updating).',
          callouts: [{ level: 'caution', text: 'Never key the transmitter without the attenuator or a matched antenna on the RF port — the PA can be damaged.' }],
          inputs: [
            { key: 'atten', label: '30 dB attenuator fitted on RF port', type: 'checkbox', required: true },
            { key: 'bridge', label: 'Telemetry bridge publishing', type: 'checkbox', required: true },
          ],
        }),
        step({
          key: 'com-power',
          title: 'Power on and record bus telemetry',
          body: 'Enable the bench supply (8.0 V, 1.0 A limit). Wait for the OBC boot beacon (~20 s). Capture the live values from telemetry.',
          inputs: [
            { key: 'vbat', label: 'Battery bus voltage', type: 'number', unit: 'V', min: 7.0, max: 8.4, nominal: 7.9, required: true, channel: 'eps.vbat' },
            { key: 'ibus', label: 'Bus current (idle)', type: 'number', unit: 'mA', min: 80, max: 260, required: true, channel: 'eps.ibus_ma' },
            { key: 'tobc', label: 'OBC temperature', type: 'number', unit: '°C', min: 0, max: 45, required: true, channel: 'obc.temp' },
          ],
        }),
      ],
    },
    {
      key: 'com-rf',
      title: 'RF functional',
      steps: [
        step({
          key: 'com-beacon',
          title: 'Verify beacon reception',
          body: 'Confirm beacons are decoded by the ground station. Record the received signal strength and the beacon count over 60 s.',
          inputs: [
            { key: 'rssi', label: 'Ground-station RSSI', type: 'number', unit: 'dBm', min: -90, max: -40, required: true, channel: 'gs.rssi' },
            { key: 'count', label: 'Beacons decoded in 60 s', type: 'number', min: 5, required: true },
            { key: 'callsign', label: 'Beacon callsign / ID decodes correctly', type: 'select', options: ['Yes', 'No'], expected: 'Yes', required: true },
          ],
        }),
        step({
          key: 'com-tx',
          title: 'Commanded transmit — forward power',
          body: 'Send **COM_TX_TEST 10** (10 s carrier). Read forward power from the inline power meter during the carrier.',
          hazardous: true,
          callouts: [{ level: 'warning', text: 'RF transmission. Keep the attenuator in line; no open RF connectors.' }],
          inputs: [
            { key: 'fwd', label: 'Forward power', type: 'number', unit: 'dBm', min: 29, max: 31.5, nominal: 30, required: true, channel: 'pm.fwd_dbm' },
            { key: 'vswr', label: 'VSWR', type: 'number', min: 1, max: 1.5, required: true, channel: 'pm.vswr' },
            { key: 'ipeak', label: 'Bus current during TX', type: 'number', unit: 'mA', max: 1400, required: true, channel: 'eps.ibus_ma' },
          ],
          signoffs: [op(), tc()],
        }),
        step({
          key: 'com-cmd',
          title: 'Command uplink round-trip',
          body: 'Send **NOOP** ten times from the ground station. Record how many acknowledgements are received.',
          inputs: [{ key: 'acks', label: 'Acknowledgements received (of 10)', type: 'number', min: 10, max: 10, required: true }],
        }),
      ],
    },
    {
      key: 'com-close',
      title: 'Close-out',
      steps: [
        step({
          key: 'com-off',
          title: 'Power down and safe',
          body: 'Send **SAFE_MODE**, then switch the bench supply off. Confirm current drops to zero.',
          inputs: [{ key: 'off', label: 'Supply off, RBF pin installed', type: 'checkbox', required: true }],
          signoffs: [op(), qa()],
        }),
      ],
    },
  ],
};

/** A short functional test repeated after each environmental test and compared with the baseline. */
export const EPS_SHORT_MARKDOWN = `# EPS short functional test (example)

## Compare with the baseline
### Record idle current and rails
- Verifies: EPS-001
Apply 8.0 V to J1 with a 0.6 A limit and wait 10 s. Each value must be in limits and close to its value before the environmental test.
- Measure: Steady-state input current = 40..120 mA
- Metric: eps.i_idle
- Shift: 10 %
- Measure: 3V3 rail = 3.135..3.465 V
- Metric: eps.3v3
- Shift: 1 %
- Measure: 5V rail = 4.75..5.25 V
- Metric: eps.5v
- Shift: 1 %
- Sign: operator, qa

### Measure converter efficiency
Load the 5 V rail with 1 A.
- Measure: Output voltage = 4.75..5.25 V
- Metric: eps.5v_load
- Measure: Output current = 0.95..1.05 A
- Measure: Input voltage = 7..8.4 V
- Measure: Input current (A)
- Calc: Efficiency = 100 * [Output voltage] * [Output current] / ([Input voltage] * [Input current]) | >= 85 %
- Metric: eps.eff_5v
- Photo: Load and supply displays
- Sign: operator, qa

### Look for damage
- Choose: Visual inspection (No anomalies|Anomaly found) = No anomalies
- Photo: Board, top and bottom
- Sign: operator, qa
`;

export const DEMO_REQUIREMENTS = [
  { identifier: 'SYS-001', title: 'Total mass', text: 'The satellite shall have a mass of 6.00 kg or less.', source: 'Example launch ICD rev B', methods: ['test'] },
  { identifier: 'SYS-002', title: 'RF silence after deployment', text: 'The satellite shall not transmit for at least 45 minutes after deployment.', source: 'Example launch ICD rev B', methods: ['test'] },
  { identifier: 'SYS-003', title: 'Orbital lifetime', text: 'The satellite shall re-enter within 5 years of end of mission.', source: 'Example licence condition', methods: ['analysis'] },
  { identifier: 'SYS-004', title: 'Unpowered during launch', text: 'The satellite shall stay unpowered while the RBF pin is in or the deployment switches are pressed.', source: 'Example launch ICD rev B', methods: ['test'] },
  { identifier: 'EPS-001', title: 'Regulated rails', text: 'The EPS shall keep the 3.3 V and 5 V rails within ±5 %.', source: 'Example EPS specification', methods: ['test'] },
  { identifier: 'EPS-002', title: '5 V rail load', text: 'The EPS shall supply 1 A at 5 V without any part above 60 °C.', source: 'Example EPS specification', methods: ['test'] },
  { identifier: 'EPS-003', title: 'Battery voltage telemetry', text: 'The EPS shall report battery voltage to within 100 mV.', source: 'Example EPS specification', methods: ['test'] },
];
