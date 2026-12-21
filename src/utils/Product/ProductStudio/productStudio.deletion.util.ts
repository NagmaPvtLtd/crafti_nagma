import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import { ACTIVE_ORDER_SQL } from "../../Order/orderStatus.util";
import { disableOrphanedSyncedVariants } from "./productStudio.stock.util";
import type {
  DeletionImpact,
  DeletionImpactTotals,
  ImpactVariant,
} from "../../zod/product/manager.productDeletion.zod";

/* ------------------------------------------------------------------ */
/*  Row shapes                                                         */
/* ------------------------------------------------------------------ */

interface ProductImpactRow extends RowDataPacket {
  id: string;
  code: string;
  name: string;
  status: "active" | "inactive";
}

interface VariantImpactRow extends RowDataPacket {
  id: string;
  name: string | null;
  sku: string;
  status: "active" | "inactive";
  own_images: number | string;
  linked_images: number | string;
  cart_items: number | string;
  cart_units: number | string;
  wishlist_saves: number | string;
  order_items: number | string;
  active_order_items: number | string;
  finished_order_items: number | string;
  reviews: number | string;
}

interface TotalRow extends RowDataPacket {
  total: number | string;
}

interface ProductOrderRow extends RowDataPacket {
  total: number | string;
  active: number | string;
}

interface CatalogRow extends RowDataPacket {
  categories: number | string;
  tags: number | string;
  features: number | string;
  care_instructions: number | string;
  gifts: number | string;
  personalizations: number | string;
}

interface ImageRow extends RowDataPacket {
  id: string;
  file_id: string | null;
  entity_id: string;
}

interface ProductImageRow extends RowDataPacket {
  id: string;
  entity_id: string;
  source_image_id: string | null;
  source_entity_id: string | null;
}

interface VariantBaseRow extends RowDataPacket {
  id: string;
  name: string | null;
  sku: string;
  status: "active" | "inactive";
}

interface IdRow extends RowDataPacket {
  id: string;
}

interface RemovedChoiceRow extends RowDataPacket {
  option_name: string;
  value: string;
}

interface VariantChoiceRow extends RowDataPacket {
  variant_id: string;
}

export interface OwnedImageFile {
  id: string;
  fileId: string;
}

/* ------------------------------------------------------------------ */
/*  ImageKit file loading                                              */
/* ------------------------------------------------------------------ */

/** Originals uploaded to a set of variants. Never includes shallow links. */
export async function loadVariantImageFiles(
  conn: PoolConnection,
  variantIds: string[],
): Promise<OwnedImageFile[]> {
  if (variantIds.length === 0) return [];
  const [rows] = await conn.query<ImageRow[]>(
    `SELECT id, file_id
       FROM imagekit_files
      WHERE entity_type = 'product_variant'
        AND file_purpose = 'product_variant_image'
        AND entity_id IN (?)
        AND source_image_id IS NULL`,
    [variantIds],
  );
  return rows.map((row) => ({ id: row.id, fileId: row.file_id ?? "" }));
}

/* ImageKit removal lives in productStudio.deletionContract.util.ts, which also
   reports which files were already gone so a later rollback can record them.
   Keeping a second, silent implementation here is how the ordering contract
   drifts. */

/** Product-level originals, if any legacy row exists. */
export async function loadProductImageFiles(
  conn: PoolConnection,
  productId: string,
): Promise<OwnedImageFile[]> {
  const [rows] = await conn.query<ImageRow[]>(
    `SELECT id, file_id
       FROM imagekit_files
      WHERE entity_type = 'product'
        AND entity_id = ?
        AND source_image_id IS NULL`,
    [productId],
  );
  return rows.map((row) => ({ id: row.id, fileId: row.file_id ?? "" }));
}

/** Review photos that belong to a product. */
export async function loadReviewImageFiles(
  conn: PoolConnection,
  productId: string,
): Promise<OwnedImageFile[]> {
  const [rows] = await conn.query<ImageRow[]>(
    `SELECT f.id, f.file_id, f.entity_id
       FROM imagekit_files f
       JOIN product_reviews pr ON pr.id = f.entity_id
      WHERE f.entity_type = 'product_review'
        AND pr.product_id = ?
        AND f.source_image_id IS NULL`,
    [productId],
  );
  return rows.map((row) => ({ id: row.id, fileId: row.file_id ?? "" }));
}

