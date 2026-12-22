import { describe, expect, it } from 'vitest';
import { importMarkdown, IMPORT_EXAMPLE, parseMeasure } from '../src/shared/import.ts';

describe('markdown import', () => {
  it('parses limits in the common forms', () => {
    expect(parseMeasure('3V3 rail = 3.135..3.465 V')).toMatchObject({ label: '3V3 rail', min: 3.135, max: 3.465, unit: 'V' });
    expect(parseMeasure('Board temperature <= 60 °C')).toMatchObject({ label: 'Board temperature', max: 60, unit: '°C' });
    expect(parseMeasure('Beacons >= 5')).toMatchObject({ label: 'Beacons', min: 5 });
    expect(parseMeasure('Supply current (mA)')).toMatchObject({ label: 'Supply current', unit: 'mA' });
  });

  it('imports the example into a valid procedure', () => {
    const r = importMarkdown(IMPORT_EXAMPLE);
    expect(r.errors).toEqual([]);
    expect(r.title).toBe('Reaction Wheel Functional Test');
    expect(r.stats).toEqual({ sections: 2, steps: 4, inputs: 7 });
    const spin = r.content!.sections[1].steps[0];
    expect(spin.hazardous).toBe(true);
    expect(spin.callouts[0].level).toBe('caution');
    expect(spin.inputs[0]).toMatchObject({ min: 2950, max: 3050, unit: 'rpm', channel: 'adcs.rw_speed' });
    expect(spin.inputs[2]).toMatchObject({ type: 'select', options: ['No', 'Yes'], expected: 'No' });
    expect(spin.signoffs.map((s) => s.role)).toEqual(['operator', 'qa']);
    expect(r.content!.sections[1].steps[1].holdPoint).toBe(true);
  });

  it('reports when nothing looks like a step', () => {
    expect(importMarkdown('just some words').errors.length).toBe(1);
  });
});
