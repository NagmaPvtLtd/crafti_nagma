import { NextRequest, NextResponse } from "next/server";
import {
  invalidInput,
  isDuplicateEntry,
} from "../../../../../../../utils/Api/apiResponse.util";

import {
  resolveProductId,
  resolveVariantId,
} from "../../../../../../../utils/Product/ProductStudio/productStudio.lookup.util";
import type { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import {
  VARIANT_ACTIVATION_RULES,
  VariantDetailResponse,
  type VariantOptionChoice,
  type VariantStockSync,
  type VariantStockSyncChoice,
  variantUpdateSchema,
} from "../../../../../../../utils/zod/product/manager.productDetail.zod";
import { requireManager } from "../../../../../../../utils/Auth/Auth.requireRole.util";
import { getPool } from "../../../../../../../lib/Database/main.db";
import { getCurrentDateTime } from "../../../../../../../utils/ValueFetcher/getDateTime.util";
import { generateULID } from "../../../../../../../utils/generateULID.util";
import { auditLog } from "../../../../../../../services/AuditLog.service";
import { ImageKitService } from "../../../../../../../services/Imagekit.service";
import { capitalizeFirst } from "../../../../../../../utils/Formator/capitalize.util";
import {
  disableOrphanedSyncedVariants,
  effectiveStockSql,
  hasStockSyncSql,
  loadEffectiveStocks,
  sourceContribution,
} from "../../../../../../../utils/Product/ProductStudio/productStudio.stock.util";
import {
  applyVariantRetirement,
  loadVariantImageFiles,
  planVariantDelete,
} from "../../../../../../../utils/Product/ProductStudio/productStudio.deletion.util";
import {
  commitCatalogueDeletion,
  deleteImageKitFilesFirst,
} from "../../../../../../../utils/Product/ProductStudio/productStudio.deletionContract.util";
import {
  excludeInheritedTagIds,
  loadProductTags,
  loadTagsByIds,
  loadVariantTags,
  pruneUnusedTags,
  removeDuplicateVariantTagMappings,
  replaceTagMappings,
  uniqueTagIds,
} from "../../../../../../../utils/Tags/tag.util";
import { invalidateProductVariantsCache } from "../../../../../../../utils/Product/productCache.util";

/* -------------------------------------------------------------------------- */
/*  Row types — must extend RowDataPacket for mysql2's generic query()        */
/* -------------------------------------------------------------------------- */

interface IdRow extends RowDataPacket {
  id: string;
}

interface VariantRow extends RowDataPacket {
  id: string;
  product_id: string;
  product_name: string;
  product_code: string;
  product_brief_description: string | null;
  product_description: string | null;
  product_processing_time: string | null;
  name: string | null;
  brief_description: string | null;
  description: string | null;
  processing_time: string | null;
  sku: string;
  price: number | string;
  compare_at_price: number | string | null;
  /** This variant's own shipping charge. */
  delivery_charges: number | string;
  /** The base product's charge, which the sync button copies. */
  product_delivery_charges: number | string | null;
  /** Effective count: the own stock, or the sum of the linked sources. */
  stock: number | string;
  /** The count kept on the row, used again once sync is removed. */
  own_stock: number | string;
  /** `1` when this variant draws its stock from other variants. */
  stock_synced: number | boolean;
  hide_stock: number | boolean;
  personalization_enabled: number | boolean;
  personalization_text_enabled: number | boolean;
  personalization_date_enabled: number | boolean;
  personalization_required: number | boolean;
  min_order_qty: number | string | null;
  max_order_qty: number | string | null;
  weight: number | string | null;
  length: number | string | null;
  width: number | string | null;
  height: number | string | null;
  dimension_unit: "cm" | "in" | null;
  status: "active" | "inactive";
  is_featured: number | boolean;
  main_showcase: number | boolean;
  orders_count: number | string;
  created_at: string;
  updated_at: string | null;
}

interface OptionValueRow extends RowDataPacket {
  option_name: string;
  value: string;
}

interface MediaRow extends RowDataPacket {
  id: string;
  file_id: string | null;
  url: string;
  alt_text: string | null;
  sort_order: number | string;
  created_at: string;
  source_image_id: string | null;
  owner_variant_name: string | null;
  owner_sku: string | null;
  linked_count: number | string;
}

interface OrderStatsRow extends RowDataPacket {
  orders: number | string;
  units_sold: number | string;
  revenue: number | string;
}

interface LineItemRow extends RowDataPacket {
  id: string;
  value: string;
  sort_order: number | string;
}

interface ProductDimensionsRow extends RowDataPacket {
  length: number | string | null;
  width: number | string | null;
  height: number | string | null;
  dimension_unit: "cm" | "in" | null;
}

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Loads one variant with its product context
 *
 * @async
 * @function loadVariant
 * @description Selects the variant joined to its product, scoped to both ids so a variant can
 *              never be read through the wrong product.
 *
 * @param {PoolConnection} conn - Open database connection
 * @param {string} productId - Resolved product id
 * @param {string} variantId - Resolved variant id
 *
 * @returns {Promise<VariantRow | undefined>} The joined row, or `undefined` when not found
 */
async function loadVariant(
  conn: PoolConnection,
  productId: string,
  variantId: string,
) {
  const [rows] = await conn.query<VariantRow[]>(
    `SELECT v.id, v.product_id,
            p.name AS product_name, p.code AS product_code,
            p.brief_description AS product_brief_description,
            p.description AS product_description,
            p.processing_time AS product_processing_time,
            p.delivery_charges AS product_delivery_charges,
            v.name, v.brief_description, v.description, v.processing_time, v.sku,
            v.price, v.compare_at_price, v.delivery_charges,
            ${effectiveStockSql("v")} AS stock,
            v.stock AS own_stock,
            ${hasStockSyncSql("v")} AS stock_synced,
            v.weight,
            v.hide_stock, v.min_order_qty, v.max_order_qty,
            v.personalization_enabled, v.personalization_text_enabled,
            v.personalization_date_enabled, v.personalization_required,
            v.length, v.width, v.height, v.dimension_unit,
            v.status, v.is_featured, v.main_showcase, v.orders_count,
            v.created_at, v.updated_at
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
      WHERE v.id = ? AND v.product_id = ?
      LIMIT 1`,
    [variantId, productId],
  );
  return rows[0];
}

interface StockSyncCandidateRow extends RowDataPacket {
  id: string;
  name: string | null;
  sku: string;
  stock: number | string;
  hide_stock: number | boolean;
  status: "active" | "inactive";
}

interface StockSyncValueRow extends RowDataPacket {
  variant_id: string;
  option_name: string;
  value: string;
}

interface StockSyncLinkRow extends RowDataPacket {
  variant_id: string;
  source_variant_id: string;
}

/**
 * Loads everything the stock-sync dialog needs in one round trip.
 *
 * @async
 * @function loadStockSync
 * @description Returns the current selection, the kept own count and every
 *              sibling variant of the product (self excluded) with its option
 *              labels. Each sibling carries `stockSynced`, so the dialog can
 *              disable a variant that already draws its stock from elsewhere.
 *              The total is computed with the same pure rule the SQL uses.
 *
 * @param {PoolConnection} conn - Open database connection
 * @param {string} productId - Resolved product id
 * @param {VariantRow} variant - The variant being edited
 *
 * @returns {Promise<VariantStockSync>} Sync state for the variant page
 */
async function loadStockSync(
  conn: PoolConnection,
  productId: string,
  variant: VariantRow,
): Promise<VariantStockSync> {
  const [candidateRows] = await conn.query<StockSyncCandidateRow[]>(
    `SELECT v.id, v.name, v.sku,
            ${effectiveStockSql("v")} AS stock,
            v.hide_stock, v.status
       FROM product_variants v
      WHERE v.product_id = ? AND v.id <> ?
      ORDER BY v.created_at ASC, v.id ASC`,
    [productId, variant.id],
  );

  const candidateIds = candidateRows.map((row) => row.id);
  const valuesByVariant = new Map<string, VariantOptionChoice[]>();
  if (candidateIds.length > 0) {
    const [valueRows] = await conn.query<StockSyncValueRow[]>(
      `SELECT vov.variant_id, po.name AS option_name, pov.value
         FROM variant_option_values vov
         JOIN product_option_values pov ON pov.id = vov.option_value_id
         JOIN product_options po ON po.id = pov.option_id
        WHERE vov.variant_id IN (?)
        ORDER BY po.created_at ASC, po.id ASC, pov.created_at ASC, pov.id ASC`,
      [candidateIds],
    );
    for (const row of valueRows) {
      const list = valuesByVariant.get(row.variant_id) ?? [];
      list.push({ option: row.option_name, value: row.value });
      valuesByVariant.set(row.variant_id, list);
    }
  }

  /* One query answers three questions: which siblings are synced, which
     sources this variant picked, and whether it feeds another variant. */
  const [linkRows] = await conn.query<StockSyncLinkRow[]>(
    `SELECT variant_id, source_variant_id
       FROM product_variant_stock_syncs
      WHERE variant_id IN (?) OR source_variant_id = ?`,
    [[variant.id, ...candidateIds], variant.id],
  );
  const syncedIds = new Set(linkRows.map((row) => row.variant_id));
  const sourceIds = linkRows
    .filter((row) => row.variant_id === variant.id)
    .map((row) => row.source_variant_id);
  const usedAsSource = linkRows.some(
    (row) => row.source_variant_id === variant.id,
  );

  const choices: VariantStockSyncChoice[] = candidateRows.map((row) => ({
    id: row.id,
    name: row.name ?? "",
    sku: row.sku,
    stock: Number(row.stock ?? 0),
    status: row.status,
    hideStock: Boolean(row.hide_stock),
    stockSynced: syncedIds.has(row.id),
    optionValues: valuesByVariant.get(row.id) ?? [],
  }));

  const byId = new Map(choices.map((choice) => [choice.id, choice]));
  const total = sourceIds.reduce((sum, sourceId) => {
    const source = byId.get(sourceId);
    return sum + (source ? sourceContribution(source) : 0);
  }, 0);

  return {
    synced: Boolean(variant.stock_synced),
    ownStock: Number(variant.own_stock ?? 0),
    total,
    usedAsSource,
    sourceIds,
    variants: choices,
  };
}

interface CountRow extends RowDataPacket {
  total: number | string;
}

/**
 * Rejects a source list that would break the flat sync graph.
 *
 * @async
 * @function validateStockSources
 * @description A source must be another variant of the same product, must be
 *              active (an inactive source contributes 0 through
 *              `availableUnits`, so linking to one would silently sell out the
 *              synced variant), must not itself be synced (that would build a
 *              chain, and a cycle), and a variant that already feeds another
 *              variant cannot start syncing its own stock. Returns the field
 *              errors for `invalidInput`.
 *
 * @param {PoolConnection} conn - Open database connection
 * @param {string} productId - Resolved product id
 * @param {string} variantId - The variant being edited
 * @param {string[]} sourceIds - Deduplicated source ids
 *
 * @returns {Promise<Record<string, string[]> | null>} Field errors or `null`
 */
async function validateStockSources(
  conn: PoolConnection,
  productId: string,
  variantId: string,
  sourceIds: string[],
): Promise<Record<string, string[]> | null> {
  if (sourceIds.includes(variantId)) {
    return { stockSourceIds: ["A variant cannot sync stock from itself"] };
  }

  const [rows] = await conn.query<IdRow[]>(
    `SELECT id FROM product_variants WHERE product_id = ? AND id IN (?)`,
    [productId, sourceIds],
  );
  if (rows.length !== sourceIds.length) {
    return {
      stockSourceIds: ["Every source must be a variant of this product"],
    };
  }

  /* An inactive source contributes 0, so a link to one would make the synced
     variant read as sold out with no visible cause. Refuse it at save time
     instead of letting the storefront silently drop the variant. */
  const [inactiveRows] = await conn.query<IdRow[]>(
    `SELECT id FROM product_variants
        WHERE product_id = ? AND id IN (?) AND status <> 'active'`,
    [productId, sourceIds],
  );
  if (inactiveRows.length > 0) {
    return {
      stockSourceIds: [
        "An inactive variant cannot be a stock source. Activate it first.",
      ],
    };
  }

  const [syncedRows] = await conn.query<IdRow[]>(
    `SELECT DISTINCT variant_id AS id
       FROM product_variant_stock_syncs
      WHERE variant_id IN (?)`,
    [sourceIds],
  );
  if (syncedRows.length > 0) {
    return {
      stockSourceIds: [
        "A variant that already syncs its own stock cannot be a source",
      ],
    };
  }

  const [usedRows] = await conn.query<CountRow[]>(
    `SELECT COUNT(*) AS total
       FROM product_variant_stock_syncs
      WHERE source_variant_id = ?`,
    [variantId],
  );
  if (Number(usedRows[0]?.total ?? 0) > 0) {
    return {
      stockSourceIds: [
        "This variant feeds another variant's stock, so it cannot sync itself",
      ],
    };
  }

  return null;
}

/**
 * Loads a variant's photos with link metadata
 *
 * @async
 * @function loadMedia
 * @description Selects `imagekit_files` rows for the variant in display order, resolving a link
 *              row to its source file id and to the variant that originally uploaded it.
 *
 * @param {PoolConnection} conn - Open database connection
 * @param {string} productId - Resolved product id (kept for symmetry with the other loaders)
 * @param {string} variantId - Resolved variant id
 *
 * @returns {Promise<VariantDetailResponse["media"]>} Media items with link metadata
 */
async function loadMedia(
  conn: PoolConnection,
  productId: string,
  variantId: string,
): Promise<VariantDetailResponse["media"]> {
  const [rows] = await conn.query<MediaRow[]>(
    `SELECT f.id,
              COALESCE(src.file_id, f.file_id) AS file_id,
              f.url,
              f.alt_text,
              f.sort_order,
              f.created_at,
              f.source_image_id,
              ov.name AS owner_variant_name,
              ov.sku  AS owner_sku,
              (SELECT COUNT(*) FROM imagekit_files l
                WHERE l.source_image_id = f.source_image_id) AS linked_count
       FROM imagekit_files f
       LEFT JOIN imagekit_files src ON src.id = f.source_image_id
       LEFT JOIN product_variants ov ON ov.id = src.entity_id
      WHERE f.file_purpose = 'product_variant_image'
        AND f.entity_type = 'product_variant'
        AND f.entity_id = ?
      ORDER BY f.sort_order ASC, f.created_at ASC, f.id ASC`,
    [variantId],
  );

  return rows.map((m) => ({
    id: m.id,
    url: m.url,
    fileId: m.file_id ?? "",
    altText: m.alt_text ?? "",
    sortOrder: Number(m.sort_order ?? 0),
    variantId,
    createdAt: m.created_at ?? null,
    isLinked: m.source_image_id !== null,
    sourceImageId: m.source_image_id,
    ownerVariantName: m.owner_variant_name,
    ownerSku: m.owner_sku,
    linkedVariantCount: Number(m.linked_count ?? 0),
  }));
}

interface VariantStatusRow extends RowDataPacket {
  status: "active" | "inactive";
}

/**
 * Variants can share photos through shallow links. Removing one variant's own
 * uploads delinks every variant that borrowed them, so a sibling can suddenly
 * be left with no photos at all — which the storefront cannot present. Those
 * emptied variants are disabled here, in the same transaction.
 *
 * Consumes `originalImageIds` (deleting the link rows) and returns the ids of
 * the variants that were hidden.
 */
async function unlinkAndHideEmptyVariants(
  conn: PoolConnection,
  originalImageIds: string[],
  excludedVariantId: string,
  managerId: string,
  now: string,
): Promise<string[]> {
  if (originalImageIds.length === 0) return [];

  /* Who is borrowing these photos right now? Collected before the links go. */
  const [linkedRows] = await conn.query<IdRow[]>(
    `SELECT DISTINCT entity_id AS id
       FROM imagekit_files
      WHERE source_image_id IN (?)
        AND entity_type = 'product_variant'
        AND file_purpose = 'product_variant_image'
        AND entity_id <> ?`,
    [originalImageIds, excludedVariantId],
  );

  await conn.query(`DELETE FROM imagekit_files WHERE source_image_id IN (?)`, [
    originalImageIds,
  ]);

  const hidden: string[] = [];
  for (const linked of linkedRows) {
    const [mediaRows] = await conn.query<OrderCountRow[]>(
      `SELECT COUNT(*) AS total
         FROM imagekit_files
        WHERE entity_type = 'product_variant'
          AND file_purpose = 'product_variant_image'
          AND entity_id = ?`,
      [linked.id],
    );
    if (Number(mediaRows[0]?.total ?? 0) > 0) continue;

    const [statusRows] = await conn.query<VariantStatusRow[]>(
      `SELECT status FROM product_variants WHERE id = ? LIMIT 1`,
      [linked.id],
    );
    if (!statusRows[0] || statusRows[0].status === "inactive") continue;

    await conn.query(
      `UPDATE product_variants
          SET status = 'inactive', updated_by = ?, updated_at = ?
        WHERE id = ?`,
      [managerId, now, linked.id],
    );
    hidden.push(linked.id);
  }

  return hidden;
}

/* -------------------------------------------------------------------------- */
/*  GET /api/manager/product-studio/[id]/variants/[variantId]                 */
/* -------------------------------------------------------------------------- */

/**
 * Returns one purchasable variant with its option values, photos, order stats and base copy.
 *
 * @async
 * @function GET
 * @description Resolves the product (id or code) then the variant (id or SKU) inside it, and
 *              returns the variant copy, price, stock, weight, badges, option-value pairs, media
 *              rows and order stats (cancelled and rejected orders excluded). `stock` is the effective
 *              count — the own number, or the sum of the variants it syncs from — and
 *              `stockSync` carries the current sources plus every sibling the dialog can tick.
 *              `baseProduct` carries the copy the sync buttons pull from.
 *
 * @param {NextRequest} _req - The incoming HTTP request (unused)
 * @param {Object} context - Next.js route context
 * @param {Promise<{ id: string, variantId: string }>} context.params - Route parameters
 *        (`(await context.params).id` and `.variantId`, both min 2 chars)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - variant: `id`, `productId`, `productName`, `productCode`, `name`, `briefDescription`,
 *              `description`, `processingTime`, `sku`, `price`, `compareAtPrice`,
 *              `deliveryCharges`, `stock`,
 *              `hideStock`, `minOrderQty`, `maxOrderQty`, `weight`, `status`, `isFeatured`,
 *              `mainShowcase`, `ordersCount`, `orderStats`, `createdAt`, `updatedAt`. `hideStock`
 *              is the "show as out of stock" toggle; `minOrderQty` and `maxOrderQty` are
 *              `null` when the manager left them empty
 *   - tags: `{ inherited, additional }` — the base product's tags and this variant's own tags,
 *           each `{ id, name, slug }` in name order
 *   - optionValues: `{ option, value }` pairs
 *   - stockSync: `synced`, `ownStock`, `total`, `usedAsSource`, `sourceIds` and `variants`
 *                (every sibling with `stockSynced` and its option labels)
 *   - media: media items with `isLinked`, `sourceImageId`, `ownerVariantName`, `ownerSku` and
 *            `linkedVariantCount`
 *   - baseProduct: `name`, `briefDescription`, `description`, `processingTime`, `dimensions`,
 *                  `features`, `careInstructions` and `tags`; `processingTime` is what the
 *                  variant form's sync button copies
 *
 * @throws {400} "Invalid product reference" or "Invalid variant reference"
 * @throws {401} Unauthorized - No session
 * @throws {403} Forbidden - Account not active, no role, or role below manager
 * @throws {404} "Product not found" or "Variant not found"
 * @throws {500} "Could not load the variant" - Database failure
 *
 * @description Workflow:
 *   1. Initialize the manager guard (session, active status, role rank)
 *   2. Await `context.params` and validate both references (min 2 chars)
 *   3. Initialize the database pool and take a connection
 *   4. Resolve the product id with `resolveProductId`, returning 404 when missing
 *   5. Resolve the variant id with `resolveVariantId`, returning 404 when missing
 *   6. Load the variant with `loadVariant`, returning 404 when missing
 *   7. Load the variant's option-value pairs ordered by option then value
 *   8. Load order stats across non-cancelled, non-rejected orders
 *   9. Load media with `loadMedia`
 *   10. Map the row into `VariantDetailResponse` and return 200
 *   11. Release the connection in `finally`
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; variantId: string }> },
) {
  const guard = await requireManager({
    label: "GET /api/manager/product-studio/[id]/variants/[variantId]",
  });
  if (!guard.ok) return guard.response;

  const { id: productRef, variantId: variantRef } = await params;
  if (!productRef || productRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid product reference" },
      { status: 400 },
    );
  }
  if (!variantRef || variantRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid variant reference" },
      { status: 400 },
    );
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const productId = await resolveProductId(conn, productRef);
    if (!productId) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }
    const variantId = await resolveVariantId(conn, productId, variantRef);
    if (!variantId) {
      return NextResponse.json({ error: "Variant not found" }, { status: 404 });
    }

    const variant = await loadVariant(conn, productId, variantId);
    if (!variant) {
      return NextResponse.json({ error: "Variant not found" }, { status: 404 });
    }

    const [optionValueRows] = await conn.query<OptionValueRow[]>(
      `SELECT po.name AS option_name,
            pov.value
       FROM variant_option_values vov
       JOIN product_option_values pov ON pov.id = vov.option_value_id
       JOIN product_options po ON po.id = pov.option_id
      WHERE vov.variant_id = ?
      ORDER BY po.created_at ASC, po.id ASC, pov.created_at ASC, pov.id ASC`,
      [variantId],
    );

    const [orderStatsRows] = await conn.query<OrderStatsRow[]>(
      `SELECT COUNT(DISTINCT oi.order_id)   AS orders,
              COALESCE(SUM(oi.quantity), 0) AS units_sold,
              COALESCE(SUM(oi.total), 0)    AS revenue
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
        WHERE oi.variant_id = ?
          AND o.order_status NOT IN ('cancelled', 'rejected')`,
      [variantId],
    );

    const media = await loadMedia(conn, productId, variantId);
    const orderStats = orderStatsRows[0];

    const [featureRows] = await conn.query<LineItemRow[]>(
      `SELECT id, feature AS value, sort_order
         FROM product_variant_features
        WHERE variant_id = ?
        ORDER BY sort_order ASC, created_at ASC`,
      [variantId],
    );
    const [careRows] = await conn.query<LineItemRow[]>(
      `SELECT id, instruction AS value, sort_order
         FROM product_variant_care_instructions
        WHERE variant_id = ?
        ORDER BY sort_order ASC, created_at ASC`,
      [variantId],
    );
    const [baseFeatureRows] = await conn.query<LineItemRow[]>(
      `SELECT id, feature AS value, sort_order
         FROM product_features
        WHERE product_id = ?
        ORDER BY sort_order ASC, created_at ASC`,
      [productId],
    );
    const [baseCareRows] = await conn.query<LineItemRow[]>(
      `SELECT id, instruction AS value, sort_order
         FROM product_care_instructions
        WHERE product_id = ?
        ORDER BY sort_order ASC, created_at ASC`,
      [productId],
    );
    const [baseDimensionRows] = await conn.query<ProductDimensionsRow[]>(
      `SELECT length, width, height, dimension_unit
         FROM products WHERE id = ? LIMIT 1`,
      [productId],
    );
    const baseDimensions = baseDimensionRows[0];

    /* Inherited tags come from the base product; additional tags are this
       variant's own mappings. They are never merged in the database. */
    const inheritedTags = await loadProductTags(conn, productId);
    const inheritedTagIds = new Set(inheritedTags.map((tag) => tag.id));
    const additionalTags = (await loadVariantTags(conn, variantId)).filter(
      (tag) => !inheritedTagIds.has(tag.id),
    );

    const payload: VariantDetailResponse = {
      ok: true,
      variant: {
        id: variant.id,
        productId: variant.product_id,
        productName: variant.product_name,
        productCode: variant.product_code,
        name: variant.name ?? "",
        briefDescription: variant.brief_description ?? "",
        description: variant.description ?? "",
        sku: variant.sku,
        price: Number(variant.price),
        compareAtPrice:
          variant.compare_at_price === null
            ? null
            : Number(variant.compare_at_price),
        deliveryCharges: Number(variant.delivery_charges ?? 0),
        stock: Number(variant.stock ?? 0),
        hideStock: Boolean(variant.hide_stock),
        personalizationEnabled: Boolean(variant.personalization_enabled),
        personalizationTextEnabled: Boolean(
          variant.personalization_text_enabled,
        ),
        personalizationDateEnabled: Boolean(
          variant.personalization_date_enabled,
        ),
        personalizationRequired: Boolean(variant.personalization_required),
        processingTime: variant.processing_time ?? "",
        minOrderQty:
          variant.min_order_qty === null ? null : Number(variant.min_order_qty),
        maxOrderQty:
          variant.max_order_qty === null ? null : Number(variant.max_order_qty),
        weight: variant.weight === null ? null : Number(variant.weight),
        dimensions: {
          length: variant.length === null ? null : Number(variant.length),
          width: variant.width === null ? null : Number(variant.width),
          height: variant.height === null ? null : Number(variant.height),
          dimensionUnit: variant.dimension_unit ?? null,
        },
        status: variant.status,
        isFeatured: Boolean(variant.is_featured),
        mainShowcase: Boolean(variant.main_showcase),
        ordersCount: Number(variant.orders_count ?? 0),
        orderStats: {
          orders: Number(orderStats?.orders ?? 0),
          unitsSold: Number(orderStats?.units_sold ?? 0),
          revenue: Number(orderStats?.revenue ?? 0),
        },
        createdAt: variant.created_at,
        updatedAt: variant.updated_at,
      },
      tags: {
        inherited: inheritedTags,
        additional: additionalTags,
      },
      optionValues: optionValueRows.map((row) => ({
        option: row.option_name,
        value: row.value,
      })),
      stockSync: await loadStockSync(conn, productId, variant),
      media,
      features: featureRows.map((row) => ({
        id: row.id,
        value: row.value,
        sortOrder: Number(row.sort_order ?? 0),
      })),
      careInstructions: careRows.map((row) => ({
        id: row.id,
        value: row.value,
        sortOrder: Number(row.sort_order ?? 0),
      })),
      baseProduct: {
        name: variant.product_name,
        briefDescription: variant.product_brief_description ?? "",
        description: variant.product_description ?? "",
        processingTime: variant.product_processing_time ?? "",
        deliveryCharges: Number(variant.product_delivery_charges ?? 0),
        dimensions: {
          length:
            baseDimensions?.length === null ||
            baseDimensions?.length === undefined
              ? null
              : Number(baseDimensions.length),
          width:
            baseDimensions?.width === null ||
            baseDimensions?.width === undefined
              ? null
              : Number(baseDimensions.width),
          height:
            baseDimensions?.height === null ||
            baseDimensions?.height === undefined
              ? null
              : Number(baseDimensions.height),
          dimensionUnit: baseDimensions?.dimension_unit ?? null,
        },
        features: baseFeatureRows.map((row) => row.value),
        careInstructions: baseCareRows.map((row) => row.value),
        tags: inheritedTags,
      },
    };

    return NextResponse.json(payload);
  } catch (err) {
    console.error("[PRODUCT STUDIO - VARIANT - GET]", err);
    return NextResponse.json(
      { error: "Could not load the variant" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}

/* -------------------------------------------------------------------------- */
/*  PUT /api/manager/product-studio/[id]/variants/[variantId]                 */
/*  Edit the purchasable variant — price, stock, visibility, order limits.    */
/* -------------------------------------------------------------------------- */

/**
 * Edits a purchasable variant: copy, price, stock, visibility, order limits, weight, status and
 * badges.
 *
 * @async
 * @function PUT
 * @description Validates with `variantUpdateSchema`, including the rule that `maxOrderQty` (when
 *              both limits are set) is never below `minOrderQty`. `hideStock` only flags the
 *              variant as out of stock for the storefront — `stock` is written as sent, so the
 *              real count survives. `stockSourceIds` is a full replacement of the variants this
 *              one draws its stock from: `[]` stops syncing, omission leaves the links alone,
 *              and while a list is set the submitted `stock` is ignored so the own count stays
 *              as the fallback. Sources must be other variants of the product, must not be
 *              synced themselves, and must not feed another variant — the graph stays flat, so
 *              no chain or cycle can be built. `processingTime` is stored per variant. Activating an
 *              inactive variant is gated on
 *              `VARIANT_ACTIVATION_RULES` (name ≥ 3, short description ≥ 10, description ≥ 20
 *              characters) and on at least one photo, uploaded or linked. Disabling is refused
 *              with 409 once the variant appears in `order_items`; otherwise its ImageKit files
 *              are deleted first, borrowers of those files are unlinked, empty sibling variants
 *              are disabled, and the variant's own media rows are removed in the transaction.
 *              After the commit, every cached public variant page of the product in Redis is
 *              invalidated, covering this variant and any auto-disabled siblings (best effort).
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ id: string, variantId: string }>} context.params - Route parameters
 *        (`(await context.params).id` and `.variantId`, both min 2 chars)
 *
 * @body {string} [name] - Variant name (max 255 chars, default: "")
 * @body {string} [briefDescription] - Short description (max 500 chars, default: "")
 * @body {string} [description] - Description (max 20000 chars, default: "")
 * @body {number} price - Price, 0-10000000
 * @body {number|null} [compareAtPrice] - Compare-at price, 0-10000000
 * @body {number} deliveryCharges - This variant's own delivery charge, 0-100000
 * @body {number} stock - Own stock, integer 0-100000 (kept even when `hideStock` is on, and
 *                       ignored while `stockSourceIds` is non-empty)
 * @body {string[]} [stockSourceIds] - Full replacement of the source variants (max 50);
 *                                     `[]` stops syncing and restores `stock`
 * @body {boolean} [hideStock] - Show the variant as out of stock without touching `stock`
 * @body {string} [processingTime] - This variant's own processing time (max 100 chars)
 * @body {number|null} [minOrderQty] - Smallest order, 1-100; empty means 1
 * @body {number|null} [maxOrderQty] - Largest order, 1-100; empty means no limit
 * @body {number|null} [weight] - Weight, 0-100000
 * @body {string} [status] - `active` or `inactive` (default: "active")
 * @body {boolean} [isFeatured] - Featured flag (default: false); featuring one variant clears
 *                                the flag on its siblings, so a product has at most one
 * @body {boolean} [mainShowcase] - Main showcase flag (default: false)
 * @body {string[]} [tagIds] - Full replacement of the variant's own additional tags (max 15,
 *                            10-40 chars each; inherited base tags are dropped before writing)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - message: "Variant updated" or "Variant disabled"
 *   - variant: `id`, `price`, `stock` (effective), `stockSynced`, `hideStock`, `status`
 *   - removedImages: how many media rows were deleted while disabling
 *   - autoDisabledVariantIds: sibling variants left without photos and hidden
 *
 * @throws {400} Schema errors, or the activation gate failing (with `details` per field)
 * @throws {401} Unauthorized - No session, role too low, or session without a user id
 * @throws {403} Forbidden - Account not active or no role assigned
 * @throws {404} "Product not found" or "Variant not found"
 * @throws {409} Disabling is refused while the variant appears in order items
 * @throws {500} "Could not update the variant" - Database failure
 * @throws {502} ImageKit could not delete the variant's files, so nothing was changed
 *
 * @description Workflow:
 *   1. Initialize the manager guard and read the manager id, returning 401 when missing
 *   2. Await `context.params` and validate both references (min 2 chars)
 *   3. Parse the JSON body and validate it with `variantUpdateSchema` (including
 *      `maxOrderQty >= minOrderQty` when both are set)
 *   4. Initialize the database pool and take a connection
 *   5. Resolve the product id and the variant id, returning 404 when either is missing
 *   6. Load the variant with `loadVariant`, returning 404 when missing
 *   7. Validate `stockSourceIds` when present: dedupe, reject self, foreign variants,
 *      already-synced sources and a variant that feeds another one
 *   8. Detect activation (inactive → active) and disabling (active → inactive)
 *   9. On activation: collect the copy-length problems from `VARIANT_ACTIVATION_RULES`
 *   10. On activation: require at least one media row, uploaded or linked
 *   11. On activation: return 400 with the first problem and the full `details` map
 *   12. On disabling: count `order_items` for the variant and return 409 when non-zero
 *   13. On disabling: load its original (non-link) image rows and delete each ImageKit file,
 *       returning 502 if any deletion fails
 *   14. Begin a transaction
 *   15. On disabling: unlink and hide emptied sibling variants, count and delete the media rows
 *   16. When featuring: clear `is_featured` on the product's other variants
 *   17. Update `product_variants` (copy, price, compare-at, stock, `hide_stock`,
 *       `processing_time`, `min_order_qty`, `max_order_qty`, weight, status, badges,
 *       `updated_by`, `updated_at`); a synced variant keeps its own stock
 *   18. Replace the sync links when `stockSourceIds` was sent
 *   19. Touch `products.updated_by` and `updated_at`, then commit (rollback on error)
 *   20. Invalidate every cached public variant page of the product in Redis with
 *       `invalidateProductVariantsCache(productId, [variantId, ...autoDisabledVariantIds])`
 *   21. Resolve the effective stock, best-effort prune unused tags, and write the
 *       UPDATE / VARIANT audit entry with price, stock, sync sources, hidden flag, order
 *       limits, status and media effects
 *   22. Return 200 response with the new price, effective stock, `stockSynced`, `hideStock`,
 *       status and media effects
 *   23. Map `ER_DUP_ENTRY` to a field error; otherwise return 500
 *   24. Release the connection in `finally`
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; variantId: string }> },
) {
  const guard = await requireManager({
    label: "PUT /api/manager/product-studio/[id]/variants/[variantId]",
  });
  if (!guard.ok) return guard.response;

  const managerId = guard.session.user.id;
  if (!managerId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: productRef, variantId: variantRef } = await params;
  if (!productRef || productRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid product reference" },
      { status: 400 },
    );
  }
  if (!variantRef || variantRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid variant reference" },
      { status: 400 },
    );
  }

  const json = await req.json().catch(() => null);
  const parsed = variantUpdateSchema.safeParse(json);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }
  const data = parsed.data;

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const productId = await resolveProductId(conn, productRef);
    if (!productId) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }
    const variantId = await resolveVariantId(conn, productId, variantRef);
    if (!variantId) {
      return NextResponse.json({ error: "Variant not found" }, { status: 404 });
    }

    const variant = await loadVariant(conn, productId, variantId);
    if (!variant) {
      return NextResponse.json({ error: "Variant not found" }, { status: 404 });
    }

    /* Variant-specific tags are a full replacement of this variant's own
       mappings; inherited base tags are never written here. */
    let tagIds: string[] | null = null;
    if (data.tagIds) {
      const inheritedTags = await loadProductTags(conn, productId);
      const inheritedTagIds = new Set(inheritedTags.map((tag) => tag.id));
      tagIds = excludeInheritedTagIds(
        uniqueTagIds(data.tagIds),
        inheritedTagIds,
      );
      if (tagIds.length > 0) {
        const tags = await loadTagsByIds(conn, tagIds);
        if (tags.size !== tagIds.length) {
          return invalidInput({
            tagIds: ["One or more tags no longer exist"],
          });
        }
      }
    }

    /* Stock sources: `undefined` leaves the links alone, `[]` stops syncing.
       A non-empty list is checked against the flat-graph rules before anything
       is written, so a failed save changes nothing. */
    let nextSourceIds: string[] | null = null;
    if (data.stockSourceIds !== undefined) {
      nextSourceIds = [...new Set(data.stockSourceIds)];
      if (nextSourceIds.length > 0) {
        const problems = await validateStockSources(
          conn,
          productId,
          variantId,
          nextSourceIds,
        );
        if (problems) return invalidInput(problems);
      }
    }
    const stockSyncedNext =
      nextSourceIds !== null
        ? nextSourceIds.length > 0
        : Boolean(variant.stock_synced);

    const now = getCurrentDateTime();
    const activating =
      variant.status === "inactive" && data.status === "active";
    const disabling = variant.status === "active" && data.status === "inactive";

    /* ---- activation gate: only a presentable variant may go live ---- */
    if (activating) {
      const problems: Record<string, string[]> = {};

      if (data.name.trim().length < VARIANT_ACTIVATION_RULES.name) {
        problems.name = [
          `Name must be at least ${VARIANT_ACTIVATION_RULES.name} characters long`,
        ];
      }
      if (
        data.briefDescription.trim().length <
        VARIANT_ACTIVATION_RULES.briefDescription
      ) {
        problems.briefDescription = [
          `Short description must be at least ${VARIANT_ACTIVATION_RULES.briefDescription} characters long`,
        ];
      }
      if (
        data.description.trim().length < VARIANT_ACTIVATION_RULES.description
      ) {
        problems.description = [
          `Description must be at least ${VARIANT_ACTIVATION_RULES.description} characters long`,
        ];
      }

      const [mediaRows] = await conn.query<OrderCountRow[]>(
        `SELECT COUNT(*) AS total
           FROM imagekit_files
          WHERE file_purpose = 'product_variant_image'
            AND entity_type = 'product_variant'
            AND entity_id = ?`,
        [variantId],
      );
      if (Number(mediaRows[0]?.total ?? 0) === 0) {
        problems.media = [
          "Add at least one photo — an upload or a linked photo — before activating",
        ];
      }

      const firstProblem = Object.values(problems)[0]?.[0];
      if (firstProblem) {
        return NextResponse.json(
          { error: firstProblem, details: problems },
          { status: 400 },
        );
      }
    }

    /* ---- disabling frees the photos, and is refused once the variant sold ---- */
    let ownedFiles: OwnedFileRow[] = [];
    let removedImages = 0;
    let autoDisabledVariantIds: string[] = [];

    if (disabling) {
      const [orderRows] = await conn.query<OrderCountRow[]>(
        `SELECT COUNT(*) AS total FROM order_items WHERE variant_id = ?`,
        [variantId],
      );
      const orderCount = Number(orderRows[0]?.total ?? 0);
      if (orderCount > 0) {
        return NextResponse.json(
          {
            error: `This variant appears in ${orderCount} order${orderCount === 1 ? "" : "s"} and cannot be disabled.`,
          },
          { status: 409 },
        );
      }

      const [fileRows] = await conn.query<OwnedFileRow[]>(
        `SELECT id, file_id
           FROM imagekit_files
          WHERE entity_type = 'product_variant'
            AND file_purpose = 'product_variant_image'
            AND entity_id = ?
            AND source_image_id IS NULL`,
        [variantId],
      );
      ownedFiles = fileRows;

      /* ImageKit first — a failed delete must never leave an orphan object
         behind. A 404 counts as success (the file was already gone). */
      for (const file of ownedFiles) {
        if (!file.file_id) continue;
        const removed = await ImageKitService.deleteFileStrict(file.file_id, {
          userId: managerId,
          entityType: "IMAGEKIT_FILE",
          entityId: file.id,
          metadata: {
            scope: "variant-disable",
            productId,
            variantId,
            fileId: file.file_id,
          },
        });
        if (!removed) {
          return NextResponse.json(
            {
              error:
                "Could not delete this variant's image files from ImageKit. Nothing was changed — try again.",
            },
            { status: 502 },
          );
        }
      }
    }

    await conn.beginTransaction();
    try {
      if (disabling) {
        const originalImageIds = ownedFiles.map((file) => file.id);
        autoDisabledVariantIds = await unlinkAndHideEmptyVariants(
          conn,
          originalImageIds,
          variantId,
          managerId,
          now,
        );

        const [mediaCountRows] = await conn.query<OrderCountRow[]>(
          `SELECT COUNT(*) AS total
             FROM imagekit_files
            WHERE entity_type = 'product_variant'
              AND file_purpose = 'product_variant_image'
              AND entity_id = ?`,
          [variantId],
        );
        removedImages = Number(mediaCountRows[0]?.total ?? 0);

        await conn.query(
          `DELETE FROM imagekit_files
            WHERE entity_type = 'product_variant'
              AND file_purpose = 'product_variant_image'
              AND entity_id = ?`,
          [variantId],
        );

        /* This variant no longer sells, so any variant that synced its stock
           from it alone would read as sold out while still looking active.
           Disable those too. Links are kept: re-enabling this variant leaves
           the dependants free to be switched back on with their sync list
           intact. A dependant with another active source is left alone. */
        const stockDependants = await disableOrphanedSyncedVariants(
          conn,
          [variantId],
          managerId,
          now,
        );
        autoDisabledVariantIds = [
          ...new Set([...autoDisabledVariantIds, ...stockDependants]),
        ];
      }

      /* Only one variant per product can be featured. Featuring this one clears
         the flag on its siblings, so the collection card and the variant the
         product page opens can never disagree. */
      if (data.isFeatured) {
        await conn.query(
          `UPDATE product_variants
              SET is_featured = 0, updated_by = ?, updated_at = ?
            WHERE product_id = ? AND id <> ? AND is_featured = 1`,
          [managerId, now, productId, variantId],
        );
      }

      await conn.query(
        `UPDATE product_variants
            SET name = ?,
                brief_description = ?,
                description = ?,
                price = ?,
                compare_at_price = ?,
                delivery_charges = ?,
                stock = ?,
                hide_stock = ?,
                personalization_enabled = ?,
                personalization_text_enabled = ?,
                personalization_date_enabled = ?,
                personalization_required = ?,
                processing_time = ?,
                min_order_qty = ?,
                max_order_qty = ?,
                weight = ?,
                length = ?,
                width = ?,
                height = ?,
                dimension_unit = ?,
                status = ?,
                is_featured = ?,
                main_showcase = ?,
                updated_by = ?,
                updated_at = ?
          WHERE id = ? AND product_id = ?`,
        [
          data.name || null,
          data.briefDescription || null,
          data.description || null,
          data.price,
          data.compareAtPrice ?? null,
          data.deliveryCharges,
          /* While synced the own count is the fallback, so a save from the
             variant form can never overwrite it with the derived total. */
          stockSyncedNext ? Number(variant.own_stock ?? 0) : data.stock,
          data.hideStock ? 1 : 0,
          data.personalizationEnabled ? 1 : 0,
          data.personalizationEnabled && data.personalizationTextEnabled ? 1 : 0,
          data.personalizationEnabled && data.personalizationDateEnabled ? 1 : 0,
          data.personalizationEnabled && data.personalizationRequired ? 1 : 0,
          data.processingTime || null,
          data.minOrderQty ?? null,
          data.maxOrderQty ?? null,
          data.weight ?? null,
          data.length,
          data.width,
          data.height,
          data.dimensionUnit,
          data.status,
          data.isFeatured ? 1 : 0,
          data.mainShowcase ? 1 : 0,
          managerId,
          now,
          variantId,
          productId,
        ],
      );

      /* Full replacement of the source list. Doing it after the variant row
         exists keeps the foreign keys happy for a brand-new row, and the
         delete-then-insert is safe inside the transaction. */
      if (nextSourceIds !== null) {
        await conn.query(
          `DELETE FROM product_variant_stock_syncs WHERE variant_id = ?`,
          [variantId],
        );
        if (nextSourceIds.length > 0) {
          await conn.query(
            `INSERT INTO product_variant_stock_syncs
               (variant_id, source_variant_id, created_at)
             VALUES ?`,
            [nextSourceIds.map((sourceId) => [variantId, sourceId, now])],
          );
        }
      }

      if (data.features) {
        await conn.query(
          `DELETE FROM product_variant_features WHERE variant_id = ?`,
          [variantId],
        );
        if (data.features.length > 0) {
          await conn.query(
            `INSERT INTO product_variant_features
               (id, variant_id, feature, sort_order, created_by, created_at)
             VALUES ?`,
            [
              data.features.map((feature, index) => [
                generateULID("vfeat"),
                variantId,
                capitalizeFirst(feature),
                index,
                managerId,
                now,
              ]),
            ],
          );
        }
      }

      if (data.careInstructions) {
        await conn.query(
          `DELETE FROM product_variant_care_instructions WHERE variant_id = ?`,
          [variantId],
        );
        if (data.careInstructions.length > 0) {
          await conn.query(
            `INSERT INTO product_variant_care_instructions
               (id, variant_id, instruction, sort_order, created_by, created_at)
             VALUES ?`,
            [
              data.careInstructions.map((instruction, index) => [
                generateULID("vcare"),
                variantId,
                capitalizeFirst(instruction),
                index,
                managerId,
                now,
              ]),
            ],
          );
        }
      }

      if (tagIds) {
        await replaceTagMappings(
          conn,
          "product_variant_tag_mappings",
          "variant_id",
          variantId,
          tagIds,
          now,
        );
      }

      await removeDuplicateVariantTagMappings(conn, productId);

      await conn.query(
        `UPDATE products SET updated_by = ?, updated_at = ? WHERE id = ?`,
        [managerId, now, productId],
      );

      await conn.commit();
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    }

    /* Any cached variant page of this product is stale now: the edited variant
       itself, featured/stock-sync siblings and the shared variant skeleton. */
    await invalidateProductVariantsCache(productId, [
      variantId,
      ...autoDisabledVariantIds,
    ]);

    /* The saved variant's effective count, after the links were replaced. */
    const effectiveStock =
      (await loadEffectiveStocks(conn, [variantId])).get(variantId) ??
      data.stock;

    if (tagIds) {
      await pruneUnusedTags(pool).catch(() => {});
    }

    try {
      await auditLog.log(pool, {
        userId: managerId,
        action: "UPDATE",
        entityType: "VARIANT",
        entityId: variantId,
        description: `Variant updated. [id=${variantId}, sku=${variant.sku}, price=${data.price}, stock=${effectiveStock}, hidden=${data.hideStock ? 1 : 0}, minOrder=${data.minOrderQty ?? 1}, maxOrder=${data.maxOrderQty ?? "none"}, status=${data.status}${nextSourceIds !== null ? `, stockSync=${nextSourceIds.join("|") || "none"}` : ""}${disabling ? `, removedImages=${removedImages}` : ""}${autoDisabledVariantIds.length > 0 ? `, autoDisabled=${autoDisabledVariantIds.join("|")}` : ""}]`,
      });
    } catch {
      /* audit must never break the response */
    }

    return NextResponse.json({
      ok: true,
      message: disabling ? "Variant disabled" : "Variant updated",
      variant: {
        id: variantId,
        price: data.price,
        stock: effectiveStock,
        stockSynced: stockSyncedNext,
        hideStock: data.hideStock,
        status: data.status,
      },
      removedImages,
      autoDisabledVariantIds,
    });
  } catch (err) {
    if (isDuplicateEntry(err)) {
      return invalidInput({
        name: ["Another variant already uses this detail"],
      });
    }
    console.error("[PRODUCT STUDIO - VARIANT - PUT]", err);
    return NextResponse.json(
      { error: "Could not update the variant" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}
/* -------------------------------------------------------------------------- */
/*  DELETE /api/manager/product-studio/[id]/variants/[variantId]              */
/*  Removes a variant, its images and every link other variants made to them. */
/*  Refused only while a linked order is still in progress.                    */
/* -------------------------------------------------------------------------- */

interface OrderCountRow extends RowDataPacket {
  total: number | string;
}

interface OwnedFileRow extends RowDataPacket {
  id: string;
  file_id: string | null;
}

/**
 * Deletes a variant together with its images and every link other variants made to them.
 *
 * @async
 * @function DELETE
 * @description Refuses with 409 only while an order linked to the variant is not
 *              `delivered`, `cancelled`, or `rejected`; finished order history is preserved by clearing
 *              `order_items.variant_id` before the row is deleted. Owned ImageKit files are
 *              deleted before any database work, so a failed deletion leaves nothing orphaned
 *              and returns 502. Inside a transaction it unlinks and hides sibling variants left
 *              without photos, deletes the variant's media rows, deletes the variant row and
 *              touches the product. After the commit, every cached public variant page of the
 *              product in Redis is invalidated, including the deleted variant and any
 *              auto-disabled siblings (best effort).
 *
 * @param {NextRequest} _req - The incoming HTTP request (unused)
 * @param {Object} context - Next.js route context
 * @param {Promise<{ id: string, variantId: string }>} context.params - Route parameters
 *        (`(await context.params).id` and `.variantId`, both min 2 chars)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - message: "Variant deleted"
 *   - deletedId: the removed variant id
 *   - deletedImages: number of owned image rows deleted
 *   - removedLinkedImages: shallow links removed from surviving variants
 *   - removedCartItems / removedWishlistSaves: saved rows dropped with it
 *   - preservedOrderItems: order lines kept with `variant_id` cleared
 *   - autoDisabledVariantIds: sibling variants left without photos and hidden
 *
 * @throws {400} "Invalid product reference" or "Invalid variant reference"
 * @throws {401} Unauthorized - No session, role too low, or session without a user id
 * @throws {403} Forbidden - Account not active or no role assigned
 * @throws {404} "Product not found" or "Variant not found"
 * @throws {409} A linked order is still in progress, so the variant cannot be deleted
 * @throws {500} "Could not delete the variant" - Database failure
 * @throws {502} ImageKit could not delete the variant's files, so nothing was removed
 *
 * @description Workflow:
 *   1. Initialize the manager guard and read the manager id, returning 401 when missing
 *   2. Await `context.params` and validate both references (min 2 chars)
 *   3. Initialize the database pool and take a connection
 *   4. Resolve the product id and the variant id, returning 404 when either is missing
 *   5. Build the deletion impact and return 409 when an active order blocks it
 *   6. Load the variant's original (non-link) image rows
 *   7. Delete each ImageKit file first, returning 502 if any deletion fails
 *   8. Begin a transaction
 *   9. Clear `order_items.variant_id`, drop cart/wishlist rows, and delete the variant's
 *      media, links, tag/feature/care rows and the variant itself
 *   10. Unlink and hide sibling variants that the deleted photos left empty
 *   11. Touch `products.updated_by` and `updated_at`, then commit (rollback on error)
 *   12. Invalidate every cached public variant page of the product in Redis with
 *       `invalidateProductVariantsCache(productId, [variantId, ...autoDisabledVariantIds])`
 *   13. Best-effort delete the variant's empty ImageKit folder
 *   14. Write a DELETE / VARIANT audit entry with the SKU and image count, swallowing audit errors
 *   15. Return 200 response with the deleted id, counters and auto-disabled variants
 *   16. Release the connection in `finally`
 */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; variantId: string }> },
) {
  const guard = await requireManager({
    label: "DELETE /api/manager/product-studio/[id]/variants/[variantId]",
  });
  if (!guard.ok) return guard.response;

  const managerId = guard.session.user.id;
  if (!managerId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: productRef, variantId: variantRef } = await params;
  if (!productRef || productRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid product reference" },
      { status: 400 },
    );
  }
  if (!variantRef || variantRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid variant reference" },
      { status: 400 },
    );
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const productId = await resolveProductId(conn, productRef);
    if (!productId) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }
    const variantId = await resolveVariantId(conn, productId, variantRef);
    if (!variantId) {
      return NextResponse.json({ error: "Variant not found" }, { status: 404 });
    }

    const impact = await planVariantDelete(conn, productId, variantId);
    if (!impact) {
      return NextResponse.json({ error: "Variant not found" }, { status: 404 });
    }

    if (impact.blocked) {
      return NextResponse.json(
        {
          error: impact.blockedReason ?? "This variant cannot be deleted yet.",
          code: "VARIANT_HAS_ACTIVE_ORDERS",
          impact,
        },
        { status: 409 },
      );
    }

    const variant = impact.variants[0];
    const fileRows = await loadVariantImageFiles(conn, [variantId]);

    /* ImageKit first. If any file cannot be deleted, abort before touching
       the database — a failed variant delete must never leave an orphan file
       behind. A 404 counts as success (the file was already gone). */
    const images = await deleteImageKitFilesFirst(pool, fileRows, {
      productId,
      managerId,
      scope: "variant-delete",
    });
    if (images.failedFileIds.length > 0) {
      return NextResponse.json(
        {
          error:
            "Could not delete this variant's image files from ImageKit. Nothing was removed — try again.",
          failedFiles: images.failedFileIds.length,
        },
        { status: 502 },
      );
    }

    const now = getCurrentDateTime();
    let autoDisabledVariantIds: string[] = [];

    await commitCatalogueDeletion(
      conn,
      pool,
      images.deletedFileIds,
      { productId, managerId, scope: "variant-delete" },
      async () => {
        const retired = await applyVariantRetirement(conn, {
          productId,
          deleteIds: [variantId],
          disableIds: [],
          autoDisableVariantIds: impact.autoDisableVariantIds,
          managerId,
          now,
        });
        autoDisabledVariantIds = retired.autoDisabledVariantIds;

        await conn.query(
          `UPDATE products SET updated_by = ?, updated_at = ? WHERE id = ?`,
          [managerId, now, productId],
        );
      },
    );

    /* Drop the deleted variant's cache and every sibling page whose variant
       skeleton referenced it. */
    await invalidateProductVariantsCache(productId, [
      variantId,
      ...autoDisabledVariantIds,
    ]);

    /* Folder cleanup is best-effort: every file is already gone and an empty
       folder must never turn a successful variant delete into an error. */
    await ImageKitService.deleteFolderPath(
      ImageKitService.envFolder("products", productId, "variants", variantId),
    ).catch(() => {});

    try {
      await auditLog.log(pool, {
        userId: managerId,
        action: "DELETE",
        entityType: "VARIANT",
        entityId: variantId,
        description: `Variant deleted. [id=${variantId}, sku=${variant.sku}, productId=${productId}, images=${impact.totals.imagesDeleted}, cartItems=${impact.totals.cartItems}, wishlistSaves=${impact.totals.wishlistSaves}, ordersKept=${impact.totals.orderItemsKept}${autoDisabledVariantIds.length > 0 ? `, autoDisabled=${autoDisabledVariantIds.join("|")}` : ""}]`,
      });
    } catch {
      /* audit must never break the response */
    }

    return NextResponse.json({
      ok: true,
      message: "Variant deleted",
      deletedId: variantId,
      deletedImages: impact.totals.imagesDeleted,
      removedLinkedImages: impact.totals.linkedImages,
      removedCartItems: impact.totals.cartItems,
      removedWishlistSaves: impact.totals.wishlistSaves,
      preservedOrderItems: impact.totals.orderItemsKept,
      autoDisabledVariantIds,
    });
  } catch (err) {
    console.error("[PRODUCT STUDIO - VARIANT - DELETE]", err);
    return NextResponse.json(
      { error: "Could not delete the variant" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}
