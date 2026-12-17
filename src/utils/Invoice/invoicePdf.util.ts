import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";

import type { OrderInvoiceSnapshot } from "../../types/Invoice/invoice.types";

/**
 * invoicePdf.util.ts
 *
 * Builds a real, multi-page PDF invoice with `pdf-lib`. Long orders flow onto
 * new pages row by row; totals move to a new page when they do not fit. No
 * image conversion is involved.
 */

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const HEADER_HEIGHT = 92;
const FOOTER_TOP = PAGE_HEIGHT - 46;
const CONTENT_LIMIT = PAGE_HEIGHT - 64;
const ROW_HEIGHT = 34;

const COLORS = {
  rose: rgb(0.882, 0.114, 0.278),
  roseSoft: rgb(1, 0.969, 0.969),
  roseSoftText: rgb(0.627, 0.071, 0.224),
  pink: rgb(1, 0.898, 0.922),
  pinkLine: rgb(0.984, 0.443, 0.522),
  amberSoft: rgb(1, 0.984, 0.961),
  amberText: rgb(0.573, 0.251, 0.055),
  amberBar: rgb(0.961, 0.62, 0.043),
  dark: rgb(0.11, 0.098, 0.09),
  text: rgb(0.2, 0.184, 0.169),
  muted: rgb(0.47, 0.443, 0.424),
  border: rgb(0.906, 0.898, 0.894),
  rowAlt: rgb(0.98, 0.98, 0.976),
  white: rgb(1, 1, 1),
};

/** Columns shared by the header and every row. */
const COLUMNS = {
  numberCenter: MARGIN + 12,
  itemX: MARGIN + 26,
  itemWidth: 208,
  skuX: 290,
  skuWidth: 90,
  qtyCenter: 404,
  priceRight: 488,
  totalRight: PAGE_WIDTH - MARGIN,
};

interface TextOptions {
  font: PDFFont;
  size?: number;
  color?: ReturnType<typeof rgb>;
  align?: "left" | "center" | "right";
}

/** Standard PDF fonts use WinAnsi; replace characters it cannot encode. */
function toPdfText(value: string): string {
  return value
    .replace(/₹/g, "Rs. ")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/\u00a0/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

function formatMoney(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? "-" : "";
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safe));
  return `${sign}Rs. ${formatted}`;
}

function formatDate(value: string | null): string {
  if (!value) return "-";
  const normalized = value.includes("T")
    ? value
    : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;
  const day = date.getUTCDate().toString().padStart(2, "0");
  const month = date.toLocaleString("en-GB", {
    month: "short",
    timeZone: "UTC",
  });
  const year = date.getUTCFullYear();
  const hh = date.getUTCHours().toString().padStart(2, "0");
  const mm = date.getUTCMinutes().toString().padStart(2, "0");
  return `${day} ${month} ${year}, ${hh}:${mm} UTC`;
}

function fitText(
  font: PDFFont,
  size: number,
  value: string,
  maxWidth: number,
): string {
  let clean = toPdfText(value).replace(/\s+/g, " ").trim();
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;

  const suffix = "...";
  while (
    clean.length > 0 &&
    font.widthOfTextAtSize(clean + suffix, size) > maxWidth
  ) {
    clean = clean.slice(0, -1);
  }
  return `${clean.trimEnd()}${suffix}`;
}

function drawText(
  page: PDFPage,
  value: string,
  x: number,
  topY: number,
  options: TextOptions,
): void {
  const { font, size = 9, color = COLORS.text, align = "left" } = options;
  const safe = toPdfText(value);
  const width = font.widthOfTextAtSize(safe, size);
  const drawX =
    align === "right" ? x - width : align === "center" ? x - width / 2 : x;

  page.drawText(safe, {
    x: drawX,
    y: PAGE_HEIGHT - topY,
    size,
    font,
    color,
  });
}

function drawRect(
  page: PDFPage,
  x: number,
  topY: number,
  width: number,
  height: number,
  color: ReturnType<typeof rgb>,
): void {
  page.drawRectangle({
    x,
    y: PAGE_HEIGHT - topY - height,
    width,
    height,
    color,
  });
}

function drawLine(
  page: PDFPage,
  x1: number,
  topY1: number,
  x2: number,
  topY2: number,
  color: ReturnType<typeof rgb>,
  thickness = 0.75,
): void {
  page.drawLine({
    start: { x: x1, y: PAGE_HEIGHT - topY1 },
    end: { x: x2, y: PAGE_HEIGHT - topY2 },
    thickness,
    color,
  });
}

