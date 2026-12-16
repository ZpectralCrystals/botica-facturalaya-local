# Arquitectura de Facturalaya local

Documento técnico de la réplica local: describe las capas que existen hoy, cómo comparten datos los módulos y dónde poner cambios sin romper inventario, caja o permisos. Para procesos de negocio por módulo, consulta [FLUJOS-MODULOS.md](FLUJOS-MODULOS.md); para instalar y respaldar, [COMO-LEVANTAR.md](../COMO-LEVANTAR.md).

## Alcance y límites

La aplicación es una instalación local de un solo negocio: Next.js 16 App Router, React 19, TypeScript y SQLite integrado con `node:sqlite`. Por defecto guarda la base en `.data/botica.sqlite`; `BOTICA_DB_PATH` permite cambiar la ruta y Docker Compose la guarda en volúmenes persistentes separados para producción y desarrollo. No es una conexión al backend de Facturalaya y no comparte usuarios ni registros con el servicio original. No emite documentos fiscales ni sincroniza bases de equipos distintos. Incluye consultas opcionales de cotización USD y datos RUC mediante APIS.NET.PE; son servicios externos, no conexión directa con SUNAT. WhatsApp/Meta, bancos y servicios de IA no están conectados.

## Contexto

```mermaid
flowchart LR
  U[Usuario en navegador] --> UI[Interfaz Next.js / React]
  UI --> API[API local autenticada]
  API --> ACL[Sesión y autorización]
  ACL --> DOMAIN[Acciones de dominio]
  DOMAIN --> TX[Transacción SQLite]
  TX --> DB[(.data/botica.sqlite)]
  DOMAIN -->|cambio confirmado| EVENT[live_events]
  EVENT --> SSE[Canal SSE /api/live]
  SSE --> UI
  API -->|GET con fecha| FX[apis.net.pe · cotización USD]
  FX -->|tasas recibidas| API
  API -->|GET con RUC y token privado| RUC[apis.net.pe · datos del proveedor]
  RUC -->|datos referenciales| API
  SUNAT[Conexión directa con SUNAT] -. sin conectar .-> API
  OTHER[WhatsApp/Meta, bancos e IA] -. sin conectar .-> API
```

El proceso Next.js entrega páginas y API. No se inicia un servidor de base de datos aparte. Se puede fijar la ruta con `BOTICA_DB_PATH`; cada proceso que necesite compartir estado debe usar el mismo archivo SQLite.

## Mapa del código

| Ruta | Responsabilidad |
| --- | --- |
| `src/app/sys/[[...path]]/page.tsx` | Entrada y allowlist de las rutas `/sys/*`; entrega la aplicación con la ruta solicitada. Incluye `/sys/producto/listaproductos` como acceso compatible a Inventario. |
| `src/components/sites/facturalaya/app.tsx` | Sesión, carga/actualización de estado, navegación, sucursal/almacén, envío de acciones, permisos de vista y montaje del módulo concreto. |
| `src/components/sites/facturalaya/sales.tsx` | POS, documentos internos, cotizaciones, recibos, comprobantes locales, cobranza y consulta del historial de pagos por documento. |
| `src/components/sites/facturalaya/catalog.tsx` | Inventario/productos, clientes, categorías, kardex e historial de movimientos. |
| `src/components/sites/facturalaya/business.tsx` | Compras, proveedores, cuentas por pagar con filtros/ordenamiento/exportación, Caja Chica y Premium, turnos y POS Divisas. |
| `src/components/sites/facturalaya/specialized.tsx` | Flujos de Restaurante, pedidos, carta, guías, Hotel, Taller y ventas diarias rápidas. |
| `src/components/sites/facturalaya/module-workspace.tsx` | Formularios y reportes genéricos declarados en `module-config.ts`; comparte CRUD/estados para módulos administrativos y de consulta. |
| `src/components/sites/facturalaya/dashboard.tsx` | Inicio y reportes/tableros calculados localmente. |
| `src/components/sites/facturalaya/users.tsx` | Gestión de colaboradores, sucursales asignadas, permisos, PIN y auditoría administrativa. |
| Otros componentes del mismo directorio | `bank-accounts.tsx`, `payment-methods.tsx`, `print-settings.tsx` y `catalog-web.tsx` contienen las pantallas específicas de sus áreas. |
| `src/app/api/` | Rutas HTTP de sesión, estado, acciones, exportación, eventos en vivo y archivos. |
| `src/app/api/receivables-dashboard/route.ts` | Proyección administrativa de ventas con saldo entre sucursales/almacenes para Cuentas por Cobrar; omite líneas y datos de cliente que la lista no necesita. |
| `src/app/api/payables-dashboard/route.ts` | Proyección administrativa de compras recibidas de todas las sucursales/almacenes para Cuentas por Pagar; el XML UBL queda excluido. |
| src/app/api/dashboard/route.ts | Resumen mínimo de ventas, guías y saldos por pagar por sucursal para el Dashboard; solo administradores. |
| `src/lib/domain.ts` | Tipos compartidos de estado, entidades, acciones y resultados. |
| `src/lib/module-config.ts` | Definiciones y campos de módulos genéricos. |
| `src/lib/access-control.ts` | Áreas, permisos por operación y filtrado de estado visible. |
| `src/lib/server/auth.ts` | Alta inicial, inicio/cierre de sesión, cookies, contraseñas, permisos, PINes de Restaurante/Taller y bloqueo de intentos. |
| `src/lib/server/http.ts` | Respuestas JSON, validación de origen/tamaño y traducción de errores. |
| `src/lib/server/store.ts` | Apertura de SQLite, esquema y migraciones pequeñas, productos, ventas, stock, caja y transacción común. |
| `src/lib/server/modules.ts` | Reglas de dominio y persistencia de compras, proveedores, restaurante, hotel, taller, guías y otros módulos. |
| `src/lib/server/live.ts` | Revisión de eventos de SQLite y publicación a clientes SSE. |

