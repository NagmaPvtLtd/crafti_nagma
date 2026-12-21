import { NextRequest, NextResponse } from "next/server";
import {
  invalidInput,
  isDuplicateEntry,
} from "../../../../../utils/Api/apiResponse.util";
import type { RowDataPacket } from "mysql2";
import { auditLog } from "../../../../../services/AuditLog.service";
import { ImageKitService } from "../../../../../services/Imagekit.service";
import { generateULID } from "../../../../../utils/generateULID.util";
import { getCurrentDateTime } from "../../../../../utils/ValueFetcher/getDateTime.util";
import { requireManager } from "../../../../../utils/Auth/Auth.requireRole.util";
import { getPool } from "../../../../../lib/Database/main.db";
import {
  productWishlistCount,
  variantWishlistCounts,
} from "../../../../../utils/Wishlist/wishlist.util";
import {
  productBaseUpdateSchema,
  ProductDetailResponse,
} from "../../../../../utils/zod/product/manager.productDetail.zod";
import type { PoolConnection } from "mysql2/promise";
import { capitalizeFirst } from "../../../../../utils/Formator/capitalize.util";
import { isSlugTaken } from "../../../../../utils/Slug/slug.util";
import { isCompleteVariant } from "../../../../../utils/Product/ProductStudio/productStudio.variant.util";
import { invalidateProductVariantsCache } from "../../../../../utils/Product/productCache.util";
import {
  effectiveStockSql,
  hasStockSyncSql,
  ownsStockSql,
} from "../../../../../utils/Product/ProductStudio/productStudio.stock.util";
import {
  applyProductDelete,
  applyVariantRetirement,
  loadProductImageFiles,
  loadReviewImageFiles,
  loadVariantImageFiles,
  planOptionRemoval,
  planProductDelete,
} from "../../../../../utils/Product/ProductStudio/productStudio.deletion.util";
import {
  commitCatalogueDeletion,
  deleteImageKitFilesFirst,
} from "../../../../../utils/Product/ProductStudio/productStudio.deletionContract.util";
import type { DeletionImpact } from "../../../../../utils/zod/product/manager.productDeletion.zod";
import {
  loadProductTags,
  loadTagsByIds,
  pruneUnusedTags,
  removeDuplicateVariantTagMappings,
  replaceTagMappings,
  uniqueTagIds,
} from "../../../../../utils/Tags/tag.util";

/* -------------------------------------------------------------------------- */
/*  Row types — must extend RowDataPacket for mysql2's generic query()        */
/* -------------------------------------------------------------------------- */

interface ProductRow extends RowDataPacket {
  id: string;
  code: string;
  name: string;
  slug: string;
  brief_description: string | null;
  description: string | null;
  meta_title: string | null;
  meta_description: string | null;
  delivery_charges: number | string;
  processing_time: string | null;
  length: number | string | null;
  width: number | string | null;
  height: number | string | null;
  dimension_unit: "cm" | "in" | null;
  is_featured: number | boolean;
  main_showcase: number | boolean;
  status: "active" | "inactive";
  created_at: string;
  updated_at: string | null;
}

interface IdRow extends RowDataPacket {
  id: string;
}

interface TotalRow extends RowDataPacket {
  total: number | string;
}

interface CategoryRow extends RowDataPacket {
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
}

interface LineItemRow extends RowDataPacket {
  id: string;
  value: string;
  sort_order: number | string;
}

interface OptionRow extends RowDataPacket {
  id: string;
  global_option_id: string;
  name: string;
  description: string | null;
}

interface OptionValueRow extends RowDataPacket {
  id: string;
  option_id: string;
  global_option_value_id: string;
  value: string;
}

interface VariantRow extends RowDataPacket {
  id: string;
  name: string | null;
  sku: string;
  price: number | string;
  compare_at_price: number | string | null;
  /** Effective count: own, or the sum of the variants it syncs from. */
  stock: number | string;
  /** `1` when this variant draws its stock from other variants. */
  stock_synced: number | boolean;
  hide_stock: number | boolean;
  min_order_qty: number | string | null;
  max_order_qty: number | string | null;
  status: "active" | "inactive";
  image_url: string | null;
}

interface VariantValueRow extends RowDataPacket {
  variant_id: string;
  option_value_id: string;
  option_name: string;
  value: string;
}

interface VariantStatsRow extends RowDataPacket {
  variant_count: number | string;
  total_stock: number | string;
  low_stock: number | string;
  out_of_stock: number | string;
  min_price: number | string | null;
  max_price: number | string | null;
}

interface OrderStatsRow extends RowDataPacket {
  orders: number | string;
  units_sold: number | string;
  revenue: number | string;
}

interface ReviewStatsRow extends RowDataPacket {
  total: number | string;
  average_rating: number | string | null;
}

interface ReviewRow extends RowDataPacket {
  id: string;
  reviewer_name: string;
  rating: number | string;
  title: string | null;
  comment: string | null;
  is_hidden: number | boolean;
  user_id: string | null;
  reviewer_image: string | null;
  photo_url: string | null;
  variant_id: string | null;
  created_at: string;
}

interface ProductOptionRow extends RowDataPacket {
  id: string;
  global_option_id: string;
  name: string;
  description: string | null;
  status: "active" | "inactive";
}

interface ProductValueRow extends RowDataPacket {
  id: string;
  option_id: string;
  global_option_value_id: string;
  value: string;
  status: "active" | "inactive";
}

interface MediaRow extends RowDataPacket {
  id: string;
  file_id: string | null;
  url: string;
  alt_text: string | null;
  variant_id: string;
  sort_order: number | string;
  created_at: string;
  source_image_id: string | null;
  owner_variant_name: string | null;
  owner_sku: string | null;
  linked_count: number | string;
}

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

type OptionsPlan = {
  requested: Map<string, Set<string>>;
  globalOptions: Map<
    string,
    { id: string; name: string; description: string | null }
  >;
  globalValues: Map<string, { id: string; option_id: string; value: string }>;
  impact: DeletionImpact;
  deleteVariantIds: string[];
  disableVariantIds: string[];
  autoDisableVariantIds: string[];
  removedValueIds: string[];
  removedOptionIds: string[];
};

/**
 * Rewrites the `sort_order` of a variant's photos to 0..n-1 after a photo was
 * deleted or unlinked, so the gallery never keeps gaps in its ordering.
 */
