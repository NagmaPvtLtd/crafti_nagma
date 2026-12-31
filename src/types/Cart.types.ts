import type { PersonalizationData } from "./Order/Order.types";
import type {
  AppliedCartDiscount,
  CartDiscountNotice,
  PricingBreakdown,
} from "./Discount/discount.types";

export type CartItemView = {
  variantId: string;
  sku: string;
  productName: string;
  productCode: string;
  name: string;
  href: string;
  imageUrl: string | null;
  price: number;
  compareAtPrice: number | null;
  deliveryCharges: number;
  quantity: number;
  lineTotal: number;
  personalizationData: PersonalizationData | null;
  stock: number;
  minOrderQty: number | null;
  maxOrderQty: number | null;
  status: "active" | "inactive";
  available: boolean;
};

export type CartSummary = {
  itemCount: number;
  quantity: number;
  subtotal: number;
};

export type CartResponse = {
  ok: true;
  items: CartItemView[];
  summary: CartSummary;
  pricing: PricingBreakdown;
  discount: AppliedCartDiscount | null;
  discountRemoved: CartDiscountNotice | null;
};
