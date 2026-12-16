# Integraciones externas: mapa y exclusiones

Actualizado: 14 de diciembre de 2026, America/Lima.

## Alcance acordado

El usuario pidió completar la operación local y dejar **SUNAT/SIRE, WhatsApp y bancos/billeteras externas solo mapeados**. No se implementarán ni activarán esos conectores en este cierre, no se solicitarán sus credenciales y su ausencia no bloqueará la aceptación local. Se conservan las pantallas, documentos, registros y cobros manuales que ya funcionan.

Este documento describe el código existente y puntos posibles de conexión futura. Los diseños futuros de abajo **no están implementados**. No se crearon endpoints, colas, tickets, pagos ni mensajes externos para simular una integración.

## Mapa de conexiones

| Área | Qué existe localmente | Punto de conexión posible | Qué queda excluido |
|---|---|---|---|
| Comprobantes y notas | Venta, documento, impuestos admitidos, stock, saldo, pagos, recibo y anulación locales | Resultado confirmado de `createSale`, notas y anulación en `store.ts` / `modules.ts` | Emisión fiscal, XML firmado, envío, respuesta oficial, CDR, bajas y estados fiscales |
| Guías y resúmenes | Guías con productos y adjuntos; traslado interno; selección inmutable de boletas en borrador | Guía preparada y `createLocalReceiptSummary` | GRE, firma, ticket, aceptación y resumen fiscal |
| SIRE | Vistas de ventas/compras y exportación de trabajo con registros de esta base | Proyección local `sire-sales` / `sire-purchases` y selector de período | Extraer, comparar, aceptar o presentar propuestas oficiales |
| WhatsApp | Prospectos, responsables y campañas en borrador; enlaces manuales `wa.me` en catálogo y Taller | Cambio local de estado, campaña aprobada o consulta de catálogo | API Meta, envío automático, recepción, webhooks, plantillas y sincronización de conversaciones |
| Bancos y billeteras | Directorio de cuentas, medios de pago, QR guardado, referencias, ingresos/egresos y avisos internos de Yape/Plin | Registro local de pago y movimiento de Caja enlazado a su documento | Transferir dinero, consultar saldos bancarios, confirmar operaciones externas o conciliar extractos automáticamente |

### Archivos y rutas existentes

| Responsabilidad | Ubicación |
|---|---|
| Validación de usuario, módulo, sucursal y almacén antes de acciones | [API de acciones](../src/app/api/actions/route.ts), [control de acceso](../src/lib/access-control.ts) |
| Venta, cobros, transacciones y SQLite | [store.ts](../src/lib/server/store.ts) |
| Compras, Caja, banco local, guías, resúmenes, Hotel y Taller | [modules.ts](../src/lib/server/modules.ts) |
| Catálogo de módulos y avisos de límites | [module-config.ts](../src/lib/module-config.ts) |
| SIRE, libros y reportes consolidados | [API de reportes](../src/app/api/module-report-data/route.ts), [pantallas de reportes](../src/components/sites/facturalaya/module-workspace.tsx) |
| Compras, abonos y Caja | [business.tsx](../src/components/sites/facturalaya/business.tsx) |
| Enlace manual de aviso de Taller | [specialized.tsx](../src/components/sites/facturalaya/specialized.tsx) |
| Consultas manuales de catálogo | [catálogo público local](../src/app/catalog/[slug]/page.tsx) |

Las rutas de consulta existentes incluyen `/sys/sire/ventas`, `/sys/sire/compras`, `/sys/gestioncuentadebanco`, `/sys/fywabmiwhatsappbusiness`, `/sys/fywabcampania`, `/sys/cajachica` y `/sys/cuentasporpagar`. Su presencia no implica conexión con un proveedor.

## SUNAT y SIRE: diseño futuro, fuera del cierre

Entrada posible: identidad del negocio, sucursal, serie/número, receptor, líneas, moneda, tasa guardada, tributos y documento relacionado. Salida futura: identificador externo, resultado verificable, errores y artefactos recibidos. Los estados locales actuales no deben reinterpretarse como aceptación fiscal.

```mermaid
flowchart LR
  A[Operación local autorizada] --> B[Transacción: documento, stock, saldo y Caja]
  B --> C[(Datos locales confirmados)]
  C --> D[Recibo o reporte local]
  C -. conexión futura .-> E[Cola fiscal y adaptador por definir]
  E -. fuera del alcance .-> F[Proveedor fiscal o SIRE]
  F -. respuesta verificable futura .-> G[Estado externo y artefactos separados]
```