/* ------------------------------------------------------------------ */
/*  Impact loading                                                     */
/* ------------------------------------------------------------------ */

export async function loadVariantImpacts(
  conn: PoolConnection,
  productId: string,
  variantIds: string[],
): Promise<Map<string, ImpactVariant>> {
  const map = new Map<string, ImpactVariant>();
  if (variantIds.length === 0) return map;

  const [rows] = await conn.query<VariantImpactRow[]>(
    `SELECT v.id, v.name, v.sku, v.status,
            (SELECT COUNT(*) FROM imagekit_files f
              WHERE f.entity_type = 'product_variant'
                AND f.file_purpose = 'product_variant_image'
                AND f.entity_id = v.id
                AND f.source_image_id IS NULL) AS own_images,
            (SELECT COUNT(*) FROM imagekit_files f
              WHERE f.entity_type = 'product_variant'
                AND f.file_purpose = 'product_variant_image'
                AND f.entity_id = v.id
                AND f.source_image_id IS NOT NULL) AS linked_images,
            (SELECT COUNT(*) FROM cart_items ci
              WHERE ci.variant_id = v.id) AS cart_items,
            (SELECT COALESCE(SUM(ci.quantity), 0) FROM cart_items ci
              WHERE ci.variant_id = v.id) AS cart_units,
            (SELECT COUNT(*) FROM wishlist_items wi
              WHERE wi.variant_id = v.id) AS wishlist_saves,
            (SELECT COUNT(*) FROM order_items oi
              WHERE oi.variant_id = v.id) AS order_items,
            (SELECT COUNT(*) FROM order_items oi
              JOIN orders o ON o.id = oi.order_id
              WHERE oi.variant_id = v.id AND ${ACTIVE_ORDER_SQL}) AS active_order_items,
            (SELECT COUNT(*) FROM order_items oi
              JOIN orders o ON o.id = oi.order_id
              WHERE oi.variant_id = v.id AND o.order_status IN ('delivered', 'cancelled', 'rejected')) AS finished_order_items,
            (SELECT COUNT(*) FROM product_reviews pr
              WHERE pr.variant_id = v.id) AS reviews
       FROM product_variants v
      WHERE v.product_id = ? AND v.id IN (?)`,
    [productId, variantIds],
  );

  for (const row of rows) {
    map.set(row.id, {
      id: row.id,
      name: row.name ?? "",
      sku: row.sku,
      status: row.status,
      action: "delete",
      ownImages: Number(row.own_images ?? 0),
      linkedImages: Number(row.linked_images ?? 0),
      cartItems: Number(row.cart_items ?? 0),
      cartUnits: Number(row.cart_units ?? 0),
      wishlistSaves: Number(row.wishlist_saves ?? 0),
      orderItems: Number(row.order_items ?? 0),
      activeOrderItems: Number(row.active_order_items ?? 0),
      finishedOrderItems: Number(row.finished_order_items ?? 0),
      reviews: Number(row.reviews ?? 0),
    });
  }

  return map;
}

function totalsFromVariants(
  variants: ImpactVariant[],
  extra: {
    reviewPhotos?: number;
    autoDisableVariantIds?: string[];
    productImages?: number;
  } = {},
): DeletionImpactTotals {
  const deleted = variants.filter((variant) => variant.action === "delete");
  const disabled = variants.filter((variant) => variant.action === "disable");

  return {
    variantsDeleted: deleted.length,
    variantsDisabled: disabled.length,
    imagesDeleted:
      deleted.reduce((sum, variant) => sum + variant.ownImages, 0) +
      (extra.productImages ?? 0) +
      (extra.reviewPhotos ?? 0),
    linkedImages: deleted.reduce(
      (sum, variant) => sum + variant.linkedImages,
      0,
    ),
    cartItems: deleted.reduce((sum, variant) => sum + variant.cartItems, 0),
    cartUnits: deleted.reduce((sum, variant) => sum + variant.cartUnits, 0),
    wishlistSaves: deleted.reduce(
      (sum, variant) => sum + variant.wishlistSaves,
      0,
    ),
    reviews: deleted.reduce((sum, variant) => sum + variant.reviews, 0),
    reviewPhotos: extra.reviewPhotos ?? 0,
    orderItemsKept: variants.reduce(
      (sum, variant) => sum + variant.orderItems,
      0,
    ),
    activeOrderItems: variants.reduce(
      (sum, variant) => sum + variant.activeOrderItems,
      0,
    ),
    finishedOrderItems: variants.reduce(
      (sum, variant) => sum + variant.finishedOrderItems,
      0,
    ),
  };
}

