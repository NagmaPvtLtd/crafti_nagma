/**
 * invoice.types.ts
 *
 * Shapes for the invoice job payload. The issued invoice itself is the PDF
 * stored in ImageKit; this snapshot is the immutable data used to build it.
 */

/** One ordered line frozen at issue time. */
export interface InvoiceLineItem {
  productName: string;
  variantName: string | null;
  sku: string;
  price: number;
  quantity: number;
  total: number;
}

/** Billing and shipping address frozen at issue time. */
export interface InvoiceAddress {
  name: string;
  phone: string;
  email: string;
  addressLine1: string;
  addressLine2: string;
  landmark: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

/** Company details printed on every invoice. */
export interface InvoiceCompany {
  name: string;
  website: string;
  /** WhatsApp contact shown in the invoice footer. */
  whatsapp: string;
}

/** The complete immutable invoice snapshot. */
export interface OrderInvoiceSnapshot {
  /** Human-readable invoice number, e.g. `INV-<orderNumber>`. */
  invoiceNumber: string;
  orderId: string;
  orderNumber: string;
  /** Owning user id, or `null` when the order has no account. */
  userId: string | null;
  orderPlacedAt: string;
  paidAt: string | null;
  paymentMethod: string | null;
  paymentReference: string | null;
  buyer: {
    name: string;
    email: string;
    phone: string;
  };
  shipping: InvoiceAddress;
  items: InvoiceLineItem[];
  money: {
    itemsSubTotal: number;
    deliveryCharges: number;
    discount: number;
    /** Sum of each line's one-time personalization extra charge. */
    extraCharges: number;
    razorpayFee: number;
    totalBeforeFee: number;
    grandTotalFeeIncluded: number;
  };
  company: InvoiceCompany;
}
