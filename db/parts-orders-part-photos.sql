-- Additive only: run as schema owner on the existing dedicated Parts Orders database.
-- Does not modify the ledger, invites or sessions. No public objects or bucket.
BEGIN;
CREATE TABLE parts_orders.part_photos (
 part_id uuid PRIMARY KEY,
 jpeg bytea NOT NULL CHECK (
  octet_length(jpeg) BETWEEN 32 AND 196608
  AND substring(jpeg FROM 1 FOR 2)=decode('ffd8','hex')
  AND substring(jpeg FROM octet_length(jpeg)-1)=decode('ffd9','hex')
 )
);
REVOKE ALL ON parts_orders.part_photos FROM PUBLIC;
ALTER TABLE parts_orders.part_photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY runtime_only ON parts_orders.part_photos TO parts_orders_runtime USING (true) WITH CHECK (true);
GRANT SELECT,INSERT,UPDATE,DELETE ON parts_orders.part_photos TO parts_orders_runtime;
COMMIT;
