/**
 * adminTrend.util.ts
 *
 * The zero-filled time-series engine behind every admin trend chart.
 *
 * One implementation, shared by `/api/admin/dashboard` and
 * `/api/manager/wishlist-trend`, so a chart can never disagree with another about
 * where a bucket starts or how a label is written.
 */

import type { Pool, RowDataPacket } from "mysql2/promise";

import type { RangeType } from "./adminRange.utils";

export type BucketType = "day" | "week" | "month";

export interface TrendDatum {
  label: string;
  count: number;
}

/**
 * The window a range covers, and the bucket size it is charted at.
 *
 *   30d      -> last 30 days, daily
 *   90d      -> last 90 days, weekly (Monday starts)
 *   365d     -> last 365 days, monthly
 *   lifetime -> from the earliest record, monthly
 */
export function rangeWindow(range: RangeType): {
  start: Date | null;
  end: Date;
  bucket: BucketType;
} {
  const end = new Date();
  const start = new Date(end);

  switch (range) {
    case "30d":
      start.setDate(start.getDate() - 30);
      return { start, end, bucket: "day" };
    case "90d":
      start.setDate(start.getDate() - 90);
      return { start, end, bucket: "week" };
    case "365d":
      start.setDate(start.getDate() - 365);
      return { start, end, bucket: "month" };
    case "lifetime":
      return { start: null, end, bucket: "month" };
    default:
      /* Unreachable - `parseRange` guarantees a valid RangeType. */
      throw new Error(`Unknown admin range: ${range}`);
  }
}

/** The SQL expression that snaps a datetime column onto its bucket key. */
export function bucketSql(column: string, bucket: BucketType): string {
  switch (bucket) {
    case "day":
      return `DATE_FORMAT(${column}, '%Y-%m-%d')`;
    case "week":
      /* Snap to Monday (ISO week start). */
      return `DATE_FORMAT(DATE_SUB(${column}, INTERVAL WEEKDAY(${column}) DAY), '%Y-%m-%d')`;
    case "month":
      return `DATE_FORMAT(${column}, '%Y-%m')`;
  }
}

function makeDateKey(d: Date, bucket: BucketType): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return bucket === "month" ? `${y}-${m}` : `${y}-${m}-${day}`;
}

function makeDateLabel(d: Date, bucket: BucketType): string {
  return bucket === "month"
    ? d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" })
    : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

/** Every bucket between `start` and `end`, so gaps chart as zero, not as missing. */
function buildBuckets(
  start: Date,
  end: Date,
  bucket: BucketType,
): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  const cursor = new Date(start);
  cursor.setHours(0, 0, 0, 0);
  if (bucket === "week") cursor.setDate(cursor.getDate() - ((cursor.getDay() + 6) % 7));
  if (bucket === "month") cursor.setDate(1);

  while (cursor <= end) {
    out.push({
      key: makeDateKey(cursor, bucket),
      label: makeDateLabel(cursor, bucket),
    });
    if (bucket === "day") cursor.setDate(cursor.getDate() + 1);
    else if (bucket === "week") cursor.setDate(cursor.getDate() + 7);
    else cursor.setMonth(cursor.getMonth() + 1);
  }

  return out;
}

/**
 * A zero-filled series for one table and one expression.
 *
 * @param {Pool} p - The database pool
 * @param {Object} opts - What to count
 * @param {string} opts.from - `table alias`, e.g. `wishlist_items wi`
 * @param {string} opts.dateColumn - The bucketed timestamp
 * @param {string} opts.valueExpr - The aggregated value, e.g. `COUNT(*)`
 * @param {string[]} [opts.where] - Extra conditions (already parameter-free)
 * @param {RangeType} opts.range - The selected window
 * @returns {Promise<TrendDatum[]>} `{ label, count }[]`, ready for `MetricChartCard`
 *
 * @description `lifetime` anchors on the earliest matching row (or twelve months
 *              ago when the table is empty), so an old store gets a readable chart
 *              instead of decades of empty months.
 */
export async function fetchTrend(
  p: Pool,
  opts: {
    from: string;
    dateColumn: string;
    valueExpr: string;
    where?: string[];
    range: RangeType;
  },
): Promise<TrendDatum[]> {
  const { start, end, bucket } = rangeWindow(opts.range);
  let effectiveStart: Date;

  if (start) {
    effectiveStart = start;
  } else {
    const [rows] = await p.query<RowDataPacket[]>(
      `SELECT MIN(${opts.dateColumn}) AS earliest FROM ${opts.from}` +
        (opts.where?.length ? ` WHERE ${opts.where.join(" AND ")}` : ""),
    );
    const earliest = rows[0]?.earliest;
    effectiveStart = earliest
      ? new Date(earliest as string | Date)
      : new Date(Date.now() - 365 * 86_400_000);
  }

  const conditions = [...(opts.where ?? [])];
  conditions.push(`${opts.dateColumn} >= ?`);

  const expr = bucketSql(opts.dateColumn, bucket);
  const [rows] = await p.query<
    (RowDataPacket & { bucket: string; value: number | string })[]
  >(
    `SELECT ${expr} AS bucket, ${opts.valueExpr} AS value
       FROM ${opts.from}
      WHERE ${conditions.join(" AND ")}
      GROUP BY bucket
      ORDER BY bucket ASC`,
    [effectiveStart],
  );

  const buckets = buildBuckets(effectiveStart, end, bucket);
  const map = new Map<string, number>();
  for (const row of rows) map.set(String(row.bucket), Number(row.value));

  return buckets.map((b) => ({ label: b.label, count: map.get(b.key) ?? 0 }));
}
