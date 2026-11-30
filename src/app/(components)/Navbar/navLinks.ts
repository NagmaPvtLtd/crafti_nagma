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
  MessageSquare,
  TicketPercent,
  TrendingUp,
  UserCog,
  Heart,
  LayoutGrid,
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

/* ------------------------------------------------------------------ */
/*  CUSTOMER — A-Z                                                     */
/* ------------------------------------------------------------------ */
export const CUSTOMER_LINKS: NavLink[] = [
  { href: "/", label: "Home", labelKey: "home", icon: Home, exact: true },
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
/*  MANAGER — A-Z                                                      */
/* ------------------------------------------------------------------ */
export const MANAGER_LINKS: NavLink[] = [
  { href: "/admin/orders", label: "Enquiries / Orders", icon: Package },
  { href: "/manager/product-studio", label: "Project Studio", icon: Boxes },
  {
    href: "/manager/dashboard",
    label: "Store Dashboard",
    icon: LayoutDashboard,
    exact: true,
  },
  { href: "/manager/wishlist-trend", label: "Wishlist Trend", icon: TrendingUp },
];

/* ------------------------------------------------------------------ */
/*  ADMIN — A-Z                                                        */
/* ------------------------------------------------------------------ */
export const ADMIN_LINKS: NavLink[] = [
  { href: "/admin/audit-logs", label: "Audit Logs", icon: ScrollText },
  { href: "/admin/discounts", label: "Manage Discounts", icon: TicketPercent },
  { href: "/admin/reviews", label: "Review Manager", icon: MessageSquare },
  { href: "/admin/payments", label: "Transactions", icon: ReceiptIndianRupee },
  { href: "/admin/user-manager", label: "User Manager", icon: UserCog },
];

/* ------------------------------------------------------------------ */
/*  SUPER ADMIN — A-Z                                                  */
/* ------------------------------------------------------------------ */
export const SUPER_ADMIN_LINKS: NavLink[] = [
  { href: "/admin/settings", label: "Access Control", icon: ShieldCheck },
  {
    href: "/admin/dashboard",
    label: "Admin Dashboard",
    icon: LayoutDashboard,
    exact: true,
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
  sections.push({ label: "Store Manager", links: MANAGER_LINKS });
  if (isAdmin) sections.push({ label: "Admin", links: ADMIN_LINKS });
  if (isSuperAdmin)
    sections.push({ label: "Super Admin", links: SUPER_ADMIN_LINKS });

  return sections;
}

export function isStaffRole(role: string): boolean {
  return role === "manager" || role === "admin" || role === "super_admin";
}
