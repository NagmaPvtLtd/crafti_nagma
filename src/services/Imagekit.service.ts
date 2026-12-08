import "server-only";
import { toFile } from "@imagekit/nodejs";

import { getProduction } from "../utils/ValueFetcher/getProduction.util";
import { getDBName } from "../utils/ValueFetcher/getDBName.util";
import { generateULID } from "../utils/generateULID.util";
import { imagekitClient } from "../lib/ImageKit/imagekit.config";
import { getPool } from "../lib/Database/main.db";
import { auditLog } from "./AuditLog.service";
import type { AuditEntityType } from "../types/AuditLog/auditLog.types";
import {
  UploadServerOptions,
  uploadServerOptionsSchema,
} from "../utils/zod-schema/imagekit.schemas.zod";
import {
  base64ByteLength,
  formatFileSize,
  IMAGEKIT_DEFAULT_OUTPUT_FORMAT,
  IMAGEKIT_MAX_FILE_BYTES,
  IMAGEKIT_MAX_FILE_LABEL,
  planImageConversion,
} from "../utils/Imagekit/imagekit.util";

/* -------------------------------------------------------------------------- */
/*  Errors                                                                    */
/* -------------------------------------------------------------------------- */

export type ImageKitUploadErrorCode = "empty_file" | "file_too_large";

/**
 * @brief Rejection from the upload guard, before anything reaches ImageKit.
 *
 * @description
 * Carries an HTTP status so a route handler can answer directly:
 *   413 → too large, 400 → empty/unusable payload.
 */
export class ImageKitUploadError extends Error {
  readonly code: ImageKitUploadErrorCode;
  readonly status: number;

  constructor(code: ImageKitUploadErrorCode, message: string, status: number) {
    super(message);
    this.name = "ImageKitUploadError";
    this.code = code;
    this.status = status;
  }
}

/**
 * @brief Centralized ImageKit operations.
 *
 * @description
 * All server-side ImageKit access goes through this class so the client,
 * auth, environment namespacing, and signing rules stay in one place.
 *
 * Every upload is guarded here: at most 15 MB per file, and raster images are
 * re-encoded to WebP/AVIF on the way in via an ImageKit pre-transformation, so
 * the file that gets stored — and billed — is the small one.
 */
function isAlreadyDeleted(err: unknown): boolean {
  if (typeof err === "string") {
    return /404|not found|does not exist/i.test(err);
  }
  if (typeof err !== "object" || err === null) return false;

  const candidate = err as {
    status?: number;
    statusCode?: number;
    $metadata?: { httpStatusCode?: number };
    response?: { status?: number };
    message?: string;
  };

  const status =
    candidate.status ??
    candidate.statusCode ??
    candidate.$metadata?.httpStatusCode ??
    candidate.response?.status;

  return (
    status === 404 ||
    /404|not found|does not exist/i.test(candidate.message ?? "")
  );
}

/* -------------------------------------------------------------------------- */
/*  Deletion audit                                                            */
/* -------------------------------------------------------------------------- */

/**
 * @brief Who asked for a file deletion, and which record it belongs to.
 *
 * @description
 * Every ImageKit file delete writes two audit rows: the intent
 * ("Deleting <file> file") before the network call, and its outcome
 * ("Deleted <file> file" or "Failed to delete <file> file"). The intent is
 * what survives a crash mid-delete; it is removed the moment the answer is
 * known, so the log keeps exactly one row per file. Nothing is retried — a
 * failure row is the admin's cue to check ImageKit and act.
 */
export interface ImageKitDeletionContext {
  /** The person behind the deletion; NULL when no person is behind it. */
  userId?: string | null;
  /** Entity the file belongs to. Defaults to `IMAGEKIT_FILE`. */
  entityType?: AuditEntityType;
  /** Entity id when it is not the ImageKit file id (e.g. an `imagekit_files.id`). */
  entityId?: string | null;
  /** Extra facts worth keeping next to the row (media id, variant id, scope…). */
  metadata?: Record<string, unknown> | null;
}

/** What ImageKit answered. `already_deleted` is a success: nothing to remove. */
type ImageKitDeletionOutcome =
  | { status: "deleted" }
  | { status: "already_deleted" }
  | { status: "failed"; reason: string };

/** `audit_logs.entity_id` is CHAR(40); an ImageKit id can be longer. */
const AUDIT_ENTITY_ID_MAX_LENGTH = 40;

