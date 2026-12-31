import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";

import type { OrderInvoiceSnapshot } from "../../types/Invoice/invoice.types";
import { whatsappNumber as DEFAULT_WHATSAPP } from "../main.util";
import { resolveInvoiceBreakdown } from "./invoiceBreakdown.util";

/**
 * invoicePdf.util.ts
 *
 * Builds a clean, print-ready A4 PDF invoice with `pdf-lib`. Long orders flow
 * onto new pages row by row; totals move to a new page when they do not fit.
 * Item names wrap inside their fixed column instead of truncating.
 */

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_TOP = PAGE_HEIGHT - 54;
const CONTENT_LIMIT = FOOTER_TOP - 16;
const LOGO_PATH = path.join(process.cwd(), "public", "icons", "icon-192.png");
const LOGO_SIZE = 36;

const COLORS = {
  black: rgb(0, 0, 0),
  dark: rgb(0.11, 0.098, 0.09),
  text: rgb(0.2, 0.184, 0.169),
  muted: rgb(0.45, 0.43, 0.41),
  border: rgb(0.87, 0.86, 0.85),
};

/** Columns shared by the table header and every item row. */
const COLUMNS = {
  numberX: MARGIN,
  itemX: MARGIN + 24,
  itemWidth: 232,
  qtyCenter: 344,
  priceRight: 456,
  totalRight: PAGE_WIDTH - MARGIN,
};

interface TextOptions {
  font: PDFFont;
  size?: number;
  color?: ReturnType<typeof rgb>;
  align?: "left" | "center" | "right";
}

interface InfoEntry {
  text: string;
  font: PDFFont;
  size: number;
  color: ReturnType<typeof rgb>;
  lineHeight: number;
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

/** Stored timestamps are UTC; every date printed on the invoice is India time (IST). */
const INVOICE_TIME_ZONE = "Asia/Kolkata";

/**
 * Reads a stored timestamp. The database keeps plain UTC text such as
 * `2026-12-17 15:44:10` with no time zone marker, so the parts are taken as
 * UTC directly. ISO strings with a `Z` or an offset are also accepted.
 */
function parseUtcTimestamp(value: string): Date | null {
  const raw = value.trim();
  if (!raw) return null;

  const plain = raw.match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/,
  );
  if (plain) {
    const [, y, mo, d, h, mi, sec = "0"] = plain;
    const ms = Date.UTC(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h),
      Number(mi),
      Number(sec),
    );
    return Number.isNaN(ms) ? null : new Date(ms);
  }

  const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : `${raw}Z`;
  const date = new Date(withZone);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value: string | null): string {
  if (!value) return "-";
  const date = parseUtcTimestamp(value);
  if (!date) return value;

  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: INVOICE_TIME_ZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);

  return formatted;
}

/**
 * Splits text into lines that each fit `maxWidth`. Words are kept whole where
 * possible; a single too-long word is hard-broken so it can never cross the
 * column edge.
 */
function wrapText(
  font: PDFFont,
  size: number,
  value: string,
  maxWidth: number,
): string[] {
  const clean = toPdfText(value).replace(/\s+/g, " ").trim();
  if (!clean) return [];

  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      current = "";
    }

    let rest = word;
    while (font.widthOfTextAtSize(rest, size) > maxWidth) {
      let cut = rest.length;
      while (
        cut > 1 &&
        font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth
      ) {
        cut -= 1;
      }
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    current = rest;
  }

  if (current) lines.push(current);
  return lines;
}

