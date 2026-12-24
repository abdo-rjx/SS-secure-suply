-- Phase 4: product sheets. The chain stores only the sheet hash; the sheet text
-- itself is shared through the backend so every dashboard shows the same data.

CREATE TABLE product_sheets (
    id BIGSERIAL PRIMARY KEY,
    cooperative_address TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    origin TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (cooperative_address, content_hash)
);

CREATE INDEX product_sheets_hash_idx ON product_sheets (content_hash);
