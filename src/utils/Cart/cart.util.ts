import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import type {
  CartItemView,
  CartResponse,
  CartSummary,
} from "../../types/Cart.types";
import { isDuplicateEntry } from "../Api/apiResponse.util";
import { MAX_CART_QUANTITY } from "./cartLimit.util";
import { toNumber } from "../Formator/toNumber.util";
import { getCurrentDateTime } from "../ValueFetcher/getDateTime.util";
import { generateULID } from "../generateULID.util";
import {
  availableUnits,
  type OptionTracking,
  type ValueTracking,
} from "./stockAvailability.util";

interface CartRow extends RowDataPacket {
  id: string;
}

/* Query rows shared by the cart routes. */
export interface CartVariantRow extends RowDataPacket {
  id: string;
  stock: number | string;
  /** Manager hid the stock — reads as sold out while `stock` stays as entered. */
  hide_stock: number | boolean;
  min_order_qty: number | string | null;
  max_order_qty: number | string | null;
  status: "active" | "inactive";
}

export interface CartQuantityRow extends RowDataPacket {
  quantity: number | string;
}

export interface CartItemIdRow extends RowDataPacket {
  id: string;
}

interface CartItemRow extends RowDataPacket {
  variant_id: string;
  quantity: number | string;
  sku: string;
  variant_name: string | null;
  product_name: string;
  product_code: string;
  price: number | string;
  compare_at_price: number | string | null;
  stock: number | string;
  hide_stock: number | boolean;
  min_order_qty: number | string | null;
  max_order_qty: number | string | null;
  status: "active" | "inactive";
  image_url: string | null;
}

/**
 * The signed-in user's `status = 'active'` cart.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {string} userId - The trusted session user id
 * @param {boolean} create - Insert the cart when the user has none yet
 * @returns {Promise<string | null>} The cart id, or `null` when `create` is false and no cart exists
 *
 * @description A user can only own one active cart (`uq_carts_user_active`), so a
 *              parallel request that inserts first makes this insert fail with a
 *              duplicate key — the cart it created is then re-selected.
 */
export async function resolveUserCart(
  conn: PoolConnection,
  userId: string,
  create: boolean,
): Promise<string | null> {
  const existing = await findActiveCart(conn, userId);
  if (existing) return existing;
  if (!create) return null;

  const id = generateULID("crt");
  const now = getCurrentDateTime();

  try {
    await conn.execute(
      `INSERT INTO carts (id, user_id, status, created_at, updated_at)
       VALUES (?, ?, 'active', ?, ?)`,
      [id, userId, now, now],
    );
    return id;
  } catch (err) {
    /* Another request created this user's cart first — take that one. */
    if (isDuplicateEntry(err)) {
      return findActiveCart(conn, userId);
    }
    throw err;
  }
}

async function findActiveCart(
  conn: PoolConnection,
  userId: string,
): Promise<string | null> {
  const [rows] = await conn.query<CartRow[]>(
    `SELECT id
       FROM carts
      WHERE user_id = ? AND status = 'active'
      ORDER BY created_at ASC, id ASC
      LIMIT 1`,
    [userId],
  );
  return rows[0]?.id ?? null;
}

/** Bumps `carts.updated_at` — every cart mutation calls this. */
export async function touchCart(
  conn: PoolConnection,
  cartId: string,
  now: string,
): Promise<void> {
  await conn.execute(`UPDATE carts SET updated_at = ? WHERE id = ?`, [
    now,
    cartId,
  ]);
}

/* ------------------------------------------------------------------ */
/* Availability — the single place that decides what may be bought */
/* ------------------------------------------------------------------ */

interface VariantOptionRow extends RowDataPacket {
  variant_id: string;
  option_value_id: string;
  option_id: string;
  option_name: string;
  value: string;
  value_stock: number | string | null;
  value_hide_stock: number | boolean | null;
  option_tracks_stock: number | boolean | null;
}

/** One option a variant fills, with the count that option keeps, if any. */
export interface VariantAvailabilityMatch {
  option: OptionTracking | undefined;
  values: ValueTracking[];
}

/**
 * `variant_id →` the options it fills, ready to feed `availableUnits()`.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {string[]} variantIds - Variants to read
 * @returns {Promise<Map<string, VariantAvailabilityMatch[]>>} Matches in `product_options` order
 *
 * @description One grouped query for every variant asked for; an unknown id
 * simply has no entry. `option_tracks_stock` comes back NULL when the option
 * has not been migrated yet, which `optionAvailability()` already reads as
 * "the variant's own stock decides".
 */
