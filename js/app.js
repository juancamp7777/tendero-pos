import * as core from './core.js';

const KEY = 'tendero-pos:v1';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Estado y persistencia ----------
let state = load();
let cart = [];
let activeCat = '';

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return core.importBackup(raw);
  } catch (e) { console.error(e); }
  return core.emptyState();
}

function save() {
  try {
    localStorage.setItem(KEY, core.exportBackup(state));
  } catch (e) {
    toast('No se pudo guardar: el almacenamiento está lleno. Descarga un respaldo.', true);
  }
}

// Pide al navegador que no borre los datos
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});

const money = (n) => core.formatMoney(n, state.business.currency, state.business.locale);

function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.className = ''), 3200);
}

function guard(fn) {
  return (...args) => {
    try { return fn(...args); } catch (e) { toast(e.message, true); }
  };
}

// ---------- Navegación ----------
function show(view) {
  $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
  $('#cartFab').hidden = view !== 'sell' || !cart.length;
  render[view]?.();
  if (location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

// ---------- Vender ----------
function renderSell() {
  $('#bizName').textContent = state.business.name;
  const cats = [...new Set(state.products.filter((p) => !p.archived).map((p) => p.category))].sort();
  $('#catChips').innerHTML = ['', ...cats].map((c) => `<button class="chip ${c === activeCat ? 'on' : ''}" data-cat="${esc(c)}">${esc(c || 'Todos')}</button>`).join('');
  let list = core.searchProducts(state, $('#sellSearch').value);
  if (activeCat) list = list.filter((p) => p.category === activeCat);
  $('#productGrid').innerHTML = list.length
    ? list.map((p) => `<button class="product ${p.stock <= p.minStock ? 'low' : ''}" data-id="${p.id}">
        <strong>${esc(p.name)}</strong><span>${money(p.price)}</span><small>Stock: ${p.stock}</small></button>`).join('')
    : `<p class="empty">${state.products.length ? 'Sin resultados.' : 'Aún no tienes productos. Ve a <b>Inventario</b> o carga los datos de ejemplo en <b>Ajustes</b>.'}</p>`;
  renderCart();
}

function addToCart(id, qty = 1) {
  const line = cart.find((l) => l.productId === id);
  if (line) line.qty = core.round2(line.qty + qty);
  else cart.push({ productId: id, qty });
  renderCart();
}

function renderCart() {
  const custs = state.customers;
  const sel = $('#payCustomer');
  const prev = sel.value;
  sel.innerHTML = `<option value="">— Sin cliente —</option>` + custs.map((c) => `<option value="${c.id}">${esc(c.name)} (debe ${money(core.customerBalance(state, c.id))})</option>`).join('');
  sel.value = prev;

  $('#cartList').innerHTML = cart.length
    ? cart.map((l, i) => {
        const p = state.products.find((x) => x.id === l.productId);
        return `<li><div><strong>${esc(p?.name)}</strong><small>${money(p?.price)} c/u</small></div>
          <div class="qty"><button data-dec="${i}" aria-label="Menos">−</button><input data-qty="${i}" value="${l.qty}" inputmode="decimal" aria-label="Cantidad"><button data-inc="${i}" aria-label="Más">+</button></div>
          <b>${money((p?.price || 0) * l.qty)}</b><button class="x" data-del="${i}" aria-label="Quitar">✕</button></li>`;
      }).join('')
    : '<li class="empty">Toca un producto para agregarlo.</li>';

  let t = { subtotal: 0, discount: 0, tax: 0, total: 0 };
  try { t = core.cartTotals(state, cart, $('#discount').value || 0); } catch { /* carrito vacío o dato inválido */ }
  $('#cartTotals').innerHTML = `<dt>Subtotal</dt><dd>${money(t.subtotal)}</dd>
    ${t.discount ? `<dt>Descuento</dt><dd>−${money(t.discount)}</dd>` : ''}
    ${t.tax ? `<dt>Impuesto</dt><dd>${money(t.tax)}</dd>` : ''}
    <dt class="grand">Total</dt><dd class="grand">${money(t.total)}</dd>`;

  const bills = state.business.currency === 'COP' ? [2000, 5000, 10000, 20000, 50000, 100000] : [1, 5, 10, 20, 50, 100];
  $('#quickCash').innerHTML = [t.total, ...bills.filter((b) => b > t.total).slice(0, 4)].filter((v) => v > 0)
    .map((v, i) => `<button class="chip" data-cash="${v}">${i === 0 ? 'Exacto' : money(v)}</button>`).join('');

  const units = cart.reduce((a, l) => a + Number(l.qty), 0);
  const fab = $('#cartFab');
  fab.hidden = !cart.length || !$('#view-sell').classList.contains('active');
  fab.textContent = `🛒 Ver venta (${units}) · ${money(t.total)}`;

  const paidOther = ['#payCard', '#payTransfer', '#payCredit'].reduce((a, s) => a + (Number($(s).value) || 0), 0);
  const cash = Number($('#payCash').value) || 0;
  const change = cash + paidOther - t.total;
  $('#changeBox').innerHTML = t.total && (cash || paidOther)
    ? change >= 0 ? `Cambio: <b>${money(Math.min(change, cash))}</b>` : `<span class="bad">Faltan ${money(-change)}</span>`
    : '';
}

$('#sellSearch').addEventListener('input', renderSell);
$('#sellSearch').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const q = e.target.value.trim().toLowerCase();
    const exact = state.products.find((p) => !p.archived && p.sku && p.sku.toLowerCase() === q);
    const list = core.searchProducts(state, q);
    const pick = exact || (list.length === 1 ? list[0] : null);
    if (pick) { addToCart(pick.id); e.target.value = ''; renderSell(); }
  }
  if (e.key === 'Escape') { e.target.value = ''; renderSell(); }
});
$('#catChips').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) { activeCat = b.dataset.cat; renderSell(); } });
$('#productGrid').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) addToCart(Number(b.dataset.id)); });
$('#cartList').addEventListener('click', (e) => {
  const d = e.target.dataset;
  if (d.inc) cart[d.inc].qty += 1;
  else if (d.dec) { cart[d.dec].qty -= 1; if (cart[d.dec].qty <= 0) cart.splice(d.dec, 1); }
  else if (d.del) cart.splice(d.del, 1);
  else return;
  renderCart();
});
$('#cartList').addEventListener('change', (e) => {
  const i = e.target.dataset.qty;
  if (i === undefined) return;
  const v = Number(String(e.target.value).replace(',', '.'));
  if (Number.isFinite(v) && v > 0) cart[i].qty = v; else cart.splice(i, 1);
  renderCart();
});
$('#quickCash').addEventListener('click', (e) => { const b = e.target.closest('[data-cash]'); if (b) { $('#payCash').value = b.dataset.cash; renderCart(); } });
['#discount', '#payCash', '#payCard', '#payTransfer', '#payCredit'].forEach((s) => $(s).addEventListener('input', renderCart));

