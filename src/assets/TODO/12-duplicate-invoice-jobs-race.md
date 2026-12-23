# 12 — Verify and webhook can queue duplicate invoice jobs (check-then-insert race)

- **Priority:** Low
- **Area:** Invoices / job queue / payment confirmation race
- **Affected files:**
  - `src/utils/Invoice/invoiceQueue.util.ts` (`queueOrderInvoiceJob`, lines 36–89)
  - `src/app/api/user/orders/[orderId]/verify/route.ts` (queues invoice job lines 200–210 early return and lines 309–323 after capture)
  - `src/app/api/public/webhooks/razorpay/route.ts` (queues invoice job lines 132–142)
  - `src/lib/JobQueue/JobInsert.util.ts` (`insertJob`, lines 18–59 — own `pool.query` autocommit insert)
  - `src/lib/JobQueue/JobRunner.util.ts` (`runCreateUserOrderInvoice`, lines 395–460+; idempotency check also check-then-upload/insert)
  - `src/utils/Invoice/invoiceRefresh.util.ts` (manager invoice refresh cleanup/queue; lines around 80–115)
  - Schema: `src/lib/Database/Dump/LATEST_SCHEMA.sql` (`job_queue` ~lines 711+, `imagekit_files` ~lines 323+; no unique constraint for one active invoice job per order/order invoice row)
  - Docs: `src/assets/docs/Project_Based/README_PAYMENTS.md` "Invoice PDF" lines 85–115
- **Related tickets:** `02-refunded-closed-order-capture-guard.md`, `06-order-paid-webhook-assumes-captured.md`, `09-duplicate-captured-payments.md`
- **Status:** Open — verified against code on 2026-12-23

## Code verification (2026-12-23)

- **Result: REAL.** `queueOrderInvoiceJob()` in `src/utils/Invoice/invoiceQueue.util.ts` runs two separate autocommit `pool.query` checks (invoice row, active job), then `buildOrderInvoiceSnapshot()` + `insertJob()` (autocommit insert in `JobInsert.util.ts`). No transaction/order lock wraps check-and-insert, so verify and webhook can both insert jobs. The worker `runCreateUserOrderInvoice()` in `JobRunner.util.ts` also checks `imagekit_files` before upload and inserts after upload without a post-upload recheck/lock.
- Still to do: serialized order-locked queue insert, worker post-upload guard, refresh coordination, docs.

## Summary

`queueOrderInvoiceJob(pool, orderId)` is documented as idempotent, but its implementation is a non-atomic **check → check → build → insert** sequence on the pool (separate autocommit queries, each maybe different pooled connection):

1. `SELECT id FROM imagekit_files ...` — if invoice exists, skip.
2. `SELECT id FROM job_queue ... WHERE job_type = 'create_user_order_invoice' AND status IN ('pending','processing') AND JSON_EXTRACT(payload,'$.orderId') = ?` — if active job exists, skip.
3. `buildOrderInvoiceSnapshot(pool, orderId)`.
4. `insertJob(CREATE_USER_ORDER_INVOICE, payload)` — separate insert into `job_queue`.

Both the browser `verify` route and the Razorpay webhook call `queueOrderInvoiceJob` after marking the order paid. When they race (webhook wins `applyCapturedPayment` around the same time verify also sees paid / reaches queueing, or duplicate webhook/verify deliveries overlap):

- Both calls run step 1 and see no invoice.
- Both run step 2 and see no pending/processing job.
- Both build snapshots and both insert a `create_user_order_invoice` job.
- `job_queue` has no uniqueness constraint on `(job_type, orderId payload)`; duplicate job rows exist.

The worker `runCreateUserOrderInvoice` also checks `imagekit_files` **before** building/uploading and inserting, outside a transaction/lock. If two workers claim the two duplicate jobs concurrently (JobQueue claims distinct job rows with `FOR UPDATE SKIP LOCKED`), both can see no invoice, both upload a PDF to ImageKit (same or different file id), and both insert `imagekit_files` rows — duplicate invoices/storage files. `imagekit_files` has no unique constraint on `(entity_type='order', entity_id, file_purpose='order_invoice_pdf')` (`uq_imagekit_files_link (source_image_id, entity_id)` does not cover invoices because `source_image_id` is NULL, and unique indexes allow multiple NULLs).

