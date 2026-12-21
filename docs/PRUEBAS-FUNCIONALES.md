# Pruebas funcionales del clon local

Actualizado: 17 de diciembre de 2026, America/Lima. Las aceptaciones UI Hotel→Caja, Taller→Caja, Delivery→Caja/anulación y respaldo con adjunto se completaron el 17/12 en instancias temporales. Suites automáticas y regresiones de Taller, importación de catálogo, filtros de reportes y adjuntos/respaldo pasaron el 16/12; compra/nota/abono y exportación UI se completaron el 14/12. Entorno utilizado: macOS, Node.js 26.6.0 y Next.js 16.4.6. El proyecto declara Node.js 24 o posterior; este ciclo no ejecutó el contenedor Docker ni otra versión de Node.

## Ejecutar la verificación

Desde la carpeta del proyecto:

```bash
cd "/path/to/botica-facturalaya-local"
npm test
npm run check
npm run test:http
```

- `npm test`: 34 escenarios de dominio y seguridad en archivos SQLite temporales.
- `npm run check`: ESLint, tipos TypeScript y build de producción.
- `npm run test:http`: 12 recorridos contra la API HTTP del build. Requiere haber ejecutado `npm run build` o `npm run check` después de modificar la aplicación.

La suite HTTP copia `.next/standalone`, `.next/static` y `public` a un directorio temporal; arranca ese paquete con `node server.js`, en `127.0.0.1` y un puerto libre. Crea su propio SQLite con `BOTICA_DB_PATH`, no acepta una URL de destino y no usa el servidor habitual del puerto 3000. No copia archivos `.env*` ni `.data`, ni hereda tokens de proveedores. Crea contraseñas aleatorias desechables, y al finalizar detiene el proceso y elimina su directorio temporal. Ningún caso consulta proveedores externos.

El conjunto utiliza un circuito secuencial: los casos comparten únicamente esa base efímera. Ejecutar el archivo completo; un fallo temprano puede impedir pasos posteriores. Los errores HTTP esperados, como 401, 403, 409 y rechazo de sobrepago, forman parte de la verificación.

## Qué quedó comprobado

| Recorrido HTTP | Comprobaciones |
|---|---|
| Acceso | Base inicialmente vacía, creación única de administrador, cookie HttpOnly/SameSite, inicio fallido/correcto, cierre de sesión y rechazo anónimo. |
| Solicitudes e inventario | Rechazo de origen ajeno y `Sec-Fetch-Site: cross-site`, ausencia de cambios tras rechazo, alta de producto e historial de inventario accesible. |
| Importación de catálogo | Un lote con primera fila válida y una fila duplicada falla completo sin cambiar catálogo ni auditoría; un lote válido crea dos productos y dos entradas de historial. |
| Reportes multi-sucursal/almacén | Venta de una segunda sucursal y stock distribuido entre dos almacenes: consolidado suma ambos; filtro por almacén devuelve 3 vs. 2 unidades; almacén de otra sucursal devuelve 404; colaborador recibe 403 en reporte consolidado. |
| Adjuntos de guía y respaldo | Rechazo de PDF con firma incorrecta; descarga byte a byte del PDF válido; almacén ajeno 404 y colaborador 403; exportar, borrar y restaurar recupera el archivo original. |
| Compras y CxP | Compra por S/50, ingreso de 10 unidades, pago inicial S/2, saldo S/48, rechazo de S/48,01 sin cambiar datos ni auditoría, pago exacto y saldo cero. |
| Ventas y CxC | Venta de dos unidades por S/23,60, stock 10→8, pago inicial S/5, abono S/18,60, enlaces a Caja, rechazo de pago adicional, anulación y stock 8→10; segunda anulación rechazada. |
| Restaurante | Preparación→listo→entregado→cobro, comprobante enlazado y anulación que restaura stock. |
| Hotel | Habitación y estadía, check-in, rechazo de check-out con deuda, abono, recibo enlazado y habitación en limpieza. |
| Taller | Configuración, equipo, diagnóstico→aprobación→reparación, consumo diferido de repuestos, bloqueo de cambios después del consumo, deuda, cobro, entrega, anulación y devolución parcial de repuestos inspeccionados. Stock y recibo enlazado. |
| Colaborador | Ventas en solo lectura, costos ocultos, historial de inventario no expuesto en el estado, almacén ajeno rechazado, bloqueo de altas/ventas/exportación/usuarios y rechazo de rol falso enviado en el formulario. |
| Respaldo | Exportación sin hashes ni contraseña de prueba, vista previa, modificación posterior, restauración de catálogo, ventas y archivo adjunto, cuenta y sesión conservadas; exportación anónima rechazada. |

Código: [suite HTTP](../tests/http.test.mjs), [servidor aislado](../scripts/isolated-test-server.mjs), [suite backend](../tests/backend.test.ts).

## Levantar el entorno de aceptación UI

```bash
npm run build       # Si la aplicación cambió desde el último build
npm run acceptance:ui
```

