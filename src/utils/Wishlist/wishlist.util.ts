import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import type { CollectionCategoryRef } from "../../types/Collection.types";
import type {
  WishlistAvailability,
  WishlistItemView,
  WishlistResponse,
} from "../../types/Wishlist.types";
import { toNumber } from "../Formator/toNumber.util";
import { buildProductHref } from "../Product/productHref.util";
import { effectiveStockSql } from "../Product/ProductStudio/productStudio.stock.util";

/* -------------------------------------------------------------------------- */
/*  Row types                                                                 */
/* -------------------------------------------------------------------------- */

interface WishlistRow extends RowDataPacket {
  variant_id: string;
  created_at: string;
  sku: string;
  variant_name: string | null;
  price: number | string;
  compare_at_price: number | string | null;
  stock: number | string;
  hide_stock: number | boolean;
  variant_status: "active" | "inactive";
  moved_to_cart_at: string | null;
  in_cart_quantity: number | string;
  product_id: string;
  product_code: string;
  product_name: string;
  product_slug: string;
  product_status: "active" | "inactive";
}

interface WishlistImageRow extends RowDataPacket {
  entity_type: string;
  entity_id: string;
  url: string;
}

interface WishlistOptionRow extends RowDataPacket {
  variant_id: string;
  value: string;
}

interface WishlistCategoryRow extends RowDataPacket {
  product_id: string;
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
  parent_name: string | null;
  parent_slug: string | null;
}

interface WishlistCountRow extends RowDataPacket {
  variant_id: string;
  wishlist_count: number | string;
}

/* -------------------------------------------------------------------------- */
/*  Availability                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Whether a saved version can be ordered right now, plus the shopper-facing
 * reason when it cannot.
 *
 * Derived on every read and never stored, so switching a version back on makes
 * its card reappear without any backfill. The checks run in the order the
 * shopper would discover them: the whole piece, then the version, then stock.
 */
export function wishlistAvailability(row: {
  productStatus: "active" | "inactive";
  variantStatus: "active" | "inactive";
  hideStock: boolean;
  stock: number;
}): { availability: WishlistAvailability; reason: string | null } {
  if (row.productStatus !== "active") {
    return {
      availability: "inactive",
      reason: "This piece is no longer available",
    };
  }

  if (row.variantStatus !== "active") {
    return {
      availability: "unavailable",
      reason: "This version is no longer available",
    };
  }

  /* A hidden stock count reads as sold out, exactly like the storefront. */
  if (row.hideStock || row.stock <= 0) {
    return { availability: "out_of_stock", reason: "Out of stock" };
  }

  return { availability: "available", reason: null };
}

/* -------------------------------------------------------------------------- */
/*  Reads                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * The signed-in user's saved versions, newest first.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {string} userId - The trusted session user id
 * @returns {Promise<WishlistResponse>} Cards plus their ids and summary
 *
 * @description Four small queries, never one per row: the rows themselves, one
 *              photo query for every variant and product involved, one option
 *              query for the `Red / M` label, and one category query so the
 *              `href` matches the product page exactly.
 *              How many of each version already sit in the shopper's cart rides
 *              along in the first query as a correlated subquery, so a card can
 *              say "in your cart" without a second request per row.
 *              Unavailable rows are NOT filtered out - the page needs their
 *              names for the notice - and `availability` is computed here.
 */
