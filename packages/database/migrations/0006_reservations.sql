CREATE TABLE reservations(id TEXT PRIMARY KEY,listing_id TEXT NOT NULL REFERENCES listings(id),buyer TEXT NOT NULL REFERENCES users(id),status TEXT NOT NULL CHECK(status IN ('active','expired','cancelled','consumed')),expires INTEGER NOT NULL,policy TEXT NOT NULL,created INTEGER NOT NULL);
CREATE UNIQUE INDEX one_active_reservation ON reservations(listing_id) WHERE status='active';
CREATE INDEX reservation_expiry ON reservations(status,expires);
