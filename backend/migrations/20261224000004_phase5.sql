-- Phase 5: scan de-duplication, customer saved products and suspicious reports.

CREATE TABLE verification_scans (
    code_hash TEXT NOT NULL,
    scan_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (code_hash, scan_id)
);

CREATE TABLE saved_products (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    carton_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, code_hash)
);

CREATE TABLE reports (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID REFERENCES users(id),
    code_hash TEXT NOT NULL,
    carton_id BIGINT,
    cooperative_address TEXT,
    message TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX reports_cooperative_idx ON reports (cooperative_address);
