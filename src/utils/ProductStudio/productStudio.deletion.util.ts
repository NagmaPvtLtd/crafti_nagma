import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import { ACTIVE_ORDER_SQL } from "../Order/orderStatus.util";
import type {
  DeletionImpact,
  DeletionImpactTotals,
  ImpactVariant,
} from "../zod/product/manager.productDeletion.zod";
import type { ProductOptionImpactInput } from "../zod/product/manager.productDeletion.zod";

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

interface CurrentOptionRow extends RowDataPacket {
  option_id: string;
  global_option_id: string;
  option_name: string;
  value_id: string;
  global_option_value_id: string;
  value: string;
}

interface VariantLinkRow extends RowDataPacket {
  variant_id: string;
  global_option_id: string;
  global_option_value_id: string;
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

async function loadVariantImpacts(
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
              WHERE oi.variant_id = v.id AND o.order_status IN ('delivered', 'cancelled')) AS finished_order_items,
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
      ? `${activeOrderItems} order item${activeOrderItems === 1 ? "" : "s"} still belong to an order that is not delivered or cancelled. Delete is allowed only after every order is finished.`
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
      ? `This variant appears in ${variant.activeOrderItems} order item${variant.activeOrderItems === 1 ? "" : "s"} whose order is not delivered or cancelled. Delete is allowed only after those orders are finished.`
      : null,
  };
}

export async function planOptionChange(
  conn: PoolConnection,
  productId: string,
  options: ProductOptionImpactInput["options"],
): Promise<DeletionImpact | null> {
  const [productRows] = await conn.query<ProductImpactRow[]>(
    `SELECT id, code, name, status FROM products WHERE id = ? LIMIT 1`,
    [productId],
  );
  const product = productRows[0];
  if (!product) return null;

  const requested = new Map(
    options.map((option) => [option.optionId, new Set(option.valueIds)]),
  );

  const [currentRows] = await conn.query<CurrentOptionRow[]>(
    `SELECT po.id AS option_id, po.global_option_id, po.name AS option_name,
            pov.id AS value_id, pov.global_option_value_id, pov.value
       FROM product_options po
       JOIN product_option_values pov ON pov.option_id = po.id
      WHERE po.product_id = ? AND po.status = 'active' AND pov.status = 'active'
      ORDER BY po.created_at ASC, po.id ASC, pov.created_at ASC, pov.id ASC`,
    [productId],
  );

  const removedChoices: { option: string; value: string }[] = [];
  for (const row of currentRows) {
    const selected = requested.get(row.global_option_id);
    if (!selected || !selected.has(row.global_option_value_id)) {
      removedChoices.push({ option: row.option_name, value: row.value });
    }
  }

  const [variantRows] = await conn.query<VariantBaseRow[]>(
    `SELECT id, name, sku, status FROM product_variants WHERE product_id = ?`,
    [productId],
  );
  const [linkRows] = await conn.query<VariantLinkRow[]>(
    `SELECT vov.variant_id, po.global_option_id, pov.global_option_value_id
       FROM variant_option_values vov
       JOIN product_option_values pov ON pov.id = vov.option_value_id
       JOIN product_options po ON po.id = pov.option_id
      WHERE po.product_id = ?`,
    [productId],
  );

  const linksByVariant = new Map<
    string,
    { optionId: string; valueId: string }[]
  >();
  for (const link of linkRows) {
    const list = linksByVariant.get(link.variant_id) ?? [];
    list.push({
      optionId: link.global_option_id,
      valueId: link.global_option_value_id,
    });
    linksByVariant.set(link.variant_id, list);
  }

  const staleVariantIds: string[] = [];
  for (const variant of variantRows) {
    const links = linksByVariant.get(variant.id) ?? [];
    if (links.length !== requested.size) {
      staleVariantIds.push(variant.id);
      continue;
    }

    const seen = new Set<string>();
    let stale = false;
    for (const link of links) {
      const values = requested.get(link.optionId);
      if (!values || !values.has(link.valueId) || seen.has(link.optionId)) {
        stale = true;
        break;
      }
      seen.add(link.optionId);
    }
    if (stale) staleVariantIds.push(variant.id);
  }

  const impactMap = await loadVariantImpacts(conn, productId, staleVariantIds);
  const variants = staleVariantIds
    .map((id) => impactMap.get(id))
    .filter((row): row is ImpactVariant => Boolean(row));

  for (const variant of variants) {
    variant.action = variant.activeOrderItems > 0 ? "disable" : "delete";
  }

  const deleteIds = variants
    .filter((variant) => variant.action === "delete")
    .map((variant) => variant.id);
  const disableIds = variants
    .filter((variant) => variant.action === "disable")
    .map((variant) => variant.id);
  const autoDisableVariantIds = await findAutoDisableVariants(
    conn,
    productId,
    deleteIds,
    disableIds,
  );
  const totals = totalsFromVariants(variants, { autoDisableVariantIds });
  totals.linkedImages = await countRemovedLinks(conn, deleteIds);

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
    blocked: false,
    blockedReason: null,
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