Si se abre un proyecto de integración posterior, deberá definirse el proveedor, ambiente de pruebas, contrato de datos, custodia de secretos/certificados, series y reglas revisadas, reintentos, idempotencia y tratamiento de rechazos. Para SIRE también debe definirse la comparación por período y qué usuario autoriza una presentación. No hay selección de proveedor ni solicitud de acceso en este trabajo.

Criterios futuros: un reintento no crea otro documento ni vuelve a mover stock; una respuesta tardía se vincula al documento correcto; un rechazo fiscal no borra la operación; el historial distingue estado local de resultado externo. Estos criterios son propuesta de diseño, no pruebas ya aprobadas de integración.

## WhatsApp: diseño futuro, fuera del cierre

Los enlaces `wa.me` existentes preparan una conversación cuando alguien pulsa. La aplicación no confirma envío, entrega ni lectura, y no tiene un buzón sincronizado con Meta. Las campañas guardadas son borradores locales.

```mermaid
flowchart LR
  A[Prospecto, campaña o cambio de Taller] --> B[Registro local]
  B --> C[Operador revisa información]
  C --> D[Enlace manual existente, si se pulsa]
  C -. futuro .-> E[Cola de mensajes autorizados]
  E -. fuera del alcance .-> F[API de mensajería]
  F -. futuro .-> G[Evento verificado y conversación local]
```

Puntos a definir en otro proyecto: titularidad del número y cuenta del proveedor, destinatarios autorizados, consentimiento/baja, plantillas, archivos permitidos, retención, límites y comprobación de eventos. No copiar toda la base de clientes a un proveedor por defecto. Guardar identificadores externos separados de los IDs locales y evitar duplicar mensajes al reintentar. Este ciclo no abrió enlaces de envío ni transmitió mensajes.

## Bancos y billeteras: diseño futuro, fuera del cierre

Las acciones `recordPayment`, `payPurchase`, `collectBookingPayment` y `collectWorkshopPayment` registran pagos declarados por el operador. Caja conserva el enlace al documento. Elegir «Transferencia» o «Yape / Plin» no comprueba un abono bancario ni ejecuta una transferencia. Una imagen QR tampoco confirma el pago.

```mermaid
flowchart LR
  A[Operador registra pago efectuado] --> B[Permiso, moneda y saldo]
  B --> C[Documento, historial y Caja local]
  C --> D[Consulta y comprobante interno]
  E[Extracto o evento bancario futuro] -. fuera del alcance .-> F[Verificar origen y deduplicar]
  F -. propuesta futura .-> G[Conciliar con documento y pago local]
  G -. revisión si hay diferencia .-> H[Operador autorizado]
```

Una conexión futura necesitaría especificar proveedor/cuenta, moneda, ID único de operación, fecha efectiva, importe bruto/neto, comisión, estados de reverso y reglas de coincidencia. La conciliación debería conservar la evidencia recibida y resolver diferencias sin sobrescribir el historial. Si un pago ya fue registrado manualmente, su confirmación externa no debe duplicar Caja ni reducir el saldo por segunda vez. No se han implementado esos adaptadores ni acuerdos bancarios.

## Otras dependencias, sin cambios en este ciclo

- APIS.NET.PE ya tiene consultas opcionales de USD y RUC. No es el conector de emisión fiscal. La consulta RUC utiliza una variable privada; los datos manuales permiten operar sin consultarla. No se hicieron consultas externas durante estas pruebas.
- Push e IA para documentos, cartas o CRM siguen sin proveedor. La operación manual no utiliza esos servicios; no se presentan como funciones automáticas terminadas.
- Las rutas públicas locales necesitan hosting y HTTPS si se decide publicarlas. Este cierre no publica el servidor ni habilita sincronización entre bases de distintos hosts.

## Aceptación del alcance actual

- [x] Identificados módulos, datos locales y puntos de conexión.
- [x] Separado comportamiento existente de diseño futuro.
- [x] Conservados pagos manuales, enlaces y reportes locales.
- [x] Conectores excluidos retirados de los bloqueos del cierre local y de la tarea periódica.
- [ ] Completar aceptación de todos los recorridos internos pendientes en [CONTINUIDAD.md](CONTINUIDAD.md).

El mapa queda entregado. La terminación del sistema local depende de sus funciones y pruebas internas, no de activar estas integraciones. La equivalencia 1:1 con el servicio original sigue siendo una afirmación distinta y requiere evidencia.