El comando [ui-acceptance-server.mjs](../scripts/ui-acceptance-server.mjs) crea otra copia standalone desechable. Imprime URL, correo y contraseña aleatoria válidos únicamente en esa instancia. No acepta una URL o base de destino: siempre crea ambas desde cero. No importa `.env*`, `.data` ni tokens externos. `Ctrl+C` cierra el servidor y elimina los datos; también se cierra automáticamente después de 60 minutos.

Prepara por API un producto, un proveedor y dos compras USD 10 a tasa 3,7. Stock inicial de la prueba: 2; saldos PEN: 32,37 y 0,03. Esta preparación no cuenta como alta por interfaz. Las pruebas de abajo usan después controles visibles del navegador. No es una suite E2E automática ni un servidor permanente.

## Fallos reproducidos y corregidos en este ciclo

1. **Sobrepago en soles:** saldo S/8 aceptaba S/8,01. Caja recibía S/8 y el acumulado documental sumaba S/8,01. El servidor ahora rechaza ese exceso y deja intactos saldo, historial, Caja y auditoría. La tolerancia preexistente de un céntimo por conversión USD permanece; este cambio no redefine diferencias de cambio.
2. **Historiales y CxC devolvían 500:** las consultas de auditoría de inventario, ventas y compras pasaban el argumento de límite sin un `LIMIT ?` en SQL. Se añadió el límite solo cuando corresponde. Pruebas comprueban filtrado por almacén antes de limitar, límites 0/1 y respaldo sin truncar el historial.
3. **El paquete standalone no arrancaba:** el árbol local contenía `node_modules/node_modules`, ajeno al lockfile. La traza incluía 1.122 archivos bajo esa ruta duplicada y omitía el punto de entrada de Next en su ubicación esperada. Se apartó la copia anidada fuera del proyecto y se reconstruyó la caché de producción. La nueva traza tiene cero rutas duplicadas y el paquete arranca sin depender del `node_modules` del proyecto. No se cambió la versión de Next ni se añadió un parche de empaquetado. La suite HTTP detectará una regresión de arranque.
4. **Abono USD limitado por redondeo:** una compra USD 10 a 3,7 con USD 1,25 iniciales mostraba USD 8,75 pendientes, pero el formulario solo permitía 8,74. Pagar ese máximo podía dejar un saldo PEN 0,03 que la UI redondeaba a un máximo USD 0,00. `purchasePaymentMaxAmount` ahora ofrece el importe redondeado si el servidor puede aceptarlo con su tolerancia USD existente; en caso contrario conserva el límite inferior. La regresión backend falló antes con `8.74 !== 8.75` y luego pasó para `[8.75]` y `[8.74, 0.01]`, con rechazo de 8,76, saldo cero y Caja PEN 37 por compra. No se promete liquidar residuos imposibles para cualquier tasa extrema ni se implementan ajustes de cambio.
5. **Proveedor desaparecía del selector:** al elegirlo, la búsqueda se rellenaba con `RUC — nombre`, pero el filtro buscaba `RUC nombre`; la opción seleccionada quedaba fuera del `<select required>`. El navegador rechazaba guardar con «Selecciona un elemento de la lista». El filtro ahora conserva el registro seleccionado. Se verificó selección por lista para una factura y por RUC completo para su nota, ambas guardadas desde UI. `npm run check` pasó tras el cambio.
6. **Cierre del servidor de aceptación:** `Ctrl+C` desde npm podía terminar el proceso antes de borrar su carpeta temporal. Se mantienen manejadores de `SIGINT`, `SIGTERM` y `SIGHUP` durante la limpieza. Una segunda ejecución confirmó salida 0, puerto cerrado y carpeta eliminada. La carpeta de la prueba anterior se eliminó después de confirmar que su servidor estaba detenido. Esto no modificó `.data`.

Si vuelve a aparecer un error de dependencias al arrancar el build, detener los procesos de desarrollo, ejecutar `npm ci` desde la raíz y reconstruir. No copiar manualmente otro árbol `node_modules` dentro del existente. La base `.data` no forma parte de esa reparación.

## Recorrido comprobado desde la interfaz

Se abrió otro servidor standalone con una base vacía desechable. Se operaron los controles del navegador, sin sembrar datos por API en ese recorrido:

1. Crear administrador temporal y entrar al dashboard.
2. Crear `UI-001`, precio S/11,80, costo S/5, stock inicial 10.
3. En POS, vender dos unidades a crédito con S/5 iniciales y vencimiento al día siguiente.
4. Ver `NV01-00000001`: total S/23,60, IGV S/3,60 y saldo S/18,60.
5. Abrir CxC, registrar el abono restante y observar deuda total S/0 y ausencia de cuentas pendientes.
6. Abrir auditoría: emisión, pago inicial y abono aparecen con responsable y enlace al comprobante.
7. Seguir ese enlace, revisar recibo con pagado S/23,60 y saldo S/0.
8. Anular desde Comprobantes; el documento muestra «Anulado».
9. Volver a Inventario: stock final 10.

La captura de auditoría corresponde a datos ficticios de esta prueba:

![Historial de emisión, pago inicial y abono de prueba](verification/2026-12-13-ui/cobranza-auditoria.jpg)

La instancia temporal se detuvo y eliminó su base. La instalación habitual continúa en `http://127.0.0.1:3000`; `/health` respondió 200 después del recorrido.

