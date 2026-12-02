const SUPABASE_URL = "https://wiuuzsiiaagqldtxfouj.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_BtphNzcv_YrDNwRul86J0g_DiCGznE1";

// CUSTOMER_REMEMBER_KEY and customerAuthStorage are already declared by
// account.js, which this page loads first — reusing them (not redeclaring)
// avoids a page-wide "Identifier has already been declared" SyntaxError,
// since non-module <script> tags share one global scope for const/let.
// That exact crash previously killed this entire file silently.
const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { storageKey: "msc_customer_auth", storage: customerAuthStorage },
});

// Loaded from megasafety_categories (admin-manageable) instead of a fixed
// list — this hardcoded array is only the fallback if that fetch fails.
let CATEGORIES = [
  { id: "cat-seguridad-industrial", label: "Seguridad personal" },
  { id: "cat-herramientas", label: "Herramientas y equipos" },
  { id: "cat-abrasivos", label: "Abrasivos y discos" },
  { id: "cat-soldadura", label: "Soldadura" },
  { id: "cat-vial", label: "Seguridad vial y señalización" },
  { id: "cat-loto", label: "Bloqueo L.O.T.O." },
  { id: "cat-iluminacion", label: "Iluminación industrial" },
  { id: "cat-ropa", label: "Ropa de trabajo y corporativa" },
  { id: "cat-izaje", label: "Izaje de carga" },
];
let CAT_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));

async function loadCategories() {
  const { data, error } = await sbClient
    .from("megasafety_categories")
    .select("id, label")
    .order("sort_order", { ascending: true });
  if (!error && data && data.length) {
    CATEGORIES = data;
    CAT_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));
  }
}
const CART_KEY = "msc_b2b_cart";

let products = [];
let activeCategory = "all";
let activeSubcategory = null;
let searchTerm = "";
let sortMode = "relevancia";
let attachment = null; // { filename, mime, base64 }

const grid = document.getElementById("product-grid");
const emptyState = document.getElementById("empty-state");
const chipsEl = document.getElementById("cat-filter-chips");
const searchInput = document.getElementById("search-input");
const sortSelect = document.getElementById("sort-select");
const catalogCount = document.getElementById("catalog-count");

// ---------- Cart persistence ----------
function loadCart() {
  try {
    return JSON.parse(localStorage.getItem(CART_KEY)) || [];
  } catch {
    return [];
  }
}
function saveCart(cart) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
  } catch {
    /* localStorage unavailable, cart stays in-memory for this session */
  }
}
let cart = loadCart();

// ---------- Catalog ----------
async function loadProducts() {
  const { data, error } = await sbClient
    .from("megasafety_products")
    .select("*")
    .order("category_id", { ascending: true })
    .order("sort_order", { ascending: true });

  if (error) {
    console.error("Error cargando catálogo", error);
    // Respaldo: catálogo de ejemplo si Supabase no responde.
    const res = await fetch("assets/data/productos-b2b.json");
    products = await res.json();
  } else {
    products = data.map((p) => ({
      id: p.id,
      sku: p.sku,
      category_id: p.category_id,
      name: p.name,
      brand: p.brand,
      description: p.description,
      certifications: p.certifications || [],
      price: p.price,
      discount_percent: p.discount_percent || 0,
      iva_percent: p.iva_percent,
      wholesale_price: p.wholesale_price,
      wholesale_min_qty: p.wholesale_min_qty,
      image_url: p.image_url,
      image_urls: p.image_urls && p.image_urls.length ? p.image_urls : (p.image_url ? [p.image_url] : []),
      colors: p.colors || [],
      sizes: p.sizes || [],
      subcategory: p.subcategory,
      ficha_tecnica_url: p.ficha_tecnica_url,
      registro_isp_url: p.registro_isp_url,
    }));
  }
  renderChips();
  renderGrid();
  renderCart();
}

function renderChips() {
  const frag = document.createDocumentFragment();
  CATEGORIES.forEach((cat) => {
    const btn = document.createElement("button");
    btn.className = "chip";
    btn.dataset.cat = cat.id;
    btn.textContent = cat.label;
    frag.appendChild(btn);
  });
  chipsEl.appendChild(frag);

  chipsEl.addEventListener("click", (e) => {
    const btn = e.target.closest(".chip");
    if (!btn) return;
    activeCategory = btn.dataset.cat;
    activeSubcategory = null;
    chipsEl.querySelectorAll(".chip").forEach((c) => c.classList.toggle("is-active", c === btn));
    renderSubcategoryChips();
    renderGrid();
  });

  const params = new URLSearchParams(window.location.search);
  const catParam = params.get("cat");
  const subParam = params.get("sub");
  if (catParam && CAT_LABEL[catParam]) {
    activeCategory = catParam;
    activeSubcategory = subParam || null;
    const allChip = chipsEl.querySelector('[data-cat="all"]');
    const targetChip = chipsEl.querySelector(`[data-cat="${catParam}"]`);
    if (allChip) allChip.classList.remove("is-active");
    if (targetChip) targetChip.classList.add("is-active");
    renderSubcategoryChips();
    scrollChipIntoView(targetChip);
    setTimeout(() => {
      document.getElementById("catalogo").scrollIntoView({ behavior: "smooth" });
    }, 150);
  }

  // Arriving from the header's live search (any page) with a chosen term.
  const qParam = params.get("q");
  if (qParam) {
    searchTerm = qParam;
    searchInput.value = qParam;
    renderGrid();
    setTimeout(() => {
      document.getElementById("catalogo").scrollIntoView({ behavior: "smooth" });
    }, 150);
  }

  // Arriving from a product card elsewhere on the site (e.g. the home
  // page's "Productos destacados" carousel) — jump straight to that
  // product's detail instead of just landing on the catalog.
  const productParam = params.get("product");
  if (productParam) {
    const match = products.find((p) => p.id === productParam);
    if (match) {
      setTimeout(() => {
        document.getElementById("catalogo").scrollIntoView({ behavior: "smooth" });
        openProductDetail(match);
      }, 150);
    }
  }
}

