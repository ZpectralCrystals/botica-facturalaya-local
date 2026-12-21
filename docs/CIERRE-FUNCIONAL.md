# Cierre funcional del clon

Consulta el [informe completo de auditoría del 13 de diciembre de 2026](INFORME-AUDITORIA-COMPLETA-2026-12-13.md) para el estado actualizado de rutas, pruebas, integraciones y brechas.

Este documento separa lo que ya está implementado localmente de la evidencia y decisiones que faltan para declarar el clon listo para operar. La referencia es Facturalaya observada entre el 6 y el 9 de diciembre de 2026; su cuenta no tenía productos, clientes ni ventas para validar operaciones reales.

**Alcance vigente, 17/12/2026:** SUNAT/SIRE, WhatsApp y bancos/billeteras externas quedan solo mapeados por pedido del usuario. No se conectan, no requieren credenciales para este cierre y no son bloqueos locales. Se conservan sus registros y cobros manuales. Véanse [mapa y diagramas](MAPA-INTEGRACIONES-EXCLUIDAS.md) y [continuidad](CONTINUIDAD.md).

## Estado local verificado

**21/12:** las vistas previas de pedido, comanda y precuenta de Restaurante se verificaron por UI en SQLite temporal. `npm run check` aprobó. Falta verificar PDF, paginación y salida física. [Evidencia](PRUEBAS-FUNCIONALES.md#vistas-previas-de-restaurante--21-de-diciembre).

- Último avance, 17 de diciembre: además de 34/34 escenarios backend, 12/12 recorridos HTTP y `npm run check` aprobados el 16/12, se aceptaron por UI Hotel→Caja, Taller→Caja, Delivery→Caja/anulación, seguimiento Delivery hasta Entregado y respaldo/restauración en instalaciones temporales. Hotel comprobó dos ingresos S/20 + S/80, boleta B001-00000001 y saldo cero. Taller comprobó consumo 2→1 al iniciar reparación, bloqueo de entrega con deuda S/69, pagos de S/30 + S/39, nota NV01-00000001 y ambos enlaces de Caja al origen. El Delivery creó una nota por S/64 (producto S/59 + envío S/5), ingreso en Caja, anuló con devolución enlazada de S/64 y dejó stock 2→1→2 en Kardex. Una segunda base temporal mostró transición Preparando→Listo→En camino→Entregado y enlace al comprobante local #1. El respaldo revirtió cambios en configuración/guía y recuperó un PDF local: 10.931 bytes de JSON, 1 producto, 2 movimientos, 8 registros de módulos y 1 adjunto; el archivo descargado tras restaurar coincide por SHA-256 con el original (`fc622aa1…9b6c08`). La sesión local siguió activa y la copia privada previa se informó en UI. La API comprueba filtros de reportes por sucursal/almacén, importación atómica de catálogo, reverso de Taller y recuperación de adjuntos desde respaldo. UI también verificó cierres USD, compra PEN→recepción→nota parcial→abono→Caja/Kardex, producto→venta→CxC→anulación→stock, Restaurante básico y Hotel básico. Siguen pendientes impresión, variantes de Restaurante/Hotel/Taller, reportes visuales y otras brechas locales. La [guía de pruebas](PRUEBAS-FUNCIONALES.md) detalla evidencia y límites. No equivale a aceptar todos los módulos.
- En el primer seguimiento del 13 de diciembre se corrigieron dos fallos reproducidos: las ventas en sucursales creadas rechazaban el IGV guardado como texto, y `readState` incluía borradores de resúmenes fuera de la sucursal/almacén activos. En ese punto pasaron 31/31 pruebas temporales y `npm run check`. El catálogo real tiene 58 módulos, incluidos 8 reportes generados que el conteo inicial de 50 omitió; esos 8 también respondieron 200 y mostraron sus títulos en el navegador. Continúan pendientes los recorridos completos de UI y el cotejo 1:1.
- La aplicación tiene rutas locales para los módulos descritos en [FLUJOS-MODULOS.md](FLUJOS-MODULOS.md). Las capturas y notas internas de investigación quedan fuera del repositorio público porque contienen datos de terceros.
- El inventario de 81 rutas y alias respondió HTTP 200 sin sesión. Esto confirma que las rutas abren, no que cada acción protegida esté verificada.
- En la continuación del 11 de diciembre, `npm run typecheck` pasó; `/health` devolvió 200, `/` redirigió al dashboard y terminó en 200, y `/sys/taller` devolvió 200. Ya no se reproduce en esas rutas el error de importación `./modules` de la captura. Esto confirma compilación de esas páginas, no aceptación de sus operaciones.
- En la revisión del 12 de diciembre, `npm test` pasó 29/29 escenarios, incluidos bloqueo temporal tras diez contraseñas incorrectas, historial de reasignaciones de Taller, borradores de ventas diarias, conversión controlada de prospectos CRM y respaldo/restauración que conserva cuentas y sesiones locales. La fecha de negocio ahora se calcula en zona Lima para Caja, filtros de reportes, historiales de pagos y resumen de boletas; una regresión cubre horas UTC del día siguiente. `npm run lint`, `npm run typecheck` y `npm run build` terminaron correctamente, sin avisos de lint. Se levantó `npm run dev`: `/health`, `/sys/taller` y `/api/session` devuelven 200; `/` redirige a `/sys/dashboard`. La sesión actual devuelve `user: null`, así que aún falta validar operaciones desde una sesión local autenticada.
- El 11 de diciembre se añadió aviso cuando productos con código de detracción entran en Ventas, Restaurante, cargos de Hotel o repuestos de Taller. El clon aún no determina ni retiene SPOT; el aviso evita presentar ese cálculo como resuelto.
- Las órdenes de Taller ahora guardan los cambios de técnico con valor anterior/nuevo, responsable y fecha en la actividad de la orden. El reporte «Por técnico» sigue agrupando por asignación actual, no reconstruye métricas históricas.
- `/api/session` devuelve `needsSetup: false` y `user: null`: la base local ya tiene cuentas configuradas, pero esta comprobación no tenía una sesión iniciada. No hay credenciales predeterminadas.
- La aplicación conserva datos en SQLite. Comprobantes, libros y guías son locales; no se transmiten ni autorizan en SUNAT.

## Para declarar funcional la operación local

### 1. Acceso local

- Abrir `http://127.0.0.1:3000` e iniciar sesión con una cuenta creada para el clon.
- No usar la cuenta ni la contraseña de Facturalaya en Internet.
- Confirmar acceso de administrador y crear colaboradores locales con permisos mínimos necesarios.

### 2. Datos del negocio

Usar una base de prueba separada, con datos ficticios o autorizados. Completar sucursal, almacén, series locales, medios de pago, catálogo y al menos un usuario colaborador. No probar con ventas ficticias en la base operativa.

### 3. Recorridos de aceptación

| Recorrido | Datos mínimos | Resultado local que debe comprobarse |
|---|---|---|
| Compra y pago | Proveedor, producto, almacén y compra de prueba | Recepción actualiza stock/kardex; abonos actualizan saldo e ingreso/egreso de Caja según el flujo. |
| Venta y cobranza | Producto con stock, cliente, serie y medio | Venta conserva precios e impuestos del documento; stock, pago, Caja, CxC, recibo y anulación enlazan correctamente. |
| Restaurante | Producto de carta, canal y tarifa de envío, mesa y medio | Pedido Delivery con envío y canal Web, cobro, anulación, Caja, comprobante y stock; seguimiento hasta Entregado aceptado en SQLite desechable. Falta impresión, combo, PIN y abonos. |
| Hotel | Habitación, tarifa, huésped y medio | Reserva, check-in, cargos, abonos y check-out conservan saldo y recibo enlazado. |
| Taller | Equipo, serie de orden, técnico y repuesto | El caso UI básico ya confirma diagnóstico, consumo, bloqueo por saldo, abonos, entrega, recibo y Caja. Falta aceptar variantes de garantía, citas, PIN y devolución por lote. |
| Permisos y sucursales | Administrador y colaborador limitados | El colaborador solo opera en módulos, sucursal y almacén asignados; las rutas/API rechazan acciones no autorizadas. Reportes conserva la dirección usada en el detalle de ventas y oculta correo/teléfono; si no tiene permiso de Restaurante o Taller, el estado oculta los datos de contacto de Delivery y Taller que esos informes no usan. |
| Respaldo | Base de prueba con datos operativos y adjuntos | Exportación, vista previa y restauración UI aceptadas con un PDF de guía; el SHA-256 del archivo restaurado coincide con el original. La API también cubre permisos y almacenes. |

El recorrido inicial para cargar estos datos está en [COMO-LEVANTAR.md](../COMO-LEVANTAR.md). Los módulos y reglas que no pudieron comprobarse con registros del origen se listan en [FLUJOS-MODULOS.md](FLUJOS-MODULOS.md#límites-de-la-réplica).

## Brechas locales que dependen del negocio

Estas limitaciones existen aunque no se conecte ningún proveedor externo:

- **Detracciones:** el catálogo solo guarda el código del bien/servicio. No calcula porcentaje, base, umbral ni excepciones, y no registra depósitos. El código por sí solo no determina la aplicación del SPOT: SUNAT distingue anexos, condiciones y exclusiones. Para completarlo hacen falta los bienes/servicios reales del negocio, reglas revisadas por su contador y casos autorizados para comparar. [Apéndices SUNAT](https://orientacion.sunat.gob.pe/apendices-del-sistema-de-detracciones) · [R.S. N.° 183-2004/SUNAT](https://www.sunat.gob.pe/legislacion/superin/2004/183.htm).
- **Afectaciones tributarias especiales:** el catálogo conserva los códigos, pero las operaciones locales con afectaciones gratuitas (11–16 y 31–36) y exportación (40) aún no calculan comprobantes; el servidor las bloquea. Las ventas locales admiten 10, 20 y 30; ICBPER se calcula aparte cuando corresponde. Para ampliar el cálculo se necesitan documentos de ejemplo y validación contable.

## Cotejo con la referencia

Para confirmar equivalencia visual y reglas de negocio hacen falta capturas autenticadas y casos autorizados con registros fuente. La cuenta observada estaba vacía y varias rutas CRM/SUNAT mostraron suscripción; por eso sus operaciones dinámicas no se pudieron cotejar. Usar ejemplos anonimizados cuando se compartan documentos o datos.

## Decisiones y dependencias pendientes

| Necesidad | Estado | Qué hace falta |
|---|---|---|
| Varios usuarios trabajando a la vez | Un servidor con SQLite compartido | Ejecutar todos los usuarios contra el mismo servidor y archivo de datos. No arrancar dos bases separadas esperando que se sincronicen. |
| Varias instalaciones aisladas | Sin sincronización | Definir si se requiere sincronización entre sedes; eso requiere diseñar y validar otra arquitectura antes de operar así. |
| Emisión fiscal y SIRE | Excluidos; mapa entregado | No habilitar ni solicitar acceso en este cierre. Mantener documentos y vistas locales identificados como tales. |
| WhatsApp, bancos y avisos externos de billeteras | Excluidos; mapa entregado | Conservar borradores, enlaces manuales y pagos registrados localmente; no simular confirmaciones externas. |
| Push e IA | No conectados | No se aceptaron funciones automáticas de estos proveedores; alternativas manuales disponibles. |
| Consulta externa de RUC en Compras | Opcional, requiere token de tercero | Configurar `APIS_NET_PE_RUC_TOKEN` de forma privada; no equivale a validación oficial de SUNAT. |

## Criterio de cierre

El clon puede declararse listo para operación local cuando los recorridos anteriores se completen con datos de prueba, sus registros y reversos coincidan, los permisos se confirmen y exista un respaldo restaurable. SUNAT/SIRE, WhatsApp y bancos/billeteras externas solo requieren el mapa documental ya entregado. La equivalencia 1:1 con el servicio original es una comprobación distinta y sigue sin certificarse. La automatización continuará con las brechas locales de [CONTINUIDAD.md](CONTINUIDAD.md), sin esperar proveedores excluidos.
