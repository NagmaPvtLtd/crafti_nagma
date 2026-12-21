/**
 * JobRunner.type.ts
 *
 * Core shapes shared by the database job queue: the stored row, the parsed
 * job handed to the dispatcher, and the result of enqueueing a new job.
 */

/** The five states a job row can hold. */
export type JobStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed"
  | "permanent_failed";

/** A raw `job_queue` row, with the payload still as stored JSON text. */
export interface JobRecord {
  id: string;
  job_type: string;
  payload: string;
  status: JobStatus;
  locked_at: string | null;
  attempts: number;
  backoff_level: number;
  run_at: string;
  error_message: string | null;
  created_at: string;
  updated_at: string | null;
}

/** A job row after the JSON payload has been parsed. */
export interface ParsedJob extends Omit<JobRecord, "payload"> {
  payload: Record<string, unknown>;
}

/** Result returned by `insertJob()`. */
export interface InsertJobResult {
  success: boolean;
  jobId?: string;
  message: string;
  error?: string;
}
