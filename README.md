# 🛍️ Tendero POS

**Caja registradora, inventario y fiados para tiendas de barrio y pequeños negocios.**
Funciona en el celular y en el computador, **sin internet**, sin servidor y sin costos de hosting.

![Tendero POS](assets/og.png)

## ¿Qué hace?

| Módulo | Funciones |
|---|---|
| 🛒 **Vender** | Búsqueda y lector de código de barras (escanear + Enter), categorías, cantidades decimales (por peso), descuento, impuesto, pago en efectivo / tarjeta / transferencia (Nequi, Daviplata) / fiado o mixto, cálculo de cambio con billetes rápidos, atajo **F2** |
| 🧾 **Recibos** | Impresión térmica 58 mm y envío por WhatsApp |
| 📦 **Inventario** | Descuento automático al vender, entradas de mercancía, margen por producto, alertas de stock bajo, opción de bloquear ventas sin stock |
| 📒 **Fiados** | Clientes con cupo máximo, saldo, abonos y recordatorio de cobro por WhatsApp |
| 🧮 **Ventas** | Historial por día, reimpresión y anulación (devuelve el inventario) |
| 📊 **Reportes** | Ventas, ganancia estimada, ticket promedio, efectivo en caja, medios de pago, gráfica por día y productos más vendidos |
| 💾 **Respaldo** | Respaldo/restauración en JSON y exportación a Excel (CSV protegido contra inyección de fórmulas) |
| 📲 **PWA** | Se instala como app y funciona sin conexión (service worker) |

Monedas: COP, MXN, USD, PEN, CLP, ARS, EUR, GTQ.

## Privacidad y seguridad

- Los datos se guardan **solo en el dispositivo** (localStorage). No hay servidor ni base de datos que hackear.
- Política de seguridad de contenido (CSP) estricta: sin scripts externos ni en línea.
- Todo texto del usuario se escapa antes de mostrarse (probado contra XSS).
- Páginas de [privacidad](privacidad.html) y [términos](terminos.html) listas para Meta Ads / Google Ads.

## Desarrollo

```bash
npm test                     # 12 pruebas de la lógica de negocio
npm run dev                  # servidor local en http://localhost:3000
node scripts/e2e.mjs http://localhost:3000   # prueba de punta a punta en Chrome real (20 comprobaciones)
```

Sin dependencias: HTML + CSS + JavaScript (módulos ES). La lógica de negocio está en `js/core.js` (pura y probada) y la interfaz en `js/app.js`.

## Publicar

Cada `push` a `main` ejecuta las pruebas y publica el sitio en **GitHub Pages** (`.github/workflows/pages.yml`).
Activa una sola vez: *Settings → Pages → Source: GitHub Actions*.

## Antes de hacer publicidad

1. Cambia el número de WhatsApp `570000000000` en `index.html` (botones de los planes) por el tuyo, con indicativo de país (ej. `573001234567`).
2. Ajusta precios de los planes si quieres.
3. Opcional: dominio propio (Settings → Pages → Custom domain).

## Modelo de negocio

- **Gratis**: la app completa (atrae usuarios con publicidad barata: «deja el cuaderno de fiados»).
- **Instalación asistida** (pago único): cargar inventario, configurar impresora/lector, capacitación.
- **Soporte Pro** (mensual): soporte prioritario por WhatsApp.

## Licencia

Propietaria. Ver [LICENSE](LICENSE).
