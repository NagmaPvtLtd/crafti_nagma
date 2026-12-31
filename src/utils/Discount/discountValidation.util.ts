import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";

import type {
  CartDiscountNotice,
  DiscountAppliesTo,
  DiscountConditions,
  DiscountRule,
  DiscountValueType,
  PricingBreakdown,
} from "../../types/Discount/discount.types";
import { setting } from "../../services/Setting.service";
import { MIN_PAYABLE_PAISE, USAGE_COUNTED_STATUSES } from "./discount.constants";
import {
  applyDiscount,
  hasDiscountEffect,
} from "./applyDiscount.util";
import {
  evaluateDiscountConditions,
  validateDiscountConditions,
} from "./conditionCheckers.util";
import { paiseToRupeesDecimal, parseDecimalToPaise } from "./money.util";
import { effectiveStockSql } from "../Product/ProductStudio/productStudio.stock.util";
import { availableUnits } from "../Cart/stockAvailability.util";
import { generateULID } from "../generateULID.util";
import { getCurrentDateTime } from "../ValueFetcher/getDateTime.util";

export interface DiscountRow extends RowDataPacket {
  id: string;
  code: string;
  applies_to: DiscountAppliesTo;
  value_type: DiscountValueType;
  value: number | string;
  max_discount: number | string | null;
  conditions: unknown;
  usage_limit: number | string | null;
  per_user_limit: number | string | null;
  priority: number | string;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean | number;
  created_at: string;
  updated_at: string | null;
}

export type PricingBasis = {
  itemsSubtotalPaise: number;
  deliveryFeePaise: number;
  hasAvailableLines: boolean;
};

export type DiscountValidationFailure = {
  ok: false;
  reason: string;
  code: string;
  message: string;
  details?: Record<string, number | string>;
};

export type DiscountValidationSuccess = {
  ok: true;
  discount: DiscountRow;
  pricing: PricingBreakdown;
};

export type DiscountValidationResult =
  | DiscountValidationSuccess
  | DiscountValidationFailure;

export interface CartDiscountIdRow extends RowDataPacket {
  id: string;
  discount_id: string | null;
}

interface CartBasisRow extends RowDataPacket {
  quantity: number | string;
  price: number | string;
  delivery_charges: number | string | null;
  stock: number | string;
  hide_stock: number | boolean;
  status: "active" | "inactive";
}

export function normalizeDiscountCode(code: string): string {
  return String(code ?? "").trim().toUpperCase();
}

export function parseJsonObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function discountRowToRule(row: DiscountRow): DiscountRule {
  const maxDiscount =
    row.max_discount === null || row.max_discount === undefined
      ? null
      : Number(row.max_discount);
  return {
    appliesTo: row.applies_to,
    valueType: row.value_type,
    value: Number(row.value),
    maxDiscountPaise: Number.isFinite(maxDiscount) ? maxDiscount : null,
  };
}

export function discountRowConditions(row: DiscountRow): DiscountConditions {
  return parseJsonObject(row.conditions);
}

const DISCOUNT_COLUMNS = `id, code, applies_to, value_type, value, max_discount,
       conditions, usage_limit, per_user_limit, priority,
       DATE_FORMAT(starts_at, '%Y-%m-%d %H:%i:%s') AS starts_at,
       DATE_FORMAT(ends_at, '%Y-%m-%d %H:%i:%s') AS ends_at,
       is_active, created_at, updated_at`;

export async function loadDiscountById(
  conn: PoolConnection,
  discountId: string,
): Promise<DiscountRow | null> {
  const [rows] = await conn.query<DiscountRow[]>(
    `SELECT ${DISCOUNT_COLUMNS}
       FROM discounts
      WHERE id = ?
      LIMIT 1`,
    [discountId],
  );
  return rows[0] ?? null;
}

export async function loadDiscountByCode(
  conn: PoolConnection,
  code: string,
): Promise<DiscountRow | null> {
  const [rows] = await conn.query<DiscountRow[]>(
    `SELECT ${DISCOUNT_COLUMNS}
       FROM discounts
      WHERE code = ?
      LIMIT 1`,
    [code],
  );
  return rows[0] ?? null;
}

