CREATE TABLE IF NOT EXISTS sites (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL
);
CREATE TABLE IF NOT EXISTS units (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, site_id int NOT NULL REFERENCES sites,
  label text NOT NULL, UNIQUE(site_id,label)
);
CREATE TABLE IF NOT EXISTS users (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text UNIQUE NOT NULL,
  name text NOT NULL, password_hash text
);
CREATE TABLE IF NOT EXISTS memberships (
  user_id int REFERENCES users, unit_id int REFERENCES units,
  role text NOT NULL CHECK (role IN ('resident','staff','admin','guard')),
  listed boolean NOT NULL DEFAULT false, seen int NOT NULL DEFAULT 0, PRIMARY KEY(user_id,unit_id)
);
CREATE INDEX IF NOT EXISTS members_by_unit ON memberships(unit_id,user_id);
CREATE TABLE IF NOT EXISTS sessions (
  token text PRIMARY KEY, user_id int NOT NULL, unit_id int NOT NULL, expires timestamptz NOT NULL,
  FOREIGN KEY (user_id,unit_id) REFERENCES memberships ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS invitations (
  token text PRIMARY KEY, unit_id int NOT NULL REFERENCES units, email text NOT NULL, role text NOT NULL,
  issuer int REFERENCES users, expires timestamptz NOT NULL DEFAULT now()+interval '48 hours'
);
CREATE TABLE IF NOT EXISTS alerts (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, site_id int NOT NULL REFERENCES sites,
  unit_id int REFERENCES units, message text NOT NULL, source text UNIQUE, page text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS alerts_unit ON alerts(site_id,unit_id,id DESC);
CREATE TABLE IF NOT EXISTS instance (singleton boolean PRIMARY KEY CHECK(singleton), demo boolean NOT NULL);

CREATE OR REPLACE FUNCTION courtyard_alert_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'sessions' THEN
    PERFORM pg_notify('courtyard_change', 'session-' || OLD.token);
  ELSIF NEW.unit_id IS NULL THEN
    PERFORM pg_notify('courtyard_change','site-' || NEW.site_id);
  ELSE
    PERFORM pg_notify('courtyard_change','unit-' || NEW.unit_id);
  END IF;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER courtyard_insert_alert AFTER INSERT ON alerts
  FOR EACH ROW EXECUTE FUNCTION courtyard_alert_change();
CREATE OR REPLACE TRIGGER courtyard_revoke_session AFTER DELETE ON sessions
  FOR EACH ROW EXECUTE FUNCTION courtyard_alert_change();
