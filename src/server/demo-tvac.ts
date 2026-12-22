// A thermal-vacuum checkout written in the plain-text import format (see
// src/shared/import.ts) — the demo seeds it through the importer, and it is left
// "in review" so approvers have something to sign. Invented values, not flight data.
export const TVAC_MARKDOWN = `# Thermal Vacuum Functional Checkout (example)

## Pre-test
### Confirm chamber configuration
Spacecraft mounted on the thermal plate with the flight-like interface. Thermocouples TC1–TC8 installed per the TC map. GSE umbilical routed through the feedthrough.
> CAUTION: Verify the RBF pin is installed before closing the chamber door.
- Check: Thermocouples TC1–TC8 read room temperature (±2 °C)
- Check: RBF pin installed
- Photo: Spacecraft on thermal plate before door close
- Sign: operator, qa

### Pump down [hold]
Start the roughing pump, then the turbo pump at 1e-2 Torr. Proceed when below the vacuum limit.
- Measure: Chamber pressure <= 1e-5 Torr
- Channel: tvac.pressure_torr
- Sign: operator, conductor

## Hot plateau
### Soak at +50 °C
Ramp the shroud to +50 °C at no more than 2 °C/min. Soak for 2 hours after the plate stabilises (±1 °C over 15 min).
- Measure: Shroud temperature = 48..52 °C
- Channel: tvac.shroud_c
- Measure: OBC temperature <= 60 °C
- Channel: obc.temp

### Hot functional test [hazard]
Power on through the umbilical and run the short functional test (beacon, telemetry, NOOP x10).
- Measure: Battery bus voltage = 7.0..8.4 V
- Channel: eps.vbat
- Measure: Bus current = 80..260 mA
- Channel: eps.ibus_ma
- Choose: Short functional test result (Pass|Fail) = Pass
- Sign: operator, qa

## Cold plateau
### Soak at −20 °C
Ramp to −20 °C and soak 2 hours after stabilisation.
- Measure: Shroud temperature = -22..-18 °C
- Channel: tvac.shroud_c

### Cold start and functional test [hazard]
Cold start from fully off. Record the time from power-on to first beacon.
- Measure: Time to first beacon <= 30 s
- Choose: Short functional test result (Pass|Fail) = Pass
- Sign: operator, qa

## Close-out
### Return to ambient and vent
Return to +25 °C, then vent with dry nitrogen. Inspect for condensation before opening.
- Check: No condensation or visible damage
- Photo: Spacecraft after door open
- Sign: operator, qa
`;
