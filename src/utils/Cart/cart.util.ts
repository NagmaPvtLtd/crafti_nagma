import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import type { CollectionCategoryRef } from "../../types/Collection.types";
import type {
  CartItemView,
  CartResponse,
  CartSummary,
} from "../../types/Cart.types";
import type {
  AppliedCartDiscount,
  CartDiscountNotice,
} from "../../types/Discount/discount.types";
import { EMPTY_PRICING_BREAKDOWN } from "../Discount/discount.constants";
import { applyDiscount } from "../Discount/applyDiscount.util";
import {
  loadCartPricingBasis,
  loadDiscountById,
  validateDiscountForCart,
} from "../Discount/discountValidation.util";
import type { PersonalizationData } from "../../types/Order/Order.types";
import { isDuplicateEntry } from "../Api/apiResponse.util";
import { buildProductHref } from "../Product/productHref.util";
import { MAX_CART_QUANTITY } from "./cartLimit.util";
import { toNumber } from "../Formator/toNumber.util";
import { getCurrentDateTime } from "../ValueFetcher/getDateTime.util";
import { generateULID } from "../generateULID.util";
import { effectiveStockSql } from "../Product/ProductStudio/productStudio.stock.util";
import { availableUnits } from "./stockAvailability.util";
import { normalizePersonalizationData } from "../Order/personalization.util";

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
  personalization_enabled: number | boolean;
  personalization_text_enabled: number | boolean;
  personalization_date_enabled: number | boolean;
  personalization_required: number | boolean;
}

export interface CartQuantityRow extends RowDataPacket {
  quantity: number | string;
}

export interface CartItemIdRow extends RowDataPacket {
  id: string;
}

interface CartItemRow extends RowDataPacket {
  variant_id: string;
  product_id: string;
  quantity: number | string;
  personalization_data: unknown;
  sku: string;
  variant_name: string | null;
  product_name: string;
  product_code: string;
  product_slug: string;
  price: number | string;
  compare_at_price: number | string | null;
  delivery_charges: number | string | null;
  stock: number | string;
  hide_stock: number | boolean;
  min_order_qty: number | string | null;
  max_order_qty: number | string | null;
  status: "active" | "inactive";
  image_url: string | null;
}

