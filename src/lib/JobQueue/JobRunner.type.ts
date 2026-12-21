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

import type { OrderInvoiceSnapshot } from "../../types/Invoice/invoice.types";
import type { CREATE_USER_ORDER_INVOICE } from "./Jobs.util";

/**
 * Maps each job type to its payload shape. Add one entry per job type, with
 * the key equal to the job constant string in `Jobs.util.ts`.
 */
export interface JobPayloadMap {
  [CREATE_USER_ORDER_INVOICE]: OrderInvoiceSnapshot;
}

/** Union of every registered job name — derived from `JobPayloadMap` keys. */
export type JobType = keyof JobPayloadMap;

/** Result returned by `insertJob()`. */
export interface InsertJobResult {
  success: boolean;
  jobId?: string;
  message: string;
  error?: string;
}
