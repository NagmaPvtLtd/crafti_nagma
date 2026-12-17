/**
 * Jobs.util.ts
 *
 * Job name constants live here. Every job type used with `insertJob()` is
 * declared in this file as a constant, and the same string is added to the
 * dispatcher in `JobRunner.util.ts`.
 *
 * Example:
 *   export const SEND_WELCOME_MAIL: string = `send_welcome_mail`;
 */

/** Creates the issued invoice for a paid user order. */
export const CREATE_USER_ORDER_INVOICE: string = `create_user_order_invoice`;

/**
 * Job types that retry with backoff when they fail.
 *
 * Any job type not listed here is marked `permanent_failed` on its first
 * failure. Add a constant to this list only for work that is safe to retry
 * (it must be idempotent or guarded against duplicate side effects).
 */
export const RETRY_JOB_TYPES: readonly string[] = [CREATE_USER_ORDER_INVOICE];