/**
 * Fits an id into `audit_logs.entity_id`, or drops it when it cannot be
 * stored in full — a truncated id would point at nothing. The complete id is
 * always kept in the description and in `metadata.fileId`.
 */
function auditEntityId(value: string | null | undefined): string | null {
  const id = String(value ?? "").trim();
  return id.length > 0 && id.length <= AUDIT_ENTITY_ID_MAX_LENGTH ? id : null;
}

/**
 * A short, non-sensitive reason for a refused delete: the status line an
 * admin can search for without the response body being pasted into the log.
 */
function describeDeletionFailure(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const candidate = error as {
      status?: number;
      statusCode?: number;
      response?: { status?: number };
      name?: string;
    };

    const status =
      candidate.status ??
      candidate.statusCode ??
      candidate.response?.status;

    if (typeof status === "number" && status > 0) {
      return `ImageKit answered HTTP ${status}`;
    }
    if (typeof candidate.name === "string" && candidate.name) {
      return candidate.name;
    }
  }

  return "ImageKit did not answer";
}

export class ImageKitService {
  // ---------------------------------------------------------------------------
  // Folders
  // ---------------------------------------------------------------------------

  /**
   * Root folder for the current environment.
   *
   *   production     → "<db-name>"         e.g. "crafti-nagma"
   *   anything else  → "<db-name>-false"   e.g. "crafti-nagma-false"
   *
   * Callers never build this themselves — use `envFolder()` so the suffix can
   * never be forgotten.
   */
  static environmentFolder(): string {
    const dbName = getDBName();
    return getProduction() ? dbName : `${dbName}-false`;
  }

  /**
   * Build an ImageKit folder under this environment's root.
   *
   *   ImageKitService.envFolder("products", productId)
   *     → "/crafti-nagma-false/products/<id>"   (non-production)
   */
  static envFolder(...segments: (string | null | undefined)[]): string {
    const tail = segments
      .flatMap((segment) => String(segment ?? "").split("/"))
      .map((segment) => segment.trim())
      .filter(Boolean)
      .join("/");

    return tail
      ? `/${ImageKitService.environmentFolder()}/${tail}`
      : `/${ImageKitService.environmentFolder()}`;
  }

  /**
   * Normalise a folder passed to `upload()`.
   *
   * Accepts a bare folder ("/products/abc"), one that already starts with the
   * environment root, or a legacy one starting with the raw DB name — the
   * result always sits under the correct environment folder.
   */
  private static resolveFolder(folder: string): string {
    const root = ImageKitService.environmentFolder();
    const dbName = getDBName();
    const clean = folder.replace(/^\/+|\/+$/g, "");

    if (clean === root || clean.startsWith(`${root}/`)) return `/${clean}`;
    if (clean === dbName) return ImageKitService.envFolder();
    if (clean.startsWith(`${dbName}/`)) {
      return ImageKitService.envFolder(clean.slice(dbName.length + 1));
    }

    return ImageKitService.envFolder(clean);
  }

  // ---------------------------------------------------------------------------
  // Signing / reading
  // ---------------------------------------------------------------------------

  /**
   * Generate a short-lived signed URL for a private ImageKit file.
   *
   * @param path - File path inside ImageKit
   * @param expireSeconds - URL validity in seconds (default: 5 minutes)
   */
  static getSignedUrl(path: string, expireSeconds = 300): string {
    const imagekit = imagekitClient();

    return imagekit.helper.buildSrc({
      urlEndpoint: process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT!,
      src: path.startsWith("/") ? path : `/${path}`,
      signed: true,
      expiresIn: expireSeconds,
    });
  }

