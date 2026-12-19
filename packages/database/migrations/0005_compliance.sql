CREATE TABLE jurisdictions(id TEXT PRIMARY KEY,country TEXT NOT NULL,subdivision TEXT,currency TEXT NOT NULL);
CREATE TABLE policy_versions(id TEXT PRIMARY KEY,jurisdiction_id TEXT NOT NULL REFERENCES jurisdictions(id),effective TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('sandbox','proposed','enacted')),config TEXT NOT NULL);
CREATE TABLE policy_evaluations(id TEXT PRIMARY KEY,actor TEXT,version_id TEXT NOT NULL REFERENCES policy_versions(id),subject TEXT NOT NULL,stage TEXT NOT NULL,result TEXT NOT NULL,created INTEGER NOT NULL);
CREATE TABLE ticket_purchase_orders(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),type_id INTEGER NOT NULL REFERENCES ticket_types(id),verified_quantity INTEGER NOT NULL CHECK(verified_quantity>0),purchase_limit INTEGER NOT NULL CHECK(purchase_limit>0));
CREATE TABLE ticket_order_links(ticket_id TEXT PRIMARY KEY REFERENCES tickets(id),order_id TEXT NOT NULL REFERENCES ticket_purchase_orders(id));
CREATE INDEX purchase_order_tickets ON ticket_order_links(order_id);
INSERT INTO jurisdictions VALUES('uk','GB',NULL,'GBP');
INSERT INTO policy_versions VALUES('uk-sandbox-v1','uk','2025-01-01','sandbox','{"feePayer":"none","eligibleFeeCategories":["mandatory"],"platformFeeLimit":0,"purchaseLimit":4,"requireEvidence":true,"transferMethod":"synthetic","refundRequiredOnFailure":true,"sourceReferences":[],"assumptions":"Illustrative sandbox policy; no legal status asserted."}');
