// Lógica de negocio pura (sin DOM). Se usa en el navegador y en las pruebas de Node.

export const VERSION = '1.0.0';

export function emptyState() {
  return {
    version: 1,
    business: { name: 'Mi Tienda', currency: 'COP', locale: 'es-CO', taxRate: 0, receiptNote: '¡Gracias por su compra!' },
    products: [],
    customers: [],
    sales: [],
    payments: [],
    seq: { product: 0, customer: 0, sale: 0, payment: 0 },
  };
}

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function formatMoney(amount, currency = 'COP', locale = 'es-CO') {
  const digits = currency === 'COP' || currency === 'CLP' || currency === 'PYG' ? 0 : 2;
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount || 0);
  } catch {
    return `${currency} ${Number(amount || 0).toFixed(digits)}`;
  }
}

function nextId(state, kind) {
  state.seq[kind] = (state.seq[kind] || 0) + 1;
  return state.seq[kind];
}

function cleanText(s, max = 120) {
  return String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
}

function toNumber(v, { min = 0, field = 'valor' } = {}) {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
  if (!Number.isFinite(n) || n < min) throw new Error(`El ${field} no es válido`);
  return n;
}

// ---------- Productos ----------
export function upsertProduct(state, data) {
  const name = cleanText(data.name);
  if (!name) throw new Error('El producto necesita un nombre');
  const product = {
    name,
    sku: cleanText(data.sku, 40),
    category: cleanText(data.category, 40) || 'General',
    price: round2(toNumber(data.price, { field: 'precio' })),
    cost: round2(toNumber(data.cost ?? 0, { field: 'costo' })),
    stock: toNumber(data.stock ?? 0, { field: 'stock', min: -1e9 }),
    minStock: toNumber(data.minStock ?? 0, { field: 'stock mínimo' }),
  };
  if (product.sku) {
    const dup = state.products.find((p) => p.sku && p.sku.toLowerCase() === product.sku.toLowerCase() && p.id !== data.id && !p.archived);
    if (dup) throw new Error(`El código ${product.sku} ya lo usa «${dup.name}»`);
  }
  if (data.id) {
    const existing = state.products.find((p) => p.id === data.id);
    if (!existing) throw new Error('Producto no encontrado');
    Object.assign(existing, product);
    return existing;
  }
  const created = { id: nextId(state, 'product'), ...product, archived: false, createdAt: new Date().toISOString() };
  state.products.push(created);
  return created;
}

export function archiveProduct(state, id) {
  const p = state.products.find((x) => x.id === id);
  if (!p) throw new Error('Producto no encontrado');
  p.archived = true;
}

export function adjustStock(state, id, delta) {
  const p = state.products.find((x) => x.id === id);
  if (!p) throw new Error('Producto no encontrado');
  p.stock = round2(p.stock + toNumber(delta, { field: 'ajuste', min: -1e9 }));
  return p;
}

export function lowStock(state) {
  return state.products.filter((p) => !p.archived && p.stock <= p.minStock);
}

export function searchProducts(state, query) {
  const q = cleanText(query).toLowerCase();
  const list = state.products.filter((p) => !p.archived);
  if (!q) return list;
  return list.filter((p) => p.name.toLowerCase().includes(q) || (p.sku && p.sku.toLowerCase() === q) || p.category.toLowerCase().includes(q));
}

// ---------- Clientes y fiados ----------
export function upsertCustomer(state, data) {
  const name = cleanText(data.name);
  if (!name) throw new Error('El cliente necesita un nombre');
  const fields = { name, phone: cleanText(data.phone, 30), creditLimit: round2(toNumber(data.creditLimit ?? 0, { field: 'cupo' })) };
  if (data.id) {
    const c = state.customers.find((x) => x.id === data.id);
    if (!c) throw new Error('Cliente no encontrado');
    Object.assign(c, fields);
    return c;
  }
  const c = { id: nextId(state, 'customer'), ...fields, createdAt: new Date().toISOString() };
  state.customers.push(c);
  return c;
}

export function customerBalance(state, customerId) {
  const owed = state.sales.filter((s) => s.customerId === customerId && !s.voided).reduce((a, s) => a + s.credit, 0);
  const paid = state.payments.filter((p) => p.customerId === customerId).reduce((a, p) => a + p.amount, 0);
  return round2(owed - paid);
}

