import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";

import type {
  DiscountAppliesTo,
  DiscountConditions,
  DiscountRule,
  DiscountSnapshot,
  PricingBreakdown,
  RedemptionStatus,
} from "../../types/Discount/discount.types";
import type { OrderInvoice } from "../../types/Order/Order.types";
import { applyDiscount, hasDiscountEffect } from "./applyDiscount.util";
import { evaluateDiscountConditions } from "./conditionCheckers.util";
import {
  discountRowConditions,
  parseJsonObject,
  validateDiscountForCart,
  type DiscountRow,
  type PricingBasis,
} from "./discountValidation.util";
import { REDEMPTION_REASON_MAX_LENGTH, USAGE_COUNTED_STATUSES } from "./discount.constants";
import { parseDecimalToPaise, paiseToRupees, paiseToRupeesDecimal } from "./money.util";
import { generateULID } from "../generateULID.util";

export interface DiscountRedemptionRow extends RowDataPacket {
  id: string;
  discount_id: string;
  user_id: string;
  order_id: string;
  applies_to: DiscountAppliesTo;
  amount_before: number | string;
  discount_amount: number | string;
  amount_after: number | string;
  discount_snapshot: unknown;
  status: RedemptionStatus;
  created_at: string;
  updated_at: string | null;
}

export function canTransitionRedemption(
  from: RedemptionStatus | null,
  to: RedemptionStatus,
): boolean {
  if (from === null && to === "reserved") return true;
  if (from === "reserved" && to === "redeemed") return true;
  if (from === "reserved" && to === "released") return true;
  if (from === "redeemed" && to === "refunded") return true;
  return false;
}

/** Coupon fields every invoice surface carries for one order. */
export type OrderCouponFields = {
  discountCode: string | null;
  discountAppliesTo: DiscountAppliesTo | null;
  /** Coupon deduction in rupees. */
  discountAmount: number;
};

interface OrderRedemptionCouponRow extends RowDataPacket {
  order_id: string;
  applies_to: DiscountAppliesTo;
  discount_amount: number | string;
  discount_snapshot: unknown;
}

/** Maps one stored redemption row to the invoice coupon fields. */
export function parseRedemptionCoupon(
  row:
    | Pick<
        OrderRedemptionCouponRow,
        "applies_to" | "discount_amount" | "discount_snapshot"
      >
    | null
    | undefined,
): OrderCouponFields {
  if (!row) {
    return { discountCode: null, discountAppliesTo: null, discountAmount: 0 };
  }
  const snapshot = parseDiscountSnapshot(row.discount_snapshot);
  return {
    discountCode: snapshot.code || null,
    discountAppliesTo: row.applies_to,
    discountAmount: paiseToRupees(Number(row.discount_amount ?? 0)),
  };
}

/**
 * Loads the coupon applied to each order, newest non-released redemption first.
 * Shared by order listings, admin payments and invoice snapshots so all three
 * read the same columns and convert paise the same way.
 */
export async function loadOrderRedemptionCoupons(
  conn: Pool | PoolConnection,
  orderIds: string[],
): Promise<Map<string, OrderCouponFields>> {
  const byOrder = new Map<string, OrderCouponFields>();
  if (orderIds.length === 0) return byOrder;

  const [rows] = await (conn as PoolConnection).query<
    OrderRedemptionCouponRow[]
  >(
    `SELECT order_id, applies_to, discount_amount, discount_snapshot
       FROM discount_redemptions
      WHERE order_id IN (?)
        AND status <> 'released'
      ORDER BY created_at DESC, id DESC`,
    [orderIds],
  );

  for (const row of rows) {
    if (byOrder.has(row.order_id)) continue;
    byOrder.set(row.order_id, parseRedemptionCoupon(row));
  }
  return byOrder;
}