// Same subcategories offered in the header's "Menú de compra" mega-menu,
// but as chips right on the catalog so switching between them doesn't
// require going back to the menu — only shown once a real category (not
// "Todos") is selected.
function renderSubcategoryChips() {
  let wrap = document.getElementById("subcategory-chips");
  if (activeCategory === "all") {
    if (wrap) wrap.remove();
    return;
  }

  const subs = Array.from(
    new Set(products.filter((p) => p.category_id === activeCategory && p.subcategory).map((p) => p.subcategory))
  ).sort((a, b) => a.localeCompare(b, "es"));

  // The header menu lists every subcategory, including ones with no products
  // loaded yet — landing on one of those used to show "0 productos" with no
  // explanation. Show the whole category instead and say why.
  let notice = "";
  if (activeSubcategory && !subs.includes(activeSubcategory)) {
    notice = `Aún no tenemos productos publicados en «${escapeChipText(activeSubcategory)}». Te mostramos toda la categoría ${escapeChipText(CAT_LABEL[activeCategory] || "")}; si buscas algo puntual, cotízalo igual y te lo conseguimos.`;
    activeSubcategory = null;
  }

  if (!subs.length && !notice) {
    if (wrap) wrap.remove();
    return;
  }

  if (!wrap) {
    wrap = document.createElement("div");
    wrap.id = "subcategory-chips";
    wrap.className = "subcategory-wrap";
    chipsEl.insertAdjacentElement("afterend", wrap);
  }
  wrap.innerHTML =
    (subs.length
      ? `<p class="subcategory-label">Subcategoría de <span>${escapeChipText(CAT_LABEL[activeCategory] || "")}</span></p>
         <div class="cat-filter-chips">
           <button type="button" class="chip chip--sub ${!activeSubcategory ? "is-active" : ""}" data-sub="">Todas</button>
           ${subs
             .map((s) => `<button type="button" class="chip chip--sub ${activeSubcategory === s ? "is-active" : ""}" data-sub="${escapeChipText(s)}">${escapeChipText(s)}</button>`)
             .join("")}
         </div>`
      : "") + (notice ? `<p class="subcategory-notice">${notice}</p>` : "");

  wrap.querySelectorAll(".chip--sub").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeSubcategory = btn.dataset.sub || null;
      wrap.querySelectorAll(".chip--sub").forEach((c) => c.classList.toggle("is-active", c === btn));
      wrap.querySelector(".subcategory-notice")?.remove();
      renderGrid();
    });
  });
  scrollChipIntoView(wrap.querySelector(".chip--sub.is-active"));
}

function escapeChipText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// On phones the chip rows scroll sideways — keep the selected one visible
// without moving the page itself.
function scrollChipIntoView(chip) {
  const row = chip?.parentElement;
  if (!row || row.scrollWidth <= row.clientWidth) return;
  row.scrollLeft = chip.offsetLeft - row.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
}

// A product with a real price can be bought straight away (skips the
// cotización/RFQ back-and-forth) — one with no price still needs staff to
// quote it manually, so it stays "Agregar a cotización".
function addBtnLabel(p) {
  return p.price != null ? "Agregar al carrito" : "Agregar a cotización";
}

const clp = (n) => "$" + Number(n).toLocaleString("es-CL");

function taxNote(p) {
  return MSPricing.ivaOf(p) > 0 ? "+ IVA" : "Exento de IVA";
}

// Shared price markup for both the catalog card and the detail panel. Prices
// are shown net; the IVA is added in the cart (owner's choice).
function priceHtml(p, cls) {
  if (p.price == null) {
    return `<p class="${cls}">Precio empresa según volumen</p>`;
  }
  const tax = `<span class="price-tax">${taxNote(p)}</span>`;
  const main = p.discount_percent > 0
    ? `<p class="${cls} has-price has-discount">
      <span class="price-discount-badge">-${p.discount_percent}%</span>
      <span class="price-original">${clp(p.price)}</span>
      <span class="price-discounted">${clp(MSPricing.retailNet(p))}</span> ${tax}
    </p>`
    : `<p class="${cls} has-price">${clp(p.price)} ${tax}</p>`;
  const wholesale = MSPricing.hasWholesale(p)
    ? `<p class="price-wholesale"><strong>${clp(p.wholesale_price)}</strong> c/u desde ${p.wholesale_min_qty} un.</p>`
    : "";
  return `<div class="price-block">${main}${wholesale}</div>`;
}

// Detail panel: both tiers side by side, with the one that applies to the
// chosen quantity highlighted.
function detailPriceHtml(p) {
  if (!MSPricing.hasWholesale(p)) return priceHtml(p, "detail-price");
  const min = p.wholesale_min_qty;
  const tier = (kind, title, range, net) => `
    <div class="price-tier" data-tier="${kind}">
      <span class="price-tier-title">${title}</span>
      <span class="price-tier-price">${clp(net)} <small>c/u ${taxNote(p)}</small></span>
      <span class="price-tier-range">${range}</span>
    </div>`;
  return `
    <div class="price-tiers">
      ${tier("retail", "Minorista", min === 2 ? "1 unidad" : `1 a ${min - 1} unidades`, MSPricing.retailNet(p))}
      ${tier("wholesale", "Mayorista", `Desde ${min} unidades`, p.wholesale_price)}
    </div>
    <p class="price-tax">Precios netos. El IVA se suma en el carrito${p.discount_percent > 0 ? ` · minorista con ${p.discount_percent}% de descuento` : ""}.</p>
    <p class="price-tier-note" id="price-tier-note"></p>`;
}

function updateDetailTier(p, qty) {
  if (!MSPricing.hasWholesale(p)) return;
  const wholesale = MSPricing.isWholesaleQty(p, qty);
  detailBody.querySelectorAll(".price-tier").forEach((el) => {
    el.classList.toggle("is-active", (el.dataset.tier === "wholesale") === wholesale);
  });
  const note = document.getElementById("price-tier-note");
  if (wholesale) {
    note.textContent = `Precio mayorista aplicado: ${qty} unidades por ${clp(MSPricing.unitNet(p, qty) * qty)} ${taxNote(p)}.`;
  } else {
    const missing = p.wholesale_min_qty - qty;
    note.textContent = `Agrega ${missing} ${missing === 1 ? "unidad" : "unidades"} más y pagas precio mayorista.`;
  }
}

function renderGrid() {
  const term = searchTerm.trim().toLowerCase();
  const filtered = products.filter((p) => {
    const matchesCat = activeCategory === "all" || p.category_id === activeCategory;
    const matchesSub = !activeSubcategory || p.subcategory === activeSubcategory;
    const matchesTerm =
      !term || p.name.toLowerCase().includes(term) || (p.brand || "").toLowerCase().includes(term);
    return matchesCat && matchesSub && matchesTerm;
  });

  if (sortMode === "nombre-az") filtered.sort((a, b) => a.name.localeCompare(b.name, "es"));
  else if (sortMode === "nombre-za") filtered.sort((a, b) => b.name.localeCompare(a.name, "es"));
  else if (sortMode === "precio-asc")
    filtered.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  else if (sortMode === "precio-desc")
    filtered.sort((a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity));

  catalogCount.textContent = `${filtered.length} producto${filtered.length === 1 ? "" : "s"}`;

  grid.innerHTML = "";
  emptyState.hidden = filtered.length > 0;
  currentFiltered = filtered;
  shownCount = 0;
  showMoreProducts();
}

// Only PAGE_SIZE cards (and their photos) are created at a time; "Ver más"
// appends the next batch without rebuilding the ones already on screen.
// Search, filters and sorting still run over the whole catalog.
const PAGE_SIZE = 30;
let currentFiltered = [];
let shownCount = 0;
const loadMoreWrap = document.getElementById("load-more-wrap");
const loadMoreBtn = document.getElementById("load-more-btn");
const loadMoreInfo = document.getElementById("load-more-info");

