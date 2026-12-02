// Single source of truth for prices: the storefront, the admin panel and the
// checkout Function (functions/_lib/pricing.js imports this file) all use it,
// so what a customer sees is always what gets charged.
// Stored prices are NET (sin IVA); IVA is added on top with each product's rate.
(function (root) {
  const DEFAULT_IVA = 19;

  function ivaOf(x) {
    if (!x || x.iva_percent === null || x.iva_percent === undefined || x.iva_percent === "") return DEFAULT_IVA;
    const n = Number(x.iva_percent);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : DEFAULT_IVA;
  }

  function withIva(net, ivaPercent) {
    return Math.round((net * (100 + ivaPercent)) / 100);
  }

  function withoutIva(gross, ivaPercent) {
    return Math.round((gross * 100) / (100 + ivaPercent));
  }

  function retailNet(p) {
    if (p.price === null || p.price === undefined) return null;
    return p.discount_percent > 0 ? Math.round(p.price * (1 - p.discount_percent / 100)) : p.price;
  }

  // A wholesale price that isn't cheaper than the current retail price (e.g.
  // during a big sale) is not offered.
  function hasWholesale(p) {
    const retail = retailNet(p);
    return retail !== null && p.wholesale_price > 0 && p.wholesale_min_qty >= 2 && p.wholesale_price < retail;
  }

  function isWholesaleQty(p, qty) {
    return hasWholesale(p) && qty >= p.wholesale_min_qty;
  }

  function unitNet(p, qty) {
    return isWholesaleQty(p, qty || 1) ? p.wholesale_price : retailNet(p);
  }

  // lines: [{ unit_price (net), quantity, iva_percent }]
  function totals(lines) {
    let subtotal = 0;
    const netByRate = new Map();
    for (const l of lines) {
      const net = (l.unit_price || 0) * (l.quantity || 0);
      subtotal += net;
      const rate = ivaOf(l);
      netByRate.set(rate, (netByRate.get(rate) || 0) + net);
    }
    let iva = 0;
    for (const [rate, net] of netByRate) iva += Math.round((net * rate) / 100);
    return { subtotal, iva, total: subtotal + iva };
  }

  function ivaLabel(lines) {
    const rates = [...new Set((lines || []).map(ivaOf))];
    if (rates.length > 1) return "IVA";
    return `IVA (${rates.length ? rates[0] : DEFAULT_IVA}%)`;
  }

  // "3.990", "$3.990", "3990" and "3990,50" all mean what a Chilean user
  // expects; a number input would read "3.990" as 3.99 and reject the form.
  function parseClp(text) {
    let s = String(text === null || text === undefined ? "" : text).replace(/[^\d.,]/g, "");
    if (!s) return null;
    const decimals = s.match(/[.,](\d{1,2})$/);
    let fraction = 0;
    if (decimals) {
      fraction = Number(`0.${decimals[1]}`);
      s = s.slice(0, -decimals[0].length);
    }
    const whole = Number(s.replace(/\D/g, "") || 0);
    return Math.round(whole + fraction);
  }

  root.MSPricing = {
    DEFAULT_IVA, ivaOf, withIva, withoutIva, retailNet, hasWholesale, isWholesaleQty,
    unitNet, totals, ivaLabel, parseClp,
  };
})(globalThis);
