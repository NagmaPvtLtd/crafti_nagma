import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

import { getPool } from "../Database/main.db";
import {
  formatSqlDateTime,
  getCurrentDateTime,
} from "../../utils/ValueFetcher/getDateTime.util";
import { ImageKitService } from "../../services/Imagekit.service";
import type { OrderInvoiceSnapshot } from "../../types/Invoice/invoice.types";
import { generateULID } from "../../utils/generateULID.util";
import { buildInvoicePdf } from "../../utils/Invoice/invoicePdf.util";
import { CREATE_USER_ORDER_INVOICE, RETRY_JOB_TYPES } from "./Jobs.util";
import type { JobRecord, ParsedJob } from "./JobRunner.type";

interface JobQueueRow extends JobRecord, RowDataPacket {}

/**
 * Database-backed job queue worker.
 *
 * Jobs live in the `job_queue` table, so they survive restarts. Each worker
 * iteration (`checkJobExists()`) recovers stuck jobs, claims at most one due
 * pending job with a short `SELECT ... FOR UPDATE` transaction, runs it, and
 * marks it completed or failed.
 *
 * States:
 *   pending → processing → completed
 *                        ↘ (retry)   → pending
 *                        ↘ (give up) → permanent_failed
 *
 * Retry policy (`handleFailure`):
 *   attempts 1-3 → retry immediately
 *   attempts 4-6 → retry after 5, 10, 20 minutes
 *   attempts > 6 → permanent_failed, logged
 *
 * Only job types listed in `RETRY_JOB_TYPES` use `handleFailure()`; every
 * other job type fails once with `handleEndJob()` and is not retried.
 */
export class JobQueue {
  /** Delays (minutes) used for attempts 4, 5 and 6. */
  private static readonly BACKOFF_DELAYS: number[] = [5, 10, 20];

  /**
   * @description Claims the oldest due pending job and parses its JSON
   *              payload. Uses a short transaction with `FOR UPDATE` to lock
   *              the row and mark it `processing` before returning it; TiDB
   *              does not support `SKIP LOCKED`, so concurrent workers wait
   *              briefly and then see the updated status.
   *
   * @returns {Promise<ParsedJob | null>} The claimed job, or `null` when idle
   */
  static async getNextPendingJob(): Promise<ParsedJob | null> {
    const pool = await getPool();
    const now = getCurrentDateTime();
    const conn = await pool.getConnection();

    try {
      await conn.beginTransaction();

      const [rows] = await conn.query<JobQueueRow[]>(
        `SELECT *
           FROM job_queue
          WHERE status = 'pending'
            AND run_at <= ?
          ORDER BY run_at ASC
          LIMIT 1
          FOR UPDATE`,
        [now],
      );

      const job = rows[0];
      if (!job) {
        await conn.commit();
        return null;
      }

      let parsedPayload: Record<string, unknown>;
      if (typeof job.payload === "string") {
        try {
          parsedPayload = JSON.parse(job.payload) as Record<string, unknown>;
        } catch (parseError) {
          console.error(
            "[Job Runner] Failed to parse JSON payload:",
            parseError,
          );
          throw new Error(
            `[Job Runner] Invalid JSON in payload for job ${job.id}`,
          );
        }
      } else {
        parsedPayload = job.payload as unknown as Record<string, unknown>;
      }

      await conn.query(
        `UPDATE job_queue
            SET status = 'processing', locked_at = ?, updated_at = ?
          WHERE id = ? AND status = 'pending'`,
        [now, now, job.id],
      );
      await conn.commit();

      return {
        ...job,
        status: "processing",
        locked_at: now,
        updated_at: now,
        payload: parsedPayload,
      };
    } catch (error: unknown) {
      try {
        await conn.rollback();
      } catch {
        /* the transaction may already be closed */
      }
      console.error("[Job Runner] Failed to fetch next pending job:", error);
      return null;
    } finally {
      conn.release();
    }
  }

  /**
   * @description Deletes one completed job row to keep the table small.
   *
   * @returns {Promise<boolean>} `true` when a row was deleted
   */
  private static async cleanCompletedJobs(): Promise<boolean> {
    const pool = await getPool();

    try {
      const [result] = await pool.query<ResultSetHeader>(
        `DELETE FROM job_queue
          WHERE status = 'completed'
          LIMIT 1`,
      );

      if ((result.affectedRows || 0) > 0) {
        console.log("[Job Runner] Cleaned up 1 completed job from queue");
        return true;
      }

      return false;
    } catch (error: unknown) {
      console.error("[Job Runner] Failed to clean completed jobs:", error);
      return false;
    }
  }