function showMoreProducts() {
  const batch = currentFiltered.slice(shownCount, shownCount + PAGE_SIZE);
  const frag = document.createDocumentFragment();
  batch.forEach((p) => frag.appendChild(createProductCard(p)));
  grid.appendChild(frag);
  shownCount += batch.length;

  const remaining = currentFiltered.length - shownCount;
  loadMoreWrap.hidden = remaining <= 0;
  loadMoreInfo.textContent = `Mostrando ${shownCount} de ${currentFiltered.length} productos`;
  loadMoreBtn.textContent = `Ver más productos (${Math.min(PAGE_SIZE, remaining)} más)`;
}

loadMoreBtn.addEventListener("click", showMoreProducts);

function createProductCard(p) {
    const card = document.createElement("article");
    card.className = "product-card";
    card.innerHTML = `
      <div class="product-thumb" aria-hidden="true">
        ${p.discount_percent > 0 ? `<span class="product-thumb-badge">-${p.discount_percent}%</span>` : ""}
        ${
          p.image_url
            ? `<img src="${p.image_url}" alt="" loading="lazy">`
            : `<svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 8 12 3 3 8l9 5 9-5Z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></svg>`
        }
      </div>
      <p class="product-brand">${p.brand || ""}</p>
      <h3 class="product-name">${p.name}</h3>
      <p class="product-desc">${p.description || ""}</p>
      ${
        p.certifications && p.certifications.length
          ? `<div class="product-certs">${p.certifications.map((c) => `<span class="cert-badge">${c}</span>`).join("")}</div>`
          : ""
      }
      ${priceHtml(p, "product-price-note")}
      <div class="product-actions">
        <div class="qty-stepper" style="display:flex; align-items:center; border:1px solid var(--border); border-radius:8px; overflow:hidden;">
          <button type="button" class="qty-minus" aria-label="Restar" style="width:32px; height:36px; border:none; background:var(--bg-alt); color:var(--navy); font-size:1.1rem; cursor:pointer;">−</button>
          <input type="number" class="qty-input" min="1" value="1" aria-label="Cantidad" style="width:44px; height:36px; border:none; text-align:center; -moz-appearance:textfield;">
          <button type="button" class="qty-plus" aria-label="Sumar" style="width:32px; height:36px; border:none; background:var(--bg-alt); color:var(--navy); font-size:1.1rem; cursor:pointer;">+</button>
        </div>
        <button class="add-btn" type="button">${addBtnLabel(p)}</button>
      </div>
    `;
    const qtyInput = card.querySelector(".qty-input");
    card.querySelector(".qty-minus").addEventListener("click", () => {
      qtyInput.value = Math.max(1, (parseInt(qtyInput.value, 10) || 1) - 1);
    });
    card.querySelector(".qty-plus").addEventListener("click", () => {
      qtyInput.value = (parseInt(qtyInput.value, 10) || 1) + 1;
    });
    const addBtn = card.querySelector(".add-btn");
    addBtn.addEventListener("click", () => {
      const qty = Math.max(1, parseInt(qtyInput.value, 10) || 1);
      addToCart(p, qty);
      addBtn.textContent = "Agregado ✓";
      addBtn.classList.add("is-added");
      setTimeout(() => {
        addBtn.textContent = addBtnLabel(p);
        addBtn.classList.remove("is-added");
      }, 1200);
    });
    card.querySelector(".product-thumb").addEventListener("click", () => openProductDetail(p));
    card.querySelector(".product-name").addEventListener("click", () => openProductDetail(p));
    card.querySelector(".product-desc").addEventListener("click", () => openProductDetail(p));
    return card;
}

// ---------- Photo lightbox (foto ampliada + lupa) ----------
// Opened from the product detail. Click/tap the photo to zoom in where you
// pointed; moving the mouse/finger then pans like a magnifier. Swipe or the
// arrows change photo while not zoomed. Zoom is capped by each photo's real
// resolution (most are ~400px) so it doesn't turn into a blur.
// Built once; each open only swaps the photo list and resets the state.
const lightbox = {
  el: null, img: null, stage: null, hint: null, count: null, prevBtn: null, nextBtn: null,
  photos: [], idx: 0, zoom: 1, baseRect: null, prevOverflow: "", touch: null,
};
const lightboxIsTouch = window.matchMedia("(pointer: coarse)").matches;

function buildLightbox() {
  const el = document.createElement("div");
  el.className = "lightbox";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", "Foto ampliada");
  el.innerHTML = `
    <div class="lightbox-top">
      <span class="lightbox-count"></span>
      <div class="lightbox-tools">
        <button type="button" class="lightbox-btn lightbox-zoom-btn" aria-label="Acercar o alejar">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/><path class="lightbox-zoom-plus" d="M11 8v6"/><path d="M8 11h6"/></svg>
        </button>
        <button type="button" class="lightbox-btn lightbox-close" aria-label="Cerrar">✕</button>
      </div>
    </div>
    <div class="lightbox-stage"><img class="lightbox-img" alt=""></div>
    <button type="button" class="lightbox-arrow lightbox-arrow--prev" aria-label="Foto anterior">‹</button>
    <button type="button" class="lightbox-arrow lightbox-arrow--next" aria-label="Foto siguiente">›</button>
    <p class="lightbox-hint"></p>`;
  document.body.appendChild(el);

  Object.assign(lightbox, {
    el,
    img: el.querySelector(".lightbox-img"),
    stage: el.querySelector(".lightbox-stage"),
    hint: el.querySelector(".lightbox-hint"),
    count: el.querySelector(".lightbox-count"),
    prevBtn: el.querySelector(".lightbox-arrow--prev"),
    nextBtn: el.querySelector(".lightbox-arrow--next"),
  });

  el.querySelector(".lightbox-close").addEventListener("click", closePhotoLightbox);
  el.querySelector(".lightbox-zoom-btn").addEventListener("click", () => (lightbox.zoom > 1 ? lightboxZoomOut() : lightboxZoomIn()));
  lightbox.prevBtn.addEventListener("click", () => lightboxShow(lightbox.idx - 1));
  lightbox.nextBtn.addEventListener("click", () => lightboxShow(lightbox.idx + 1));

  lightbox.img.addEventListener("click", (e) => {
    if (lightboxIsTouch) return; // touch is handled on touchend below
    if (lightbox.zoom > 1) lightboxZoomOut();
    else lightboxZoomIn(e.clientX, e.clientY);
  });
  lightbox.img.addEventListener("mousemove", (e) => {
    if (lightbox.zoom > 1) lightboxSetOrigin(e.clientX, e.clientY);
  });
  // Clicking the dark backdrop (not the photo) closes.
  lightbox.stage.addEventListener("click", (e) => {
    if (e.target === lightbox.stage) closePhotoLightbox();
  });

  lightbox.stage.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    lightbox.touch = { x: t.clientX, y: t.clientY, moved: false, multi: e.touches.length > 1 };
  }, { passive: true });
  lightbox.stage.addEventListener("touchmove", (e) => {
    const start = lightbox.touch;
    if (!start) return;
    const t = e.touches[0];
    if (Math.abs(t.clientX - start.x) > 8 || Math.abs(t.clientY - start.y) > 8) start.moved = true;
    if (lightbox.zoom > 1) {
      e.preventDefault();
      lightboxSetOrigin(t.clientX, t.clientY);
    }
  }, { passive: false });
  lightbox.stage.addEventListener("touchend", (e) => {
    const start = lightbox.touch;
    lightbox.touch = null;
    if (!start || start.multi) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    if (!start.moved && e.target === lightbox.img) {
      if (lightbox.zoom > 1) lightboxZoomOut();
      else lightboxZoomIn(t.clientX, t.clientY);
    } else if (!start.moved && e.target === lightbox.stage) {
      closePhotoLightbox();
    } else if (lightbox.zoom === 1 && Math.abs(dx) > 40 && lightbox.photos.length > 1) {
      lightboxShow(dx < 0 ? lightbox.idx + 1 : lightbox.idx - 1);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (!lightbox.el.classList.contains("is-open")) return;
    if (e.key === "Escape") closePhotoLightbox();
    else if (e.key === "ArrowRight" && lightbox.photos.length > 1) lightboxShow(lightbox.idx + 1);
    else if (e.key === "ArrowLeft" && lightbox.photos.length > 1) lightboxShow(lightbox.idx - 1);
  });
}

