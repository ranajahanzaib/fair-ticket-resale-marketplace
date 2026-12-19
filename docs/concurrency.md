# Concurrency

D1 batches atomically insert orders, change listing state and record ledger
entries. An order has a unique listing and idempotency key. Active
reservations have a partial unique index on listing ID. Reservation and
checkout queries check the current listing and offer state.

Waitlist IDs provide stable ordering. Active offers have unique indexes on
listing and entry IDs. Allocation uses conditional inserts inside a batch.
Expiration and decline release the listing before allocating the next offer.
The scheduled handler retries pending notification jobs. Concurrent failure
paths require further load testing before production.