/**
 * Shallow links that disappear with these variants: links they hold themselves
 * plus links other surviving variants made to their originals.
 */
async function countRemovedLinks(
  conn: PoolConnection,
  deletedIds: string[],
): Promise<number> {
  if (deletedIds.length === 0) return 0;
  const [rows] = await conn.query<TotalRow[]>(
    `SELECT COUNT(*) AS total
       FROM imagekit_files f
       JOIN imagekit_files src ON src.id = f.source_image_id
      WHERE f.entity_type = 'product_variant'
        AND f.file_purpose = 'product_variant_image'
        AND f.source_image_id IS NOT NULL
        AND (f.entity_id IN (?) OR src.entity_id IN (?))`,
    [deletedIds, deletedIds],
  );
  return Number(rows[0]?.total ?? 0);
}

/**
 * Variants that would be left with only borrowed photos once `deletedIds`
 * disappear. Mirrors unlinkAndHideEmptyVariants: only a variant that HAD a
 * photo and whose every remaining photo is a link to a deleted original is
 * auto-disabled. A variant with its own upload, or with no photos at all, is
 * left alone.
 */
async function findAutoDisableVariants(
  conn: PoolConnection,
  productId: string,
  deletedIds: string[],
  excludedIds: string[] = [],
): Promise<string[]> {
  if (deletedIds.length === 0) return [];

  const [rows] = await conn.query<ProductImageRow[]>(
    `SELECT f.id, f.entity_id, f.source_image_id, src.entity_id AS source_entity_id
       FROM imagekit_files f
       LEFT JOIN imagekit_files src ON src.id = f.source_image_id
      WHERE f.entity_type = 'product_variant'
        AND f.file_purpose = 'product_variant_image'
        AND f.entity_id IN (
          SELECT v.id FROM product_variants v
           WHERE v.product_id = ? AND v.status = 'active'
        )`,
    [productId],
  );

  const deleted = new Set(deletedIds);
  const excluded = new Set(excludedIds);
  const byVariant = new Map<string, ProductImageRow[]>();
  for (const row of rows) {
    const list = byVariant.get(row.entity_id) ?? [];
    list.push(row);
    byVariant.set(row.entity_id, list);
  }

  const result: string[] = [];
  for (const [variantId, images] of byVariant) {
    if (deleted.has(variantId) || excluded.has(variantId)) continue;
    if (images.length === 0) continue;
    const allBorrowedFromDeleted = images.every(
      (image) =>
        image.source_image_id !== null &&
        image.source_entity_id !== null &&
        deleted.has(image.source_entity_id),
    );
    if (allBorrowedFromDeleted) result.push(variantId);
  }

  return result;
}

/* ------------------------------------------------------------------ */
/*  Preview builders                                                   */
/* ------------------------------------------------------------------ */