function drawHeader(
  page: PDFPage,
  snapshot: OrderInvoiceSnapshot,
  regular: PDFFont,
  bold: PDFFont,
): void {
  drawRect(page, 0, 0, PAGE_WIDTH, HEADER_HEIGHT, COLORS.rose);
  drawRect(page, 0, HEADER_HEIGHT, PAGE_WIDTH, 4, COLORS.pinkLine);

  drawText(page, snapshot.company.name, MARGIN, 44, {
    font: bold,
    size: 21,
    color: COLORS.white,
  });
  drawText(page, "Handmade crochet & embroidery, made to order", MARGIN, 59, {
    font: regular,
    size: 8.5,
    color: COLORS.pink,
  });
  drawText(page, snapshot.company.website, MARGIN, 75, {
    font: regular,
    size: 8,
    color: COLORS.pink,
  });

  drawText(page, "INVOICE", PAGE_WIDTH - MARGIN, 38, {
    font: bold,
    size: 18,
    color: COLORS.white,
    align: "right",
  });
  drawText(page, snapshot.invoiceNumber, PAGE_WIDTH - MARGIN, 56, {
    font: bold,
    size: 10.5,
    color: COLORS.white,
    align: "right",
  });
  drawText(page, `Order ${snapshot.orderNumber}`, PAGE_WIDTH - MARGIN, 72, {
    font: regular,
    size: 8.5,
    color: COLORS.pink,
    align: "right",
  });
}

function drawPartyBoxes(
  page: PDFPage,
  snapshot: OrderInvoiceSnapshot,
  regular: PDFFont,
  bold: PDFFont,
  top: number,
): void {
  const gap = 16;
  const boxWidth = (CONTENT_WIDTH - gap) / 2;
  const boxHeight = 98;
  const leftX = MARGIN;
  const rightX = MARGIN + boxWidth + gap;
  const innerWidth = boxWidth - 28;

  /* Billed to */
  drawRect(page, leftX, top, boxWidth, boxHeight, COLORS.roseSoft);
  drawRect(page, leftX, top, 4, boxHeight, COLORS.rose);
  drawText(page, "BILLED TO", leftX + 14, top + 16, {
    font: bold,
    size: 7.5,
    color: COLORS.roseSoftText,
  });
  drawText(
    page,
    fitText(bold, 11.5, snapshot.buyer.name, innerWidth),
    leftX + 14,
    top + 34,
    { font: bold, size: 11.5, color: COLORS.dark },
  );
  drawText(
    page,
    fitText(regular, 8.5, snapshot.buyer.email, innerWidth),
    leftX + 14,
    top + 51,
    { font: regular, size: 8.5, color: COLORS.muted },
  );
  drawText(
    page,
    fitText(regular, 8.5, snapshot.buyer.phone, innerWidth),
    leftX + 14,
    top + 64,
    { font: regular, size: 8.5, color: COLORS.muted },
  );
  drawText(
    page,
    fitText(
      regular,
      8,
      `Paid: ${formatDate(snapshot.paidAt)}`,
      innerWidth,
    ),
    leftX + 14,
    top + 82,
    { font: regular, size: 8, color: COLORS.muted },
  );

  /* Shipped to */
  const s = snapshot.shipping;
  const addressLines = [
    s.addressLine1,
    [s.addressLine2, s.landmark].filter(Boolean).join(", "),
    [s.city, s.state, s.postalCode].filter(Boolean).join(", "),
    s.country,
  ]
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 3);

  drawRect(page, rightX, top, boxWidth, boxHeight, COLORS.amberSoft);
  drawRect(page, rightX, top, 4, boxHeight, COLORS.amberBar);
  drawText(page, "SHIPPED TO", rightX + 14, top + 16, {
    font: bold,
    size: 7.5,
    color: COLORS.amberText,
  });
  drawText(
    page,
    fitText(bold, 11.5, s.name, innerWidth),
    rightX + 14,
    top + 34,
    { font: bold, size: 11.5, color: COLORS.dark },
  );

  addressLines.forEach((line, index) => {
    drawText(
      page,
      fitText(regular, 8.5, line, innerWidth),
      rightX + 14,
      top + 51 + index * 14,
      { font: regular, size: 8.5, color: COLORS.muted },
    );
  });
}

