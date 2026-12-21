# Continuidad del cierre local

Actualizado: 21 de diciembre de 2026, America/Lima.

## Objetivo y estado

Completar y verificar la operación local de la copia de Facturalaya. Hay 58 módulos de navegación, más pantallas centrales. La carga de sus rutas ya se revisó; eso no acepta sus formularios ni reglas completas. El cierre global sigue abierto.

**SUNAT/SIRE, WhatsApp y bancos/billeteras externas: solo mapa, fuera del cierre.** No implementar conectores, solicitar credenciales ni esperar esas conexiones para avanzar. Conservar operación y pagos manuales. El [mapa pedido](MAPA-INTEGRACIONES-EXCLUIDAS.md) ya está entregado.

La tarea `Avanzar clon Facturalaya` mantiene una sola programación cada 5 horas en este chat. No es un proceso continuo ni reinicia límites de uso. Detenerla cuando los recorridos locales del alcance estén aceptados y la documentación final entregada. No detenerla por tener solamente build verde.

## Punto exacto del último avance

| Caso | Estado y evidencia |
|---|---|
| Pago USD | Corregido máximo del formulario. Regresión backend y dos cierres UI: USD 8,75 y residuo USD 0,01. [Pruebas](PRUEBAS-FUNCIONALES.md#liquidación-usd--13-de-diciembre). |
| Selección de proveedor | Corregido filtro que eliminaba la opción seleccionada y bloqueaba el formulario. Lista y RUC exacto comprobados en UI. |
| Compra/nota/abono | Compra S/40, recepción, nota vinculada S/20, pagos S/10 + S/10, saldo cero, stock 2→4→3, Caja enlazada y salida Kardex. Excel descargado y leído. [Evidencia](PRUEBAS-FUNCIONALES.md#compra-pen-devolución-y-saldo--14-de-diciembre). |
| Preparación repetible de UI | `npm run acceptance:ui` crea paquete, base, cuenta aleatoria, producto, proveedor y dos compras USD desechables. No acepta destino externo. |
| Limpieza del entorno UI | Corregida interrupción por señales de npm/terminal. `Ctrl+C` comprobado: salida 0, puerto cerrado y carpeta temporal eliminada. |
| Suites automáticas | `npm test` 34/34; `npm run check` aprobado; `npm run test:http` 12/12 el 16/12. La regresión HTTP cubre importación atómica, filtros de Reportes por sucursal/almacén, y adjunto de guía con permisos e ida/vuelta de respaldo; Taller cubre consumo diferido, bloqueo de edición, pago/recibo, devolución parcial y anulación idempotente. |

## Último avance y siguiente paso

El 16/12 se corrigió la pérdida de `warehouseId` en abonos de Hotel/Taller y se añadió la referencia del comprobante local al origen de Caja. Antes, la API y búsqueda no podían resolver bien el almacén al faltar el dato en movimiento/origen. `npm test` 34/34, `npm run check` aprobado y `npm run test:http` 12/12. La prueba HTTP de Taller ahora crea una orden con dos repuestos, conserva stock hasta iniciar reparación, impide modificar cantidades después del consumo, exige saldo total, crea recibo y permite devolver solo una unidad inspeccionada al anular; segundo intento no duplica stock. También se verificaron la importación atómica, reportes multi-sucursal/almacén, archivo PDF de guía y su recuperación tras borrarlo antes de restaurar el respaldo. Evidencia y diagramas en [Adjuntos de guía](PRUEBAS-FUNCIONALES.md#adjuntos-de-guías-permisos-integridad-y-restauración--16-de-diciembre), [Reportes](PRUEBAS-FUNCIONALES.md#reportes-filtros-de-sucursal-y-almacén--16-de-diciembre) y [Taller](PRUEBAS-FUNCIONALES.md#taller-consumo-diferido-y-devolución-parcial--16-de-diciembre).

El 16/12 no se pudo inspeccionar Caja por UI porque CUA estaba sin acceso; ese límite quedó resuelto el 17/12 en una instancia temporal. La búsqueda `B001-00000001` encontró dos ingresos Hotel por S/100; ambos enlazaron a Estadía #9 y el detalle volvió a cada movimiento. Se comprobó recibo `B001-00000001`, saldo cero y habitación en Limpieza. [Prueba y diagrama UI](PRUEBAS-FUNCIONALES.md#hotel--caja-búsqueda-y-navegación-bidireccional--17-de-diciembre).

También el 17/12 se aceptó por UI el caso básico Taller→Venta local→Caja: orden `OS01-000001`, repuesto consumido al iniciar reparación (stock 2→1), entrega bloqueada con saldo S/69, dos abonos (S/30 transferencia + S/39 tarjeta), saldo cero, entrega y nota `NV01-00000001`. La tabla de Caja mostró los dos ingresos y enlaces al origen Taller. [Prueba y diagrama](PRUEBAS-FUNCIONALES.md#taller--caja-entrega-y-saldo--17-de-diciembre).

Ese mismo día se aceptó la exportación/restauración básica desde Administración en SQLite temporal. El JSON v2 de 9.009 bytes mostró 1 producto, 2 movimientos, 7 registros de módulos y 0 adjuntos. Se cambió el nombre de negocio después del respaldo; al restaurar y recargar volvió a `Mi Botica`, con el producto `Producto compras UI` en stock 2 y sesión de administrador activa. La UI confirmó una copia privada previa. En una segunda instancia se adjuntó un PDF sintético de 602 bytes a un borrador de guía, se descargó un JSON v2 de 10.931 bytes, se retiró el PDF mediante la UI y se restauró el paquete. La vista previa mostró 1 producto, 2 movimientos, 8 registros de módulos y 1 adjunto. Tras restaurar, el detalle de `GRL-00000001` volvió a ofrecer el archivo; su SHA-256 descargado (`fc622aa1cc1a787faba9c1180d8a40569df6040d8590ae8aa4f7e672eb9b6c08`) coincide con el original. La sesión siguió activa, la guía quedó en borrador y no preparó traslado. [Prueba y diagramas](PRUEBAS-FUNCIONALES.md#respaldo-y-restauración-desde-administración--17-de-diciembre). Ambos casos usaron SQLite temporal separado; se cerró el servidor del puerto 61763, se borró el directorio temporal y el servidor habitual en 3000 respondió HTTP 200 en `/health`. No se modificó la base habitual ni Facturalaya. Faltan en Taller lotes FEFO en devolución visual, garantías, citas, PIN y seguimiento público. Los filtros de dos reportes tienen cobertura HTTP; exportaciones y períodos siguen pendientes. Siguiente aceptación visual: impresión y variantes de Restaurante/Hotel. El cierre global continúa abierto.

En una tercera base temporal, Delivery quedó habilitado con canal Web, envío a cargo del restaurante y cobro al pedir. Un producto S/59 más envío S/5 generaron pedido #1 y nota `NV01-00000001` por S/64, pagada en efectivo. La venta bajó stock 2→1 y creó un ingreso de Caja enlazado. La anulación coordinada marcó nota/pedido como anulados, emitió una devolución en Caja por S/64 y revirtió el Kardex de 1 unidad, dejando stock 2. Se verificó que el resumen de comprobantes excluyera la nota anulada. En otra SQLite temporal, un pedido de S/59 pasó por UI Preparando→Listo→En camino→Entregado; el panel mostró En camino 1→0 y Hoy 1. El detalle preservó su comprobante local. «Imprimir pedido» era visible, pero el clic no produjo una salida verificable; la impresión de pedido/comanda/precuenta sigue pendiente. Se cerró el servidor 64027, se eliminó su carpeta y el servidor habitual en 3000 respondió HTTP 200; no se modificó `.data`. [Prueba y diagramas](PRUEBAS-FUNCIONALES.md#restaurante-delivery-cobro-anulación-caja-y-kardex--17-de-diciembre). El cierre global continúa abierto.

Restaurante básico ya completado por UI: configuración, mesa, pedido, etapas por plato, entrega, cobro S/59, comprobante, anulación, Caja +59/-59 y stock 2→1→2. Corregidos número diario del aviso, desborde de botones y enlace al comprobante. `npm run check` aprobado el 14/12. Impresión sigue pendiente por límite observado al inspeccionar el diálogo del navegador interno; no marcarla como aceptada.

Hotel básico también completado por UI: habitación, reserva S/100 con adelanto S/20, check-in, rechazo de salida con deuda, alta y cargo de servicio S/20, abonos S/40 y S/60, check-out, boleta S/120 con pagos originales, limpieza y liberación. [Evidencias y diagramas](PRUEBAS-FUNCIONALES.md#restaurante-y-hotel--aceptación-ui-del-14-de-diciembre).

**Punto exacto verificado:** Taller se configuró en entorno temporal con `OS01`, se recibió un equipo de serie `UI-WORK-SN-0001`, y la orden pasó por diagnóstico, repuestos, aprobación, reparación, control y entrega. Orden `OS01-000001`; producto `Producto compras UI`, stock 2→1 al iniciar reparación; intento de entrega con saldo S/69 bloqueado; abonos `TALLER-UI-30` por S/30 transferencia y `TALLER-UI-39` por S/39 tarjeta; saldo cero; recibo `NV01-00000001`. Caja mostró ambos ingresos, suma S/69 y enlaces «Taller OS01-000001 · NV01-00000001». La actividad y el historial de pagos quedaron visibles en el detalle de la orden. Hotel y Taller UI se hicieron en instancias temporales separadas. El servidor Taller del puerto 59584 se detuvo; el puerto quedó cerrado y se borró su directorio temporal. El servidor habitual del puerto 3000 respondió `/health` con HTTP 200.

El 21/12 se sustituyó la impresión automática por vistas previas explícitas de pedido, comandas y precuenta. UI temporal: pedido S/59, comanda sin estación y precuenta S/59 visibles. `npm run check` aprobó. El diálogo nativo, PDF y paginación física aún requieren aceptación. [Evidencia y diagrama](PRUEBAS-FUNCIONALES.md#vistas-previas-de-restaurante--21-de-diciembre).

Siguiente trabajo: verificar la salida PDF y paginación de las vistas previas; avanzar variantes de Restaurante/Hotel. Para Taller quedan devolución por lotes, garantía/revisión, agenda de citas, PIN/colaborador y enlace público, sin reabrir el caso básico ya aceptado.

La suite HTTP ya cubre casos básicos; no basta volver a ejecutarla para aceptar esta UI. No afirmar paridad externa donde la cuenta fuente no aportó casos.

## Cola de aceptación local

| Prioridad | Grupo | Pendiente concreto | Criterio de aceptación |
|---|---|---|---|
| 1 | Restaurante | Delivery, reverso y estados hasta Entregado verificados; falta impresión y variantes de combo, PIN y abonos | Cobro y envío total, estados visibles, comprobante, stock, Caja y reverso consistentes; impresión legible |
| 2 | Hotel | Búsqueda y enlaces Caja↔Hotel aprobados por UI; falta stock de servicios, cancelaciones y variantes | No sale con deuda; cobros y recibo enlazados sin duplicación |
| 3 | Taller | Caso básico aceptado por UI y HTTP; falta devolución visual por lotes, garantía/revisión, citas, PIN y seguimiento público | Verificar variantes y permisos; trazabilidad, consumo, saldo, recibo y Caja permanecen consistentes |
| 4 | Permisos | Colaborador, solo lectura, sucursal/almacén ajenos y enlaces directos | UI y API coinciden; no exponen datos o acciones fuera del alcance |
| 5 | Importación y adjuntos | Compras UBL/Excel, catálogo CSV/XLSX, lotes, archivos inválidos | Vista previa fiel, rechazo sin mutaciones, confirmación única, archivo exportado legible |
| 6 | Respaldo desde UI | Flujo aceptado con JSON v2 que contiene una guía y un PDF adjunto; API también cubre aislamiento y permisos | Conteos, sesión y copia previa comprobados; archivo descargado tras restaurar coincide por SHA-256 |
| 7 | Inventario y Divisas | Traslado, transformación, lotes FEFO, monedas vinculadas, compra/venta y vuelto | Cantidad, costo/kardex y Caja conservados por sucursal/almacén |
| 8 | Administración y catálogos | Altas, edición, archivo/restauración, duplicados, medios y diseños | Cada control anunciado funciona; validación y permisos coherentes |
| 9 | Reportes | API de `sales-detail` y `permanent-inventory` probada por sucursal/almacén; falta UI, períodos Lima, otros reportes, exportación y totales | Resultados cuadran con los datos; XLSX/CSV leído, costos solo a autorizados |
| 10 | Documentos, notas y guías locales | Cotización→venta, notas, traslado por guía, resumen local | Efectos únicos, enlaces, reversos y límites locales visibles |
| 11 | CRM y catálogo | Prospecto→cliente, borradores, publicación local, búsqueda/precios | Enlaces y permisos coherentes; no simular campañas enviadas |
| 12 | Presentación | Móvil, estados de error/vacío, impresión y cotejo fuente disponible | Sin bloqueos de uso; documentar diferencias sin afirmar 1:1 |

Compras todavía requiere variantes de nota sin enlace, otros motivos, otra tasa/moneda y lotes. SPOT/afectaciones especiales y reglas no observadas requieren casos del negocio; conservar el límite explícito y avanzar lo independiente. No diseñar una regla fiscal por intuición.

## Cómo continuar sin contaminar datos

```bash
cd "/path/to/botica-facturalaya-local"
npm run build          # Solo si cambió la aplicación desde el build disponible
npm run acceptance:ui  # URL y credencial efímeras en la salida
```

La instancia expira a los 60 minutos o con `Ctrl+C`, eliminando su base. El servidor normal usa `npm run dev` en `127.0.0.1:3000`; no sembrar allí fixtures. El proceso normal se encontró detenido al volver el 15/12 y se reinició por pedido del usuario; `/health`, login y API de sesión respondieron HTTP 200. No suponer que seguirá vivo entre ejecuciones: comprobar `/health`.

Al modificar dominio/seguridad, usar `npm test`; al modificar aplicación, ejecutar `npm run check`; para rutas/contratos HTTP, ejecutar `npm run test:http` contra un build actualizado. No repetir suites sin un cambio, fallo o preocupación nueva. Una corrección de UI requiere repetir el recorrido que la descubrió.

Guardar evidencias en `docs/verification/AAAA-MM-DD-ui/` y actualizar [PRUEBAS-FUNCIONALES.md](PRUEBAS-FUNCIONALES.md), [el informe](INFORME-AUDITORIA-COMPLETA-2026-12-13.md) y este archivo. Diferenciar preparación por API, acciones por UI, assertions de backend y cotejo fuente. No publicar contraseñas reales.

## Condición de cierre

Flujos locales anteriores completos, sin bloqueos reproducibles abiertos; stock, Caja y saldos reconciliados; roles verificados; respaldo restaurable; build aprobado y documentación coherente con evidencia. Integraciones excluidas mapeadas: cumplido. No declarar 1:1 sin cotejo de fuente, ni emisión fiscal/bancaria automática sin implementación y aceptación propia.