export async function readVariantAvailability(
  conn: PoolConnection,
  variantIds: string[],
): Promise<Map<string, VariantAvailabilityMatch[]>> {
  const byVariant = new Map<string, VariantAvailabilityMatch[]>();
  if (variantIds.length === 0) return byVariant;

  const [rows] = await conn.query<VariantOptionRow[]>(
    `SELECT vov.variant_id,
            pov.id AS option_value_id,
            po.id AS option_id,
            po.name AS option_name,
            pov.value,
            pov.stock AS value_stock,
            pov.hide_stock AS value_hide_stock,
            po.tracks_stock AS option_tracks_stock
     FROM variant_option_values vov
     JOIN product_option_values pov ON pov.id = vov.option_value_id
     JOIN product_options po ON po.id = pov.option_id
     WHERE vov.variant_id IN (?)
     ORDER BY po.created_at ASC, po.id ASC, pov.created_at ASC, pov.id ASC`,
    [variantIds],
  );

  for (const row of rows) {
    const list = byVariant.get(row.variant_id) ?? [];
    let match = list.find((entry) => entry.option?.id === row.option_id);
    if (!match) {
      match = {
        option: {
          id: row.option_id,
          name: row.option_name,
          tracksStock:
            row.option_tracks_stock === null
              ? true
              : Boolean(row.option_tracks_stock),
        },
        values: [],
      };
      list.push(match);
      byVariant.set(row.variant_id, list);
    }
    match.values.push({
      id: row.option_value_id,
      optionId: row.option_id,
      value: row.value,
      stock: row.value_stock === null ? null : toNumber(row.value_stock),
      hideStock: Boolean(row.value_hide_stock),
    });
  }

  return byVariant;
}

/**
 * How many of one variant may still be sold, option-level counts included.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {ProductVariantAvailabilityRow} variant - The variant's own numbers
 * @returns {Promise<number>} Units that may be sold (0 = sold out)
 */
export async function readVariantUnits(
  conn: PoolConnection,
  variant: ProductVariantAvailabilityRow,
): Promise<number> {
  const matches = await readVariantAvailability(conn, [variant.id]);
  return availableUnits(
    {
      stock: toNumber(variant.stock) ?? 0,
      hideStock: Boolean(variant.hide_stock),
      status: variant.status,
    },
    matches.get(variant.id) ?? [],
  );
}

/**
 * The columns `readVariantUnits()` needs from `product_variants` - or from a
 * wishlist/cart join. Deliberately not a `RowDataPacket`: callers hand over a
 * plain object built from their own row type, so it has to stay structural.
 */
export interface ProductVariantAvailabilityRow {
  id: string;
  stock: number | string | null;
  hide_stock: number | boolean | null;
  status: "active" | "inactive";
}
/**
 * Every line of a cart, with its variant, product and one representative photo.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {string} cartId - `carts.id`
 * @returns {Promise<CartItemView[]>} The lines in the order they were added
 *
 * @description One query joins `cart_items → product_variants → products`. The
 *              photo follows README_THUMBNAILS: the variant's first photo
 *              (`sort_order`, `created_at`, `id`), falling back to the product's
 *              first photo, and `null` when neither exists. A variant whose stock the
 *              manager hid (`hide_stock = 1`) is reported as `available: false` while its
 *              real `stock` count is passed through, and the variant's `min_order_qty` /
 *              `max_order_qty` travel with the line so the UI can bound its stepper.
 */
export async function loadCart(
  conn: PoolConnection,
  cartId: string,
): Promise<CartItemView[]> {
  const [rows] = await conn.query<CartItemRow[]>(
    `SELECT ci.variant_id,
            ci.quantity,
            v.sku,
            v.name AS variant_name,
            v.price,
            v.compare_at_price,
            v.stock,
            v.hide_stock,
            v.min_order_qty,
            v.max_order_qty,
            v.status,
            p.name AS product_name,
            p.code AS product_code,
            COALESCE(
              (SELECT f.url
                 FROM imagekit_files f
                WHERE f.entity_type = 'product_variant'
                  AND f.file_purpose = 'product_variant_image'
                  AND f.entity_id = v.id
                ORDER BY f.sort_order ASC, f.created_at ASC, f.id ASC
                LIMIT 1),
              (SELECT f.url
                 FROM imagekit_files f
                WHERE f.entity_type = 'product'
                  AND f.entity_id = p.id
                ORDER BY f.sort_order ASC, f.created_at ASC, f.id ASC
                LIMIT 1)
            ) AS image_url
       FROM cart_items ci
       JOIN product_variants v ON v.id = ci.variant_id
       JOIN products p ON p.id = v.product_id
      WHERE ci.cart_id = ?
      ORDER BY ci.created_at ASC, ci.id ASC`,
    [cartId],
  );

  const matchesByVariant = await readVariantAvailability(
    conn,
    rows.map((row) => row.variant_id),
  );

  return rows.map((row) => {
    const price = toNumber(row.price) ?? 0;
    const quantity = Number(row.quantity ?? 0);
    const status = row.status === "inactive" ? "inactive" : "active";
    /* A hidden variant, or a colour with nothing left, is sold out as far as
    the shopper is concerned. Same rule as the product page and the cart. */
    const stock = availableUnits(
      {
        stock: Number(row.stock ?? 0),
        hideStock: Boolean(row.hide_stock),
        status,
      },
      matchesByVariant.get(row.variant_id) ?? [],
    );

    return {
      variantId: row.variant_id,
      sku: row.sku,
      productName: row.product_name,
      productCode: row.product_code,
      name: row.variant_name?.trim() || row.product_name,
      imageUrl: row.image_url ?? null,
      price,
      compareAtPrice: toNumber(row.compare_at_price),
      quantity,
      lineTotal: Number((price * quantity).toFixed(2)),
      stock,
      minOrderQty: toNumber(row.min_order_qty),
      maxOrderQty: toNumber(row.max_order_qty),
      status,
      available: status === "active" && stock > 0,
    };
  });
}