async function normalizeMediaSortOrder(
  conn: PoolConnection,
  variantIds: string[],
) {
  for (const variantId of variantIds) {
    const [rows] = await conn.query<IdRow[]>(
      `SELECT id
         FROM imagekit_files
        WHERE entity_type = 'product_variant'
          AND file_purpose = 'product_variant_image'
          AND entity_id = ?
        ORDER BY sort_order ASC, created_at ASC, id ASC`,
      [variantId],
    );

    for (let index = 0; index < rows.length; index += 1) {
      if (rows[index].id === undefined) continue;
      await conn.query(
        `UPDATE imagekit_files SET sort_order = ? WHERE id = ?`,
        [index, rows[index].id],
      );
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  GET /api/manager/product-studio/[id]                                      */
/*  Everything the product overview page needs, in one round trip.            */
/* -------------------------------------------------------------------------- */

/**
 * Returns everything the product overview page needs for one product in a single round trip.
 *
 * @async
 * @function GET
 * @description Resolves the URL reference (internal id or readable code) to the product row,
 *              then reads the base copy, features, care instructions, categories, options with
 *              values, variants with their option values and first photo, all media rows (links
 *              resolve to their source file and owner variant), variant stock/price stats, order
 *              stats (cancelled and rejected orders excluded) and the newest reviews.
 *
 * @param {NextRequest} _req - The incoming HTTP request (unused)
 * @param {Object} context - Next.js route context
 * @param {Promise<{ id: string }>} context.params - Route parameters (`(await context.params).id`,
 *                                                  product id or product code, min 2 chars)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - product: base copy plus `deliveryCharges`, `processingTime`, `isFeatured`, `mainShowcase`,
 *              `status`, `createdAt` and `updatedAt`
 *   - tags: the base product's tags `{ id, name, slug }` in name order (inherited by every variant)
 *   - features, careInstructions: `{ id, value, sortOrder }` rows in sort order
 *   - categories: `{ id, name, slug, parentId }`, ordered by name
 *   - options: `{ id, name, description, values }`
 *   - variants: `{ id, name, sku, price, compareAtPrice, stock, hideStock, minOrderQty,
 *               maxOrderQty, status, optionValues, imageUrl, wishlistCount }` — `hideStock`
 *               powers the "Hidden" chip, the order limits are `null` when unset, and
 *               `wishlistCount` is how many shoppers saved that exact version (display only)
 *   - media: `{ id, url, fileId, altText, sortOrder, variantId, createdAt, isLinked,
 *              sourceImageId, ownerVariantName, ownerSku, linkedVariantCount }`
 *   - stats: `variantCount`, `totalStock`, `lowStock`, `outOfStock`, `minPrice`, `maxPrice`,
 *            `orders`, `unitsSold`, `revenue`, `reviewCount`, `averageRating`,
 *            `wishlistShoppers` (distinct shoppers who saved any version of this product)
 *   - reviews: the newest 20 `{ id, reviewerName, rating, title, comment, isApproved,
 *              createdAt, variantId }` rows
 *
 * @throws {400} "Invalid product reference" - Fewer than 2 characters in the segment
 * @throws {401} Unauthorized - No session
 * @throws {403} Forbidden - Account not active, no role, or role below manager
 * @throws {404} "Product not found" - Neither the id nor the code matches an active row
 * @throws {500} "Could not load the product" - Database failure
 *
 * @description Workflow:
 *   1. Initialize the manager guard (session, active status, role rank)
 *   2. Await `context.params` and reject a reference shorter than 2 chars
 *   3. Initialize the database pool and take a connection
 *   4. Resolve the reference to `products.id` by id or code, returning 404 when missing
 *   5. Load the base product row, returning 404 when missing
 *   6. Load `product_features` and `product_care_instructions` in sort order
 *   7. Load the product's categories
 *   8. Load `product_options` and their `product_option_values`
 *   9. Load `product_variants` with the first image per variant
 *   10. Load `variant_option_values` joined to option and value names
 *   11. Load media rows with owner variant and link count, filtered to this product
 *   12. Load variant stats (count, stock, low stock, out of stock, price range)
 *   13. Load order stats excluding cancelled and rejected orders
 *   14. Load approved review stats and the newest 20 reviews
 *   15. Count saved rows per variant (`variantWishlistCounts()`) and the distinct shoppers
 *       who saved any of them (`productWishlistCount()`)
 *   16. Load the product's tags with `loadProductTags()`
 *   17. Group option values by option and variant values by variant
 *   18. Map everything into `ProductDetailResponse` and return 200
 *   19. Release the connection in `finally`
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireManager({
    label: "GET /api/manager/product-studio/[id]",
  });
  if (!guard.ok) return guard.response;

  const { id: productRef } = await params;
  if (!productRef || productRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid product reference" },
      { status: 400 },
    );
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    /* The url may carry the readable code or the internal id. Resolve it to
       the row id once, so every query below stays on the primary key. */
    const [refRows] = await conn.query<IdRow[]>(
      `SELECT id FROM products WHERE id = ? OR code = ? LIMIT 1`,
      [productRef, productRef],
    );
    const id = refRows[0]?.id;
    if (!id) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const [productRows] = await conn.query<ProductRow[]>(
      `SELECT id, code, name, slug,
              brief_description, description,
              meta_title, meta_description,
              delivery_charges, processing_time,
              length, width, height, dimension_unit,
              is_featured, main_showcase, status,
              created_at, updated_at
         FROM products
        WHERE id = ?
        LIMIT 1`,
      [id],
    );
    const product = productRows[0];
    if (!product) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const [featureRows] = await conn.query<LineItemRow[]>(
      `SELECT id, feature AS value, sort_order
         FROM product_features
        WHERE product_id = ?
        ORDER BY sort_order ASC, created_at ASC`,
      [id],
    );

    const [careRows] = await conn.query<LineItemRow[]>(
      `SELECT id, instruction AS value, sort_order
         FROM product_care_instructions
        WHERE product_id = ?
        ORDER BY sort_order ASC, created_at ASC`,
      [id],
    );

    const [categoryRows] = await conn.query<CategoryRow[]>(
      `SELECT c.id, c.name, c.slug, c.parent_id
         FROM product_categories pc
         JOIN categories c ON c.id = pc.category_id
        WHERE pc.product_id = ?
        ORDER BY c.name ASC`,
      [id],
    );

    const [optionRows] = await conn.query<OptionRow[]>(
      `SELECT id, global_option_id, name, description
         FROM product_options
        WHERE product_id = ? AND status = 'active'
        ORDER BY created_at ASC, id ASC`,
      [id],
    );

    const [optionValueRows] = await conn.query<OptionValueRow[]>(
      `SELECT v.id, v.option_id, v.global_option_value_id, v.value
         FROM product_option_values v
         JOIN product_options o ON o.id = v.option_id
        WHERE o.product_id = ? AND v.status = 'active' AND o.status = 'active'
        ORDER BY v.created_at ASC, v.id ASC`,
      [id],
    );

    const [variantRows] = await conn.query<VariantRow[]>(
      `SELECT v.id, v.name, v.sku, v.price, v.compare_at_price,
              ${effectiveStockSql("v")} AS stock,
              ${hasStockSyncSql("v")} AS stock_synced,
              v.hide_stock, v.min_order_qty, v.max_order_qty, v.status,
              (SELECT f.url
                 FROM imagekit_files f
                WHERE f.file_purpose = 'product_variant_image'
                  AND f.entity_type = 'product_variant'
                  AND f.entity_id = v.id
                ORDER BY f.sort_order ASC, f.created_at ASC
                LIMIT 1) AS image_url
         FROM product_variants v
        WHERE v.product_id = ?
        ORDER BY v.created_at ASC, v.id ASC`,
      [id],
    );

    const [variantValueRows] = await conn.query<VariantValueRow[]>(
      `SELECT vov.variant_id, vov.option_value_id,
            po.name AS option_name,
            pov.value
       FROM variant_option_values vov
       JOIN product_option_values pov ON pov.id = vov.option_value_id
       JOIN product_options po ON po.id = pov.option_id
      WHERE po.product_id = ?
      ORDER BY po.created_at ASC, po.id ASC, pov.created_at ASC, pov.id ASC`,
      [id],
    );

    const [mediaRows] = await conn.query<MediaRow[]>(
      `SELECT f.id,
              COALESCE(src.file_id, f.file_id) AS file_id,
              f.url,
              f.alt_text,
              f.entity_id AS variant_id,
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
         JOIN product_variants v ON v.id = f.entity_id
        WHERE f.file_purpose = 'product_variant_image'
          AND f.entity_type = 'product_variant'
          AND v.product_id = ?
        ORDER BY f.sort_order ASC, f.created_at ASC`,
      [id],
    );

    const [variantStatsRows] = await conn.query<VariantStatsRow[]>(
      /* Own-stock variants only: a synced variant repeats units its sources
         already own, so counting both would double the product's stock. */
      `SELECT COUNT(*)                                    AS variant_count,
              COALESCE(SUM(CASE WHEN ${ownsStockSql("v")} THEN v.stock ELSE 0 END), 0)
                                                          AS total_stock,
              COALESCE(SUM(CASE WHEN ${ownsStockSql("v")} AND v.stock BETWEEN 1 AND 5
                                THEN 1 ELSE 0 END), 0)    AS low_stock,
              COALESCE(SUM(CASE WHEN ${ownsStockSql("v")} AND v.stock = 0
                                THEN 1 ELSE 0 END), 0)    AS out_of_stock,
              MIN(v.price)                                AS min_price,
              MAX(v.price)                                AS max_price
         FROM product_variants v
        WHERE v.product_id = ?`,
      [id],
    );

    const [orderStatsRows] = await conn.query<OrderStatsRow[]>(
      `SELECT COUNT(DISTINCT oi.order_id)     AS orders,
              COALESCE(SUM(oi.quantity), 0)   AS units_sold,
              COALESCE(SUM(oi.total), 0)      AS revenue
         FROM order_items oi
         JOIN orders o            ON o.id = oi.order_id
         LEFT JOIN product_variants v ON v.id = oi.variant_id
        WHERE (oi.product_id = ? OR v.product_id = ?)
          AND o.order_status NOT IN ('cancelled', 'rejected')`,
      [id, id],
    );

    const [reviewStatsRows] = await conn.query<ReviewStatsRow[]>(
      `SELECT COUNT(*)          AS total,
              ROUND(AVG(rating), 2)       AS average_rating
         FROM product_reviews
        WHERE product_id = ? AND is_hidden = 0`,
      [id],
    );

    const [reviewRows] = await conn.query<ReviewRow[]>(
      `SELECT id, reviewer_name, rating, title, comment,
              is_hidden, variant_id, created_at, user_id,
              (SELECT u.google_profile_picture FROM users u
              WHERE u.id = product_reviews.user_id) AS reviewer_image,
              (SELECT f.url FROM imagekit_files f
              WHERE f.entity_type = 'product_review'
              AND f.file_purpose = 'customer_review_photo'
              AND f.entity_id = product_reviews.id
              ORDER BY f.sort_order ASC, f.created_at ASC, f.id ASC
              LIMIT 1) AS photo_url
         FROM product_reviews
        WHERE product_id = ?
        ORDER BY created_at DESC
        LIMIT 20`,
      [id],
    );

    /* One grouped query for every variant on this product, plus one scalar
       for the distinct shoppers who saved any of them. */
    const wishlistCounts = await variantWishlistCounts(
      conn,
      variantRows.map((variant) => variant.id),
    );
    const wishlistShoppers = await productWishlistCount(conn, id);

    const productTags = await loadProductTags(conn, id);

    /* ---- group the joined rows ---- */

    const valuesByOption = new Map<
      string,
      {
        id: string;
        globalOptionValueId: string;
        value: string;
      }[]
    >();
    for (const row of optionValueRows) {
      const list = valuesByOption.get(row.option_id) ?? [];
      list.push({
        id: row.id,
        globalOptionValueId: row.global_option_value_id,
        value: row.value,
      });
      valuesByOption.set(row.option_id, list);
    }

    const variantsById = new Map(variantRows.map((v) => [v.id, v]));
    const valuesByVariant = new Map<
      string,
      {
        option: string;
        value: string;
        id: string;
      }[]
    >();
    for (const row of variantValueRows) {
      if (!variantsById.has(row.variant_id)) continue;
      const list = valuesByVariant.get(row.variant_id) ?? [];
      list.push({
        id: row.option_value_id,
        option: row.option_name,
        value: row.value,
      });
      valuesByVariant.set(row.variant_id, list);
    }

    const activeValueOptionById = new Map(
      optionValueRows.map((value) => [value.id, value.option_id]),
    );
    const activeOptionIds = new Set(optionRows.map((option) => option.id));

    const variantStats = variantStatsRows[0];
    const orderStats = orderStatsRows[0];
    const reviewStats = reviewStatsRows[0];

    const payload: ProductDetailResponse = {
      ok: true,
      product: {
        id: product.id,
        code: product.code,
        name: product.name,
        slug: product.slug,
        briefDescription: product.brief_description ?? "",
        description: product.description ?? "",
        metaTitle: product.meta_title ?? "",
        metaDescription: product.meta_description ?? "",
        deliveryCharges: Number(product.delivery_charges ?? 0),
        processingTime: product.processing_time ?? "",
        isFeatured: Boolean(product.is_featured),
        mainShowcase: Boolean(product.main_showcase),
        status: product.status,
        dimensions: {
          length: product.length === null ? null : Number(product.length),
          width: product.width === null ? null : Number(product.width),
          height: product.height === null ? null : Number(product.height),
          dimensionUnit: product.dimension_unit ?? null,
        },
        createdAt: product.created_at,
        updatedAt: product.updated_at,
      },
      tags: productTags,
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
      categories: categoryRows.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        parentId: c.parent_id,
      })),
      options: optionRows.map((o) => ({
        id: o.id,
        globalOptionId: o.global_option_id,
        name: o.name,
        description: o.description ?? "",
        values: valuesByOption.get(o.id) ?? [],
      })),
      variants: variantRows.map((v) => ({
        id: v.id,
        name: v.name ?? "",
        sku: v.sku,
        price: Number(v.price),
        compareAtPrice:
          v.compare_at_price === null ? null : Number(v.compare_at_price),
        stock: Number(v.stock ?? 0),
        stockSynced: Boolean(v.stock_synced),
        hideStock: Boolean(v.hide_stock),
        minOrderQty: v.min_order_qty === null ? null : Number(v.min_order_qty),
        maxOrderQty: v.max_order_qty === null ? null : Number(v.max_order_qty),
        status: v.status,
        isOutdated: !isCompleteVariant(
          (valuesByVariant.get(v.id) ?? []).map((value) => value.id),
          activeValueOptionById,
          activeOptionIds,
        ),
        optionValues: (valuesByVariant.get(v.id) ?? []).map((value) => ({
          option: value.option,
          value: value.value,
        })),
        optionValueIds: (valuesByVariant.get(v.id) ?? []).map(
          (value) => value.id,
        ),
        imageUrl: v.image_url ?? null,
        wishlistCount: wishlistCounts.get(v.id) ?? 0,
      })),
      media: mediaRows.map((m) => ({
        id: m.id,
        url: m.url,
        fileId: m.file_id ?? "",
        altText: m.alt_text ?? "",
        sortOrder: Number(m.sort_order ?? 0),
        variantId: m.variant_id,
        createdAt: m.created_at,
        isLinked: m.source_image_id !== null,
        sourceImageId: m.source_image_id,
        ownerVariantName: m.owner_variant_name,
        ownerSku: m.owner_sku,
        linkedVariantCount: Number(m.linked_count ?? 0),
      })),
      stats: {
        variantCount: Number(variantStats?.variant_count ?? 0),
        totalStock: Number(variantStats?.total_stock ?? 0),
        lowStock: Number(variantStats?.low_stock ?? 0),
        outOfStock: Number(variantStats?.out_of_stock ?? 0),
        minPrice:
          variantStats?.min_price === null ||
          variantStats?.min_price === undefined
            ? null
            : Number(variantStats.min_price),
        maxPrice:
          variantStats?.max_price === null ||
          variantStats?.max_price === undefined
            ? null
            : Number(variantStats.max_price),
        orders: Number(orderStats?.orders ?? 0),
        unitsSold: Number(orderStats?.units_sold ?? 0),
        revenue: Number(orderStats?.revenue ?? 0),
        reviewCount: Number(reviewStats?.total ?? 0),
        averageRating:
          reviewStats?.average_rating === null ||
          reviewStats?.average_rating === undefined
            ? null
            : Number(reviewStats.average_rating),
        wishlistShoppers,
      },
      reviews: reviewRows.map((r) => ({
        id: r.id,
        reviewerName: r.reviewer_name,
        rating: Number(r.rating),
        title: r.title ?? "",
        comment: r.comment ?? "",
        isApproved: !Boolean(r.is_hidden),
        reviewerImage: r.reviewer_image ?? null,
        photoUrl: r.photo_url ?? null,
        createdAt: r.created_at,
        variantId: r.variant_id,
      })),
    };

    return NextResponse.json(payload);
  } catch (err) {
    console.error("[PRODUCT STUDIO - PRODUCT - GET]", err);
    return NextResponse.json(
      { error: "Could not load the product" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}

/* -------------------------------------------------------------------------- */
/*  PUT /api/manager/product-studio/[id]                                      */
/*  Edit the base product. The `code` is read-only (it is the prefix of every */
/*  variant SKU and what customers quote), the `slug` may change but must    */
/*  stay unique. Categories are replaced only when `categoryIds` is sent.    */
/* -------------------------------------------------------------------------- */

/**
 * Edits a base product, replacing its category, feature and care lists only when sent.
 *
 * @async
 * @function PUT
 * @description Validates with `productBaseUpdateSchema` and resolves the URL reference to the
 *              product. The `code` is read-only: it carries the prefix every variant SKU is
 *              built from and is what customers quote on WhatsApp, so a rename there would
 *              orphan SKUs already in a chat. Sending it (other than the stored value) is
 *              refused with 400 instead of silently ignored, so the admin UI cannot pretend a
 *              change went through. The `slug` stays editable — storefront links are built
 *              from the code and the public page resolves by code, slug or id, so renaming the
 *              slug keeps them working. Sending `categoryIds` replaces the whole set (at
 *              least one, all must exist), `features` and `careInstructions` replace their lists
 *              entirely. Switching `active` → `inactive` is refused with 409 when any variant
 *              appears in `order_items`; otherwise every ImageKit file owned by the product's
 *              variants is deleted first, then the link rows, media rows and variants are disabled
 *              inside a transaction. After the commit, every cached public variant page of the
 *              product in Redis is invalidated (including variants retired or auto-disabled by
 *              the option plan).
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ id: string }>} context.params - Route parameters (`(await context.params).id`,
 *                                                  product id or product code, min 2 chars)
 *
 * @body {string} name - Product name (2-255 chars)
 * @body {string} [code] - Read-only. Accepted only when it equals the stored code (the UI
 *                         echoes it back); any other value is refused with 400
 * @body {string} [slug] - URL slug (2-255 chars, lowercase words separated by dashes); omitted
 *                         leaves the stored slug untouched
 * @body {string} [briefDescription] - Short description (max 500 chars, default: "")
 * @body {string} [description] - Full description (max 20000 chars, default: "")
 * @body {string} [metaTitle] - Meta title (max 255 chars, default: "")
 * @body {string} [metaDescription] - Meta description (max 500 chars, default: "")
 * @body {number} [deliveryCharges] - Delivery charge 0-100000 (default: 0)
 * @body {string} [processingTime] - Processing time text (max 100 chars, default: "")
 * @body {boolean} [isFeatured] - Featured flag (default: false)
 * @body {boolean} [mainShowcase] - Main showcase flag (default: false)
 * @body {string} [status] - `active` or `inactive` (default: "active")
 * @body {string[]} [categoryIds] - Full replacement of the category set (10-40 chars each)
 * @body {string[]} [features] - Full replacement of the feature bullets (1-255 chars each)
 * @body {string[]} [careInstructions] - Full replacement of the care list (1-255 chars each)
 * @body {string[]} [tagIds] - Full replacement of the base product's tags (max 15, 10-40 chars each;
 *                            omitted leaves them untouched)
 * @body {object[]} [options] - Full replacement of options and values. Variants left incomplete are
 *                             deleted (no active order) or disabled (active order)
 * @body {boolean} [confirmVariantRemoval] - Set after the manager reviews the option-change impact;
 *                                           required whenever the change retires variants
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - message: "Product updated"
 *   - product: `id`, `code`, `slug`, `name`, `status`, `isFeatured`, `mainShowcase`
 *
 * @throws {400} Validation failed - Schema errors, empty or unknown category ids, a changed code,
 *               a slug taken by another product
 * @throws {401} Unauthorized - No session, role too low, or session without a user id
 * @throws {403} Forbidden - Account not active or no role assigned
 * @throws {404} "Product not found"
 * @throws {409} Disabling is refused while variants appear in order items; an option change that
 *               retires variants without `confirmVariantRemoval` returns the fresh impact
 * @throws {500} "Could not update the product" - Database failure
 * @throws {502} ImageKit could not delete a variant image, so nothing was changed
 *
 * @description Workflow:
 *   1. Initialize the manager guard and read the manager id, returning 401 when missing
 *   2. Await `context.params` and reject a reference shorter than 2 chars
 *   3. Parse the JSON body and validate it with `productBaseUpdateSchema`
 *   4. Initialize the database pool and take a connection
 *   5. Load the product by id or code, returning 404 when missing
 *   6. When `categoryIds` is sent: de-duplicate, reject an empty list, verify all exist
 *   7. Reject a `code` different from the stored one; reject a `slug` already used by another
 *      product
 *   8. Detect an active → inactive transition
 *   9. When disabling: count `order_items` for its variants and return 409 when non-zero
 *   10. When `options` is sent: plan the retired variants, return 409 with the impact when the
 *       manager has not confirmed, and collect the ImageKit files to remove
 *   11. Delete each ImageKit file first, returning 502 if any deletion fails
 *   12. Begin a transaction
 *   13. When disabling: delete link rows, count and delete the media rows, and set every
 *       variant of the product to `inactive`
 *   14. Update `products` (slug via `COALESCE`, copy, delivery, processing time, flags, status,
 *       `updated_by`, `updated_at`; `code` is never written)
 *   15. Replace `product_categories` when `categoryIds` was sent
 *   16. Replace `product_features` (new `feat` ULIDs, index as sort order) when sent
 *   17. Replace `product_care_instructions` (new `care` ULIDs) when sent
 *   18. Apply the option replacement plan: retire stale variants, remove/disable dropped choices,
 *       then upsert the requested options and values
 *   19. Commit the transaction
 *   20. Invalidate every cached public variant page of the product in Redis with
 *       `invalidateProductVariantsCache`, covering the current variants plus the option plan's
 *       deleted and auto-disabled variant ids
 *   21. Best-effort remove the retired variants' empty ImageKit folders and prune unused tags
 *   22. Write an UPDATE / PRODUCT audit entry noting replaced lists and any disabled variants,
 *       swallowing audit errors
 *   23. Return 200 response with the updated identity
 *   24. Roll back on error; map `ER_DUP_ENTRY` to a code field error
 *   25. Release the connection in `finally`
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireManager({
    label: "PUT /api/manager/product-studio/[id]",
  });
  if (!guard.ok) return guard.response;

  const managerId = guard.session.user.id;
  if (!managerId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: productRef } = await params;
  if (!productRef || productRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid product reference" },
      { status: 400 },
    );
  }

  const json = await req.json().catch(() => null);
  const parsed = productBaseUpdateSchema.safeParse(json);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }
  const data = parsed.data;

  const pool = await getPool();
  const conn = await pool.getConnection();

  /* ImageKit files already deleted when the transaction starts; cleared on
     commit. Declared outside the try so the catch can still report them. */
  let removedImageFileIds: string[] = [];
  let resolvedProductId: string | null = null;

  try {
    /* Accept either the readable code or the internal id in the url. */
    const [existingRows] = await conn.query<ProductRow[]>(
      `SELECT id, code, name, slug, status
         FROM products
        WHERE id = ? OR code = ?
        LIMIT 1`,
      [productRef, productRef],
    );
    if (!existingRows[0]) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }
    const id = existingRows[0].id;

    let categoryIds: string[] | null = null;
    if (data.categoryIds) {
      categoryIds = [...new Set(data.categoryIds)];
      if (categoryIds.length === 0) {
        return invalidInput({
          categoryIds: ["Pick at least one category"],
        });
      }
      const [rows] = await conn.query<CategoryRow[]>(
        `SELECT id FROM categories WHERE id IN (?)`,
        [categoryIds],
      );
      if (rows.length !== categoryIds.length) {
        return invalidInput({
          categoryIds: ["One or more categories no longer exist"],
        });
      }
    }

    /* The code is the product's permanent public reference: it holds the prefix
       every variant SKU is built from and it is what a customer quotes on
       WhatsApp. A stale form echoing the same code is fine; a real change is
       refused here rather than written. */
    if (data.code && data.code !== existingRows[0].code) {
      return invalidInput({
        code: [
          "The product code cannot be changed — variant SKUs and every quoted reference are built from it",
        ],
      });
    }

    /* The slug is part of the product's public identity — check it against the
       unique index with the shared helper, exactly like a category or tag. */
    if (data.slug && (await isSlugTaken(conn, "products", data.slug, id))) {
      return invalidInput({
        slug: ["Another product already uses this slug"],
      });
    }

    /* Tags are a full replacement too. Every id must still exist; the mapping
       rows are rewritten inside the transaction below. */
    let tagIds: string[] | null = null;
    if (data.tagIds) {
      tagIds = uniqueTagIds(data.tagIds);
      if (tagIds.length > 0) {
        const tags = await loadTagsByIds(conn, tagIds);
        if (tags.size !== tagIds.length) {
          return invalidInput({
            tagIds: ["One or more tags no longer exist"],
          });
        }
      }
    }

    /* Disabling the base product hides everything under it: every variant is
       disabled and all of their photos are removed to free up space. It is
       refused as soon as any variant of this product sits in an order. */
    const disabling =
      existingRows[0].status === "active" && data.status === "inactive";

    /* ---- options & values replacement plan ---- */
    let optionsPlan: OptionsPlan | null = null;

    if (data.options) {
      const requested = new Map<string, Set<string>>();
      for (const option of data.options) {
        const set = requested.get(option.optionId) ?? new Set<string>();
        for (const valueId of option.valueIds) set.add(valueId);
        requested.set(option.optionId, set);
      }

      const requestedOptionIds = [...requested.keys()];
      const requestedValueIds = [
        ...new Set([...requested.values()].flatMap((set) => [...set])),
      ];

      const [globalOptionRows] = await conn.query<
        (OptionRow & { description: string | null })[]
      >(`SELECT id, name, description FROM global_options WHERE id IN (?)`, [
        requestedOptionIds,
      ]);
      if (globalOptionRows.length !== requestedOptionIds.length) {
        return invalidInput({
          options: ["One or more options no longer exist"],
        });
      }

      const [globalValueRows] = await conn.query<OptionValueRow[]>(
        `SELECT id, option_id, value FROM global_option_values WHERE id IN (?)`,
        [requestedValueIds],
      );
      const globalValueById = new Map(
        globalValueRows.map((row) => [row.id, row]),
      );

      for (const [optionId, valueIds] of requested) {
        for (const valueId of valueIds) {
          const value = globalValueById.get(valueId);
          if (!value || value.option_id !== optionId) {
            return invalidInput({
              options: ["A selected value does not belong to its option"],
            });
          }
        }
      }

      const [currentOptionRows] = await conn.query<ProductOptionRow[]>(
        `SELECT id, global_option_id, name, description, status
           FROM product_options
          WHERE product_id = ?`,
        [id],
      );
      const [currentValueRows] = await conn.query<ProductValueRow[]>(
        `SELECT v.id, v.option_id, v.global_option_value_id, v.value, v.status
           FROM product_option_values v
           JOIN product_options o ON o.id = v.option_id
          WHERE o.product_id = ?`,
        [id],
      );

      const optionById = new Map(currentOptionRows.map((row) => [row.id, row]));
      const requestedKeys = new Set(
        [...requested.entries()].flatMap(([optionId, valueIds]) =>
          [...valueIds].map((valueId) => `${optionId}:${valueId}`),
        ),
      );

      const removedValueRows = currentValueRows.filter((row) => {
        const option = optionById.get(row.option_id);
        if (!option) return false;
        return !requestedKeys.has(
          `${option.global_option_id}:${row.global_option_value_id}`,
        );
      });
      const removedValueIds = removedValueRows.map((row) => row.id);
      const removedOptionIds = currentOptionRows
        .filter((row) => !requested.has(row.global_option_id))
        .map((row) => row.id);

      /* Only removals retire rows. A brand-new option (or a new value) must
         leave the current variants exactly as they are: the manager keeps
         saving while orders run, then regenerates when they are finished. */
      const impact = await planOptionRemoval(conn, id, {
        optionIds: removedOptionIds,
        valueIds: removedValueIds,
      });
      if (!impact) {
        return NextResponse.json(
          { error: "Product not found" },
          { status: 404 },
        );
      }
      const deleteVariantIds = impact.variants.map((variant) => variant.id);
      const disableVariantIds: string[] = [];

      optionsPlan = {
        requested,
        globalOptions: new Map(
          globalOptionRows.map((row) => [
            row.id,
            {
              id: row.id,
              name: row.name,
              description: row.description,
            },
          ]),
        ),
        globalValues: globalValueById,
        impact,
        deleteVariantIds,
        disableVariantIds,
        autoDisableVariantIds: impact.autoDisableVariantIds,
        removedValueIds,
        removedOptionIds,
      };
    }

    const now = getCurrentDateTime();
    let variantIds: string[] = [];
    let removedImages = 0;

    if (disabling) {
      const [orderRows] = await conn.query<TotalRow[]>(
        `SELECT COUNT(*) AS total
           FROM order_items oi
           JOIN product_variants v ON v.id = oi.variant_id
          WHERE v.product_id = ?`,
        [id],
      );
      const orderCount = Number(orderRows[0]?.total ?? 0);
      if (orderCount > 0) {
        return NextResponse.json(
          {
            error: `This product's variants appear in ${orderCount} order item${orderCount === 1 ? "" : "s"} and cannot be disabled.`,
          },
          { status: 409 },
        );
      }

      const [variantRows] = await conn.query<IdRow[]>(
        `SELECT id FROM product_variants WHERE product_id = ?`,
        [id],
      );
      variantIds = variantRows.map((row) => row.id);
    }

    /* A live order refuses the whole save. The manager delivers or cancels it
       and comes back; nothing is disabled or deleted in the meantime, so the
       order keeps pointing at a row that still exists. */
    if (optionsPlan && optionsPlan.impact.blocked) {
      return NextResponse.json(
        {
          error:
            optionsPlan.impact.blockedReason ??
            "This change is blocked by an order that is still in progress.",
          code: "OPTION_CHANGE_BLOCKED_BY_ORDERS",
          impact: optionsPlan.impact,
        },
        { status: 409 },
      );
    }

    /* The edit form asks for this confirmation after it previews the same
       impact. A stale tab can still arrive here; return the fresh impact
       instead of silently deleting variants. */
    if (
      optionsPlan &&
      optionsPlan.impact.variants.length > 0 &&
      data.confirmVariantRemoval !== true
    ) {
      return NextResponse.json(
        {
          error:
            "Removing these choices deletes variants. Review the impact and confirm.",
          code: "VARIANT_REMOVAL_CONFIRMATION_REQUIRED",
          impact: optionsPlan.impact,
        },
        { status: 409 },
      );
    }

    /* One union keeps a file from being sent to ImageKit twice when the same
       variant is retired by the option change and by disabling the product. */
    const filesToDelete = new Map<string, { id: string; file_id: string }>();
    if (optionsPlan) {
      removedImages = optionsPlan.impact.totals.imagesDeleted;
      for (const file of await loadVariantImageFiles(
        conn,
        optionsPlan.deleteVariantIds,
      )) {
        filesToDelete.set(file.id, { id: file.id, file_id: file.fileId });
      }
    }
    if (disabling) {
      for (const file of await loadVariantImageFiles(conn, variantIds)) {
        filesToDelete.set(file.id, { id: file.id, file_id: file.fileId });
      }
    }

    /* ImageKit first — a failed delete must never leave orphan objects
       behind. A 404 counts as success (the file was already gone). The
       outcome is kept so a failed save can record what is now orphaned
       instead of losing it in a stack trace. */
    const images = await deleteImageKitFilesFirst(
      pool,
      [...filesToDelete.values()].map((file) => ({
        id: file.id,
        fileId: file.file_id,
      })),
      { productId: id, managerId, scope: "option-removal" },
    );
    if (images.failedFileIds.length > 0) {
      return NextResponse.json(
        {
          error:
            "Could not delete the affected variant image files from ImageKit. Nothing was changed — try again.",
          failedFiles: images.failedFileIds.length,
        },
        { status: 502 },
      );
    }

    resolvedProductId = id;
    await conn.beginTransaction();
    removedImageFileIds = images.deletedFileIds;

    if (disabling && variantIds.length > 0) {
      const [mediaCountRows] = await conn.query<TotalRow[]>(
        `SELECT COUNT(*) AS total
           FROM imagekit_files
          WHERE entity_type = 'product_variant'
            AND file_purpose = 'product_variant_image'
            AND entity_id IN (?)`,
        [variantIds],
      );
      removedImages = Number(mediaCountRows[0]?.total ?? 0);

      await conn.query(
        `DELETE FROM imagekit_files
          WHERE entity_type = 'product_variant'
            AND file_purpose = 'product_variant_image'
            AND entity_id IN (?)`,
        [variantIds],
      );

      await conn.query(
        `UPDATE product_variants
            SET status = 'inactive', updated_by = ?, updated_at = ?
          WHERE product_id = ?`,
        [managerId, now, id],
      );
    }

    await conn.query(
      `UPDATE products
          SET slug = COALESCE(?, slug),
              name = ?,
              brief_description = ?,
              description = ?,
              meta_title = ?,
              meta_description = ?,
              delivery_charges = ?,
              processing_time = ?,
              length = ?,
              width = ?,
              height = ?,
              dimension_unit = ?,
              is_featured = ?,
              main_showcase = ?,
              status = ?,
              updated_by = ?,
              updated_at = ?
        WHERE id = ?`,
      [
        data.slug ?? null,
        data.name,
        data.briefDescription || null,
        data.description || null,
        data.metaTitle || null,
        data.metaDescription || null,
        data.deliveryCharges,
        data.processingTime || null,
        data.length,
        data.width,
        data.height,
        data.dimensionUnit,
        data.isFeatured ? 1 : 0,
        data.mainShowcase ? 1 : 0,
        data.status,
        managerId,
        now,
        id,
      ],
    );

    if (categoryIds) {
      await conn.query(`DELETE FROM product_categories WHERE product_id = ?`, [
        id,
      ]);
      await conn.query(
        `INSERT INTO product_categories (product_id, category_id) VALUES ?`,
        [categoryIds.map((categoryId) => [id, categoryId])],
      );
    }

    if (data.features) {
      await conn.query(`DELETE FROM product_features WHERE product_id = ?`, [
        id,
      ]);
      if (data.features.length > 0) {
        await conn.query(
          `INSERT INTO product_features
             (id, product_id, feature, sort_order, created_by, created_at)
           VALUES ?`,
          [
            data.features.map((feature, index) => [
              generateULID("feat"),
              id,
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
        `DELETE FROM product_care_instructions WHERE product_id = ?`,
        [id],
      );
      if (data.careInstructions.length > 0) {
        await conn.query(
          `INSERT INTO product_care_instructions
             (id, product_id, instruction, sort_order, created_by, created_at)
           VALUES ?`,
          [
            data.careInstructions.map((instruction, index) => [
              generateULID("care"),
              id,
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
        "product_tag_mappings",
        "product_id",
        id,
        tagIds,
        now,
      );
      await removeDuplicateVariantTagMappings(conn, id);
    }

    /* ---- apply the option replacement plan ---- */
    if (optionsPlan) {
      const {
        requested,
        globalOptions,
        globalValues,
        deleteVariantIds,
        disableVariantIds,
        autoDisableVariantIds,
        removedValueIds,
        removedOptionIds,
      } = optionsPlan;

      await applyVariantRetirement(conn, {
        productId: id,
        deleteIds: deleteVariantIds,
        disableIds: disableVariantIds,
        autoDisableVariantIds,
        managerId,
        now,
      });

      if (deleteVariantIds.length > 0) {
        const [remainingRows] = await conn.query<IdRow[]>(
          `SELECT id FROM product_variants WHERE product_id = ?`,
          [id],
        );
        await normalizeMediaSortOrder(
          conn,
          remainingRows.map((row) => row.id),
        );
      }

      /* Removed values disappear when nothing refers to them any more; a value
         still pinned by a disabled (ordered) variant is only disabled. */
      for (const valueId of removedValueIds) {
        const [refRows] = await conn.query<TotalRow[]>(
          `SELECT COUNT(*) AS total
             FROM variant_option_values
            WHERE option_value_id = ?`,
          [valueId],
        );
        if (Number(refRows[0]?.total ?? 0) === 0) {
          await conn.query(`DELETE FROM product_option_values WHERE id = ?`, [
            valueId,
          ]);
        } else {
          await conn.query(
            `UPDATE product_option_values
                SET status = 'inactive', updated_by = ?, updated_at = ?
              WHERE id = ?`,
            [managerId, now, valueId],
          );
        }
      }

      for (const optionId of removedOptionIds) {
        const [valueRows] = await conn.query<TotalRow[]>(
          `SELECT COUNT(*) AS total
             FROM product_option_values
            WHERE option_id = ?`,
          [optionId],
        );
        if (Number(valueRows[0]?.total ?? 0) === 0) {
          await conn.query(`DELETE FROM product_options WHERE id = ?`, [
            optionId,
          ]);
        } else {
          await conn.query(
            `UPDATE product_options
                SET status = 'inactive', updated_by = ?, updated_at = ?
              WHERE id = ?`,
            [managerId, now, optionId],
          );
        }
      }

      for (const [globalOptionId, valueIds] of requested) {
        const globalOption = globalOptions.get(globalOptionId)!;

        const [existingOptions] = await conn.query<ProductOptionRow[]>(
          `SELECT id, global_option_id, name, description, status
             FROM product_options
            WHERE product_id = ? AND global_option_id = ?
            LIMIT 1`,
          [id, globalOptionId],
        );

        let productOptionId: string;

        if (existingOptions[0]) {
          productOptionId = existingOptions[0].id;
          await conn.query(
            `UPDATE product_options
           SET name = ?, description = ?, status = 'active', updated_by = ?,
               updated_at = ?
           WHERE id = ?`,
            [
              globalOption.name,
              globalOption.description,
              managerId,
              now,
              productOptionId,
            ],
          );
        } else {
          productOptionId = generateULID("po");
          await conn.query(
            `INSERT INTO product_options
           (id, product_id, global_option_id, name, description, status,
            created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
            [
              productOptionId,
              id,
              globalOption.id,
              globalOption.name,
              globalOption.description,
              managerId,
              now,
            ],
          );
        }

        for (const globalValueId of valueIds) {
          const globalValue = globalValues.get(globalValueId)!;
          const [existingValues] = await conn.query<ProductValueRow[]>(
            `SELECT id, option_id, global_option_value_id, value, status
         FROM product_option_values
         WHERE option_id = ? AND global_option_value_id = ?
         LIMIT 1`,
            [productOptionId, globalValueId],
          );

          if (existingValues[0]) {
            await conn.query(
              `UPDATE product_option_values
           SET value = ?, status = 'active', updated_by = ?, updated_at = ?
           WHERE id = ?`,
              [globalValue.value, managerId, now, existingValues[0].id],
            );
          } else {
            await conn.query(
              `INSERT INTO product_option_values
           (id, option_id, global_option_value_id, value, status,
            created_by, created_at)
           VALUES (?, ?, ?, ?, 'active', ?, ?)`,
              [
                generateULID("pov"),
                productOptionId,
                globalValueId,
                globalValue.value,
                managerId,
                now,
              ],
            );
          }
        }
      }
    }
    await conn.commit();

    /* Product-level fields are part of every variant page payload, and the
       option plan may also have deleted or disabled variants. */
    await invalidateProductVariantsCache(id, [
      ...variantIds,
      ...(optionsPlan?.deleteVariantIds ?? []),
      ...(optionsPlan?.autoDisableVariantIds ?? []),
    ]);

    /* Rows and files are both gone — nothing left to compensate. */
    removedImageFileIds = [];

    /* Variants retired by the option change are gone; empty folders are
       best-effort cleanup and must never fail the save. */
    if (optionsPlan) {
      for (const variantId of optionsPlan.deleteVariantIds) {
        await ImageKitService.deleteFolderPath(
          ImageKitService.envFolder("products", id, "variants", variantId),
        ).catch(() => {});
      }
    }

    if (tagIds) {
      await pruneUnusedTags(pool).catch(() => {});
    }

    try {
      await auditLog.log(pool, {
        userId: managerId,
        action: "UPDATE",
        entityType: "PRODUCT",
        entityId: id,
        description: `Base product updated. [id=${id}, code=${existingRows[0].code}, name=${data.name}, status=${data.status}, categories=${categoryIds ? categoryIds.length : "unchanged"}, features=${data.features ? data.features.length : "unchanged"}, care=${data.careInstructions ? data.careInstructions.length : "unchanged"}${disabling ? `, disabledVariants=${variantIds.length}, removedImages=${removedImages}` : ""}]`,
      });
    } catch {
      /* audit must never break the response */
    }

    return NextResponse.json({
      ok: true,
      message: "Product updated",
      product: {
        id,
        code: existingRows[0].code,
        slug: data.slug ?? existingRows[0].slug,
        name: data.name,
        status: data.status,
        isFeatured: data.isFeatured,
        mainShowcase: data.mainShowcase,
      },
    });
  } catch (err) {
    await conn.rollback().catch(() => {});

    /* The save failed AFTER ImageKit objects were already deleted, so they
       are orphans now. Record them rather than losing them. */
    if (removedImageFileIds.length > 0) {
      await auditLog
        .log(pool, {
          userId: managerId,
          action: "FILE_DELETED",
          entityType: "PRODUCT",
          entityId: resolvedProductId,
          description: `Product save rolled back after ${removedImageFileIds.length} ImageKit file(s) were already deleted. Those objects are orphaned and need cleanup.`,
          metadata: {
            scope: "option-removal",
            phase: "db-rollback-after-files",
            orphanedFileIds: removedImageFileIds,
            retryable: false,
          },
        })
        .catch(() => {
          /* audit must never mask the real failure */
        });
    }

    if (isDuplicateEntry(err)) {
      /* Both unique keys are checked above; a race between the check and the
         write still trips the index, so name the field the database refused. */
      const violated = String((err as { message?: string }).message ?? "");
      return invalidInput(
        violated.includes("slug")
          ? { slug: ["Another product already uses this slug"] }
          : { code: ["Another product already uses this code"] },
      );
    }
    console.error("[PRODUCT STUDIO - PRODUCT - PUT]", err);
    return NextResponse.json(
      { error: "Could not update the product" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}

/* -------------------------------------------------------------------------- */
/*  DELETE /api/manager/product-studio/[id]                                   */
/*  Hard-delete a base product once every linked order is finished.           */
/* -------------------------------------------------------------------------- */

/**
 * Permanently deletes a base product, its variants, media, categories, tags,
 * features, care list and reviews.
 *
 * @async
 * @function DELETE
 * @description Accepts the internal id or the readable product code. The
 *              deletion is refused with 409 while any order item of the
 *              product belongs to an order that is not `delivered` or
 *              `cancelled`; finished order history keeps its snapshots and
 *              has its `order_items.variant_id` cleared. ImageKit originals
 *              are removed first, then every database row is deleted in one
 *              transaction. Tags left without a product are pruned after
 *              commit, and every cached public variant page of the deleted
 *              product is invalidated in Redis.
 *
 * @param {NextRequest} _req - Unused request
 * @param {Object} context - Next.js route context
 * @param {Promise<{ id: string }>} context.params - Route parameters
 *
 * @returns {Promise<NextResponse>} `ok`, `message` and deletion counters
 *
 * @throws {401} Unauthorized
 * @throws {403} Forbidden
 * @throws {404} "Product not found"
 * @throws {409} An order is still in flight; the current impact is returned
 * @throws {502} ImageKit could not delete an original; nothing was changed
 * @throws {500} "Could not delete the product"
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a manager session (`requireManager`) and keep `guard.session.user.id`
 *   3. Read `id` from `context.params` and reject a reference shorter than 2 characters
 *   4. Resolve the product by internal id or readable code, else 404 "Product not found"
 *   5. Plan the deletion with `planProductDelete` - variants, photos, cart rows,
 *      wishlist saves, reviews, order history
 *   6. Answer 409 `PRODUCT_HAS_ACTIVE_ORDERS` with the impact while any order line is
 *      not `delivered`, `cancelled`, or `rejected`
 *   7. Load every variant, product and review image row and de-duplicate them by row id
 *   8. Delete the ImageKit originals first; answer 502 and change nothing when any file fails
 *   9. Commit the row deletion through `commitCatalogueDeletion` / `applyProductDelete`
 *   10. Invalidate every cached public variant page of the deleted product in Redis with
 *       `invalidateProductVariantsCache(productId, impact.variants ids)`
 *   11. Delete the product's ImageKit folder (best effort) and prune unused global tags
 *   12. Write one `DELETE` / `PRODUCT` audit row with the deleted counters, never failing
 *       the response
 *   13. Return 200 response with `ok`, `message` and the `deleted` counters
 *   14. Roll back and answer 500 when the transaction throws, then release the connection
 */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireManager({
    label: "DELETE /api/manager/product-studio/[id]",
  });
  if (!guard.ok) return guard.response;

  const managerId = guard.session.user.id;
  if (!managerId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: productRef } = await params;
  if (!productRef || productRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid product reference" },
      { status: 400 },
    );
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const [productRows] = await conn.query<IdRow[]>(
      `SELECT id FROM products WHERE id = ? OR code = ? LIMIT 1`,
      [productRef, productRef],
    );
    const productId = productRows[0]?.id;
    if (!productId) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const impact = await planProductDelete(conn, productId);
    if (!impact) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    if (impact.blocked) {
      return NextResponse.json(
        {
          error: impact.blockedReason ?? "This product cannot be deleted yet.",
          code: "PRODUCT_HAS_ACTIVE_ORDERS",
          impact,
        },
        { status: 409 },
      );
    }

    const files = new Map<string, { id: string; fileId: string }>();
    for (const file of await loadVariantImageFiles(
      conn,
      impact.variants.map((variant) => variant.id),
    )) {
      files.set(file.id, file);
    }
    for (const file of await loadProductImageFiles(conn, productId)) {
      files.set(file.id, file);
    }
    for (const file of await loadReviewImageFiles(conn, productId)) {
      files.set(file.id, file);
    }

    /* ImageKit first, rows second, no silent partial state — the ordering
       contract lives in productStudio.deletionContract.util.ts. */
    const images = await deleteImageKitFilesFirst(pool, [...files.values()], {
      productId,
      managerId,
      scope: "product-delete",
    });

    if (images.failedFileIds.length > 0) {
      return NextResponse.json(
        {
          error:
            "Could not remove this product's images from ImageKit. Nothing was changed — try again.",
          failedFiles: images.failedFileIds.length,
        },
        { status: 502 },
      );
    }

    const now = getCurrentDateTime();
    await commitCatalogueDeletion(
      conn,
      pool,
      images.deletedFileIds,
      { productId, managerId, scope: "product-delete" },
      () => applyProductDelete(conn, { productId, managerId, now }),
    );

    /* The product and its variants are gone, so every cached variant page for
       it must be dropped (the lookup cannot find deleted rows anymore). */
    await invalidateProductVariantsCache(
      productId,
      impact.variants.map((variant) => variant.id),
    );

    /* Folders are best-effort: all files are already gone and an empty folder
       must never turn a successful deletion into an error. */
    await ImageKitService.deleteFolderPath(
      ImageKitService.envFolder("products", productId),
    ).catch(() => {});

    await pruneUnusedTags(pool).catch(() => {});

    try {
      await auditLog.log(pool, {
        userId: managerId,
        action: "DELETE",
        entityType: "PRODUCT",
        entityId: productId,
        description: `Base product deleted. [code=${impact.product.code}, name=${impact.product.name}, variants=${impact.totals.variantsDeleted}, images=${impact.totals.imagesDeleted}, ordersKept=${impact.totals.orderItemsKept}, reviews=${impact.totals.reviews}]`,
      });
    } catch {
      /* audit must never break the response */
    }

    return NextResponse.json({
      ok: true,
      message: "Product deleted",
      deleted: {
        productId,
        code: impact.product.code,
        name: impact.product.name,
        variants: impact.totals.variantsDeleted,
        images: impact.totals.imagesDeleted,
        reviews: impact.totals.reviews,
        reviewPhotos: impact.totals.reviewPhotos,
        orderItemsKept: impact.totals.orderItemsKept,
        cartItems: impact.totals.cartItems,
        wishlistSaves: impact.totals.wishlistSaves,
      },
    });
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("[PRODUCT STUDIO - PRODUCT - DELETE]", err);
    return NextResponse.json(
      { error: "Could not delete the product" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}