export async function planProductDelete(
  conn: PoolConnection,
  productId: string,
): Promise<DeletionImpact | null> {
  const [productRows] = await conn.query<ProductImpactRow[]>(
    `SELECT id, code, name, status FROM products WHERE id = ? LIMIT 1`,
    [productId],
  );
  const product = productRows[0];
  if (!product) return null;

  const [variantRows] = await conn.query<VariantBaseRow[]>(
    `SELECT id, name, sku, status FROM product_variants WHERE product_id = ?`,
    [productId],
  );
  const variantIds = variantRows.map((row) => row.id);
  const impactMap = await loadVariantImpacts(conn, productId, variantIds);
  const variants = variantRows
    .map((row) => impactMap.get(row.id))
    .filter((row): row is ImpactVariant => Boolean(row));
  for (const variant of variants) variant.action = "delete";

  const [catalogRows] = await conn.query<CatalogRow[]>(
    `SELECT
       (SELECT COUNT(*) FROM product_categories WHERE product_id = ?) AS categories,
       (SELECT COUNT(*) FROM product_tag_mappings WHERE product_id = ?) AS tags,
       (SELECT COUNT(*) FROM product_features WHERE product_id = ?) AS features,
       (SELECT COUNT(*) FROM product_care_instructions WHERE product_id = ?) AS care_instructions,
       (SELECT COUNT(*) FROM product_gift_included WHERE product_id = ?) AS gifts,
       (SELECT COUNT(*) FROM product_personalizations WHERE product_id = ?) AS personalizations`,
    [productId, productId, productId, productId, productId, productId],
  );
  const catalogCounts = catalogRows[0];

  const [reviewRows] = await conn.query<TotalRow[]>(
    `SELECT COUNT(*) AS total FROM product_reviews WHERE product_id = ?`,
    [productId],
  );
  const reviewCount = Number(reviewRows[0]?.total ?? 0);

  const reviewFiles = await loadReviewImageFiles(conn, productId);
  const productFiles = await loadProductImageFiles(conn, productId);

  /* Product-scoped, not variant-scoped: an order item keeps product_id even
     after its variant was deleted, so a pending order can never slip past the
     block because variant_id became NULL. */
  const [orderRows] = await conn.query<ProductOrderRow[]>(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN ${ACTIVE_ORDER_SQL} THEN 1 ELSE 0 END), 0) AS active
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
      WHERE oi.product_id = ?
         OR oi.variant_id IN (SELECT id FROM product_variants WHERE product_id = ?)`,
    [productId, productId],
  );
  const productOrderItems = Number(orderRows[0]?.total ?? 0);
  const activeOrderItems = Number(orderRows[0]?.active ?? 0);

  const totals = totalsFromVariants(variants, {
    reviewPhotos: reviewFiles.length,
    productImages: productFiles.length,
  });
  totals.orderItemsKept = productOrderItems;
  totals.activeOrderItems = activeOrderItems;

  const blocked = activeOrderItems > 0;
  return {
    scope: "product",
    product: {
      id: product.id,
      code: product.code,
      name: product.name,
      status: product.status,
    },
    removedChoices: [],
    variants,
    reviewPhotos: reviewFiles.length,
    catalog: {
      categories: Number(catalogCounts?.categories ?? 0),
      tags: Number(catalogCounts?.tags ?? 0),
      features: Number(catalogCounts?.features ?? 0),
      careInstructions: Number(catalogCounts?.care_instructions ?? 0),
      gifts: Number(catalogCounts?.gifts ?? 0),
      personalizations: Number(catalogCounts?.personalizations ?? 0),
    },
    totals: { ...totals, reviews: reviewCount },
    autoDisableVariantIds: [],
    blocked,
    blockedReason: blocked
      ? `${activeOrderItems} order item${activeOrderItems === 1 ? "" : "s"} still belong to an order that is not delivered, cancelled, or rejected. Delete is allowed only after every order is finished.`
      : null,
  };
}

export async function planVariantDelete(
  conn: PoolConnection,
  productId: string,
  variantId: string,
): Promise<DeletionImpact | null> {
  const [productRows] = await conn.query<ProductImpactRow[]>(
    `SELECT id, code, name, status FROM products WHERE id = ? LIMIT 1`,
    [productId],
  );
  const product = productRows[0];
  if (!product) return null;

  const impactMap = await loadVariantImpacts(conn, productId, [variantId]);
  const variant = impactMap.get(variantId);
  if (!variant) return null;
  variant.action = "delete";

  const autoDisableVariantIds = await findAutoDisableVariants(conn, productId, [
    variantId,
  ]);
  const totals = totalsFromVariants([variant], {
    autoDisableVariantIds,
  });
  totals.linkedImages = await countRemovedLinks(conn, [variantId]);

  const blocked = variant.activeOrderItems > 0;
  return {
    scope: "variant",
    product: {
      id: product.id,
      code: product.code,
      name: product.name,
      status: product.status,
    },
    removedChoices: [],
    variants: [variant],
    reviewPhotos: 0,
    catalog: null,
    totals,
    autoDisableVariantIds,
    blocked,
    blockedReason: blocked
      ? `This variant appears in ${variant.activeOrderItems} order item${variant.activeOrderItems === 1 ? "" : "s"} whose order is not delivered, cancelled, or rejected. Delete is allowed only after those orders are finished.`
      : null,
  };
}

/* ------------------------------------------------------------------ */
/*  Option removal                                                     */
/* ------------------------------------------------------------------ */

/**
 * Impact of removing whole options and/or single values from a product.
 *
 * Every variant that still links a removed value disappears with it: dropping
 * a whole option retires every variant (all of them link one of its values),
 * while dropping one value retires only the variants that picked it. Additions
 * are deliberately absent from this planner — a new option leaves the current
 * rows untouched until the manager regenerates them ({@link planVariantRecreate}).
 */
export async function planOptionRemoval(
  conn: PoolConnection,
  productId: string,
  removed: { optionIds: string[]; valueIds: string[] },
): Promise<DeletionImpact | null> {
  const [productRows] = await conn.query<ProductImpactRow[]>(
    `SELECT id, code, name, status FROM products WHERE id = ? LIMIT 1`,
    [productId],
  );
  const product = productRows[0];
  if (!product) return null;

  const { optionIds, valueIds } = removed;
  const scopeFilters: string[] = [];
  const scopeParams: unknown[] = [productId];
  if (valueIds.length > 0) {
    scopeFilters.push("pov.id IN (?)");
    scopeParams.push(valueIds);
  }
  if (optionIds.length > 0) {
    scopeFilters.push("po.id IN (?)");
    scopeParams.push(optionIds);
  }

  const removedChoices: { option: string; value: string }[] = [];
  const affectedVariantIds: string[] = [];

  if (scopeFilters.length > 0) {
    const [choiceRows] = await conn.query<RemovedChoiceRow[]>(
      `SELECT po.name AS option_name, pov.value
         FROM product_option_values pov
         JOIN product_options po ON po.id = pov.option_id
        WHERE po.product_id = ? AND (${scopeFilters.join(" OR ")})
          AND po.status = 'active' AND pov.status = 'active'
        ORDER BY po.created_at ASC, po.id ASC, pov.created_at ASC, pov.id ASC`,
      scopeParams,
    );
    for (const row of choiceRows) {
      removedChoices.push({ option: row.option_name, value: row.value });
    }

    const [linkRows] = await conn.query<VariantChoiceRow[]>(
      `SELECT DISTINCT vov.variant_id
         FROM variant_option_values vov
         JOIN product_option_values pov ON pov.id = vov.option_value_id
         JOIN product_options po ON po.id = pov.option_id
        WHERE po.product_id = ? AND (${scopeFilters.join(" OR ")})
          AND po.status = 'active' AND pov.status = 'active'`,
      scopeParams,
    );
    affectedVariantIds.push(...linkRows.map((row) => row.variant_id));
  }

  /* Removed choices take their variants with them — always pressed as a hard
     delete. A live order refuses the whole save instead of disabling a row. */
  const impactMap = await loadVariantImpacts(
    conn,
    productId,
    affectedVariantIds,
  );
  const variants = affectedVariantIds
    .map((variantId) => impactMap.get(variantId))
    .filter((row): row is ImpactVariant => Boolean(row))
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const variant of variants) variant.action = "delete";

  const autoDisableVariantIds = await findAutoDisableVariants(
    conn,
    productId,
    affectedVariantIds,
  );
  const totals = totalsFromVariants(variants, { autoDisableVariantIds });
  totals.linkedImages = await countRemovedLinks(conn, affectedVariantIds);

  const blocked = totals.activeOrderItems > 0;
  const count = totals.activeOrderItems;
  return {
    scope: "options",
    product: {
      id: product.id,
      code: product.code,
      name: product.name,
      status: product.status,
    },
    removedChoices,
    variants,
    reviewPhotos: 0,
    catalog: null,
    totals,
    autoDisableVariantIds,
    blocked,
    blockedReason: blocked
      ? `${count} order item${count === 1 ? "" : "s"} on these versions ${count === 1 ? "is" : "are"} still in progress. Deliver or cancel those orders before removing the choices.`
      : null,
  };
}

/* ------------------------------------------------------------------ */
/*  Full recreate                                                      */
/* ------------------------------------------------------------------ */

/**
 * Impact of replacing the product's whole variant set.
 *
 * Regeneration is incremental while every variant still matches the option
 * set, but a variant that no longer fills the active options means the option
 * shape changed (an option was added). The only safe repair is a full
 * delete-and-rebuild: old rows and their photos disappear, fresh combinations
 * are created. Any live order on any of them refuses the recreate.
 */
export async function planVariantRecreate(
  conn: PoolConnection,
  productId: string,
): Promise<DeletionImpact | null> {
  const [productRows] = await conn.query<ProductImpactRow[]>(
    `SELECT id, code, name, status FROM products WHERE id = ? LIMIT 1`,
    [productId],
  );
  const product = productRows[0];
  if (!product) return null;

  const [variantRows] = await conn.query<IdRow[]>(
    `SELECT id FROM product_variants WHERE product_id = ?`,
    [productId],
  );
  const variantIds = variantRows.map((row) => row.id);

  const impactMap = await loadVariantImpacts(conn, productId, variantIds);
  const variants = variantIds
    .map((variantId) => impactMap.get(variantId))
    .filter((row): row is ImpactVariant => Boolean(row))
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const variant of variants) variant.action = "delete";

  const totals = totalsFromVariants(variants);
  totals.linkedImages = await countRemovedLinks(conn, variantIds);

  const blocked = totals.activeOrderItems > 0;
  const count = totals.activeOrderItems;
  return {
    scope: "recreate",
    product: {
      id: product.id,
      code: product.code,
      name: product.name,
      status: product.status,
    },
    removedChoices: [],
    variants,
    reviewPhotos: 0,
    catalog: null,
    totals,
    autoDisableVariantIds: [],
    blocked,
    blockedReason: blocked
      ? `${count} order item${count === 1 ? "" : "s"} on the current versions ${count === 1 ? "is" : "are"} still in progress. Recreating is allowed only after those orders are delivered, cancelled, or rejected.`
      : null,
  };
}

/* ------------------------------------------------------------------ */
/*  Execution                                                          */
/* ------------------------------------------------------------------ */

/**
 * Delete or disable a set of variants inside the caller's transaction.
 * Originals must already be gone from ImageKit before this runs.
 */
export async function applyVariantRetirement(
  conn: PoolConnection,
  input: {
    productId: string;
    deleteIds: string[];
    disableIds: string[];
    autoDisableVariantIds: string[];
    managerId: string;
    now: string;
  },
): Promise<{ autoDisabledVariantIds: string[] }> {
  const {
    productId,
    deleteIds,
    disableIds,
    autoDisableVariantIds,
    managerId,
    now,
  } = input;

  if (deleteIds.length > 0) {
    await conn.query(
      `UPDATE order_items SET variant_id = NULL WHERE variant_id IN (?)`,
      [deleteIds],
    );
    await conn.query(`DELETE FROM cart_items WHERE variant_id IN (?)`, [
      deleteIds,
    ]);
    await conn.query(`DELETE FROM wishlist_items WHERE variant_id IN (?)`, [
      deleteIds,
    ]);
    await conn.query(
      `UPDATE product_reviews SET variant_id = NULL WHERE variant_id IN (?)`,
      [deleteIds],
    );

    const [originalRows] = await conn.query<IdRow[]>(
      `SELECT id FROM imagekit_files
        WHERE entity_type = 'product_variant'
          AND file_purpose = 'product_variant_image'
          AND entity_id IN (?)
          AND source_image_id IS NULL`,
      [deleteIds],
    );
    const originalIds = originalRows.map((row) => row.id);
    if (originalIds.length > 0) {
      await conn.query(
        `DELETE FROM imagekit_files WHERE source_image_id IN (?)`,
        [originalIds],
      );
    }

    await conn.query(
      `DELETE FROM imagekit_files
        WHERE entity_type = 'product_variant'
          AND file_purpose = 'product_variant_image'
          AND entity_id IN (?)`,
      [deleteIds],
    );
    await conn.query(
      `DELETE FROM variant_option_values WHERE variant_id IN (?)`,
      [deleteIds],
    );
    await conn.query(
      `DELETE FROM product_variant_tag_mappings WHERE variant_id IN (?)`,
      [deleteIds],
    );
    await conn.query(
      `DELETE FROM product_variant_features WHERE variant_id IN (?)`,
      [deleteIds],
    );
    await conn.query(
      `DELETE FROM product_variant_care_instructions WHERE variant_id IN (?)`,
      [deleteIds],
    );
    await conn.query(
      `DELETE FROM product_variants WHERE product_id = ? AND id IN (?)`,
      [productId, deleteIds],
    );
  }

  if (disableIds.length > 0) {
    await conn.query(
      `UPDATE product_variants
          SET status = 'inactive', updated_by = ?, updated_at = ?
        WHERE product_id = ? AND id IN (?)`,
      [managerId, now, productId, disableIds],
    );

    /* A variant that synced its stock from these alone no longer has a live
       source, so it is switched off too. Ones with another active source are
       left alone, and the links are kept so re-enabling the source leaves the
       dependants free to be switched back on with their sync list intact. */
    await disableOrphanedSyncedVariants(conn, disableIds, managerId, now);
  }

  const hidden: string[] = [];
  if (autoDisableVariantIds.length > 0) {
    const [eligible] = await conn.query<IdRow[]>(
      `SELECT v.id
         FROM product_variants v
        WHERE v.product_id = ? AND v.id IN (?) AND v.status = 'active'
          AND NOT EXISTS (
            SELECT 1 FROM imagekit_files f
             WHERE f.entity_type = 'product_variant'
               AND f.file_purpose = 'product_variant_image'
               AND f.entity_id = v.id
          )`,
      [productId, autoDisableVariantIds],
    );
    const ids = eligible.map((row) => row.id);
    if (ids.length > 0) {
      await conn.query(
        `UPDATE product_variants
            SET status = 'inactive', updated_by = ?, updated_at = ?
          WHERE product_id = ? AND id IN (?)`,
        [managerId, now, productId, ids],
      );
      hidden.push(...ids);
    }
  }

  return { autoDisabledVariantIds: hidden };
}

/** Delete every child row of a product. Caller has already removed ImageKit files. */
export async function applyProductDelete(
  conn: PoolConnection,
  input: {
    productId: string;
    managerId: string;
    now: string;
  },
): Promise<void> {
  const { productId, managerId, now } = input;

  const [variantRows] = await conn.query<IdRow[]>(
    `SELECT id FROM product_variants WHERE product_id = ?`,
    [productId],
  );
  const variantIds = variantRows.map((row) => row.id);

  await applyVariantRetirement(conn, {
    productId,
    deleteIds: variantIds,
    disableIds: [],
    autoDisableVariantIds: [],
    managerId,
    now,
  });

  const [reviewRows] = await conn.query<IdRow[]>(
    `SELECT id FROM product_reviews WHERE product_id = ?`,
    [productId],
  );
  const reviewIds = reviewRows.map((row) => row.id);
  if (reviewIds.length > 0) {
    await conn.query(
      `DELETE FROM imagekit_files
        WHERE entity_type = 'product_review' AND entity_id IN (?)`,
      [reviewIds],
    );
    await conn.query(`DELETE FROM product_reviews WHERE id IN (?)`, [
      reviewIds,
    ]);
  }

  await conn.query(
    `DELETE FROM imagekit_files WHERE entity_type = 'product' AND entity_id = ?`,
    [productId],
  );
  await conn.query(`DELETE FROM product_categories WHERE product_id = ?`, [
    productId,
  ]);
  await conn.query(`DELETE FROM product_tag_mappings WHERE product_id = ?`, [
    productId,
  ]);
  await conn.query(`DELETE FROM product_features WHERE product_id = ?`, [
    productId,
  ]);
  await conn.query(
    `DELETE FROM product_care_instructions WHERE product_id = ?`,
    [productId],
  );
  await conn.query(`DELETE FROM product_gift_included WHERE product_id = ?`, [
    productId,
  ]);
  await conn.query(
    `DELETE FROM product_personalizations WHERE product_id = ?`,
    [productId],
  );
  await conn.query(
    `DELETE FROM product_option_values
      WHERE option_id IN (SELECT id FROM product_options WHERE product_id = ?)`,
    [productId],
  );
  await conn.query(`DELETE FROM product_options WHERE product_id = ?`, [
    productId,
  ]);
  await conn.query(`DELETE FROM products WHERE id = ?`, [productId]);
}
