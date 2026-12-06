/**
 * Synced variant stock.
 *
 * A variant either owns its stock (`product_variants.stock`) or derives it
 * from other variants of the same product. The link lives in
 * `product_variant_stock_syncs`; a variant is synced when it has at least one
 * row there.
 *
 * The derived count is **never written back**. Every reader resolves it, so a
 * restock on a source shows up everywhere at once and the two can never drift.
 * The synced variant's own `stock` stays as the fallback used when the links
 * are removed.
 *
 * The SQL expression and the pure helpers below implement one rule, so a page,
 * the cart and a manager dialog cannot disagree:
 *
 *   synced stock = sum of availableUnits(source) over every linked source
 *
 * Sources must be own-stock variants: a synced variant cannot feed another
 * one, so a chain (and therefore a cycle) can never be created. The variant
 * page enforces that on save.
 */

import type { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";

import {
  availableUnits,
  type VariantTracking,
} from "../Cart/stockAvailability.util";

/** Link table between a synced variant and its sources. */
export const VARIANT_STOCK_SYNC_TABLE = "product_variant_stock_syncs";

/** Aliases are code constants, never user input; reject anything else anyway. */
function assertAlias(alias: string): void {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) {
    throw new Error(`Invalid SQL alias for stock resolution: ${alias}`);
  }
}

/**
 * The effective stock of a variant, as a correlated SQL expression.
 *
 * Returns the variant's own `stock` when it has no sync rows, or the sum of
 * its linked sources' sellable units when it has. The variant's own
 * `status` / `hide_stock` are **not** applied here — callers pass the result
 * through `availableUnits()` exactly as they did with the own count, so a
 * hidden variant still reads as sold out while the manager keeps the number.
 *
 * @param {string} alias - The `product_variants` alias in the outer query
 * @returns {string} SQL expression (a number)
 */
export function effectiveStockSql(alias: string): string {
  assertAlias(alias);
  return `CASE
    WHEN EXISTS (
      SELECT 1
        FROM ${VARIANT_STOCK_SYNC_TABLE} own_link
       WHERE own_link.variant_id = ${alias}.id
    )
    THEN COALESCE((
      SELECT SUM(CASE
                   WHEN src.status = 'active' AND src.hide_stock = 0
                   THEN src.stock
                   ELSE 0
                 END)
        FROM ${VARIANT_STOCK_SYNC_TABLE} link
        JOIN product_variants src ON src.id = link.source_variant_id
       WHERE link.variant_id = ${alias}.id
    ), 0)
    ELSE ${alias}.stock
  END`;
}

/**
 * `true` when the variant draws its stock from other variants.
 *
 * @param {string} alias - The `product_variants` alias in the outer query
 * @returns {string} SQL boolean expression
 */
export function hasStockSyncSql(alias: string): string {
  assertAlias(alias);
  return `EXISTS (
    SELECT 1
      FROM ${VARIANT_STOCK_SYNC_TABLE} link
     WHERE link.variant_id = ${alias}.id
  )`;
}

/**
 * `true` when the variant owns its stock (no sync rows).
 *
 * Product totals sum only these variants, so a synced variant never counts the
 * same units twice.
 *
 * @param {string} alias - The `product_variants` alias in the outer query
 * @returns {string} SQL boolean expression
 */
export function ownsStockSql(alias: string): string {
  return `NOT ${hasStockSyncSql(alias)}`;
}

/** What one source variant adds to a synced total. */
export function sourceContribution(source: VariantTracking): number {
  return availableUnits(source);
}

/** The whole derived count for a set of sources. */
export function syncedStockOf(sources: VariantTracking[]): number {
  return sources.reduce(
    (total, source) => total + sourceContribution(source),
    0,
  );
}

/* -------------------------------------------------------------------------- */
/*  Reads                                                                     */
/* -------------------------------------------------------------------------- */

interface SyncLinkRow extends RowDataPacket {
  variant_id: string;
  source_variant_id: string;
}

interface SyncSourceRow extends RowDataPacket {
  variant_id: string;
  source_variant_id: string;
  stock: number | string;
  hide_stock: number | boolean;
  status: "active" | "inactive";
}

interface EffectiveStockRow extends RowDataPacket {
  id: string;
  stock: number | string;
}

