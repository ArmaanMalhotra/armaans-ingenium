"""Publish a fake flatsat (sine waves + noise) so you can try telemetry-bound inputs
without hardware. Uses the same channel names as the example procedures.

    export INGENIUM_URL=http://localhost:3000 INGENIUM_TOKEN=aig_...
    python simulate.py
"""
import math
import os
import random
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from ingenium_client import IngeniumClient, IngeniumError  # noqa: E402


def main():
    ing = IngeniumClient()
    t0 = time.time()
    units = {"eps.vbat": "V", "eps.ibus_ma": "mA", "obc.temp": "°C", "gs.rssi": "dBm", "pm.fwd_dbm": "dBm", "dmm.v1": "V", "dmm.v2": "V", "psu.i_ma": "mA", "psu.i_peak": "A"}
    print("Publishing simulated flatsat telemetry. Ctrl-C to stop.")
    while True:
        t = time.time() - t0
        tx = int(t // 20) % 3 == 2
        n = lambda a: random.uniform(-a, a)  # noqa: E731
        values = {
            "eps.vbat": round(7.9 - 0.02 * math.sin(t / 60) + n(0.008), 3),
            "eps.ibus_ma": round((1180 if tx else 165) + n(25 if tx else 6)),
            "obc.temp": round(24 + 3 * math.sin(t / 120) + n(0.2), 1),
            "gs.rssi": round(-62 + n(2.5), 1),
            "pm.fwd_dbm": round(30.2 + n(0.25), 2) if tx else round(-40 + n(1), 1),
            "pm.vswr": round(1.18 + n(0.03), 2),
            "dmm.v1": round(3.301 + n(0.002), 4),
            "dmm.v2": round(5.012 + n(0.004), 4),
            "psu.i_ma": round(88 + n(2), 1),
            "psu.i_peak": round(0.41 + n(0.01), 3),
        }
        try:
            ing.publish(values, source="simulate.py", units=units)
        except IngeniumError as e:
            print("publish failed:", e)
        time.sleep(1)


if __name__ == "__main__":
    main()