function lightboxSetOrigin(clientX, clientY) {
  const r = lightbox.baseRect;
  if (!r) return;
  const x = Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100));
  const y = Math.min(100, Math.max(0, ((clientY - r.top) / r.height) * 100));
  lightbox.img.style.transformOrigin = `${x}% ${y}%`;
}

function lightboxZoomIn(clientX, clientY) {
  const img = lightbox.img;
  img.style.transform = "none";
  const r = img.getBoundingClientRect();
  lightbox.baseRect = r;
  lightbox.zoom = Math.min(2.5, Math.max(1.8, (img.naturalWidth * 1.5) / Math.max(1, r.width)));
  lightboxSetOrigin(clientX ?? r.left + r.width / 2, clientY ?? r.top + r.height / 2);
  img.style.transform = `scale(${lightbox.zoom})`;
  lightbox.el.classList.add("is-zoomed");
  lightbox.hint.textContent = lightboxIsTouch
    ? "Mueve el dedo para recorrer la foto · toca para alejar"
    : "Mueve el mouse para recorrer la foto · clic para alejar";
}

function lightboxZoomOut() {
  lightbox.zoom = 1;
  lightbox.baseRect = null;
  lightbox.img.style.transform = "none";
  lightbox.el.classList.remove("is-zoomed");
  lightbox.hint.textContent = lightboxIsTouch ? "Toca la foto para acercar" : "Haz clic en la foto para acercar";
}

function lightboxShow(i) {
  const n = lightbox.photos.length;
  lightbox.idx = (i + n) % n;
  lightboxZoomOut();
  lightbox.img.src = lightbox.photos[lightbox.idx];
  lightbox.count.textContent = n > 1 ? `${lightbox.idx + 1} / ${n}` : "";
}

function openPhotoLightbox(photos, startIdx = 0) {
  if (!photos || !photos.length) return;
  if (!lightbox.el) buildLightbox();
  lightbox.photos = photos;
  lightbox.prevBtn.hidden = lightbox.nextBtn.hidden = photos.length < 2;
  lightbox.prevOverflow = document.body.style.overflow;
  lightbox.el.classList.add("is-open");
  document.body.style.overflow = "hidden";
  lightboxShow(startIdx);
}

function closePhotoLightbox() {
  if (!lightbox.el) return;
  lightboxZoomOut();
  lightbox.el.classList.remove("is-open");
  document.body.style.overflow = lightbox.prevOverflow;
}

// ---------- Product detail ----------
const detailPanel = document.getElementById("detail-panel");
const detailOverlay = document.getElementById("detail-overlay");
const detailBody = document.getElementById("detail-body");

const COLOR_HEX = {
  rojo: "#d62828", roja: "#d62828", azul: "#1d4ed8", amarillo: "#f5b400", amarilla: "#f5b400",
  naranjo: "#f97316", naranja: "#f97316", verde: "#16a34a", negro: "#111111", negra: "#111111",
  blanco: "#ffffff", blanca: "#ffffff", gris: "#9ca3af", "café": "#7c4a2d", beige: "#e5d3b3",
  "ámbar": "#f59e0b", celeste: "#7dd3fc", morado: "#7c3aed", rosado: "#f9a8d4", plomo: "#6b7280",
  "azul marino": "#1e3a5f", "azul piedra": "#5b7a9d", "azul rey": "#2563eb", "verde botella": "#0f4c3a",
};
// Color names come from free-typed catalog data (mixed casing/accents over
// time) — look up case-insensitively so e.g. "Naranjo" still finds the
// "naranjo" swatch instead of silently falling back to a plain gray dot.
function colorHex(name) {
  return COLOR_HEX[(name || "").toLowerCase()] || COLOR_HEX[name] || "#ccc";
}