  /**
   * Fetch an ImageKit file and return it as a Buffer.
   *
   * @param filePath - ImageKit file path or full URL
   * @returns File contents as Buffer
   */
  static async getFileAsBuffer(filePath: string): Promise<Buffer> {
    try {
      const urlEndpoint = process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT!;

      let path = filePath;

      // Convert a full ImageKit URL into a relative file path.
      if (/^https?:\/\//i.test(filePath)) {
        const fileUrl = new URL(filePath);
        const endpointUrl = new URL(urlEndpoint);

        if (fileUrl.origin !== endpointUrl.origin) {
          throw new Error("File URL does not belong to your ImageKit endpoint");
        }

        const endpointPath = endpointUrl.pathname.replace(/\/+$/, "");
        const pathname = fileUrl.pathname;

        if (
          endpointPath &&
          endpointPath !== "/" &&
          pathname !== endpointPath &&
          !pathname.startsWith(`${endpointPath}/`)
        ) {
          throw new Error("File URL does not belong to your ImageKit endpoint");
        }

        path =
          endpointPath && endpointPath !== "/"
            ? pathname.slice(endpointPath.length)
            : pathname;
      }

      const signedUrl = ImageKitService.getSignedUrl(path, 900);
      const response = await fetch(signedUrl);

      if (!response.ok) {
        throw new Error(
          `Failed to fetch file: ${response.status} ${response.statusText}`,
        );
      }

      return Buffer.from(await response.arrayBuffer());
    } catch (error: unknown) {
      console.error(
        "[IMAGEKIT - FETCH] ✕ Failed to fetch file as buffer :",
        error,
      );
      throw error;
    }
  }

  // ---------------------------------------------------------------------------
  // Upload
  // ---------------------------------------------------------------------------

  /**
   * Uploads a Buffer or Base64 string to ImageKit from the server.
   *
   * The folder is always nested under the environment root
   * (`<dbName>` in production, `<dbName>-false` otherwise) — see
   * `environmentFolder()`. Pass a bare folder such as "/products/<id>".
   *
   * Before uploading:
   *  - rejects an empty payload (400) or anything over 15 MB (413);
   *  - plans the storage format — raster images become `.webp` (default) or
   *    `.avif`, everything else (SVG, GIF, PDF, video…) is stored untouched;
   *  - applies the conversion as an ImageKit pre-transformation, so ImageKit
   *    stores the converted file instead of the original and the storage saving
   *    is real, not just at delivery time.
   *
   * @param file - File contents as a Buffer or Base64 string.
   * @param options - Upload configuration (validated at runtime by Zod).
   * @returns The ImageKit upload response.
   * @throws {ImageKitUploadError} when the payload is empty or over the limit.
   */
  static async upload(file: Buffer | string, options: UploadServerOptions) {
    const opts = uploadServerOptionsSchema.parse(options);
    const imagekit = imagekitClient();

    /* ---- 1. validate the payload before anything leaves the server ---- */
    const bytes =
      typeof file === "string" ? base64ByteLength(file) : file.byteLength;

    if (bytes <= 0) {
      throw new ImageKitUploadError(
        "empty_file",
        `"${opts.fileName}" is empty — nothing to upload.`,
        400,
      );
    }

    if (bytes > IMAGEKIT_MAX_FILE_BYTES) {
      throw new ImageKitUploadError(
        "file_too_large",
        `"${opts.fileName}" is ${formatFileSize(bytes)} — a single file can be at most ${IMAGEKIT_MAX_FILE_LABEL}.`,
        413,
      );
    }

    /* ---- 2. decide the stored format ---- */
    const plan = planImageConversion(
      opts.fileName,
      opts.convertTo ?? IMAGEKIT_DEFAULT_OUTPUT_FORMAT,
      opts.quality,
    );

    const finalFolder = ImageKitService.resolveFolder(opts.folder);

    console.log(
      `[IMAGEKIT - UPLOAD] >_ ${opts.fileName} → ${finalFolder} (private: ${
        opts.isPrivateFile ?? false
      }, size: ${formatFileSize(bytes)}, ${
        plan.converted
          ? `${plan.fromExtension || "image"} → ${plan.format} [${plan.pre}]`
          : "stored as-is"
      })`,
    );

    /* ---- 3. upload (converted, when there is a plan) ---- */
    const uploadFile =
      typeof file === "string" ? file : await toFile(file, plan.fileName);

    return imagekit.files.upload({
      file: uploadFile,
      fileName: plan.fileName,
      folder: finalFolder,
      isPrivateFile: opts.isPrivateFile ?? false,
      useUniqueFileName: true,
      ...(plan.pre ? { transformation: { pre: plan.pre } } : {}),
    });
  }

  // ---------------------------------------------------------------------------
  // Delete
  // ---------------------------------------------------------------------------

