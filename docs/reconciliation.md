# Payment reconciliation

The synthetic provider secures the listing amount at checkout. The
provider-verification event is signed with HMAC, checked for freshness and
deduplicated by event ID. Buyer confirmation only completes a verified
transfer. Disputes block completion until an administrator resolves them.

Compare each secured entry with its payout or refund entry. Investigate
unmatched entries and amounts before resolving discrepancies. The synthetic
webhook endpoint is disabled outside sandbox mode. No real funds are held.

A production payment integration must independently verify provider
signatures, capture and settlement windows, refunds, transfer restrictions
and payout eligibility. Provider-specific reconciliation remains required.