  /**
   * @description Marks a job as `processing` and records the lock time.
   *
   * @param {string} jobId - The job being processed
   */
  static async markProcessing(jobId: string): Promise<void> {
    const pool = await getPool();
    const now = getCurrentDateTime();

    try {
      await pool.query(
        `UPDATE job_queue
            SET status = 'processing', locked_at = ?, updated_at = ?
          WHERE id = ?`,
        [now, now, jobId],
      );
    } catch (error: unknown) {
      console.error(
        `[Job Runner] Failed to mark job #${jobId} as processing:`,
        error,
      );
      throw error;
    }
  }

  /**
   * @description Marks a job as `completed` and clears its lock.
   *
   * @param {string} jobId - The job that finished successfully
   */
  static async markCompleted(jobId: string): Promise<void> {
    const pool = await getPool();
    const now = getCurrentDateTime();

    try {
      await pool.query(
        `UPDATE job_queue
            SET status = 'completed', locked_at = NULL, updated_at = ?
          WHERE id = ?`,
        [now, jobId],
      );
    } catch (error: unknown) {
      console.error(
        `[Job Runner] Failed to mark job #${jobId} as completed:`,
        error,
      );
      throw error;
    }
  }

  /**
   * @description Handles a failed job with the retry/backoff policy.
   *              Increments `attempts`, retries immediately for attempts 1-3,
   *              schedules a delayed retry for attempts 4-6, and marks the
   *              job `permanent_failed` after that.
   *
   * @param {ParsedJob} job - The job that failed
   * @param {string} errorMessage - The failure reason
   */
  static async handleFailure(
    job: ParsedJob,
    errorMessage: string,
  ): Promise<void> {
    const pool = await getPool();
    const now = getCurrentDateTime();
    const attempts = job.attempts + 1;

    try {
      if (attempts <= 3) {
        await pool.query(
          `UPDATE job_queue
              SET status = 'pending',
                  attempts = ?,
                  backoff_level = 0,
                  run_at = ?,
                  locked_at = NULL,
                  error_message = ?,
                  updated_at = ?
            WHERE id = ?`,
          [attempts, now, errorMessage, now, job.id],
        );
        return;
      }

      if (attempts <= 6) {
        const backoffIndex = attempts - 4;
        const delayMinutes = this.BACKOFF_DELAYS[backoffIndex];
        const nextRunAt = formatSqlDateTime(
          new Date(Date.now() + delayMinutes * 60 * 1000),
        );

        await pool.query(
          `UPDATE job_queue
              SET status = 'pending',
                  attempts = ?,
                  backoff_level = 1,
                  run_at = ?,
                  locked_at = NULL,
                  error_message = ?,
                  updated_at = ?
            WHERE id = ?`,
          [attempts, nextRunAt, errorMessage, now, job.id],
        );
        return;
      }

      await pool.query(
        `UPDATE job_queue
            SET status = 'permanent_failed',
                locked_at = NULL,
                error_message = ?,
                updated_at = ?
          WHERE id = ?`,
        [errorMessage, now, job.id],
      );

      console.error(
        `[Job Runner] Job #${job.id} permanently failed after ${attempts} attempts. Reason: ${errorMessage}`,
      );
    } catch (error: unknown) {
      console.error(
        `[Job Runner] Failed to handle failure for job #${job.id}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * @description Marks a job `permanent_failed` immediately, with no retry,
   *              no attempt increment and no backoff.
   *
   * @param {ParsedJob} job - The job that failed
   * @param {string} errorMessage - The failure reason
   */
  static async handleEndJob(
    job: ParsedJob,
    errorMessage: string,
  ): Promise<void> {
    const pool = await getPool();
    const now = getCurrentDateTime();

    try {
      await pool.query(
        `UPDATE job_queue
            SET status = 'permanent_failed',
                locked_at = NULL,
                error_message = ?,
                updated_at = ?
          WHERE id = ?`,
        [errorMessage, now, job.id],
      );

      console.error(
        `[Job Runner] Job #${job.id} permanently failed. Reason: ${errorMessage}`,
      );
    } catch (error: unknown) {
      console.error(
        `[Job Runner] Failed to end job #${job.id}:`,
        error,
      );
      throw error;
    }
  }

  /**
   * @description Puts jobs stuck in `processing` for more than 10 minutes
   *              back to `pending` so a crashed worker cannot hold them.
   *
   * @returns {Promise<number>} How many rows were recovered
   */
  static async recoverStuckJobs(): Promise<number> {
    const pool = await getPool();
    const tenMinutesAgo = formatSqlDateTime(
      new Date(Date.now() - 10 * 60 * 1000),
    );

    try {
      const [result] = await pool.query<ResultSetHeader>(
        `UPDATE job_queue
            SET status = 'pending', locked_at = NULL
          WHERE status = 'processing'
            AND locked_at <= ?`,
        [tenMinutesAgo],
      );

      return result.affectedRows || 0;
    } catch (error: unknown) {
      console.error("[Job Runner] Failed to recover stuck jobs:", error);
      return 0;
    }
  }

