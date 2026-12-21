-- Apply only to the dedicated Parts Orders database, as its schema owner.
-- Provision an INHERIT LOGIN parts_orders_runtime role separately. No password in source.
BEGIN;
CREATE SCHEMA parts_orders;
REVOKE ALL ON SCHEMA parts_orders FROM PUBLIC;
CREATE TABLE parts_orders.ledger (
 id smallint PRIMARY KEY CHECK (id=1),
 rev integer NOT NULL CHECK (rev>=0),
 state jsonb NOT NULL CHECK (jsonb_typeof(state)='object' AND (state->>'revision')::integer=rev)
);
INSERT INTO parts_orders.ledger VALUES (1, 0, '{"revision":0,"fields":[],"orders":[],"parts":[]}');
CREATE TABLE parts_orders.invites (
 id uuid PRIMARY KEY,
 digest text UNIQUE NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
 label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
 used_at timestamptz,
 revoked_at timestamptz
);
CREATE TABLE parts_orders.sessions (
 digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
 role text NOT NULL CHECK(role IN ('owner','member')),
 invite_id uuid REFERENCES parts_orders.invites(id),
 owner_digest text,
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 CHECK((role='owner' AND invite_id IS NULL AND owner_digest IS NOT NULL) OR
       (role='member' AND invite_id IS NOT NULL AND owner_digest IS NULL))
);
REVOKE ALL ON ALL TABLES IN SCHEMA parts_orders FROM PUBLIC;
GRANT USAGE ON SCHEMA parts_orders TO parts_orders_runtime;
GRANT SELECT,UPDATE ON parts_orders.ledger TO parts_orders_runtime;
GRANT SELECT,INSERT,UPDATE ON parts_orders.invites,parts_orders.sessions TO parts_orders_runtime;
ALTER TABLE parts_orders.ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE parts_orders.invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE parts_orders.sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY runtime_only ON parts_orders.ledger TO parts_orders_runtime USING (true) WITH CHECK (true);
CREATE POLICY runtime_only ON parts_orders.invites TO parts_orders_runtime USING (true) WITH CHECK (true);
CREATE POLICY runtime_only ON parts_orders.sessions TO parts_orders_runtime USING (true) WITH CHECK (true);
COMMIT;
