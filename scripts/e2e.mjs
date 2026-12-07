// Prueba de extremo a extremo con Chrome real vía DevTools Protocol (sin dependencias).
// Uso: node scripts/e2e.mjs http://localhost:3017 [ruta-chrome]
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const base = process.argv[2] || 'http://localhost:3000';
const chrome = process.argv[3] || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = mkdtempSync(join(import.meta.dirname, '..', '.e2e-'));
const port = 9333;
const proc = spawn(chrome, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1366,900', 'about:blank'], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws; let msgId = 0; const pending = new Map(); const errors = [];

async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r)); break; }
    } catch { /* aún arrancando */ }
    await sleep(200);
  }
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
  });
}
const send = (method, params = {}) => new Promise((r) => { const id = ++msgId; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
async function js(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'Error evaluando');
  return r.result.result.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(name, Buffer.from(r.result.data, 'base64'));
}
let fails = 0;
function check(cond, msg) { console.log(`${cond ? '✔' : '✖'} ${msg}`); if (!cond) fails++; }

try {
  await connect();
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  // Aceptar confirm()/prompt() automáticamente
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true, promptText: 'BORRAR' }); });

  await send('Page.navigate', { url: `${base}/index.html` }); await sleep(1200);
  check((await js('document.title')).includes('Tendero POS'), 'Landing carga');
  if (process.env.SHOTS) await shot(join(process.env.SHOTS, 'landing.png'));

  await send('Page.navigate', { url: `${base}/app.html` }); await sleep(1500);
  check(await js('!!document.querySelector("#productGrid")'), 'App carga');
  await js('localStorage.clear(); location.reload()'); await sleep(1200);

  await js('document.querySelector("[data-view=settings]").click(); document.querySelector("#btnDemo").click()'); await sleep(400);
  check(await js('document.querySelectorAll("#productGrid .product").length') === 8, 'Datos de ejemplo: 8 productos');

  // Venta en efectivo con escáner (código + Enter) y clic
  await js(`(() => { const s = document.querySelector('#sellSearch'); s.value = '7701001'; s.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); })()`);
  await js('document.querySelector("#productGrid [data-id=\\"3\\"]").click(); document.querySelector("#productGrid [data-id=\\"3\\"]").click()');
  check(await js('document.querySelectorAll("#cartList li").length') === 2, 'Carrito con 2 líneas');
  await js('document.querySelector("#payCash").value = 5000; document.querySelector("#payCash").dispatchEvent(new Event("input"))');
  check((await js('document.querySelector("#changeBox").textContent')).includes('1.000'), 'Cambio calculado (1.000)');
  if (process.env.SHOTS) await shot(join(process.env.SHOTS, 'venta.png'));
  await js('document.querySelector("#btnCheckout").click()'); await sleep(300);
  check(await js('document.querySelector("#dlg").open'), 'Diálogo de recibo abierto');
  await js('document.querySelector("#dlg").close()');
  check(await js('JSON.parse(localStorage.getItem("tendero-pos:v1")).data.sales.length') === 1, 'Venta guardada en el dispositivo');

  // Venta fiada a Doña Marta
  await js('document.querySelector("#productGrid [data-id=\\"6\\"]").click()');
  await js(`document.querySelector('#payCredit').value = 11900; document.querySelector('#payCustomer').value = '1'; document.querySelector('#btnCheckout').click()`); await sleep(300);
  await js('document.querySelector("#dlg").close()');
  await js('document.querySelector("[data-view=customers]").click()'); await sleep(200);
  check((await js('document.querySelector("#custTable tbody").textContent')).includes('11.900'), 'Fiado registrado (11.900)');

  // Abono con diálogo
  await js('document.querySelector("[data-pay=\\"1\\"]").click()'); await sleep(200);
  await js(`(() => { const f = document.querySelector('#dlgForm'); f.amount.value = 4000; f.querySelector('button.primary').click(); })()`); await sleep(300);
  check((await js('document.querySelector("#custTable tbody").textContent')).includes('7.900'), 'Abono aplicado (debe 7.900)');

  // Pago insuficiente muestra error y no registra
  await js('document.querySelector("[data-view=sell]").click(); document.querySelector("#productGrid [data-id=\\"4\\"]").click(); document.querySelector("#payCash").value = 100; document.querySelector("#btnCheckout").click()'); await sleep(200);
  check((await js('document.querySelector("#toast").className')).includes('bad'), 'Pago insuficiente rechazado');
  await js('document.querySelector("#btnClear").click()');

  // Nuevo producto con caracteres peligrosos (XSS)
  await js('document.querySelector("[data-view=products]").click(); document.querySelector("#btnNewProduct").click()'); await sleep(200);
  await js(`(() => { const f = document.querySelector('#dlgForm'); f.name.value = '<img src=x onerror=alert(1)>'; f.price.value = 1000; f.querySelector('button.primary').click(); })()`); await sleep(300);
  check(await js('document.querySelectorAll("#prodTable img").length') === 0, 'Nombres con HTML se muestran como texto (sin XSS)');
  check(await js('document.querySelector("#prodTable tbody").textContent.includes("<img")'), 'Producto con nombre raro creado');
  check((await js('document.querySelector("#lowStockBox").textContent')).includes('Café'), 'Alerta de stock bajo visible');

  // Reportes
  await js('document.querySelector("[data-view=reports]").click()'); await sleep(200);
  check((await js('document.querySelector("#kpis").textContent')).includes('15.900'), 'Reporte: ventas del día 15.900');
  check(await js('document.querySelectorAll("#chart .bar").length') === 1, 'Gráfica por día');
  if (process.env.SHOTS) await shot(join(process.env.SHOTS, 'reportes.png'));

  // Anular venta
  await js('document.querySelector("[data-view=sales]").click()'); await sleep(200);
  await js('document.querySelector("[data-void=\\"1\\"]").click()'); await sleep(300);
  check(await js('JSON.parse(localStorage.getItem("tendero-pos:v1")).data.sales[0].voided'), 'Venta anulada');

  // Persistencia tras recargar
  await js('location.hash = "sell"; location.reload()'); await sleep(1200);
  check(await js('document.querySelectorAll("#productGrid .product").length') === 9, 'Datos persisten tras recargar');

  // Service worker (modo sin internet)
  await sleep(800);
  check(await js('navigator.serviceWorker.getRegistration().then((r) => !!r)'), 'Service worker registrado (offline)');

  // Móvil
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await js('document.querySelector("[data-view=sell]").click()'); await sleep(300);
  check(await js('document.documentElement.scrollWidth <= 392'), 'Sin desbordamiento horizontal en móvil');
  await js('document.querySelector("#productGrid [data-id=\\"2\\"]").click()');
  check(await js('!document.querySelector("#cartFab").hidden'), 'Barra del carrito visible en móvil');
  if (process.env.SHOTS) await shot(join(process.env.SHOTS, 'movil.png'));

  check(errors.length === 0, `Sin errores de consola${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  console.error('✖ Error en la prueba:', e.message); fails++;
} finally {
  ws?.close(); proc.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome aún libera archivos */ }
}
console.log(fails ? `\n${fails} comprobación(es) fallaron` : '\nTodo OK');
process.exit(fails ? 1 : 0);
