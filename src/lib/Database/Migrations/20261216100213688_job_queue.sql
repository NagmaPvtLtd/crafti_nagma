-- ---------------------------------------------------------------------------
-- Job queue
--
-- Database-backed background jobs. `src/lib/JobQueue` inserts pending rows and
-- one worker iteration claims at most one due row with FOR UPDATE SKIP LOCKED.
--
-- status: pending when waiting, processing while a worker holds the row,
-- completed after success, permanent_failed when it gave up or was not
-- retryable. attempts and backoff_level drive the retry policy.
-- ---------------------------------------------------------------------------
CREATE TABLE job_queue (
    id CHAR(40) NOT NULL PRIMARY KEY,
    job_type VARCHAR(100) NOT NULL,
    payload JSON NOT NULL,
    status ENUM('pending', 'processing', 'completed', 'failed', 'permanent_failed') NOT NULL DEFAULT 'pending',
    locked_at DATETIME DEFAULT NULL,
    attempts INT NOT NULL DEFAULT 0,
    backoff_level TINYINT NOT NULL DEFAULT 0,
    run_at DATETIME NOT NULL,
    error_message TEXT DEFAULT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    KEY idx_job_queue_status_run (status, run_at),
    KEY idx_job_queue_status_locked (status, locked_at),
    KEY idx_job_queue_type (job_type)
);
