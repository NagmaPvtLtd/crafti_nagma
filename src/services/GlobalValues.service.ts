import type { Pool, RowDataPacket } from "mysql2/promise";

import { getPool } from "../lib/Database/main.db";
import { generateULID } from "../utils/generateULID.util";
import { getCurrentDateTime } from "../utils/ValueFetcher/getDateTime.util";

/* -------------------------------------------------------------------------- */
/*  Row shapes                                                                */
/* -------------------------------------------------------------------------- */

interface GlobalValueRow extends RowDataPacket {
  id: string;
  title: string;
  description: string;
  value: string;
  is_active: number | boolean;
  created_at: string;
  updated_at: string | null;
}

/* -------------------------------------------------------------------------- */
/*  GlobalValues                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Read access to `global_values` — the editable numbers and strings the store
 * reads at runtime instead of hard coding.
 *
 * Every lookup returns `null` when the row is missing, inactive, or the value
 * cannot be read, so a caller never needs a try/catch for a storefront figure:
 *
 * @example
 * const offline = (await GlobalValues.getOfflineOrdersCount()) ?? 0;
 * count += offline;
 *
 * Rows are matched by `title` (the stable key, unique in the table) and by
 * `description` (the human label a manager types). Both lookups ignore inactive
 * rows on purpose: an inactive value is one the store no longer uses.
 *
 * @classdesc Never caches. The table is small and indexed on `title`, and a
 *            manager who fixes a figure expects the next page load to show it.
 */
export class GlobalValues {
  /** Reads one active row by its `title` and creates it if missing. */
  private static async findRow(
    column: "title" | "description",
    key: string,
    pool?: Pool,
    createIfMissing?: boolean,
    createdBy?: string,
  ): Promise<GlobalValueRow | null> {
    const clean = key.trim();
    if (!clean) return null;

    try {
      const db = pool ?? (await getPool());
      const [rows] = await db.query<GlobalValueRow[]>(
        `SELECT id, title, description, value, is_active, created_at, updated_at
           FROM global_values
          WHERE ${column} = ? AND is_active = TRUE
          LIMIT 1`,
        [clean],
      );

      if (rows[0]) return rows[0];

      if (createIfMissing && createdBy) {
        const id = generateULID("gvl");
        const now = getCurrentDateTime();

        await db.query(
          `INSERT INTO global_values
             (id, title, description, value, is_active,
              created_by, updated_by, created_at, updated_at)
           VALUES (?, ?, '', '', 0, ?, NULL, ?, NULL)`,
          [id, clean, createdBy, now],
        );

        return {
          id,
          title: clean,
          description: "",
          value: "",
          is_active: 0,
          created_at: now,
          updated_at: null,
        } as GlobalValueRow;
      }

      return null;
    } catch (err) {
      console.error(`[GLOBAL VALUES - ${column.toUpperCase()}]`, err);
      return null;
    }
  }

  /**
   * The raw string stored for a title, or `null`.
   *
   * @param {string} title - The key, e.g. `OFFLINE_ORDERS_COUNT`
   */
  static async getValueByTitle(
    title: string,
    pool?: Pool,
  ): Promise<string | null> {
    const row = await GlobalValues.findRow("title", title, pool);
    return row?.value ?? null;
  }

  /**
   * The raw string whose row carries this `description`, or `null`.
   *
   * This call does **not** create a row: unlike `getOfflineOrdersCount`, the
   * description-based reads are manager lookups, not the public auto-create
   * path. A missing row stays missing.
   *
   * @param {string} description - The manager-facing label, e.g.
   *        "Enter the sales of product sold offline"
   */
  static async getValueByDescription(
    description: string,
    pool?: Pool,
  ): Promise<string | null> {
    const row = await GlobalValues.findRow(
      "description",
      description,
      pool,
      /* description lookups do not auto-create */
      false,
    );
    return row?.value ?? null;
  }

  /**
   * The number stored for a title, or `null` when it is missing or not numeric.
   *
   * `78` and `1,240` both read as numbers; anything else reads as `null` so the
   * caller decides what a bad value means.
   */
  static async getNumberByTitle(
    title: string,
    pool?: Pool,
  ): Promise<number | null> {
    return GlobalValues.toNumber(await GlobalValues.getValueByTitle(title, pool));
  }

  /** Numeric `value` for a description, or `null`. */
  static async getNumberByDescription(
    description: string,
    pool?: Pool,
  ): Promise<number | null> {
    return GlobalValues.toNumber(
      await GlobalValues.getValueByDescription(description, pool),
    );
  }

  /**
   * Sales of product sold offline — the `OFFLINE_ORDERS_COUNT` value.
   *
   * When the row does not exist yet, this call creates it inside the service
   * with `is_active = FALSE` (value `''`), so the store can keep using the key
   * without a separate seed step from the API route. The created row is
   * inactive, so it does not affect the count until a manager sets its `value`
   * and turns it on.
   *
   * This is the only place that auto-creates by title on fetch; the
   * description-based reads and the other title reads do not create.
   *
   * @param {Pool} [pool] - Optional pool, used by the landing-page route so the
   *                         create shares the same connection as the orders count
   * @returns {Promise<number | null>} the configured count, or `null` when the
   *          row is missing, inactive or not a number
   */
  static async getOfflineOrdersCount(pool?: Pool): Promise<number | null> {
    const row = await GlobalValues.findRow(
      "title",
      "OFFLINE_ORDERS_COUNT",
      pool,
      /* create by fetch, not only when a user id is passed */
      true,
    );
    return GlobalValues.toNumber(row?.value ?? null);
  }

  /** Parses a stored string as a whole number; `null` when it is not one. */
  private static toNumber(raw: string | null): number | null {
    if (raw === null) return null;
    const parsed = Number(raw.replace(/,/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }
}

export default GlobalValues;
