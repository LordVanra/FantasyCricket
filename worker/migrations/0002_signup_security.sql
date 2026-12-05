CREATE TABLE challenge_redemptions (
 token_hash TEXT PRIMARY KEY,
 expires_at INTEGER NOT NULL
);
CREATE INDEX challenge_expiry ON challenge_redemptions(expires_at);