Even if one job hits after the other completed and skips, duplicate job rows can still cause errors/noise or race with manager invoice refresh (`invoiceRefresh.util.ts` removes pending/processing jobs and queues a fresh one).

## Current behavior / root cause

### `queueOrderInvoiceJob` is not atomic

`invoiceQueue.util.ts` lines 40–81:

```ts
const [invoiceRows] = await pool.query(... imagekit_files ... LIMIT 1);
if (invoiceRows[0]) return { queued: false, reason: "invoice_exists" };

const [jobRows] = await pool.query(... job_queue ... status IN ('pending','processing') ... LIMIT 1);
if (jobRows[0]) return { queued: false, reason: "job_exists" };

const invoiceSnapshot = await buildOrderInvoiceSnapshot(pool, orderId);
const inserted = await insertJob(
  CREATE_USER_ORDER_INVOICE,
  invoiceSnapshot as unknown as Record<string, unknown>,
);
```

- Each `pool.query` is autocommit; no transaction/row lock spans checks and insert.
- `insertJob` calls `getPool()` again and `pool.query(INSERT ...)` with autocommit; no way to pass a connection/transaction.
- Two callers running concurrently both pass checks. No dedupe key exists to reject second insert.
- `buildOrderInvoiceSnapshot` runs many SELECTs (order, buyer, shipping, latest captured payment, items, etc.); race window includes this build time.

### Callers

- `verify/route.ts` calls `queueOrderInvoiceJob(pool, orderId)` on the early idempotent return (line 201) and after successful apply (line 311).
- Webhook `route.ts` calls it after capture when `orderPaymentStatus === "paid"` (line 136).
- Typical worst-case ordering:
  1. Webhook and verify both apply capture; one commits paid, other returns idempotent paid.
  2. Both proceed to `queueOrderInvoiceJob` nearly simultaneously.
  3. Both see no invoice/no active job; both enqueue.
- Also two duplicate webhook deliveries could overlap if Razorpay retries while first still processing (less likely) or verify retries.

### Worker also has a race

`JobRunner.util.ts` `runCreateUserOrderInvoice` lines 406–449:

1. `SELECT id FROM imagekit_files ... LIMIT 1` — if exists, skip.
2. `buildInvoicePdf(payload)` (CPU, no DB lock).
3. `ImageKitService.upload(...)` (external network call; cannot hold DB transaction across it per TiDB rule).
4. `INSERT INTO imagekit_files ...`.

Two workers processing duplicate jobs can both pass step 1, both upload, both insert. No unique constraint prevents duplicate `order_invoice_pdf` rows for the same order.

### `invoiceRefresh.util.ts` race (secondary)

Manager refresh deletes pending/processing invoice jobs for order and queues fresh one (`queueOrderInvoiceJob`). A job already `processing` may have been claimed by a worker; deleting its row does not stop the running worker, which can upload/insert while new job also runs. Duplicate rows/race possible, though less frequent.

### Reproduction

1. Prepare accepted order ready to pay, or directly call helper concurrently in a test.
2. Trigger webhook `payment.captured` and browser `POST /verify` at the same time (both valid, same captured payment).
3. Actual: both routes complete 200; inspect `job_queue`: two or more `create_user_order_invoice` rows for the same `orderId` (both `pending`, then possibly both `processing`/`completed`). If worker passes run concurrently, `imagekit_files` may have two `order_invoice_pdf` rows for same order and ImageKit has duplicate PDF files.
4. Expected: exactly one active invoice job and one invoice row per order.

Direct helper repro: `await Promise.all([queueOrderInvoiceJob(pool, orderId), queueOrderInvoiceJob(pool, orderId)])` on a paid order without invoice → can return `queued: true` twice and insert 2 job rows.