```mermaid
flowchart LR
  A[Base temporal vacía] --> B[Administrador y producto]
  B --> C[Venta local S/23,60]
  C --> D[Pago inicial S/5]
  D --> E[CxC: abono S/18,60]
  E --> F[Saldo cero y auditoría]
  F --> G[Comprobante anulado]
  G --> H[Inventario: 10 unidades]
```

## Cobertura que todavía falta

La suite HTTP no conduce un navegador. El recorrido UI descrito fue una comprobación puntual, no una suite E2E reproducible en CI ni una certificación de las 58 pantallas.

- Variantes de compras: importación UBL/Excel, lotes, notas por otros motivos, notas sin enlace y moneda/tasa distinta de la compra. Los casos PEN con devolución y dos cierres USD indicados abajo ya están comprobados.
- Restaurante: Delivery con envío cobrado por el restaurante, canal Web, cobro en efectivo, anulación enlazada a Caja y reposición de stock aceptados por UI. En una segunda base temporal también se recorrió el seguimiento completo Preparando→Listo→En camino→Entregado. Faltan combos, PIN, abonos y aceptación de documentos impresos. El avance básico de mesa/cocina también está verificado abajo.
- Hotel con cancelaciones, salida tardía y distintas tarifas; navegación/búsqueda de Caja por boleta aceptada para el caso básico del 17/12.
- Taller: el caso básico UI→Caja (consumo, bloqueo por saldo, abonos, recibo y enlaces de origen) y la regresión HTTP de reverso parcial están aceptados; siguen pendientes lotes FEFO en devolución visual, garantías, citas, PIN y seguimiento público.
- Importaciones, adjuntos, exportaciones, impresión, reportes con filtros y tamaños móviles.
- Aceptación de cada rol, sucursal y almacén en las pantallas correspondientes.
- Cotejo visual y de reglas contra evidencia autorizada del sistema fuente. SUNAT/SIRE, WhatsApp y bancos/billeteras externas quedan [solo mapeados](MAPA-INTEGRACIONES-EXCLUIDAS.md), excluidos del cierre local por instrucción del usuario.

No se enviaron comprobantes a SUNAT, mensajes, transferencias ni operaciones al sistema de referencia.

## Recorridos adicionales de compras

### Liquidación USD — 13 de diciembre

Preparación por API en base aislada: dos compras USD 10, tasa 3,7 y pago inicial USD 1,25. En la segunda se preparó además un abono USD 8,74. Después se operó CxP desde el navegador:

| Compra | Saldo PEN antes | Abono ofrecido y registrado desde UI | Resultado |
|---|---:|---:|---|
| F001-USD-01 | 32,37 | USD 8,75 | USD 10 pagados; saldo PEN 0 |
| F001-USD-02 | 0,03 | USD 0,01 | USD 10 pagados; saldo PEN 0 |

El filtro «Pendientes de Pago» quedó vacío; «Saldadas» mostró ambas compras. Evidencia:

![Saldo residual USD abonable](verification/2026-12-13-ui/usd-residuo-abonable.jpg)

![Ambas compras USD saldadas](verification/2026-12-13-ui/usd-compras-saldadas.jpg)

### Compra PEN, devolución y saldo — 14 de diciembre

Con el producto/proveedor preparados por `acceptance:ui`, se completó en navegador:

1. Seleccionar proveedor de la lista, crear `F001-UI-PEN`, dos unidades a S/20, crédito y S/10 iniciales.
2. Guardar borrador. La opción del proveedor permanece seleccionada y el navegador admite el envío.
3. Recibir compra. Inventario muestra stock 4, desde 2 iniciales, y costo promedio S/28,50.
4. Crear `FC01-UI-DEV` seleccionando proveedor mediante su RUC completo. Enlazar a `F001-UI-PEN`, motivo «Devolución por ítem», copiar líneas y reducir cantidad a una unidad.
5. Aplicar nota de S/20. Saldo de la factura pasa de S/30 a S/10.
6. Registrar el abono S/10. Detalle de compra muestra total S/40, pagado S/20, nota asociada −S/20 y saldo cero.
7. Abrir el enlace del abono a Caja: egreso S/10 con referencia `PRUEBA-UI-SALDO` y enlace de vuelta a la compra. Una comprobación posterior por API confirmó dos egresos vinculados, suma S/20, y la misma nota asociada.
8. Inventario muestra stock final 3. Kardex muestra una salida por devolución con saldo 3 y costo promedio S/28,50. El efecto de la nota en la deuda es S/20; el costo de salida de inventario utiliza el promedio vigente, no el precio documental de la nota.
9. Descargar Excel del Kardex. Lectura del archivo confirmó una fila: salida 1, saldo 3, valor S/28,50 y motivo `Devolución FC01-UI-DEV · nota de crédito`.

```mermaid
flowchart LR
  A[Stock inicial 2] --> B[Compra: 2 unidades por S/40]
  B --> C[Borrador]
  C --> D[Recibir: stock 4 y pago S/10]
  D --> E[Nota por una unidad: S/20]
  E --> F[Stock 3 y deuda S/10]
  F --> G[Abono S/10]
  G --> H[Saldo cero, Caja S/20 y Excel del Kardex]
```