export async function loadCartPricingBasis(
  conn: PoolConnection,
  cartId: string,
): Promise<PricingBasis> {
  const [rows] = await conn.query<CartBasisRow[]>(
    `SELECT ci.quantity,
            v.price,
            v.delivery_charges,
            ${effectiveStockSql("v")} AS stock,
            v.hide_stock,
            v.status
       FROM cart_items ci
       JOIN product_variants v ON v.id = ci.variant_id
      WHERE ci.cart_id = ?`,
    [cartId],
  );

  let itemsSubtotalPaise = 0;
  let deliveryFeePaise = 0;
  let hasAvailableLines = false;

  for (const row of rows) {
    const status: "active" | "inactive" =
      row.status === "inactive" ? "inactive" : "active";
    const units = availableUnits({
      stock: Number(row.stock ?? 0),
      hideStock: Boolean(row.hide_stock),
      status,
    });
    if (units <= 0) continue;

    hasAvailableLines = true;
    const quantity = Number(row.quantity ?? 0);
    const pricePaise = parseDecimalToPaise(row.price);
    itemsSubtotalPaise += pricePaise * quantity;
    const deliveryPaise = parseDecimalToPaise(row.delivery_charges ?? 0);
    if (deliveryPaise > deliveryFeePaise) deliveryFeePaise = deliveryPaise;
  }

  return { itemsSubtotalPaise, deliveryFeePaise, hasAvailableLines };
}

