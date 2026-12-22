"""Republish OpenC3 COSMOS telemetry items as Ingenium channels.

Talks to COSMOS only through its documented JSON-RPC API (the same one COSMOS's
own scripting uses); no COSMOS code is imported or modified.

    export INGENIUM_URL=http://ingenium.local:3000 INGENIUM_TOKEN=aig_...
    export COSMOS_URL=http://localhost:2900 COSMOS_PASSWORD=...   # Core: the password you set
    python cosmos_bridge.py "INST HEALTH_STATUS TEMP1=inst.temp1" "INST HEALTH_STATUS GROUND1STATUS"

Each argument is "TARGET PACKET ITEM[=channel]"; without "=channel" the channel
is target.item in lower case.
"""
import argparse
import json
import os
import sys
import time
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from ingenium_client import IngeniumClient, IngeniumError  # noqa: E402


class Cosmos:
    def __init__(self, url: str, password: str, scope: str = "DEFAULT"):
        self.url = url.rstrip("/") + "/openc3-api/api"
        self.password = password
        self.scope = scope
        self.id = 0

    def call(self, method: str, *params, **kw):
        self.id += 1
        body = {"jsonrpc": "2.0", "method": method, "params": list(params), "id": self.id, "keyword_params": {"scope": self.scope, **kw}}
        req = urllib.request.Request(
            self.url,
            data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json-rpc", "Authorization": self.password},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=10) as r:
            resp = json.loads(r.read())
        if "error" in resp:
            raise RuntimeError(resp["error"].get("message", resp["error"]))
        return resp["result"]

    def tlm(self, target: str, packet: str, item: str, value_type: str = "CONVERTED"):
        return self.call("tlm", target, packet, item, type=value_type)


def parse_item(spec: str):
    left, _, channel = spec.partition("=")
    parts = left.split()
    if len(parts) != 3:
        raise SystemExit(f'Bad item "{spec}": use "TARGET PACKET ITEM[=channel]"')
    target, packet, item = parts
    return target, packet, item, channel or f"{target}.{item}".lower()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("items", nargs="+")
    ap.add_argument("--period", type=float, default=1.0)
    ap.add_argument("--cosmos-url", default=os.environ.get("COSMOS_URL", "http://localhost:2900"))
    ap.add_argument("--scope", default=os.environ.get("COSMOS_SCOPE", "DEFAULT"))
    args = ap.parse_args()

    items = [parse_item(s) for s in args.items]
    cosmos = Cosmos(args.cosmos_url, os.environ.get("COSMOS_PASSWORD", ""), args.scope)
    ing = IngeniumClient()
    print(f"Polling {len(items)} COSMOS items every {args.period}s")
    while True:
        values = {}
        for target, packet, item, channel in items:
            try:
                v = cosmos.tlm(target, packet, item)
                values[channel] = v if isinstance(v, (int, float, str)) else str(v)
            except Exception as e:  # keep going if one item is missing
                print(f"{target} {packet} {item}: {e}")
        if values:
            try:
                ing.publish(values, source="COSMOS")
            except IngeniumError as e:
                print("publish failed:", e)
        time.sleep(args.period)


if __name__ == "__main__":
    main()
