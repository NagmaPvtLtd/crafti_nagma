import type { ResultSetHeader } from "mysql2/promise";
import { generateULID } from "../utils/generateULID.util";
import {
  DbExecutor,
  LogAuditInput,
  LogAuditOptions,
} from "../types/AuditLog/auditLog.types";

/**
 * How many failures are remembered. A gap is only information while it is one
 * number on a dashboard; thousands of rows would just be a second log.
 */
const MAX_TRACKED_FAILURES = 100;

/** One audit write that never reached `audit_logs`. */
export interface AuditFailure {
  id: string;
  occurredAt: string;
  action: string;
  entityType: string;
  entityId: string | null;
  userId: string | null;
  /** SQL error code or class, never the message — it can hold row data. */
  reason: string;
}

/**
 * @classdesc The gap between what happened and what `audit_logs` can prove.
 *
 *            Every route swallows an audit failure on purpose ("audit must never
 *            break the response"). The cost is that a role change with no audit
 *            row looks exactly like no role change at all, and the dashboard
 *            presents that silence as fact. This records each swallowed write in
 *            process so the admin can see "N events unrecorded" instead of a
 *            log that is quietly complete.
 *
 *            Scope: this process. A restart forgets the counter — which is why
 *            the number is a floor ("at least N"), not an exact one.
 */
export class AuditGap {
  private static failures: AuditFailure[] = [];

  /** Total swallowed writes since this process started (never trimmed). */
  private static total = 0;

  private static lastFailureAt: string | null = null;

  /**
   * Records a write that did not land. Never throws: it is called from a catch
   * block that is already handling a failure.
   */
  static record(
    input: LogAuditInput,
    error: unknown,
  ): AuditFailure {
    const failure: AuditFailure = {
      id: input.id ?? generateULID("aud"),
      occurredAt: new Date().toISOString(),
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      userId: input.userId ?? null,
      reason: describeError(error),
    };

    this.total += 1;
    this.lastFailureAt = failure.occurredAt;
    this.failures.push(failure);
    if (this.failures.length > MAX_TRACKED_FAILURES) {
      this.failures.splice(0, this.failures.length - MAX_TRACKED_FAILURES);
    }

    return failure;
  }

  /**
   * @brief The current gap, as the admin pages read it.
   * @description `total` counts every swallowed write in this process;
   *              `recent` keeps only the newest `MAX_TRACKED_FAILURES` for the
   *              drill-down list.
   */
  static snapshot() {
    return {
      total: this.total,
      lastFailureAt: this.lastFailureAt,
      recent: [...this.failures].reverse(),
    };
  }

  /** Test/ops helper: forget the gap (also what a restart does). */
  static reset(): void {
    this.failures = [];
    this.total = 0;
    this.lastFailureAt = null;
  }
}

/**
 * A short, non-sensitive reason for a failed audit write. The driver error
 * message can carry row values, so only the code/class survives.
 */
function describeError(error: unknown): string {
  if (error && typeof error === "object") {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && code) return code;
    const name = (error as { name?: unknown }).name;
    if (typeof name === "string" && name) return name;
  }
  return "unknown";
}

export class AuditLogService {
  /**
   * @param {DbExecutor} db - Pool, connection or transaction wrapper
   * @param {LogAuditInput} input - What happened
   * @param {LogAuditOptions} opts - `throwOnError: false` (default) records the
   *        failure in `AuditGap` and returns `null`
   * @returns {Promise<string | null>} The new audit id, or `null` when the write
   *          did not land
   */
  async log(
    db: DbExecutor,
    input: LogAuditInput,
    opts: LogAuditOptions = {},
  ): Promise<string | null> {
    const {
      userId = null,
      action,
      entityType,
      entityId = null,
      description,
      metadata = null,
      id = generateULID("aud"),
      createdAt,
    } = input;

    const useExplicitTimestamp = createdAt instanceof Date;

    const metadataJson =
      metadata === null || metadata === undefined
        ? null
        : JSON.stringify(metadata);

    const sql = useExplicitTimestamp
      ? `INSERT INTO audit_logs
           (id, user_id, action, entity_type, entity_id,
            description, metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      : `INSERT INTO audit_logs
           (id, user_id, action, entity_type, entity_id,
            description, metadata)
         VALUES (?, ?, ?, ?, ?, ?, ?)`;

    const params = useExplicitTimestamp
      ? [
          id,
          userId,
          action,
          entityType,
          entityId,
          description,
          metadataJson,
          createdAt,
        ]
      : [id, userId, action, entityType, entityId, description, metadataJson];

    try {
      const [result] = await db.execute<ResultSetHeader>(sql, params);
      return result.affectedRows > 0 ? id : null;
    } catch (err) {
      console.error("[AuditLogService.log] failed to write audit log:", err, {
        action,
        entityType,
        entityId,
        userId,
      });
      if (opts.throwOnError) throw err;
      /* The response goes out anyway, but the gap is recorded so the admin
         pages can say how much of the log is missing. */
      AuditGap.record({ ...input, id }, err);
      return null;
    }
  }

  /**
   * @brief Removes one row this process wrote moments ago because a later
   *        step replaces it with the real outcome.
   *
   * @description
   * Only the intentional-deletion record ("Deleting <file> ...") uses this: it
   * exists so a crash mid-delete leaves a trace, and it is discarded as soon
   * as the ImageKit answer is known so the log shows one row per file - the
   * final "Deleted ..." or "Failed to delete ..." - instead of an intent that
   * reads as fact. Never use it to rewrite history: an event that has already
   * been reported gets a new row, not a deleted one.
   *
   * @param db - Pool, connection or transaction wrapper
   * @param id - Audit id returned by `log()` for the transient row
   * @returns {Promise<boolean>} TRUE when the row was removed
   */
  async discard(db: DbExecutor, id: string | null): Promise<boolean> {
    if (!id) return false;

    try {
      const [result] = await db.execute<ResultSetHeader>(
        "DELETE FROM audit_logs WHERE id = ?",
        [id],
      );
      return result.affectedRows > 0;
    } catch (err) {
      console.error(
        "[AuditLogService.discard] failed to remove the transient audit row:",
        err,
        { id },
      );
      return false;
    }
  }
}

export const auditLog = new AuditLogService();