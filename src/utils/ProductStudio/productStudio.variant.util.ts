/**
 * A variant is complete only when it fills exactly one ACTIVE value for every
 * ACTIVE option on the product. Anything else is history: it may still be
 * referenced by an order, but it must not be offered for sale.
 *
 * @param valueIds         product_option_values ids linked to the variant
 * @param valueOptionById  active product_option_values.id -> product_options.id
 * @param activeOptionIds  active product_options ids
 */
export function isCompleteVariant(
  valueIds: string[],
  valueOptionById: Map<string, string>,
  activeOptionIds: Set<string>,
): boolean {
  if (valueIds.length !== activeOptionIds.size) return false;

  const seenOptions = new Set<string>();
  for (const valueId of valueIds) {
    const optionId = valueOptionById.get(valueId);
    if (!optionId || !activeOptionIds.has(optionId)) return false;
    if (seenOptions.has(optionId)) return false;
    seenOptions.add(optionId);
  }

  return true;
}
