import { z } from "zod";

/* =============================================================================
 *  Setting toggle validators — single source of truth
 * =============================================================================
 *
 *  Every shape that crosses an API boundary is defined here as a Zod
 *  schema, and its TypeScript type is DERIVED via `z.infer`. Do not
 *  hand-write matching interfaces elsewhere — import the inferred type.
 *
 *  ── SHAPES ────────────────────────────────────────────────────────────────
 *
 *    updateSettingSchema      PUT  /api/admin/settings/[fieldName]  (body)
 *    settingSchema            normalised Setting (server + client)
 *    settingResponseSchema    { setting: Setting }
 *    settingsListSchema       { settings: Setting[] }
 * ========================================================================== */

/* -------------------------------------------------------------------------- */
/*  Request bodies                                                             */
/* -------------------------------------------------------------------------- */

export const updateSettingSchema = z
  .object({
    active: z.boolean().optional(),
    save_in_redis: z.boolean().optional(),
  })
  .refine(
    (v) => v.active !== undefined || v.save_in_redis !== undefined,
    {
      message: "at least one of active, save_in_redis is required",
    },
  );

/* -------------------------------------------------------------------------- */
/*  Responses                                                                  */
/* -------------------------------------------------------------------------- */

/** A single setting, as returned by every endpoint. */
export const settingSchema = z.object({
  field_name: z.string(),
  active: z.boolean(),
  save_in_redis: z.boolean(),
});

/** POST/PUT response envelope: { setting } */
export const settingResponseSchema = z.object({
  setting: settingSchema,
});

/** GET response envelope: { settings: [] } */
export const settingsListResponseSchema = z.object({
  settings: z.array(settingSchema),
});

/* -------------------------------------------------------------------------- */
/*  Inferred types — import these instead of hand-writing interfaces           */
/* -------------------------------------------------------------------------- */

export type UpdateSettingInput = z.infer<typeof updateSettingSchema>;
export type Setting = z.infer<typeof settingSchema>;
export type SettingResponse = z.infer<typeof settingResponseSchema>;
export type SettingsListResponse = z.infer<typeof settingsListResponseSchema>;