/** One category link of a cart line's product, used to build its storefront URL. */
interface CartCategoryRow extends RowDataPacket {
  product_id: string;
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
  parent_name: string | null;
  parent_slug: string | null;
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
    await conn.query(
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
  await conn.query(`UPDATE carts SET updated_at = ? WHERE id = ?`, [
    now,
    cartId,
  ]);
}

export interface LockedCartRow {
  id: string;
  discount_id: string | null;
}

export async function lockCartRow(
  conn: PoolConnection,
  cartId: string,
): Promise<LockedCartRow | null> {
  const [rows] = await conn.query<(RowDataPacket & LockedCartRow)[]>(
    `SELECT id, discount_id
       FROM carts
      WHERE id = ?
      LIMIT 1
      FOR UPDATE`,
    [cartId],
  );
  const row = rows[0];
  if (!row) return null;
  return { id: row.id, discount_id: row.discount_id ?? null };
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
 *              first photo, and `null` when neither exists. `stock` is the effective count
 *              (own, or the sum of the variants it syncs from). A variant whose stock the
 *              manager hid (`hide_stock = 1`) is reported as `available: false` while the
 *              effective `stock` is passed through, and the variant's `min_order_qty` /
 *              `max_order_qty` travel with the line so the UI can bound its stepper.
 */
export async function loadCart(
  conn: PoolConnection,
  cartId: string,
): Promise<CartItemView[]> {
  const [rows] = await conn.query<CartItemRow[]>(
    `SELECT ci.variant_id,
            v.product_id,
            ci.quantity,
            ci.personalization_data,
            v.sku,
            v.name AS variant_name,
            v.price,
            v.compare_at_price,
            v.delivery_charges,
            ${effectiveStockSql("v")} AS stock,
            v.hide_stock,
            v.min_order_qty,
            v.max_order_qty,
            v.status,
            p.name AS product_name,
            p.code AS product_code,
            p.slug AS product_slug,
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

  const productIds = [...new Set(rows.map((row) => row.product_id))];
  const linksByProduct = new Map<string, CartCategoryRow[]>();

  if (productIds.length > 0) {
    const [categoryRows] = await conn.query<CartCategoryRow[]>(
      `SELECT pc.product_id, c.id, c.name, c.slug, c.parent_id,
              par.name AS parent_name, par.slug AS parent_slug
         FROM product_categories pc
         JOIN categories c        ON c.id = pc.category_id
         LEFT JOIN categories par ON par.id = c.parent_id
        WHERE pc.product_id IN (?)
        ORDER BY c.name ASC`,
      [productIds],
    );

    for (const link of categoryRows) {
      const list = linksByProduct.get(link.product_id) ?? [];
      list.push(link);
      linksByProduct.set(link.product_id, list);
    }
  }

  return rows.map((row) => {
    const price = toNumber(row.price) ?? 0;
    const quantity = Number(row.quantity ?? 0);
    const status = row.status === "inactive" ? "inactive" : "active";
    /* A hidden or switched-off variant is sold out as far as the shopper is
    concerned. Same rule as the product page and the add-to-cart route. */
    const stock = availableUnits({
      stock: Number(row.stock ?? 0),
      hideStock: Boolean(row.hide_stock),
      status,
    });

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
      sku: row.sku,
      productName: row.product_name,
      productCode: row.product_code,
      name: row.variant_name?.trim() || row.product_name,
      href: buildProductHref(row.product_slug, category, subcategory, row.sku),
      imageUrl: row.image_url ?? null,
      price,
      compareAtPrice: toNumber(row.compare_at_price),
      deliveryCharges: toNumber(row.delivery_charges) ?? 0,
      quantity,
      lineTotal: Number((price * quantity).toFixed(2)),
      personalizationData: normalizePersonalizationData(row.personalization_data),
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
export function emptyCartPayload(
  notice: CartDiscountNotice | null = null,
): CartResponse {
  const items: CartItemView[] = [];
  return {
    ok: true,
    items,
    summary: cartTotals(items),
    pricing: EMPTY_PRICING_BREAKDOWN,
    discount: null,
    discountRemoved: notice,
  };
}

export async function buildCartPayload(
  conn: PoolConnection,
  input: {
    cartId: string | null;
    userId: string;
    now: string;
    notice?: CartDiscountNotice | null;
  },
): Promise<CartResponse> {
  if (!input.cartId) return emptyCartPayload(input.notice ?? null);

  const items = await loadCart(conn, input.cartId);
  const summary = cartTotals(items);
  const basis = await loadCartPricingBasis(conn, input.cartId);

  const [cartRows] = await conn.query<
    (RowDataPacket & { discount_id: string | null })[]
  >(`SELECT discount_id FROM carts WHERE id = ? LIMIT 1`, [input.cartId]);
  const discountId = cartRows[0]?.discount_id ?? null;

  let pricing = applyDiscount({
    itemsSubtotalPaise: basis.itemsSubtotalPaise,
    deliveryFeePaise: basis.deliveryFeePaise,
    discount: null,
  });
  let discount: AppliedCartDiscount | null = null;
  let discountRemoved: CartDiscountNotice | null = input.notice ?? null;

  if (discountId) {
    const row = await loadDiscountById(conn, discountId);
    if (!row) {
      await conn.query(`UPDATE carts SET discount_id = NULL WHERE id = ?`, [
        input.cartId,
      ]);
      if (!discountRemoved) {
        discountRemoved = {
          reason: "DISCOUNT_NOT_FOUND",
          code: "DISCOUNT_NOT_FOUND",
          message: "Your coupon is no longer available and was removed",
          discountCode: "",
        };
      }
    } else {
      const validation = await validateDiscountForCart(conn, {
        userId: input.userId,
        basis,
        discount: row,
        now: input.now,
        mode: "cart",
      });
      if (validation.ok) {
        pricing = validation.pricing;
        discount = {
          id: row.id,
          code: row.code,
          appliesTo: row.applies_to,
          valueType: row.value_type,
          value: Number(row.value),
          maxDiscountPaise:
            row.max_discount === null || row.max_discount === undefined
              ? null
              : Number(row.max_discount),
          discountAmountPaise: pricing.appliedDiscountPaise,
        };
      } else {
        await conn.query(
          `UPDATE carts SET discount_id = NULL, updated_at = ? WHERE id = ?`,
          [input.now, input.cartId],
        );
        if (!discountRemoved) {
          discountRemoved = {
            reason: validation.reason,
            code: validation.code,
            message: `${validation.message}. Your coupon ${row.code} was removed.`,
            discountCode: row.code,
          };
        }
      }
    }
  }

  return {
    ok: true,
    items,
    summary,
    pricing,
    discount,
    discountRemoved,
  };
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
 * @param {PersonalizationData | null} [personalizationData] - Validated personalization; replaces the existing line's value on re-add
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
  personalizationData: PersonalizationData | null = null,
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
  const personalizationJson = personalizationData
    ? JSON.stringify(personalizationData)
    : null;

  if (lineRows[0]) {
    /* One line per variant: adding the same variant again bumps the quantity and
       replaces the line's personalization with the newly validated value. */
    await conn.query(
      `UPDATE cart_items
          SET quantity = ?, personalization_data = ?, updated_at = ?
        WHERE cart_id = ? AND variant_id = ?`,
      [nextQuantity, personalizationJson, now, cartId, variant.id],
    );
  } else {
    await conn.query(
      `INSERT INTO cart_items
              (id, cart_id, variant_id, quantity, personalization_data, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        generateULID("cit"),
        cartId,
        variant.id,
        nextQuantity,
        personalizationJson,
        now,
        now,
      ],
    );
  }

  await touchCart(conn, cartId, now);
  return { ok: true, cartId };
}
