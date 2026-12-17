# Continuidad del cierre local

Actualizado: 17 de diciembre de 2026, America/Lima.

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

El 16/12 no se pudo inspeccionar Caja por UI porque CUA estaba sin acceso; ese límite quedó resuelto el 17/12 en una instancia temporal. La búsqueda `B001-00000001` encontró dos ingresos Hotel por S/100; ambos enlazaron a Estadía #9 y el detalle volvió a cada movimiento. Se comprobó recibo `B001-00000001`, saldo cero y habitación en Limpieza. [Prueba y diagrama UI](PRUEBAS-FUNCIONALES.md#hotel--caja-búsqueda-y-navegación-bidireccional--17-de-diciembre). No usó el servidor ni la base operativa. Los filtros de dos reportes tienen cobertura HTTP; exportaciones y períodos siguen pendientes. Siguiente aceptación visual: Taller, impresión/variantes de Restaurante y Hotel, luego respaldo desde UI. El cierre global continúa abierto.

Restaurante básico ya completado por UI: configuración, mesa, pedido, etapas por plato, entrega, cobro S/59, comprobante, anulación, Caja +59/-59 y stock 2→1→2. Corregidos número diario del aviso, desborde de botones y enlace al comprobante. `npm run check` aprobado el 14/12. Impresión sigue pendiente por límite observado al inspeccionar el diálogo del navegador interno; no marcarla como aceptada.

Hotel básico también completado por UI: habitación, reserva S/100 con adelanto S/20, check-in, rechazo de salida con deuda, alta y cargo de servicio S/20, abonos S/40 y S/60, check-out, boleta S/120 con pagos originales, limpieza y liberación. [Evidencias y diagramas](PRUEBAS-FUNCIONALES.md#restaurante-y-hotel--aceptación-ui-del-14-de-diciembre).

**Punto exacto verificado:** el recorrido Hotel→Caja ahora comprobó búsqueda, suma, origen y enlaces en ambos sentidos desde controles visibles. Cuenta efímera `Aceptación UI`; habitación `UI-CONT-101`; estadía #9; abono de S/80 con referencia `CIERRE-CAJA-UI`; adelanto S/20; boleta `B001-00000001`; saldo cero. El movimiento #11 volvió a Hotel y el detalle expuso el enlace inverso a Caja. El servidor temporal se detuvo y eliminó al terminar; la instancia permanente del puerto 3000 quedó activa.

Después continuar Taller desde controles visibles:

1. Configurar serie/correlativo y registrar equipo con serie en entorno temporal.
2. Recibir orden, diagnóstico, presupuesto y aprobación.
3. Añadir repuesto con stock conocido; comprobar momento y cantidad del consumo.
4. Intentar entrega con deuda, registrar abonos y entregar.
5. Seguir recibo y Caja; comprobar importes, saldo y vínculos sin duplicar pagos.
6. Revisar historial técnico y reversos permitidos. Dejar variantes de garantía, citas y PIN identificadas con casos concretos.

La suite HTTP ya cubre casos básicos; no basta volver a ejecutarla para aceptar esta UI. No afirmar paridad externa donde la cuenta fuente no aportó casos.

## Cola de aceptación local

| Prioridad | Grupo | Pendiente concreto | Criterio de aceptación |
|---|---|---|---|
| 1 | Restaurante | Impresión y variantes de combo, Delivery, PIN y abonos; básico UI aprobado | Estados, suma, stock, Caja y reverso consistentes; controles operables |
| 2 | Hotel | Búsqueda y enlaces Caja↔Hotel aprobados por UI; falta stock de servicios, cancelaciones y variantes | No sale con deuda; cobros y recibo enlazados sin duplicación |
| 3 | Taller | Caso API cubre serie, diagnóstico, aprobación, repuesto, cobro, entrega y reverso parcial; falta UI y lotes/garantía/citas/PIN | Controles operables; permisos, consumo, trazabilidad y recibo coinciden |
| 4 | Permisos | Colaborador, solo lectura, sucursal/almacén ajenos y enlaces directos | UI y API coinciden; no exponen datos o acciones fuera del alcance |
| 5 | Importación y adjuntos | Compras UBL/Excel, catálogo CSV/XLSX, lotes, archivos inválidos | Vista previa fiel, rechazo sin mutaciones, confirmación única, archivo exportado legible |
| 6 | Respaldo desde UI | API ya recupera adjunto PDF de guía; falta descargar, previsualizar y restaurar el paquete desde UI con registros y adjuntos | Conteos, saldos, archivo y enlaces recuperados; cuentas/sesiones y secretos tratados como documenta la API |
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