function drawTableHeader(
  page: PDFPage,
  bold: PDFFont,
  top: number,
): number {
  drawRect(page, MARGIN, top, CONTENT_WIDTH, 24, COLORS.dark);
  const baseline = top + 16;

  drawText(page, "#", COLUMNS.numberCenter, baseline, {
    font: bold,
    size: 7.5,
    color: COLORS.white,
    align: "center",
  });
  drawText(page, "ITEM", COLUMNS.itemX, baseline, {
    font: bold,
    size: 7.5,
    color: COLORS.white,
  });
  drawText(page, "SKU", COLUMNS.skuX, baseline, {
    font: bold,
    size: 7.5,
    color: COLORS.white,
  });
  drawText(page, "QTY", COLUMNS.qtyCenter, baseline, {
    font: bold,
    size: 7.5,
    color: COLORS.white,
    align: "center",
  });
  drawText(page, "PRICE", COLUMNS.priceRight, baseline, {
    font: bold,
    size: 7.5,
    color: COLORS.white,
    align: "right",
  });
  drawText(page, "TOTAL", COLUMNS.totalRight, baseline, {
    font: bold,
    size: 7.5,
    color: COLORS.white,
    align: "right",
  });

  return top + 24;
}

function drawItemRow(
  page: PDFPage,
  snapshot: OrderInvoiceSnapshot,
  index: number,
  top: number,
  regular: PDFFont,
  bold: PDFFont,
): void {
  const item = snapshot.items[index];

  if (index % 2 === 1) {
    drawRect(page, MARGIN, top, CONTENT_WIDTH, ROW_HEIGHT, COLORS.rowAlt);
  }

  const baseline = top + 21;

  drawText(page, String(index + 1), COLUMNS.numberCenter, baseline, {
    font: regular,
    size: 8.5,
    color: COLORS.muted,
    align: "center",
  });
  drawText(
    page,
    fitText(bold, 9.5, item.productName, COLUMNS.itemWidth),
    COLUMNS.itemX,
    top + 14,
    { font: bold, size: 9.5, color: COLORS.dark },
  );
  if (item.variantName) {
    drawText(
      page,
      fitText(regular, 8, item.variantName, COLUMNS.itemWidth),
      COLUMNS.itemX,
      top + 26,
      { font: regular, size: 8, color: COLORS.muted },
    );
  }
  drawText(
    page,
    fitText(regular, 8, item.sku, COLUMNS.skuWidth),
    COLUMNS.skuX,
    baseline,
    { font: regular, size: 8, color: COLORS.muted },
  );
  drawText(page, String(item.quantity), COLUMNS.qtyCenter, baseline, {
    font: regular,
    size: 9,
    color: COLORS.dark,
    align: "center",
  });
  drawText(page, formatMoney(item.price), COLUMNS.priceRight, baseline, {
    font: regular,
    size: 9,
    color: COLORS.text,
    align: "right",
  });
  drawText(page, formatMoney(item.total), COLUMNS.totalRight, baseline, {
    font: bold,
    size: 9,
    color: COLORS.dark,
    align: "right",
  });
  drawLine(
    page,
    MARGIN,
    top + ROW_HEIGHT,
    PAGE_WIDTH - MARGIN,
    top + ROW_HEIGHT,
    COLORS.border,
    0.5,
  );
}

function drawTotals(
  page: PDFPage,
  snapshot: OrderInvoiceSnapshot,
  top: number,
  regular: PDFFont,
  bold: PDFFont,
): void {
  const boxWidth = 230;
  const boxHeight = 124;
  const boxX = PAGE_WIDTH - MARGIN - boxWidth;
  const labelX = boxX + 14;
  const valueX = boxX + boxWidth - 14;

  drawRect(page, boxX, top, boxWidth, boxHeight, COLORS.white);
  drawLine(page, boxX, top, boxX + boxWidth, top, COLORS.border, 1);
  drawLine(
    page,
    boxX,
    top + boxHeight,
    boxX + boxWidth,
    top + boxHeight,
    COLORS.border,
    1,
  );
  drawLine(page, boxX, top, boxX, top + boxHeight, COLORS.border, 1);
  drawLine(
    page,
    boxX + boxWidth,
    top,
    boxX + boxWidth,
    top + boxHeight,
    COLORS.border,
    1,
  );

  const rows = [
    { label: "Subtotal", value: snapshot.money.itemsSubTotal },
    { label: "Delivery charges", value: snapshot.money.deliveryCharges },
    { label: "Discount", value: -snapshot.money.discount },
    { label: "Razorpay fee (incl. GST)", value: snapshot.money.razorpayFee },
  ];

  rows.forEach((row, index) => {
    const baseline = top + 18 + index * 17;
    drawText(page, row.label, labelX, baseline, {
      font: regular,
      size: 8.5,
      color: COLORS.muted,
    });
    drawText(page, formatMoney(row.value), valueX, baseline, {
      font: bold,
      size: 8.5,
      color: COLORS.text,
      align: "right",
    });
  });

  const totalTop = top + 88;
  drawRect(page, boxX + 6, totalTop, boxWidth - 12, 28, COLORS.roseSoft);
  drawText(page, "TOTAL PAID", labelX, totalTop + 18, {
    font: bold,
    size: 9,
    color: COLORS.roseSoftText,
  });
  drawText(
    page,
    formatMoney(snapshot.money.grandTotalFeeIncluded),
    valueX - 2,
    totalTop + 18,
    {
      font: bold,
      size: 11,
      color: COLORS.roseSoftText,
      align: "right",
    },
  );

  const paymentBits = [
    snapshot.paymentMethod
      ? `Paid via ${snapshot.paymentMethod.toUpperCase()}`
      : "Paid",
    snapshot.paymentReference ? `Ref ${snapshot.paymentReference}` : null,
  ].filter(Boolean) as string[];

  drawText(
    page,
    fitText(
      regular,
      8,
      paymentBits.join("  |  "),
      CONTENT_WIDTH,
    ),
    boxX,
    top + boxHeight + 16,
    { font: regular, size: 8, color: COLORS.muted },
  );
}

