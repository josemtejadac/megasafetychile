import { buildInvoicePdf, bytesToBase64 } from "./pdf.js";
import { ivaLabel } from "./pricing.js";

const LOGO_PDF_PATH = "/assets/img/logo-pdf.jpg";
const LOGO_PDF_WIDTH = 530;
const LOGO_PDF_HEIGHT = 200;

function money(n) {
  return `$${Number(n || 0).toLocaleString("es-CL")}`;
}

function truncate(text, max) {
  const s = String(text || "");
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

// A dedicated second page with every field the customer filled in, in
// full (no truncation) — so it's always there regardless of how tight the
// items table on page 1 is. Shared by both PDF variants (unpriced RFQ and
// priced quote) so the customer-data layout is identical either way.
function buildCustomerDataPageOps(quote) {
  const marginX = 50;
  const rightX = 562;
  const navy = [0.043, 0.122, 0.227];
  const gold = [0.961, 0.706, 0.0];
  const gray = [0.29, 0.33, 0.41];

  const ops = [];
  ops.push({ type: "text", text: "DATOS DEL CLIENTE", x: marginX, y: 748, size: 18, bold: true, color: navy });
  ops.push({ type: "text", text: quote.correlative_code, x: marginX, y: 728, size: 10, color: gray });
  ops.push({ type: "line", x1: marginX, y1: 716, x2: rightX, y2: 716, color: navy, width: 1.5 });

  const rows = [
    ["Razón social", quote.razon_social],
    ["RUT", quote.rut],
    ["Nombre de contacto", quote.nombre_contacto],
    ["Teléfono", quote.telefono],
    ["Correo", quote.correo],
    ["Dirección", quote.direccion || "-"],
    ["Comuna", quote.comuna || "-"],
    ["Región", quote.region || "-"],
    ["Requiere despacho", quote.requiere_despacho ? "Sí" : "No"],
    ["Observaciones", quote.observaciones || "-"],
  ];

  let y = 686;
  rows.forEach(([label, value]) => {
    ops.push({ type: "text", text: label.toUpperCase(), x: marginX, y, size: 8.5, bold: true, color: gold });
    y -= 15;
    const text = String(value);
    const maxCharsPerLine = 95;
    for (let i = 0; i < text.length; i += maxCharsPerLine) {
      ops.push({ type: "text", text: text.slice(i, i + maxCharsPerLine), x: marginX, y, size: 10.5, color: navy });
      y -= 15;
    }
    y -= 8;
  });

  ops.push({ type: "line", x1: marginX, y1: 60, x2: rightX, y2: 60, color: [0.85, 0.87, 0.91], width: 1 });
  ops.push({
    type: "text",
    text: "Mega Safety Chile — Artículos de seguridad industrial · +56 9 8306 1338",
    x: marginX,
    y: 44,
    size: 9,
    color: gray,
  });
  return ops;
}

// quote: row from megasafety_b2b_quotes; items: rows from megasafety_b2b_quote_items (with unit_price)
// Items (and, if needed, the totals block) spill onto extra pages instead
// of just drawing past the bottom of the sheet — a cart with many lines
// used to push the subtotal/IVA/total rows to a negative Y coordinate,
// which sits below the page's MediaBox and is invisible to any PDF viewer
// (reported by the owner: items "missing" and the total "cut off").
export async function buildQuotePdfBase64(quote, items, origin) {
  const logoRes = await fetch(new URL(LOGO_PDF_PATH, origin));
  const logoBytes = new Uint8Array(await logoRes.arrayBuffer());

  const marginX = 50;
  const rightX = 562;
  const navy = [0.043, 0.122, 0.227];
  const gold = [0.961, 0.706, 0.0];
  const gray = [0.29, 0.33, 0.41];
  const lightGray = [0.95, 0.96, 0.98];
  const white = [1, 1, 1];

  const colDesc = marginX + 10;
  const colQty = 350;
  const colUnit = 410;
  const colSubtotal = rightX - 10;
  const rowHeight = 22;
  const PAGE_BOTTOM = 70; // never draw below this, keeps a margin above the footer line

  const pages = [];
  let ops;
  let y;

  function drawItemsHeader() {
    ops.push({ type: "rect", x: marginX, y: y - rowHeight + 6, w: rightX - marginX, h: rowHeight, fill: navy });
    ops.push({ type: "text", text: "DESCRIPCIÓN", x: colDesc, y: y - 10, size: 9, bold: true, color: white });
    ops.push({ type: "text", text: "CANT.", x: colQty, y: y - 10, size: 9, bold: true, color: white });
    ops.push({ type: "text", text: "P. UNIT.", x: colUnit, y: y - 10, size: 9, bold: true, color: white });
    ops.push({ type: "text", text: "SUBTOTAL", x: colSubtotal - 46, y: y - 10, size: 9, bold: true, color: white });
    y -= rowHeight;
  }

  function addFooter() {
    ops.push({ type: "line", x1: marginX, y1: 60, x2: rightX, y2: 60, color: [0.85, 0.87, 0.91], width: 1 });
    ops.push({
      type: "text",
      text: "Mega Safety Chile — Artículos de seguridad industrial · +56 9 8306 1338",
      x: marginX,
      y: 44,
      size: 9,
      color: gray,
    });
  }

  function finishPage() {
    addFooter();
    pages.push(ops);
  }

  function startFirstPage() {
    ops = [];
    ops.push({ type: "text", text: "COTIZACIÓN", x: marginX, y: 748, size: 22, bold: true, color: navy });
    const dateStr = new Date(quote.quoted_at || quote.created_at).toLocaleDateString("es-CL");
    ops.push({ type: "text", text: "ID único", x: 430, y: 758, size: 8, bold: true, color: gray });
    ops.push({ type: "text", text: quote.correlative_code, x: 430, y: 746, size: 10, bold: true, color: navy });
    ops.push({ type: "text", text: dateStr, x: 430, y: 734, size: 9, color: gray });

    const logoW = 120;
    const logoH = 45;
    ops.push({ type: "image", x: marginX, y: 680, w: logoW, h: logoH });

    const companyLines = [
      "MEGA SAFETY CHILE SPA",
      "RUT: 78.463.919-3",
      "Venta al por menor de elementos de protección personal (EPP)",
      "San Eduardo 0446, La Cisterna · Los Militares 5620, of. 905, Las Condes",
      "www.megasafetychile.cl · contacto@megasafetychile.cl",
    ];
    let cy = 718;
    companyLines.forEach((line, idx) => {
      ops.push({
        type: "text",
        text: line,
        x: 190,
        y: cy,
        size: idx === 0 ? 11 : 9,
        bold: idx === 0,
        color: idx === 0 ? navy : gray,
      });
      cy -= idx === 0 ? 16 : 13;
    });

    ops.push({ type: "line", x1: marginX, y1: 672, x2: rightX, y2: 672, color: navy, width: 1.5 });

    ops.push({ type: "text", text: "NOMBRE / RAZÓN SOCIAL", x: marginX, y: 650, size: 9, bold: true, color: gold });
    ops.push({ type: "text", text: quote.razon_social, x: marginX, y: 634, size: 12, bold: true, color: navy });
    ops.push({ type: "text", text: `RUT: ${quote.rut}`, x: marginX, y: 618, size: 10, color: gray });
    ops.push({
      type: "text",
      text: `${quote.direccion ? quote.direccion + ", " : ""}${quote.comuna || ""}${quote.region ? ", " + quote.region : ""}`,
      x: marginX,
      y: 602,
      size: 10,
      color: gray,
    });
    ops.push({ type: "text", text: `${quote.nombre_contacto} · ${quote.telefono} · ${quote.correo}`, x: marginX, y: 586, size: 10, color: gray });
    ops.push({
      type: "text",
      text: "Condición de pago: Transferencia o pago en línea (Flow)",
      x: rightX - 250,
      y: 618,
      size: 9,
      color: gray,
    });

    y = 556;
    drawItemsHeader();
  }

  function startContinuationPage() {
    ops = [];
    ops.push({ type: "text", text: `COTIZACIÓN ${quote.correlative_code} (continuación)`, x: marginX, y: 748, size: 14, bold: true, color: navy });
    ops.push({ type: "line", x1: marginX, y1: 736, x2: rightX, y2: 736, color: navy, width: 1 });
    y = 712;
    drawItemsHeader();
  }

  startFirstPage();

  items.forEach((item, idx) => {
    if (y - rowHeight < PAGE_BOTTOM) {
      ops.push({ type: "line", x1: marginX, y1: y + 6, x2: rightX, y2: y + 6, color: navy, width: 1 });
      finishPage();
      startContinuationPage();
    }
    if (idx % 2 === 1) {
      ops.push({ type: "rect", x: marginX, y: y - rowHeight + 6, w: rightX - marginX, h: rowHeight, fill: lightGray });
    }
    const unitPrice = item.unit_price || 0;
    const lineTotal = unitPrice * (item.quantity || 0);
    const name = `${item.product_name}${item.brand ? ` (${item.brand})` : ""}${item.variant ? ` [${item.variant}]` : ""}`;
    ops.push({ type: "text", text: truncate(name, 42), x: colDesc, y: y - 10, size: 10, color: navy });
    ops.push({ type: "text", text: String(item.quantity), x: colQty, y: y - 10, size: 10, color: gray });
    ops.push({ type: "text", text: money(unitPrice), x: colUnit, y: y - 10, size: 10, color: gray });
    const totalTxt = money(lineTotal);
    ops.push({ type: "text", text: totalTxt, x: colSubtotal - totalTxt.length * 5.2, y: y - 10, size: 10, bold: true, color: navy });
    y -= rowHeight;
  });

  ops.push({ type: "line", x1: marginX, y1: y + 6, x2: rightX, y2: y + 6, color: navy, width: 1 });

  // --- Totals + bank info + observaciones — needs its own room; if the
  // items table ran right up to the bottom of the page, give it a fresh
  // page instead of letting it spill past the MediaBox too.
  const isPaid = quote.status === "pagada";
  const bankLines = isPaid
    ? [
        `Fecha de pago: ${quote.paid_at ? new Date(quote.paid_at).toLocaleString("es-CL") : "-"}`,
        `Método: ${quote.payment_method || "Flow"}`,
        `Orden Flow: ${quote.flow_order || "-"}`,
      ]
    : [
        "Nombre: Mega Safety Chile Spa",
        "RUT: 78.463.919-3",
        "Cuenta Vista N° 00-075-97261-94 — Banco de Chile",
        "Correo: contacto@megasafetychile.cl",
      ];
  const obsText = quote.observaciones ? String(quote.observaciones) : "";
  const obsLineCount = obsText ? Math.ceil(obsText.length / 95) : 0;
  const neededHeight = 10 + 18 * 2 + 6 + 26 + 50 + 16 + bankLines.length * 14 + (obsText ? 8 + 14 + obsLineCount * 13 : 0);

  if (y - neededHeight < PAGE_BOTTOM) {
    finishPage();
    ops = [];
    y = 748;
  }

  // --- Totals ---
  y -= 10;
  const totalsRows = [
    ["Subtotal", quote.subtotal],
    [ivaLabel(items), quote.iva],
  ];
  totalsRows.forEach(([label, val]) => {
    ops.push({ type: "text", text: label, x: colUnit - 30, y: y - 12, size: 10, color: gray });
    const txt = money(val);
    ops.push({ type: "text", text: txt, x: colSubtotal - txt.length * 5.2, y: y - 12, size: 10, color: navy });
    y -= 18;
  });

  y -= 6;
  ops.push({ type: "rect", x: colUnit - 40, y: y - 26, w: rightX - (colUnit - 40), h: 26, fill: navy });
  ops.push({ type: "text", text: "TOTAL", x: colUnit - 30, y: y - 18, size: 11, bold: true, color: white });
  const totalTxt = money(quote.total);
  ops.push({ type: "text", text: totalTxt, x: rightX - 12 - totalTxt.length * 7.2, y: y - 18, size: 12, bold: true, color: gold });

  // --- Datos bancarios (o confirmación de pago si ya se pagó) ---
  y -= 50;
  ops.push({
    type: "text",
    text: isPaid ? "PAGO CONFIRMADO" : "DATOS BANCARIOS (transferencia)",
    x: marginX,
    y,
    size: 9,
    bold: true,
    color: isPaid ? [0.09, 0.5, 0.24] : gold,
  });
  y -= 16;
  bankLines.forEach((line) => {
    ops.push({ type: "text", text: line, x: marginX, y, size: 9.5, color: gray });
    y -= 14;
  });

  // Staff notes on the quote (payment terms agreed verbally, delivery
  // conditions, etc.) — shown right on the priced PDF so the customer sees
  // them without having to dig into page 2's full data sheet.
  if (obsText) {
    y -= 8;
    ops.push({ type: "text", text: "OBSERVACIONES", x: marginX, y, size: 9, bold: true, color: gold });
    y -= 14;
    const maxCharsPerLine = 95;
    for (let i = 0; i < obsText.length; i += maxCharsPerLine) {
      ops.push({ type: "text", text: obsText.slice(i, i + maxCharsPerLine), x: marginX, y, size: 9.5, color: navy });
      y -= 13;
    }
  }

  finishPage();
  pages.push(buildCustomerDataPageOps(quote));

  const pdfBytes = buildInvoicePdf({
    pages,
    image: { bytes: logoBytes, width: LOGO_PDF_WIDTH, height: LOGO_PDF_HEIGHT },
  });
  return { base64: bytesToBase64(pdfBytes), bytes: pdfBytes };
}

// Simpler PDF sent right when the customer submits a request for quote —
// no prices yet (staff hasn't quoted it), just their data and what they
// asked for, so the company's inbox always gets a clean summary document
// alongside the notification email, not just plain HTML.
export async function buildRfqPdfBase64(quote, items, origin) {
  const logoRes = await fetch(new URL(LOGO_PDF_PATH, origin));
  const logoBytes = new Uint8Array(await logoRes.arrayBuffer());

  const marginX = 50;
  const rightX = 562;
  const navy = [0.043, 0.122, 0.227];
  const gold = [0.961, 0.706, 0.0];
  const gray = [0.29, 0.33, 0.41];
  const lightGray = [0.95, 0.96, 0.98];
  const white = [1, 1, 1];

  let ops = [];

  ops.push({ type: "text", text: "SOLICITUD DE COTIZACIÓN", x: marginX, y: 748, size: 20, bold: true, color: navy });
  const dateStr = new Date(quote.created_at || Date.now()).toLocaleDateString("es-CL");
  ops.push({ type: "text", text: "ID único", x: 430, y: 758, size: 8, bold: true, color: gray });
  ops.push({ type: "text", text: quote.correlative_code, x: 430, y: 746, size: 10, bold: true, color: navy });
  ops.push({ type: "text", text: dateStr, x: 430, y: 734, size: 9, color: gray });

  const logoW = 120;
  const logoH = 45;
  ops.push({ type: "image", x: marginX, y: 680, w: logoW, h: logoH });
  ops.push({ type: "text", text: "MEGA SAFETY CHILE SPA", x: 190, y: 718, size: 11, bold: true, color: navy });
  ops.push({ type: "text", text: "RUT: 78.463.919-3 · www.megasafetychile.cl · contacto@megasafetychile.cl", x: 190, y: 702, size: 9, color: gray });

  ops.push({ type: "line", x1: marginX, y1: 672, x2: rightX, y2: 672, color: navy, width: 1.5 });

  ops.push({ type: "text", text: "DATOS DEL CLIENTE", x: marginX, y: 650, size: 9, bold: true, color: gold });
  ops.push({ type: "text", text: quote.razon_social, x: marginX, y: 634, size: 12, bold: true, color: navy });
  ops.push({ type: "text", text: `RUT: ${quote.rut}`, x: marginX, y: 618, size: 10, color: gray });
  ops.push({
    type: "text",
    text: `${quote.direccion ? quote.direccion + ", " : ""}${quote.comuna || ""}${quote.region ? ", " + quote.region : ""}`,
    x: marginX,
    y: 602,
    size: 10,
    color: gray,
  });
  ops.push({ type: "text", text: `${quote.nombre_contacto} · ${quote.telefono} · ${quote.correo}`, x: marginX, y: 586, size: 10, color: gray });
  ops.push({
    type: "text",
    text: `Requiere despacho: ${quote.requiere_despacho ? "Sí" : "No"}`,
    x: marginX,
    y: 570,
    size: 10,
    color: gray,
  });
  if (quote.observaciones) {
    ops.push({ type: "text", text: `Observaciones: ${truncate(quote.observaciones, 90)}`, x: marginX, y: 554, size: 9.5, color: gray });
  }

  const colDesc = marginX + 10;
  const colBrand = 340;
  const colQty = rightX - 10;
  const rowHeight = 22;
  const PAGE_BOTTOM = 90;
  let y = 520;

  const pages = [];

  function drawItemsHeader() {
    ops.push({ type: "rect", x: marginX, y: y - rowHeight + 6, w: rightX - marginX, h: rowHeight, fill: navy });
    ops.push({ type: "text", text: "PRODUCTO SOLICITADO", x: colDesc, y: y - 10, size: 9, bold: true, color: white });
    ops.push({ type: "text", text: "MARCA", x: colBrand, y: y - 10, size: 9, bold: true, color: white });
    ops.push({ type: "text", text: "CANT.", x: colQty - 30, y: y - 10, size: 9, bold: true, color: white });
    y -= rowHeight;
  }

  drawItemsHeader();

  items.forEach((item, idx) => {
    if (y - rowHeight < PAGE_BOTTOM) {
      ops.push({ type: "line", x1: marginX, y1: y + 6, x2: rightX, y2: y + 6, color: navy, width: 1 });
      pages.push(ops);
      ops = [];
      ops.push({ type: "text", text: `SOLICITUD ${quote.correlative_code} (continuación)`, x: marginX, y: 748, size: 14, bold: true, color: navy });
      ops.push({ type: "line", x1: marginX, y1: 736, x2: rightX, y2: 736, color: navy, width: 1 });
      y = 712;
      drawItemsHeader();
    }
    if (idx % 2 === 1) {
      ops.push({ type: "rect", x: marginX, y: y - rowHeight + 6, w: rightX - marginX, h: rowHeight, fill: lightGray });
    }
    ops.push({ type: "text", text: truncate(item.product_name, 40), x: colDesc, y: y - 10, size: 10, color: navy });
    ops.push({ type: "text", text: truncate(item.brand || "-", 18), x: colBrand, y: y - 10, size: 10, color: gray });
    ops.push({ type: "text", text: String(item.quantity), x: colQty - 20, y: y - 10, size: 10, bold: true, color: navy });
    y -= rowHeight;
  });

  ops.push({ type: "line", x1: marginX, y1: y + 6, x2: rightX, y2: y + 6, color: navy, width: 1 });

  if (y - 20 < PAGE_BOTTOM) {
    pages.push(ops);
    ops = [];
    y = 748;
  }

  y -= 20;
  ops.push({
    type: "text",
    text: "Esta solicitud aún no tiene precio — un vendedor la revisará y enviará la cotización con precio a tu correo.",
    x: marginX,
    y,
    size: 9.5,
    color: gray,
  });

  ops.push({ type: "line", x1: marginX, y1: 60, x2: rightX, y2: 60, color: [0.85, 0.87, 0.91], width: 1 });
  ops.push({
    type: "text",
    text: "Mega Safety Chile — Artículos de seguridad industrial · +56 9 8306 1338",
    x: marginX,
    y: 44,
    size: 9,
    color: gray,
  });
  pages.push(ops);
  pages.push(buildCustomerDataPageOps(quote));

  const pdfBytes = buildInvoicePdf({
    pages,
    image: { bytes: logoBytes, width: LOGO_PDF_WIDTH, height: LOGO_PDF_HEIGHT },
  });
  return { base64: bytesToBase64(pdfBytes), bytes: pdfBytes };
}
