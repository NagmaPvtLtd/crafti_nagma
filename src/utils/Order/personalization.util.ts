import type {
  PersonalizationData,
  PersonalizationStatus,
} from "../../types/Order/Order.types";

/* -------------------------------------------------------------------------- */
/*  Shared personalization rules                                              */
/* -------------------------------------------------------------------------- */

/** Longest text a shopper may enter for text personalization. */
export const PERSONALIZATION_TEXT_MAX = 500;

/** The personalization settings a variant carries. */
export type PersonalizationConfig = {
  enabled: boolean;
  textEnabled: boolean;
  dateEnabled: boolean;
  required: boolean;
};

export type PersonalizationValidation =
  | { ok: true; value: PersonalizationData | null }
  | {
      ok: false;
      code: "PERSONALIZATION_REQUIRED" | "PERSONALIZATION_INVALID";
      error: string;
    };

/** Builds the effective config from the variant's database flags. */
export function variantPersonalizationConfig(source: {
  personalization_enabled?: number | boolean | null;
  personalization_text_enabled?: number | boolean | null;
  personalization_date_enabled?: number | boolean | null;
  personalization_required?: number | boolean | null;
}): PersonalizationConfig {
  const hasStyle =
    Boolean(source.personalization_text_enabled) ||
    Boolean(source.personalization_date_enabled);
  const enabled = Boolean(source.personalization_enabled) && hasStyle;

  return {
    enabled,
    textEnabled: enabled && Boolean(source.personalization_text_enabled),
    dateEnabled: enabled && Boolean(source.personalization_date_enabled),
    required: enabled && Boolean(source.personalization_required),
  };
}

/** Reads a stored personalization status safely, defaulting to `pending`. */
export function normalizePersonalizationStatus(
  value: unknown,
): PersonalizationStatus {
  return value === "accepted" || value === "rejected" ? value : "pending";
}

/** True when the saved personalization carries at least one value. */
export function hasPersonalizationValue(
  data: PersonalizationData | null | undefined,
): boolean {
  if (!data) return false;
  return Boolean(data.text?.trim() || data.date?.trim());
}

/**
 * Reads a JSON column safely.
 * Returns `null` when the value is empty, corrupt, or has no filled field.
 */
export function normalizePersonalizationData(
  value: unknown,
): PersonalizationData | null {
  let raw: unknown = value;

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      raw = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

  const record = raw as Record<string, unknown>;
  const text = typeof record.text === "string" ? record.text.trim() : "";
  const date = typeof record.date === "string" ? record.date.trim() : "";

  if (!text && !date) return null;
  return { text: text || null, date: date || null };
}

/**
 * True when the payload fills every style the variant requires.
 * Optional personalization may stay empty; a required variant needs each
 * enabled style (text, date, or both).
 */
export function isPersonalizationComplete(
  data: PersonalizationData | null | undefined,
  config: PersonalizationConfig,
): boolean {
  if (!config.enabled || !config.required) return true;
  if (config.textEnabled && !data?.text?.trim()) return false;
  if (config.dateEnabled && !data?.date?.trim()) return false;
  return config.textEnabled || config.dateEnabled;
}

/**
 * Validates a shopper's personalization payload for one variant.
 *
 * - Required variants need every enabled style: text, date, or both.
 * - Only styles enabled on the variant are accepted.
 * - Text is trimmed and capped at 500 characters.
 * - Date must be a valid date-time string.
 */
export function validatePersonalizationForVariant(
  input: unknown,
  config: PersonalizationConfig,
): PersonalizationValidation {
  const invalid = (error: string): PersonalizationValidation => ({
    ok: false,
    code: "PERSONALIZATION_INVALID",
    error,
  });

  let raw: unknown = input;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) {
      raw = null;
    } else {
      try {
        raw = JSON.parse(trimmed);
      } catch {
        return invalid("Personalization is not valid");
      }
    }
  }

  let text: string | null = null;
  let date: string | null = null;

  if (raw !== null && raw !== undefined) {
    if (typeof raw !== "object" || Array.isArray(raw)) {
      return invalid("Personalization is not valid");
    }

    const record = raw as Record<string, unknown>;

    if (record.text !== null && record.text !== undefined) {
      if (typeof record.text !== "string") {
        return invalid("Personalization is not valid");
      }
      text = record.text.trim() || null;
    }

    if (record.date !== null && record.date !== undefined) {
      if (typeof record.date !== "string") {
        return invalid("Personalization is not valid");
      }
      date = record.date.trim() || null;
    }
  }

  if (config.enabled && config.required) {
    if (config.textEnabled && !text) {
      return {
        ok: false,
        code: "PERSONALIZATION_REQUIRED",
        error:
          "Enter your personalization text before adding this item to the cart",
      };
    }
    if (config.dateEnabled && !date) {
      return {
        ok: false,
        code: "PERSONALIZATION_REQUIRED",
        error:
          "Pick your personalization date and time before adding this item to the cart",
      };
    }
  }

  if (!text && !date) {
    if (config.enabled && config.required) {
      return {
        ok: false,
        code: "PERSONALIZATION_REQUIRED",
        error: "Add your personalization before adding this item to the cart",
      };
    }
    return { ok: true, value: null };
  }

  if (!config.enabled) {
    return invalid("Personalization is not available for this item");
  }

  if (text) {
    if (!config.textEnabled) {
      return invalid("Text personalization is not available for this item");
    }
    if (text.length > PERSONALIZATION_TEXT_MAX) {
      return invalid(
        `Keep personalization under ${PERSONALIZATION_TEXT_MAX} characters`,
      );
    }
  }

  if (date) {
    if (!config.dateEnabled) {
      return invalid("Date personalization is not available for this item");
    }
    const parsedDate = new Date(date);
    if (Number.isNaN(parsedDate.getTime())) {
      return invalid("Pick a valid date and time");
    }
    /* Store one canonical form everywhere: ISO 8601 in UTC. */
    date = parsedDate.toISOString();
  }

  return { ok: true, value: { text, date } };
}
