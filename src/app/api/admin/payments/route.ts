import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../lib/Database/main.db";
import type { OrderStatus, PaymentStatus } from "../../../../types/Order/Order.types";
import type {
  AdminPaymentItem,
  AdminPaymentRow,
  AdminPaymentsListResponse,
  AdminPaymentsSummary,
  PaymentGatewayStatus,
} from "../../../../types/Payment/payment.types";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../utils/Api/apiResponse.util";
import { requireAdmin } from "../../../../utils/Auth/Auth.requireRole.util";
import {
  loadOrderRedemptionCoupons,
  type OrderCouponFields,
} from "../../../../utils/Discount/discountRedemption.util";
import { toNumber } from "../../../../utils/Formator/toNumber.util";
import { adminPaymentsListQuerySchema } from "../../../../utils/zod/admin/payments.zod";

/** Best available buyer name: account name, then shipping name, then email. */
const BUYER_NAME_EXPR =
  "COALESCE(NULLIF(u.full_name, ''), NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), NULLIF(TRIM(CONCAT_WS(' ', o.shipping_first_name, o.shipping_last_name)), ''), u.email, o.shipping_email, 'Unknown buyer')";

interface PaymentListRow extends RowDataPacket {
  id: string;
  order_id: string;
  order_number: string;
  has_invoice: number | boolean;
  order_status: OrderStatus;
  order_payment_status: PaymentStatus;
  buyer_name: string | null;
  buyer_email: string | null;
  buyer_phone: string | null;
  gateway: string;
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  amount: number | string;
  currency: string;
  status: PaymentGatewayStatus;
  method: string | null;
  failure_reason: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string | null;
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
  shipping_email: string | null;
  shipping_address_line_1: string;
  shipping_address_line_2: string | null;
  shipping_landmark: string | null;
  shipping_city: string;
  shipping_state: string;
  shipping_postal_code: string;
  shipping_country: string | null;
}

interface OrderItemRow extends RowDataPacket {
  id: string;
  order_id: string;
  product_name: string;
  variant_name: string | null;
  sku: string;
  price: number | string;
  quantity: number | string;
  total: number | string;
}

interface CountRow extends RowDataPacket {
  total: number | string;
}

interface SummaryRow extends RowDataPacket {
  captured_count: number | string | null;
  captured_amount: number | string | null;
  refunded_count: number | string | null;
  refunded_amount: number | string | null;
  pending_count: number | string | null;
  failed_count: number | string | null;
}