function clearSale() {
  cart = [];
  ['#payCash', '#payCard', '#payTransfer', '#payCredit'].forEach((s) => ($(s).value = ''));
  $('#discount').value = 0;
  $('#payCustomer').value = '';
  renderSell();
}
$('#btnClear').addEventListener('click', clearSale);
$('#cartFab').addEventListener('click', () => $('#cartPanel').scrollIntoView({ behavior: 'smooth' }));

const doCheckout = guard(() => {
  if (!cart.length) throw new Error('El carrito está vacío');
  const anyPay = ['#payCash', '#payCard', '#payTransfer', '#payCredit'].some((s) => $(s).value !== '');
  const total = core.cartTotals(state, cart, $('#discount').value || 0).total;
  const sale = core.checkout(state, cart, {
    discount: $('#discount').value || 0,
    payment: anyPay
      ? { cash: $('#payCash').value || 0, card: $('#payCard').value || 0, transfer: $('#payTransfer').value || 0, credit: $('#payCredit').value || 0 }
      : { cash: total },
    customerId: Number($('#payCustomer').value) || null,
    allowNegativeStock: !state.business.blockNegative,
  });
  save();
  toast(`Venta #${sale.id} por ${money(sale.total)}${sale.change ? ` · Cambio ${money(sale.change)}` : ''}`);
  const low = sale.items.map((i) => state.products.find((p) => p.id === i.productId)).filter((p) => p && p.stock <= p.minStock);
  if (low.length) setTimeout(() => toast(`⚠ Stock bajo: ${low.map((p) => p.name).join(', ')}`, true), 3300);
  lastSale = sale;
  clearSale();
  askReceipt(sale);
});
let lastSale = null;
$('#btnCheckout').addEventListener('click', doCheckout);
document.addEventListener('keydown', (e) => { if (e.key === 'F2') { e.preventDefault(); show('sell'); doCheckout(); } });

