# Retry from a failed payment status

## Current behavior

- `pay` moves `payment_status` from `failed` back to `pending` when it starts a new checkout.
- `cancel-payment` does not touch `payment_status`.

## Edge case to watch

- A shopper who failed a checkout may still have the order blocked by `payment_lock_until` or by a stale `created`/`authorized` row.
- After the lock clears, the shopper retries, but the failure reason, the failed payment row, and the order failure status can interact in confusing ways.

## What to verify

- Can the shopper pay again after a failed checkout even when the original failure reason is still stored?
- Do failed payment rows stay visible where staff or the shopper can read them?
- Does a fresh pay attempt correctly clear only what it should, or does it also hide the previous failure context?

## Notes

- Keep the failure history readable for support, but make sure a retry is not blocked by stale failure data.
- when the cancel-payment is triggered, -> that payment entry wil also change to cancelled or something like that. it will not stay "pending"