Las rutas públicas `/catalog/[slug]` y `/carta/[id]` muestran catálogos/carta publicados. `/taller/seguimiento/[token]` valida un token aleatorio de 256 bits contra un hash SHA-256 y solo muestra número de orden, estado y fecha prometida. Los tokens no se exponen en el estado de la app ni en el respaldo; el hash permite revocarlos/renovarlos. Ninguna de estas rutas permite realizar pagos.

## Mapa de API

Todas las rutas dinámicas están bajo `src/app/api/`. Las respuestas JSON usan `Cache-Control: no-store`; las mutaciones validan origen y vuelven a validar permisos en servidor. La interfaz no es autoridad para autorización, sucursal, almacén ni stock.

| Método y ruta | Sesión / acceso | Propósito y efecto |
| --- | --- | --- |
| `GET /api/session` | Pública | Indica si falta crear el primer administrador y devuelve la sesión vigente, si existe. |
| `POST /api/setup` | Una sola vez; mismo origen | Crea el primer administrador local y abre sesión. Tras crear usuarios, la operación queda cerrada. |
| `POST /api/login` | Pública; mismo origen | Valida credenciales locales, limita intentos, establece cookie HttpOnly y publica invalidación `session` para que las pestañas abiertas recarguen identidad y permisos. |
| `POST /api/logout` | Mismo origen | Cierra el token de la cookie, publica invalidación `session` y limpia la sesión del navegador. |
| `GET /api/state` | Sesión vigente | Carga el estado de la sucursal/almacén permitido. Colaboradores quedan limitados a su asignación; al leer estado se ejecutan tareas locales de vencimiento de no-show y extensión de estadías. |
| `POST /api/actions` | Sesión, mismo origen y permiso por acción | Entrada común de mutaciones. Comprueba acceso, alcance, almacén, actor y PIN de tableta cuando aplique; ejecuta la acción como una transacción y publica invalidación SSE tras confirmar. |
| GET /api/dashboard | Solo administrador | Devuelve sucursales, ventas con pagos mínimos, notas de crédito/débito resumidas y saldos de compras por sucursal. Ajustes de venta y cuentas por pagar se recogen en todos los almacenes; no expone líneas de venta/compra ni archivos adjuntos. |
| `GET /api/receivables-dashboard` | Solo administrador | Consolida ventas con su historial de pagos mínimo entre sucursales y almacenes. Omite líneas, notas, direcciones y otros datos que no requiere Cuentas por Cobrar; los abonos siguen pasando por `/api/actions` con sucursal y almacén autorizados. |
| `GET /api/payables-dashboard` | Solo administrador | Consolida cuentas por pagar entre sucursales y almacenes; devuelve campos permitidos de compras para lista, detalle y pago, calcula saldos con notas vinculadas y excluye el XML UBL crudo. Los abonos siguen pasando por `/api/actions`, que autoriza la sucursal y almacén explícitos. |
| `GET /api/purchases-audit` | Solo administrador | Lee auditoría local de compras, pagos, archivo/restauración y altas de productos/categorías desde compras, con responsable y contexto de sucursal/almacén. No rellena eventos anteriores a la activación. |
| GET /api/cash-dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD | Solo administrador | Caja Chica y Premium consolidadas por sucursal y todos sus almacenes para un rango válido: ventas, pagos fechados, notas mínimas y movimientos con origen resuelto. Omite documentos fuente, líneas, datos de cliente y adjuntos. |
| `GET /api/live` | Sesión vigente | Canal SSE autenticado de invalidación; consulta `live_events` para sincronizar procesos que comparten el mismo SQLite. |
| `GET /api/users?view=…` | Solo administrador | Lista usuarios sin hashes, historial administrativo o candidatos a técnicos por sucursal. El personal de mesa y los técnicos con PIN se obtienen desde sus rutas separadas. |
| `POST /api/users` | Administrador y mismo origen | Crea/edita usuarios o los activa/desactiva, escribe auditoría y notifica cambios de sesión. |
| `GET /api/restaurant/staff` | Sesión con acceso Restaurante | Devuelve colaboradores activos habilitados para PIN en tableta compartida, limitados a la sucursal. |
| `GET /api/workshop/staff?branchId=…&permissionKey=…` | Sesión de la cuenta de tablet activa en esa sucursal | Devuelve solo técnicos asignados, activos, con PIN, permiso Taller de edición y permiso para la acción indicada (`workshop:save`, `workshop:transition` o `workshop:resolveWarrantyClaim`); no devuelve hashes ni intentos. |
| `GET /api/inventory/audit` | Permiso Inventario | Consulta historial de movimientos dentro de la sucursal y almacén autorizados. |
| `GET /api/inventory/consolidated?branchId=…` | Permiso Inventario; sucursal completa para administradores y almacenes asignados para colaboradores | Devuelve existencias y costo agregado por producto para la vista antigua de Inventario; no permite movimientos ni mutaciones. |
| `GET /api/exchange-rate?date=AAAA-MM-DD` | Sesión vigente | Consulta USD para la fecha solicitada; envía solo la fecha al proveedor configurado. No crea documentos ni modifica tasas guardadas. |
| `POST /api/supplier-ruc` | Sesión vigente, permiso Compras, mismo origen y `APIS_NET_PE_RUC_TOKEN` configurado en el servidor | Consulta opcional de razón social, dirección, ubicación y estado en APIS.NET.PE. Envía el RUC en el cuerpo de la solicitud y el token privado solo cuando el usuario pulsa el botón; no persiste datos de respuesta. No es validación oficial SUNAT. |
| `GET /api/export` | Solo administrador | Lee una instantánea SQLite coherente, incluye auditoría completa y descarga respaldo JSON v2 de hasta 25 MB; valida que el archivo pueda restaurarse, y responde 413/409 con la copia de datos si excede el límite o tiene datos incompatibles. Omite hashes de contraseñas/PIN/enlaces públicos, sesiones e intentos de acceso. |
| `POST /api/restore` | Administrador y mismo origen | Previsualiza un JSON v2 de hasta 25 MB o restaura tras confirmación escrita. Valida relaciones, configuración de negocio y firmas de adjuntos; guarda una copia privada junto a SQLite (por defecto `.data/restore-backups/`), reemplaza datos operativos transaccionalmente y conserva cuentas, permisos, sesiones y auditoría administrativa locales. |
| `GET /api/product-photo?id=…` | Sesión con producto visible, o catálogo/carta pública activa | Sirve foto de producto. Las variantes públicas solo permiten productos incluidos en la publicación activa. |
| `GET /api/client-photo?id=…` | Permiso Clientes y cliente visible | Sirve una foto privada sin caché pública. |
| `GET/POST /api/payment-methods/:id/qr` | Lectura: administrador, Ventas o Caja. Escritura: administrador y mismo origen | Consulta el QR privado de una forma de pago o guarda una imagen PNG/JPG con límite de tamaño. |
| `GET/POST /api/guides/:id/attachments` | Permiso Guías; POST también requiere mismo origen | Lista adjuntos de guía o agrega un sustentatorio a borrador, con validación de tipo, tamaño y sucursal. |
| `GET/DELETE /api/guides/:id/attachments/:attachmentId` | Permiso Guías; DELETE también requiere mismo origen | Descarga adjunto autorizado o lo elimina mientras la guía siga como borrador. |
| `GET/POST/DELETE /api/products/:productId/custom-fields/:fieldId/attachment` | Permiso Inventario; escritura requiere editar producto y mismo origen | Lee, reemplaza o elimina el adjunto privado de un campo personalizado, validando producto, almacén, extensión y firma del archivo. |