![Compra con nota, pagos y saldo cero](verification/2026-12-14-ui/compra-nota-saldo-cero.jpg)

![Kardex de devolución](verification/2026-12-14-ui/devolucion-kardex.jpg)

Archivo comprobado: [Excel de salida por devolución](verification/2026-12-14-ui/devolucion-movimientos.xlsx). Captura adicional: [stock final](verification/2026-12-14-ui/compra-devolucion-stock.jpg). El [bloqueo anterior](verification/2026-12-13-ui/compra-proveedor-seleccion-bloqueada.jpg) quedó documentado antes de corregirlo.

La instancia de compra se detuvo y se eliminó su base de prueba. Estos resultados aceptan los casos descritos, no todos los motivos de notas ni todos los escenarios contables. Próximos casos priorizados en [CONTINUIDAD.md](CONTINUIDAD.md).


## Restaurante y Hotel — aceptación UI del 14 de diciembre

Se usó otro `acceptance:ui` con producto/proveedor/compras preparados por API. Configuración de Restaurante, mesa, pedido, habitación, reserva, servicio adicional y pagos se operaron con controles visibles. La instancia temporal expiró y su carpeta fue eliminada; no se modificó la base operativa. Registro documental actualizado el 15/12.

### Restaurante: pedido, cobro y reverso

1. Configurar cobro al entregar, estación `Cocina UI` y etapa «Preparando» encendida.
2. Crear `Mesa UI 1` en `Salón UI`, abrir su POS y enviar un producto de S/59 para dos comensales.
3. Aviso, detalle, listado y comprobante identifican el mismo pedido diario #1; la URL conserva el ID interno 10.
4. Iniciar plato → marcar listo → entregar. Cobro no disponible antes de entregar.
5. Confirmar cobro una vez. El botón desaparece y aparece el enlace **Ver comprobante**.
6. Seguir enlace: `NV01-00000001`, total/pagado S/59, saldo cero, un pago en efectivo. Inventario baja 2→1.
7. Volver al pedido y confirmar anulación. Desaparecen cobro/anulación; el comprobante queda anulado.
8. Caja filtrada por `NV01-00000001`: ingreso S/59 y egreso por anulación S/59, ambos con vínculo al documento. Inventario vuelve a 2.

Correcciones de UI comprobadas con `npm run check` y este recorrido: aviso del POS usa la numeración diaria, pie del diálogo permite varias filas de botones y pedido cobrado/anulado ofrece enlace directo al comprobante. No se cambiaron reglas contables. No se intentó una segunda anulación por API en esta instancia; desde UI ya no se ofrece esa acción.

![Acciones de pedido dentro del diálogo](verification/2026-12-14-ui/restaurante-acciones-cobro.jpg)

![Ingreso y devolución del pedido](verification/2026-12-14-ui/restaurante-caja-reverso.jpg)

```mermaid
flowchart LR
  A[Mesa y pedido S/59] --> B[En espera]
  B --> C[Preparando]
  C --> D[Listo]
  D --> E[Entregado]
  E --> F[Cobro: documento y Caja +59]
  F --> G[Stock 2 a 1]
  G --> H[Anulación desde Pedidos]
  H --> I[Documento anulado y Caja -59]
  I --> J[Stock vuelve a 2]
```

**Impresión pendiente:** en una instancia anterior del 14/12, «Imprimir precuenta» invocó `window.print`; el navegador interno quedó sin permitir inspeccionar el diálogo. En el caso Delivery del 17/12, «Imprimir pedido» permaneció visible, pero el clic no produjo una salida o vista de impresión verificable; no se atribuye el límite a un defecto sin evidencia adicional. No se acepta impresión. El flujo de estados Delivery se aceptó el 17/12 y se documenta al final.

### Brecha de almacén en abonos de Hotel y Taller — 16 de diciembre

La suite HTTP ampliada reveló que los abonos originados en Hotel/Taller creaban movimientos de Caja sin `warehouseId`, aunque la estadía/orden pertenece al almacén activo. La API de Caja tampoco exponía el almacén del propio movimiento si faltaba en el registro de origen. Ahora cada abono resuelve y conserva el almacén de la operación; Caja informa el contexto disponible del origen o del movimiento.

La suite aislada primero falló con `undefined !== '1'` en la comprobación de almacén. Tras compilar el cambio, `npm run check` aprobó lint, TypeScript y build; el recorrido Hotel/Taller pasó junto con los otros casos. La suite HTTP vigente pasó 12/12 el 16/12. Hotel comprueba tres pagos S/20 + S/40 + S/60, total/cobro S/120, número de boleta en cada origen de Caja, disponibilidad del vínculo, almacén `1` y stock de servicio sin consumo. Taller comprueba que su abono enlaza el número del comprobante. Todo corre en SQLite desechable.

```mermaid
flowchart LR
  A[Abono Hotel o Taller] --> B[Resolver sucursal y almacén de origen]
  B --> C[Guardar movimiento de Caja con almacén]
  C --> D[Construir origen con referencia del comprobante]
  D --> E[Consulta consolidada por período]
```

