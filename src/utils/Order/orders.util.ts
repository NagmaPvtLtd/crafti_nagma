import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import type { CollectionCategoryRef } from "../../types/Collection.types";
import type {
  OrderCancelRequestStatus,
  OrderCancelRequestView,
  OrderItemState,
  OrderItemView,
  OrdersResponse,
  OrderStatus,
  OrderView,
  PaymentStatus,
} from "../../types/Order/Order.types";
import { toNumber } from "../Formator/toNumber.util";
import { loadOrderRedemptionCoupons } from "../Discount/discountRedemption.util";
import {
  normalizePersonalizationData,
  normalizePersonalizationStatus,
} from "./personalization.util";
import { buildProductHref } from "../Product/productHref.util";

/* -------------------------------------------------------------------------- */
/*  Row shape                                                                 */
/* -------------------------------------------------------------------------- */

interface OrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  created_at: string;
  updated_at: string | null;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
  paid_at: string | null;
  payment_raw_response: unknown;
  order_refunded: boolean | number;
  upi_id: string | null;
  items_sub_total: number | string;
  delivery_charges: number | string;
  discount: number | string;
  razorpay_fee: number | string;
  total_before_fee: number | string;
  grand_total_fee_included: number | string;
  order_extra_charges: number | string;
  shipping_first_name: string;
  shipping_last_name: string | null;
  shipping_phone: string;
  shopper_email: string | null;
  shipping_address_line_1: string;
  shipping_address_line_2: string | null;
  shipping_landmark: string | null;
  shipping_city: string;
  shipping_state: string;
  shipping_postal_code: string;
  shipping_country: string | null;
  item_id: string | null;
  product_id: string | null;
  variant_id: string | null;
  product_name: string;
  variant_name: string | null;
  sku: string;
  price: number | string;
  quantity: number | string;
  item_total: number | string;
  extra_charges: number | string;
  personalization_data: unknown;
  personalization_status: unknown;
  variant_status: "active" | "inactive" | null;
  product_status: "active" | "inactive" | null;
  live_product_name: string | null;
  live_variant_name: string | null;
  live_product_code: string | null;
  live_product_slug: string | null;
  image_url: string | null;
  has_invoice: number | boolean;
}

/** One `product_reviews` row owned by the shopper, for `hasReview`. */
interface OwnReviewRow extends RowDataPacket {
  variant_id: string;
}

/** One category link of a live product, used to build its storefront URL. */
interface OrderCategoryRow extends RowDataPacket {
  product_id: string;
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
  parent_name: string | null;
  parent_slug: string | null;
}

/** One `order_cancel_requests` row, newest first per order. */
interface CancelRequestRow extends RowDataPacket {
  id: string;
  order_id: string;
  status: OrderCancelRequestStatus;
  reason: string | null;
  decided_at: string | null;
  created_at: string;
}

/** What `buildProductHref` needs for one live product. */
interface HrefBase {
  code: string;
  slug: string;
  category: CollectionCategoryRef | null;
  subcategory: CollectionCategoryRef | null;
}

/* -------------------------------------------------------------------------- */
/*  Reads                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Every order of the signed-in shopper, newest first, with its lines.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {string} userId - The trusted session user id
 * @returns {Promise<OrdersResponse>} `{ ok, orders }`
 *
 * @description One query for the whole page - never one per order. `order_items`
 *              is LEFT JOINed to `product_variants` and `products` on purpose: a
 *              variant can be deleted or switched off after the sale, and the line
 *              must still render. When the live rows are gone the snapshot columns
 *              on `order_items` (`product_name`, `variant_name`, `sku`, `price`,
 *              `total`) are used instead, so the order reads exactly as it was
 *              placed. Photos follow README_THUMBNAILS: the variant's first
 *              photo, falling back to the product's first photo, and `null` when
 *              neither exists. `state` is derived per line so the UI can say why a
 *              line can no longer be opened. `attachCancelRequests` then puts the
 *              newest `order_cancel_requests` row on each order as
 *              `cancelRequest`, so the page knows whether a cancel button, a
 *              waiting note or a refusal belongs on the card.
 */
