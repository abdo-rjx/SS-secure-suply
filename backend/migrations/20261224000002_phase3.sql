-- Phase 3: indexer, admin tx verification, code verification counts and alerts.

CREATE TABLE indexer_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    last_block BIGINT NOT NULL DEFAULT -1
);

INSERT INTO indexer_state (id, last_block) VALUES (1, -1);

CREATE TABLE chain_events (
    id BIGSERIAL PRIMARY KEY,
    block_number BIGINT NOT NULL,
    tx_hash TEXT NOT NULL,
    log_index INTEGER NOT NULL,
    carton_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    action TEXT NOT NULL,
    actor TEXT NOT NULL,
    event_timestamp BIGINT NOT NULL,
    data TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tx_hash, log_index)
);

CREATE INDEX chain_events_carton_idx ON chain_events (carton_id);
CREATE INDEX chain_events_code_hash_idx ON chain_events (code_hash);

-- Every admin transaction hash can be used once only.
CREATE TABLE used_tx_hashes (
    tx_hash TEXT PRIMARY KEY,
    actor_request_id BIGINT NOT NULL REFERENCES actor_requests(id),
    action TEXT NOT NULL CHECK (action IN ('approve', 'suspend', 'reactivate')),
    used_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE unit_verifications (
    code_hash TEXT PRIMARY KEY,
    count BIGINT NOT NULL DEFAULT 0,
    first_verified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_verified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE alerts (
    id BIGSERIAL PRIMARY KEY,
    code_hash TEXT NOT NULL,
    carton_id BIGINT,
    cooperative_address TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('sold_threshold', 'any_threshold')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (code_hash, kind)
);