export function parseDiscountSnapshot(value: unknown): DiscountSnapshot {
  const raw = parseJsonObject(value);
  const maxDiscount =
    raw.maxDiscountPaise === null || raw.maxDiscountPaise === undefined
      ? null
      : Number(raw.maxDiscountPaise);
  return {
    id: String(raw.id ?? ""),
    code: String(raw.code ?? ""),
    appliesTo: (raw.appliesTo as DiscountAppliesTo) ?? "items_subtotal",
    valueType: raw.valueType === "flat" ? "flat" : "percent",
    value: Number(raw.value ?? 0),
    maxDiscountPaise: Number.isFinite(maxDiscount) ? maxDiscount : null,
    conditions: parseJsonObject(raw.conditions),
    usageLimit:
      raw.usageLimit === null || raw.usageLimit === undefined
        ? null
        : Number(raw.usageLimit),
    perUserLimit:
      raw.perUserLimit === null || raw.perUserLimit === undefined
        ? null
        : Number(raw.perUserLimit),
    priority: Number(raw.priority ?? 0),
    startsAt: raw.startsAt === null || raw.startsAt === undefined ? null : String(raw.startsAt),
    endsAt: raw.endsAt === null || raw.endsAt === undefined ? null : String(raw.endsAt),
    isActive: Boolean(raw.isActive),
    snapshotAt: String(raw.snapshotAt ?? ""),
  };
}

export function snapshotToRule(snapshot: DiscountSnapshot): DiscountRule {
  return {
    appliesTo: snapshot.appliesTo,
    valueType: snapshot.valueType,
    value: snapshot.value,
    maxDiscountPaise: snapshot.maxDiscountPaise,
  };
}

export function buildDiscountSnapshot(
  row: DiscountRow,
  now: string,
): DiscountSnapshot {
  const maxDiscount =
    row.max_discount === null || row.max_discount === undefined
      ? null
      : Number(row.max_discount);
  return {
    id: row.id,
    code: row.code,
    appliesTo: row.applies_to,
    valueType: row.value_type,
    value: Number(row.value),
    maxDiscountPaise: Number.isFinite(maxDiscount) ? maxDiscount : null,
    conditions: discountRowConditions(row),
    usageLimit:
      row.usage_limit === null || row.usage_limit === undefined
        ? null
        : Number(row.usage_limit),
    perUserLimit:
      row.per_user_limit === null || row.per_user_limit === undefined
        ? null
        : Number(row.per_user_limit),
    priority: Number(row.priority ?? 0),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    isActive: Boolean(row.is_active),
    snapshotAt: now,
  };
}

