import { getPool } from "../Database/main.db";
import { getCurrentDateTime } from "../../utils/ValueFetcher/getDateTime.util";
import { generateULID } from "../../utils/generateULID.util";
import type { InsertJobResult } from "./JobRunner.type";

/**
 * @function insertJob
 * @description Inserts one new `pending` row into `job_queue` with
 *              `attempts = 0`, `backoff_level = 0` and `run_at = now`.
 *              The payload is stored as JSON, so it must be plain JSON data
 *              (no functions, class instances or `Date` objects).
 *
 * @param {string} job_type - Job type string from `Jobs.util.ts`
 * @param {Record<string, unknown>} payload - Plain JSON data for the handler
 *
 * @returns {Promise<InsertJobResult>} `{ success, jobId?, message, error? }`
 */
export async function insertJob(
  job_type: string,
  payload: Record<string, unknown>,
): Promise<InsertJobResult> {
  try {
    const pool = await getPool();
    const jobId = generateULID("job");
    const now = getCurrentDateTime();

    await pool.query(
      `INSERT INTO job_queue (
        id,
        job_type,
        payload,
        status,
        locked_at,
        attempts,
        backoff_level,
        run_at,
        error_message,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, 'pending', NULL, 0, 0, ?, NULL, ?, ?)`,
      [jobId, job_type, JSON.stringify(payload), now, now, now],
    );

    return {
      success: true,
      jobId,
      message: `[Job Runner] Job '${job_type}' inserted successfully.`,
    };
  } catch (error: unknown) {
    console.error(`[Job Runner] Job '${job_type}' failed to insert:`, error);

    return {
      success: false,
      message: `[Job Runner] Job '${job_type}' failed to insert.`,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}