  /**
   * @brief Records the intent to delete a file and returns the id of the row.
   *
   * @description
   * Written BEFORE ImageKit is called, so a process that dies mid-delete
   * still leaves the admin a "Deleting <file> file" row instead of nothing.
   * A `FILE_DELETION_STARTED` with no outcome beside it is precisely the
   * stuck deletion an admin has to check.
   *
   * @returns The audit id of the intent row, or NULL when it did not land
   */
  private static async beginDeletion(
    fileId: string,
    context: ImageKitDeletionContext,
  ): Promise<string | null> {
    const id = generateULID("aud");

    try {
      const pool = await getPool();
      const written = await auditLog.log(pool, {
        id,
        userId: context.userId ?? null,
        action: "FILE_DELETION_STARTED",
        entityType: context.entityType ?? "IMAGEKIT_FILE",
        entityId: auditEntityId(context.entityId ?? fileId),
        description: `Deleting ${fileId} file`,
        metadata: { ...context.metadata, fileId, phase: "deleting" },
      });
      return written ? id : null;
    } catch (err: unknown) {
      console.error(
        "[IMAGEKIT - AUDIT] ✕ Could not record the deletion intent :",
        err,
      );
      return null;
    }
  }

  /**
   * @brief Replaces the intent row with the outcome of the ImageKit call.
   *
   * @description
   * The outcome is written and the intent is discarded after it, so the log
   * reads "Deleted <file> file" or "Failed to delete <file> file" — never
   * both, and never an intent presented as fact. The file is
   * never retried here: a failure row names the reason and says the object is
   * still stored, which is the admin's cue to check ImageKit and act.
   *
   * Never throws: the ImageKit answer is what the caller asked for, and a
   * logging problem must not turn a successful delete into a failed one.
   */
  private static async finishDeletion(
    intentId: string | null,
    fileId: string,
    context: ImageKitDeletionContext,
    outcome: ImageKitDeletionOutcome,
  ): Promise<void> {
    const gone = outcome.status !== "failed";

    try {
      const pool = await getPool();

      /* Outcome first: if this write fails the intent row is still there to
         say the deletion was started and never confirmed, which is true and
         findable. Discarding first would erase the only trace. */
      const description =
        outcome.status === "deleted"
          ? `Deleted ${fileId} file`
          : outcome.status === "already_deleted"
            ? `Deleted ${fileId} file (it had already been removed from ImageKit)`
            : `Failed to delete ${fileId} file — ${outcome.reason}. It is still stored and still billed; nothing was retried.`;

      await auditLog.log(pool, {
        userId: context.userId ?? null,
        action: gone ? "FILE_DELETED" : "FILE_DELETION_FAILED",
        entityType: context.entityType ?? "IMAGEKIT_FILE",
        entityId: auditEntityId(context.entityId ?? fileId),
        description,
        metadata: {
          ...context.metadata,
          fileId,
          phase: gone ? "deleted" : "failed",
          ...(outcome.status === "failed" ? { reason: outcome.reason } : {}),
        },
      });

      await auditLog.discard(pool, intentId);
    } catch (err: unknown) {
      console.error(
        "[IMAGEKIT - AUDIT] ✕ Could not record the deletion outcome :",
        err,
      );
    }
  }

  /**
   * @brief The delete both public entry points share: audited, never retried.
   *
   * @throws The original ImageKit error when the file is still there
   */
  private static async auditedDelete(
    fileId: string,
    context: ImageKitDeletionContext,
  ): Promise<ImageKitDeletionOutcome> {
    const intentId = await ImageKitService.beginDeletion(fileId, context);

    try {
      const imagekit = imagekitClient();
      await imagekit.files.delete(fileId);

      const outcome: ImageKitDeletionOutcome = { status: "deleted" };
      await ImageKitService.finishDeletion(intentId, fileId, context, outcome);
      return outcome;
    } catch (err: unknown) {
      const outcome: ImageKitDeletionOutcome = isAlreadyDeleted(err)
        ? { status: "already_deleted" }
        : { status: "failed", reason: describeDeletionFailure(err) };

      await ImageKitService.finishDeletion(intentId, fileId, context, outcome);

      if (outcome.status === "failed") throw err;
      return outcome;
    }
  }

