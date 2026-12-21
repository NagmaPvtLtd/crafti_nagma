import { NextRequest, NextResponse } from "next/server";
import type {
  PoolConnection,
  ResultSetHeader,
  RowDataPacket,
} from "mysql2/promise";

import { getPool } from "../../../../lib/Database/main.db";
import { requireOnlyRole } from "../../../../utils/Auth/Auth.requireRole.util";
import {
  reviewPhotoSchema,
  submitReviewSchema,
} from "../../../../utils/zod/review.schemas.zod";
import {
  apiError,
  invalidInput,
  isDuplicateEntry,
} from "../../../../utils/Api/apiResponse.util";
import { generateULID } from "../../../../utils/generateULID.util";
import { getCurrentDateTime } from "../../../../utils/ValueFetcher/getDateTime.util";
import {
  ImageKitService,
  ImageKitUploadError,
} from "../../../../services/Imagekit.service";
import { auditLog } from "../../../../services/AuditLog.service";
import { SubmitReviewResponse } from "../../../../types/Review/review.types";
import { REVIEW_SUBMIT_MESSAGE } from "../../../../utils/Review/review.util";
import {
  invalidateVariantCache,
  invalidateVariantReviewsCache,
} from "../../../../utils/Product/productCache.util";

/* -------------------------------------------------------------------------- */
/* Row shapes */
/* -------------------------------------------------------------------------- */

interface VariantRow extends RowDataPacket {
  id: string;
  status: string;
  product_id: string;
  product_status: string;
}

interface UserRow extends RowDataPacket {
  id: string;
  name: string | null;
  email: string;
}

interface ExistingReviewRow extends RowDataPacket {
  id: string;
}

interface PurchaseRow extends RowDataPacket {
  order_id: string;
}

/**
 * Reads the shopper's submission from a multipart or JSON request body.
 *
 * @async
 * @function readSubmission
 * @description Normalises both accepted bodies into one shape — the version reference, the three
 *              review fields and an optional file photo — so the handler below has a single code
 *              path. An untouched file input still posts an empty part on a multipart form, and
 *              that is treated as no photo.
 *
 * @param {NextRequest} req - Request whose `content-type` decides which parser runs
 *
 * @returns {Promise<{ ok: true, variantRef: string, fields: Record<string, unknown>, photo: File | null } | { ok: false, response: NextResponse }>
 *          The parsed parts, or a ready `400` response when the body cannot be read
 */
async function readSubmission(req: NextRequest): Promise<
  | {
      ok: true;
      variantRef: string;
      fields: Record<string, unknown>;
      photo: File | null;
    }
  | { ok: false; response: NextResponse }
> {
  const contentType = req.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Expected multipart/form-data" },
          { status: 400 },
        ),
      };
    }

    const candidate = form.get("photo");
    return {
      ok: true,
      variantRef: String(form.get("variantId") ?? "").trim(),
      fields: {
        rating: form.get("rating") ?? undefined,
        title: form.get("title") ?? undefined,
        comment: form.get("comment") ?? undefined,
      },
      /* An untouched file input still posts an empty part — that is "no photo". */
      photo: candidate instanceof File && candidate.size > 0 ? candidate : null,
    };
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Expected a JSON body" },
        { status: 400 },
      ),
    };
  }

  const record = body as Record<string, unknown>;
  return {
    ok: true,
    variantRef: String(record.variantId ?? "").trim(),
    fields: {
      rating: record.rating,
      title: record.title,
      comment: record.comment,
    },
    photo: null,
  };
}

/* -------------------------------------------------------------------------- */
/* POST /api/user/review-submit */
/* -------------------------------------------------------------------------- */