## Expected behavior

1. **Serialized queueing: at most one active invoice job per order.**
   - `queueOrderInvoiceJob` must atomically ensure:
     - no existing invoice row → if exists return `invoice_exists`;
     - no pending/processing job for same order → if exists return `job_exists` (or optionally return existing job id);
     - otherwise insert exactly one job.
   - Concurrent callers: one returns `queued: true` with jobId; other sees the job/invoice and returns `queued: false` (or same job id if API extended); exactly one row inserted.
   - Must also enforce against duplicate job rows created by older bugs or concurrent manager refresh: query inside the same serialized critical section.
2. **Use one connection/transaction with an order-row lock.**
   - Acquire a connection, `beginTransaction()`, lock the order row `SELECT id FROM orders WHERE id = ? LIMIT 1 FOR UPDATE` (orders table is the natural per-order mutex; all callers—verify, webhook, invoice refresh—must go through this helper so they all take the lock; no external API calls inside transaction).
   - Inside transaction:
     - re-check invoice row in `imagekit_files`;
     - re-check active job in `job_queue` (pending/processing) matching payload `$.orderId` / job_type (query on same `conn`);
     - build invoice snapshot (uses provided `conn`/pool; build is DB-read-only; consider whether snapshot reads should use same connection for consistency, or build before lock and re-check? To keep lock short, build snapshot before transaction? No: race window only matters for checks+insert; snapshot build can happen after checks inside transaction or before and re-verify no job before insert. Building inside transaction after lock is simplest; no external calls; snapshot uses SQL only. Keep transaction bounded).
     - insert job using `conn.query(...)` (add connection-capable insert helper e.g. `insertJobWithConnection` or optional `executor` param to `insertJob`, preserving existing API).
     - `commit()`.
   - Release connection in `finally`; rollback on error.
   - Return `{ queued, jobId, reason }` same shape. If job already exists, optionally include existing job id? Keep API compatible; maybe add optional `existingJobId`.
   - Note: `queueOrderInvoiceJob` signature currently `(pool: Pool, orderId: string)`; callers pass `pool`. Keep signature to avoid widespread changes, or accept pool/connection as needed. If using `pool.getConnection()`, use `conn.query` for all DB work inside transaction; use `query()` never `execute()`.
   - `insertJob` currently catches errors and returns `{ success:false, error }`; when using connection, ensure error rollback. Consider wrapping only insert or implementing transaction in helper and not breaking other `insertJob` callers.
   - Lock ordering: order row first (consistent with payment/cancel helpers) to avoid deadlocks. Since snapshot reads other tables/order items/payments, avoid conflicts; snapshot is read-only, payment rows may be updated by other tx but we only care invoice data; use consistent reads or ensure `FOR UPDATE` on order serializes payment finalization? Verify/webhook call queue only after payment commit, so capture already done; okay. Manager refresh might lock/delete invoice/job rows; ensure its flow works with helper (it calls helper; avoid double lock if already in transaction—refactor refresh to delete outside/inside and then call helper; inspect `invoiceRefresh.util.ts` exact flow, may need connection-aware variant).