/**
 * Lists payments with order, buyer, Razorpay details and invoice data.
 *
 * @async
 * @function GET
 * @description Admin-only read (admin and super_admin) over `payments` joined
 *              to `orders` and the buyer's `users` row, newest first. Every row
 *              carries the order money breakdown, shipping snapshot and line
 *              items, so the page can show the full invoice beside the Razorpay
 *              ids, method, status, refund and failure data. `summary` is
 *              computed over the whole `payments` table and ignores search and
 *              status: captured money counts `captured` plus `refunded` rows,
 *              refunded money sums `amount` for `refunded` rows, and net earned
 *              is the difference. Each invoice also carries the order's coupon
 *              details read from `discount_redemptions` (rows not `released`):
 *              `discountCode`, `discountAppliesTo` and `discountAmount` in
 *              rupees. Read-only: no writes, no transaction.
 *
 * @param {NextRequest} req - The incoming HTTP request with query parameters
 *
 * @query {string} [search] - Matches payment id, order id/number, Razorpay ids,
 *              status, method, buyer name/email/phone (max 100 chars, default: "")
 * @query {string} [status] - `all` (default), `captured`, `refunded`, `failed`
 *              or `pending` (which matches `created` and `authorized`)
 * @query {number} [page] - Page to return (1-10000, default: 1)
 * @query {number} [limit] - Rows per page (1-100, default: 25)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - generatedAt: server timestamp of the response
 *   - query: the `search`, `status`, `page` and `limit` actually applied
 *   - pagination: `page`, `limit`, `total` and `totalPages`
 *   - summary: `capturedCount`, `capturedAmount`, `refundedCount`,
 *              `refundedAmount`, `netEarned`, `pendingCount` and `failedCount`
 *   - payments: rows with `id`, `orderId`, `orderNumber`, `orderStatus`,
 *               `orderPaymentStatus`, `buyer`, `gateway`, `gatewayOrderId`,
 *               `gatewayPaymentId`, `amount`, `currency`, `status`, `method`,
 *               `failureReason`, `paidAt`, `createdAt`, `updatedAt`, `invoice`,
 *               `shipping` and `items`; `invoice` holds `itemsSubTotal`,
 *               `deliveryCharges`, `discount`, `extraCharges`, `razorpayFee`,
 *               `totalBeforeFee`, `grandTotalFeeIncluded` (in rupees) plus
 *               `discountCode`, `discountAppliesTo` and `discountAmount`
 *
 * @throws {400} Validation failed - unknown `status`, `page`/`limit` out of range,
 *               or `search` longer than 100 characters
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked session
 * @throws {403} Forbidden - role below admin
 * @throws {403} Account is not active - banned or suspended account
 * @throws {500} `SERVER_ERROR` - database failure while counting or reading
 *               `payments`, `orders`, `users`, `order_items` or `discount_redemptions`
 *
 * @description Workflow:
 *   1. Require an admin with `requireAdmin()` and return the guard response when it fails
 *   2. Read `search`, `status`, `page` and `limit`; treat blanks as not sent
 *   3. Validate with `adminPaymentsListQuerySchema`; invalid input returns 400 Validation failed
 *   4. Initialize the database pool with `getPool()`
 *   5. Build the `WHERE` list from the search across payment/order/Razorpay/buyer columns and the status filter
 *   6. Count matching rows from `payments` JOIN `orders` LEFT JOIN `users`
 *   7. Read the page slice with the order breakdown, shipping snapshot and buyer display fields
 *   8. Load `order_items` for every order on the page and group them by `order_id`
 *   9. Load the `discount_redemptions` rows with `status <> 'released'` for those
 *      orders and keep each order's coupon code, component and discount amount
 *   10. Read whole-table summary totals and counts from `payments`
 *   11. Map each row to `AdminPaymentRow` with numeric money fields and the coupon
 *       fields inside `invoice`
 *   12. Return 200 `no-store` JSON with `ok`, `generatedAt`, `query`, `pagination`, `summary` and `payments`
 *   13. Return 500 `SERVER_ERROR` when a database query fails
 */
