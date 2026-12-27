-- Password accounts (Argon2id). A user signs in with a password OR with Google,
-- never both automatically: google_sub is NULL for password accounts, and
-- password_hash is NULL for Google-only accounts.

ALTER TABLE users ALTER COLUMN google_sub DROP NOT NULL;
ALTER TABLE users ADD COLUMN password_hash TEXT;

ALTER TABLE users ADD CONSTRAINT users_login_method_present
    CHECK (google_sub IS NOT NULL OR password_hash IS NOT NULL);
