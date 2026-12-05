/**
 * Order.types.ts
 *
 * Shapes shared by public order endpoints and the storefront.
 */

export type CompletedOrdersCountResponse = {
  ok: true;
  /** Orders that reached the completed state (today: `delivered`). */
  count: number;
};