async function countRedemptions(
  conn: PoolConnection,
  discountId: string,
  userId: string | null,
): Promise<number> {
  const statusPlaceholders = USAGE_COUNTED_STATUSES.map(() => "?").join(", ");
  const params: unknown[] = [discountId, ...USAGE_COUNTED_STATUSES];
  let userClause = "";
  if (userId !== null) {
    userClause = " AND user_id = ?";
    params.push(userId);
  }

  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total
       FROM discount_redemptions
      WHERE discount_id = ?
        AND status IN (${statusPlaceholders})${userClause}`,
    params,
  );
  return Number(rows[0]?.total ?? 0);
}

export async function validateDiscountForCart(
  conn: PoolConnection,
  input: {
    userId: string;
    basis: PricingBasis;
    discount: DiscountRow;
    now: string;
    mode: "cart" | "order_edit";
    skipLimitCheck?: boolean;
  },
): Promise<DiscountValidationResult> {
  const { userId, basis, discount, now, mode } = input;
  const skipLimitCheck = input.skipLimitCheck ?? false;

  if (!Boolean(discount.is_active)) {
    return {
      ok: false,
      reason: "DISCOUNT_INACTIVE",
      code: "DISCOUNT_INACTIVE",
      message: "This coupon is not active",
    };
  }

  if (discount.starts_at && now < discount.starts_at) {
    return {
      ok: false,
      reason: "DISCOUNT_NOT_STARTED",
      code: "DISCOUNT_NOT_STARTED",
      message: "This coupon is not active yet",
    };
  }

  if (discount.ends_at && now > discount.ends_at) {
    return {
      ok: false,
      reason: "DISCOUNT_EXPIRED",
      code: "DISCOUNT_EXPIRED",
      message: "This coupon has expired",
    };
  }

  const conditions = discountRowConditions(discount);
  const validatedConditions = validateDiscountConditions(conditions);
  if (!validatedConditions.ok) {
    return {
      ok: false,
      reason: validatedConditions.code,
      code: "DISCOUNT_CONDITION_FAILED",
      message: "This coupon is not valid",
    };
  }

  const rule = discountRowToRule(discount);
  const basePricing = applyDiscount({
    itemsSubtotalPaise: basis.itemsSubtotalPaise,
    deliveryFeePaise: basis.deliveryFeePaise,
    discount: rule,
  });

  const conditionResult = await evaluateDiscountConditions(
    validatedConditions.conditions,
    {
      conn,
      userId,
      itemsSubtotalPaise: basis.itemsSubtotalPaise,
      deliveryFeePaise: basis.deliveryFeePaise,
      razorpayFeePaise: basePricing.razorpayFeeGrossPaise,
      now,
    },
    { mode },
  );

  if (!conditionResult.ok) {
    const minSubtotalPaise = Number(conditionResult.details?.minSubtotalPaise ?? 0);
    const itemsSubtotalPaise = Number(conditionResult.details?.itemsSubtotalPaise ?? 0);
    let message = "This coupon does not apply to your cart";
    if (conditionResult.code === "MIN_SUBTOTAL") {
      const shortfallPaise = Math.max(0, minSubtotalPaise - itemsSubtotalPaise);
      message =
        shortfallPaise > 0
          ? `This coupon needs a minimum order of ₹${paiseToRupeesDecimal(minSubtotalPaise)}. Add ₹${paiseToRupeesDecimal(shortfallPaise)} more to use it.`
          : `This coupon needs a minimum order of ₹${paiseToRupeesDecimal(minSubtotalPaise)}.`;
    } else if (conditionResult.code === "NEW_USER_ONLY") {
      message = "This coupon is only valid for new customers with no previous paid orders.";
    }
    return {
      ok: false,
      reason: conditionResult.code,
      code: "DISCOUNT_CONDITION_FAILED",
      message,
      details: conditionResult.details,
    };
  }

  const pricing = applyDiscount({
    itemsSubtotalPaise: basis.itemsSubtotalPaise,
    deliveryFeePaise: basis.deliveryFeePaise,
    discount: rule,
  });

  if (!hasDiscountEffect(pricing)) {
    return {
      ok: false,
      reason: "DISCOUNT_NO_EFFECT",
      code: "DISCOUNT_NO_EFFECT",
      message: "This coupon does not reduce anything in your cart",
    };
  }

  if (pricing.grandTotalPaise < MIN_PAYABLE_PAISE) {
    return {
      ok: false,
      reason: "DISCOUNT_PAYABLE_TOO_LOW",
      code: "DISCOUNT_PAYABLE_TOO_LOW",
      message: `This coupon would bring the payable amount below the minimum of ₹${paiseToRupeesDecimal(MIN_PAYABLE_PAISE)}`,
    };
  }

  if (!skipLimitCheck) {
    const usageLimit =
      discount.usage_limit === null || discount.usage_limit === undefined
        ? null
        : Number(discount.usage_limit);
    if (usageLimit !== null && Number.isFinite(usageLimit)) {
      const total = await countRedemptions(conn, discount.id, null);
      if (total >= usageLimit) {
        return {
          ok: false,
          reason: "DISCOUNT_USAGE_LIMIT_REACHED",
          code: "DISCOUNT_USAGE_LIMIT_REACHED",
          message: "This coupon has reached its usage limit",
        };
      }
    }

    const perUserLimit =
      discount.per_user_limit === null || discount.per_user_limit === undefined
        ? null
        : Number(discount.per_user_limit);
    if (perUserLimit !== null && Number.isFinite(perUserLimit)) {
      const total = await countRedemptions(conn, discount.id, userId);
      if (total >= perUserLimit) {
        return {
          ok: false,
          reason: "DISCOUNT_USER_LIMIT_REACHED",
          code: "DISCOUNT_USER_LIMIT_REACHED",
          message: "You have already used this coupon",
        };
      }
    }
  }

  return { ok: true, discount, pricing };
}

export type ApplyDiscountToCartResult =
  | { ok: true; cartId: string }
  | {
      ok: false;
      status: number;
      reason: string;
      code: string;
      message: string;
      details?: Record<string, number | string>;
    };

export async function applyDiscountToCart(
  pool: Pool,
  userId: string,
  rawCode: string,
): Promise<ApplyDiscountToCartResult> {
  const code = normalizeDiscountCode(rawCode);
  const conn = await pool.getConnection();

  try {
    const discount = await loadDiscountByCode(conn, code);
    if (!discount) {
      return {
        ok: false,
        status: 400,
        reason: "DISCOUNT_NOT_FOUND",
        code: "DISCOUNT_NOT_FOUND",
        message: "This coupon code is not valid",
      };
    }

    await conn.beginTransaction();

    const [cartRows] = await conn.query<CartDiscountIdRow[]>(
      `SELECT id
         FROM carts
        WHERE user_id = ? AND status = 'active'
        ORDER BY created_at ASC, id ASC
        LIMIT 1
        FOR UPDATE`,
      [userId],
    );
    let cartId = cartRows[0]?.id ?? null;

    if (!cartId) {
      const newCartId = generateULID("crt");
      const createdNow = getCurrentDateTime();
      await conn.query(
        `INSERT INTO carts (id, user_id, status, created_at, updated_at)
         VALUES (?, ?, 'active', ?, ?)`,
        [newCartId, userId, createdNow, createdNow],
      );
      cartId = newCartId;
    }

    const now = getCurrentDateTime();
    const basis = await loadCartPricingBasis(conn, cartId);
    const validation = await validateDiscountForCart(conn, {
      userId,
      basis,
      discount,
      now,
      mode: "cart",
    });

    if (!validation.ok) {
      await conn.rollback();
      return {
        ok: false,
        status: 409,
        reason: validation.reason,
        code: validation.code,
        message: validation.message,
        details: validation.details,
      };
    }

    await conn.query(`UPDATE carts SET discount_id = ?, updated_at = ? WHERE id = ?`, [
      discount.id,
      now,
      cartId,
    ]);
    await conn.commit();
    return { ok: true, cartId };
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      return {
        ok: false,
        status: 500,
        reason: "SERVER_ERROR",
        code: "SERVER_ERROR",
        message: err instanceof Error ? err.message : "Could not apply the coupon",
      };
    }
    throw err;
  } finally {
    conn.release();
  }
}

export async function removeDiscountFromCart(
  pool: Pool,
  userId: string,
): Promise<{ cartId: string | null }> {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    const [cartRows] = await conn.query<CartDiscountIdRow[]>(
      `SELECT id, discount_id
         FROM carts
        WHERE user_id = ? AND status = 'active'
        ORDER BY created_at ASC, id ASC
        LIMIT 1
        FOR UPDATE`,
      [userId],
    );
    const cart = cartRows[0];
    if (!cart) {
      await conn.rollback();
      return { cartId: null };
    }

    const now = getCurrentDateTime();
    await conn.query(`UPDATE carts SET discount_id = NULL, updated_at = ? WHERE id = ?`, [
      now,
      cart.id,
    ]);
    await conn.commit();
    return { cartId: cart.id };
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* the transaction may already be closed */
    }
    throw err;
  } finally {
    conn.release();
  }
}

export async function revalidateCartDiscount(
  conn: PoolConnection,
  input: { cartId: string; userId: string; now: string; mode: "cart" | "order_edit" },
): Promise<{ notice: CartDiscountNotice | null }> {
  const [cartRows] = await conn.query<CartDiscountIdRow[]>(
    `SELECT id, discount_id
       FROM carts
      WHERE id = ?
      LIMIT 1
      FOR UPDATE`,
    [input.cartId],
  );
  const cart = cartRows[0];
  if (!cart?.discount_id) return { notice: null };

  const discount = await loadDiscountById(conn, cart.discount_id);
  if (!discount) {
    await conn.query(`UPDATE carts SET discount_id = NULL WHERE id = ?`, [
      input.cartId,
    ]);
    return {
      notice: {
        reason: "DISCOUNT_NOT_FOUND",
        code: "DISCOUNT_NOT_FOUND",
        message: "Your coupon is no longer available and was removed",
        discountCode: "",
      },
    };
  }

  const gate = await setting.isBackendDiscount(conn);
  if (!gate.value) {
    await conn.query(
      `UPDATE carts SET discount_id = NULL, updated_at = ? WHERE id = ?`,
      [input.now, input.cartId],
    );
    return {
      notice: {
        reason: "DISCOUNT_DISABLED",
        code: "DISCOUNT_DISABLED",
        message: "Coupons are currently disabled. Your coupon was removed.",
        discountCode: discount.code,
      },
    };
  }

  const basis = await loadCartPricingBasis(conn, input.cartId);
  const validation = await validateDiscountForCart(conn, {
    userId: input.userId,
    basis,
    discount,
    now: input.now,
    mode: input.mode,
  });

  if (!validation.ok) {
    await conn.query(
      `UPDATE carts SET discount_id = NULL, updated_at = ? WHERE id = ?`,
      [input.now, input.cartId],
    );
    return {
      notice: {
        reason: validation.reason,
        code: validation.code,
        message: `${validation.message}. Your coupon ${discount.code} was removed.`,
        discountCode: discount.code,
      },
    };
  }

  return { notice: null };
}