3. **Worker idempotency (defense in depth).**
   - Since duplicate jobs could pre-exist, and manager refresh can run while a job is processing, make worker safe:
     - Keep pre-check (fast skip when invoice exists).
     - Prevent duplicate uploaded rows: since external ImageKit upload cannot be inside DB transaction, after upload acquire a short transaction/lock on order row (or final `imagekit_files` unique constraint), re-check existing invoice inside transaction, and:
       - if another invoice already exists: delete the newly uploaded ImageKit file best-effort, log skip, do not insert second row; return success so job completes.
       - else insert row inside transaction and commit.
     - Alternatively add a claim/marker before upload (e.g., insert placeholder or acquire DB advisory/order lock not held across external call? Can't hold lock across external upload). Post-upload recheck + cleanup is TiDB-safe. Or make upload idempotent by file name? ImageKit may overwrite same fileName path; still verify DB insert uniqueness.
     - Optional DB-level unique index on invoice rows if feasible: `imagekit_files` already has `uq_imagekit_files_link (source_image_id, entity_id)`; because `source_image_id` NULL for invoices, multiple rows allowed. Could add generated column / unique key for `(entity_id, file_purpose)` where `entity_type='order' AND file_purpose='order_invoice_pdf'`, or enforce in transaction. Check TiDB supported syntax and migration docs before doing schema change; may be out of scope/ask admin.
   - Ensure `runCreateUserOrderInvoice` handles duplicate job gracefully: second job sees invoice exists pre-check and completes (skip) or post-upload conflict cleanup.
4. **Caller behavior unchanged on failure.**
   - Queue failure still returns `{ queued:false, reason:'error' }` and is logged; webhook throws 500 only when `reason === 'error'` (existing contract), verify doesn't fail payment on queue error.
   - `job_exists` / `invoice_exists` treated as success by webhook (not 500).
   - Ticket 09 duplicate capture must not trigger queue; ticket 02 ignored capture must not call queue.
5. **Manager refresh (`invoiceRefresh.util.ts`)** remains functional: deletes existing invoice rows/files, removes pending/processing invoice jobs, queues fresh job through serialized helper, runs worker pass. Race with already-processing job handled by worker post-upload guard (or refresh checks/requeues appropriately). Update JSDoc/docs if behavior clarified.

## Suggested implementation details

### Add connection-aware insert helper

In `src/lib/JobQueue/JobInsert.util.ts`:

- Extract insert logic to accept an optional executor / `PoolConnection`:

```ts
export async function insertJobWithConnection(
  conn: PoolConnection,
  job_type: string,
  payload: Record<string, unknown>,
): Promise<InsertJobResult> { ... conn.query(INSERT ...) ... }
```

or add optional third param to `insertJob` (check all callers before changing signature). Keep throw vs catch behavior clear so transaction wrapper can roll back. If helper returns `success:false` without throwing inside transaction, helper must rollback; simpler to let SQL throw and catch in `queueOrderInvoiceJob` mapping to reason `error`.

### `queueOrderInvoiceJob` transaction flow

Pseudo:

```ts
const conn = await pool.getConnection();
try {
  await conn.beginTransaction();
  const [orderRows] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM orders WHERE id = ? LIMIT 1 FOR UPDATE`,
    [orderId],
  );
  if (!orderRows[0]) { await conn.rollback(); return { queued:false, reason:"error" }; }

  // re-check invoice on conn
  // re-check active pending/processing job on conn (FOR UPDATE optional; order lock serializes all callers using helper)
  // buildOrderInvoiceSnapshot(pool or conn, orderId) — ensure snapshot builds from committed/consistent data; since payments already committed before queue call, pool reads okay. Prefer conn for consistent snapshot inside tx if supported; otherwise build before? Avoid holding lock during long build? Build takes few queries; acceptable. Alternatively build before transaction, then lock/check/insert inside transaction. Checks+insert atomic is what prevents duplicate; snapshot being built slightly earlier is fine because payment is already final committed. Recommended: build snapshot before transaction to shorten lock, then lock order -> re-check invoice/job -> insert snapshot -> commit. Either way concurrent callers still both build but only one inserts; no external calls inside tx.)
  // insert via conn.query
  await conn.commit();
  return { queued:true, jobId };
} catch (err) {
  rollback; log; return { queued:false, reason:"error" };
} finally { conn.release(); }
```

- Building snapshot **before** taking lock avoids holding order lock during many SELECTs; inside lock re-check invoice/job then insert. Race safety holds because both callers lock order before checks; snapshot reflects paid order already committed. If payment fields could change? Order items/payment captured already; fine. If admin refund/cancel happens concurrently while queuing, invoice only queued when order paid; ticket 02/09 guard prior. Manager refresh delete/file ops: ensure order lock sequence doesn't deadlock (refresh likely not holding tx while deleting ImageKit external; check flow).
- If `orders` row missing? Return error as today behavior (catch/log), or `invoice_exists`? Helper only called for existing paid order; error is appropriate.
- `JSON_UNQUOTE(JSON_EXTRACT(payload, '$.orderId')) = ?` query on conn; index on `job_type`/status maybe exists, fine.

### Worker post-upload idempotency

In `runCreateUserOrderInvoice`:

- Keep initial `SELECT imagekit_files` skip.
- After upload and before insert:
  - `beginTransaction()`; lock order row `SELECT id FROM orders WHERE id=? FOR UPDATE` (orderId in payload);
  - re-check `imagekit_files` for existing invoice; if exists, rollback/commit, delete newly uploaded file via `ImageKitService.deleteFile(uploaded.fileId)` best-effort (check API method name), return without inserting;
  - else insert row using `conn.query` and commit.
- If insert fails after upload, cleanup new ImageKit file best-effort or let retry handle (existing behavior retries uploads; avoid orphan if possible).
- Use `query()`, no `execute()`.

### Docs/comments

- Update `invoiceQueue.util.ts` JSDoc: atomic serialized per order, returns reasons.
- Update `README_PAYMENTS.md` "Invoice PDF" step 1: queue helper serializes on order row and inserts on one connection; concurrency with webhook/verify yields one job; worker also guards duplicate invoices.
- Update `verify/route.ts`/webhook JSDoc if wording "idempotent queue" explained.

## Constraints

- Follow `README_KEEP_IN_MIND_TIDB_DB.md`: no external API calls (ImageKit upload) inside DB transaction; use `query()`, never `execute()`; transactions short. Note transaction may lock order row briefly around checks/insert, not during PDF build/upload.
- Follow `README_MIGRATIONS.md` if adding any unique index/generated column; avoid schema change unless approved.
- Do not break `queueOrderInvoiceJob` return contract used by verify/webhook/refresh; preserve `reason` values (`invoice_exists`, `job_exists`, `error`) and `queued`, `jobId`.
- Do not make invoice queueing failures fail payment verification (except webhook 500 on `error` as currently documented).
- Preserve ticket 02/09 behavior that ignored/duplicate captures do not queue invoices.
- Check `invoiceRefresh.util.ts` and `JobRunner`/`JobQueue` claims/retry logic before editing to avoid lock conflicts or behavior changes.

## Acceptance criteria

- [ ] Concurrent `queueOrderInvoiceJob(pool, orderId)` calls on a paid order with no invoice/job result in exactly **one** active `create_user_order_invoice` row in `job_queue`; exactly one call returns `queued: true` (the other returns `queued: false` with `job_exists` or existing job id; API subject to admin choice).
- [ ] Simulated verify + webhook race for same paid order creates exactly one active invoice job and returns success responses (no 500).
- [ ] Sequential duplicate calls still return `invoice_exists`/`job_exists` and insert nothing.
- [ ] If order already has invoice row, helper returns `invoice_exists` without transaction/insert.
- [ ] Queue insert failure rolls back cleanly, releases connection/lock, returns `{ queued: false, reason: "error" }`, logs; webhook still returns 500 on queue error, verify still succeeds.
- [ ] Two duplicate invoice jobs processed concurrently (or duplicate job pre-seeded) result in at most one `imagekit_files` row for the order invoice; any extra uploaded file is deleted best-effort; both jobs complete/skip without breaking invoice download.
- [ ] Manager invoice refresh still deletes old invoice/file, clears pending jobs, queues one fresh job, and downloads show the new invoice; concurrent refresh/processing does not leave duplicate invoice rows.
- [ ] No DB transaction spans ImageKit upload/delete network call (worker uses short transactions around DB checks/insert only).
- [ ] `query()` used everywhere (no `execute()`); lock ordering consistent with payment/cancel helpers.
- [ ] Docs/JSDoc updated.

## Test plan

1. **Concurrent helper calls:** seed paid order without invoice/job; `Promise.all([queueOrderInvoiceJob(pool,id), queueOrderInvoiceJob(pool,id)])`; assert `job_queue` count for order = 1, one result `queued:true`, other `job_exists`/false or same jobId per chosen contract; snapshot valid.
2. **Verify + webhook race:** seed order + captured payment row; mock/delay invoice snapshot build slightly to widen race; fire webhook capture and verify concurrently; assert both HTTP 200 (or verify idempotent), one active invoice job, one eventual invoice after worker pass, no duplicate files.
3. **Invoice exists skip:** seed invoice row; call helper; assert `invoice_exists`, no job inserted.
4. **Insert failure rollback:** mock DB error on job insert (e.g., invalid payload/constraint or test stub); assert helper returns `error`, transaction rolled back, connection released (subsequent query works), no partial state.
5. **Worker duplicate jobs:** insert two pending jobs for same order snapshot; run worker processing concurrently (two `JobQueueCheckJobs`/claim loops with mocked slow `ImageKitService.upload` to force overlap); assert only one `imagekit_files` invoice row exists; extra uploaded file deleted (spy); download returns valid invoice; both jobs marked completed or second skips.
6. **Pre-existing duplicate job after first completed:** leave job 2 pending, run worker; initial pre-check sees invoice exists and completes job 2 without upload.
7. **Manager refresh regression:** issue invoice via worker, then POST `/api/manager/orders/[orderId]/invoice/refresh`; assert old file/row removed, one active fresh job, worker creates one new invoice; no duplicate rows if refresh runs while a job is processing (simulate).
8. **Webhook queue error contract:** force helper reason `error`; webhook returns 500 (Razorpay retry), verify still returns 200 paid; verify queue error doesn't fail payment.

## Out of scope

- Duplicate captured payment detection/policy → ticket 09.
- Refunded/closed order capture guards → ticket 02.
- Order.paid captured-status validation → ticket 06.
- Rewriting job queue claim/retry algorithm generally (only worker invoice idempotency needed here).

## Questions for admin

> Write your answer directly after each `Answer:` line. If left blank, the implementer should use the recommended option.

1. When a duplicate `queueOrderInvoiceJob` call finds an active job, is returning `{ queued: false, reason: "job_exists" }` (current contract) enough, or should it return the existing job id / treat as success for callers? (Recommended: keep current `job_exists` contract; optionally add `existingJobId` without breaking shape — webhook already treats `job_exists` as success.)
   **Answer:**

2. Should we add a DB-level unique constraint for order invoices in `imagekit_files` (e.g., unique on `(entity_type, entity_id, file_purpose)` for invoices only or generated column) to make duplicates impossible even from manual scripts, or rely on transaction + worker post-upload cleanup? (Recommended: app-level serialization + worker post-upload check first; add constraint only if TiDB migration is simple and existing data clean — check `README_MIGRATIONS.md`.)
   **Answer:**

3. If duplicate jobs are found in production `job_queue` from before this fix, should the implementer add a one-time cleanup/dedupe migration/script, or just let the improved worker handle them safely when processed? (Recommended: worker-safe handling is enough; optional audit query to list duplicates, don't delete processing jobs blindly.)
   **Answer:**

4. Is it acceptable to build the invoice snapshot just before taking the order lock and then re-check/insert under lock (shorter lock, still one job), or do you prefer snapshot built inside the lock for strict read consistency? (Recommended: build before lock to keep transaction short; payment is already committed. If snapshot must reflect exact lock-time state, build inside transaction; either yields one job.)
   **Answer:**

5. When a worker uploads a duplicate invoice PDF and discovers another invoice row already exists, should it delete the new ImageKit file automatically (recommended, best-effort), and if delete fails should it log only or fail the job? (Recommended: delete best-effort; log failure; still complete job because valid invoice exists, avoid retry loop uploading more copies.)
   **Answer:**
