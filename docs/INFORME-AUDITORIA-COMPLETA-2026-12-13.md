# Informe completo de auditoría — FacturalaYa local

**Fecha inicial:** 13 de diciembre de 2026. **Actualizado:** 17 de diciembre de 2026 (America/Lima).
**Alcance:** revisión del clon local, su código, pruebas, módulos, ejecución e integraciones. No se usaron credenciales ni se escribieron datos en la cuenta remota de FacturalaYa. Las operaciones de prueba se realizaron en bases desechables; no se enviaron mutaciones a la instalación habitual.

**Cambio de alcance autorizado:** SUNAT/SIRE, WhatsApp y bancos/billeteras externas quedan solo documentados, sin implementarlos ni activarlos y sin solicitar credenciales. No bloquean el cierre local. El [mapa de integraciones excluidas](MAPA-INTEGRACIONES-EXCLUIDAS.md) identifica código, datos y conexiones futuras. La tarea de cada 5 horas ya conserva esta instrucción.

## Dictamen

La copia **funciona como sistema local**: compila, levanta, conserva datos en SQLite y la última ejecución automatizada aprobó 34 escenarios backend más 12 recorridos HTTP contra un paquete de producción aislado. Se completaron recorridos UI de producto→venta→cobranza→anulación→stock, abonos USD, compra PEN→recepción→devolución parcial→abono→Caja/Kardex, Restaurante básico con cobro/reverso, Delivery con cobro/anulación y restablecimiento de stock, Hotel básico con servicio/abonos/salida/limpieza y enlaces Hotel→Caja/Taller→Caja. En Taller se verificaron stock 2→1 al reparar, rechazo de entrega con deuda, abonos S/30 + S/39, saldo cero y nota NV01-00000001 enlazada a ambos ingresos de Caja. Delivery comprobó nota local S/64, ingreso y devolución enlazados en Caja, y stock 2→1→2 en Kardex. La UI también exportó y restauró un JSON con un adjunto de guía: se retiró el PDF, la restauración devolvió el enlace y el SHA-256 del archivo descargado coincidió con el original; configuración/stock y sesión se comprobaron en el caso básico anterior. Tiene 58 módulos definidos en el catálogo de navegación, más pantallas centrales y 28 handlers API.

**No se puede certificar que sea 1:1 ni que todos los recorridos completos estén aceptados.** Las suites automatizadas ejercitan dominio y API; todavía no existe suite de navegador/E2E. Los recorridos UI verificados no cubren todas las pantallas. Tampoco se cotejaron visualmente los 58 módulos y sus estados con la fuente en este ciclo. En el cotejo disponible de Taller, la referencia presenta configuración de serie en un modal central y la copia usa un aviso en el tablero: el requisito coincide, la presentación difiere.

La copia tampoco es un emisor fiscal: comprobantes, guías, resúmenes y vistas SIRE son locales. SUNAT/SIRE, WhatsApp/Meta, bancos y avisos externos de billeteras están excluidos por instrucción del usuario. Push e IA tampoco están conectados; las alternativas manuales siguen disponibles.

## Evidencia de esta revisión

