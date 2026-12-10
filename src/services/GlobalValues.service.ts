import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";

import { getPool } from "../lib/Database/main.db";
import { generateULID } from "../utils/generateULID.util";
import { getCurrentDateTime } from "../utils/ValueFetcher/getDateTime.util";
import {
  GLOBAL_VALUE_DEFINITIONS,
  fromStoredGlobalValue,
  toStoredGlobalValue,
  type GlobalValueDefinition,
  type GlobalValueDefinitionEntry,
  type GlobalValueType,
  type GlobalValueTypes,
} from "../utils/GlobalValues/globalValueDefinitions";

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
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

export interface GetGlobalValueOptions {
  /** Pool or connection to use. A new pool is taken when omitted. */
  pool?: Pool | PoolConnection;
}

type DbExecutor = Pool | PoolConnection;

/* -------------------------------------------------------------------------- */
/*  GlobalValues                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Read access to `global_values`.
 *
 * The table stores every value as text. The type of a key lives in
 * `GLOBAL_VALUE_DEFINITIONS` (`src/utils/GlobalValues/globalValueDefinitions.ts`):
 * boolean, number or string. This service converts text to the typed value
 * on read, and the typed default to text on create.
 *
 * A missing row for a known key is created with the default value and
 * `is_active = FALSE`, so it never changes the storefront until a manager
 * sets its value and turns it on. Bad stored text returns the default.
 * Never throws.
 */
