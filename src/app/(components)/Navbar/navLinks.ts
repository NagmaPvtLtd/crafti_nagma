import type { ElementType } from "react";
import {
  Home,
  ShoppingBag,
  ShoppingCart,
  Package,
  User as UserIcon,
  LayoutDashboard,
  Boxes,
  ScrollText,
  ShieldCheck,
  ReceiptIndianRupee,
  RotateCcw,
  MessageSquare,
  TicketPercent,
  TrendingUp,
  UserCog,
  Heart,
  LayoutGrid,
  SlidersHorizontal,
  Lightbulb,
  Database,
} from "lucide-react";
import { UserRole } from "../../../types/User/UserRow.types";

export interface NavLink {
  href: string;
  label: string;
  /** `menu.*` message key — translated when set, `label` is the fallback. */
  labelKey?: string;
  icon: ElementType;
  /** Only match exact pathname — use for terminal/root routes only */
  exact?: boolean;
}

export interface NavSection {
  label: string;
  /** `menu.*` message key for the section heading, when translatable. */
  labelKey?: string;
  links: NavLink[];
}

export interface NavSearchChild {
  href: string;
  label: string;
  labelKey?: string;
}

/**
 * Nested settings pages shown under their parent page in the navbar search.
 * Keyed by the parent link's href.
 */
export const NAV_SEARCH_CHILDREN: Record<string, NavSearchChild[]> = {
  "/manager/product-studio": [
    {
      href: "/manager/product-studio/products",
      label: "All products",
      labelKey: "studioProducts",
    },
    {
      href: "/manager/product-studio/products/new",
      label: "Add a product",
      labelKey: "studioAddProduct",
    },
    {
      href: "/manager/product-studio/categories",
      label: "Categories",
      labelKey: "studioCategories",
    },
    {
      href: "/manager/product-studio/options",
      label: "Global Options",
      labelKey: "studioOptions",
    },
    {
      href: "/manager/product-studio/tags",
      label: "Global Tags",
      labelKey: "studioTags",
    },
  ],
};

/** Extra words that should find a page even when its label uses another name. */
export const NAV_SEARCH_ALIASES: Record<string, string[]> = {
  "/manager/product-studio": ["Product Studio"],
};

/* ------------------------------------------------------------------ */
/*  CUSTOMER — A-Z                                                     */
/* ------------------------------------------------------------------ */
export const CUSTOMER_LINKS: NavLink[] = [
  { href: "/", label: "Home", labelKey: "home", icon: Home, exact: true },
  {
    href: "/dashboard",
    label: "Dashboard",
    labelKey: "dashboard",
    icon: LayoutDashboard,
    exact: true,
  },
  { href: "/cart", label: "My Cart", labelKey: "myCart", icon: ShoppingCart },
  {
    href: "/dashboard/orders",
    label: "My Orders",
    labelKey: "myOrders",
    icon: Package,
  },
  {
    href: "/dashboard/profile",
    label: "My Profile",
    labelKey: "myProfile",
    icon: UserIcon,
  },
  {
    href: "/dashboard/wishlist",
    label: "My Wishlist",
    labelKey: "myWishlist",
    icon: Heart,
  },
  {
    href: "/suggestions",
    label: "Suggestions",
    labelKey: "suggestions",
    icon: Lightbulb,
  },
  {
    href: "/categories",
    label: "Categories",
    labelKey: "categories",
    icon: LayoutGrid,
  },
  {
    href: "/collections",
    label: "Collections",
    labelKey: "collections",
    icon: ShoppingBag,
  },
  {
    href: "/dashboard/custom-order",
    label: "Custom Order",
    labelKey: "customOrder",
    icon: TicketPercent,
  },
];

/* ------------------------------------------------------------------ */
/*  GUEST — logged-out visitors                                        */
/* ------------------------------------------------------------------ */
export const GUEST_LINKS: NavLink[] = [
  { href: "/", label: "Home", labelKey: "home", icon: Home, exact: true },
  {
    href: "/categories",
    label: "Categories",
    labelKey: "categories",
    icon: LayoutGrid,
  },
  {
    href: "/collections",
    label: "Collections",
    labelKey: "collections",
    icon: ShoppingBag,
  },
];