// ---------- Recibo ----------
function receiptHtml(sale) {
  const c = state.customers.find((x) => x.id === sale.customerId);
  return `<h3>${esc(state.business.name)}</h3><p>Venta #${sale.id}<br>${new Date(sale.date).toLocaleString(state.business.locale)}</p>
    <table>${sale.items.map((i) => `<tr><td>${i.qty} × ${esc(i.name)}</td><td class="num">${money(i.qty * i.price)}</td></tr>`).join('')}</table>
    <hr><table>
    ${sale.discount ? `<tr><td>Descuento</td><td class="num">−${money(sale.discount)}</td></tr>` : ''}
    ${sale.tax ? `<tr><td>Impuesto</td><td class="num">${money(sale.tax)}</td></tr>` : ''}
    <tr><th>TOTAL</th><th class="num">${money(sale.total)}</th></tr>
    ${sale.cash ? `<tr><td>Efectivo</td><td class="num">${money(sale.cash + sale.change)}</td></tr>` : ''}
    ${sale.change ? `<tr><td>Cambio</td><td class="num">${money(sale.change)}</td></tr>` : ''}
    ${sale.card ? `<tr><td>Tarjeta</td><td class="num">${money(sale.card)}</td></tr>` : ''}
    ${sale.transfer ? `<tr><td>Transferencia</td><td class="num">${money(sale.transfer)}</td></tr>` : ''}
    ${sale.credit ? `<tr><td>Fiado${c ? ` (${esc(c.name)})` : ''}</td><td class="num">${money(sale.credit)}</td></tr>` : ''}
    </table><p>${esc(state.business.receiptNote)}</p>`;
}

function receiptText(sale) {
  const lines = [`*${state.business.name}*`, `Venta #${sale.id} · ${new Date(sale.date).toLocaleString(state.business.locale)}`, ''];
  sale.items.forEach((i) => lines.push(`${i.qty} x ${i.name}: ${money(i.qty * i.price)}`));
  lines.push('', `*TOTAL: ${money(sale.total)}*`);
  if (sale.credit) lines.push(`Fiado: ${money(sale.credit)}`);
  lines.push('', state.business.receiptNote);
  return lines.join('\n');
}

function askReceipt(sale) {
  const c = state.customers.find((x) => x.id === sale.customerId);
  openDialog(`<h2>Venta #${sale.id} registrada ✅</h2><div class="receipt-preview">${receiptHtml(sale)}</div>`,
    [
      { label: '🖨 Imprimir', act: () => printReceipt(sale) },
      { label: '📱 WhatsApp', act: () => shareWhatsApp(receiptText(sale), c?.phone) },
      { label: 'Listo', primary: true },
    ]);
}

function printReceipt(sale) {
  $('#receipt').innerHTML = receiptHtml(sale);
  window.print();
}