`/catalog/[slug]` y `/carta/[id]` son páginas públicas; las fotos públicas se resuelven mediante `/api/product-photo` con el identificador de catálogo/carta. La API no ofrece escritura pública, pagos, emisión fiscal ni carga de estado arbitrario.

## Lectura y escritura de datos

### Cargar estado

```mermaid
sequenceDiagram
  participant B as Navegador
  participant A as /api/state
  participant S as auth + access-control
  participant D as store.ts
  participant Q as SQLite
  B->>A: GET con cookie de sesión y sucursal/almacén
  A->>S: validar sesión y alcance
  A->>D: readState(sucursal, almacén)
  D->>Q: leer productos, ventas, movimientos y module_records
  Q-->>D: registros persistidos
  D-->>S: AppState solicitado
  S-->>A: estado limitado al usuario
  A-->>B: JSON no-cache
```

Administradores pueden pedir una sucursal y almacén; colaboradores quedan restringidos a la sucursal y almacenes asignados. Los filtros se vuelven a comprobar en el servidor. El navegador no es autoridad para permisos ni stock.

`stateForUser` también proyecta campos según permiso antes de responder. Quien no tiene Inventario ni Reportes no recibe costos de producto, costos por almacén, notas internas, adjuntos ni precios mínimos de producto/presentación; Compras recibe el costo actual necesario para proponer compras. Ventas conserva precio, stock, vencimientos y saldos de lotes para calcular disponibilidad, presentaciones y solo campos personalizados marcados para búsqueda; omite el código interno de cada lote. Guías conserva el peso unitario. El costo unitario de ventas históricas y la venta devuelta por una mutación se omiten para usuarios sin Inventario ni Reportes; los rechazos por precio mínimo no incluyen el importe. Reportes mantiene costos y registros de los módulos que alimentan sus vistas.

