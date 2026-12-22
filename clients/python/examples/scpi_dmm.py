"""Read a SCPI bench multimeter with PyVISA and publish it as telemetry.

    pip install pyvisa pyvisa-py      # plus a USB/LAN backend for your instrument
    export INGENIUM_URL=http://ingenium.local:3000 INGENIUM_TOKEN=aig_...
    python scpi_dmm.py --resource "TCPIP0::192.168.1.50::INSTR" --channel dmm.v1

Optionally, record a single reading straight into a run:
    python scpi_dmm.py --resource ... --record-run <run-id> --once
"""
import argparse
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from ingenium_client import IngeniumClient  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--resource", required=True, help='VISA resource, e.g. "USB0::0x2A8D::0x1301::MY123::INSTR"')
    ap.add_argument("--channel", default="dmm.v1")
    ap.add_argument("--query", default="MEAS:VOLT:DC?", help="SCPI query returning one number")
    ap.add_argument("--unit", default="V")
    ap.add_argument("--period", type=float, default=1.0)
    ap.add_argument("--record-run", help="Also record into this run (matched by channel)")
    ap.add_argument("--once", action="store_true")
    args = ap.parse_args()

    import pyvisa  # imported here so --help works without it

    rm = pyvisa.ResourceManager()
    inst = rm.open_resource(args.resource)
    inst.timeout = 5000
    print("Connected:", inst.query("*IDN?").strip())
    ing = IngeniumClient()
    while True:
        value = float(inst.query(args.query))
        ing.publish({args.channel: value}, source=f"SCPI {args.resource}", units={args.channel: args.unit})
        print(f"{args.channel} = {value} {args.unit}")
        if args.record_run:
            r = ing.record(args.record_run, value, channel=args.channel, source_kind="instrument", source_name="Bench DMM")
            print(f"  recorded into step {r['stepKey']} / {r['inputKey']}")
        if args.once:
            break
        time.sleep(args.period)


if __name__ == "__main__":
    main()