function drawFooters(
  pages: PDFPage[],
  snapshot: OrderInvoiceSnapshot,
  regular: PDFFont,
  bold: PDFFont,
): void {
  const totalPages = pages.length;

  pages.forEach((page, index) => {
    drawLine(
      page,
      MARGIN,
      FOOTER_TOP,
      PAGE_WIDTH - MARGIN,
      FOOTER_TOP,
      COLORS.border,
      0.75,
    );
    drawText(page, "Thank you for supporting handmade.", PAGE_WIDTH / 2, FOOTER_TOP + 16, {
      font: bold,
      size: 9.5,
      color: COLORS.dark,
      align: "center",
    });
    drawText(
      page,
      `${snapshot.company.name} | ${snapshot.company.website} | Computer-generated invoice`,
      PAGE_WIDTH / 2,
      FOOTER_TOP + 30,
      {
        font: regular,
        size: 7.5,
        color: COLORS.muted,
        align: "center",
      },
    );
    drawText(page, `Page ${index + 1} of ${totalPages}`, PAGE_WIDTH - MARGIN, FOOTER_TOP + 30, {
      font: regular,
      size: 7.5,
      color: COLORS.muted,
      align: "right",
    });
  });
}

/**
 * Builds the invoice as a print-ready A4 PDF.
 *
 * @async
 * @function buildInvoicePdf
 * @description Lays out the header, billed/shipped boxes, item table, money
 *              totals and footer. Rows automatically continue on a new page
 *              when the page is full, and the totals block moves to a fresh
 *              page when it does not fit. Every page gets a footer with
 *              `Page X of Y`.
 *
 * @param {OrderInvoiceSnapshot} snapshot - The immutable invoice data
 * @returns {Promise<Buffer>} PDF bytes
 */
export async function buildInvoicePdf(
  snapshot: OrderInvoiceSnapshot,
): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`Invoice ${snapshot.invoiceNumber}`);
  pdfDoc.setAuthor(snapshot.company.name);
  pdfDoc.setSubject(`Invoice for order ${snapshot.orderNumber}`);

  const regular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  pages.push(page);

  drawHeader(page, snapshot, regular, bold);

  let y = 112;
  drawPartyBoxes(page, snapshot, regular, bold, y);
  y += 98 + 16;

  drawText(
    page,
    `Invoice date: ${formatDate(snapshot.paidAt ?? snapshot.orderPlacedAt)}`,
    MARGIN,
    y + 12,
    { font: regular, size: 8, color: COLORS.muted },
  );
  y += 22;

  y = drawTableHeader(page, bold, y);

  const addContentPage = (withTableHeader: boolean): void => {
    page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pages.push(page);
    drawHeader(page, snapshot, regular, bold);
    drawText(
      page,
      `Order ${snapshot.orderNumber} - continued`,
      MARGIN,
      112,
      { font: regular, size: 9, color: COLORS.muted },
    );
    y = 124;
    if (withTableHeader) {
      y = drawTableHeader(page, bold, y);
    }
  };

  const ensureSpace = (needed: number, withTableHeader: boolean): void => {
    if (y + needed <= CONTENT_LIMIT) return;
    addContentPage(withTableHeader);
  };

  if (snapshot.items.length === 0) {
    drawText(page, "No items on this invoice.", COLUMNS.itemX, y + 22, {
      font: regular,
      size: 9,
      color: COLORS.muted,
    });
    y += ROW_HEIGHT;
  } else {
    snapshot.items.forEach((_, index) => {
      ensureSpace(ROW_HEIGHT, true);
      drawItemRow(page, snapshot, index, y, regular, bold);
      y += ROW_HEIGHT;
    });
  }

  /* Totals box + payment line need about 160pt of vertical room. */
  ensureSpace(166, false);
  drawTotals(page, snapshot, y + 14, regular, bold);

  drawFooters(pages, snapshot, regular, bold);

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}