async function openProductDetail(p) {
  let detailQty = 1;
  const hasColors = p.colors && p.colors.length;
  const hasSizes = p.sizes && p.sizes.length;
  let variants = [];
  if (hasColors || hasSizes) {
    const { data } = await sbClient.from("megasafety_product_variants").select("*").eq("product_id", p.id);
    variants = data || [];
  }

  // Stock lookup: exact color+size match when both dimensions exist,
  // otherwise whichever single dimension is in play.
  function stockFor(color, size) {
    const match = variants.find((v) => (v.color || null) === (color || null) && (v.size || null) === (size || null));
    return match ? match.stock : null; // null = no variant row (no stock rule defined)
  }
  // A color is selectable if it has stock in at least one size (or alone, if no sizes).
  function colorHasStock(color) {
    if (!hasSizes) return stockFor(color, null) !== 0;
    return p.sizes.some((s) => stockFor(color, s) !== 0);
  }
  function sizeHasStock(size, color) {
    if (!hasColors) return stockFor(null, size) !== 0;
    return stockFor(color || null, size) !== 0;
  }

  let selectedColor = hasColors ? p.colors.find((c) => colorHasStock(c)) || p.colors[0] : null;
  let selectedSize = hasSizes ? p.sizes.find((s) => sizeHasStock(s, selectedColor)) || p.sizes[0] : null;

  function currentStock() {
    if (!hasColors && !hasSizes) return null; // no variant system on this product
    return stockFor(selectedColor, selectedSize);
  }

  function render() {
  const variantsHtml = `
    ${
      hasColors
        ? `<div class="detail-variant-group">
             <span class="detail-variant-label">Color</span>
             <div class="detail-swatches" id="color-swatches">
               ${p.colors
                 .map((c) => {
                   const disabled = !colorHasStock(c);
                   const hex = colorHex(c);
                   return `<button type="button" class="swatch${c === selectedColor ? " is-selected" : ""}" data-color="${c}" ${disabled ? "disabled" : ""} style="background:${hex}; ${
                     hex === "#ffffff" ? "border:1px solid var(--border);" : ""
                   } ${disabled ? "opacity:0.3; cursor:not-allowed;" : "cursor:pointer;"}" title="${c}${disabled ? " (agotado)" : ""}"></button>`;
                 })
                 .join("")}
             </div>
           </div>`
        : ""
    }
    ${
      hasSizes
        ? `<div class="detail-variant-group">
             <span class="detail-variant-label">Talla</span>
             <div class="detail-size-chips" id="size-chips">
               ${p.sizes
                 .map((s) => {
                   const disabled = !sizeHasStock(s, selectedColor);
                   return `<button type="button" class="size-chip${s === selectedSize ? " is-selected" : ""}" data-size="${s}" ${disabled ? "disabled" : ""} style="${disabled ? "opacity:0.35; cursor:not-allowed; text-decoration:line-through;" : "cursor:pointer;"}">${s}</button>`;
                 })
                 .join("")}
             </div>
           </div>`
        : ""
    }
    ${(hasColors || hasSizes) ? `<p class="form-note" id="variant-stock-note" style="margin:4px 0 0;"></p>` : ""}
  `;

  const photos = p.image_urls && p.image_urls.length ? p.image_urls : [];
  detailBody.innerHTML = `
    <div class="detail-grid">
      <div class="detail-media">
        <div class="detail-photo" id="detail-photo">
          ${
            photos.length
              ? `<img src="${photos[0]}" alt="" id="detail-photo-img">`
              : `<svg viewBox="0 0 24 24" width="80" height="80" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M21 8 12 3 3 8l9 5 9-5Z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></svg>`
          }
          ${
            photos.length
              ? `<button type="button" class="detail-photo-zoom" id="detail-photo-zoom" aria-label="Ampliar foto" title="Ampliar foto">
                   <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/><path d="M11 8v6M8 11h6"/></svg>
                 </button>`
              : ""
          }
          ${
            photos.length > 1
              ? `<button type="button" class="detail-photo-arrow detail-photo-arrow--prev" id="detail-photo-prev" aria-label="Foto anterior">‹</button>
                 <button type="button" class="detail-photo-arrow detail-photo-arrow--next" id="detail-photo-next" aria-label="Foto siguiente">›</button>`
              : ""
          }
        </div>
        ${
          photos.length > 1
            ? `<div class="detail-photo-dots" id="detail-photo-dots">${photos
                .map((_, i) => `<button type="button" class="detail-photo-dot${i === 0 ? " is-active" : ""}" data-idx="${i}" aria-label="Ver foto ${i + 1}"></button>`)
                .join("")}</div>`
            : ""
        }
      </div>
      <div class="detail-info">
        <p class="detail-brand">${p.brand || CAT_LABEL[p.category_id] || ""}</p>
        <h2 class="detail-name">${p.name}</h2>
        ${p.sku ? `<p class="detail-sku">SKU: ${p.sku}</p>` : ""}
        <p class="detail-desc">${p.description || "Sin descripción disponible."}</p>
        ${
          p.certifications && p.certifications.length
            ? `<div class="detail-certs">${p.certifications.map((c) => `<span class="cert-badge">${c}</span>`).join("")}</div>`
            : ""
        }
        ${
          p.ficha_tecnica_url || p.registro_isp_url
            ? `<div class="detail-doc-buttons">
                 ${p.ficha_tecnica_url ? `<a class="btn btn--primary" href="${p.ficha_tecnica_url}" target="_blank" rel="noopener">Ver Ficha Técnica</a>` : ""}
                 ${p.registro_isp_url ? `<a class="btn btn--outline" href="${p.registro_isp_url}" target="_blank" rel="noopener">Ver Registro ISP</a>` : ""}
               </div>`
            : ""
        }
        ${variantsHtml}
        ${detailPriceHtml(p)}
        <div class="detail-actions">
          <div class="qty-stepper" style="display:flex; align-items:center; border:1px solid var(--border); border-radius:8px; overflow:hidden;">
            <button type="button" class="qty-minus" aria-label="Restar" style="width:36px; height:40px; border:none; background:var(--bg-alt); color:var(--navy); font-size:1.2rem; cursor:pointer;">−</button>
            <input type="number" class="qty-input" min="1" value="1" aria-label="Cantidad" style="width:48px; height:40px; border:none; text-align:center;">
            <button type="button" class="qty-plus" aria-label="Sumar" style="width:36px; height:40px; border:none; background:var(--bg-alt); color:var(--navy); font-size:1.2rem; cursor:pointer;">+</button>
          </div>
          <button class="add-btn" type="button">${addBtnLabel(p)}</button>
        </div>
      </div>
    </div>
  `;

  let photoIdx = 0;
  if (photos.length) {
    const openZoom = () => openPhotoLightbox(photos, photoIdx);
    document.getElementById("detail-photo-img").addEventListener("click", openZoom);
    document.getElementById("detail-photo-zoom").addEventListener("click", openZoom);
  }

  if (photos.length > 1) {
    const photoImg = document.getElementById("detail-photo-img");
    const dots = Array.from(document.querySelectorAll(".detail-photo-dot"));
    function showPhoto(idx) {
      photoIdx = (idx + photos.length) % photos.length;
      photoImg.src = photos[photoIdx];
      dots.forEach((d, i) => d.classList.toggle("is-active", i === photoIdx));
    }
    document.getElementById("detail-photo-prev")?.addEventListener("click", () => showPhoto(photoIdx - 1));
    document.getElementById("detail-photo-next")?.addEventListener("click", () => showPhoto(photoIdx + 1));
    dots.forEach((d) => d.addEventListener("click", () => showPhoto(Number(d.dataset.idx))));

    // Swipe left/right on touch devices — the owner specifically asked for
    // "deslizar" (swipe) support, not just tapping arrows.
    const photoEl = document.getElementById("detail-photo");
    let touchStartX = null;
    photoEl.addEventListener("touchstart", (e) => { touchStartX = e.touches[0].clientX; }, { passive: true });
    photoEl.addEventListener("touchend", (e) => {
      if (touchStartX == null) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      if (Math.abs(dx) > 40) showPhoto(dx < 0 ? photoIdx + 1 : photoIdx - 1);
      touchStartX = null;
    });
  }

  const stock = currentStock();
  const outOfStock = stock === 0;
  const qtyInput = detailBody.querySelector(".qty-input");
  qtyInput.value = detailQty; // choosing a color/talla re-renders the panel
  const syncQty = () => {
    detailQty = Math.max(1, parseInt(qtyInput.value, 10) || 1);
    updateDetailTier(p, detailQty);
  };
  detailBody.querySelector(".qty-minus")?.addEventListener("click", () => {
    qtyInput.value = Math.max(1, (parseInt(qtyInput.value, 10) || 1) - 1);
    syncQty();
  });
  detailBody.querySelector(".qty-plus")?.addEventListener("click", () => {
    qtyInput.value = (parseInt(qtyInput.value, 10) || 1) + 1;
    syncQty();
  });
  qtyInput.addEventListener("input", syncQty);
  syncQty();
  const addBtn = detailBody.querySelector(".add-btn");
  const stockNote = document.getElementById("variant-stock-note");
  if (stockNote) {
    if (outOfStock) {
      stockNote.textContent = "Sin stock para la combinación seleccionada.";
      stockNote.className = "form-note is-error";
    } else {
      stockNote.textContent = "";
    }
  }
  if (outOfStock) {
    addBtn.disabled = true;
    addBtn.textContent = "Agotado";
  }

  detailBody.querySelectorAll("#color-swatches .swatch").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedColor = btn.dataset.color;
      if (hasSizes && !sizeHasStock(selectedSize, selectedColor)) {
        selectedSize = p.sizes.find((s) => sizeHasStock(s, selectedColor)) || selectedSize;
      }
      render();
    });
  });
  detailBody.querySelectorAll("#size-chips .size-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedSize = btn.dataset.size;
      render();
    });
  });

  addBtn.addEventListener("click", () => {
    const qty = Math.max(1, parseInt(qtyInput.value, 10) || 1);
    const variantText = [selectedColor, selectedSize].filter(Boolean).join(" / ") || null;
    addToCart(p, qty, variantText);
    addBtn.textContent = "Agregado ✓";
    addBtn.classList.add("is-added");
    setTimeout(() => {
      addBtn.textContent = addBtnLabel(p);
      addBtn.classList.remove("is-added");
    }, 1200);
  });
  }

  render();

  detailPanel.classList.add("is-open");
  detailOverlay.classList.add("is-open");
  detailPanel.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
}

