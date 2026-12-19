CREATE TABLE transfers(id TEXT PRIMARY KEY,order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),reference TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('initiated','verified','failed')),initiated INTEGER NOT NULL,verified INTEGER);
CREATE TABLE webhook_events(id TEXT PRIMARY KEY,kind TEXT NOT NULL,order_id TEXT NOT NULL REFERENCES orders(id),received INTEGER NOT NULL);