export async function loadUserOrders(
  conn: PoolConnection,
  userId: string,
): Promise<OrdersResponse> {
  return loadOrders(conn, "WHERE o.user_id = ?", [userId], false, userId);
}

/**
 * Every order in the store, newest first, with its lines.
 *
 * @param {PoolConnection} conn - An open connection
 * @returns {Promise<OrdersResponse>} `{ ok, orders }`
 *
 * @description The same read as `loadUserOrders`, without the shopper filter, so
 *              the staff order queue sees every order. Names, SKUs and prices
 *              still prefer the live product and fall back to the order snapshot
 *              when a piece was removed or switched off. Each order also carries
 *              its newest `order_cancel_requests` row as `cancelRequest`, which
 *              is what the queue shows before a manager approves or rejects it.
 */
export async function loadStoreOrders(
  conn: PoolConnection,
): Promise<OrdersResponse> {
  return loadOrders(conn, "WHERE o.order_refunded = FALSE", [], true);
}

/**
 * Cancelled or rejected paid orders that were marked for a manual refund.
 *
 * @param {PoolConnection} conn - An open connection
 * @returns {Promise<OrdersResponse>} `{ ok, orders }`; refunded rows first-class
 */
export async function loadRefundOrders(
  conn: PoolConnection,
): Promise<OrdersResponse> {
  return loadOrders(conn, "WHERE o.order_refunded = TRUE", [], true);
}

/**
 * One page of orders and their lines.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {string} whereSql - Optional `WHERE` clause (already parameterised)
 * @param {unknown[]} params - Values for the clause
 * @returns {Promise<OrdersResponse>} `{ ok, orders }`
 */