function drawText(
  page: PDFPage,
  value: string,
  x: number,
  baselineFromTop: number,
  options: TextOptions,
): void {
  const { font, size = 9, color = COLORS.text, align = "left" } = options;
  const safe = toPdfText(value);
  const width = font.widthOfTextAtSize(safe, size);
  const drawX =
    align === "right" ? x - width : align === "center" ? x - width / 2 : x;

  page.drawText(safe, {
    x: drawX,
    y: PAGE_HEIGHT - baselineFromTop,
    size,
    font,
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

function paymentMethodLabel(method: string | null): string {
  if (!method) return "Paid";
  const clean = method.trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : "Paid";
}

async function loadLogo(pdfDoc: PDFDocument): Promise<PDFImage | null> {
  try {
    const bytes = await readFile(LOGO_PATH);
    return await pdfDoc.embedPng(bytes);
  } catch (err) {
    console.warn("[INVOICE PDF] Could not load logo:", err);
    return null;
  }
}

/**
 * Plain white header: logo + brand on the left, document title, order id and
 * invoice date on the right. A thin rule closes the header.
 */
function drawHeader(
  page: PDFPage,
  snapshot: OrderInvoiceSnapshot,
  regular: PDFFont,
  bold: PDFFont,
  logo: PDFImage | null,
): void {
  const logoTop = 26;

  if (logo) {
    page.drawImage(logo, {
      x: MARGIN,
      y: PAGE_HEIGHT - logoTop - LOGO_SIZE,
      width: LOGO_SIZE,
      height: LOGO_SIZE,
    });
  }

  const brandX = logo ? MARGIN + LOGO_SIZE + 12 : MARGIN;
  drawText(page, snapshot.company.name, brandX, 44, {
    font: bold,
    size: 16,
    color: COLORS.dark,
  });
  drawText(page, "Stitch by stitch, made just for you.", brandX, 58, {
    font: regular,
    size: 8.5,
    color: COLORS.muted,
  });

  const rightX = PAGE_WIDTH - MARGIN;
  drawText(page, "PAYMENT INVOICE", rightX, 40, {
    font: bold,
    size: 15,
    color: COLORS.dark,
    align: "right",
  });
  drawText(page, `Order ID: ${snapshot.orderNumber}`, rightX, 56, {
    font: regular,
    size: 9,
    color: COLORS.text,
    align: "right",
  });
  drawText(
    page,
    `Invoice date: ${formatDate(snapshot.paidAt ?? snapshot.orderPlacedAt)}`,
    rightX,
    70,
    {
      font: regular,
      size: 8.5,
      color: COLORS.muted,
      align: "right",
    },
  );

  drawLine(page, MARGIN, 86, rightX, 86, COLORS.border, 0.75);
}

/**
 * Three plain columns on white: Shipped / Billed to, Payment details, and
 * Order summary. No boxes, no tinted fills. Returns the y below the section.
 */
function drawInfoSection(
  page: PDFPage,
  snapshot: OrderInvoiceSnapshot,
  regular: PDFFont,
  bold: PDFFont,
  top: number,
): number {
  const gap = 12;
  const colWidths = [170, 130, CONTENT_WIDTH - 170 - 130 - gap * 2];
  const columnsX = [
    MARGIN,
    MARGIN + colWidths[0] + gap,
    MARGIN + colWidths[0] + colWidths[1] + gap * 2,
  ];

  const drawColumn = (
    x: number,
    width: number,
    label: string,
    entries: InfoEntry[],
  ): number => {
    let y = top;
    drawText(page, label, x, y + 9, {
      font: bold,
      size: 7.5,
      color: COLORS.black,
    });
    y += 15;

    for (const entry of entries) {
      const lines = wrapText(entry.font, entry.size, entry.text, width);
      for (let i = 0; i < lines.length; i += 1) {
        drawText(page, lines[i], x, y + entry.size + i * entry.lineHeight, {
          font: entry.font,
          size: entry.size,
          color: entry.color,
        });
      }
      if (lines.length > 0) y += lines.length * entry.lineHeight + 3;
    }

    return y;
  };

  const buyer = snapshot.buyer;
  const ship = snapshot.shipping;

  const addressParts = [
    ship.addressLine1,
    [ship.addressLine2, ship.landmark].filter(Boolean).join(", "),
    [ship.city, ship.state, ship.postalCode].filter(Boolean).join(", "),
    ship.country,
  ]
    .map((part) => part.trim())
    .filter(Boolean);
  const addressText = addressParts.join(", ");
  const shipEmail = ship.email || buyer.email;

  const shippedEntries: InfoEntry[] = [
    {
      text: ship.name,
      font: regular,
      size: 10,
      color: COLORS.text,
      lineHeight: 13,
    },
    {
      text: addressText,
      font: regular,
      size: 8.5,
      color: COLORS.text,
      lineHeight: 11,
    },
  ];
  if (shipEmail) {
    shippedEntries.push({
      text: shipEmail,
      font: regular,
      size: 8.5,
      color: COLORS.text,
      lineHeight: 11,
    });
  }
  if (ship.phone) {
    shippedEntries.push({
      text: ship.phone,
      font: regular,
      size: 8.5,
      color: COLORS.text,
      lineHeight: 11,
    });
  }

  const paymentEntries: InfoEntry[] = [
    {
      text: `Method: ${paymentMethodLabel(snapshot.paymentMethod)}`,
      font: regular,
      size: 8.5,
      color: COLORS.text,
      lineHeight: 11,
    },
  ];
  if (snapshot.paymentReference) {
    paymentEntries.push({
      text: `Reference: ${snapshot.paymentReference}`,
      font: regular,
      size: 8.5,
      color: COLORS.text,
      lineHeight: 11,
    });
  }
  if (snapshot.paidAt) {
    paymentEntries.push({
      text: `Paid on: ${formatDate(snapshot.paidAt)}`,
      font: regular,
      size: 8.5,
      color: COLORS.text,
      lineHeight: 11,
    });
  }

  const shippedBottom = drawColumn(
    columnsX[0],
    colWidths[0],
    "SHIPPED / BILLED TO",
    shippedEntries,
  );
  const paymentBottom = drawColumn(
    columnsX[1],
    colWidths[1],
    "PAYMENT DETAILS",
    paymentEntries,
  );

  /* Order summary: borderless label/value rows inside the right column. */
  const sx = columnsX[2];
  const sw = colWidths[2];
  drawText(page, "ORDER SUMMARY", sx, top + 9, {
    font: bold,
    size: 7.5,
    color: COLORS.black,
  });
  let sy = top + 15;

  /* Old snapshots may miss the coupon and extra-charge fields; the shared
     breakdown treats missing values as 0 and falls back to a plain discount. */
  const breakdown = resolveInvoiceBreakdown(snapshot.money);
  const summaryRows: {
    label: string;
    value: number;
    strike?: number;
    isDeduction?: boolean;
  }[] = [
    { label: "Subtotal", value: breakdown.subtotal },
    {
      label: "Delivery charges",
      value: breakdown.delivery.net,
      ...(breakdown.delivery.gross > breakdown.delivery.net
        ? { strike: breakdown.delivery.gross }
        : {}),
    },
    {
      label: breakdown.discount.couponCode
        ? `Discount Coupon: ${breakdown.discount.couponCode}`
        : "Discount",
      value: breakdown.discount.amount,
      isDeduction: true,
    },
    ...(breakdown.extraCharges > 0
      ? [
          {
            label: "Extra charges (personalization)",
            value: breakdown.extraCharges,
          },
        ]
      : []),
    {
      label: "Razorpay fee (incl. GST)",
      value: breakdown.fee.net,
      ...(breakdown.fee.gross > breakdown.fee.net
        ? { strike: breakdown.fee.gross }
        : {}),
    },
  ];

  const summaryLabelSize = 7.5;
  const summaryValueSize = 7.5;
  const summaryStrikeSize = 6.5;
  const summaryLineHeight = 10;
  const freeColor = rgb(0.88, 0.33, 0.42);

  for (const row of summaryRows) {
    const isFree = !row.isDeduction && row.value <= 0;
    const valueText = row.isDeduction
      ? `-${formatMoney(row.value)}`
      : isFree
        ? "Free"
        : formatMoney(row.value);
    const valueFont = isFree ? bold : regular;
    const valueWidth = valueFont.widthOfTextAtSize(
      toPdfText(valueText),
      summaryValueSize,
    );

    const strikeText =
      row.strike !== undefined ? formatMoney(row.strike) : null;
    const strikeWidth = strikeText
      ? regular.widthOfTextAtSize(toPdfText(strikeText), summaryStrikeSize)
      : 0;
    const strikeGap = strikeText ? 4 : 0;

    const valueRight = sx + sw;
    const valueX = valueRight - valueWidth;
    const strikeX = valueX - strikeGap - strikeWidth;
    const valueBlockStart = strikeText ? Math.max(sx, strikeX) : valueX;
    const labelMaxWidth = Math.max(30, valueBlockStart - 6 - sx);
    const labelLines = wrapText(
      regular,
      summaryLabelSize,
      row.label,
      labelMaxWidth,
    );
    const label = labelLines.length > 0 ? labelLines : [row.label];
    const baseline = sy + 8;

    label.forEach((line, index) => {
      drawText(page, line, sx, baseline + index * summaryLineHeight, {
        font: regular,
        size: summaryLabelSize,
        color: COLORS.text,
      });
    });

    if (strikeText) {
      drawText(page, strikeText, strikeX, baseline, {
        font: regular,
        size: summaryStrikeSize,
        color: COLORS.muted,
      });
      const strikeTop = baseline - summaryStrikeSize * 0.32;
      drawLine(page, strikeX, strikeTop, strikeX + strikeWidth, strikeTop, COLORS.muted, 0.5);
    }

    drawText(page, valueText, valueRight, baseline, {
      font: valueFont,
      size: summaryValueSize,
      color: isFree ? freeColor : COLORS.text,
      align: "right",
    });

    const rowHeight =
      Math.max(label.length * summaryLineHeight, 11) + 3;
    sy += rowHeight;
  }

  sy += 3;
  drawLine(page, sx, sy, sx + sw, sy, COLORS.dark, 0.5);
  sy += 5;

  drawText(page, "Total paid", sx, sy + 10, {
    font: regular,
    size: 9,
    color: COLORS.text,
  });
  const totalValue = formatMoney(breakdown.total);
  drawText(page, totalValue, sx + sw, sy + 10, {
    font: regular,
    size: 9,
    color: COLORS.text,
    align: "right",
  });
  sy += 16;

  return Math.max(shippedBottom, paymentBottom, sy) + 14;
}

function drawTableHeader(page: PDFPage, bold: PDFFont, top: number): number {
  const baseline = top + 10;

  drawText(page, "#", COLUMNS.numberX, baseline, {
    font: bold,
    size: 7.5,
    color: COLORS.muted,
  });
  drawText(page, "ITEM", COLUMNS.itemX, baseline, {
    font: bold,
    size: 7.5,
    color: COLORS.muted,
  });
  drawText(page, "QTY", COLUMNS.qtyCenter, baseline, {
    font: bold,
    size: 7.5,
    color: COLORS.muted,
    align: "center",
  });
  drawText(page, "PRICE", COLUMNS.priceRight, baseline, {
    font: bold,
    size: 7.5,
    color: COLORS.muted,
    align: "right",
  });
  drawText(page, "TOTAL", COLUMNS.totalRight, baseline, {
    font: bold,
    size: 7.5,
    color: COLORS.muted,
    align: "right",
  });

  drawLine(
    page,
    MARGIN,
    top + 16,
    PAGE_WIDTH - MARGIN,
    top + 16,
    COLORS.border,
    0.75,
  );

  return top + 18;
}

/** Measures one item row and returns the wrapped name and meta lines. */
function measureItemRow(
  item: OrderInvoiceSnapshot["items"][number],
  regular: PDFFont,
  bold: PDFFont,
): {
  nameLines: string[];
  metaLines: string[];
  height: number;
} {
  /* The variant name is the item title; the base product is not shown. */
  const itemTitle = item.variantName?.trim() || item.productName;
  const nameLines = wrapText(bold, 9, itemTitle, COLUMNS.itemWidth);
  const metaLines = wrapText(
    regular,
    7.8,
    `Product ID: ${item.sku}`,
    COLUMNS.itemWidth,
  );

  const height = 14 + nameLines.length * 11.5 + metaLines.length * 10 + 4;
  return { nameLines, metaLines, height };
}

function drawItemRow(
  page: PDFPage,
  snapshot: OrderInvoiceSnapshot,
  index: number,
  top: number,
  regular: PDFFont,
  bold: PDFFont,
  measured: { nameLines: string[]; metaLines: string[]; height: number },
): void {
  const item = snapshot.items[index];
  const firstBaseline = top + 15;

  drawText(page, String(index + 1), COLUMNS.numberX, firstBaseline, {
    font: regular,
    size: 8.5,
    color: COLORS.muted,
  });

  measured.nameLines.forEach((line, i) => {
    drawText(page, line, COLUMNS.itemX, firstBaseline + i * 11.5, {
      font: bold,
      size: 9,
      color: COLORS.dark,
    });
  });

  const metaStart = firstBaseline + measured.nameLines.length * 11.5 + 2;
  measured.metaLines.forEach((line, i) => {
    drawText(page, line, COLUMNS.itemX, metaStart + i * 10, {
      font: regular,
      size: 7.8,
      color: COLORS.muted,
    });
  });

  drawText(page, String(item.quantity), COLUMNS.qtyCenter, firstBaseline, {
    font: regular,
    size: 9,
    color: COLORS.dark,
    align: "center",
  });
  drawText(page, formatMoney(item.price), COLUMNS.priceRight, firstBaseline, {
    font: regular,
    size: 8.5,
    color: COLORS.text,
    align: "right",
  });
  drawText(page, formatMoney(item.total), COLUMNS.totalRight, firstBaseline, {
    font: bold,
    size: 9,
    color: COLORS.dark,
    align: "right",
  });

  drawLine(
    page,
    MARGIN,
    top + measured.height,
    PAGE_WIDTH - MARGIN,
    top + measured.height,
    COLORS.border,
    0.5,
  );
}

function drawFooters(
  pages: PDFPage[],
  snapshot: OrderInvoiceSnapshot,
  regular: PDFFont,
  bold: PDFFont,
): void {
  const totalPages = pages.length;
  const whatsapp = snapshot.company.whatsapp || DEFAULT_WHATSAPP;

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
    drawText(
      page,
      "Thank you for supporting handmade crafts.",
      PAGE_WIDTH / 2,
      FOOTER_TOP + 15,
      {
        font: bold,
        size: 9,
        color: COLORS.dark,
        align: "center",
      },
    );
    drawText(
      page,
      `${snapshot.company.website}  |  ${whatsapp}`,
      PAGE_WIDTH / 2,
      FOOTER_TOP + 28,
      {
        font: regular,
        size: 8,
        color: COLORS.muted,
        align: "center",
      },
    );
    drawText(
      page,
      `Page ${index + 1} of ${totalPages}`,
      PAGE_WIDTH - MARGIN,
      FOOTER_TOP + 28,
      {
        font: regular,
        size: 7.5,
        color: COLORS.muted,
        align: "right",
      },
    );
  });
}

/**
 * Builds the invoice as a print-ready A4 PDF.
 *
 * @async
 * @function buildInvoicePdf
 * @description Lays out a plain header with the logo and brand on the left
 *              and the document title, order id and invoice date on the right;
 *              plain Shipped / Billed to, Payment details and Order summary
 *              columns; an item table with wrapped item names and the product
 *              id / SKU under each name; and a footer with the website, phone
 *              number and page number. Rows continue on a new page
 *              when the page is full.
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
  const logo = await loadLogo(pdfDoc);

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  pages.push(page);

  drawHeader(page, snapshot, regular, bold, logo);

  let y = drawInfoSection(page, snapshot, regular, bold, 104);
  y = drawTableHeader(page, bold, y);

  const addContentPage = (withTableHeader: boolean): void => {
    page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pages.push(page);
    drawHeader(page, snapshot, regular, bold, logo);
    drawText(page, `Order ${snapshot.orderNumber} - continued`, MARGIN, 104, {
      font: regular,
      size: 9,
      color: COLORS.muted,
    });
    y = 118;
    if (withTableHeader) {
      y = drawTableHeader(page, bold, y);
    }
  };

  const ensureSpace = (needed: number, withTableHeader: boolean): void => {
    if (y + needed <= CONTENT_LIMIT) return;
    addContentPage(withTableHeader);
  };

  if (snapshot.items.length === 0) {
    drawText(page, "No items on this invoice.", COLUMNS.itemX, y + 20, {
      font: regular,
      size: 9,
      color: COLORS.muted,
    });
    y += 30;
  } else {
    snapshot.items.forEach((item, index) => {
      const measured = measureItemRow(item, regular, bold);
      ensureSpace(measured.height, true);
      drawItemRow(page, snapshot, index, y, regular, bold, measured);
      y += measured.height;
    });
  }

  drawFooters(pages, snapshot, regular, bold);

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}