### Taller: consumo diferido y devolución parcial — 16 de diciembre

Se amplió el recorrido HTTP aislado de Taller para cubrir un repuesto real de inventario. El servidor desechable comenzó con tres unidades de un producto a S/30 y costo S/7; el presupuesto registró dos unidades más S/50 de mano de obra, total S/110. La configuración fijó consumo «Al iniciar reparación»: stock permaneció en 3 al recibir/aprobar y bajó a 1 al entrar a reparación, con asignaciones de costo/lote conservadas. Intentar cambiar la cantidad después del consumo devolvió 409 y dejó el estado íntegro. Sin pago, la entrega fue rechazada. El cobro total creó un recibo local enlazado; al anular, se devolvió e inspeccionó una unidad y el stock quedó en 2. Una segunda anulación fue rechazada sin volver a reponer stock.

Acciones cubiertas por HTTP/API en SQLite temporal; esta verificación no recorrió los formularios de Taller con navegador. `npm test` pasó 34/34; `npm run check` pasó lint, TypeScript y build; `npm run test:http` pasó 12/12 con este caso extendido y las regresiones de reportes, adjuntos e importación atómica.

```mermaid
flowchart LR
  A[Stock 3] --> B[Orden: 2 repuestos + S/50 mano de obra]
  B --> C[Diagnóstico y aprobación: stock 3]
  C --> D[Iniciar reparación: stock 1 y asignación guardada]
  D --> E{¿Cambiar repuestos?}
  E -->|Sí| F[409, sin mutación]
  E -->|No| G[Pago S/110 y recibo local]
  G --> H[Anular; revisar devolución física de 1]
  H --> I[Stock 2; segunda anulación rechazada]
```

### Catálogo: importación atómica por HTTP — 16 de diciembre

Se intentó importar dos filas: la primera era nueva y la segunda repetía el código `HTTP-001`. El servidor devolvió 409 y la comparación de estado y auditoría confirmó que tampoco quedó guardada la primera fila. Un segundo lote válido creó dos productos con stock inicial cero y dos entradas de historial. Es una verificación de transacción del endpoint de acciones; no cubre lectura de archivos CSV/XLSX, vista previa, asignación de categorías ni interacción del formulario UI.

```mermaid
flowchart LR
  A[Lote: fila nueva + código duplicado] --> B{Validación del servidor}
  B -->|Inválido| C[409 y rollback de catálogo/auditoría]
  C --> D[Lote válido de 2 productos]
  D --> E[2 productos y 2 entradas de historial]
```

### Reportes: filtros de sucursal y almacén — 16 de diciembre

Se creó una sucursal secundaria con su almacén principal; un producto inició con stock 4 allí, recibió dos unidades en un segundo almacén y vendió una desde el principal. `sales-detail` filtrado por la segunda sucursal devuelve solo su venta; el principal no la incluye. `permanent-inventory` suma 5 al mostrar todos los almacenes, y devuelve 3 y 2 al escoger uno u otro, con movimientos limitados al almacén seleccionado. Pedir un almacén de esa sucursal junto con la sucursal principal devuelve 404. Un colaborador no administrador recibe 403 al pedir el consolidado.

El recorrido cubre la API del informe y el límite por rol en SQLite temporal; no recorre controles UI, exportaciones XLSX/CSV, rango de fechas ni formato de totales. El servidor local de navegador no estuvo accesible por CUA durante esta ejecución.

```mermaid
flowchart LR
  A[Sucursal secundaria: almacén principal 4] --> B[Segundo almacén: ingreso 2]
  A --> C[Venta de 1 unidad]
  C --> D[Reporte sucursal: solo su venta]
  B --> E[Consolidado: stock 5]
  D --> F[Filtro principal: stock 3]
  E --> G[Filtro secundario: stock 2]
  G --> H[Almacén ajeno: 404; colaborador: 403]
```

### Adjuntos de guías: permisos, integridad y restauración — 16 de diciembre

En una guía de borrador de la base temporal se rechazó un archivo `.pdf` cuyo contenido no tenía firma PDF y la lista permaneció vacía. Luego se subió un PDF de prueba y la descarga devolvió exactamente los mismos bytes y el nombre indicado. Consultar con otro almacén recibió 404; un colaborador sin permiso de Guías recibió 403. El flujo de respaldo exportó el archivo en Base64; tras borrarlo, una vista previa y restauración recuperaron el adjunto y su contenido original, sin reemplazar la cuenta ni la sesión local.

La verificación cubre HTTP y almacenamiento/restauración en SQLite efímero; no prueba la interfaz de archivo, límite de 8 MB, adjuntos de productos/QR ni vista previa en navegador.

```mermaid
flowchart LR
  A[Guía borrador] --> B[Rechazar firma falsa]
  B --> C[Subir PDF válido]
  C --> D[Validar almacén y permiso]
  D --> E[Descargar bytes iguales]
  E --> F[Exportar respaldo y borrar adjunto]
  F --> G[Previsualizar y restaurar]
  G --> H[Adjunto y sesión conservados]
```

### Hotel: reserva, servicio, abonos y salida

