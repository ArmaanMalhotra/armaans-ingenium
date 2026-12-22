"""Bridge a serial port (GSE box, flatsat debug UART, Arduino test fixture) to telemetry.

Each line like   vbat=7.92 temp=24.1 rssi=-61   becomes channels prefix.vbat, prefix.temp, ...
(separators: spaces, commas or semicolons; non-numeric values are published as text).

    pip install pyserial
    export INGENIUM_URL=http://ingenium.local:3000 INGENIUM_TOKEN=aig_...
    python serial_bridge.py --port /dev/ttyUSB0 --baud 115200 --prefix eps
"""
import argparse
import os
import re
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from ingenium_client import IngeniumClient, IngeniumError  # noqa: E402

PAIR = re.compile(r"([A-Za-z][\w.:/-]*)\s*=\s*([^\s,;]+)")


def parse(line: str):
    out = {}
    for name, raw in PAIR.findall(line):
        try:
            out[name] = float(raw)
        except ValueError:
            out[name] = raw
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", required=True)
    ap.add_argument("--baud", type=int, default=115200)
    ap.add_argument("--prefix", default="", help="Channel prefix, e.g. eps -> eps.vbat")
    ap.add_argument("--min-interval", type=float, default=0.5, help="Seconds between publishes (batches lines)")
    args = ap.parse_args()

    import serial  # pyserial

    ing = IngeniumClient()
    ser = serial.Serial(args.port, args.baud, timeout=1)
    print(f"Listening on {args.port} @ {args.baud}")
    pending = {}
    last = 0.0
    while True:
        line = ser.readline().decode("utf-8", errors="replace").strip()
        if line:
            for k, v in parse(line).items():
                pending[f"{args.prefix}.{k}" if args.prefix else k] = v
        if pending and time.time() - last >= args.min_interval:
            try:
                ing.publish(pending, source=f"serial {args.port}")
                print(pending)
            except IngeniumError as e:
                print("publish failed:", e)
            pending = {}
            last = time.time()


if __name__ == "__main__":
    main()