export class GlobalValues {
  /** Parses a stored string as a number; `null` when it is not one. */
  private static toNumber(raw: string | null): number | null {
    if (raw === null) return null;
    const parsed = Number(raw.replace(/,/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }

  /* ======================================================================== */
  /*                                                                          */
  /*                         ADD NEW FUNCTION BELOW                           */
  /*                                                                          */
  /* ======================================================================== */

  /** Sales of product sold offline — the `OFFLINE_ORDERS_COUNT` value. */
  static async getOfflineOrdersCount(
    options: GetGlobalValueOptions = {},
  ): Promise<number> {
    return GlobalValues.getValue(
      GLOBAL_VALUE_DEFINITIONS.OFFLINE_ORDERS_COUNT,
      options,
    );
  }

  /**
   * Text for the strip at the top of the website — the
   * `PROMO_ANNOUNCEMENT_BAR` value.
   *
   * Returns an empty string when the row is missing, inactive or holds no
   * text, so the strip can stay hidden. The stored text is trimmed; the
   * value is shown as plain text, never as HTML.
   */
  static async getPromoAnnouncementBar(
    options: GetGlobalValueOptions = {},
  ): Promise<string> {
    const text = await GlobalValues.getValue(
      GLOBAL_VALUE_DEFINITIONS.PROMO_ANNOUNCEMENT_BAR,
      options,
    );

    return text.trim();
  }

  /* ---------------------------------------------------------------------- */
  /*  Typed read — add a key in GLOBAL_VALUE_DEFINITIONS, then call getValue */
  /* ---------------------------------------------------------------------- */

  /**
   * Reads the typed value for one known key.
   *
   * Active row → its stored text converted by the definition type.
   * No active row → create it from the definition default, return the default.
   */
  static async getValue<T extends GlobalValueType>(
    definition: GlobalValueDefinition<T>,
    options: GetGlobalValueOptions = {},
  ): Promise<GlobalValueTypes[T]> {
    const db = options.pool ?? (await getPool());

    const row = await GlobalValues.findRow(definition, {
      ...options,
      pool: db,
    });
    if (row) return fromStoredGlobalValue(definition, row.value);

    const created = await GlobalValues.createIfMissing(definition, db);
    if (created && Boolean(created.is_active)) {
      return fromStoredGlobalValue(definition, created.value);
    }

    return definition.defaultValue;
  }

  /**
   * Creates every `GLOBAL_VALUE_DEFINITIONS` row that is missing.
   *
   * A key added to the registry has no row until something reads it, so it
   * would stay invisible on `/manager/global-values` (which lists database
   * rows) until the storefront reads the value. Calling this before the list
   * makes a new key appear as soon as it ships. Rows that already exist are
   * never overwritten, so a manager's value and on/off state survive.
   *
   * @param db - Pool or connection to use.
   */
  static async ensureDefinitions(db: DbExecutor): Promise<void> {
    for (const definition of Object.values(GLOBAL_VALUE_DEFINITIONS)) {
      const row = await GlobalValues.findRow(definition, { pool: db });
      if (row) continue;

      const [rows] = await db.query<GlobalValueRow[]>(
        `SELECT id FROM global_values WHERE title = ? LIMIT 1`,
        [definition.title],
      );
      if (rows[0]) continue;

      await GlobalValues.createIfMissing(definition, db);
    }
  }

  private static async findRow<T extends GlobalValueType>(
    definition: GlobalValueDefinition<T>,
    options: GetGlobalValueOptions = {},
  ): Promise<GlobalValueRow | null> {
    const clean = definition.title.trim();
    if (!clean) return null;

    try {
      const db = options.pool ?? (await getPool());
      const [rows] = await db.query<GlobalValueRow[]>(
        `SELECT id, title, description, value, is_active, created_at, updated_at
           FROM global_values
          WHERE title = ? AND is_active = TRUE
          LIMIT 1`,
        [clean],
      );

      if (rows[0]) return rows[0];
      return null;
    } catch (err) {
      console.error("[GLOBAL VALUES - TITLE]", err);
      return null;
    }
  }

  private static async createIfMissing<T extends GlobalValueType>(
    definition: GlobalValueDefinition<T>,
    db: DbExecutor,
  ): Promise<GlobalValueRow | null> {
    const id = generateULID("gvl");
    const now = getCurrentDateTime();
    const storedDefault = toStoredGlobalValue(
      definition,
      definition.defaultValue,
    );

    try {
      await db.query(
        `INSERT IGNORE INTO global_values
           (id, title, description, value, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, FALSE, ?, NULL)`,
        [id, definition.title, definition.description, storedDefault, now],
      );
    } catch (err) {
      console.error(`[GLOBAL VALUES - CREATE] ${definition.title}`, err);
      return null;
    }

    const [rows] = await db.query<GlobalValueRow[]>(
      `SELECT id, title, description, value, is_active, created_at, updated_at
         FROM global_values
        WHERE title = ?
        LIMIT 1`,
      [definition.title],
    );
    return rows[0] ?? null;
  }

  /* ---------------------------------------------------------------------- */
  /*  Raw reads — text exactly as stored, never create a row                 */
  /* ---------------------------------------------------------------------- */

  /** The raw stored text for a title, or `null`. */
  static async getValueByTitle(
    title: string,
    pool?: Pool | PoolConnection,
  ): Promise<string | null> {
    const clean = title.trim();
    if (!clean) return null;

    try {
      const db = pool ?? (await getPool());
      const [rows] = await db.query<GlobalValueRow[]>(
        `SELECT id, title, description, value, is_active, created_at, updated_at
           FROM global_values
          WHERE title = ? AND is_active = TRUE
          LIMIT 1`,
        [clean],
      );
      return rows[0]?.value ?? null;
    } catch (err) {
      console.error("[GLOBAL VALUES - TITLE]", err);
      return null;
    }
  }

  /** The raw stored text whose row has this description, or `null`. */
  static async getValueByDescription(
    description: string,
    pool?: Pool | PoolConnection,
  ): Promise<string | null> {
    const clean = description.trim();
    if (!clean) return null;

    try {
      const db = pool ?? (await getPool());
      const [rows] = await db.query<GlobalValueRow[]>(
        `SELECT id, title, description, value, is_active, created_at, updated_at
           FROM global_values
          WHERE description = ? AND is_active = TRUE
          LIMIT 1`,
        [clean],
      );
      return rows[0]?.value ?? null;
    } catch (err) {
      console.error("[GLOBAL VALUES - DESCRIPTION]", err);
      return null;
    }
  }

  /** The number stored for a title, or `null`. */
  static async getNumberByTitle(
    title: string,
    pool?: Pool | PoolConnection,
  ): Promise<number | null> {
    return GlobalValues.toNumber(
      await GlobalValues.getValueByTitle(title, pool),
    );
  }

  /** The number stored for a description, or `null`. */
  static async getNumberByDescription(
    description: string,
    pool?: Pool | PoolConnection,
  ): Promise<number | null> {
    return GlobalValues.toNumber(
      await GlobalValues.getValueByDescription(description, pool),
    );
  }

  /** The boolean flag stored for a title (`"true"`/`"false"` text), or `null`. */
  static async getBooleanByTitle(
    title: string,
    pool?: Pool | PoolConnection,
  ): Promise<boolean | null> {
    const raw = await GlobalValues.getValueByTitle(title, pool);
    if (raw === null) return null;
    const text = raw.trim().toLowerCase();
    if (text === "true") return true;
    if (text === "false") return false;
    return null;
  }
}

export type { GlobalValueDefinitionEntry };
export default GlobalValues;