function shareWhatsApp(text, phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  const num = digits.length === 10 && state.business.currency === 'COP' ? `57${digits}` : digits;
  window.open(`https://wa.me/${num}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

// ---------- Diálogo genérico ----------
function openDialog(html, buttons = [], onSubmit) {
  const dlg = $('#dlg');
  const form = $('#dlgForm');
  form.innerHTML = html + `<div class="row end">${buttons.map((b, i) => `<button value="${i}" class="${b.primary ? 'primary' : 'ghost'}" ${b.submit ? 'data-submit' : ''}>${b.label}</button>`).join('')}</div>`;
  form.onsubmit = (e) => {
    const i = Number(e.submitter?.value);
    const b = buttons[i];
    if (b?.submit) {
      e.preventDefault();
      try { onSubmit(new FormData(form)); dlg.close(); } catch (err) { toast(err.message, true); }
      return;
    }
    b?.act?.();
  };
  dlg.showModal();
  form.querySelector('input,select')?.focus();
}

// ---------- Inventario ----------
function renderProducts() {
  const list = core.searchProducts(state, $('#prodSearch').value);
  const low = core.lowStock(state);
  $('#lowStockBox').innerHTML = low.length ? `<div class="alert">⚠ ${low.length} producto(s) con stock bajo: ${low.map((p) => esc(p.name)).join(', ')}</div>` : '';
  $('#prodTable tbody').innerHTML = list.map((p) => {
    const margin = p.price ? Math.round(((p.price - p.cost) / p.price) * 100) : 0;
    return `<tr class="${p.stock <= p.minStock ? 'low' : ''}"><td>${esc(p.sku)}</td><td>${esc(p.name)}</td><td>${esc(p.category)}</td>
      <td class="num">${money(p.price)}</td><td class="num">${money(p.cost)}</td><td class="num">${margin}%</td><td class="num">${p.stock}</td>
      <td class="actions"><button class="ghost sm" data-stock="${p.id}">+ Stock</button><button class="ghost sm" data-edit="${p.id}">Editar</button><button class="ghost sm" data-arch="${p.id}">Borrar</button></td></tr>`;
  }).join('') || '<tr><td colspan="8" class="empty">Sin productos.</td></tr>';
}

function productDialog(p = {}) {
  openDialog(`<h2>${p.id ? 'Editar' : 'Nuevo'} producto</h2>
    <label>Nombre <input name="name" required maxlength="120" value="${esc(p.name)}"></label>
    <label>Código de barras / SKU <input name="sku" maxlength="40" value="${esc(p.sku)}"></label>
    <label>Categoría <input name="category" maxlength="40" value="${esc(p.category || '')}" list="catList"></label>
    <datalist id="catList">${[...new Set(state.products.map((x) => x.category))].map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
    <div class="row"><label>Precio de venta <input name="price" type="number" min="0" step="any" required value="${p.price ?? ''}"></label>
    <label>Costo <input name="cost" type="number" min="0" step="any" value="${p.cost ?? ''}"></label></div>
    <div class="row"><label>Stock <input name="stock" type="number" step="any" value="${p.stock ?? 0}"></label>
    <label>Avisar con <input name="minStock" type="number" min="0" step="any" value="${p.minStock ?? 0}"></label></div>`,
  [{ label: 'Cancelar' }, { label: 'Guardar', primary: true, submit: true }],
  (fd) => {
    core.upsertProduct(state, { id: p.id, ...Object.fromEntries(fd) });
    save(); renderProducts(); toast('Producto guardado');
  });
}

$('#btnNewProduct').addEventListener('click', () => productDialog());
$('#prodSearch').addEventListener('input', renderProducts);
$('#prodTable').addEventListener('click', (e) => {
  const d = e.target.dataset;
  if (d.edit) productDialog(state.products.find((p) => p.id === Number(d.edit)));
  if (d.arch && confirm('¿Borrar este producto? Las ventas anteriores se conservan.')) { core.archiveProduct(state, Number(d.arch)); save(); renderProducts(); }
  if (d.stock) {
    const p = state.products.find((x) => x.id === Number(d.stock));
    openDialog(`<h2>Entrada de mercancía</h2><p>${esc(p.name)} · stock actual ${p.stock}</p><label>Unidades que llegaron <input name="qty" type="number" step="any" required></label>`,
      [{ label: 'Cancelar' }, { label: 'Sumar', primary: true, submit: true }],
      (fd) => { core.adjustStock(state, p.id, fd.get('qty')); save(); renderProducts(); toast('Stock actualizado'); });
  }
});

// ---------- Clientes / fiados ----------
function renderCustomers() {
  let totalDebt = 0;
  $('#custTable tbody').innerHTML = state.customers.map((c) => {
    const b = core.customerBalance(state, c.id);
    totalDebt += b;
    return `<tr><td>${esc(c.name)}</td><td>${esc(c.phone)}</td><td class="num">${c.creditLimit ? money(c.creditLimit) : 'Sin límite'}</td>
      <td class="num ${b > 0 ? 'bad' : ''}">${money(b)}</td>
      <td class="actions"><button class="ghost sm" data-pay="${c.id}" ${b > 0 ? '' : 'disabled'}>Abonar</button>
      <button class="ghost sm" data-remind="${c.id}" ${b > 0 && c.phone ? '' : 'disabled'}>Cobrar por WhatsApp</button>
      <button class="ghost sm" data-cedit="${c.id}">Editar</button></td></tr>`;
  }).join('') || '<tr><td colspan="5" class="empty">Sin clientes.</td></tr>';
  $('#debtTotal').textContent = `Total por cobrar: ${money(totalDebt)}`;
}

function customerDialog(c = {}) {
  openDialog(`<h2>${c.id ? 'Editar' : 'Nuevo'} cliente</h2>
    <label>Nombre <input name="name" required maxlength="120" value="${esc(c.name)}"></label>
    <label>Celular <input name="phone" type="tel" maxlength="30" value="${esc(c.phone)}"></label>
    <label>Cupo máximo de fiado (0 = sin límite) <input name="creditLimit" type="number" min="0" step="any" value="${c.creditLimit ?? 0}"></label>`,
  [{ label: 'Cancelar' }, { label: 'Guardar', primary: true, submit: true }],
  (fd) => { core.upsertCustomer(state, { id: c.id, ...Object.fromEntries(fd) }); save(); renderCustomers(); toast('Cliente guardado'); });
}

$('#btnNewCustomer').addEventListener('click', () => customerDialog());
$('#custTable').addEventListener('click', (e) => {
  const d = e.target.dataset;
  const c = state.customers.find((x) => x.id === Number(d.pay || d.remind || d.cedit));
  if (!c) return;
  if (d.cedit) customerDialog(c);
  if (d.pay) {
    openDialog(`<h2>Abono de ${esc(c.name)}</h2><p>Debe ${money(core.customerBalance(state, c.id))}</p>
      <label>Valor del abono <input name="amount" type="number" min="0" step="any" required></label><label>Nota <input name="note" maxlength="120"></label>`,
    [{ label: 'Cancelar' }, { label: 'Registrar', primary: true, submit: true }],
    (fd) => { core.registerPayment(state, c.id, fd.get('amount'), fd.get('note')); save(); renderCustomers(); toast('Abono registrado'); });
  }
  if (d.remind) {
    shareWhatsApp(`Hola ${c.name}, te saluda ${state.business.name}. Tu saldo pendiente es de ${money(core.customerBalance(state, c.id))}. ¡Gracias!`, c.phone);
  }
});

// ---------- Ventas ----------
function renderSales() {
  const day = $('#salesDay').value || core.dayKey(new Date());
  $('#salesDay').value = day;
  const list = state.sales.filter((s) => core.dayKey(s.date) === day).reverse();
  $('#salesTable tbody').innerHTML = list.map((s) => `<tr class="${s.voided ? 'voided' : ''}"><td>${s.id}</td><td>${new Date(s.date).toLocaleTimeString(state.business.locale, { hour: '2-digit', minute: '2-digit' })}</td>
    <td>${s.items.map((i) => `${i.qty} × ${esc(i.name)}`).join(', ')}</td><td class="num">${money(s.total)}</td>
    <td>${[s.cash && 'Efectivo', s.card && 'Tarjeta', s.transfer && 'Transf.', s.credit && 'Fiado'].filter(Boolean).join(' + ')}${s.voided ? ' · ANULADA' : ''}</td>
    <td class="actions"><button class="ghost sm" data-print="${s.id}">Recibo</button>${s.voided ? '' : `<button class="ghost sm" data-void="${s.id}">Anular</button>`}</td></tr>`).join('')
    || '<tr><td colspan="6" class="empty">No hay ventas este día.</td></tr>';
}
$('#salesDay').addEventListener('change', renderSales);
$('#salesTable').addEventListener('click', guard((e) => {
  const d = e.target.dataset;
  const s = state.sales.find((x) => x.id === Number(d.print || d.void));
  if (!s) return;
  if (d.print) askReceipt(s);
  if (d.void && confirm(`¿Anular la venta #${s.id}? El inventario se devolverá.`)) { core.voidSale(state, s.id); save(); renderSales(); toast('Venta anulada'); }
}));

