import type { Pool, PoolConnection } from "mysql2/promise";

import { auditLog } from "../../../services/AuditLog.service";
import { ImageKitService } from "../../../services/Imagekit.service";
import type { OwnedImageFile } from "./productStudio.deletion.util";

/* -------------------------------------------------------------------------- */
/*  Catalogue deletion ordering contract                                       */
/*                                                                            */
/*  Destructive catalogue deletion spans two stores that cannot be enlisted   */
/*  in one transaction: MySQL and ImageKit. The order is fixed and lives      */
/*  here so no route can disagree with it:                                    */
/*                                                                            */
/*    1. ImageKit first. Deletion stops at the first file that cannot be     */
/*       removed, before any row changes, so the database still describes    */
/*       the images that exist and a retry starts from a known state.        */
/*    2. MySQL second, in the caller's transaction. A rollback here leaves   */
/*       orphaned ImageKit objects; they are recorded as FILE_DELETED on the */
/*       product before the throw, so nothing is lost silently.              */
/*                                                                            */
/*  A partial state is therefore always either "images gone, rows intact"     */
/*  (aborted early, safe to retry) or "images gone, rows unchanged"          */
/*  (committed, or logged with the orphaned file ids). It is never silent.   */
/* -------------------------------------------------------------------------- */

/** Consequence of a completed ImageKit phase, reusable across routes. */
export interface ImageDeletionOutcome {
  /** ImageKit file ids that were removed and whose rows are about to go. */
  deletedFileIds: string[];
  /** ImageKit file ids that could not be removed. Empty on success. */
  failedFileIds: string[];
}

/**
 * @brief Removes ImageKit objects, stops at the first real failure, and never
 *        hides what happened.
 *
 * @description
 * Sibling of `deleteVariantImageFiles` for callers that also own product-level
 * and review photos. Unlike that helper it does not silently return early: the
 * caller gets the list of files already gone, which is what it needs to log a
 * compensation record if its own transaction later rolls back.
 *
 * @param pool - Pool used for the out-of-band audit write
 * @param files - Owned originals to remove (never shallow links)
 * @param context - Identifiers recorded in the compensation log
 *
 * @returns {Promise<ImageDeletionOutcome>} Removed ids, or the failures
 */
export async function deleteImageKitFilesFirst(
  pool: Pool,
  files: OwnedImageFile[],
  context: { productId: string; managerId: string; scope: string },
): Promise<ImageDeletionOutcome> {
  const pending = files.filter((file) => Boolean(file.fileId));
  const deletedFileIds: string[] = [];
  const failedFileIds: string[] = [];

  for (const file of pending) {
    /* The service logs the intent before the call and replaces it with the
       outcome, so every file here ends with one "Deleted …" or "Failed to
       delete …" row that names this product and scope. */
    const removed = await ImageKitService.deleteFileStrict(file.fileId, {
      userId: context.managerId,
      entityType: "IMAGEKIT_FILE",
      entityId: file.id,
      metadata: {
        scope: context.scope,
        productId: context.productId,
        fileId: file.fileId,
      },
    });
    if (!removed) {
      /* Stop at the first real failure. Continuing would delete more objects
         for a request that is about to be refused, widening the orphan set
         the caller has to compensate for. */
      failedFileIds.push(file.fileId);
      break;
    }
    deletedFileIds.push(file.fileId);
  }

  if (failedFileIds.length > 0) {
    /* Files already gone stay gone. Record them so the retry that finally
       succeeds does not have to guess which ones it inherited. */
    await auditLog
      .log(pool, {
        userId: context.managerId,
        action: "FILE_DELETED",
        entityType: "PRODUCT",
        entityId: context.productId,
        description: `ImageKit deletion aborted mid-way (${context.scope}): ${deletedFileIds.length} file(s) removed, ${failedFileIds.length} failed. No database row was changed.`,
        metadata: {
          scope: context.scope,
          phase: "imagekit-partial",
          deleted: deletedFileIds,
          failed: failedFileIds,
          retryable: true,
        },
      })
      .catch(() => {
        /* audit must never mask the real failure */
      });
  }

  return { deletedFileIds, failedFileIds };
}

/**
 * @brief Runs the MySQL phase and, if it rolls back, records the now-orphaned
 *        ImageKit objects instead of letting them vanish.
 *
 * @description
 * `filesRemoved` must be the outcome of {@link deleteImageKitFilesFirst}; those
 * files are already gone from ImageKit, so a rollback here orphans them. The
 * compensation entry is written through the pool (the connection is inside a
 * failed transaction) and carries everything a sweep needs to finish the job.
 *
 * @param conn - Connection inside the transaction
 * @param pool - Pool used for the out-of-band audit write
 * @param filesRemoved - ImageKit files already deleted
 * @param context - Identifiers recorded in the compensation log
 * @param run - The database work to execute and commit
 *
 * @throws Rethrows whatever `run` threw, always
 */
export async function commitCatalogueDeletion(
  conn: PoolConnection,
  pool: Pool,
  filesRemoved: string[],
  context: { productId: string; managerId: string; scope: string },
  run: () => Promise<void>,
): Promise<void> {
  try {
    await conn.beginTransaction();
    await run();
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});

    if (filesRemoved.length > 0) {
      await auditLog
        .log(pool, {
          userId: context.managerId,
          action: "FILE_DELETED",
          entityType: "PRODUCT",
          entityId: context.productId,
          description: `Database phase rolled back after ${filesRemoved.length} ImageKit file(s) were already deleted (${context.scope}). Those objects are orphaned and need cleanup.`,
          metadata: {
            scope: context.scope,
            phase: "db-rollback-after-files",
            orphanedFileIds: filesRemoved,
            retryable: false,
          },
        })
        .catch(() => {
          /* audit must never mask the real failure */
        });
    }

    throw err;
  }
}