Con Reportes sin Inventario, el catálogo conserva el costo requerido por los informes y oculta notas internas, adjuntos privados, precio mínimo, plantillas de campos y enlaces de fotos; el endpoint de fotos exige además un permiso operativo relacionado con productos. Solo se envían valores personalizados buscables cuando la persona también tiene Ventas.

Reportes sin Ventas o Caja no recibe snapshots de cuentas bancarias guardados en ventas. Para imprimir recibos con cuentas, necesita el permiso operativo correspondiente.

Un colaborador con Reportes puede leer registros fuente de compras, notas de ajuste, guías, pedidos de restaurante, estadías/habitaciones y órdenes de taller para calcular sus reportes locales. Los módulos con ámbito de almacén respetan la sucursal y el almacén solicitados; estadías y habitaciones tienen alcance de sucursal. Las áreas adicionales del usuario conservan sus propios registros permitidos; datos globales ajenos como cuentas bancarias y medios de pago no se incluyen solo por tener Reportes.

### Consolidado de Dashboard

```mermaid
sequenceDiagram
  participant B as Dashboard de administrador
  participant A as GET /api/dashboard
  participant S as auth + store.ts
  participant Q as SQLite
  B->>A: Cookie de sesión
  A->>S: requireUser y comprobar rol admin
  alt No es administrador o no hay sesión
    A-->>B: 401 o 403 sin resumen
  else Administrador
    A->>Q: Leer sucursales activas
    A->>Q: Proyectar ventas, pagos mínimos, notas de ajuste y guías
    Q-->>A: IDs, fechas, importes, medio, vendedor, destino y estado local
    A-->>B: JSON no-cache para filtrar y consolidar
  end
```

La ruta omite líneas, archivos adjuntos, datos completos de cliente y configuración. Las notas de ajuste solo incluyen id, tipo, fecha, importe, sucursal y vendedor del documento relacionado. Los pagos de ventas solo incluyen importe y medio, sin referencia ni historial personal. El Dashboard de colaborador usa el estado ya filtrado por sucursal/almacén que entrega `/api/state`; solo recibe registros de guías cuando posee el permiso `guides`.

### Consolidado de Caja Chica

```mermaid
sequenceDiagram
  participant B as Caja Chica de administrador
  participant A as GET /api/cash-dashboard
  participant S as auth + store.ts
  participant Q as SQLite local
  B->>A: Solicitar rango desde/hasta
  A->>S: Validar sesión y rol admin; validar fechas
  alt Sin autorización o rango inválido
    A-->>B: 401/403/400 sin datos
  else Administrador autorizado
    loop Cada sucursal configurada
      A->>S: readState(sucursal)
      S->>Q: Leer ventas, pagos, notas de ajuste y movimientos de caja
      Q-->>S: Registros del estado solicitado
      S-->>A: Proyectar movimientos, pagos y ajustes mínimos
    end
    A-->>B: JSON no-cache con sucursal por movimiento
    B->>B: Filtrar sucursal, vendedor, moneda y período
    B->>B: Mostrar/exportar Caja Chica y Caja Premium
  end
  opt Falla la consulta en el cliente
    B->>B: «Todos» vacío; sucursal activa usa su estado local
  end
```

El endpoint descarta turnos, movimientos archivados/anulados y fechas fuera del rango. No devuelve datos completos de clientes, documentos de compra fuente, líneas ni adjuntos. La consolidación solo une sucursales almacenadas en la misma instalación; no sincroniza bases SQLite de otros hosts. El panel de apertura/cierre sigue limitado al turno del usuario en la sucursal activa.

