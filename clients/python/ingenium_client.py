"""Minimal, dependency-free Python client for Armaan's Ingenium.

Publish live telemetry, or record measurements straight into a run, from any
script, lab instrument, serial bridge or ground-software poller.

    from ingenium_client import IngeniumClient
    ing = IngeniumClient("http://ingenium.local:3000", token="aig_...")
    ing.publish({"eps.vbat": 7.91, "obc.temp": 24.5}, source="flatsat")
    ing.record(run_id, 7.91, channel="eps.vbat")

Tokens are created by an admin in Admin -> API tokens. Each token is its own
"instrument" account: it can publish telemetry, record values and attach files,
but it can never sign a step.

Standard library only (urllib + json), Python 3.8+.
"""
from __future__ import annotations

import json
import os
import uuid
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Mapping, Optional, Union

Number = Union[int, float]


class IngeniumError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(f"HTTP {status}: {message}")
        self.status = status
        self.message = message


class IngeniumClient:
    def __init__(self, base_url: Optional[str] = None, token: Optional[str] = None, timeout: float = 10.0):
        self.base_url = (base_url or os.environ.get("INGENIUM_URL") or "http://localhost:3000").rstrip("/")
        self.token = token or os.environ.get("INGENIUM_TOKEN")
        if not self.token:
            raise ValueError("An API token is required (argument or INGENIUM_TOKEN environment variable).")
        self.timeout = timeout

    # ------------------------------------------------------------------ http
    def _request(self, method: str, path: str, body: Any = None) -> Any:
        data = None
        headers = {"Authorization": f"Bearer {self.token}", "Accept": "application/json"}
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(self.base_url + path, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read()
                ctype = resp.headers.get("Content-Type", "")
                return json.loads(raw) if "json" in ctype else raw
        except urllib.error.HTTPError as e:
            try:
                msg = json.loads(e.read()).get("error", e.reason)
            except Exception:
                msg = str(e.reason)
            raise IngeniumError(e.code, msg) from None

    # ------------------------------------------------------------- telemetry
    def publish(
        self,
        points: Union[Mapping[str, Union[Number, str]], Iterable[Mapping[str, Any]]],
        source: str = "script",
        units: Optional[Mapping[str, str]] = None,
    ) -> Dict[str, Any]:
        """Publish live values.

        `points` is either {"channel": value, ...} or a list of
        {"channel": ..., "value": ..., "unit": ..., "at": ISO-8601} dicts.
        """
        if isinstance(points, Mapping):
            now = datetime.now(timezone.utc).isoformat()
            plist: List[Dict[str, Any]] = []
            for ch, v in points.items():
                p: Dict[str, Any] = {"channel": ch, "value": v, "at": now}
                if units and ch in units:
                    p["unit"] = units[ch]
                plist.append(p)
        else:
            plist = [dict(p) for p in points]
        if not plist:
            return {"accepted": 0}
        return self._request("POST", "/api/telemetry", {"source": source, "points": plist})

    def telemetry(self, history: bool = False) -> List[Dict[str, Any]]:
        """Current value of every channel."""
        return self._request("GET", "/api/telemetry" + ("?history=1" if history else ""))

    # ------------------------------------------------------------------ runs
    def runs(self, active: bool = False) -> List[Dict[str, Any]]:
        return self._request("GET", "/api/runs" + ("?active=1" if active else ""))

    def run(self, run_id: str) -> Dict[str, Any]:
        return self._request("GET", f"/api/runs/{run_id}")

    def record(
        self,
        run_id: str,
        value: Union[Number, str],
        channel: Optional[str] = None,
        step_key: Optional[str] = None,
        input_key: Optional[str] = None,
        source_kind: str = "instrument",
        source_name: Optional[str] = None,
        client_event_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Record a measurement into a run.

        Name the step and input (`step_key` + `input_key`), or give only `channel`
        and the value goes to the first open step whose input is bound to it.
        Limits are evaluated exactly as if an operator had typed the value.
        Safe to retry: pass the same `client_event_id` and it is recorded once.
        """
        body: Dict[str, Any] = {
            "value": value,
            "sourceKind": source_kind,
            "clientEventId": client_event_id or f"py-{uuid.uuid4()}",
        }
        if channel:
            body["channel"] = channel
        if step_key:
            body["stepKey"] = step_key
        if input_key:
            body["inputKey"] = input_key
        if source_name:
            body["sourceName"] = source_name
        return self._request("POST", f"/api/runs/{run_id}/measurements", body)


if __name__ == "__main__":
    import sys

    c = IngeniumClient()
    if len(sys.argv) >= 3:
        print(c.publish({sys.argv[1]: float(sys.argv[2])}, source="cli"))
    else:
        for ch in c.telemetry():
            print(f"{ch['channel']:<24} {ch['value']!s:>12} {ch.get('unit', '')}")