function closeProductDetail() {
  detailPanel.classList.remove("is-open");
  detailOverlay.classList.remove("is-open");
  detailPanel.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}
document.getElementById("detail-close-btn").addEventListener("click", closeProductDetail);
detailOverlay.addEventListener("click", closeProductDetail);

searchInput.addEventListener("input", (e) => {
  searchTerm = e.target.value;
  renderGrid();
});

sortSelect.addEventListener("change", (e) => {
  sortMode = e.target.value;
  renderGrid();
});

document.querySelectorAll("[data-scroll]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelector(btn.dataset.scroll).scrollIntoView({ behavior: "smooth" });
  });
});

// ---------- Cart logic ----------
function addToCart(product, qty, variant) {
  // Same product with a different color/talla is a separate line item.
  const lineId = variant ? `${product.id}::${variant}` : product.id;
  const existing = cart.find((i) => i.lineId === lineId);
  if (existing) {
    existing.quantity += qty;
  } else {
    cart.push({
      id: product.id,
      lineId,
      category_id: product.category_id,
      product_name: product.name,
      brand: product.brand,
      variant: variant || null,
      quantity: qty,
      unit_price: MSPricing.unitNet(product, qty),
    });
  }
  saveCart(cart);
  renderCart();
}

// Net unit price for a line at today's catalog price. Colors/tallas of one
// product add up towards its wholesale minimum (the checkout does the same).
function cartProductQty(id) {
  return cart.reduce((sum, i) => sum + (i.id === id ? i.quantity : 0), 0);
}
function cartUnitNet(item) {
  if (item.unit_price == null) return null;
  const p = products.find((x) => x.id === item.id);
  return p ? MSPricing.unitNet(p, cartProductQty(item.id)) : item.unit_price;
}
function cartLines() {
  return cart.map((i) => ({
    unit_price: cartUnitNet(i),
    quantity: i.quantity,
    iva_percent: products.find((x) => x.id === i.id)?.iva_percent,
  }));
}

function removeFromCart(lineId) {
  cart = cart.filter((i) => i.lineId !== lineId);
  saveCart(cart);
  renderCart();
}

function changeQty(lineId, qty) {
  const item = cart.find((i) => i.lineId === lineId);
  if (item) item.quantity = Math.max(1, qty);
  saveCart(cart);
  renderCart();
}

// True once every line in the cart has a real catalog price — only then can
// checkout skip straight to payment instead of going through a cotización.
function cartAllPriced() {
  return cart.length > 0 && cart.every((i) => cartUnitNet(i) != null);
}

// Only enforced on the direct-checkout path, where the total is known
// up front — an unpriced cotización still goes to staff regardless of
// size, same as before.
const MIN_PURCHASE = 15000;
function cartSubtotal() {
  return MSPricing.totals(cartLines()).subtotal;
}
function cartMeetsMinimum() {
  return !cartAllPriced() || cartSubtotal() >= MIN_PURCHASE;
}

function cartLinePriceHtml(item) {
  const net = cartUnitNet(item);
  if (net == null) return "";
  const p = products.find((x) => x.id === item.id);
  const qty = cartProductQty(item.id);
  let tag = "";
  if (p && MSPricing.isWholesaleQty(p, qty)) tag = `<span class="cart-tier">Precio mayorista</span>`;
  else if (p && MSPricing.hasWholesale(p)) tag = `<span class="cart-tier cart-tier--hint">Agrega ${p.wholesale_min_qty - qty} más y baja a ${clp(p.wholesale_price)} c/u</span>`;
  return `<p class="cart-item-price">${clp(net)} c/u ${tag}</p>`;
}

function renderCart() {
  const cartItemsEl = document.getElementById("cart-items");
  const cartEmptyEl = document.getElementById("cart-empty");
  const cartCountEl = document.getElementById("cart-count");
  const requestBtn = document.getElementById("cart-request-btn");
  const cartTotalEl = document.getElementById("cart-total");

  const totalQty = cart.reduce((sum, i) => sum + i.quantity, 0);
  cartCountEl.textContent = totalQty;
  cartEmptyEl.hidden = cart.length > 0;

  const allPriced = cartAllPriced();
  const belowMinimum = allPriced && cartSubtotal() < MIN_PURCHASE;
  requestBtn.disabled = cart.length === 0 || belowMinimum;
  requestBtn.textContent = allPriced ? "Ir a pagar" : "Solicitar cotización";
  if (cartTotalEl) {
    if (belowMinimum) {
      const missing = MIN_PURCHASE - cartSubtotal();
      cartTotalEl.textContent = `Compra mínima ${clp(MIN_PURCHASE)} neto (sin IVA) — te faltan ${clp(missing)}`;
      cartTotalEl.className = "form-note is-error";
      cartTotalEl.hidden = false;
    } else if (allPriced) {
      const t = MSPricing.totals(cartLines());
      cartTotalEl.innerHTML = `<span class="cart-sum"><span>Neto</span><span>${clp(t.subtotal)}</span></span><span class="cart-sum"><span>${MSPricing.ivaLabel(cartLines())}</span><span>${clp(t.iva)}</span></span><strong class="cart-sum cart-grand-total"><span>Total</span><span>${clp(t.total)}</span></strong>`;
      cartTotalEl.className = "form-note";
      cartTotalEl.hidden = false;
    } else {
      cartTotalEl.hidden = true;
    }
  }

  cartItemsEl.innerHTML = "";
  cart.forEach((item) => {
    const row = document.createElement("div");
    row.className = "cart-item";
    row.innerHTML = `
      <div class="cart-item-info">
        <p class="cart-item-name">${item.product_name}${item.variant ? ` <span style="color:var(--ink-soft); font-weight:600;">(${item.variant})</span>` : ""}</p>
        <p class="cart-item-brand">${item.brand || ""} · ${CAT_LABEL[item.category_id] || ""}</p>
        ${cartLinePriceHtml(item)}
      </div>
      <input type="number" class="cart-item-qty" min="1" value="${item.quantity}">
      <button class="cart-item-remove" aria-label="Eliminar">&times;</button>
    `;
    row.querySelector(".cart-item-qty").addEventListener("change", (e) => {
      changeQty(item.lineId, parseInt(e.target.value, 10) || 1);
    });
    row.querySelector(".cart-item-remove").addEventListener("click", () => removeFromCart(item.lineId));
    cartItemsEl.appendChild(row);
  });
}