1. Crear habitación `UI-101`, tipo manual `Simple UI`, tarifa S/100 y capacidad 2.
2. Reservar una noche (14→15/12), huésped ficticio y adelanto S/20. Confirmar check-in: habitación ocupada, saldo S/80.
3. Intentar check-out con deuda: muestra «Registra el pago total antes del check-out.» y conserva la estadía abierta.
4. Crear desde Inventario `UI-HOTEL-SERV`, nombre `Lavandería UI`, unidad Servicio, precio S/20 y stock 0.
5. Añadir servicio a la estadía, guardar y volver a abrir: total S/120, saldo S/100.
6. Registrar abonos S/40 y S/60 con referencias distintas. Total abonado S/120; desaparece el formulario de cobro al liquidar.
7. Confirmar check-out: estadías abiertas 0 y habitación en Limpieza. Pulsar «Limpieza terminada»: habitación Libre.
8. Historial muestra estadía Finalizada, total S/120, saldo cero y vínculo a `B001-00000001`.
9. Recibo incluye hospedaje S/100 + lavandería S/20 y los tres pagos originales S/20, S/40 y S/60; pagado S/120, saldo cero.
10. Resumen de Caja muestra cuatro ingresos que suman S/179: incluye S/59 del pedido anterior y S/120 de Hotel. El 16/12 la consulta por `B001-00000001` no devolvió filas en el recorrido manual y quedó pendiente verificar. El seguimiento visual del 17/12 en una base distinta sí encontró los movimientos, comprobó el origen y recorrió los enlaces en ambos sentidos (detalle siguiente).

![Salida rechazada con deuda](verification/2026-12-14-ui/hotel-salida-con-deuda.jpg)

![Recibo del hotel con pagos originales](verification/2026-12-14-ui/hotel-recibo-abonos.jpg)

```mermaid
flowchart TD
  A[Reserva S/100 y adelanto S/20] --> B[Check-in: ocupada]
  B --> C{Saldo cancelado?}
  C -->|No| D[Check-out rechazado]
  D --> E[Servicio S/20: total S/120]
  E --> F[Abonos S/40 y S/60]
  F --> C
  C -->|Sí| G[Check-out y boleta local]
  G --> H[Habitación en limpieza]
  H --> I[Limpieza terminada: libre]
```

Quedan por verificar ausencia de movimientos de stock por servicios, cancelaciones, tarifas alternativas, salida tardía, configuración/plano, turnos y permisos. Este circuito acepta el caso básico, no todo Hotel ni equivalencia 1:1.

### Hotel → Caja: búsqueda y navegación bidireccional — 17 de diciembre

Aceptación visual en `npm run acceptance:ui`, cuya base SQLite, cuenta y catálogo son desechables. Desde la recepción se creó la habitación `UI-CONT-101` a S/100, una reserva con adelanto S/20, check-in y un abono de S/80 por tarjeta con referencia `CIERRE-CAJA-UI`. El check-out cerró la estadía y creó la boleta local `B001-00000001`; saldo final S/0 y habitación en Limpieza. El producto de prueba y dos compras USD los preparó el script, pero no participaron en este caso Hotel.

En Caja, la búsqueda `B001-00000001` conservó dos ingresos vinculados y S/100 total: S/20 efectivo + S/80 tarjeta. En la tabla «Ingresos y egresos» ambos mostraron origen `Estadía #9 · B001-00000001`. Abrir el origen mostró estadía Finalizada, huésped, fechas, boleta, total/pagado S/100, saldo cero e historial de pagos; el enlace «Ver en Caja» del abono S/80 volvió al movimiento 11 con su fecha, importe, medio y referencia exactos. No hubo cargos por servicio ni movimientos de stock en este recorrido.

La prueba cubre la búsqueda y los enlaces de Hotel/Caja en navegador con datos efímeros; no equivale a cotejo con la pantalla fuente ni acepta cancelaciones u otras variantes. Se cerró el servidor temporal con `Ctrl+C`; la instancia principal continúa aparte.

```mermaid
flowchart LR
  A[Reserva: adelanto S/20] --> B[Check-in]
  B --> C[Abono S/80 por tarjeta]
  C --> D[Check-out: boleta B001-00000001, saldo 0]
  D --> E[Buscar boleta en Caja]
  E --> F[2 ingresos: S/20 + S/80]
  F --> G[Origen: Estadía #9]
  G --> H[Ver en Caja: movimiento #11]
```

### Taller → Caja: entrega y saldo — 17 de diciembre

Aceptación visual con `npm run acceptance:ui` en SQLite temporal. No se consultó ni modificó la base de operación ni Facturalaya. En Configuración de Taller se guardaron serie `OS01`, correlativo inicial 1, consumo de repuestos «Al iniciar reparación» y WhatsApp apagado. Se registró el equipo `UI-WORK-SN-0001`, cliente temporal y la orden `OS01-000001`: problema «No enciende», diagnóstico «Conector de energía dañado», mano de obra S/10 y un repuesto a S/59.

