// Database schema. Migrations run once, in order, at startup.
// Statements are separated by a line "-- next" after the semicolon.
//
// Record-keeping guarantees are enforced HERE, in the database, not only in app code:
//  - run_events, approvals, audit_events, attachments, redline_dispositions are append-only
//    (UPDATE and DELETE raise an error);
//  - a procedure version's content cannot change once it leaves "draft";
//  - a run's procedure snapshot cannot change, and runs cannot be deleted.
export const MIGRATIONS: { id: number; name: string; sql: string }[] = [
  {
    id: 1,
    name: 'initial schema',
    sql: `
CREATE TABLE users (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  roles jsonb NOT NULL DEFAULT '[]',
  active boolean NOT NULL DEFAULT true,
  must_change_password boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- next
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  user_agent text NOT NULL DEFAULT ''
);
-- next
CREATE TABLE procedures (
  id text PRIMARY KEY,
  number text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- next
CREATE TABLE procedure_versions (
  id text PRIMARY KEY,
  procedure_id text NOT NULL REFERENCES procedures(id),
  version_no integer NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','in_review','released','superseded')),
  content jsonb NOT NULL,
  content_hash text NOT NULL,
  change_summary text NOT NULL DEFAULT '',
  based_on_version_id text REFERENCES procedure_versions(id),
  created_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_by text REFERENCES users(id),
  submitted_at timestamptz,
  review_round integer NOT NULL DEFAULT 0,
  released_at timestamptz,
  superseded_at timestamptz,
  locked_by text REFERENCES users(id),
  locked_at timestamptz,
  UNIQUE (procedure_id, version_no)
);
-- next
CREATE TABLE approvals (
  id text PRIMARY KEY,
  version_id text NOT NULL REFERENCES procedure_versions(id),
  review_round integer NOT NULL,
  user_id text NOT NULL REFERENCES users(id),
  user_name text NOT NULL,
  role text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approve','reject')),
  comment text NOT NULL DEFAULT '',
  content_hash text NOT NULL,
  signed_at timestamptz NOT NULL
);
-- next
CREATE TABLE runs (
  id text PRIMARY KEY,
  run_no integer NOT NULL UNIQUE,
  procedure_id text NOT NULL REFERENCES procedures(id),
  version_id text NOT NULL REFERENCES procedure_versions(id),
  version_no integer NOT NULL,
  title text NOT NULL,
  unit_serial text NOT NULL DEFAULT '',
  dry_run boolean NOT NULL DEFAULT false,
  content jsonb NOT NULL,
  content_hash text NOT NULL,
  started_by text NOT NULL REFERENCES users(id),
  started_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'in_progress',
  result text,
  ended_at timestamptz,
  head_seq integer NOT NULL DEFAULT 0,
  head_hash text NOT NULL
);
-- next
CREATE TABLE run_events (
  run_id text NOT NULL REFERENCES runs(id),
  seq integer NOT NULL,
  client_event_id text NOT NULL UNIQUE,
  type text NOT NULL,
  step_key text,
  actor_id text NOT NULL REFERENCES users(id),
  actor_name text NOT NULL,
  payload jsonb NOT NULL,
  auth jsonb NOT NULL,
  device_time text,
  server_time timestamptz NOT NULL,
  prev_hash text NOT NULL,
  hash text NOT NULL,
  PRIMARY KEY (run_id, seq)
);
-- next
CREATE TABLE attachments (
  id text PRIMARY KEY,
  filename text NOT NULL,
  mime text NOT NULL,
  size integer NOT NULL,
  uploaded_by text NOT NULL REFERENCES users(id),
  uploaded_at timestamptz NOT NULL DEFAULT now()
);
-- next
CREATE TABLE redline_dispositions (
  redline_id text PRIMARY KEY,
  run_id text NOT NULL REFERENCES runs(id),
  version_id text NOT NULL REFERENCES procedure_versions(id),
  decision text NOT NULL CHECK (decision IN ('incorporated','declined')),
  note text NOT NULL DEFAULT '',
  decided_by text NOT NULL REFERENCES users(id),
  decided_by_name text NOT NULL,
  decided_at timestamptz NOT NULL DEFAULT now()
);
-- next
CREATE TABLE audit_events (
  seq integer PRIMARY KEY,
  at timestamptz NOT NULL,
  actor_id text,
  actor_name text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  details jsonb NOT NULL,
  prev_hash text NOT NULL,
  hash text NOT NULL
);
-- next
CREATE TABLE audit_head (
  id integer PRIMARY KEY CHECK (id = 1),
  seq integer NOT NULL,
  hash text NOT NULL
);
-- next
INSERT INTO audit_head (id, seq, hash) VALUES (1, 0, '0000000000000000000000000000000000000000000000000000000000000000');
-- next
CREATE INDEX run_events_run ON run_events (run_id, seq);
-- next
CREATE INDEX runs_procedure ON runs (procedure_id);
-- next
CREATE INDEX versions_procedure ON procedure_versions (procedure_id);
-- next
CREATE OR REPLACE FUNCTION forbid_modification() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Records in % are append-only and cannot be changed or deleted', TG_TABLE_NAME;
END
$$ LANGUAGE plpgsql;
-- next
CREATE TRIGGER run_events_append_only BEFORE UPDATE OR DELETE ON run_events FOR EACH ROW EXECUTE FUNCTION forbid_modification();
-- next
CREATE TRIGGER approvals_append_only BEFORE UPDATE OR DELETE ON approvals FOR EACH ROW EXECUTE FUNCTION forbid_modification();
-- next
CREATE TRIGGER audit_events_append_only BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION forbid_modification();
-- next
CREATE TRIGGER attachments_append_only BEFORE UPDATE OR DELETE ON attachments FOR EACH ROW EXECUTE FUNCTION forbid_modification();
-- next
CREATE TRIGGER redline_dispositions_append_only BEFORE UPDATE OR DELETE ON redline_dispositions FOR EACH ROW EXECUTE FUNCTION forbid_modification();
-- next
CREATE OR REPLACE FUNCTION guard_procedure_version() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft procedure versions can be deleted';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'draft' AND (NEW.content IS DISTINCT FROM OLD.content OR NEW.content_hash IS DISTINCT FROM OLD.content_hash) THEN
    RAISE EXCEPTION 'Procedure version % is %, its content cannot change', OLD.version_no, OLD.status;
  END IF;
  IF OLD.status IN ('released','superseded') AND NEW.status NOT IN ('released','superseded') THEN
    RAISE EXCEPTION 'A released procedure version cannot go back to draft or review';
  END IF;
  IF OLD.status = 'superseded' AND NEW.status <> 'superseded' THEN
    RAISE EXCEPTION 'A superseded procedure version cannot be re-released';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
-- next
CREATE TRIGGER procedure_versions_guard BEFORE UPDATE OR DELETE ON procedure_versions FOR EACH ROW EXECUTE FUNCTION guard_procedure_version();
-- next
CREATE OR REPLACE FUNCTION guard_run() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Runs cannot be deleted';
  END IF;
  IF NEW.content IS DISTINCT FROM OLD.content OR NEW.content_hash IS DISTINCT FROM OLD.content_hash
     OR NEW.version_id IS DISTINCT FROM OLD.version_id OR NEW.started_by IS DISTINCT FROM OLD.started_by
     OR NEW.started_at IS DISTINCT FROM OLD.started_at OR NEW.run_no IS DISTINCT FROM OLD.run_no THEN
    RAISE EXCEPTION 'A run''s procedure snapshot and start record cannot change';
  END IF;
  IF OLD.status IN ('completed','aborted') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'A closed run cannot be reopened';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
-- next
CREATE TRIGGER runs_guard BEFORE UPDATE OR DELETE ON runs FOR EACH ROW EXECUTE FUNCTION guard_run();
`,
  },
  {
    id: 2,
    name: 'hardware units, anomalies, instruments',
    sql: `
CREATE TABLE units (
  id text PRIMARY KEY,
  serial text NOT NULL UNIQUE,
  part_number text NOT NULL DEFAULT '',
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'component' CHECK (kind IN ('spacecraft','subsystem','assembly','component','gse')),
  status text NOT NULL DEFAULT 'in_work' CHECK (status IN ('in_work','in_test','integrated','ready','flight','hold','failed','scrapped')),
  parent_id text REFERENCES units(id),
  location text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- next
CREATE TABLE unit_events (
  id text PRIMARY KEY,
  unit_id text NOT NULL REFERENCES units(id),
  at timestamptz NOT NULL DEFAULT now(),
  type text NOT NULL,
  actor_id text,
  actor_name text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'
);
-- next
CREATE INDEX unit_events_unit ON unit_events (unit_id, at);
-- next
CREATE TRIGGER unit_events_append_only BEFORE UPDATE OR DELETE ON unit_events FOR EACH ROW EXECUTE FUNCTION forbid_modification();
-- next
ALTER TABLE runs ADD COLUMN unit_id text REFERENCES units(id);
-- next
ALTER TABLE runs ADD COLUMN retest_of text;
-- next
CREATE TABLE anomalies (
  id text PRIMARY KEY,
  number integer NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  severity text NOT NULL DEFAULT 'major' CHECK (severity IN ('minor','major','critical')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','investigating','dispositioned','closed')),
  unit_id text REFERENCES units(id),
  run_id text REFERENCES runs(id),
  step_key text,
  step_number text,
  disposition text CHECK (disposition IN ('use_as_is','rework','repair','retest','scrap','return_to_vendor')),
  root_cause text NOT NULL DEFAULT '',
  corrective_action text NOT NULL DEFAULT '',
  retest_run_id text REFERENCES runs(id),
  opened_by text NOT NULL REFERENCES users(id),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_by text REFERENCES users(id),
  closed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- next
CREATE TABLE anomaly_events (
  id text PRIMARY KEY,
  anomaly_id text NOT NULL REFERENCES anomalies(id),
  at timestamptz NOT NULL DEFAULT now(),
  type text NOT NULL,
  actor_id text,
  actor_name text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'
);
-- next
CREATE TRIGGER anomaly_events_append_only BEFORE UPDATE OR DELETE ON anomaly_events FOR EACH ROW EXECUTE FUNCTION forbid_modification();
-- next
CREATE TABLE api_tokens (
  id text PRIMARY KEY,
  name text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  user_id text NOT NULL REFERENCES users(id),
  created_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
-- next
CREATE OR REPLACE FUNCTION guard_run() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Runs cannot be deleted';
  END IF;
  IF NEW.content IS DISTINCT FROM OLD.content OR NEW.content_hash IS DISTINCT FROM OLD.content_hash
     OR NEW.version_id IS DISTINCT FROM OLD.version_id OR NEW.started_by IS DISTINCT FROM OLD.started_by
     OR NEW.started_at IS DISTINCT FROM OLD.started_at OR NEW.run_no IS DISTINCT FROM OLD.run_no
     OR NEW.unit_id IS DISTINCT FROM OLD.unit_id OR NEW.unit_serial IS DISTINCT FROM OLD.unit_serial THEN
    RAISE EXCEPTION 'A run''s procedure snapshot and start record cannot change';
  END IF;
  IF OLD.status IN ('completed','aborted') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'A closed run cannot be reopened';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
`,
  },
  {
    id: 3,
    name: 'equipment registry, run phase and baseline',
    sql: `
CREATE TABLE equipment (
  id text PRIMARY KEY,
  asset_id text NOT NULL,
  name text NOT NULL,
  serial text NOT NULL DEFAULT '',
  cal_required boolean NOT NULL DEFAULT true,
  cal_due text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  retired boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- next
CREATE UNIQUE INDEX equipment_asset ON equipment (lower(asset_id));
-- next
CREATE TABLE requirements (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  title text NOT NULL,
  text text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT '',
  methods jsonb NOT NULL DEFAULT '[]',
  closure text,
  closure_note text NOT NULL DEFAULT '',
  closed_by_name text,
  closed_at timestamptz,
  reworded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- next
CREATE UNIQUE INDEX requirements_identifier ON requirements (lower(identifier));
-- next
CREATE TABLE hardware_log (
  id text PRIMARY KEY,
  unit_id text NOT NULL REFERENCES units(id),
  seq integer NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL,
  item text NOT NULL DEFAULT '',
  value double precision,
  value_unit text NOT NULL DEFAULT '',
  min double precision,
  max double precision,
  rework boolean NOT NULL DEFAULT false,
  equipment jsonb,
  note text NOT NULL DEFAULT '',
  files jsonb NOT NULL DEFAULT '[]',
  ref_id text REFERENCES hardware_log(id),
  run_id text REFERENCES runs(id),
  actor_id text NOT NULL REFERENCES users(id),
  actor_name text NOT NULL,
  UNIQUE (unit_id, seq)
);
-- next
CREATE TRIGGER hardware_log_append_only BEFORE UPDATE OR DELETE ON hardware_log FOR EACH ROW EXECUTE FUNCTION forbid_modification();
-- next
ALTER TABLE runs ADD COLUMN phase text;
-- next
ALTER TABLE runs ADD COLUMN baseline_run_id text REFERENCES runs(id);
-- next
CREATE INDEX runs_unit ON runs (unit_id, run_no);
-- next
CREATE OR REPLACE FUNCTION guard_run_context() RETURNS trigger AS $$
BEGIN
  IF NEW.phase IS DISTINCT FROM OLD.phase OR NEW.baseline_run_id IS DISTINCT FROM OLD.baseline_run_id OR NEW.dry_run IS DISTINCT FROM OLD.dry_run THEN
    RAISE EXCEPTION 'A run''s phase, baseline and dry-run flag cannot change after it starts';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
-- next
CREATE TRIGGER runs_context_guard BEFORE UPDATE ON runs FOR EACH ROW EXECUTE FUNCTION guard_run_context();
`,
  },
];