// ---------- Panels (cart / form / confirm) ----------
function setupPanel(panelId, overlayId, openBtnIds, closeBtnId) {
  const panel = document.getElementById(panelId);
  const overlay = document.getElementById(overlayId);
  const close = () => {
    panel.classList.remove("is-open");
    overlay.classList.remove("is-open");
    panel.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  };
  const open = () => {
    panel.classList.add("is-open");
    overlay.classList.add("is-open");
    panel.setAttribute("aria-hidden", "false");
    // Lock background scroll so a touch-drag scrolls the panel, not the page.
    document.body.style.overflow = "hidden";
  };
  openBtnIds.forEach((id) => document.getElementById(id)?.addEventListener("click", open));
  document.getElementById(closeBtnId).addEventListener("click", close);
  overlay.addEventListener("click", close);
  return { open, close };
}

const cartPanelCtl = setupPanel("cart-panel", "cart-overlay", ["cart-open-btn"], "cart-close-btn");
const formPanelCtl = setupPanel("form-panel", "form-overlay", [], "form-close-btn");
const confirmPanelCtl = setupPanel("confirm-panel", "confirm-overlay", [], "confirm-close-btn");

document.getElementById("cart-continue-btn").addEventListener("click", () => cartPanelCtl.close());
document.getElementById("cart-request-btn").addEventListener("click", () => {
  cartPanelCtl.close();
  const checkingOut = cartAllPriced() && !attachment;
  document.getElementById("form-panel-title").textContent = checkingOut ? "Confirma tu pedido" : "Datos de tu empresa";
  document.getElementById("form-submit-btn").textContent = checkingOut ? "Continuar al pago" : "Enviar solicitud de cotización";
  formPanelCtl.open();
});

// ---------- Upload listado ----------
const uploadPanel = document.getElementById("upload-panel");
const uploadFileInput = document.getElementById("upload-file");
document.getElementById("upload-option-btn").addEventListener("click", () => {
  uploadPanel.hidden = !uploadPanel.hidden;
  if (!uploadPanel.hidden) uploadPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
});
const uploadSendBtn = document.getElementById("upload-send-btn");
const uploadFileRow = document.getElementById("upload-file-row");
const uploadFileRowName = document.getElementById("upload-file-row-name");

// Best-effort, no-cost extraction for spreadsheets: looks for a header row
// naming a product/description column and a quantity column (falls back to
// column A / column B), so a customer's own price-list format usually works
// without them retyping it. PDFs and photos aren't parsed — those still go
// through as a plain attachment for a staff member to read manually.
function detectColumns(headerRow) {
  const nameIdx = headerRow.findIndex((h) => /producto|descripci[oó]n|item|art[ií]culo/i.test(String(h || "")));
  const qtyIdx = headerRow.findIndex((h) => /cantidad|cant\.?|qty/i.test(String(h || "")));
  return { nameIdx, qtyIdx };
}

async function parseListingFile(file) {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
  if (!rows.length) return [];

  let start = 0;
  let nameIdx = 0;
  let qtyIdx = 1;
  const detected = detectColumns(rows[0]);
  if (detected.nameIdx !== -1 || detected.qtyIdx !== -1) {
    nameIdx = detected.nameIdx !== -1 ? detected.nameIdx : 0;
    qtyIdx = detected.qtyIdx !== -1 ? detected.qtyIdx : 1;
    start = 1;
  }

  const items = [];
  for (let i = start; i < rows.length; i++) {
    const row = rows[i];
    const name = row[nameIdx];
    if (!name || String(name).trim() === "") continue;
    let qty = parseInt(row[qtyIdx], 10);
    if (!qty || qty < 1) qty = 1;
    items.push({ product_name: String(name).trim(), quantity: qty });
  }
  return items;
}

function addCustomToCart(name, qty) {
  const lineId = `custom::${name}::${Date.now()}::${Math.random().toString(36).slice(2)}`;
  cart.push({ id: null, lineId, category_id: null, product_name: name, brand: null, variant: null, quantity: qty });
  saveCart(cart);
  renderCart();
}

function showUploadFileRow(filename) {
  uploadFileRowName.textContent = filename;
  uploadFileRow.hidden = false;
}
function hideUploadFileRow() {
  uploadFileRow.hidden = true;
  uploadFileRowName.textContent = "";
}

async function processUploadedFile(file) {
  const hint = document.getElementById("upload-hint");
  uploadPanel.hidden = false;
  if (file.size > 5 * 1024 * 1024) {
    hint.textContent = "El archivo supera 5MB. Elige uno más liviano.";
    attachment = null;
    uploadSendBtn.hidden = true;
    hideUploadFileRow();
    return;
  }
  const base64 = await fileToBase64(file);
  attachment = { filename: file.name, mime: file.type || "application/octet-stream", base64 };

  const isSpreadsheet = /\.(xlsx|xls|csv)$/i.test(file.name);
  if (isSpreadsheet) {
    try {
      const items = await parseListingFile(file);
      if (items.length) {
        items.forEach((it) => addCustomToCart(it.product_name, it.quantity));
        hint.textContent = `Se detectaron ${items.length} producto(s) en el archivo y se agregaron a tu cotización. Revísalos en "Mi cotización" antes de enviar.`;
        uploadSendBtn.hidden = true;
        hideUploadFileRow();
        cartPanelCtl.open();
        return;
      }
    } catch {
      // Unrecognized spreadsheet layout — fall through to the plain
      // attach-only flow below so the request still goes out.
    }
  }

  showUploadFileRow(file.name);
  hint.textContent = "Si quieres, también puedes seleccionar productos del catálogo antes de enviar.";
  uploadSendBtn.hidden = false;
}

