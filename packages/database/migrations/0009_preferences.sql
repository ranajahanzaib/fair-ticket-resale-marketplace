CREATE TABLE notification_preferences(user_id TEXT PRIMARY KEY REFERENCES users(id),offer_notifications INTEGER NOT NULL DEFAULT 1 CHECK(offer_notifications IN (0,1)));
