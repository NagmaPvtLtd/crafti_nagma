# Payment lock column on orders

## Current behavior

- `pay` reads `payment_lock_until` from the `orders` row.
- `cancel-payment` can set `payment_lock_until` to NULL.
- `verify` and the webhook set it to NULL on captured payment.

## Edge case to watch

- The `orders.payment_lock_until` column is assumed to exist but the project may not have run a `migrations` row for it.
- If the migration does not exist, `ALTER TABLE` may already have run by hand, or may fail on a fresh database.

## What to verify

- Check `src/lib/Database/Migrations/` for a migration that adds `payment_lock_until` to `orders`.
- Check `src/lib/Database/Dump/LATEST_SCHEMA.sql` for the column in the current schema dump.
- If either is missing, the column and the migration should be created together, not only one of them.

## Notes

- Do not assume the column exists just because the code reads and writes it. The migration is the record of the change.

## Admin note

- i think this ticket is bullshit because we have the lock until field already somewhere so why do we need a separate table just to lock?
