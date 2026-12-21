import type { UserRole } from "../../types/User/UserRow.types";

/**
 * One navigation counter definition.
 *
 * `href` MUST match the `NavLink.href` in
 * `src/app/(components)/Navbar/navLinks.ts` — that is how the navbar knows
 * which row gets the badge (no client-side changes needed to add a counter).
 *
 * Each `sql` must be a read-only `SELECT` returning a single column named
 * `total`. Queries are run one at a time, so adding a definition is the only
 * change needed to add a new badge.
 */
export interface NavCountDefinition {
  /** The route whose dropdown row shows this count. */
  href: string;
  /** Minimum role that may see this count (matches the nav list's guard). */
  minRole: UserRole;
  /** Read-only count query returning one `total` column. */
  sql: string;
}

export const NAV_COUNT_DEFINITIONS: readonly NavCountDefinition[] = [
  {
    /* Enquiries / Orders — still in flight (not delivered, rejected or cancelled). */
    href: "/manager/orders",
    minRole: "manager",
    sql: `SELECT COUNT(*) AS total
            FROM orders
           WHERE order_status NOT IN ('delivered', 'cancelled', 'rejected')`,
  },
  {
    /* Cancellation Refunds — manual refunds flagged but not yet completed. */
    href: "/manager/cancellation-refunds",
    minRole: "manager",
    sql: `SELECT COUNT(*) AS total
            FROM orders
           WHERE order_refunded = TRUE
             AND payment_status <> 'refunded'`,
  },
  {
    /* Manage Suggestions — everything not yet marked completed. */
    href: "/admin/suggestions",
    minRole: "admin",
    sql: `SELECT COUNT(*) AS total
            FROM suggestions
           WHERE status <> 'completed'`,
  },
  {
    /* Review Manager — every pending (hidden / unapproved) review on a variant. */
    href: "/admin/reviews",
    minRole: "admin",
    sql: `SELECT COUNT(*) AS total
            FROM product_reviews
           WHERE is_hidden = 1
             AND variant_id IS NOT NULL`,
  },
];