export function registerPayment(state, customerId, amount, note = '') {
  const c = state.customers.find((x) => x.id === customerId);
  if (!c) throw new Error('Cliente no encontrado');
  const value = round2(toNumber(amount, { field: 'abono' }));
  if (value <= 0) throw new Error('El abono debe ser mayor que cero');
  const balance = customerBalance(state, customerId);
  if (value > balance + 0.001) throw new Error(`El abono supera la deuda (${balance})`);
  const p = { id: nextId(state, 'payment'), customerId, amount: value, note: cleanText(note), date: new Date().toISOString() };
  state.payments.push(p);
  return p;
}

// ---------- Ventas ----------
export function cartTotals(state, cart, discount = 0) {
  let subtotal = 0;
  let cost = 0;
  for (const line of cart) {
    const p = state.products.find((x) => x.id === line.productId);
    if (!p) throw new Error('Un producto del carrito ya no existe');
    const qty = toNumber(line.qty, { field: 'cantidad' });
    subtotal += (line.price ?? p.price) * qty;
    cost += p.cost * qty;
  }
  subtotal = round2(subtotal);
  const disc = Math.min(round2(toNumber(discount, { field: 'descuento' })), subtotal);
  const base = round2(subtotal - disc);
  const tax = round2(base * (state.business.taxRate || 0) / 100);
  const total = round2(base + tax);
  return { subtotal, discount: disc, tax, total, cost: round2(cost), profit: round2(base - cost) };
}

/**
 * Registra una venta. pago: { cash, card, transfer, credit } (montos), customerId requerido si hay crédito.
 */
export function checkout(state, cart, { discount = 0, payment = {}, customerId = null, allowNegativeStock = true, now = new Date() } = {}) {
  if (!cart.length) throw new Error('El carrito está vacío');
  const lines = cart.filter((l) => Number(l.qty) > 0);
  if (!lines.length) throw new Error('Las cantidades deben ser mayores que cero');
  const totals = cartTotals(state, lines, discount);
  const pay = {
    cash: round2(toNumber(payment.cash ?? 0, { field: 'efectivo' })),
    card: round2(toNumber(payment.card ?? 0, { field: 'tarjeta' })),
    transfer: round2(toNumber(payment.transfer ?? 0, { field: 'transferencia' })),
    credit: round2(toNumber(payment.credit ?? 0, { field: 'fiado' })),
  };
  const nonCash = round2(pay.card + pay.transfer + pay.credit);
  if (nonCash > totals.total + 0.001) throw new Error('Los pagos con tarjeta, transferencia y fiado superan el total');
  const cashApplied = round2(Math.min(pay.cash, totals.total - nonCash));
  const paid = round2(cashApplied + nonCash);
  if (paid + 0.001 < totals.total) throw new Error(`Faltan ${round2(totals.total - paid)} por pagar`);
  const change = round2(pay.cash - cashApplied);

  if (pay.credit > 0) {
    const c = state.customers.find((x) => x.id === customerId);
    if (!c) throw new Error('Para fiar, selecciona un cliente');
    if (c.creditLimit > 0 && customerBalance(state, c.id) + pay.credit > c.creditLimit + 0.001) {
      throw new Error(`Se supera el cupo de fiado de ${c.name}`);
    }
  }

  if (!allowNegativeStock) {
    for (const l of lines) {
      const p = state.products.find((x) => x.id === l.productId);
      if (p.stock - l.qty < 0) throw new Error(`No hay suficiente «${p.name}» (quedan ${p.stock})`);
    }
  }

  const items = lines.map((l) => {
    const p = state.products.find((x) => x.id === l.productId);
    p.stock = round2(p.stock - Number(l.qty));
    return { productId: p.id, name: p.name, qty: Number(l.qty), price: l.price ?? p.price, cost: p.cost };
  });

  const sale = {
    id: nextId(state, 'sale'),
    date: now.toISOString(),
    items,
    ...totals,
    cash: cashApplied,
    card: pay.card,
    transfer: pay.transfer,
    credit: pay.credit,
    change,
    customerId: pay.credit > 0 || customerId ? customerId : null,
    voided: false,
  };
  state.sales.push(sale);
  return sale;
}

export function voidSale(state, saleId) {
  const s = state.sales.find((x) => x.id === saleId);
  if (!s) throw new Error('Venta no encontrada');
  if (s.voided) throw new Error('La venta ya estaba anulada');
  for (const it of s.items) {
    const p = state.products.find((x) => x.id === it.productId);
    if (p) p.stock = round2(p.stock + it.qty);
  }
  s.voided = true;
  return s;
}

