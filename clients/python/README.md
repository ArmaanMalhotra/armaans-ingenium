# Python client and lab bridges

`ingenium_client.py` is a single file with no dependencies (Python 3.8+, standard library only). It lets any script, instrument or ground-software poller:

- **publish live telemetry**: values appear on the Telemetry page and beside every run input bound to the same channel;
- **record measurements into a run**: limits are checked exactly as if an operator had typed the value, and the record names the instrument as the source.

Instruments can never sign a step. Sign-offs always come from a named person.

## 1. Get a token

An admin opens **Admin → API tokens**, enters a name (for example "Bench DMM" or "Flatsat bridge") and copies the token. It is shown only once. Each token is its own instrument account, so the as-run record shows who recorded what. Revoking a token stops it working immediately.

```bash
export INGENIUM_URL=http://ingenium.local:3000
export INGENIUM_TOKEN=aig_xxxxxxxxxxxxxxxx
```

## 2. Use it

```python
from ingenium_client import IngeniumClient

ing = IngeniumClient()          # reads INGENIUM_URL / INGENIUM_TOKEN
ing.publish({"eps.vbat": 7.91, "obc.temp": 24.5}, source="flatsat", units={"eps.vbat": "V"})

run = [r for r in ing.runs(active=True) if r["procedureNumber"] == "EX-COM-003"][0]
ing.record(run["id"], 7.91, channel="eps.vbat")              # first open step bound to eps.vbat
ing.record(run["id"], 30.1, step_key="com-tx", input_key="fwd")  # or name the step and input
```

`record()` is idempotent. If a network error makes you unsure whether it went through, retry with the same `client_event_id`.

Quick check from the shell:

```bash
python ingenium_client.py                 # list current channels
python ingenium_client.py eps.vbat 7.9    # publish one value
```

## 3. Ready-made bridges (`examples/`)

| Script | What it does | Extra packages |
|---|---|---|
| `simulate.py` | Fake flatsat publishing the channels used by the example procedures | none |
| `scpi_dmm.py` | Polls a SCPI multimeter, power supply or load (`MEAS:VOLT:DC?`) through PyVISA | `pyvisa`, `pyvisa-py` |
| `serial_bridge.py` | Turns `name=value` lines from a UART (GSE, flatsat debug port, Arduino fixture) into channels | `pyserial` |
| `udp_telemetry.py` | Republishes JSON datagrams from your ground software | none |
| `cosmos_bridge.py` | Polls OpenC3 COSMOS telemetry items over the COSMOS JSON-RPC API | none |

`cosmos_bridge.py` talks to COSMOS only over its network API. It doesn't include, link to or modify any COSMOS code.

## Raw HTTP

```bash
curl -X POST $INGENIUM_URL/api/telemetry -H "Authorization: Bearer $INGENIUM_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"source":"bench","points":[{"channel":"dmm.v1","value":3.301,"unit":"V"}]}'

curl -X POST $INGENIUM_URL/api/runs/<run-id>/measurements -H "Authorization: Bearer $INGENIUM_TOKEN" \
  -H "Content-Type: application/json" -d '{"channel":"eps.vbat","value":7.91}'
```
