# Financial and concurrency invariants

Amounts are integer pence. A listing cannot exceed its verified ticket price plus mandatory fees. The sandbox charges no platform fee. Ledger rows cannot be updated or deleted. Each order has a unique listing and idempotency key. D1 batch execution groups order creation, status changes and ledger entries.

# Policy versioning

The sandbox uses uk-sandbox-v1. Orders retain the version at checkout. Production versions need effective dates, source references, transition rules and review before activation.

# Reconciliation

Compare secured payment entries to payout or refund entries by order. Disputed orders remain ineligible for automatic payout. Real provider reconciliation and webhook processing are required before production use.