  /**
   * Delete a single ImageKit file by its fileId.
   *
   * @description
   * Log-and-swallow: deletion failures shouldn't break the caller's flow
   * (e.g. cleaning up an orphaned upload). The failure is not lost, though —
   * see `beginDeletion` / `finishDeletion`, which leave a "Failed to delete"
   * row the admin can act on.
   *
   * @param fileId - ImageKit file id
   * @param context - Who is deleting and what the file belongs to; it ends
   *        up in the audit rows
   */
  static async deleteFile(
    fileId: string,
    context: ImageKitDeletionContext = {},
  ): Promise<void> {
    if (!fileId) return;

    try {
      console.log(`[IMAGEKIT - DELETE] >_ File ${fileId}`);
      await ImageKitService.auditedDelete(fileId, context);
    } catch (err: unknown) {
      console.error(
        `[IMAGEKIT - DELETE] ✕ Failed to delete file ${fileId} :`,
        err,
      );
    }
  }

  /**
   * Delete a file and report whether it is gone.
   *
   * @description
   * Unlike `deleteFile`, this never hides a real failure: callers that must
   * not leave an orphan ImageKit object (variant / product media deletion)
   * use the boolean to abort before changing the database. A 404 means the
   * file is already gone and counts as success.
   *
   * @param fileId - ImageKit file id
   * @param context - Who is deleting and what the file belongs to; it ends
   *        up in the audit rows
   * @returns TRUE when the file is gone, FALSE when ImageKit refused
   */
  static async deleteFileStrict(
    fileId: string,
    context: ImageKitDeletionContext = {},
  ): Promise<boolean> {
    if (!fileId) return true;

    try {
      console.log(`[IMAGEKIT - DELETE STRICT] >_ File ${fileId}`);
      const outcome = await ImageKitService.auditedDelete(fileId, context);
      if (outcome.status === "already_deleted") {
        console.log(
          `[IMAGEKIT - DELETE STRICT] ➤ File ${fileId} was already deleted`,
        );
      }
      return true;
    } catch (err: unknown) {
      console.error(
        `[IMAGEKIT - DELETE STRICT] ✕ Failed to delete file ${fileId} :`,
        err,
      );
      return false;
    }
  }

  /**
   * Delete an ImageKit folder given any file URL inside it.
   *
   * @description
   * Strips the endpoint base path and the filename, then deletes the
   * resulting parent folder. Log-and-swallow — see `deleteFile`.
   */
  static async deleteFolder(fileUrl: string): Promise<void> {
    if (!fileUrl) return;

    try {
      const urlObj = new URL(fileUrl);
      const segments = urlObj.pathname.split("/").filter(Boolean);

      // Remove the ImageKit endpoint's base path, if present.
      const endpointPath = new URL(
        process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT!,
      ).pathname
        .split("/")
        .filter(Boolean);

      if (
        endpointPath.length &&
        endpointPath.every((segment, index) => segments[index] === segment)
      ) {
        segments.splice(0, endpointPath.length);
      }

      // Remove the filename to obtain its parent folder.
      segments.pop();

      if (segments.length === 0) return;

      const folderPath = `/${segments.join("/")}`;

      console.log(`[IMAGEKIT - DELETE] >_ Folder ${folderPath}`);

      const imagekit = imagekitClient();
      await imagekit.folders.delete({ folderPath });
    } catch (err: unknown) {
      console.error("[IMAGEKIT - DELETE] ✕ Failed to delete folder :", err);
    }
  }

  /**
   * Delete a folder by its ImageKit path.
   *
   * @description
   * For callers that already know the folder they own — e.g. a review's own
   * photo folder built with `envFolder()` — so nothing is guessed from a file
   * URL. A folder that is already gone counts as success; a folder that still
   * holds files is a real failure, logged and reported so the caller decides.
   *
   * @param folderPath - Folder path, with or without a leading slash
   * @returns TRUE when the folder is gone, FALSE when it could not be removed
   */
  static async deleteFolderPath(folderPath: string): Promise<boolean> {
    const clean = folderPath.replace(/^\/+|\/+$/g, "");
    if (!clean) return true;

    try {
      console.log(`[IMAGEKIT - DELETE FOLDER] >_ /${clean}`);
      const imagekit = imagekitClient();
      await imagekit.folders.delete({ folderPath: `/${clean}` });
      return true;
    } catch (err: unknown) {
      if (isAlreadyDeleted(err)) {
        console.log(
          `[IMAGEKIT - DELETE FOLDER] ➤ /${clean} was already deleted`,
        );
        return true;
      }
      console.error(
        `[IMAGEKIT - DELETE FOLDER] ✕ Failed to delete /${clean} :`,
        err,
      );
      return false;
    }
  }
}
