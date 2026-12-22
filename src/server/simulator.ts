// A simulated flatsat + bench instruments publishing telemetry once a second.
// Used by the browser demo and by `SIM_TELEMETRY=true` on a server, so the
// telemetry-bound inputs have something live to show without real hardware.
import { ingest } from './telemetry.ts';

let timer: ReturnType<typeof setInterval> | null = null;

export function startSimulator(periodMs = 1000) {
  if (timer) return;
  const t0 = Date.now();
  const noise = (a: number) => (Math.random() - 0.5) * 2 * a;
  const tick = () => {
    const t = (Date.now() - t0) / 1000;
    const txOn = Math.floor(t / 20) % 3 === 2; // a 20 s "carrier" every minute
    const r = (v: number, d = 3) => Number(v.toFixed(d));
    ingest(
      {
        source: 'Flatsat simulator',
        points: [
          { channel: 'eps.vbat', value: r(7.9 - 0.02 * Math.sin(t / 60) + noise(0.008)), unit: 'V' },
          { channel: 'eps.ibus_ma', value: r((txOn ? 1180 : 165) + noise(txOn ? 25 : 6), 0), unit: 'mA' },
          { channel: 'obc.temp', value: r(24 + 3 * Math.sin(t / 120) + noise(0.2), 1), unit: '°C' },
          { channel: 'gs.rssi', value: r(-62 + noise(2.5), 1), unit: 'dBm' },
          { channel: 'pm.fwd_dbm', value: txOn ? r(30.2 + noise(0.25), 2) : r(-40 + noise(1), 1), unit: 'dBm' },
          { channel: 'pm.vswr', value: r(1.18 + noise(0.03), 2) },
          { channel: 'dmm.v1', value: r(3.301 + noise(0.002), 4), unit: 'V' },
          { channel: 'dmm.v2', value: r(5.012 + noise(0.004), 4), unit: 'V' },
          { channel: 'psu.i_ma', value: r(88 + noise(2), 1), unit: 'mA' },
          { channel: 'psu.i_peak', value: r(0.41 + noise(0.01), 3), unit: 'A' },
          { channel: 'tvac.shroud_c', value: r(-20 + 15 * Math.sin(t / 300), 1), unit: '°C' },
          { channel: 'tvac.pressure_torr', value: Number((2.1e-6 * (1 + noise(0.05))).toExponential(2)), unit: 'Torr' },
        ],
      },
      'Flatsat simulator',
    );
  };
  tick();
  timer = setInterval(tick, periodMs);
  (timer as any).unref?.();
}

export function stopSimulator() {
  if (timer) clearInterval(timer);
  timer = null;
}