  /**
   * @description Dispatches one job by its `job_type`, then marks it
   *              completed or passes the failure to the retry policy.
   *              Unknown job types throw and fail the job so the mistake is
   *              visible in the logs.
   *
   * @param {ParsedJob} job - The job to run
   */
  static async runJob(job: ParsedJob): Promise<void> {
    try {
      console.log(
        `[Job Runner] Processing job #${job.id} (type: ${job.job_type})`,
      );

      switch (job.job_type) {
        case CREATE_USER_ORDER_INVOICE:
          await this.runCreateUserOrderInvoice(
            job.payload as unknown as OrderInvoiceSnapshot,
          );
          break;
        default:
          throw new Error(`Unknown job type: ${job.job_type}`);
      }

      await this.markCompleted(job.id);
      console.log(`[Job Runner] Job #${job.id} completed successfully`);
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : "Unknown error";
      console.error(
        `[Job Runner] Job #${job.id} (type: ${job.job_type}) failed:`,
        errorMessage,
      );

      if (RETRY_JOB_TYPES.includes(job.job_type)) {
        await this.handleFailure(job, errorMessage);
      } else {
        await this.handleEndJob(job, errorMessage);
      }
    }
  }

  /**
   * Creates and stores the issued invoice PDF for one paid order.
   *
   * @description Idempotent: an order that already has an invoice PDF row in
   *              `imagekit_files` is skipped, so a retry never uploads a second
   *              PDF. The invoice is built as a multi-page PDF, uploaded
   *              privately to ImageKit and recorded in `imagekit_files` as
   *              `entity_type = 'order'`, `file_purpose = 'order_invoice_pdf'`,
   *              `entity_id = orderId`. Any failure throws so the retry policy
   *              can run.
   *
   * @param {OrderInvoiceSnapshot} payload - Frozen invoice data from the verify route
   */
  static async runCreateUserOrderInvoice(
    payload: OrderInvoiceSnapshot,
  ): Promise<void> {
    if (!payload.userId) {
      throw new Error(
        `Order ${payload.orderId} has no user id; cannot store the invoice file`,
      );
    }

    const pool = await getPool();

    const [existingRows] = await pool.query<RowDataPacket[]>(
      `SELECT id
         FROM imagekit_files
        WHERE entity_type = 'order'
          AND entity_id = ?
          AND file_purpose = 'order_invoice_pdf'
        LIMIT 1`,
      [payload.orderId],
    );
    if (existingRows[0]) {
      console.log(
        `[Job Runner] Invoice already exists for order #${payload.orderId}; skipping`,
      );
      return;
    }

    const pdfBuffer = await buildInvoicePdf(payload);
    const fileName = `${payload.invoiceNumber}.pdf`;
    const uploaded = await ImageKitService.upload(pdfBuffer, {
      folder: ImageKitService.envFolder("invoices", payload.orderId),
      fileName,
      isPrivateFile: true,
      convertTo: "original",
    });

    if (!uploaded.fileId || !uploaded.url) {
      throw new Error(
        `ImageKit upload for invoice ${payload.invoiceNumber} returned incomplete data`,
      );
    }

    const now = getCurrentDateTime();
    const fileRowId = generateULID("img");

    await pool.query(
      `INSERT INTO imagekit_files
              (id, entity_type, entity_id, source_image_id, file_id, url,
               file_purpose, file_name, alt_text, sort_order, created_by, created_at)
       VALUES (?, 'order', ?, NULL, ?, ?, 'order_invoice_pdf', ?, ?, 0, ?, ?)`,
      [
        fileRowId,
        payload.orderId,
        uploaded.fileId,
        uploaded.url,
        uploaded.name ?? fileName,
        payload.invoiceNumber,
        payload.userId,
        now,
      ],
    );

    console.log(
      `[Job Runner] Invoice ${payload.invoiceNumber} PDF stored for order #${payload.orderId}`,
    );
  }

  /**
   * @description Runs one worker iteration: recover stuck jobs, claim the next
   *              due job (already marked processing by
   *              `getNextPendingJob()`) and run it. When no job is due, cleans
   *              one completed row instead.
   */
  static async checkJobExists(): Promise<void> {
    try {
      const recoveredCount = await this.recoverStuckJobs();
      if (recoveredCount > 0) {
        console.log(`[Job Runner] Recovered ${recoveredCount} stuck job(s)`);
      }

      const job = await this.getNextPendingJob();

      if (!job) {
        console.log("[Job Runner] No pending jobs found");
        await this.cleanCompletedJobs();
        return;
      }

      console.log(
        `[Job Runner] Picked up job #${job.id} (type: ${job.job_type})`,
      );
      await this.runJob(job);
    } catch (error: unknown) {
      console.error("[Job Runner] Worker loop error:", error);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}