// ---------- Reportes ----------
function renderReports() {
  const today = core.dayKey(new Date());
  if (!$('#repFrom').value) $('#repFrom').value = today;
  if (!$('#repTo').value) $('#repTo').value = today;
  const r = core.report(state, `${$('#repFrom').value}T00:00:00`, `${$('#repTo').value}T23:59:59.999`);
  const k = [
    ['Ventas', money(r.total)], ['Ganancia estimada', money(r.profit)], ['N.º de ventas', r.count], ['Ticket promedio', money(r.average)],
    ['Efectivo en caja', money(r.cash + r.creditCollected)], ['Tarjeta', money(r.card)], ['Transferencias', money(r.transfer)], ['Fiado nuevo', money(r.credit)], ['Abonos recibidos', money(r.creditCollected)],
  ];
  $('#kpis').innerHTML = k.map(([a, b]) => `<div class="kpi"><small>${a}</small><b>${b}</b></div>`).join('');
  const days = Object.entries(r.byDay).sort();
  const max = Math.max(1, ...days.map(([, v]) => v));
  $('#chart').innerHTML = days.length ? days.map(([d, v]) => `<div class="bar" title="${d}: ${money(v)}"><span data-h="${Math.round((v / max) * 100)}"></span><small>${d.slice(5)}</small></div>`).join('') : '<p class="empty">Sin ventas en el periodo.</p>';
  // La CSP bloquea estilos en línea; se asigna la altura por CSSOM.
  $$('#chart [data-h]').forEach((el) => el.style.setProperty('--h', `${el.dataset.h}%`));
  $('#topTable tbody').innerHTML = r.topProducts.map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${p.qty}</td><td class="num">${money(p.total)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">—</td></tr>';
}
['#repFrom', '#repTo'].forEach((s) => $(s).addEventListener('change', renderReports));

// ---------- Ajustes ----------
const LOCALES = { COP: 'es-CO', MXN: 'es-MX', USD: 'en-US', PEN: 'es-PE', CLP: 'es-CL', ARS: 'es-AR', EUR: 'es-ES', GTQ: 'es-GT' };
function renderSettings() {
  const f = $('#settingsForm');
  f.name.value = state.business.name;
  f.currency.value = state.business.currency;
  f.taxRate.value = state.business.taxRate;
  f.receiptNote.value = state.business.receiptNote;
  f.blockNegative.checked = !!state.business.blockNegative;
  $('#ver').textContent = core.VERSION;
}
$('#settingsForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const tax = Number(f.taxRate.value);
  if (!Number.isFinite(tax) || tax < 0 || tax > 100) return toast('Impuesto no válido', true);
  Object.assign(state.business, { name: f.name.value.trim().slice(0, 60) || 'Mi Tienda', currency: f.currency.value, locale: LOCALES[f.currency.value] || 'es-CO', taxRate: tax, receiptNote: f.receiptNote.value.slice(0, 120), blockNegative: f.blockNegative.checked });
  save(); toast('Ajustes guardados'); $('#bizName').textContent = state.business.name;
});

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([type.includes('csv') ? '﻿' + text : text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const stamp = () => core.dayKey(new Date());
$('#btnBackup').addEventListener('click', () => { download(`tendero-respaldo-${stamp()}.json`, core.exportBackup(state), 'application/json'); localStorage.setItem(KEY + ':lastBackup', Date.now()); });
$('#btnCsvSales').addEventListener('click', () => download(`ventas-${stamp()}.csv`, core.salesToCsv(state), 'text/csv;charset=utf-8'));
$('#btnCsvProducts').addEventListener('click', () => download(`inventario-${stamp()}.csv`, core.productsToCsv(state), 'text/csv;charset=utf-8'));
$('#fileRestore').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 50 * 1024 * 1024) return toast('Archivo demasiado grande', true);
  try {
    const next = core.importBackup(await file.text());
    if (!confirm(`Restaurar respaldo con ${next.products.length} productos y ${next.sales.length} ventas? Reemplaza los datos actuales.`)) return;
    state = next; save(); toast('Respaldo restaurado'); show('sell');
  } catch (err) { toast(err.message, true); }
});
$('#btnDemo').addEventListener('click', guard(() => {
  if (state.products.length && !confirm('Ya tienes productos. ¿Agregar también los de ejemplo?')) return;
  core.demoData(state); save(); toast('Datos de ejemplo cargados'); show('sell');
}));
$('#btnReset').addEventListener('click', () => {
  if (prompt('Esto borra TODOS los datos de este dispositivo. Escribe BORRAR para confirmar.') === 'BORRAR') {
    state = core.emptyState(); cart = []; save(); toast('Datos borrados'); show('sell');
  }
});

// ---------- PWA ----------
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#btnInstall').hidden = false; });
$('#btnInstall').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#btnInstall').hidden = true; });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

function net() { const el = $('#netStatus'); el.classList.toggle('off', !navigator.onLine); el.title = navigator.onLine ? 'En línea' : 'Sin internet (todo sigue funcionando)'; }
window.addEventListener('online', net); window.addEventListener('offline', net); net();

// Otra pestaña modificó los datos
window.addEventListener('storage', (e) => { if (e.key === KEY) { state = load(); show(location.hash.slice(1) || 'sell'); } });

// Recordatorio de respaldo semanal
const lastBk = Number(localStorage.getItem(KEY + ':lastBackup') || 0);
if (state.sales.length > 20 && Date.now() - lastBk > 7 * 864e5) setTimeout(() => toast('💾 Recuerda descargar un respaldo en Ajustes', true), 1500);

const render = { sell: renderSell, products: renderProducts, customers: renderCustomers, sales: renderSales, reports: renderReports, settings: renderSettings };
show(render[location.hash.slice(1)] ? location.hash.slice(1) : 'sell');
