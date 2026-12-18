# Job Queue

A small database-backed job queue. Jobs live in the MySQL table `job_queue`, so
they survive restarts and worker crashes. One worker call processes at most one
job.

## Files

| File                    | Responsibility                                                            |
| ----------------------- | ------------------------------------------------------------------------- |
| `Jobs.util.ts`          | Job name constants and the `RETRY_JOB_TYPES` allowlist                    |
| `JobRunner.type.ts`     | `JobStatus`, `JobRecord`, `ParsedJob`, `JobPayloadMap`, `InsertJobResult` |
| `JobInsert.util.ts`     | `insertJob()` — writes a `pending` row                                    |
| `JobRunner.util.ts`     | `JobQueue` class: fetch, lock, dispatch, retry, cleanup                   |
| `JobQueue.checkJobs.ts` | `JobQueueCheckJobs()` — one worker iteration                              |

## How it works

1. **Enqueue.** Call `insertJob(jobType, payload)`. It writes one row with
   `status = 'pending'`, `attempts = 0`, `backoff_level = 0` and `run_at = now`.
   The payload must be plain JSON data.
2. **Run a worker tick.** Call `JobQueueCheckJobs()` (one iteration, one job):
   - `recoverStuckJobs()` puts rows stuck in `processing` for more than 10
     minutes back to `pending`.
   - `getNextPendingJob()` claims the oldest due pending row inside a short
     transaction with `FOR UPDATE`, marks it `processing`, and commits. (TiDB
     does not support `SKIP LOCKED`.)
   - If no row is due, one `completed` row is deleted and the call returns.
   - Otherwise the job is marked `processing`, `runJob()` dispatches it, and the
     job is marked `completed` or passed to the failure handler.

   Call it from a cron route or right after `insertJob()` for immediate work.

## States

```
pending → processing → completed
                     ↘ (retry)   → pending
                     ↘ (give up) → permanent_failed
```

## Retry policy

`handleFailure()` increments `attempts`:

| Attempt | Behaviour                        |
| ------- | -------------------------------- |
| 1–3     | Immediate retry (`run_at = now`) |
| 4–6     | Delayed retry: 5, 10, 20 minutes |
| > 6     | `permanent_failed`, logged       |

`handleEndJob()` marks a job `permanent_failed` at once: no retry, no attempt
increment.

Only job types listed in `RETRY_JOB_TYPES` (`Jobs.util.ts`) retry. All others
use `handleEndJob()`. A retried job must be idempotent or guarded so a second
attempt cannot duplicate side effects.

## Adding a job

1. Add the job constant in `Jobs.util.ts`.
2. Add the payload interface to `JobPayloadMap` in `JobRunner.type.ts`, using
   the constant string as the key.
3. Add a `case` for the constant in the `switch` inside `JobQueue.runJob()` and
   call a `static async` handler method that takes the typed payload.
4. Add the constant to `RETRY_JOB_TYPES` only if the job should retry.
5. Throwing in the handler marks the job failed. Returning quietly marks it
   completed, so throw on every real failure.

## Notes

- Database access uses `getPool()` from `src/lib/Database/main.db.ts` and
  `pool.query()` only.
- Job ids come from `generateULID("job")`.
- Timestamps come from `getCurrentDateTime()` / `formatSqlDateTime()`.