Caja Chica Premium calcula el libro, los pagos fechados, las notas vinculadas y el crédito pendiente en PEN por defecto. En USD limita ventas, cotizaciones y notas a documentos con snapshot USD/tipo de cambio válido; convierte movimientos PEN enlazados a fuentes USD con esa misma tasa y conserva importes anotados directamente en USD. Movimientos sin una fuente USD y tasa válida no suman al reporte USD. Los valores guardados siguen normalizados a PEN donde aplica; cambiar la vista no modifica registros. Las fórmulas todavía no se han cotejado con actividad real del sistema fuente porque la cuenta observada no tenía transacciones.

### Ejecutar una operación

```mermaid
sequenceDiagram
  participant B as Pantalla
  participant A as /api/actions
  participant G as Autorización
  participant D as executeAction
  participant Q as SQLite
  participant L as live_events / SSE
  B->>A: POST JSON + cookie
  A->>G: origen, sesión, permisos, sucursal/almacén y PIN si aplica
  G->>D: acción normalizada + actor
  D->>Q: BEGIN IMMEDIATE
  D->>Q: validar y actualizar entidades enlazadas
  alt operación válida
    D->>Q: COMMIT
    D-->>A: resultado y estado actualizado
    A->>L: publicar cambio confirmado
    A-->>B: JSON con estado permitido
  else error de regla o persistencia
    D->>Q: ROLLBACK
    A-->>B: mensaje JSON y código HTTP
  end
```

`executeAction` centraliza operaciones de productos/ventas y delega registros de negocio a `executeModuleAction`. Las operaciones compuestas deben permanecer dentro de `transaction()`: por ejemplo, recibir compra ajusta stock, kardex y pago inicial/caja; cobrar una orden o estadía enlaza documento, pagos, inventario y caja; anular requiere reversar los efectos relacionados. Si una validación falla, SQLite revierte todos los cambios de esa acción.

La acción `recordPayment` para Cuentas por Cobrar valida que la venta siga vigente y pertenezca a la sucursal y almacén activos; compara el abono contra el total ajustado por notas de crédito/débito. En la misma transacción aumenta `Sale.paid`, agrega `SalePayment` con fecha, medio y referencia, y crea un ingreso de Caja Chica enlazado mediante `cashRecordId`. Tras confirmar, la invalidación SSE actualiza Cuentas por Cobrar, comprobantes, Dashboard y Caja. La página presenta el historial detallado disponible; pagos heredados sin movimientos guardados se identifican sin inventar una fecha o referencia.

La conversión de un prospecto CRM ganado crea la ficha de cliente y guarda su ID de vuelta en el prospecto dentro de la misma transacción. Requiere permisos de escritura en CRM y Clientes; POS puede seleccionar esa ficha desde el catálogo común de clientes. El permiso CRM por sí solo no entrega el catálogo privado de Clientes. La creación usa «Sin documento» hasta que un usuario complete la identidad.

## Persistencia

