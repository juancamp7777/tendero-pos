import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../js/core.js';

function setup() {
  const s = core.emptyState();
  core.demoData(s);
  return s;
}

test('crea productos y evita códigos duplicados', () => {
  const s = setup();
  assert.equal(s.products.length, 8);
  assert.throws(() => core.upsertProduct(s, { name: 'Otro', sku: '7701001', price: 1 }), /ya lo usa/);
  assert.throws(() => core.upsertProduct(s, { name: '', price: 1 }), /nombre/);
  assert.throws(() => core.upsertProduct(s, { name: 'X', price: -5 }), /precio/);
});

test('venta en efectivo descuenta stock y calcula cambio y ganancia', () => {
  const s = setup();
  const sale = core.checkout(s, [{ productId: 1, qty: 2 }, { productId: 3, qty: 10 }], { payment: { cash: 20000 } });
  assert.equal(sale.total, 11600);
  assert.equal(sale.change, 8400);
  assert.equal(sale.cash, 11600);
  assert.equal(sale.profit, 2 * 700 + 10 * 150);
  assert.equal(s.products[0].stock, 38);
  assert.equal(s.products[2].stock, 80);
});

test('rechaza pago insuficiente', () => {
  const s = setup();
  assert.throws(() => core.checkout(s, [{ productId: 1, qty: 1 }], { payment: { cash: 1000 } }), /Faltan/);
  assert.equal(s.sales.length, 0);
  assert.equal(s.products[0].stock, 40);
});

test('descuento e impuesto', () => {
  const s = setup();
  s.business.taxRate = 19;
  const t = core.cartTotals(s, [{ productId: 2, qty: 1 }], 200);
  assert.deepEqual([t.subtotal, t.discount, t.tax, t.total], [4200, 200, 760, 4760]);
});

test('fiado: cupo, saldo y abonos', () => {
  const s = setup();
  assert.throws(() => core.checkout(s, [{ productId: 6, qty: 1 }], { payment: { credit: 11900 } }), /selecciona un cliente/);
  core.checkout(s, [{ productId: 6, qty: 1 }], { payment: { credit: 11900 }, customerId: 1 });
  assert.equal(core.customerBalance(s, 1), 11900);
  core.registerPayment(s, 1, 5000);
  assert.equal(core.customerBalance(s, 1), 6900);
  assert.throws(() => core.registerPayment(s, 1, 99999), /supera la deuda/);
  // Don Luis tiene cupo de 50.000
  assert.throws(() => core.checkout(s, [{ productId: 6, qty: 5 }], { payment: { credit: 59500 }, customerId: 2 }), /cupo/);
});

test('pago mixto efectivo + tarjeta', () => {
  const s = setup();
  const sale = core.checkout(s, [{ productId: 6, qty: 1 }], { payment: { card: 10000, cash: 5000 } });
  assert.equal(sale.card, 10000);
  assert.equal(sale.cash, 1900);
  assert.equal(sale.change, 3100);
});

test('stock negativo opcional y anulación devuelve inventario', () => {
  const s = setup();
  assert.throws(() => core.checkout(s, [{ productId: 7, qty: 5 }], { payment: { cash: 1e6 }, allowNegativeStock: false }), /No hay suficiente/);
  const sale = core.checkout(s, [{ productId: 7, qty: 1 }], { payment: { cash: 9500 } });
  assert.equal(s.products[6].stock, 1);
  core.voidSale(s, sale.id);
  assert.equal(s.products[6].stock, 2);
  assert.throws(() => core.voidSale(s, sale.id), /anulada/);
  assert.equal(core.report(s).count, 0);
});

test('alertas de stock bajo', () => {
  const s = setup();
  assert.deepEqual(core.lowStock(s).map((p) => p.name), ['Café 250 g']);
});

test('reporte del día', () => {
  const s = setup();
  core.checkout(s, [{ productId: 5, qty: 4 }], { payment: { cash: 10000 } });
  core.checkout(s, [{ productId: 2, qty: 1 }], { payment: { transfer: 4200 } });
  const r = core.report(s);
  assert.equal(r.count, 2);
  assert.equal(r.total, 14200);
  assert.equal(r.cash, 10000);
  assert.equal(r.transfer, 4200);
  assert.equal(r.topProducts[0].name, 'Gaseosa 400 ml');
});

test('respaldo: exportar e importar', () => {
  const s = setup();
  core.checkout(s, [{ productId: 1, qty: 1 }], { payment: { cash: 2800 } });
  const back = core.importBackup(core.exportBackup(s));
  assert.equal(back.products.length, 8);
  assert.equal(back.sales.length, 1);
  assert.throws(() => core.importBackup('{"a":1}'), /respaldo/);
  assert.throws(() => core.importBackup('basura'), /respaldo/);
});

test('CSV neutraliza fórmulas', () => {
  const s = core.emptyState();
  core.upsertProduct(s, { name: '=HYPERLINK("x")', price: 1 });
  const csv = core.productsToCsv(s);
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
});

test('formato de moneda', () => {
  assert.match(core.formatMoney(12500), /12\.500/);
});