/* ------------------------------------------------------------------ */
/*  MANAGER — A-Z                                                      */
/* ------------------------------------------------------------------ */
export const MANAGER_LINKS: NavLink[] = [
  {
    href: "/manager/orders",
    label: "Enquiries / Orders",
    labelKey: "enquiries",
    icon: Package,
  },
  {
    href: "/manager/cancellation-refunds",
    label: "Cancellation Refund",
    labelKey: "cancellationRefund",
    icon: RotateCcw,
  },
  {
    href: "/manager/product-studio",
    label: "Project Studio",
    labelKey: "projectStudio",
    icon: Boxes,
  },
  {
    href: "/manager/dashboard",
    label: "Store Dashboard",
    labelKey: "storeDashboard",
    icon: LayoutDashboard,
    exact: true,
  },
  {
    href: "/manager/wishlist-trend",
    label: "Wishlist Trend",
    labelKey: "wishlistTrend",
    icon: TrendingUp,
  },
  {
    href: "/manager/global-values",
    label: "Global Values",
    labelKey: "globalValues",
    icon: SlidersHorizontal,
  },
  {
    href: "/manager/discounts",
    label: "Manage Discounts",
    labelKey: "manageDiscounts",
    icon: TicketPercent,
  },
];

/* ------------------------------------------------------------------ */
/*  ADMIN — A-Z                                                        */
/* ------------------------------------------------------------------ */
export const ADMIN_LINKS: NavLink[] = [
  {
    href: "/admin/dashboard",
    label: "Admin Dashboard",
    labelKey: "adminDashboard",
    icon: LayoutDashboard,
    exact: true,
  },
  {
    href: "/admin/audit-logs",
    label: "Audit Logs",
    labelKey: "auditLogs",
    icon: ScrollText,
  },
  {
    href: "/admin/suggestions",
    label: "Manage Suggestions",
    labelKey: "manageSuggestions",
    icon: Lightbulb,
  },
  {
    href: "/admin/reviews",
    label: "Review Manager",
    labelKey: "reviewManager",
    icon: MessageSquare,
  },
  {
    href: "/admin/payments",
    label: "Transactions",
    labelKey: "transactions",
    icon: ReceiptIndianRupee,
  },
  {
    href: "/admin/user-manager",
    label: "User Manager",
    labelKey: "userManager",
    icon: UserCog,
  },
];

/* ------------------------------------------------------------------ */
/*  SUPER ADMIN — A-Z                                                  */
/* ------------------------------------------------------------------ */
export const SUPER_ADMIN_LINKS: NavLink[] = [
  {
    href: "/admin",
    label: "Super Admin Dashboard",
    labelKey: "superAdminDashboard",
    icon: LayoutDashboard,
    exact: true,
  },
  {
    href: "/admin/settings",
    label: "Access Control",
    labelKey: "accessControl",
    icon: ShieldCheck,
  },
  {
    href: "/admin/redis",
    label: "Redis Control",
    labelKey: "redisControl",
    icon: Database,
  },
];

export function getSectionsForRole(role: UserRole): NavSection[] {
  const isSuperAdmin = role === "super_admin";
  const isAdmin = role === "admin" || isSuperAdmin;
  const isManager = role === "manager" || isAdmin;

  if (!isManager) {
    return [{ label: "", labelKey: "", links: CUSTOMER_LINKS }];
  }

  const sections: NavSection[] = [];
  sections.push({
    label: "Dashboard",
    labelKey: "sectionDashboard",
    links: CUSTOMER_LINKS,
  });
  sections.push({
    label: "Store Manager",
    labelKey: "sectionStoreManager",
    links: MANAGER_LINKS,
  });
  if (isAdmin)
    sections.push({
      label: "Admin",
      labelKey: "sectionAdmin",
      links: ADMIN_LINKS,
    });
  if (isSuperAdmin)
    sections.push({
      label: "Super Admin",
      labelKey: "sectionSuperAdmin",
      links: SUPER_ADMIN_LINKS,
    });

  return sections;
}

export function isStaffRole(role: string): boolean {
  return role === "manager" || role === "admin" || role === "super_admin";
}