uploadFileInput.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (file) processUploadedFile(file);
});
document.getElementById("upload-file-row-remove").addEventListener("click", () => {
  attachment = null;
  uploadFileInput.value = "";
  hideUploadFileRow();
  uploadSendBtn.hidden = true;
  document.getElementById("upload-hint").textContent = "";
});
uploadSendBtn.addEventListener("click", () => {
  formPanelCtl.open();
});

// Hotspot over the drop-zone box in the hero image — click opens the file
// picker, drag-and-drop works directly on it too.
const uploadHotspot = document.getElementById("upload-option-hotspot");
uploadHotspot.addEventListener("click", () => uploadFileInput.click());
document.getElementById("mobile-upload-btn").addEventListener("click", () => uploadFileInput.click());
["dragenter", "dragover"].forEach((evt) => {
  uploadHotspot.addEventListener(evt, (e) => {
    e.preventDefault();
    uploadHotspot.classList.add("is-dragover");
  });
});
["dragleave", "drop"].forEach((evt) => {
  uploadHotspot.addEventListener(evt, (e) => {
    e.preventDefault();
    uploadHotspot.classList.remove("is-dragover");
  });
});
uploadHotspot.addEventListener("drop", (e) => {
  const file = e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) processUploadedFile(file);
});

// A file dropped/selected on the home page's "¿Ya tienes tu listado
// armado?" shortcut arrives here via sessionStorage (that page has no
// cart/catalog context of its own) — pick it up as if it had been
// selected right in this page's own upload input.
(function handlePendingUploadHandoff() {
  const pending = sessionStorage.getItem("msc_pending_upload");
  if (!pending) return;
  sessionStorage.removeItem("msc_pending_upload");
  try {
    const { filename, mime, base64 } = JSON.parse(pending);
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const file = new File([bytes], filename, { type: mime });
    uploadPanel.hidden = false;
    processUploadedFile(file);
  } catch {
    // Malformed handoff payload — nothing to recover, just skip it.
  }
})();

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ---------- Form submit ----------
const form = document.getElementById("quote-form");
const formNote = document.getElementById("form-note");
const submitBtn = document.getElementById("form-submit-btn");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (cart.length === 0 && !attachment) {
    formNote.textContent = "Agrega al menos un producto o adjunta un archivo antes de enviar.";
    formNote.className = "form-note is-error";
    return;
  }

  const fd = new FormData(form);
  const empresa = {
    razon_social: fd.get("razon_social"),
    rut: fd.get("rut"),
    nombre_contacto: fd.get("nombre_contacto"),
    telefono: fd.get("telefono"),
    correo: fd.get("correo"),
    direccion: fd.get("direccion"),
    comuna: fd.get("comuna"),
    region: fd.get("region"),
    requiere_despacho: fd.get("requiere_despacho") === "on",
    observaciones: fd.get("observaciones"),
  };

  // A cart where every line already has a catalog price (and no manual
  // attachment, which always needs a human to read/quote it) skips the
  // cotización step entirely — buy now, straight to Flow.
  const isDirectCheckout = cartAllPriced() && !attachment;

  if (isDirectCheckout && !cartMeetsMinimum()) {
    const missing = MIN_PURCHASE - cartSubtotal();
    formNote.textContent = `La compra mínima es de ${clp(MIN_PURCHASE)} neto (sin IVA) — te faltan ${clp(missing)} en productos.`;
    formNote.className = "form-note is-error";
    return;
  }

  submitBtn.disabled = true;
  formNote.textContent = isDirectCheckout ? "Confirmando pedido..." : "Enviando solicitud...";
  formNote.className = "form-note is-loading";

  try {
    const headers = { "Content-Type": "application/json" };
    const { data: { session } } = await sbClient.auth.getSession();
    if (session) headers.Authorization = `Bearer ${session.access_token}`;

    const res = await fetch(isDirectCheckout ? "/api/quote/checkout" : "/api/quote/submit", {
      method: "POST",
      headers,
      body: JSON.stringify(isDirectCheckout ? { empresa, items: cart } : { empresa, items: cart, attachment }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Error al enviar la solicitud");

    if (isDirectCheckout) {
      cart = [];
      saveCart(cart);
      window.location.href = `pagar.html?id=${data.quote_id}`;
      return;
    }

    document.getElementById("confirm-code").textContent = `Solicitud ${data.correlative_code}`;
    formPanelCtl.close();
    confirmPanelCtl.open();
    form.reset();
    prefillQuoteFormFromProfile();
    attachment = null;
    uploadPanel.hidden = true;
    uploadSendBtn.hidden = true;
    cart = [];
    saveCart(cart);
    renderCart();
    formNote.textContent = "";
  } catch (err) {
    formNote.textContent = err.message || "No se pudo enviar la solicitud. Intenta nuevamente.";
    formNote.className = "form-note is-error";
  } finally {
    submitBtn.disabled = false;
  }
});

// Logged-in customers get the quote form pre-filled from their profile —
// only empty fields, so nothing they already typed is overwritten.
async function prefillQuoteFormFromProfile() {
  if (typeof acctGetProfile !== "function") return;
  const profile = await acctGetProfile();
  if (!profile) return;
  const fullName = acctFullName(profile);
  const values = {
    razon_social: profile.company_name || fullName,
    rut: profile.company_rut || profile.rut,
    nombre_contacto: fullName,
    telefono: profile.phone,
    correo: profile.email,
    direccion: profile.address,
    comuna: profile.comuna,
    region: profile.region,
  };
  for (const [name, value] of Object.entries(values)) {
    const input = form.querySelector(`[name="${name}"]`);
    if (input && !input.value && value) input.value = value;
  }
}
prefillQuoteFormFromProfile();
window.addEventListener("msc:account-changed", prefillQuoteFormFromProfile);

loadCategories().then(loadProducts);

// A category the admin adds/renames shows up here live, without a reload —
// only append chips for genuinely new ids so the active filter/selection
// isn't disturbed for everyone already browsing.
sbClient
  .channel("catalog-categories-live")
  .on("postgres_changes", { event: "*", schema: "public", table: "megasafety_categories" }, async () => {
    await loadCategories();
    const existingIds = new Set(Array.from(chipsEl.querySelectorAll(".chip[data-cat]")).map((c) => c.dataset.cat));
    CATEGORIES.forEach((cat) => {
      if (existingIds.has(cat.id)) return;
      const btn = document.createElement("button");
      btn.className = "chip";
      btn.dataset.cat = cat.id;
      btn.textContent = cat.label;
      chipsEl.appendChild(btn);
    });
  })
  .subscribe();
renderCart();

// Arriving from a "Cotizar" button elsewhere on the site (e.g. the
// featured-products carousel) that just added an item to this same cart —
// open the cart panel so the customer sees it landed and can continue.
if (new URLSearchParams(window.location.search).get("added") === "1") {
  cartPanelCtl.open();
}

// Arriving from the "Subir listado" shortcut on the home page — open the
// upload panel directly instead of making them find the option again.
if (new URLSearchParams(window.location.search).get("upload") === "1") {
  uploadPanel.hidden = false;
  document.getElementById("step-inicio").scrollIntoView({ behavior: "smooth" });
}
