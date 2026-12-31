import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import type {
  DiscountAppliesTo,
  DiscountStatsItem,
  DiscountStatsTotals,
  DiscountValueType,
} from "../../types/Discount/discount.types";

interface DiscountStatsRow extends RowDataPacket {
  discount_id: string;
  code: string;
  applies_to: DiscountAppliesTo;
  value_type: DiscountValueType;
  value: number | string;
  max_discount: number | string | null;
  is_active: boolean | number;
  total_uses: number | string;
  unique_users: number | string;
  total_discount_given: number | string;
  gross_amount: number | string;
  net_amount: number | string;
}

function nextDayStart(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day) + 86_400_000);
  const yyyy = next.getUTCFullYear();
  const mm = String(next.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(next.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} 00:00:00`;
}

export async function loadDiscountStats(
  conn: PoolConnection,
  filters: {
    discountId?: string | null;
    from?: string | null;
    to?: string | null;
  },
): Promise<{ stats: DiscountStatsItem[]; totals: DiscountStatsTotals }> {
  const discountId = filters.discountId ?? null;
  const fromTs = filters.from ? `${filters.from} 00:00:00` : null;
  const toTs = filters.to ? nextDayStart(filters.to) : null;

  const [rows] = await conn.query<DiscountStatsRow[]>(
    `SELECT d.id AS discount_id,
            d.code,
            d.applies_to,
            d.value_type,
            d.value,
            d.max_discount,
            d.is_active,
            COUNT(r.id) AS total_uses,
            COUNT(DISTINCT r.user_id) AS unique_users,
            COALESCE(SUM(r.discount_amount), 0) AS total_discount_given,
            COALESCE(SUM(r.amount_before), 0) AS gross_amount,
            COALESCE(SUM(r.amount_after), 0) AS net_amount
       FROM discounts d
       LEFT JOIN discount_redemptions r
         ON r.discount_id = d.id
        AND r.status = 'redeemed'
      WHERE (? IS NULL OR d.id = ?)
        AND (? IS NULL OR r.created_at >= ?)
        AND (? IS NULL OR r.created_at < ?)
      GROUP BY d.id, d.code, d.applies_to, d.value_type, d.value, d.max_discount, d.is_active
      ORDER BY d.priority DESC, d.code ASC`,
    [discountId, discountId, fromTs, fromTs, toTs, toTs],
  );

  const stats: DiscountStatsItem[] = rows.map((row) => ({
    discountId: row.discount_id,
    code: row.code,
    appliesTo: row.applies_to,
    valueType: row.value_type,
    value: Number(row.value),
    maxDiscountPaise:
      row.max_discount === null || row.max_discount === undefined
        ? null
        : Number(row.max_discount),
    isActive: Boolean(row.is_active),
    totalUses: Number(row.total_uses ?? 0),
    uniqueUsers: Number(row.unique_users ?? 0),
    totalDiscountGivenPaise: Number(row.total_discount_given ?? 0),
    grossAmountPaise: Number(row.gross_amount ?? 0),
    netAmountPaise: Number(row.net_amount ?? 0),
  }));

  const totals: DiscountStatsTotals = stats.reduce(
    (acc, item) => ({
      totalUses: acc.totalUses + item.totalUses,
      totalDiscountGivenPaise:
        acc.totalDiscountGivenPaise + item.totalDiscountGivenPaise,
      grossAmountPaise: acc.grossAmountPaise + item.grossAmountPaise,
      netAmountPaise: acc.netAmountPaise + item.netAmountPaise,
    }),
    {
      totalUses: 0,
      totalDiscountGivenPaise: 0,
      grossAmountPaise: 0,
      netAmountPaise: 0,
    },
  );

  return { stats, totals };
}
