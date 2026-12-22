"""Listen for JSON telemetry datagrams and republish them.

Accepts either {"eps.vbat": 7.9, "obc.temp": 24} or
{"points": [{"channel": "eps.vbat", "value": 7.9, "unit": "V"}]}.

    export INGENIUM_URL=http://ingenium.local:3000 INGENIUM_TOKEN=aig_...
    python udp_telemetry.py --port 5005
    # test:  echo '{"eps.vbat": 7.9}' | nc -u -w1 127.0.0.1 5005
"""
import argparse
import json
import os
import socket
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from ingenium_client import IngeniumClient, IngeniumError  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=5005)
    ap.add_argument("--source", default="UDP")
    args = ap.parse_args()

    ing = IngeniumClient()
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind((args.host, args.port))
    print(f"Listening for JSON datagrams on udp://{args.host}:{args.port}")
    while True:
        data, addr = sock.recvfrom(65535)
        try:
            msg = json.loads(data)
            points = msg["points"] if isinstance(msg, dict) and "points" in msg else msg
            ing.publish(points, source=f"{args.source} {addr[0]}")
        except (ValueError, KeyError, TypeError) as e:
            print(f"bad datagram from {addr}: {e}")
        except IngeniumError as e:
            print("publish failed:", e)


if __name__ == "__main__":
    main()