Desde los controles del tablero la orden pasó por Diagnóstico, Repuestos, Aprobación, Reparación y Control. Al iniciar reparación el stock del producto de prueba bajó de 2 a 1. La entrega con saldo S/69 fue rechazada y la orden permaneció en Control. Luego se registraron S/30 por transferencia (`TALLER-UI-30`) y S/39 por tarjeta (`TALLER-UI-39`); el detalle mostró saldo cero y ambos pagos en su historial. La entrega se completó y generó la nota de venta local `NV01-00000001` sin un cobro adicional.

En Caja → Ingresos y egresos se vieron dos movimientos de Taller, S/30 y S/39, con referencias y enlaces `Taller OS01-000001 · NV01-00000001`; los importes coinciden con la nota y los métodos de pago. Dashboard mostró total S/69 y saldo S/0. No se activó WhatsApp, no se imprimió desde el diálogo del navegador y no se inspeccionó devolución por lote, garantía, citas o PIN. Este caso acepta el flujo visual básico y los vínculos Taller/Caja, no las variantes pendientes ni paridad 1:1. Al cerrar, el puerto temporal 59584 quedó cerrado y su directorio SQLite se eliminó; el servidor habitual en 3000 respondió `/health` con HTTP 200.

```mermaid
flowchart LR
  A[Configurar serie OS01 y consumo al iniciar] --> B[Registrar equipo UI-WORK-SN-0001]
  B --> C[Recibir orden OS01-000001: labor S/10 + repuesto S/59]
  C --> D[Diagnóstico → Repuestos → Aprobación]
  D --> E[Iniciar reparación: stock 2→1]
  E --> F[Control / listo para entregar]
  F --> G{Saldo cero?}
  G -->|No: bloquear entrega, saldo S/69| H[Abono transferencia S/30]
  H --> I[Abono tarjeta S/39]
  I --> J{Saldo cero?}
  J -->|Sí| K[Entregar y generar NV01-00000001]
  K --> L[Caja: 2 ingresos S/30 + S/39]
  L --> M[Enlaces de Caja vuelven a OS01-000001]
```

### Respaldo y restauración desde Administración — 17 de diciembre

Aceptación UI con el servidor `npm run acceptance:ui` y SQLite temporal. En Administración descargué el JSON v2 (9.009 bytes), con vista previa de 1 producto, 2 movimientos, 7 registros de módulos, 0 ventas y 0 adjuntos. Para probar el regreso al estado capturado sin borrar el entorno, cambié el nombre comercial de `Mi Botica` a `BASE POST BACKUP TEST` y guardé el cambio.

Seleccioné el archivo desde el control de Restaurar respaldo, confirmé las cantidades de la vista previa y escribí `RESTAURAR`. La interfaz anunció la restauración y la copia privada previa `restore-backups/before-restore-…json`. Después de recargar, el nombre volvió a `Mi Botica`; Inventario volvió a mostrar `Producto compras UI` con stock 2 y la sesión `Aceptación UI` siguió activa. Esto comprueba restauración de configuración, producto, stock y acceso administrativo en este caso básico. Ese JSON no tenía adjuntos; la cobertura visual con uno se documenta en la subsección siguiente, además de la restauración HTTP byte a byte ya comprobada.

Se cerró el servidor temporal en el puerto 61633, se eliminó su directorio SQLite y se quitó el JSON descargado de `Downloads`. El servidor habitual en 3000 permaneció aparte y `/health` respondió `{"status":"ok"}`. Este primer caso no incluía adjuntos; la prueba UI con un adjunto se documenta a continuación.

```mermaid
flowchart LR
  A[Base temporal: producto stock 2] --> B[Descargar respaldo JSON v2]
  B --> C[Cambiar nombre comercial y guardar]
  C --> D[Elegir respaldo y revisar conteos]
  D --> E[Escribir RESTAURAR y reemplazar datos operativos]
  E --> F[Guardar copia privada previa junto a SQLite]
  E --> G[Recargar: nombre Mi Botica y producto stock 2]
  G --> H[Sesión de administrador continúa activa]
  I[Adjuntos: 0 en este archivo] -.-> J[Prueba UI complementaria con adjunto]
```

### Respaldo UI con adjunto de guía — 17 de diciembre

En otra instalación temporal se creó `GRL-00000001` como borrador local, sin productos y sin preparar traslado. Se adjuntó el PDF sintético `botica-backup-attachment-test.pdf` (602 bytes). Desde Administración se exportó el JSON v2 de 10.931 bytes; la vista previa informó 1 producto, 2 movimientos, 8 registros de módulos y 1 adjunto. Se retiró el archivo desde Editar guía y se guardó el borrador. Después se cargó el respaldo desde la misma interfaz, se revisaron los conteos y se confirmó `RESTAURAR`.

Tras la recarga, `GRL-00000001` volvió a mostrar el enlace del documento. Se descargó el archivo desde el detalle y su SHA-256 (`fc622aa1cc1a787faba9c1180d8a40569df6040d8590ae8aa4f7e672eb9b6c08`) coincidió con el PDF original. La sesión local `Aceptación UI` siguió activa y el borrador no movió stock. La UI informó que guardó una copia privada antes de restaurar. Se cerró el servidor de prueba en el puerto 61763, desapareció su directorio temporal, el puerto quedó sin listener y `/health` del servidor habitual en 3000 respondió HTTP 200.