/**
 * The raw link rows for a set of variants.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {string[]} variantIds - Synced variants to look up
 * @returns {Promise<SyncLinkRow[]>} One row per (variant, source) pair
 */
export async function loadStockSyncLinks(
  conn: PoolConnection,
  variantIds: string[],
): Promise<SyncLinkRow[]> {
  if (variantIds.length === 0) return [];
  const [rows] = await conn.query<SyncLinkRow[]>(
    `SELECT variant_id, source_variant_id
       FROM ${VARIANT_STOCK_SYNC_TABLE}
      WHERE variant_id IN (?)
      ORDER BY variant_id ASC, source_variant_id ASC`,
    [variantIds],
  );
  return rows;
}

/**
 * Derived stock for a set of variants, keyed by variant id.
 *
 * Only synced variants appear in the map, so `map.has(id)` answers "is this
 * variant synced?" as well. The value is the sum of the sources' sellable
 * units; the caller still applies the variant's own `hide_stock` / `status`.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {string[]} variantIds - Variants to resolve
 * @returns {Promise<Map<string, number>>} Synced variants and their totals
 */
export async function loadSyncedStockByVariant(
  conn: PoolConnection,
  variantIds: string[],
): Promise<Map<string, number>> {
  if (variantIds.length === 0) return new Map();

  const [rows] = await conn.query<SyncSourceRow[]>(
    `SELECT link.variant_id, link.source_variant_id,
            src.stock, src.hide_stock, src.status
       FROM ${VARIANT_STOCK_SYNC_TABLE} link
       JOIN product_variants src ON src.id = link.source_variant_id
      WHERE link.variant_id IN (?)`,
    [variantIds],
  );

  const totals = new Map<string, number>();
  for (const row of rows) {
    const units = availableUnits({
      stock: Number(row.stock ?? 0),
      hideStock: Boolean(row.hide_stock),
      status: row.status,
    });
    totals.set(row.variant_id, (totals.get(row.variant_id) ?? 0) + units);
  }
  return totals;
}

/**
 * Effective stock for a set of variants (own or derived), keyed by id.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {string[]} variantIds - Variants to resolve
 * @returns {Promise<Map<string, number>>} Every requested variant's count
 */
export async function loadEffectiveStocks(
  conn: PoolConnection,
  variantIds: string[],
): Promise<Map<string, number>> {
  if (variantIds.length === 0) return new Map();

  const [rows] = await conn.query<EffectiveStockRow[]>(
    `SELECT v.id, ${effectiveStockSql("v")} AS stock
       FROM product_variants v
      WHERE v.id IN (?)`,
    [variantIds],
  );
  return new Map(rows.map((row) => [row.id, Number(row.stock ?? 0)]));
}

/* -------------------------------------------------------------------------- */
/*  Propagation                                                               */
/* -------------------------------------------------------------------------- */

export interface SyncedStockChange {
  variantId: string;
  /** New derived total for the synced variant. */
  total: number;
}

/**
 * What a stock change on these variants does to the variants synced to them.
 *
 * Reads resolve the total on every request, so nothing needs writing back.
 * Call this after a mutation when something else has to react — a stock alert,
 * a cache invalidation, an audit line. TODO(checkout): after an order reserves
 * or releases units, decrement the source variants and pass their ids here to
 * get the synced variants whose total changed.
 *
 * @param {PoolConnection} conn - An open connection
 * @param {string[]} sourceVariantIds - Variants whose own stock just changed
 * @returns {Promise<SyncedStockChange[]>} Affected synced variants
 */
export async function syncedVariantsAffectedBy(
  conn: PoolConnection,
  sourceVariantIds: string[],
): Promise<SyncedStockChange[]> {
  if (sourceVariantIds.length === 0) return [];

  const [linkRows] = await conn.query<SyncLinkRow[]>(
    `SELECT DISTINCT variant_id, source_variant_id
       FROM ${VARIANT_STOCK_SYNC_TABLE}
      WHERE source_variant_id IN (?)`,
    [sourceVariantIds],
  );
  const affectedIds = [...new Set(linkRows.map((row) => row.variant_id))];

  const totals = await loadSyncedStockByVariant(conn, affectedIds);
  return affectedIds.map((variantId) => ({
    variantId,
    total: totals.get(variantId) ?? 0,
  }));
}