/** Converts a database JSON value into text the client can pretty-print. */
function normalizeRawResponse(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

async function loadOrders(
  conn: PoolConnection,
  whereSql: string,
  params: unknown[],
  includeRawResponse: boolean,
  /** Shopper whose own reviews mark `hasReview`; staff lists pass nothing. */
  reviewUserId?: string,
): Promise<OrdersResponse> {
  const rawResponseSql = includeRawResponse
    ? `(SELECT p.raw_response
          FROM payments p
         WHERE p.order_id = o.id
           AND p.paid_at IS NOT NULL
         ORDER BY p.paid_at DESC, p.id DESC
         LIMIT 1)`
    : "NULL";

  const [rows] = await conn.query<OrderRow[]>(
    `SELECT o.id,
            o.order_number,
            o.created_at,
            o.updated_at,
            o.order_status,
            o.payment_status,
            (SELECT p.paid_at
               FROM payments p
              WHERE p.order_id = o.id
                AND p.paid_at IS NOT NULL
              ORDER BY p.paid_at DESC, p.id DESC
              LIMIT 1) AS paid_at,
            ${rawResponseSql} AS payment_raw_response,
            o.order_refunded,
            u.upi_id,
            COALESCE(u.email, o.shipping_email) AS shopper_email,
            o.items_sub_total,
            o.delivery_charges,
            o.discount,
            o.razorpay_fee,
            o.total_before_fee,
            o.grand_total_fee_included,
            (SELECT COALESCE(SUM(oi2.extra_charges), 0)
               FROM order_items oi2
              WHERE oi2.order_id = o.id) AS order_extra_charges,
            o.shipping_first_name,
            o.shipping_last_name,
            o.shipping_phone,
            o.shipping_address_line_1,
            o.shipping_address_line_2,
            o.shipping_landmark,
            o.shipping_city,
            o.shipping_state,
            o.shipping_postal_code,
            o.shipping_country,
            oi.id            AS item_id,
            oi.product_id,
            oi.variant_id,
            oi.product_name,
            oi.variant_name,
            oi.sku,
            oi.price,
            oi.quantity,
            oi.total         AS item_total,
            oi.extra_charges,
            oi.personalization_data,
            oi.personalization_status,
            v.status         AS variant_status,
            p.status         AS product_status,
            p.name           AS live_product_name,
            v.name           AS live_variant_name,
            p.code           AS live_product_code,
            p.slug           AS live_product_slug,
            EXISTS(
              SELECT 1
                FROM imagekit_files inv
               WHERE inv.entity_type = 'order'
                 AND inv.file_purpose = 'order_invoice_pdf'
                 AND inv.entity_id = o.id
            ) AS has_invoice,
            COALESCE(
              (SELECT f.url
                 FROM imagekit_files f
                WHERE f.entity_type = 'product_variant'
                  AND f.file_purpose = 'product_variant_image'
                  AND f.entity_id = oi.variant_id
                ORDER BY f.sort_order ASC, f.created_at ASC, f.id ASC
                LIMIT 1),
              (SELECT f.url
                 FROM imagekit_files f
                WHERE f.entity_type = 'product'
                  AND f.entity_id = p.id
                ORDER BY f.sort_order ASC, f.created_at ASC, f.id ASC
                LIMIT 1)
            )                AS image_url
       FROM orders o
       LEFT JOIN order_items oi ON oi.order_id = o.id
       LEFT JOIN product_variants v ON v.id = oi.variant_id
       LEFT JOIN products p ON p.id = COALESCE(oi.product_id, v.product_id)
       LEFT JOIN users u ON u.id = o.user_id
      ${whereSql}
      ORDER BY o.created_at DESC, o.id DESC, oi.created_at ASC, oi.id ASC`,
    params,
  );

  const hrefBaseByProduct = await loadHrefBases(conn, rows);
  const reviewedVariantIds = await loadReviewedVariantIds(
    conn,
    reviewUserId,
    rows,
  );

  const orders: OrderView[] = [];
  const byId = new Map<string, OrderView>();

  for (const row of rows) {
    let order = byId.get(row.id);

    if (!order) {
      order = {
        id: row.id,
        orderNumber: row.order_number,
        placedAt: row.created_at,
        updatedAt: row.updated_at ?? null,
        orderStatus: row.order_status,
        paymentStatus: row.payment_status,
        paidAt: row.paid_at ?? null,
        ...(includeRawResponse
          ? { rawResponse: normalizeRawResponse(row.payment_raw_response) }
          : {}),
        orderRefunded: Boolean(row.order_refunded),
        upiId: row.upi_id ?? "",
        itemsSubTotal: toNumber(row.items_sub_total) ?? 0,
        totalBeforeFee: toNumber(row.total_before_fee) ?? 0,
        grandTotalFeeIncluded: toNumber(row.grand_total_fee_included) ?? 0,
        invoice: {
          itemsSubTotal: toNumber(row.items_sub_total) ?? 0,
          deliveryCharges: toNumber(row.delivery_charges) ?? 0,
          discount: toNumber(row.discount) ?? 0,
          extraCharges: toNumber(row.order_extra_charges) ?? 0,
          razorpayFee: toNumber(row.razorpay_fee) ?? 0,
          totalBeforeFee: toNumber(row.total_before_fee) ?? 0,
          grandTotalFeeIncluded:
            toNumber(row.grand_total_fee_included) ?? 0,
        },
        itemCount: 0,
        quantity: 0,
        items: [],
        shipping: {
          name: `${row.shipping_first_name} ${row.shipping_last_name ?? ""}`.trim(),
          phone: row.shipping_phone,
          email: row.shopper_email ?? "",
          addressLine1: row.shipping_address_line_1,
          addressLine2: row.shipping_address_line_2 ?? "",
          landmark: row.shipping_landmark ?? "",
          city: row.shipping_city,
          state: row.shipping_state,
          postalCode: row.shipping_postal_code,
          country: row.shipping_country ?? "India",
        },
        cancelRequest: null,
        hasInvoice: Boolean(row.has_invoice),
      };

      byId.set(row.id, order);
      orders.push(order);
    }

    /* A cart could never hold a line without an item row, but the LEFT JOIN
       means a deleted order item still produces one header-only row. */
    if (!row.item_id) continue;

    const base =
      row.product_id !== null
        ? hrefBaseByProduct.get(row.product_id)
        : undefined;
    const item = mapItem(
      row,
      base,
      row.variant_id !== null && reviewedVariantIds.has(row.variant_id),
    );
    order.items.push(item);
    order.itemCount += 1;
    order.quantity += item.quantity;
  }

  await attachDiscounts(conn, orders);
  await attachCancelRequests(conn, orders);

  return { ok: true, orders };
}

/**
 * Variant ids this shopper has already reviewed, from one query.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {string | undefined} userId - Shopper whose reviews count; staff
 *                                      lists pass nothing and get an empty set
 * @param {OrderRow[]} rows - Every joined order row of the page
 * @returns {Promise<Set<string>>} Reviewed variant ids
 *
 * @description `product_reviews` is unique on `(user_id, variant_id)`, so one
 *              row settles one variant. A hidden (pending) review counts too —
 *              the product page closes its form for a pending review the same
 *              way — which is why `is_hidden` is not filtered here.
 */
async function loadReviewedVariantIds(
  conn: PoolConnection,
  userId: string | undefined,
  rows: OrderRow[],
): Promise<Set<string>> {
  const reviewed = new Set<string>();
  if (!userId) return reviewed;

  const variantIds = [
    ...new Set(
      rows
        .map((row) => row.variant_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (variantIds.length === 0) return reviewed;

  const placeholders = variantIds.map(() => "?").join(", ");
  const [reviewRows] = await conn.query<OwnReviewRow[]>(
    `SELECT variant_id
       FROM product_reviews
      WHERE user_id = ? AND variant_id IN (${placeholders})`,
    [userId, ...variantIds],
  );
  for (const row of reviewRows) reviewed.add(row.variant_id);
  return reviewed;
}

/* -------------------------------------------------------------------------- */
/*  Applied coupons                                                           */
/* -------------------------------------------------------------------------- */

async function attachDiscounts(
  conn: PoolConnection,
  orders: OrderView[],
): Promise<void> {
  if (orders.length === 0) return;

  const coupons = await loadOrderRedemptionCoupons(
    conn,
    orders.map((order) => order.id),
  );

  for (const order of orders) {
    const coupon = coupons.get(order.id);
    if (!coupon) continue;
    order.invoice.discountCode = coupon.discountCode;
    order.invoice.discountAppliesTo = coupon.discountAppliesTo;
    order.invoice.discountAmount = coupon.discountAmount;
  }
}

/* -------------------------------------------------------------------------- */
/*  Cancellation requests                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Puts the newest cancellation request on each order of the page.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {OrderView[]} orders - The orders already built, changed in place
 * @returns {Promise<void>}
 *
 * @description One query for the whole page. Rows are newest first, so the
 *              first row seen for an order is its current request and the
 *              rest are history. `cancelRequest` stays `null` for an order the
 *              shopper never asked about.
 */
async function attachCancelRequests(
  conn: PoolConnection,
  orders: OrderView[],
): Promise<void> {
  if (orders.length === 0) return;

  const [rows] = await conn.query<CancelRequestRow[]>(
    `SELECT id, order_id, status, reason, decided_at, created_at
       FROM order_cancel_requests
      WHERE order_id IN (?)
      ORDER BY created_at DESC, id DESC`,
    [orders.map((order) => order.id)],
  );

  const byOrder = new Map<string, CancelRequestRow>();
  for (const row of rows) {
    if (!byOrder.has(row.order_id)) byOrder.set(row.order_id, row);
  }

  for (const order of orders) {
    const found = byOrder.get(order.id);
    if (!found) continue;

    const request: OrderCancelRequestView = {
      id: found.id,
      status: found.status,
      reason: found.reason,
      requestedAt: found.created_at,
      decidedAt: found.decided_at,
    };
    order.cancelRequest = request;
  }
}

/* -------------------------------------------------------------------------- */
/*  Mapping                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * One order line, preferring the live product/variant and falling back to the
 * snapshot stored on the order.
 *
 * @param {OrderRow} row - One joined row
 * @returns {OrderItemView} The line as the order list renders it
 */
function mapItem(
  row: OrderRow,
  base: HrefBase | undefined,
  hasReview: boolean,
): OrderItemView {
  const productGone = row.product_status === null;
  const variantGone = row.variant_status === null;

  const state: OrderItemState =
    productGone || variantGone
      ? "deleted"
      : row.product_status !== "active" || row.variant_status !== "active"
        ? "unavailable"
        : "available";

  const reason =
    state === "deleted" || state === "unavailable" ? "Not available" : null;

  /* Only a live, active piece may supply display data. A switched-off or
     deleted one falls back to what the order stored, so the line never shows a
     name the shopper could not have bought. */
  const live = state === "available";

  return {
    id: row.item_id ?? "",
    productId: row.product_id,
    variantId: row.variant_id,
    productName: live
      ? row.live_product_name?.trim() || row.product_name
      : row.product_name,
    variantName: live ? row.live_variant_name ?? row.variant_name : row.variant_name,
    sku: row.sku,
    hasReview,
    imageUrl: live ? row.image_url : null,
    href:
      live && base
        ? buildProductHref(base.slug, base.category, base.subcategory, row.sku)
        : null,
    price: toNumber(row.price) ?? 0,
    quantity: Number(row.quantity ?? 0),
    total: toNumber(row.item_total) ?? 0,
    extraCharges: toNumber(row.extra_charges) ?? 0,
    personalizationData: normalizePersonalizationData(row.personalization_data),
    personalizationStatus: normalizePersonalizationStatus(row.personalization_status),
    state,
    reason,
  };
}

/* -------------------------------------------------------------------------- */
/*  Links                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * The storefront URL parts for every live product on the page.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {OrderRow[]} rows - The joined order rows
 * @returns {Promise<Map<string, HrefBase>>} Product id → code and category chain
 *
 * @description The product page lives at
 *              `/collections/[category]/[subcategory]/[code]`, so the URL cannot
 *              be built from `order_items` alone. One query loads the category
 *              links of every live product; deleted or switched-off products are
 *              skipped, which leaves their lines unlinked. The category pick
 *              matches the wishlist: a subcategory link wins and its parent
 *              becomes the category, otherwise the root link is the category.
 */
async function loadHrefBases(
  conn: PoolConnection,
  rows: OrderRow[],
): Promise<Map<string, HrefBase>> {
  const codes = new Map<string, string>();
  const slugs = new Map<string, string>();

  for (const row of rows) {
    if (
      row.product_id &&
      row.live_product_code &&
      row.live_product_slug &&
      row.product_status === "active" &&
      row.variant_status === "active"
    ) {
      codes.set(row.product_id, row.live_product_code);
      slugs.set(row.product_id, row.live_product_slug);
    }
  }

  const bases = new Map<string, HrefBase>();
  if (codes.size === 0) return bases;

  const [categoryRows] = await conn.query<OrderCategoryRow[]>(
    `SELECT pc.product_id, c.id, c.name, c.slug, c.parent_id,
            par.name AS parent_name, par.slug AS parent_slug
       FROM product_categories pc
       JOIN categories c        ON c.id = pc.category_id
       LEFT JOIN categories par ON par.id = c.parent_id
      WHERE pc.product_id IN (?)
      ORDER BY c.name ASC`,
    [[...codes.keys()]],
  );

  const linksByProduct = new Map<string, OrderCategoryRow[]>();
  for (const link of categoryRows) {
    const list = linksByProduct.get(link.product_id) ?? [];
    list.push(link);
    linksByProduct.set(link.product_id, list);
  }

  for (const [productId, code] of codes) {
    const links = linksByProduct.get(productId) ?? [];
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

    bases.set(productId, {
      code,
      slug: slugs.get(productId) ?? code,
      category,
      subcategory,
    });
  }

  return bases;
}