export async function GET(req: NextRequest) {
  const guard = await requireAdmin({ label: "GET /api/admin/payments" });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const statusRaw = (url.searchParams.get("status") ?? "").trim();
  const pageRaw = (url.searchParams.get("page") ?? "").trim();
  const limitRaw = (url.searchParams.get("limit") ?? "").trim();

  const parsed = adminPaymentsListQuerySchema.safeParse({
    search: (url.searchParams.get("search") ?? "").trim(),
    ...(statusRaw ? { status: statusRaw } : {}),
    ...(pageRaw ? { page: pageRaw } : {}),
    ...(limitRaw ? { limit: limitRaw } : {}),
  });

  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const { search, status, page, limit } = parsed.data;
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: unknown[] = [];

  if (search) {
    const like = `%${search}%`;
    where.push(
      `(
        p.id LIKE ?
        OR p.order_id LIKE ?
        OR o.order_number LIKE ?
        OR p.gateway_order_id LIKE ?
        OR p.gateway_payment_id LIKE ?
        OR p.status LIKE ?
        OR p.method LIKE ?
        OR ${BUYER_NAME_EXPR} LIKE ?
        OR u.email LIKE ?
        OR u.phone LIKE ?
        OR o.shipping_email LIKE ?
        OR o.shipping_phone LIKE ?
      )`,
    );
    params.push(like, like, like, like, like, like, like, like, like, like, like, like);
  }

  if (status === "pending") {
    where.push("p.status IN ('created', 'authorized')");
  } else if (status === "captured_refunded") {
    where.push("p.status IN ('captured', 'refunded')");
  } else if (status !== "all") {
    where.push("p.status = ?");
    params.push(status);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  try {
    const pool = await getPool();

    const [countRows] = await pool.query<CountRow[]>(
      `SELECT COUNT(*) AS total
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         LEFT JOIN users u ON u.id = o.user_id
         ${whereSql}`,
      params,
    );
    const total = Number(countRows[0]?.total ?? 0);

    const [rows] = await pool.query<PaymentListRow[]>(
      `SELECT p.id,
              p.order_id,
              p.gateway,
              p.gateway_order_id,
              p.gateway_payment_id,
              p.amount,
              p.currency,
              p.status,
              p.method,
              p.failure_reason,
              p.paid_at,
              p.created_at,
              p.updated_at,
              o.order_number,
              EXISTS(
                SELECT 1
                  FROM imagekit_files inv
                 WHERE inv.entity_type = 'order'
                   AND inv.file_purpose = 'order_invoice_pdf'
                   AND inv.entity_id = p.order_id
              ) AS has_invoice,
              o.order_status,
              o.payment_status AS order_payment_status,
              o.items_sub_total,
              o.delivery_charges,
              o.discount,
              o.razorpay_fee,
              o.total_before_fee,
              o.grand_total_fee_included,
              (SELECT COALESCE(SUM(oi.extra_charges), 0)
                 FROM order_items oi
                WHERE oi.order_id = o.id) AS order_extra_charges,
              o.shipping_first_name,
              o.shipping_last_name,
              o.shipping_phone,
              o.shipping_email,
              o.shipping_address_line_1,
              o.shipping_address_line_2,
              o.shipping_landmark,
              o.shipping_city,
              o.shipping_state,
              o.shipping_postal_code,
              o.shipping_country,
              ${BUYER_NAME_EXPR} AS buyer_name,
              COALESCE(u.email, o.shipping_email) AS buyer_email,
              COALESCE(u.phone, o.shipping_phone) AS buyer_phone
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         LEFT JOIN users u ON u.id = o.user_id
         ${whereSql}
        ORDER BY p.created_at DESC, p.id DESC
        LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );

    const orderIds = [...new Set(rows.map((row) => row.order_id))];
    const itemsByOrder = new Map<string, AdminPaymentItem[]>();
    const discountByOrder = new Map<string, OrderCouponFields>();

    if (orderIds.length > 0) {
      const coupons = await loadOrderRedemptionCoupons(pool, orderIds);
      for (const [orderId, coupon] of coupons) {
        discountByOrder.set(orderId, coupon);
      }

      const [itemRows] = await pool.query<OrderItemRow[]>(
        `SELECT id, order_id, product_name, variant_name, sku, price, quantity, total
           FROM order_items
          WHERE order_id IN (?)
          ORDER BY created_at ASC, id ASC`,
        [orderIds],
      );

      for (const item of itemRows) {
        const list = itemsByOrder.get(item.order_id) ?? [];
        list.push({
          id: item.id,
          productName: item.product_name,
          variantName: item.variant_name,
          sku: item.sku,
          price: toNumber(item.price) ?? 0,
          quantity: Number(item.quantity ?? 0),
          total: toNumber(item.total) ?? 0,
        });
        itemsByOrder.set(item.order_id, list);
      }
    }

    const [summaryRows] = await pool.query<SummaryRow[]>(
      `SELECT
         SUM(CASE WHEN p.status IN ('captured', 'refunded') THEN 1 ELSE 0 END) AS captured_count,
         COALESCE(SUM(CASE WHEN p.status IN ('captured', 'refunded') THEN p.amount ELSE 0 END), 0) AS captured_amount,
         SUM(CASE WHEN p.status = 'refunded' THEN 1 ELSE 0 END) AS refunded_count,
         COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN o.total_before_fee ELSE 0 END), 0) AS refunded_amount,
         SUM(CASE WHEN p.status IN ('created', 'authorized') THEN 1 ELSE 0 END) AS pending_count,
         SUM(CASE WHEN p.status = 'failed' THEN 1 ELSE 0 END) AS failed_count
       FROM payments p
       JOIN orders o ON o.id = p.order_id`,
    );
    const summaryRow = summaryRows[0];

    const capturedAmount = Number(
      (toNumber(summaryRow?.captured_amount) ?? 0).toFixed(2),
    );
    const refundedAmount = Number(
      (toNumber(summaryRow?.refunded_amount) ?? 0).toFixed(2),
    );

    const summary: AdminPaymentsSummary = {
      capturedCount: Number(summaryRow?.captured_count ?? 0),
      capturedAmount,
      refundedCount: Number(summaryRow?.refunded_count ?? 0),
      refundedAmount,
      netEarned: Number((capturedAmount - refundedAmount).toFixed(2)),
      pendingCount: Number(summaryRow?.pending_count ?? 0),
      failedCount: Number(summaryRow?.failed_count ?? 0),
    };

    const payments: AdminPaymentRow[] = rows.map((row) => ({
      id: row.id,
      orderId: row.order_id,
      orderNumber: row.order_number,
      hasInvoice: Boolean(row.has_invoice),
      orderStatus: row.order_status,
      orderPaymentStatus: row.order_payment_status,
      buyer: {
        name: row.buyer_name ?? "Unknown buyer",
        email: row.buyer_email,
        phone: row.buyer_phone,
      },
      gateway: row.gateway,
      gatewayOrderId: row.gateway_order_id,
      gatewayPaymentId: row.gateway_payment_id,
      amount: toNumber(row.amount) ?? 0,
      currency: row.currency,
      status: row.status,
      method: row.method,
      failureReason: row.failure_reason,
      paidAt: row.paid_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      invoice: (() => {
        const redemption = discountByOrder.get(row.order_id);
        return {
          itemsSubTotal: toNumber(row.items_sub_total) ?? 0,
          deliveryCharges: toNumber(row.delivery_charges) ?? 0,
          discount: toNumber(row.discount) ?? 0,
          extraCharges: toNumber(row.order_extra_charges) ?? 0,
          razorpayFee: toNumber(row.razorpay_fee) ?? 0,
          totalBeforeFee: toNumber(row.total_before_fee) ?? 0,
          grandTotalFeeIncluded: toNumber(row.grand_total_fee_included) ?? 0,
          discountCode: redemption?.discountCode ?? null,
          discountAppliesTo: redemption?.discountAppliesTo ?? null,
          discountAmount: redemption?.discountAmount ?? 0,
        };
      })(),
      shipping: {
        name: `${row.shipping_first_name} ${row.shipping_last_name ?? ""}`.trim(),
        phone: row.shipping_phone,
        addressLine1: row.shipping_address_line_1,
        addressLine2: row.shipping_address_line_2 ?? "",
        landmark: row.shipping_landmark ?? "",
        city: row.shipping_city,
        state: row.shipping_state,
        postalCode: row.shipping_postal_code,
        country: row.shipping_country ?? "India",
      },
      items: itemsByOrder.get(row.order_id) ?? [],
    }));

    const payload: AdminPaymentsListResponse = {
      ok: true,
      generatedAt: new Date().toISOString(),
      query: { search, status, page, limit },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      summary,
      payments,
    };

    return noStore(payload);
  } catch (err) {
    console.error("[ADMIN PAYMENTS - GET]", err);
    return apiError(500, "SERVER_ERROR", "Could not load the payments");
  }
}