// ---------- Reportes ----------
export function dayKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function report(state, from, to) {
  const f = from ? new Date(from) : new Date(0);
  const t = to ? new Date(to) : new Date(8.64e15);
  const sales = state.sales.filter((s) => !s.voided && new Date(s.date) >= f && new Date(s.date) <= t);
  const r = { count: sales.length, total: 0, profit: 0, cash: 0, card: 0, transfer: 0, credit: 0, tax: 0, discount: 0, byProduct: {}, byDay: {} };
  for (const s of sales) {
    r.total += s.total; r.profit += s.profit; r.cash += s.cash; r.card += s.card;
    r.transfer += s.transfer; r.credit += s.credit; r.tax += s.tax; r.discount += s.discount;
    const k = dayKey(s.date);
    r.byDay[k] = round2((r.byDay[k] || 0) + s.total);
    for (const it of s.items) {
      const b = (r.byProduct[it.name] ||= { qty: 0, total: 0 });
      b.qty += it.qty; b.total = round2(b.total + it.qty * it.price);
    }
  }
  const pays = state.payments.filter((p) => new Date(p.date) >= f && new Date(p.date) <= t);
  r.creditCollected = round2(pays.reduce((a, p) => a + p.amount, 0));
  for (const k of ['total', 'profit', 'cash', 'card', 'transfer', 'credit', 'tax', 'discount']) r[k] = round2(r[k]);
  r.average = r.count ? round2(r.total / r.count) : 0;
  r.topProducts = Object.entries(r.byProduct).sort((a, b) => b[1].total - a[1].total).slice(0, 10).map(([name, v]) => ({ name, ...v }));
  return r;
}

// ---------- Respaldo ----------
export function exportBackup(state) {
  return JSON.stringify({ app: 'tendero-pos', exportedAt: new Date().toISOString(), data: state }, null, 2);
}

export function importBackup(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('El archivo no es un respaldo válido'); }
  const data = parsed && parsed.app === 'tendero-pos' ? parsed.data : null;
  if (!data || !Array.isArray(data.products) || !Array.isArray(data.sales)) throw new Error('El archivo no es un respaldo de Tendero POS');
  const base = emptyState();
  return { ...base, ...data, business: { ...base.business, ...data.business }, seq: { ...base.seq, ...data.seq }, customers: data.customers || [], payments: data.payments || [] };
}

function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // evita inyección de fórmulas en Excel
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function salesToCsv(state) {
  const rows = [['id', 'fecha', 'productos', 'subtotal', 'descuento', 'impuesto', 'total', 'efectivo', 'tarjeta', 'transferencia', 'fiado', 'ganancia', 'anulada']];
  for (const s of state.sales) {
    rows.push([s.id, s.date, s.items.map((i) => `${i.qty} x ${i.name}`).join(' | '), s.subtotal, s.discount, s.tax, s.total, s.cash, s.card, s.transfer, s.credit, s.profit, s.voided ? 'sí' : 'no']);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n');
}

export function productsToCsv(state) {
  const rows = [['id', 'codigo', 'nombre', 'categoria', 'precio', 'costo', 'stock', 'stock_minimo']];
  for (const p of state.products.filter((x) => !x.archived)) rows.push([p.id, p.sku, p.name, p.category, p.price, p.cost, p.stock, p.minStock]);
  return rows.map((r) => r.map(csvCell).join(',')).join('\n');
}

export function demoData(state) {
  const items = [
    ['Arroz 500 g', '7701001', 'Granos', 2800, 2100, 40, 10],
    ['Leche 1 L', '7702002', 'Lácteos', 4200, 3500, 24, 6],
    ['Huevo unidad', '7703003', 'Huevos', 600, 450, 90, 30],
    ['Pan tajado', '7704004', 'Panadería', 6500, 5000, 8, 3],
    ['Gaseosa 400 ml', '7705005', 'Bebidas', 2500, 1700, 36, 12],
    ['Aceite 1 L', '7706006', 'Despensa', 11900, 9800, 5, 4],
    ['Café 250 g', '7707007', 'Despensa', 9500, 7600, 2, 3],
    ['Jabón barra', '7708008', 'Aseo', 3200, 2300, 15, 5],
  ];
  for (const [name, sku, category, price, cost, stock, minStock] of items) upsertProduct(state, { name, sku, category, price, cost, stock, minStock });
  upsertCustomer(state, { name: 'Doña Marta', phone: '3001234567', creditLimit: 100000 });
  upsertCustomer(state, { name: 'Don Luis', phone: '3109876543', creditLimit: 50000 });
  return state;
}