```mermaid
flowchart LR
  A[Crear guía local en borrador] --> B[Adjuntar PDF sintético de 602 bytes]
  B --> C[Exportar JSON v2: 1 adjunto]
  C --> D[Retirar PDF desde Editar guía y guardar]
  D --> E[Elegir respaldo y revisar conteos]
  E --> F[Confirmar RESTAURAR]
  F --> G[UI guarda copia privada previa]
  F --> H[Recargar: guía y enlace PDF reaparecen]
  H --> I[Descargar PDF restaurado]
  I --> J[SHA-256 coincide con el original]
  K[Guía sigue en borrador] --> L[No se prepara traslado ni cambia stock]
```

### Restaurante Delivery: cobro, anulación, Caja y Kardex — 17 de diciembre

En una instancia `npm run acceptance:ui` con SQLite temporal se activó Delivery, seguimiento, cobro del envío por el restaurante y canales locales; la pantalla confirmó que la configuración quedó guardada. Se generó un pedido a nombre de `Cliente UI temporal Delivery`, canal `Web de la tienda`, con una unidad de `Producto compras UI` (S/59) y S/5 de envío. El total fue S/64, cobrado en efectivo al pedir. El detalle mostró el pedido #1 en Preparando, dirección, canal, responsable del envío y enlace a `NV01-00000001`; el comprobante separó producto S/59 y envío S/5, registró pagado S/64 y saldo cero.

La venta bajó stock de 2 a 1. En Caja se vio un ingreso S/64 por `Cobro al emitir · venta NV01-00000001`, enlazado al comprobante. Al anular el pedido, la UI mostró estado Cancelada y confirmó que comprobante, inventario y Caja quedaron coordinados. El documento pasó a Anulado; Caja añadió egreso de devolución S/64, enlazado a `Anulación NV01-00000001`. En Kardex se observaron la salida de venta de 1 unidad (saldo 1) y el ingreso por anulación de 1 (saldo 2). El resumen de comprobantes anulados quedó en S/0.

En una segunda instancia `npm run acceptance:ui`, con otra SQLite temporal, se verificó el avance de un pedido Delivery cobrado localmente por S/59: Preparando→Listo mediante «Marcar listo»→Para entregar→En camino mediante «Enviar con repartidor»→Entregado mediante «Cerrar entrega». Los contadores de «En camino» bajaron de 1 a 0 y el pedido apareció en «Hoy 1» con estado Entregado. El detalle conservó dirección, canal Directo, total S/59 y vínculo a comprobante local #1. Se cerró la instancia del puerto 64027, se eliminó su carpeta y la instalación habitual respondió HTTP 200 en `/health`; no se tocó `.data`.

En esa segunda instancia se inspeccionó «Imprimir pedido»: el control apareció en el detalle, pero el clic no produjo una vista ni artefacto de impresión verificable. La aceptación de impresión (pedido, comanda por estación y precuenta) sigue pendiente, igual que el cotejo 1:1.

Se cerró el servidor temporal del puerto 63784, se eliminó su carpeta y se verificó que no quedara listener; `/health` del servidor habitual en 3000 respondió 200. No se tocó la base `.data`.

```mermaid
flowchart LR
  A[Activar Delivery y canales locales] --> B[Pedido web: producto S/59 + envío S/5]
  B --> C[Cobrar S/64 en efectivo]
  C --> D[Comprobante NV01-00000001 y pedido Preparando]
  C --> E[Stock 2 → 1]
  C --> F[Caja: ingreso enlazado S/64]
  D --> G[Anular pedido completo]
  G --> H[Comprobante Anulado]
  G --> I[Stock 1 → 2 en Kardex]
  G --> J[Caja: egreso de devolución S/64 enlazado]
  D --> K[Seguimiento: Preparando → Listo → En camino → Entregado]
  K -.-> L[Estados aceptados en segunda SQLite temporal]
  M[Impresión de pedido, comanda y precuenta] -.-> N[Pendiente de aceptación]
```

### Vistas previas de Restaurante — 21 de diciembre

Se cambió la impresión para abrir primero una vista previa visible. Pedido, comandas por estación y precuenta tienen contenido propio; «Imprimir / guardar PDF» abre el diálogo del navegador desde un clic explícito. Cerrar la vista previa no modifica el pedido.

En `npm run acceptance:ui`, con SQLite desechable, se creó por POS un pedido de un producto por S/59. La UI mostró la vista Pedido con número, estado, línea y total; Comandas mostró «SIN ESTACIÓN» y la línea; Precuenta mostró la línea, total S/59 y aviso informativo. Se cerró el servidor temporal y se eliminó su carpeta. `npm run check` aprobó lint, TypeScript y build. No se verificó la salida del diálogo nativo, el PDF generado ni una impresora física.

```mermaid
flowchart LR
  A[Pedido local] --> B{Elegir vista previa}
  B --> C[Pedido: líneas y total]
  B --> D[Comandas: agrupar por estación]
  B --> E[Precuenta: líneas y saldo disponible]
  C --> F[Imprimir o guardar PDF]
  D --> F
  E --> F
  F -.-> G[Salida nativa y paginación por verificar]
```