/**
 * Accepts a shopper's review of one version and stores it unpublished.
 *
 * @async
 * @function POST
 * @description Creates a `product_reviews` row with `is_hidden = TRUE` — only an admin publishes
 *              it — and answers with the fixed acknowledgement line instead of the review, so the
 *              shopper is never shown something that is not approved yet. Accepts
 *              `multipart/form-data` (with the optional single photo) or a plain JSON body (no
 *              photo), and allows one review per shopper per version. The photo is uploaded to
 *              ImageKit before the database write, so a failed upload can never leave a hidden
 *              review nobody can see; the review and its `imagekit_files` row are inserted in one
 *              transaction, and any failure rolls that back and deletes the upload again.
 *              The same insert records `verified_purchase`: TRUE when this shopper has a
 *              non-cancelled, non-rejected order containing the version, FALSE otherwise. It labels the row in
 *              the admin queue and never refuses a review. After the commit, the variant's cached
 *              public product page and cached review pages in Redis are invalidated (best effort).
 *
 * @param {NextRequest} req - The incoming HTTP request with multipart form data or a JSON body
 *
 * @formdata {string} variantId - Version id or SKU being reviewed (2-100 chars, required)
 * @formdata {number} [rating] - Stars, whole numbers 1-5 (default: 5)
 * @formdata {string} [title] - Headline, trimmed, max 120 chars, blank becomes `null`
 * @formdata {string} [comment] - Body, trimmed, max 2000 chars, blank becomes `null`
 * @formdata {File} [photo] - Single photo, an image type other than SVG, max 15 MB
 *
 * @body {string} variantId - JSON alternative to the form fields above (2-100 chars, required)
 * @body {number} [rating] - Stars, whole numbers 1-5 (default: 5)
 * @body {string} [title] - Headline, trimmed, max 120 chars, blank becomes `null`
 * @body {string} [comment] - Body, trimmed, max 2000 chars, blank becomes `null`
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - message: the fixed acknowledgement text shown verbatim after submission
 *   - review: `id`, `rating`, `isHidden` (always `true`) and `hasPhoto`
 *
 * @throws {400} Validation error - missing or invalid `variantId`, stars outside 1-5, text over
 *               its limit, or a photo that is empty, over 15 MB or not a raster image
 * @throws {400} Expected multipart/form-data - the multipart body could not be parsed
 * @throws {400} Expected a JSON body - neither multipart nor a JSON object was sent
 * @throws {401} Unauthorized - no session, or the session carries no user id
 * @throws {401} Your session is no longer active. Please sign in again. - revoked session
 * @throws {403} Account is not active - banned or suspended account
 * @throws {403} Forbidden - a manager, admin or super_admin cannot submit a review (customer only); the body explains why
 * @throws {404} Version not found - no version matches the id or SKU
 * @throws {409} ALREADY_REVIEWED - this shopper already reviewed this version
 * @throws {409} VARIANT_UNAVAILABLE - the product or the version is not `active`
 * @throws {500} Could not save your review - the user lookup, the insert or the upload failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 * 2. Require a signed-in shopper with ONLY the `customer` role and stop when the session or the user id is missing (staff cannot submit a review)
 *   3. Read the submission as multipart form data or JSON through `readSubmission`
 *   4. Validate `variantId`, `rating`, `title` and `comment` with `submitReviewSchema`
 *   5. Validate the optional photo with `reviewPhotoSchema` (size and type)
 *   6. Resolve the version by id or SKU with its product status
 *   7. Return `404` when the version does not exist
 *   8. Return `409 VARIANT_UNAVAILABLE` when the version or its product is not `active`
 *   9. Return `409 ALREADY_REVIEWED` when this shopper already reviewed the version
 *   10. Look for a non-cancelled, non-rejected order of this shopper that contains the version — the
 *       `verified_purchase` flag, a label for the admin queue and never a gate
 *   11. Read the reviewer's display name from `users` (full name, else first/last, else the
 *       email prefix, else "Customer")
 *   12. Generate the review id (`rev` prefix) and the current timestamp
 *   13. Upload the optional photo to ImageKit under the review's own folder and remember its
 *       file id, url and name
 *   14. Begin a transaction and insert the `product_reviews` row with `is_hidden = TRUE` and
 *       the purchase flag
 *   15. Insert the `imagekit_files` row (`file_purpose = 'customer_review_photo'`,
 *       `entity_type = 'product_review'`) when a photo was uploaded
 *   16. Commit the transaction
 *   17. Invalidate the variant's cached public product page (`invalidateVariantCache`) and
 *       cached review pages (`invalidateVariantReviewsCache`)
 *   18. Write the `CREATE`/`PRODUCT_REVIEW` audit row, swallowing any audit failure
 *   19. Return `201` with the fixed message and the stored review id, rating and photo flag
 *   20. On error, roll back, delete the uploaded file when there is one, map a duplicate key to
 *       `409 ALREADY_REVIEWED` and an upload error to its own status, and release the connection
 *       in `finally`
 */