/**
 * The single empty cart shape every route returns when the user has no lines.
 * Used by `GET`, the no-cart branches and `DELETE /api/user/cart`.
 */
export function emptyCartPayload(): CartResponse {
  const items: CartItemView[] = [];
  return { ok: true, items, summary: cartTotals(items) };
}

/**
 * Totals for the summary panel: only active, in-stock lines count.
 * Inactive or sold-out lines stay in the list but are priced out.
 */
export function cartTotals(items: CartItemView[]): CartSummary {
  let itemCount = 0;
  let quantity = 0;
  let subtotal = 0;

  for (const item of items) {
    if (!item.available) continue;
    itemCount += 1;
    quantity += item.quantity;
    subtotal += item.lineTotal;
  }

  return { itemCount, quantity, subtotal: Number(subtotal.toFixed(2)) };
}
/**
 * The outcome of adding a variant to a cart.
 *
 * Failures are values, not exceptions, because every caller turns them into a
 * 4xx JSON body and a rollback.
 */
export type AddVariantResult =
  | { ok: true; cartId: string }
  | {
      ok: false;
      status: number;
      code: "MIN_ORDER" | "MAX_ORDER" | "CART_UNAVAILABLE";
      error: string;
    };

/**
 * Adds `quantity` of one variant to the user's active cart, merging into the
 * line that already holds it.
 *
 * @param {PoolConnection} conn - An open connection, inside a transaction
 * @param {string} userId - The trusted session user id
 * @param {Object} variant - The already-validated variant row (`id`, order limits)
 * @param {number} quantity - Units to add (the caller validates stock/status first)
 * @returns {Promise<AddVariantResult>} The cart id, or the failure to report
 *
 * @description The only place that writes `cart_items`. Both the cart API and
 *              `move-to-cart` on the wishlist go through it, so the min/max
 *              bounds and the shared ceiling can never drift between them.
 *              The line is locked `FOR UPDATE` before its quantity is read, so
 *              two tabs adding at once cannot lose an increment.
 */
export async function addVariantToCart(
  conn: PoolConnection,
  userId: string,
  variant: Pick<CartVariantRow, "id" | "min_order_qty" | "max_order_qty">,
  quantity: number,
): Promise<AddVariantResult> {
  const cartId = await resolveUserCart(conn, userId, true);
  if (!cartId) {
    return {
      ok: false,
      status: 500,
      code: "CART_UNAVAILABLE",
      error: "Could not add this item to your cart",
    };
  }

  const [lineRows] = await conn.query<CartQuantityRow[]>(
    `SELECT quantity
       FROM cart_items
      WHERE cart_id = ? AND variant_id = ?
      FOR UPDATE`,
    [cartId, variant.id],
  );

  const current = lineRows[0] ? Number(lineRows[0].quantity ?? 0) : 0;
  const nextQuantity = current + quantity;

  const minOrder = Number(variant.min_order_qty ?? 1);
  if (nextQuantity < minOrder) {
    return {
      ok: false,
      status: 400,
      code: "MIN_ORDER",
      error: `Minimum order for this piece is ${minOrder}`,
    };
  }

  /* The maker's maximum is the only upper bound - stock never caps a line - and
     the shared cart ceiling applies when no maximum was set. */
  const maxOrder =
    variant.max_order_qty === null
      ? MAX_CART_QUANTITY
      : Math.min(Number(variant.max_order_qty), MAX_CART_QUANTITY);
  if (nextQuantity > maxOrder) {
    return {
      ok: false,
      status: 400,
      code: "MAX_ORDER",
      error: `You can order up to ${maxOrder} of this piece at a time`,
    };
  }

  const now = getCurrentDateTime();

  if (lineRows[0]) {
    await conn.execute(
      `UPDATE cart_items
          SET quantity = ?, updated_at = ?
        WHERE cart_id = ? AND variant_id = ?`,
      [nextQuantity, now, cartId, variant.id],
    );
  } else {
    await conn.execute(
      `INSERT INTO cart_items
              (id, cart_id, variant_id, quantity, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [generateULID("cit"), cartId, variant.id, nextQuantity, now, now],
    );
  }

  await touchCart(conn, cartId, now);
  return { ok: true, cartId };
}
