ALTER TABLE offers RENAME TO old_offers;
CREATE TABLE offers(id TEXT PRIMARY KEY,entry_id INTEGER NOT NULL REFERENCES waitlist(id),listing_id TEXT NOT NULL REFERENCES listings(id),expires INTEGER NOT NULL,status TEXT NOT NULL);
INSERT INTO offers SELECT * FROM old_offers;
DROP TABLE old_offers;
CREATE UNIQUE INDEX one_active_offer ON offers(listing_id) WHERE status='active';
CREATE UNIQUE INDEX one_entry_offer ON offers(entry_id) WHERE status='active';