La ruta por defecto es `.data/botica.sqlite`; `BOTICA_DB_PATH` permite cambiarla. Compose fija `/app/.data/botica.sqlite` para producción y `/app/.data/dev.sqlite` para desarrollo, cada una en un volumen distinto. `db()` activa WAL, `busy_timeout=5000` y claves foráneas; crea tablas al abrir y aplica migraciones aditivas de columnas de usuario y de código/descripción de categoría que falten. SQLite se usa sin ORM y las llamadas son síncronas bajo Node. Ver [COMO-LEVANTAR.md](../COMO-LEVANTAR.md#9-docker) para conservar y respaldar datos en Docker.

| Tabla | Uso |
| --- | --- |
| `products`, `categories`, `clients` | Productos y clientes se serializan en JSON; categorías usan columnas de nombre, código y descripción. Las fotos pequeñas de producto y cliente se guardan como Data URL en su JSON, se eliminan del estado de lectura y se sirven por rutas privadas o públicas según el caso. |
| `sales`, `movements` | Comprobantes locales, asignaciones de lote y kardex. |
| `module_records` | Documentos y registros de módulos; `module` indica el tipo y `data` guarda el contenido JSON, junto con estado y timestamps. |
| `settings`, `counters` | Configuración general y secuencias locales. |
| `users`, `sessions`, `login_attempts`, `restaurant_pin_attempts`, `workshop_pin_attempts` | Cuentas locales, hashes de contraseña/PIN, sesiones y límites de intentos. La base guarda hash del token de sesión, no el token de cookie. |
| `user_audit`, `inventory_audit`, `sales_audit`, `purchase_audit` | Historial administrativo, cambios de inventario/ventas y operaciones de compras. Las altas rápidas desde compras escriben tanto la auditoría de inventario como el historial del módulo. |
| `guide_attachments`, `product_custom_field_attachments`, `payment_method_qrs` | Archivos binarios y metadatos asociados. |
| `live_events` | Secuencia breve para invalidación de estado entre procesos que comparten la misma base. |

Productos/ventas/clientes usan tablas dedicadas; la mayoría de los módulos de operación usa `module_records` y valida relaciones desde reglas de dominio. Sucursal, almacén y referencias se incluyen como campos de los datos de cada módulo. No todos esos enlaces tienen una clave foránea SQL; al agregar una operación nueva, validar existencia, estado y alcance en el servidor.

`transaction()` ejecuta `BEGIN IMMEDIATE`, confirma con `COMMIT` o revierte con `ROLLBACK`. Los errores de unicidad se traducen a conflicto de negocio. La restauración también usa una transacción y guarda antes un respaldo de recuperación privado; mantiene usuarios/sesiones del host y reemplaza solo datos operativos. El límite normal de cada acción debe ser una transacción corta; no mantenerla abierta durante lectura de archivos, espera de usuario o llamadas de red.

## Sesiones y autorización

- El primer administrador se crea localmente; después la ruta de configuración se cierra.
- El navegador recibe una cookie `HttpOnly`, `SameSite=Strict`, de 12 horas; `Secure` se añade bajo HTTPS.
- Contraseñas y PINes de Restaurante/Taller usan hash `scrypt` con sal. Las comparaciones usan tiempo constante; nunca se guardan PINes en órdenes o historial. En tablet compartida, avanzar orden, modificar presupuesto y resolver reclamo exige PIN del técnico autorizado para esa acción.
- Hay límite de diez inicios de sesión por correo en 15 minutos. PIN de Restaurante bloquea cinco fallos por 15 minutos; PIN de Taller bloquea cinco fallos por cinco minutos y limpia el contador al expirar o cambiar el PIN.
- Las escrituras validan origen y tipo/tamaño del cuerpo. La API vuelve a comprobar rol, módulo, acción, sucursal y almacén.
- `stateForUser()` filtra el estado antes de enviarlo al navegador. Un colaborador no recibe datos de sucursales/almacenes fuera de su asignación. Quien tiene Reportes, pero no Restaurante ni Taller, recibe los campos operativos de esos módulos que alimentan sus informes; la API oculta dirección, teléfono y seguimiento de Delivery, y teléfono de contacto de órdenes de Taller.
- El catálogo completo de clientes exige el permiso Clientes. En el directorio, Ventas recibe nombre, documento y dirección; Hotel recibe además los datos de huésped que usa en recepción; reportes sin permiso Clientes reciben datos mínimos para filtrar rankings. Las ventas conservan snapshots para sus comprobantes: usuarios con Ventas, Clientes u Hotel reciben esos datos; Reportes conserva solo la dirección que requiere el informe detallado y oculta correo, teléfono y distrito; Caja sin esos permisos recibe esos campos vacíos. El estado y la respuesta directa de acciones aplican el mismo filtro. Fotografías, notas internas, cuenta de detracción, teléfono fijo y otros campos quedan fuera de esos perfiles.
- La pantalla puede ocultar acciones, pero cada mutación vuelve a autorizarse del lado servidor.
- La referencia muestra un enlace de inicio remoto con token para usuarios. La copia no implementa autenticación por enlace mientras no se conozcan sus reglas de alcance y expiración; cada usuario usa su cuenta local.

No se deben incorporar credenciales de la cuenta web de Facturalaya a `.env`, Markdown, capturas ni la base local.

## Actualización entre pantallas y procesos

Después de una acción confirmada, `/api/actions` añade invalidación `state` a `live_events`; login, logout y cambios de usuarios publican `session` para recargar identidad y permisos en pestañas abiertas. `/api/live` entrega eventos SSE y revalida que la sesión siga activa cada 25 segundos. Los procesos Node consultan nuevas secuencias de SQLite cada segundo para notificar a sus propios clientes; así comparten cambios solo si abren el mismo archivo de base. La interfaz vuelve a pedir el estado permitido; el shell detecta ingresos Yape/Plin nuevos y muestra aviso interno a usuarios con permiso Caja. Si SSE cae, el shell reintenta/refresca y algunas pantallas independientes sondean cada 10 segundos.

Este mecanismo invalida estado; no es replicación ni sincronización entre archivos, máquinas o instalaciones.

## Importar, exportar y respaldar

Importadores de Excel/CSV/XML leen el archivo en la interfaz, enseñan una vista previa y envían datos ya seleccionados a la API. El servidor repite las validaciones de dominio y límite de filas. La lectura UBL de compras es local y no comprueba firma, CDR ni estado SUNAT.

`GET /api/exchange-rate?date=AAAA-MM-DD` requiere sesión. Envía solo la fecha a apis.net.pe y valida fecha reportada, USD, tasas, rangos y origen declarado; la consulta upstream expira en 7 segundos y Next.js mantiene caché por 15 minutos. Devuelve tasa de compra/venta, fecha y origen. No transmite datos del comprobante ni consulta directamente a SUNAT.

`POST /api/supplier-ruc` requiere sesión, permiso Compras, mismo origen, un RUC de 11 dígitos y `APIS_NET_PE_RUC_TOKEN`. Al pulsar la búsqueda, el servidor envía el RUC al endpoint de terceros APIS.NET.PE con el token en `Authorization: Bearer`; la llamada expira en 7 segundos y no guarda la respuesta localmente. La interfaz valida que el RUC de respuesta coincida y precarga campos editables en la compra o alta de proveedor. No actualiza un proveedor maestro desde la ficha de compra, no consulta directamente SUNAT y no confirma vigencia fiscal ni autenticidad de CPE. Revisa la [documentación del proveedor](https://www.apis.net.pe/consultar-dni-ruc.html) y la configuración local en [COMO-LEVANTAR.md](../COMO-LEVANTAR.md).

### Convención monetaria de ventas

`Product.priceCurrency` define la moneda de `price`, `minPrice`, presentaciones y precios alternativos; productos históricos sin el campo se leen como PEN. `cost` y costos por almacén siguen siendo PEN, independientes del precio de venta. Cada `SaleItem` conserva `catalogPriceCurrency` y, para USD, `catalogPriceExchangeRate`; el valor de línea y los totales permanecen en PEN. La venta manual usa el T.C. del documento si es USD y exige `priceExchangeRate` para catálogo USD con documento PEN. Restaurant convierte primero a PEN con el T.C. de su sucursal y pasa el importe normalizado a `createSale`. Taller convierte repuestos USD con la tasa de su configuración por sucursal y conserva importe nativo/moneda/tasa en cada línea de la orden; el presupuesto e inventario permanecen en PEN. Hotel convierte servicios de catálogo USD con su tasa por sucursal y conserva moneda/importe/tasa en cada estadía; las tarifas por noche permanecen PEN.

`Sale` conserva subtotal, IGV, total, abonos, precios de línea, efectivo recibido y vuelto normalizados a PEN. Cliente, documento, dirección, correo, teléfono y distrito/UBIGEO se guardan como snapshots opcionales del comprobante para mantener su impresión histórica aunque cambie la ficha del cliente. `currency` y `exchangeRate` son snapshots para presentar el mismo documento en PEN o USD. Si la tasa USD se consulta externamente y se conserva, `exchangeRateDate` y `exchangeRateSource` guardan la fecha y el origen reportados; editar manualmente la tasa elimina esa atribución. Las ventas manuales en USD convierten precios y pagos iniciales en el servidor antes de validar precio mínimo, stock, IGV y caja. `initialPayments` admite 2–8 partes del pago inicial; cada parte conserva monto, método, referencia y, si es efectivo, recibido/vuelto. El servidor vuelve a validar importes y suma en moneda de documento, asigna cualquier centavo residual de conversión, y crea los cobros enlazados a Caja dentro de la misma transacción que la venta. Anular revierte los cobros registrados por parte. ICBPER de ventas directas, pedidos regulares de Restaurante y servicios de Hotel se persiste por línea (`icbperUnits`, `icbperRate`, `icbperAmount`) y como `icbperTotal` en la venta; se suma a `total` pero queda fuera de `subtotal` y `tax`. La tarifa local vigente se fija en S/ 0.50 por bolsa desde 2023; no se declara ni paga SUNAT. Caja registra el importe neto aplicado a la venta, no el efectivo bruto entregado. Los abonos posteriores de Cuentas por Cobrar se capturan en PEN. Los pedidos de restaurante llegan a `createSale` ya normalizados a PEN y habilitan el snapshot de moneda de restaurante para evitar una segunda conversión; los pedidos regulares de Restaurante guardan snapshot ICBPER desde el alta, también en Delivery y adiciones; los combos de precio fijo conservan el cargo por componente seleccionado y lo suman aparte del precio del combo; Taller suma ICBPER de repuestos marcados a la orden y al recibo local fuera de la base IGV, con snapshot por unidad y sin recargos retroactivos a órdenes antiguas; Hotel conserva las unidades, tarifa y monto ICBPER por servicio en la estadía y el recibo local; requiere cantidades enteras, queda fuera de subtotal/IGV y las estadías históricas sin snapshot no reciben cargos retroactivos. El recibo y el reporte detallado presentan moneda/tasa del documento e ICBPER por separado; dashboard, saldos, caja y rankings permanecen en PEN. Una factura o boleta originada desde cotización guarda `quoteId`; dentro de `transaction()` el servidor valida estado, sucursal y almacén, rechaza vínculos activos duplicados y bloquea anular la cotización mientras siga vigente su venta. La conversión precarga la información local y vuelve a validar catálogo, precio mínimo y stock al emitir. Este vínculo entre módulos es una integración local y queda pendiente confirmarlo en la aplicación de referencia.

Las compras aceptan documentos PEN y USD. En USD, el tipo de cambio PEN/USD se ingresa manualmente o se consulta de forma opcional por fecha del documento desde `/api/exchange-rate`; cuando se consulta, se guardan la tasa, la fecha y el origen reportados por el proveedor externo. El valor inicial de referencia no se acepta sin confirmación explícita; el selector de productos permanece desactivado para impedir costos sugeridos basados en esa tasa provisional. Si el usuario edita la tasa, el registro deja de atribuirla a esa cotización. Totales, descuentos fijos, cargos, abonos, costos por línea e IGV se conservan en la moneda original para presentar el comprobante; el servidor convierte a PEN antes de registrar inventario, costo promedio, Caja Chica y cuentas por pagar. Las notas vinculadas ajustan el saldo PEN, aunque tengan una tasa documental propia. Los reportes detallados exponen moneda/tasa y total documental además del equivalente PEN; resúmenes y saldos permanecen en PEN. La tasa usada en cada documento no pretende conciliar diferencias de cambio al pagarlo. Cada pago inicial y abono conserva `cashRecordId` para abrir desde el historial de la compra su egreso local asociado y muestra el equivalente PEN asentado; los registros antiguos sin ese campo no se enlazan retroactivamente.

El respaldo JSON v2 se genera desde una única instantánea de lectura SQLite con registros, asignaciones de lotes de ventas, auditorías, contadores y adjuntos codificados; omite hashes y datos de sesión. Exportación y restauración comparten un límite de 25 MB; el servidor rechaza antes de descargar un JSON que exceda el tamaño importable. Administración permite validar y previsualizarlo, y restaurar los datos operativos y la configuración del negocio después de una confirmación escrita. La importación es transaccional, valida relaciones, configuración y firmas de adjuntos, conserva las cuentas, permisos, sesiones y auditoría administrativa del host, y guarda antes una copia privada de recuperación junto a la base SQLite (por defecto en `.data/restore-backups/`). Si el JSON es demasiado grande, usa una copia completa de la carpeta de datos configurada, incluidos los archivos auxiliares SQLite; instrucciones en [COMO-LEVANTAR.md](../COMO-LEVANTAR.md).

### Detracción de productos

`Product.detraccionCode` guarda el identificador del Catálogo 54. El selector muestra código y descripción, sin tratar el código como porcentaje; las tasas y condiciones se publican por separado en los anexos del SPOT. La réplica aún no calcula ni retiene detracciones.

## Guía para cambios nuevos

1. Añadir el tipo de dominio y la definición de módulo si corresponde.
2. Crear captura y vista previa en componentes; no confiar en validaciones del navegador.
3. Autorizar la operación y el alcance en la ruta/API y en la regla del servidor.
4. Implementar la mutación dentro de `executeAction`/`executeModuleAction` con una única transacción para todos sus efectos.
5. Guardar instantáneas históricas necesarias (nombre, precio, impuesto, usuario, almacén) en el registro que se crea.
6. Publicar invalidación después del commit y mostrar estado/error en las pantallas enlazadas.
7. Actualizar `FLUJOS-MODULOS.md`, la matriz de alcance y este documento cuando cambie arquitectura o límites.

Antes de cambiar una API de Next.js, consultar la guía instalada en `node_modules/next/dist/docs/`, como indica `AGENTS.md`.

## Límites técnicos conocidos

- Una sola SQLite local por instalación; no hay réplica multi-host, cola distribuida ni sincronización cuando los archivos difieren.
- Esquema mixto: algunas entidades están normalizadas y otras se serializan como JSON. Los cambios de forma suelen requerir lógica compatible con registros históricos.
- La importación JSON v2 conserva cuentas, permisos, sesiones y auditoría administrativa locales; para mover también esos datos o recuperar SQLite completo se requiere una copia de `.data`. Respaldos JSON v1 no son compatibles con la restauración actual.
- Emisión fiscal, bancos, WhatsApp/push, IA, consulta SUNAT y notificaciones externas requieren integraciones autorizadas aún no configuradas.
- La equivalencia visual e interacción de algunos estados todavía necesita cotejo documentado contra la fuente.