async function insertRedemptionEvent(
  conn: PoolConnection,
  input: {
    redemptionId: string;
    fromStatus: RedemptionStatus | null;
    toStatus: RedemptionStatus;
    reason: string;
    now: string;
  },
): Promise<void> {
  await conn.query(
    `INSERT INTO discount_redemption_events
            (id, redemption_id, from_status, to_status, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      generateULID("rde"),
      input.redemptionId,
      input.fromStatus,
      input.toStatus,
      input.reason.slice(0, REDEMPTION_REASON_MAX_LENGTH),
      input.now,
    ],
  );
}

export async function selectRedemptionForUpdate(
  conn: PoolConnection,
  orderId: string,
): Promise<DiscountRedemptionRow | null> {
  const [rows] = await conn.query<DiscountRedemptionRow[]>(
    `SELECT id, discount_id, user_id, order_id, applies_to,
            amount_before, discount_amount, amount_after,
            discount_snapshot, status, created_at, updated_at
       FROM discount_redemptions
      WHERE order_id = ?
      LIMIT 1
      FOR UPDATE`,
    [orderId],
  );
  return rows[0] ?? null;
}

async function transitionRedemption(
  conn: PoolConnection,
  row: DiscountRedemptionRow,
  to: RedemptionStatus,
  reason: string,
  now: string,
  allowedFrom: RedemptionStatus[],
): Promise<boolean> {
  if (row.status === to) return false;
  if (!allowedFrom.includes(row.status) || !canTransitionRedemption(row.status, to)) {
    console.warn(
      `[DISCOUNT REDEMPTION] Ignored transition ${row.status} -> ${to} for order ${row.order_id}`,
    );
    return false;
  }

  await conn.query(
    `UPDATE discount_redemptions
        SET status = ?, updated_at = ?
      WHERE id = ?`,
    [to, now, row.id],
  );
  await insertRedemptionEvent(conn, {
    redemptionId: row.id,
    fromStatus: row.status,
    toStatus: to,
    reason,
    now,
  });
  return true;
}

export type ReserveRedemptionResult =
  | {
      ok: true;
      redemptionId: string;
      pricing: PricingBreakdown;
      discountCode: string;
      appliesTo: DiscountAppliesTo;
      discountAmountPaise: number;
    }
  | {
      ok: false;
      reason: string;
      code: string;
      message: string;
      discountCode?: string;
    };

export async function reserveRedemptionForOrder(
  conn: PoolConnection,
  input: {
    discountId: string;
    userId: string;
    orderId: string;
    basis: PricingBasis;
    now: string;
  },
): Promise<ReserveRedemptionResult> {
  const [rows] = await conn.query<DiscountRow[]>(
    `SELECT id, code, applies_to, value_type, value, max_discount,
            conditions, usage_limit, per_user_limit, priority,
            DATE_FORMAT(starts_at, '%Y-%m-%d %H:%i:%s') AS starts_at,
            DATE_FORMAT(ends_at, '%Y-%m-%d %H:%i:%s') AS ends_at,
            is_active, created_at, updated_at
       FROM discounts
      WHERE id = ?
      LIMIT 1
      FOR UPDATE`,
    [input.discountId],
  );
  const discount = rows[0];
  if (!discount) {
    return {
      ok: false,
      reason: "DISCOUNT_NOT_FOUND",
      code: "DISCOUNT_UNAVAILABLE",
      message: "This coupon is no longer available",
    };
  }

  const validation = await validateDiscountForCart(conn, {
    userId: input.userId,
    basis: input.basis,
    discount,
    now: input.now,
    mode: "cart",
    skipLimitCheck: true,
  });
  if (!validation.ok) {
    return {
      ok: false,
      reason: validation.reason,
      code: "DISCOUNT_UNAVAILABLE",
      message: validation.message,
      discountCode: discount.code,
    };
  }

  const pricing = validation.pricing;
  const snapshot = buildDiscountSnapshot(discount, input.now);
  const redemptionId = generateULID("red");

  await conn.query(
    `INSERT INTO discount_redemptions
            (id, discount_id, user_id, order_id, applies_to,
             amount_before, discount_amount, amount_after,
             discount_snapshot, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?)`,
    [
      redemptionId,
      discount.id,
      input.userId,
      input.orderId,
      pricing.appliedComponent ?? discount.applies_to,
      pricing.appliedAmountBeforePaise,
      pricing.appliedDiscountPaise,
      pricing.appliedAmountAfterPaise,
      JSON.stringify(snapshot),
      input.now,
    ],
  );

  await insertRedemptionEvent(conn, {
    redemptionId,
    fromStatus: null,
    toStatus: "reserved",
    reason: "Order placed",
    now: input.now,
  });

  return {
    ok: true,
    redemptionId,
    pricing,
    discountCode: discount.code,
    appliesTo: pricing.appliedComponent ?? discount.applies_to,
    discountAmountPaise: pricing.appliedDiscountPaise,
  };
}

export async function markRedemptionRedeemed(
  conn: PoolConnection,
  input: { orderId: string; reason: string; now: string },
): Promise<boolean> {
  const row = await selectRedemptionForUpdate(conn, input.orderId);
  if (!row) return false;
  return transitionRedemption(
    conn,
    row,
    "redeemed",
    input.reason,
    input.now,
    ["reserved"],
  );
}

export async function releaseRedemption(
  conn: PoolConnection,
  input: { orderId: string; reason: string; now: string },
): Promise<boolean> {
  const row = await selectRedemptionForUpdate(conn, input.orderId);
  if (!row) return false;
  return transitionRedemption(
    conn,
    row,
    "released",
    input.reason,
    input.now,
    ["reserved"],
  );
}

export async function markRedemptionRefunded(
  conn: PoolConnection,
  input: { orderId: string; reason: string; now: string },
): Promise<boolean> {
  const row = await selectRedemptionForUpdate(conn, input.orderId);
  if (!row) return false;
  return transitionRedemption(
    conn,
    row,
    "refunded",
    input.reason,
    input.now,
    ["redeemed"],
  );
}

export type UsageLimitResult =
  | { ok: true }
  | { ok: false; reason: string; code: string; message: string };

export async function checkRedemptionUsageLimit(
  conn: PoolConnection,
  input: { orderId: string },
): Promise<UsageLimitResult> {
  const row = await selectRedemptionForUpdate(conn, input.orderId);
  if (!row || row.status !== "reserved") return { ok: true };

  const snapshot = parseDiscountSnapshot(row.discount_snapshot);
  const statusPlaceholders = USAGE_COUNTED_STATUSES.map(() => "?").join(", ");
  const message =
    "This coupon is no longer available. Remove the coupon from this order and try again.";

  if (snapshot.usageLimit !== null && Number.isFinite(snapshot.usageLimit)) {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total
         FROM discount_redemptions
        WHERE discount_id = ?
          AND status IN (${statusPlaceholders})`,
      [snapshot.id, ...USAGE_COUNTED_STATUSES],
    );
    if (Number(rows[0]?.total ?? 0) >= snapshot.usageLimit) {
      return {
        ok: false,
        reason: "DISCOUNT_USAGE_LIMIT_REACHED",
        code: "DISCOUNT_UNAVAILABLE",
        message,
      };
    }
  }

  if (snapshot.perUserLimit !== null && Number.isFinite(snapshot.perUserLimit)) {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total
         FROM discount_redemptions
        WHERE discount_id = ?
          AND user_id = ?
          AND status IN (${statusPlaceholders})`,
      [snapshot.id, row.user_id, ...USAGE_COUNTED_STATUSES],
    );
    if (Number(rows[0]?.total ?? 0) >= snapshot.perUserLimit) {
      return {
        ok: false,
        reason: "DISCOUNT_USER_LIMIT_REACHED",
        code: "DISCOUNT_UNAVAILABLE",
        message,
      };
    }
  }

  return { ok: true };
}

export type OrderEditSyncResult = {
  pricing: PricingBreakdown;
  discountCode: string | null;
  appliesTo: DiscountAppliesTo | null;
  discountAmountPaise: number;
  released: boolean;
};

export async function syncReservedRedemptionOnOrderEdit(
  conn: PoolConnection,
  input: {
    orderId: string;
    userId: string;
    itemsSubtotalPaise: number;
    deliveryFeePaise: number;
    extraChargesPaise: number;
    now: string;
  },
): Promise<OrderEditSyncResult> {
  const row = await selectRedemptionForUpdate(conn, input.orderId);
  const baseInput = {
    itemsSubtotalPaise: input.itemsSubtotalPaise,
    deliveryFeePaise: input.deliveryFeePaise,
    extraChargesPaise: input.extraChargesPaise,
  };

  if (!row || row.status !== "reserved") {
    const pricing = applyDiscount({ ...baseInput, discount: null });
    return {
      pricing,
      discountCode: null,
      appliesTo: null,
      discountAmountPaise: 0,
      released: false,
    };
  }

  const snapshot = parseDiscountSnapshot(row.discount_snapshot);
  const rule = snapshotToRule(snapshot);
  const conditions: DiscountConditions = snapshot.conditions;

  const conditionResult = await evaluateDiscountConditions(
    conditions,
    {
      conn,
      userId: input.userId,
      itemsSubtotalPaise: input.itemsSubtotalPaise,
      deliveryFeePaise: input.deliveryFeePaise,
      razorpayFeePaise: applyDiscount({ ...baseInput, discount: rule })
        .razorpayFeeGrossPaise,
      now: input.now,
    },
    { mode: "order_edit" },
  );

  const pricing = applyDiscount({ ...baseInput, discount: rule });

  if (!conditionResult.ok || !hasDiscountEffect(pricing)) {
    await transitionRedemption(
      conn,
      row,
      "released",
      "Order edited: coupon no longer applies",
      input.now,
      ["reserved"],
    );
    const noCouponPricing = applyDiscount({ ...baseInput, discount: null });
    return {
      pricing: noCouponPricing,
      discountCode: null,
      appliesTo: null,
      discountAmountPaise: 0,
      released: true,
    };
  }

  const appliesTo = pricing.appliedComponent ?? snapshot.appliesTo;
  await conn.query(
    `UPDATE discount_redemptions
        SET applies_to = ?,
            amount_before = ?,
            discount_amount = ?,
            amount_after = ?,
            updated_at = ?
      WHERE id = ?`,
    [
      appliesTo,
      pricing.appliedAmountBeforePaise,
      pricing.appliedDiscountPaise,
      pricing.appliedAmountAfterPaise,
      input.now,
      row.id,
    ],
  );

  return {
    pricing,
    discountCode: snapshot.code,
    appliesTo,
    discountAmountPaise: pricing.appliedDiscountPaise,
    released: false,
  };
}

export type RemoveOrderDiscountResult =
  | {
      ok: true;
      invoice: OrderInvoice;
      itemsSubTotal: number;
      totalBeforeFee: number;
      grandTotalFeeIncluded: number;
    }
  | { ok: false; status: number; code: string; message: string };

interface LockedUserOrderRow extends RowDataPacket {
  id: string;
  order_status: string;
  payment_status: string;
}

interface OrderAggregateRow extends RowDataPacket {
  items_sub_total: number | string;
  extra_charges: number | string;
  delivery_charges: number | string;
}

export async function removeDiscountFromOrder(
  conn: PoolConnection,
  input: { orderId: string; userId: string; now: string },
): Promise<RemoveOrderDiscountResult> {
  const [orderRows] = await conn.query<LockedUserOrderRow[]>(
    `SELECT id, order_status, payment_status
       FROM orders
      WHERE id = ? AND user_id = ?
      LIMIT 1
      FOR UPDATE`,
    [input.orderId, input.userId],
  );
  const order = orderRows[0];
  if (!order) {
    return { ok: false, status: 404, code: "NOT_FOUND", message: "Order not found" };
  }
  if (order.payment_status === "paid" || order.payment_status === "refunded") {
    return {
      ok: false,
      status: 409,
      code: "ORDER_ALREADY_PAID",
      message: "This order is already paid",
    };
  }
  if (order.order_status !== "pending") {
    return {
      ok: false,
      status: 409,
      code: "ORDER_NOT_EDITABLE",
      message: "Coupon can only be removed while the order is pending",
    };
  }

  const row = await selectRedemptionForUpdate(conn, order.id);
  if (row && row.status === "reserved") {
    await transitionRedemption(
      conn,
      row,
      "released",
      "Coupon removed by shopper",
      input.now,
      ["reserved"],
    );
  }

  const [aggregateRows] = await conn.query<OrderAggregateRow[]>(
    `SELECT COALESCE(SUM(oi.total), 0) AS items_sub_total,
            COALESCE(SUM(oi.extra_charges), 0) AS extra_charges,
            COALESCE(MAX(COALESCE(v.delivery_charges, 0)), 0) AS delivery_charges
       FROM order_items oi
       LEFT JOIN product_variants v ON v.id = oi.variant_id
      WHERE oi.order_id = ?`,
    [order.id],
  );
  const aggregate = aggregateRows[0];
  const itemsSubtotalPaise = parseDecimalToPaise(String(aggregate?.items_sub_total ?? 0));
  const deliveryFeePaise = parseDecimalToPaise(String(aggregate?.delivery_charges ?? 0));
  const extraChargesPaise = parseDecimalToPaise(String(aggregate?.extra_charges ?? 0));

  const pricing = applyDiscount({
    itemsSubtotalPaise,
    deliveryFeePaise,
    extraChargesPaise,
    discount: null,
  });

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
      paiseToRupeesDecimal(0),
      paiseToRupeesDecimal(pricing.razorpayFeeNetPaise),
      paiseToRupeesDecimal(pricing.totalBeforeFeePaise),
      paiseToRupeesDecimal(pricing.grandTotalPaise),
      input.now,
      order.id,
    ],
  );

  const itemsSubTotal = paiseToRupees(pricing.itemsSubtotalPaise);
  const totalBeforeFee = paiseToRupees(pricing.totalBeforeFeePaise);
  const grandTotalFeeIncluded = paiseToRupees(pricing.grandTotalPaise);

  return {
    ok: true,
    itemsSubTotal,
    totalBeforeFee,
    grandTotalFeeIncluded,
    invoice: {
      itemsSubTotal,
      deliveryCharges: paiseToRupees(pricing.deliveryFeePaise),
      discount: 0,
      extraCharges: paiseToRupees(pricing.extraChargesPaise),
      razorpayFee: paiseToRupees(pricing.razorpayFeeNetPaise),
      totalBeforeFee,
      grandTotalFeeIncluded,
      discountCode: null,
      discountAppliesTo: null,
      discountAmount: 0,
    },
  };
}
