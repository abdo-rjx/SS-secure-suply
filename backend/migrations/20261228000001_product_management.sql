-- Product management: archive/restore a sheet, keep old versions for the
-- cartons that already reference them, and track a carton creation in flight.

ALTER TABLE product_sheets ADD COLUMN archived_at TIMESTAMPTZ;
ALTER TABLE product_sheets ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- One row per code generation for a product. Rows expire after a few minutes.
-- A product cannot be deleted or edited in place while a live row exists.
CREATE TABLE pending_carton_creations (
    id BIGSERIAL PRIMARY KEY,
    cooperative_address TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX pending_carton_creations_hash_idx ON pending_carton_creations (content_hash);