export async function loadWishlist(
  conn: PoolConnection,
  userId: string,
): Promise<WishlistResponse> {
  const [rows] = await conn.query<WishlistRow[]>(
    `SELECT wi.variant_id,
            wi.created_at,
            v.sku,
            v.name            AS variant_name,
            v.price,
            v.compare_at_price,
            ${effectiveStockSql("v")} AS stock,
            v.hide_stock,
            v.status          AS variant_status,
            wi.moved_to_cart_at,
            COALESCE((SELECT ci.quantity
                        FROM cart_items ci
                        JOIN carts c ON c.id = ci.cart_id
                       WHERE c.user_id = wi.user_id
                         AND ci.variant_id = wi.variant_id), 0) AS in_cart_quantity,
            p.id              AS product_id,
            p.code            AS product_code,
            p.name            AS product_name,
            p.slug            AS product_slug,
            p.status          AS product_status
       FROM wishlist_items wi
       JOIN product_variants v ON v.id = wi.variant_id
       JOIN products p         ON p.id = v.product_id
      WHERE wi.user_id = ?
      ORDER BY wi.created_at DESC, wi.id DESC`,
    [userId],
  );

  if (rows.length === 0) {
    return {
      ok: true,
      items: [],
      summary: { itemCount: 0, availableCount: 0, unavailableCount: 0 },
      variantIds: [],
    };
  }

  const variantIds = rows.map((row) => row.variant_id);
  const productIds = [...new Set(rows.map((row) => row.product_id))];

  const [imageRows] = await conn.query<WishlistImageRow[]>(
    `SELECT f.entity_type, f.entity_id, f.url
       FROM imagekit_files f
      WHERE (f.entity_type = 'product_variant' AND f.entity_id IN (?))
         OR (f.entity_type = 'product' AND f.entity_id IN (?))
      ORDER BY f.entity_type = 'product_variant' DESC,
               f.sort_order ASC, f.created_at ASC, f.id ASC`,
    [variantIds, productIds],
  );

  const variantImage = new Map<string, string>();
  const productImage = new Map<string, string>();
  for (const image of imageRows) {
    const target =
      image.entity_type === "product_variant" ? variantImage : productImage;
    if (!target.has(image.entity_id)) target.set(image.entity_id, image.url);
  }

  const [optionRows] = await conn.query<WishlistOptionRow[]>(
    `SELECT vov.variant_id, v.value
       FROM variant_option_values vov
       JOIN product_option_values v ON v.id = vov.option_value_id
       JOIN product_options o       ON o.id = v.option_id
      WHERE vov.variant_id IN (?)
      ORDER BY o.created_at ASC, o.id ASC, v.created_at ASC, v.id ASC`,
    [variantIds],
  );

  const labelsByVariant = new Map<string, string[]>();
  for (const option of optionRows) {
    const list = labelsByVariant.get(option.variant_id) ?? [];
    list.push(option.value);
    labelsByVariant.set(option.variant_id, list);
  }

  const [categoryRows] = await conn.query<WishlistCategoryRow[]>(
    `SELECT pc.product_id, c.id, c.name, c.slug, c.parent_id,
            par.name AS parent_name, par.slug AS parent_slug
       FROM product_categories pc
       JOIN categories c          ON c.id = pc.category_id
       LEFT JOIN categories par   ON par.id = c.parent_id
      WHERE pc.product_id IN (?)
      ORDER BY c.name ASC`,
    [productIds],
  );

  const linksByProduct = new Map<string, WishlistCategoryRow[]>();
  for (const link of categoryRows) {
    const list = linksByProduct.get(link.product_id) ?? [];
    list.push(link);
    linksByProduct.set(link.product_id, list);
  }

  let availableCount = 0;

  const items: WishlistItemView[] = rows.map((row) => {
    const { availability, reason } = wishlistAvailability({
      productStatus: row.product_status,
      variantStatus: row.variant_status,
      hideStock: Boolean(row.hide_stock),
      stock: Number(row.stock ?? 0),
    });

    if (availability === "available") availableCount += 1;

    /* Same pick as the product page: a subcategory link wins, and its parent
       becomes the category; otherwise the root link is the category. */
    const links = linksByProduct.get(row.product_id) ?? [];
    const subLink = links.find((link) => link.parent_id !== null) ?? null;
    const rootLink = links.find((link) => link.parent_id === null) ?? null;

    let category: CollectionCategoryRef | null = null;
    let subcategory: CollectionCategoryRef | null = null;

    if (subLink) {
      subcategory = { id: subLink.id, name: subLink.name, slug: subLink.slug };
      category = {
        id: subLink.parent_id ?? "",
        name: subLink.parent_name ?? "",
        slug: subLink.parent_slug ?? "",
      };
    } else if (rootLink) {
      category = { id: rootLink.id, name: rootLink.name, slug: rootLink.slug };
    }

    return {
      variantId: row.variant_id,
      productId: row.product_id,
      productCode: row.product_code,
      productName: row.product_name,
      productSlug: row.product_slug,
      variantName: row.variant_name,
      optionLabel: (labelsByVariant.get(row.variant_id) ?? []).join(" / "),
      sku: row.sku,
      imageUrl:
        variantImage.get(row.variant_id) ??
        productImage.get(row.product_id) ??
        null,
      price: toNumber(row.price) ?? 0,
      compareAtPrice: toNumber(row.compare_at_price),
      stock: Number(row.stock ?? 0),
      href: buildProductHref(
        row.product_slug,
        category,
        subcategory,
        row.sku,
      ),
      availability,
      unavailableReason: reason,
      inCartQuantity: Number(row.in_cart_quantity ?? 0),
      movedToCartAt: row.moved_to_cart_at,
      addedAt: row.created_at,
    };
  });

  return {
    ok: true,
    items,
    summary: {
      itemCount: items.length,
      availableCount,
      unavailableCount: items.length - availableCount,
    },
    variantIds,
  };
}

/**
 * Just the saved variant ids, newest first.
 *
 * The heart reads this: a compact payload that stays small because the list is
 * capped, and the only call the product page makes for wishlist state.
 */
export async function wishlistVariantIds(
  conn: PoolConnection,
  userId: string,
): Promise<string[]> {
  const [rows] = await conn.query<{ variant_id: string }[] & RowDataPacket[]>(
    `SELECT variant_id
       FROM wishlist_items
      WHERE user_id = ?
      ORDER BY created_at DESC, id DESC`,
    [userId],
  );
  return rows.map((row) => row.variant_id);
}

/**
 * How many shoppers saved each of these variants.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {string[]} variantIds - Variants to count (the product's own)
 * @returns {Promise<Map<string, number>>} Missing variants mean zero
 *
 * @description `(user_id, variant_id)` is unique, so `COUNT(*)` is already the
 *              number of distinct shoppers. One grouped query for the whole
 *              product, never one per row.
 */
export async function variantWishlistCounts(
  conn: PoolConnection,
  variantIds: string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (variantIds.length === 0) return counts;

  const [rows] = await conn.query<WishlistCountRow[]>(
    `SELECT variant_id, COUNT(*) AS wishlist_count
       FROM wishlist_items
      WHERE variant_id IN (?)
      GROUP BY variant_id`,
    [variantIds],
  );

  for (const row of rows) {
    counts.set(row.variant_id, Number(row.wishlist_count ?? 0));
  }
  return counts;
}

/**
 * How many distinct shoppers saved ANY version of one product.
 *
 * Counting distinct users (not rows) keeps one shopper who saved two versions
 * from inflating the number, and it is the same figure the public product page
 * shows.
 */
export async function productWishlistCount(
  conn: PoolConnection,
  productId: string,
): Promise<number> {
  const [rows] = await conn.query<
    { wishlist_count: number | string }[] & RowDataPacket[]
  >(
    `SELECT COUNT(DISTINCT wi.user_id) AS wishlist_count
       FROM wishlist_items wi
       JOIN product_variants v ON v.id = wi.variant_id
      WHERE v.product_id = ?`,
    [productId],
  );
  return Number(rows[0]?.wishlist_count ?? 0);
}