export async function POST(req: NextRequest) {
  const guard = await requireOnlyRole(["customer"], {
    label: "POST /api/user/review-submit",
    forbiddenMessage:
      "Only customer accounts can submit a review. Manager, admin and super admin accounts cannot post reviews.",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const submission = await readSubmission(req);
  if (!submission.ok) return submission.response;

  /* The version reference travels in the same body as the text, so one parse
     validates all of it. */
  const parsed = submitReviewSchema.safeParse({
    variantId: submission.variantRef,
    ...submission.fields,
  });
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  let photo: File | null = null;
  if (submission.photo) {
    const parsedPhoto = reviewPhotoSchema.safeParse(submission.photo);
    if (!parsedPhoto.success) {
      return invalidInput({
        photo: [parsedPhoto.error.issues[0]?.message ?? "Invalid photo"],
      });
    }
    photo = parsedPhoto.data;
  }

  const { variantId: variantRef, rating, title, comment } = parsed.data;

  const pool = await getPool();

  let uploadedFileId: string | null = null;
  let uploadedUrl: string | null = null;
  let uploadedFileName: string | null = null;
  let conn: PoolConnection | null = null;

  try {
    /* ---- 1. the version must exist and be on sale ---- */
    const [variantRows] = await pool.query<VariantRow[]>(
      `SELECT v.id, v.status, v.product_id, p.status AS product_status
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       WHERE v.id = ? OR v.sku = ?
       LIMIT 1`,
      [variantRef, variantRef],
    );

    const variant = variantRows[0];
    if (!variant) {
      return NextResponse.json({ error: "Version not found" }, { status: 404 });
    }

    /* Old reviews on a disabled version stay where they are; new ones do not
       go in, because the page that would show them is switched off. */
    if (variant.status !== "active" || variant.product_status !== "active") {
      return apiError(
        409,
        "VARIANT_UNAVAILABLE",
        "This product version is not available for reviews",
      );
    }

    /* ---- 2. one review per shopper per version ---- */
    const [existingRows] = await pool.query<ExistingReviewRow[]>(
      `SELECT id FROM product_reviews
       WHERE variant_id = ? AND user_id = ?
       LIMIT 1`,
      [variant.id, userId],
    );
    if (existingRows.length > 0) {
      return apiError(
        409,
        "ALREADY_REVIEWED",
        "You have already reviewed this version",
      );
    }

    /* ---- 3. has this shopper actually bought the version? ---- */
    /* A signal for the moderation queue, never a gate: a cancelled/rejected
       order or no order at all still lets the review through, it just says so. */
    const [purchaseRows] = await pool.query<PurchaseRow[]>(
      `SELECT oi.order_id
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE oi.variant_id = ? AND o.user_id = ?
         AND o.order_status NOT IN ('cancelled', 'rejected')
       LIMIT 1`,
      [variant.id, userId],
    );
    const verifiedPurchase = purchaseRows.length > 0;

    /* ---- 4. who is reviewing (the name is copied for the storefront) ---- */
    /* `users` has no `name` column — it stores full_name and first/last. */
    const [userRows] = await pool.query<UserRow[]>(
      `SELECT id,
              COALESCE(full_name, CONCAT_WS(' ', first_name, last_name)) AS name,
              email
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [userId],
    );
    const reviewerName =
      userRows[0]?.name?.trim() ||
      userRows[0]?.email?.split("@")[0] ||
      "Customer";

    const reviewId = generateULID({ prefix: "rev", maxLength: 40 });
    const now = getCurrentDateTime();

    /* ---- 5. the optional photo, stored as an original ---- */
    if (photo) {
      const folder = ImageKitService.envFolder("reviews", variant.id, reviewId);

      const buffer = Buffer.from(await photo.arrayBuffer());
      const uploaded = await ImageKitService.upload(buffer, {
        folder,
        fileName: photo.name || "review-photo",
        isPrivateFile: false,
      });

      uploadedFileId = String(uploaded.fileId);
      uploadedUrl = String(uploaded.url);
      uploadedFileName = String(uploaded.name ?? photo.name ?? "review-photo");
    }

    /* ---- 6. the review and its photo row are one write ---- */
    conn = await pool.getConnection();
    await conn.beginTransaction();

    await conn.query<ResultSetHeader>(
      `INSERT INTO product_reviews
       (id, product_id, variant_id, user_id, reviewer_name,
        rating, title, comment, is_hidden, verified_purchase,
        created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?, ?, NULL)`,
      [
        reviewId,
        variant.product_id,
        variant.id,
        userId,
        reviewerName,
        rating,
        title,
        comment,
        verifiedPurchase ? 1 : 0,
        now,
      ],
    );

    if (uploadedFileId && uploadedUrl && uploadedFileName) {
      await conn.query<ResultSetHeader>(
        `INSERT INTO imagekit_files
         (id, file_id, url, file_purpose, file_name, alt_text,
          sort_order, created_by, created_at, updated_at,
          entity_type, entity_id)
         VALUES (?, ?, ?, 'customer_review_photo', ?, NULL, 0, ?, ?, NULL,
                 'product_review', ?)`,
        [
          generateULID({ prefix: "img", maxLength: 40 }),
          uploadedFileId,
          uploadedUrl,
          uploadedFileName,
          userId,
          now,
          reviewId,
        ],
      );
    }

    await conn.commit();

    await invalidateVariantCache(variant.id);
    await invalidateVariantReviewsCache(variant.id);

    /* ---- 7. audit (never fatal) ---- */
    try {
      await auditLog.log(pool, {
        userId,
        action: "CREATE",
        entityType: "PRODUCT_REVIEW",
        entityId: reviewId,
        description: `Review submitted. [variantId=${variant.id}, rating=${rating}, photo=${uploadedFileId ? "yes" : "no"}, hidden=yes, verified=${verifiedPurchase ? "yes" : "no"}]`,
        metadata: {
          variantId: variant.id,
          productId: variant.product_id,
          rating,
          hasPhoto: Boolean(uploadedFileId),
          verifiedPurchase,
        },
      });
    } catch {
      /* audit must never break the response */
    }

    const payload: SubmitReviewResponse = {
      ok: true,
      message: REVIEW_SUBMIT_MESSAGE,
      review: {
        id: reviewId,
        rating,
        isHidden: true,
        hasPhoto: Boolean(uploadedFileId),
      },
    };

    return NextResponse.json(payload, { status: 201 });
  } catch (err) {
    /* The transaction may already be closed — the original error matters. */
    if (conn) {
      try {
        await conn.rollback();
      } catch {
        /* already rolled back */
      }
    }

    /* Never leave an orphaned upload behind, wherever the failure happened. */
    if (uploadedFileId) {
      try {
        await ImageKitService.deleteFile(uploadedFileId, {
          userId,
          entityType: "IMAGEKIT_FILE",
          metadata: {
            scope: "review-submit-rollback",
            fileId: uploadedFileId,
          },
        });
      } catch {
        console.error("[USER REVIEW-SUBMIT] orphan photo", uploadedFileId);
      }
    }

    if (isDuplicateEntry(err)) {
      return apiError(
        409,
        "ALREADY_REVIEWED",
        "You have already reviewed this version",
      );
    }

    if (err instanceof ImageKitUploadError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }

    console.error("[USER REVIEW-SUBMIT]", err);
    return NextResponse.json(
      { error: "Could not save your review" },
      { status: 500 },
    );
  } finally {
    conn?.release();
  }
}
