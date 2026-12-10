/**
 * Known `global_values` keys, with the type the code expects.
 *
 * The `global_values` table stores every value as text. This registry is
 * the only place that says which type a key holds. When a row is missing,
 * the service creates it from the default here. When a row is read, the
 * service converts the stored text back to this type.
 *
 * Add a key here before you read it in code:
 *
 *     export const GLOBAL_VALUE_DEFINITIONS = {
 *       SALE_IS_LIVE: globalBooleanDefinition({
 *         title: "SALE_IS_LIVE",
 *         description: "Turn the sale banner on or off",
 *       }),
 *     } as const;
 *
 * The row is created in the database with `is_active = FALSE` and the
 * default value as text, so a new key never changes the storefront until a
 * manager sets its value and turns it on.
 */

/** The types a global value can hold. */
export type GlobalValueType = "boolean" | "number" | "string";

/** One known global value key. `defaultValue` is the typed value. */
export interface GlobalValueDefinition<
  T extends GlobalValueType = GlobalValueType,
> {
  /** The key stored in `global_values.title`. */
  title: string;
  /** The type the stored text must be converted to. */
  type: T;
  /** Value used when the row is created, and when the stored text does not match the type. */
  defaultValue: GlobalValueTypes[T];
  /** The manager-facing label written into the row on create. */
  description: string;
}

/** Maps a type name to the TypeScript type it holds. */
export interface GlobalValueTypes {
  boolean: boolean;
  number: number;
  string: string;
}

type GlobalValueInput<T extends GlobalValueType> = Omit<
  GlobalValueDefinition<T>,
  "type" | "defaultValue"
> & {
  defaultValue?: GlobalValueTypes[T];
};

/**
 * A boolean global value. Stored text is `"true"` or `"false"`.
 * Any other stored text reads as the default.
 */
export function globalBooleanDefinition(
  input: GlobalValueInput<"boolean">,
): GlobalValueDefinition<"boolean"> {
  return {
    title: input.title,
    description: input.description,
    type: "boolean",
    defaultValue: input.defaultValue ?? false,
  };
}

/**
 * A number global value. Stored text is the number as text (`"78"`).
 * Non-numeric stored text reads as the default.
 */
export function globalNumberDefinition(
  input: GlobalValueInput<"number">,
): GlobalValueDefinition<"number"> {
  return {
    title: input.title,
    description: input.description,
    type: "number",
    defaultValue: input.defaultValue ?? 0,
  };
}

/**
 * A string global value. Stored text is returned as-is.
 * The default is `""` unless you pass a better starting text.
 */
export function globalStringDefinition(
  input: GlobalValueInput<"string">,
): GlobalValueDefinition<"string"> {
  return {
    title: input.title,
    description: input.description,
    type: "string",
    defaultValue: input.defaultValue ?? "",
  };
}

/**
 * Every global value key the code knows about.
 *
 * This is the list that decides the type on create and on read. If a key
 * is not in this list, `GlobalValues` returns `null` for it and never
 * creates a row for it.
 */
export const GLOBAL_VALUE_DEFINITIONS = {
  OFFLINE_ORDERS_COUNT: globalNumberDefinition({
    title: "OFFLINE_ORDERS_COUNT",
    description: "Enter the sales of product sold offline",
    defaultValue: 0,
  }),
  PROMO_ANNOUNCEMENT_BAR: globalStringDefinition({
    title: "PROMO_ANNOUNCEMENT_BAR",
    description: "Text shown in the scrolling strip at the top of the website",
    defaultValue: "",
  }),
} as const;

/** One entry of `GLOBAL_VALUE_DEFINITIONS`. */
export type GlobalValueDefinitionEntry =
  (typeof GLOBAL_VALUE_DEFINITIONS)[keyof typeof GLOBAL_VALUE_DEFINITIONS];

/**
 * Converts a typed value to the text stored in `global_values.value`.
 *
 * @param definition - The key definition that says the type.
 * @param value - The typed value to store.
 * @returns The text to write in the `value` column.
 */
export function toStoredGlobalValue<T extends GlobalValueType>(
  definition: GlobalValueDefinition<T>,
  value: GlobalValueTypes[T],
): string {
  switch (definition.type) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      return String(value);
    case "string":
      return String(value);
  }
}

/**
 * Converts the stored text back to the typed value.
 *
 * Bad text never throws. It returns the definition default, so a bad
 * manager edit cannot crash the page that reads the value.
 *
 * @param definition - The key definition that says the type.
 * @param raw - The text stored in `global_values.value`, or `null`.
 * @returns The typed value, or the default when the text does not match.
 */
export function fromStoredGlobalValue<T extends GlobalValueType>(
  definition: GlobalValueDefinition<T>,
  raw: string | null,
): GlobalValueTypes[T] {
  if (raw === null || raw === "") {
    return definition.defaultValue;
  }

  switch (definition.type) {
    case "boolean": {
      const text = raw.trim().toLowerCase();
      if (text === "true") return true as GlobalValueTypes[T];
      if (text === "false") return false as GlobalValueTypes[T];
      return definition.defaultValue;
    }
    case "number": {
      const parsed = Number(raw.replace(/,/g, ""));
      return (
        Number.isFinite(parsed) ? parsed : definition.defaultValue
      ) as GlobalValueTypes[T];
    }
    case "string":
      return raw as GlobalValueTypes[T];
  }
}
