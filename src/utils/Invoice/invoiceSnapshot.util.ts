import type { Pool, RowDataPacket } from "mysql2/promise";

import type {
  OrderInvoiceSnapshot,
  InvoiceCompany,
} from "../../types/Invoice/invoice.types";
import { toNumber } from "../Formator/toNumber.util";
import {
  loadOrderRedemptionCoupons,
  parseRedemptionCoupon,
} from "../Discount/discountRedemption.util";
import {
  storeName,
  websiteDisplay,
  whatsappNumber,
} from "../main.util";

/** Company details printed on the invoice. Stored in the snapshot. */
export const INVOICE_COMPANY: InvoiceCompany = {
  name: storeName,
  website: websiteDisplay,
  whatsapp: whatsappNumber,
};

interface InvoiceOrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  user_id: string | null;
  created_at: string;
  items_sub_total: number | string;
  delivery_charges: number | string;
  discount: number | string;
  razorpay_fee: number | string;
  total_before_fee: number | string;
  grand_total_fee_included: number | string;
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
  buyer_name: string | null;
  buyer_email: string | null;
  buyer_phone: string | null;
}

interface InvoicePaymentRow extends RowDataPacket {
  gateway_payment_id: string | null;
  method: string | null;
  paid_at: string | null;
}

interface InvoiceItemRow extends RowDataPacket {
  product_name: string;
  variant_name: string | null;
  sku: string;
  price: number | string;
  quantity: number | string;
  total: number | string;
  extra_charges: number | string;
}

/**
 * Builds the immutable invoice snapshot for one paid order.
 *
 * @async
 * @function buildOrderInvoiceSnapshot
 * @description Reads `orders`, the buyer fallback from `users`, the latest
 *              captured `payments` row, the applied coupon redemption (shared
 *              loader) and every `order_items` snapshot, then freezes them
 *              into the plain JSON `OrderInvoiceSnapshot` that
 *              becomes both the job payload and the stored invoice snapshot.
 *              Product, variant, customer and company changes after this point
 *              never change the issued invoice.
 *
 * @param {Pool} pool - The database pool
 * @param {string} orderId - The order id to invoice
 *
 * @returns {Promise<OrderInvoiceSnapshot>} The frozen invoice snapshot
 *
 * @throws {Error} When the order does not exist
 */
export async function buildOrderInvoiceSnapshot(
  pool: Pool,
  orderId: string,
): Promise<OrderInvoiceSnapshot> {
  const [orderRows] = await pool.query<InvoiceOrderRow[]>(
    `SELECT o.id,
            o.order_number,
            o.user_id,
            /* Read UTC DATETIME as plain text; the driver would shift a Date
               object by the server's local time zone. */
            DATE_FORMAT(o.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            o.items_sub_total,
            o.delivery_charges,
            o.discount,
            o.razorpay_fee,
            o.total_before_fee,
            o.grand_total_fee_included,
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
            COALESCE(
              NULLIF(u.full_name, ''),
              NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''),
              NULLIF(TRIM(CONCAT_WS(' ', o.shipping_first_name, o.shipping_last_name)), ''),
              'Customer'
            ) AS buyer_name,
            COALESCE(u.email, o.shipping_email) AS buyer_email,
            COALESCE(u.phone, o.shipping_phone) AS buyer_phone
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
      WHERE o.id = ?
      LIMIT 1`,
    [orderId],
  );

  const order = orderRows[0];
  if (!order) {
    throw new Error(`Order ${orderId} not found`);
  }

  const [paymentRows] = await pool.query<InvoicePaymentRow[]>(
    `SELECT gateway_payment_id, method,
            DATE_FORMAT(paid_at, '%Y-%m-%d %H:%i:%s') AS paid_at
       FROM payments
      WHERE order_id = ? AND status = 'captured'
      ORDER BY paid_at DESC, id DESC
      LIMIT 1`,
    [orderId],
  );
  const payment = paymentRows[0];

  const coupons = await loadOrderRedemptionCoupons(pool, [orderId]);
  const coupon = coupons.get(orderId) ?? parseRedemptionCoupon(null);

  const [itemRows] = await pool.query<InvoiceItemRow[]>(
    `SELECT product_name, variant_name, sku, price, quantity, total, extra_charges
       FROM order_items
      WHERE order_id = ?
      ORDER BY created_at ASC, id ASC`,
    [orderId],
  );

  /* The invoice prints a single money row for personalization extra charges;
     the per-line personalization text itself stays out of the PDF. */
  const extraCharges = Number(
    itemRows
      .reduce((sum, row) => sum + (toNumber(row.extra_charges) ?? 0), 0)
      .toFixed(2),
  );

  const buyerName =
    order.buyer_name?.trim() ||
    `${order.shipping_first_name} ${order.shipping_last_name ?? ""}`.trim() ||
    "Customer";
  const buyerEmail = order.buyer_email ?? "";
  const buyerPhone = order.buyer_phone ?? order.shipping_phone;

  return {
    invoiceNumber: `INV-${order.order_number}`,
    orderId: order.id,
    orderNumber: order.order_number,
    userId: order.user_id,
    orderPlacedAt: order.created_at,
    paidAt: payment?.paid_at ?? null,
    paymentMethod: payment?.method ?? null,
    paymentReference: payment?.gateway_payment_id ?? null,
    buyer: {
      name: buyerName,
      email: buyerEmail,
      phone: buyerPhone,
    },
    shipping: {
      name:
        `${order.shipping_first_name} ${order.shipping_last_name ?? ""}`.trim() ||
        buyerName,
      phone: order.shipping_phone,
      email: order.shipping_email ?? buyerEmail,
      addressLine1: order.shipping_address_line_1,
      addressLine2: order.shipping_address_line_2 ?? "",
      landmark: order.shipping_landmark ?? "",
      city: order.shipping_city,
      state: order.shipping_state,
      postalCode: order.shipping_postal_code,
      country: order.shipping_country ?? "India",
    },
    items: itemRows.map((row) => ({
      productName: row.product_name,
      variantName: row.variant_name?.trim() || null,
      sku: row.sku,
      price: toNumber(row.price) ?? 0,
      quantity: Number(row.quantity ?? 0),
      total: toNumber(row.total) ?? 0,
    })),
    money: {
      itemsSubTotal: toNumber(order.items_sub_total) ?? 0,
      deliveryCharges: toNumber(order.delivery_charges) ?? 0,
      discount: toNumber(order.discount) ?? 0,
      extraCharges,
      razorpayFee: toNumber(order.razorpay_fee) ?? 0,
      totalBeforeFee: toNumber(order.total_before_fee) ?? 0,
      grandTotalFeeIncluded: toNumber(order.grand_total_fee_included) ?? 0,
      ...coupon,
    },
    company: INVOICE_COMPANY,
  };
}
