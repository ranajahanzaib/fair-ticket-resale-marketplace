# Marketplace invariants

- Listing prices cannot exceed the verified original amount and eligible fees.
- Each ticket has at most one listing and each listing at most one order.
- A disputed transfer cannot trigger a seller payout.
- Active offers and reservations are unique per listing.
- Compliance decisions retain their policy version and evaluation result.

See [ledger](ledger.md), [concurrency](concurrency.md), [policy versioning](policy-versioning.md)
and [reconciliation](reconciliation.md) for the corresponding workflows.
