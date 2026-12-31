import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";

import { auditLog } from "../../services/AuditLog.service";
import type {
  OrderInvoice,
  OrderStatus,
  PaymentStatus,
} from "../../types/Order/Order.types";
import { syncReservedRedemptionOnOrderEdit } from "../Discount/discountRedemption.util";
import {
  paiseToRupees,
  paiseToRupeesDecimal,
  parseDecimalToPaise,
} from "../Discount/money.util";

/* -------------------------------------------------------------------------- */
/*  Order money recalculation — shared by every pending-order edit            */
/* -------------------------------------------------------------------------- */

export type OrderSummary = {
  itemsSubTotal: number;
  extraCharges: number;
  totalBeforeFee: number;
  grandTotalFeeIncluded: number;
  invoice: OrderInvoice;
  itemCount: number;
  quantity: number;
};

interface OrderAggregateRow extends RowDataPacket {
  item_count: number | string;
  quantity: number | string;
  items_sub_total: number | string;
  extra_charges: number | string;
  delivery_charges: number | string;
}

/** An order row locked `FOR UPDATE` by a manager edit. */
export interface LockedOrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  user_id: string | null;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
  items_sub_total: number | string;
  delivery_charges: number | string;
  discount: number | string;
}

/**
 * Locks and loads an order row inside the caller's transaction.
 *
 * @param {PoolConnection} conn - The open transaction connection
 * @param {string} orderId - `orders.id` to lock
 * @returns {Promise<LockedOrderRow | null>} The locked row, or `null` when no order has that id
 */
export async function lockOrderForUpdate(
  conn: PoolConnection,
  orderId: string,
): Promise<LockedOrderRow | null> {
  const [rows] = await conn.query<LockedOrderRow[]>(
    `SELECT id, order_number, user_id, order_status, payment_status,
            items_sub_total, delivery_charges, discount
       FROM orders
      WHERE id = ?
      LIMIT 1
      FOR UPDATE`,
    [orderId],
  );
  return rows[0] ?? null;
}

/**
 * Writes an order `UPDATE` audit entry and never fails the request.
 *
 * @param {Pool} pool - Database pool used by the audit service
 * @param {string | null} managerId - Manager id from the session, or `null`
 * @param {Object} order - The order the entry belongs to (`id`, `order_number`)
 * @param {string} description - Human audit description
 * @param {Record<string, unknown>} metadata - Extra structured audit fields
 * @returns {Promise<void>} Resolves whether or not the audit write succeeded
 */
export async function logOrderUpdate(
  pool: Pool,
  managerId: string | null,
  order: { id: string; order_number: string },
  description: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  try {
    await auditLog.log(pool, {
      userId: managerId,
      action: "UPDATE",
      entityType: "ORDER",
      entityId: order.id,
      description,
      metadata: {
        orderNumber: order.order_number,
        ...metadata,
      },
    });
  } catch {
    /* audit must never break the response */
  }
}

/**
 * Recomputes and stores an order's totals from its remaining items.
 *
 * `items_sub_total` is goods only (`SUM(oi.total)`). Extra personalization
 * charges from every line are added into `total_before_fee`, and the Razorpay
 * fee is calculated on that pre-fee total:
 *
 * `total_before_fee = items_sub_total + delivery_charges - discount + extra_charges`
 * `razorpay_fee = calculateRazorpayFee(total_before_fee)`
 * `grand_total_fee_included = total_before_fee + razorpay_fee`
 */
export async function recalculateOrderTotals(
  conn: PoolConnection,
  order: { id: string; user_id?: string | null; discount: number | string },
  now: string,
): Promise<OrderSummary> {
  /* One delivery charge per order: the highest charge among the items still
     in it, matching how the order was priced when it was placed. */
  const [rows] = await conn.query<OrderAggregateRow[]>(
    `SELECT COUNT(*) AS item_count,
            COALESCE(SUM(oi.quantity), 0) AS quantity,
            COALESCE(SUM(oi.total), 0) AS items_sub_total,
            COALESCE(SUM(oi.extra_charges), 0) AS extra_charges,
            COALESCE(MAX(COALESCE(v.delivery_charges, 0)), 0) AS delivery_charges
       FROM order_items oi
       LEFT JOIN product_variants v ON v.id = oi.variant_id
      WHERE oi.order_id = ?`,
    [order.id],
  );
  const aggregate = rows[0];
  const itemCount = Number(aggregate?.item_count ?? 0);
  const quantity = Number(aggregate?.quantity ?? 0);
  const itemsSubtotalPaise = parseDecimalToPaise(
    String(aggregate?.items_sub_total ?? 0),
  );
  const extraChargesPaise = parseDecimalToPaise(
    String(aggregate?.extra_charges ?? 0),
  );
  const deliveryFeePaise = parseDecimalToPaise(
    String(aggregate?.delivery_charges ?? 0),
  );

  const sync = await syncReservedRedemptionOnOrderEdit(conn, {
    orderId: order.id,
    userId: order.user_id ?? "",
    itemsSubtotalPaise,
    deliveryFeePaise,
    extraChargesPaise,
    now,
  });
  const pricing = sync.pricing;

  const itemsSubTotal = paiseToRupees(pricing.itemsSubtotalPaise);
  const extraCharges = paiseToRupees(pricing.extraChargesPaise);
  const deliveryCharges = paiseToRupees(pricing.deliveryFeePaise);
  const discount = paiseToRupees(
    pricing.itemsDiscountPaise + pricing.deliveryDiscountPaise,
  );
  const razorpayFee = paiseToRupees(pricing.razorpayFeeNetPaise);
  const totalBeforeFee = paiseToRupees(pricing.totalBeforeFeePaise);
  const grandTotalFeeIncluded = paiseToRupees(pricing.grandTotalPaise);

  await conn.query(
    `UPDATE orders
        SET items_sub_total = ?,
            delivery_charges = ?,
            discount = ?,
            razorpay_fee = ?,
            total_before_fee = ?,
            grand_total_fee_included = ?,
            updated_at = ?
      WHERE id = ?`,
    [
      paiseToRupeesDecimal(pricing.itemsSubtotalPaise),
      paiseToRupeesDecimal(pricing.deliveryFeePaise),
      paiseToRupeesDecimal(
        pricing.itemsDiscountPaise + pricing.deliveryDiscountPaise,
      ),
      paiseToRupeesDecimal(pricing.razorpayFeeNetPaise),
      paiseToRupeesDecimal(pricing.totalBeforeFeePaise),
      paiseToRupeesDecimal(pricing.grandTotalPaise),
      now,
      order.id,
    ],
  );

  return {
    itemsSubTotal,
    extraCharges,
    totalBeforeFee,
    grandTotalFeeIncluded,
    invoice: {
      itemsSubTotal,
      deliveryCharges,
      discount,
      extraCharges,
      razorpayFee,
      totalBeforeFee,
      grandTotalFeeIncluded,
      discountCode: sync.discountCode,
      discountAppliesTo: sync.appliesTo,
      discountAmount: paiseToRupees(sync.discountAmountPaise),
    },
    itemCount,
    quantity,
  };
}