**21/12:** se corrigió el flujo de impresión de Restaurante: cada documento abre una vista previa y requiere un clic explícito para imprimir. En SQLite temporal se comprobaron pedido, comanda y precuenta de S/59 por UI. `npm run check` aprobó. La salida nativa, PDF y paginación siguen pendientes. [Prueba y diagrama](PRUEBAS-FUNCIONALES.md#vistas-previas-de-restaurante--21-de-diciembre).

| Comprobación | Resultado | Qué demuestra |
|---|---|---|
| `npm test` | 34 aprobados, 0 fallidos; repetido el 16/12 | Incluye ventas por sucursal, aislamiento de resúmenes, sobrepago PEN, límites de auditoría y cierre USD tras abonos parciales. Reglas backend en bases temporales. |
| `npm run check` | Aprobado | ESLint, TypeScript y build de producción completaron. Build usa Next.js 16.4.6. |
| `npm run test:http` | 12 aprobados, 0 fallidos; repetido el 16/12 | Paquete standalone arrancado fuera del proyecto; incluye acceso, importación atómica, reportes, adjuntos/restauración, compras, ventas, Restaurante, Hotel, Taller, permisos y respaldo. SQLite desechable. |
| Recorrido UI aislado | Alta de producto, venta, cobranza, auditoría, anulación y stock final correctos | Venta S/23,60, pago inicial S/5, abono S/18,60, saldo cero, documento anulado y stock final 10. No es aceptación completa de UI. |
| Abonos USD por UI, 13/12 | Dos compras de USD 10 saldadas, T.C. 3,7 | Una aceptó USD 8,75 después de USD 1,25 iniciales; otra aceptó USD 0,01 después de USD 1,25 + 8,74. Ambas quedaron con USD 10 pagados y saldo PEN cero. Preparación inicial por API en base temporal. |
| Compra y nota por UI, 14/12 | Registro, recepción, devolución parcial y abono correctos | Compra S/40, pago inicial S/10, nota vinculada de S/20, abono S/10, saldo cero. Stock 2→4→3; dos egresos de Caja suman S/20. Proveedor/producto preparados por API; compra, nota y abono operados en UI. |
| Caja Hotel/Taller, 16/12 | Almacén y comprobante de origen preservados en movimientos de abono | Suite HTTP falló primero con `undefined !== '1'`; corregido almacén del movimiento y la respuesta consolidada. `npm run check` aprobado; la suite HTTP vigente aprobó 12/12. Hotel prueba tres pagos S/120, referencia de boleta, almacén y servicio sin consumo. Taller comprueba enlace al comprobante. En la ejecución del 16/12, Caja UI seguía pendiente; se aceptó Hotel→Caja el 17/12 en fila siguiente. |
| Hotel → Caja UI, 17/12 | La boleta `B001-00000001` encuentra 2 ingresos (S/20 + S/80); ambos enlazan a Estadía #9. El detalle muestra saldo cero y devuelve al movimiento #11 con importe, medio y referencia | Caso visual en `npm run acceptance:ui`: habitación, reserva, adelanto, check-in, abono tarjeta y check-out se hicieron en SQLite temporal. El servidor de aceptación se cerró y eliminó. No usa la base local principal ni la cuenta web remota. [Flujo y diagrama](PRUEBAS-FUNCIONALES.md#hotel--caja-búsqueda-y-navegación-bidireccional--17-de-diciembre). |
| Taller → Caja UI, 17/12 | Orden OS01-000001; stock 2→1 al iniciar reparación; entrega con saldo S/69 rechazada; S/30 transferencia + S/39 tarjeta liquidan la orden; nota NV01-00000001 enlazada desde los dos ingresos de Caja | Controles visibles en `npm run acceptance:ui`, en base desechable. El detalle mostró historial de pagos y saldo cero; Caja confirmó medios, referencias y retorno al origen Taller. La base operativa no se usó. [Flujo y diagrama](PRUEBAS-FUNCIONALES.md#taller--caja-entrega-y-saldo--17-de-diciembre). |
| Delivery Restaurante, 17/12 | Canal Web, producto S/59 + envío S/5 = S/64 en efectivo; nota NV01-00000001; al anular se crea devolución Caja S/64 y Kardex vuelve stock 2→1→2. En otra SQLite, el seguimiento llegó Preparando→Listo→En camino→Entregado. | UI en dos bases temporales. Primer pedido enlazó documento, Caja y Kardex; el reporte excluyó la nota anulada. Segundo pedido mantuvo vínculo a comprobante local #1 y quedó en Entregado. La impresión de pedido/comanda/precuenta sigue pendiente. [Flujo y diagrama](PRUEBAS-FUNCIONALES.md#restaurante-delivery-cobro-anulación-caja-y-kardex--17-de-diciembre). |
| Respaldo y restauración UI, 17/12 | Primer JSON v2: 9.009 bytes, 1 producto, 2 movimientos, 7 registros de módulos y 0 adjuntos; revirtió configuración, recuperó stock 2 y conservó sesión. Segunda variante: JSON de 10.931 bytes, 8 registros de módulos y 1 PDF; tras quitarlo, UI restauró el enlace y el SHA-256 descargado coincidió con el original. | Administración → Descargar, vista previa, confirmar `RESTAURAR`; la UI notificó copia previa privada. SQLite fue desechable; el borrador de guía no se preparó ni movió stock. El directorio temporal y descargas de la prueba se eliminaron. [Flujo y diagramas](PRUEBAS-FUNCIONALES.md#respaldo-y-restauración-desde-administración--17-de-diciembre). |
| Taller: consumo diferido y anulación parcial, 16/12 | Dos repuestos bajan stock 3→1 al iniciar reparación; edición posterior y entrega con deuda se rechazan; pago S/110 genera recibo enlazado; al anular vuelve una unidad y segundo intento no duplica | Regresión API/HTTP en SQLite desechable. `npm test` 34/34, `npm run check` aprobado y `npm run test:http` 12/12. La devolución visual por lotes sigue pendiente. [Flujo y evidencia](PRUEBAS-FUNCIONALES.md#taller-consumo-diferido-y-devolución-parcial--16-de-diciembre). |
| Catálogo: lote de importación, 16/12 | Lote mixto válido/duplicado devuelve 409 sin cambios de producto ni auditoría; lote válido crea dos productos e historiales | Regresión HTTP contra transacción del servidor. No verifica la lectura de archivos CSV/XLSX ni el recorrido de vista previa en UI. [Detalle y diagrama](PRUEBAS-FUNCIONALES.md#catálogo-importación-atómica-por-http--16-de-diciembre). |
| Reportes consolidados, 16/12 | Ventas de la sucursal secundaria aisladas; inventario total 5 y por almacén 3/2; almacén ajeno 404; colaborador 403 | API HTTP en SQLite temporal. Verifica filtros de sucursal/almacén en `sales-detail` y `permanent-inventory`; exportación, períodos y presentación UI siguen pendientes. [Detalle y diagrama](PRUEBAS-FUNCIONALES.md#reportes-filtros-de-sucursal-y-almacén--16-de-diciembre). |
| Guías y adjuntos, 16/12 | Firma falsa rechazada, PDF descargado byte a byte, almacén no autorizado 404, colaborador sin permiso 403; luego eliminado y recuperado del respaldo | `npm run test:http` verifica límites y almacenamiento en SQLite temporal. No prueba carga desde el control visual; sí prueba restauración real del archivo y conservación de sesión/cuenta. [Diagrama](PRUEBAS-FUNCIONALES.md#adjuntos-de-guías-permisos-integridad-y-restauración--16-de-diciembre). |
| Restaurante UI, 14/12 | Configuración, mesa, cocina, entrega, cobro y anulación correctos | Pedido S/59; aviso/listado con número diario #1; comprobante accesible; Caja +59/-59 y stock 2→1→2. Impresión y variantes pendientes. |
| Hotel UI, 14/12 | Reserva, check-in, deuda bloquea salida, servicio, abonos, check-out y limpieza correctos | Hospedaje S/100 + servicio S/20, pagos S/20+40+60, boleta S/120 con pagos originales, saldo cero y habitación liberada. Enlace/búsqueda de Caja quedó pendiente en esa ejecución y se aceptó en seguimiento del 17/12. |
| Excel del Kardex, 14/12 | Descargado y leído; encabezados + una salida | Cantidad 1, saldo 3, costo de salida S/28,50 y referencia FC01-UI-DEV coinciden con la pantalla. |
| 50 entradas literales del catálogo, primera pasada | 50 respondieron HTTP 200 | El conteo inicial por búsqueda de texto omitió 8 módulos creados mediante `.map()`. Se corrigió el inventario leyendo la exportación `MODULES`. |
| 50 rutas del catálogo en navegador local, primera pasada | 50 navegadas; AX no mostró `Build Error`, `Module not found` ni `Application error` | Smoke de renderizado en sesión local; no verifica cada formulario ni mutación. |
| 8 rutas generadas de Reportes/Contabilidad, segunda pasada | 8 HTTP 200; sus 8 títulos presentes en navegador, sin error de carga | Completa la carga de las 58 rutas de `MODULES`. No verifica resultados con datos, filtros, exportaciones ni paridad visual. |
| 13 pantallas centrales en navegador local | 13 navegadas; AX no mostró errores de carga equivalentes | Incluyó dashboard, POS, clientes, inventario, documentos, CxC, reportes y configuración. No es E2E. |
| `GET /health` | HTTP 200, `{"status":"ok"}` | Servidor local responde. |
| `GET /` | HTTP 307 a `/sys/dashboard` | Entrada redirige al panel. |
| `GET /sys/taller` | HTTP 200 | Ruta local compila y responde. |
| `GET /api/session` desde consola | HTTP 200, `user: null` | Llamada anónima sin cookie; no representa el navegador. En la pestaña local la sesión sí mostraba un administrador. |
| Dashboard local | Sin comprobantes en el período seleccionado | No se consultó el histórico de otros períodos. |
| POS Divisas local | Operación desactivada por falta de productos de divisa configurados | Requiere catálogo/mapeo local antes de aceptar cambios. No se creó configuración de prueba en la base activa. |
| Base operativa local de Taller | No se usó ni sembró en esta revisión; la serie/correlativo se configuraron solo en la aceptación temporal | Configurar serie y correlativo en el negocio antes de recibir órdenes reales. La aceptación visual del flujo básico sí está completa en la base desechable. |
| Error histórico `Can't resolve './modules'` | No reproducido; build actual aprobado | El código actual no presenta ese error durante compilación. |
| Puerto local | Se reinició `npm run dev` por pedido del usuario el 15/12; health/login/API sesión HTTP 200 | La ejecución depende del proceso local; el trabajo programado no garantiza disponibilidad permanente. |

La revisión visual de Taller usó una captura interna de la fuente y la pantalla local. El archivo fuente no se publica porque contiene información de terceros. Fue una comparación puntual, no un cotejo de píxeles a igual viewport de todos los módulos.

## Inventario de módulos

La exportación `MODULES` de `src/lib/module-config.ts` contiene 58 módulos: 50 entradas literales y 8 creadas con `.map()` para Reportes y Contabilidad. El conteo anterior de 50 era incompleto. Las rutas base de POS, inventario, clientes y dashboard también existen fuera de ese catálogo. Los grupos cubiertos son:

| Grupo | Módulos definidos | Estado resumido |
|---|---:|---|
| Administración | 10 | Configuración, usuarios, sucursales, almacenes, bancos, formas de pago, diseños locales, lista de celulares Yape y consulta interna. Sin sincronización bancaria ni avisos bancarios externos. |
| CRM con IA | 5 | Prospectos, campañas en borrador, equipo y pantallas de WhatsApp/push. Sin envío, recepción, IA ni conexión Meta. |
| Caja y Divisas | 3 | Caja local, compra/venta de moneda y reporte. La operación de Divisas requiere productos configurados; tasa USD externa es opcional y EUR manual. |
| Restaurante | 8 | POS, mesas, pedidos, carta, configuración, reportes y personalización. Importación por IA no conectada; operación depende de catálogo y configuración del negocio. |
| Hotel | 6 | Recepción, habitaciones, tipos, plano, configuración y reportes. Los cobros son locales; no existe conexión externa de reservas/pagos. |
| Taller | 5 | Tablero, citas, equipos, configuración y reportes. En esta base faltan serie y número inicial para recibir órdenes. |
| Operación e inventario | 8 | Compras, proveedores, CxP, guías, resúmenes, inventario permanente y catálogo web, además de lista de guías. XML UBL se puede leer localmente; no se valida con SUNAT. |
| Reportes | 4 | Top clientes, vendedores, productos y consolidado de productos. Cálculo local; requiere aceptación con registros de prueba. |
| Contabilidad | 4 | Libros locales de ventas/compras y reportes detallados. No sustituye archivos fiscales validados. |
| SIRE | 2 | Vistas de ventas y compras locales; sin propuesta oficial, extracción ni presentación SIRE. |
| Notas | 2 | Nota de crédito y débito local, vinculables a documentos locales donde aplica. No se emiten ni autorizan fiscalmente. |
| Ventas diarias | 1 | Borrador/simulación local; no distribuye productos ni crea comprobantes. |

El detalle por ruta, proceso y límite está en [docs/FLUJOS-MODULOS.md](FLUJOS-MODULOS.md). La arquitectura y API están en [docs/ARQUITECTURA.md](ARQUITECTURA.md).

### Recorridos backend cubiertos por la suite actual

- Venta, redondeo en céntimos, stock, kardex, lotes FEFO, reverso y aislamiento por almacén.
- Traslado y transformación de inventario; cotización convertida una vez a comprobante.
- Pagos, saldos, caja, turnos y fecha de negocio Lima.
- Compras, costo promedio, CxP y notas de proveedor.
- POS Divisas: compra/venta, reservas, vuelto, caja y saldo insuficiente.
- Restaurante: anulación coordinada de pedido pagado, stock, caja y combos.
- Hotel: liquidación antes del check-out y recibo local enlazado.
- Taller: aprobación, pagos, recibo de entrega e historial de reasignación técnica.
- Borradores diarios, CRM→cliente, guías locales, autenticación, bloqueo, permisos y respaldo/restauración.

Esos escenarios prueban backend. La suite HTTP añade validación de rutas reales, cookies, permisos y respuestas del build. **No prueban cada botón, formulario, permiso visual, tamaño móvil, impresión ni navegación de las 58 pantallas.** No hay comando E2E de navegador en `package.json`. La [guía de pruebas funcionales](PRUEBAS-FUNCIONALES.md) conserva comandos, cobertura, límites y evidencia del recorrido UI.

### Correcciones comprobadas durante el seguimiento

| Falla reproducida | Corrección | Evidencia |
|---|---|---|
| Ventas en sucursales creadas fallaban con `IGV: valor inválido.` | `createSale` convierte la tasa guardada por el selector de sucursal a número antes de validarla. | Se ejecutó venta en cada tasa configurada, 18 y 10,5, con total/base/impuesto y Caja correctos. Cambiar luego la tasa de sucursal no altera el comprobante guardado. No se cambió la regla tributaria ni sus opciones. |
| `readState` devolvía borradores de resúmenes de otras sucursales y almacenes; el filtro de permisos de Reportes los conservaba | Se añadió `summaries` a los filtros de sucursal y almacén del servidor. | La regresión falló recibiendo 3 borradores donde correspondía 1. Ahora cada contexto y colaborador recibe solo el suyo. Registros antiguos sin `warehouseId` se atribuyen al almacén principal de su sucursal. |
| Abono a proveedor en PEN aceptaba un céntimo de exceso y dejaba distintos importes documentales y de Caja | Se limita la tolerancia de conversión a compras USD y se rechaza pagar un saldo cero. | El exceso en soles devuelve error sin cambiar saldos, Caja ni auditoría; el pago exacto concilia. Verificado en dominio y HTTP. |
| CxC e historiales de compras/inventario respondían 500 | Las tres consultas de auditoría ahora incluyen `LIMIT ?` cuando reciben un límite. | Se reprodujo `column index out of range`; pasan filtros por almacén, límites 0/1, exportación completa, endpoints HTTP y auditoría visible en UI. |
| Build correcto, paquete standalone incapaz de arrancar | Se apartó una copia local anidada de dependencias que contaminaba las trazas y se reconstruyó la caché de producción. | La traza pasó de 1.122 rutas `node_modules/node_modules` a cero. El paquete arrancó en un directorio temporal independiente y completó la suite HTTP. No se cambió Next ni se parcheó el paquete. |
| Formulario USD mostraba saldo 8,75 pero limitaba el abono a 8,74; podía dejar un residuo no abonable | El máximo usa el mismo redondeo y tolerancia USD preexistente del servidor. PEN mantiene límite exacto. | Regresión inicial `8.74 !== 8.75`; ahora pasan dos caminos de liquidación, rechazo de 8,76 y conciliación de Caja. UI comprobó pago total y residuo de USD 0,01. |
| Seleccionar proveedor lo eliminaba de las opciones y el navegador impedía guardar la compra | Se conserva la opción seleccionada aunque el texto de búsqueda incluya el separador de su etiqueta. | Se reprodujo «Selecciona un elemento de la lista». Tras corregir, selección por lista y por RUC permitieron guardar compra y nota, recibir, devolver y saldar desde UI. |

Los cambios están en [store.ts](../src/lib/server/store.ts), [modules.ts](../src/lib/server/modules.ts), [domain.ts](../src/lib/domain.ts) y [business.tsx](../src/components/sites/facturalaya/business.tsx); las regresiones en [backend.test.ts](../tests/backend.test.ts) y [http.test.mjs](../tests/http.test.mjs). El 16/12 pasaron `npm test` 34/34, `npm run check` (lint, tipos y build) y `npm run test:http` 12/12. Restaurante usa número diario en el aviso, botones con salto de fila y enlace al comprobante; correcciones verificadas en UI. La aceptación UI de Hotel y Restaurante está descrita en [Pruebas funcionales](PRUEBAS-FUNCIONALES.md#restaurante-y-hotel--aceptación-ui-del-14-de-diciembre). El 17/12 se aceptaron Hotel→Caja y el flujo básico Taller→Caja en UI temporal: búsqueda de boleta/orden, suma de abonos, saldo cero y enlaces de ida y vuelta. El consumo parcial de repuestos, filtros de reportes y controles de adjuntos recientes también tienen evidencia API. El respaldo recuperó bytes de un adjunto tras borrarlo. Todas las pruebas API y los recorridos UI usaron entornos temporales; no se crearon operaciones de prueba en la base activa.

## Flujos principales

### Arquitectura local

```mermaid
flowchart LR
  U[Usuario] --> UI[Next.js: pantallas locales]
  UI --> API[API local]
  API --> AUTH[Sesión, rol, módulo, sucursal y almacén]
  AUTH --> VAL[Validación de dominio]
  VAL --> TX[Transacción SQLite]
  TX --> DATA[Ventas, stock, caja y registros]
  TX --> EVT[Evento de invalidación]
  EVT --> SSE[SSE /api/live]
  SSE --> UI
  UI -->|vuelve a pedir estado permitido| API
```

SSE actualiza pantallas/procesos que comparten el mismo archivo SQLite. No replica dos archivos de base ni instala varias sedes en diferentes hosts.

### Venta y reverso

```mermaid
flowchart TD
  A[Elegir cliente, productos y medio] --> B[Validar permiso, sucursal, almacén, serie, stock e impuestos locales]
  B --> C{¿Datos válidos?}
  C -- No --> D[Rechazar sin mutar datos]
  C -- Sí --> E[Transacción única]
  E --> F[Crear comprobante local]
  E --> G[Descontar lotes/stock y escribir kardex]
  E --> H[Registrar pagos y Caja]
  E --> I[Crear saldo CxC si corresponde]
  F --> J[Recibo imprimible local]
  J --> K{¿Anular localmente?}
  K -- Sí --> L[Revertir cobros, stock y saldo una vez]
  K -- No --> M[Conservar historial local]
  J -. sin conexión fiscal .-> N[SUNAT / CDR no conectado]
```

### Compras, restaurante, hotel y taller

```mermaid
flowchart LR
  P[Compra recibida] -->|entrada| INV[Inventario / costo / kardex]
  P -->|saldo| CXP[Cuentas por pagar]
  P -->|pago| CASH[Caja Chica]
  R[Pedido restaurante] -->|consumo| INV
  R -->|cobro| SALE[Venta local]
  SALE --> CASH
  H[Estadía hotel] -->|abonos| CASH
  H -->|check-out con saldo cero| REC[Recibo local]
  W[Orden taller] -->|repuesto| INV
  W -->|abonos| CASH
  W -->|entrega validada| REC
```

El sistema ejecuta reglas locales dentro de una instalación. No produce comprobantes fiscales autorizados ni pagos bancarios conciliados. Esas conexiones quedan fuera del cierre actual; las reglas contables especiales siguen documentadas como límites.

## Integraciones externas

Las filas excluidas son un mapa para un proyecto futuro, no tareas que deban activarse en esta continuación. Detalle y diagramas: [MAPA-INTEGRACIONES-EXCLUIDAS.md](MAPA-INTEGRACIONES-EXCLUIDAS.md).

| Integración | Estado en código | Alcance actual / requisitos futuros |
|---|---|---|
| SUNAT: emisión, autorización, XML firmado, CDR, anulación y guía fiscal | No conectada; excluida | Mapeada. Una conexión futura requeriría proveedor, ambiente, series/impuestos y validación. No se solicitan accesos ahora. |
| SIRE ventas/compras | No conectado; excluido | Mapeado. Las pantallas actuales son reportes locales; propuestas y presentación oficial quedan fuera del cierre. |
| APIS.NET.PE: tipo de cambio USD | Integración opcional ya implementada por fecha | Verificar disponibilidad y política del negocio. Manual permanece disponible; EUR no consulta proveedor. No es API directa de SUNAT. |
| APIS.NET.PE: consulta de RUC de proveedor | Ruta opcional implementada; requiere `APIS_NET_PE_RUC_TOKEN` privado | Configurar token fuera del código y validar uso/retención con el negocio. Solo se consulta al pulsar; el servicio no reemplaza SUNAT. |
| WhatsApp Business / Meta | No conectado; excluido | Mapeado. Campañas en borrador y enlaces manuales existentes permanecen; no se añade envío/recepción automática. |
| Avisos push | No conectado | Elegir proveedor y credenciales del servidor; definir destinatarios, consentimiento y opt-out. |
| Yape/Plin y bancos | Sin conexión bancaria; excluidos | Mapeados. Cobros manuales y avisos internos locales permanecen; confirmación y conciliación externas no bloquean el cierre local. |
| IA para cartas, documentos o CRM | No conectada | Elegir proveedor/modelo, política de datos, límites, manejo de errores y revisión humana. |
| Catálogo/carta pública y seguimiento Taller | Rutas locales disponibles | Para clientes externos, falta dominio/hosting HTTPS, configuración segura y validar qué información se expone públicamente. En `127.0.0.1` solo abre en este Mac. |
| Sincronización entre instalaciones | No implementada | Definir modelo multi-sede. SQLite local compartido no equivale a réplica multi-host. |

```mermaid
flowchart LR
  APP[FacturalaYa local] --> DB[(SQLite local)]
  APP -->|opcional: fecha y consulta de RUC| API[APIS.NET.PE]
  APP -. solo mapa, excluido .-> SUNAT[SUNAT / proveedor de facturación]
  APP -. solo mapa, excluido .-> SIRE[SIRE]
  APP -. solo mapa, excluido .-> META[WhatsApp / Meta]
  APP -. solo mapa, excluido .-> BANK[Bancos y billeteras]
  APP -. sin proveedor .-> PUSH[Push]
  APP -. pendiente .-> AI[Proveedor IA]
```

No se deben pegar claves de SUNAT, Meta, bancos ni APIS.NET.PE en Markdown o código. `.env.local` y `.data` están ignorados por Git; el informe no contiene secretos.

## Bloqueos de operación local observados

1. **Taller:** configurar serie de órdenes y correlativo inicial en Taller → Configuración. Después, probar con orden ficticia en base aislada.
2. **Divisas:** crear/vincular productos de inventario USD y EUR exigidos por el módulo. Después, validar stock inicial, costo, forma de pago y tasa.
3. **Período consultado sin ventas:** el dashboard no mostró comprobantes para el período seleccionado; no se verificó todo el histórico. Cargar datos ficticios para aceptación solo en base separada.
4. **Catálogo mínimo general:** preparar sucursal, almacén, productos/lotes, cliente, proveedor, series locales y medios de pago para un circuito de punta a punta.
5. **Cotejo visual:** comparar rutas y estados representativos en desktop y móvil con capturas fuente disponibles, mismas dimensiones y mismos estados; anotar diferencias por pantalla. Actualmente no está certificado.
6. **Aceptación contable/fiscal:** detracciones, afectaciones especiales, documentos oficiales, motivos de notas, libros/SIRE y series requieren decisión profesional y casos autorizados.

## Diagnóstico técnico y riesgos

- **Datos:** SQLite en `.data/botica.sqlite` por defecto; una sola instancia lógica por archivo. Para pruebas, `BOTICA_DB_PATH` separado. El usuario administra respaldo JSON local y copia de `.data`.
- **Acceso:** cuentas propias del clon, contraseñas hasheadas y autorización de servidor. No existe credencial predeterminada; el acceso original no debe usarse aquí.
- **Hosting:** dev escucha en `127.0.0.1:3000`; no es accesible desde otros equipos. Docker tiene servicios/volúmenes separados para desarrollo y producción.
- **Fiscalidad:** el sistema calcula y guarda operaciones locales; no presenta declaraciones ni acredita documentos como autorizados por SUNAT.
- **Contabilidad:** detracción/SPOT no se calcula ni retiene; afectaciones especiales listadas en los docs aún no cubren todos los tipos. No usar reportes locales como declaración.
- **Evidencia:** el proyecto se publicó en el repositorio público [botica-facturalaya-local](https://github.com/ZpectralCrystals/botica-facturalaya-local), rama `main`. La documentación de investigación que puede exponer datos de terceros está excluida del control de versiones; revisar el diff y secretos antes de cada actualización pública.
- **Branding técnico:** el paquete ya se llama `botica-local`; conserva enlaces y autoría de la plantilla. Revisar metadatos y nombres de despliegue antes de distribuir; no bloquean la ejecución local.

## Plan para cerrar el clon

1. Ampliar la base de aceptación desechable que ya crea `npm run test:http` con los casos pendientes. La instalación habitual no se usa para pruebas ficticias.
2. Completar impresión y variantes de Restaurante/Hotel/Taller (devolución por lote, garantía, citas y PIN), reportes y permisos. Delivery con seguimiento hasta entrega, reverso Caja/Kardex y el respaldo/restauración, incluido un archivo adjunto, tienen aceptación UI. El flujo Taller→presupuesto→repuesto→pago→entrega y Caja ya tiene caso UI básico comprobado. Venta/CxC/anulación, compra/nota/abono y abonos USD también tienen casos UI comprobados; faltan variantes. La [continuidad](CONTINUIDAD.md) fija el siguiente caso concreto.
3. Añadir automatización E2E de navegador para los recorridos críticos y guardar evidencia de entrada/salida, sin usar datos de producción.
4. Completar cotejo visual por módulo, móvil y estados vacíos, válidos, de error, confirmación e impresión. Corregir brechas de mayor impacto y repetir.
5. Mantener SUNAT/SIRE, WhatsApp y bancos solo mapeados. Documentar límites de SPOT/afectaciones especiales y no inventar cálculos sin casos del negocio; avanzar lo independiente.
6. Definir si el despliegue será un servidor local o multiusuario alojado; para multi-host se requiere diseño distinto de SQLite local, TLS, copias, monitorización y política de recuperación.
7. Aceptar el sistema con evidencia: build verde, pruebas E2E verdes, operaciones reversibles reconciliadas y recuperación de respaldo comprobada.

## Cómo levantar el sistema

Las instrucciones completas están en [COMO-LEVANTAR.md](../COMO-LEVANTAR.md). Inicio normal:

```bash
cd "/path/to/botica-facturalaya-local"
npm ci
npm run dev
```

Abrir `http://127.0.0.1:3000`; comprobar con `curl http://127.0.0.1:3000/health`. La base de pruebas debe usar otro `BOTICA_DB_PATH`; nunca sembrar ventas ficticias en la base activa.

## Documentos de apoyo

El seguimiento original cada 5 horas continúa activo y ya recibió el alcance actualizado. Queda una sola revisión periódica. Se detendrá cuando los flujos internos estén implementados y verificados, el informe entregado y las integraciones excluidas mapeadas. La programación no reinicia tokens ni garantiza trabajo continuo.

- [Cómo levantar la aplicación](../COMO-LEVANTAR.md)
- [Pruebas funcionales y evidencia UI](PRUEBAS-FUNCIONALES.md)
- [Flujos y rutas de los módulos](FLUJOS-MODULOS.md)
- [Arquitectura, API, acceso y datos](ARQUITECTURA.md)
- [Lista de cierre funcional](CIERRE-FUNCIONAL.md)
- [Mapa de integraciones excluidas](MAPA-INTEGRACIONES-EXCLUIDAS.md)
- [Continuidad y próximos casos de aceptación](CONTINUIDAD.md)
- Las notas/capturas fuente se conservan localmente y quedan excluidas del repositorio público por privacidad de terceros.

### Taller con repuesto y reverso — 16 de diciembre de 2026

La regresión HTTP se amplió para probar stock inicial 3, dos repuestos a S/30 y mano de obra de S/50. Con consumo «Al iniciar reparación», el stock baja a 1 al entrar a reparar y una edición posterior del presupuesto falla sin mutar la base. El saldo bloquea la entrega; pagar S/110 crea un recibo. La anulación devuelve una unidad inspeccionada y deja stock 2; el segundo intento no repone de nuevo. También se comprueban rollback ante importación inválida, filtros de Reportes por sucursal/almacén, PDF de guía validado y su recuperación byte a byte desde el respaldo. `npm test` aprobó 34/34, `npm run check` completó lint, tipos y build, y `npm run test:http` aprobó 12/12 en SQLite desechable. El navegador permitió aceptar por UI la búsqueda y navegación de Caja Hotel el 17/12, pero no acepta los formularios recientes de Taller, los filtros/descargas de reportes ni el respaldo visual. Los diagramas están en [Pruebas funcionales](PRUEBAS-FUNCIONALES.md#taller-consumo-diferido-y-devolución-parcial--16-de-diciembre), [el caso de reportes](PRUEBAS-FUNCIONALES.md#reportes-filtros-de-sucursal-y-almacén--16-de-diciembre), [el caso de adjuntos](PRUEBAS-FUNCIONALES.md#adjuntos-de-guías-permisos-integridad-y-restauración--16-de-diciembre) y [la búsqueda Caja→Hotel](PRUEBAS-FUNCIONALES.md#hotel--caja-búsqueda-y-navegación-bidireccional--17-de-diciembre).
