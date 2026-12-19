# Ledger invariants

All amounts are integer minor units. Synthetic checkout inserts one
`payment_secured` entry. A completed, provider-verified transfer may create
one `seller_payout` entry. An administrator may refund a disputed order.
The ledger has a unique order/kind constraint and triggers rejecting updates
and deletes. These entries represent simulated money only.

Production settlement requires a licensed provider, supported settlement
windows, reconciliation against provider balances and independent review.
