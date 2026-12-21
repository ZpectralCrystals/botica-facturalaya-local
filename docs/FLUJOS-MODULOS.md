# FacturalaYa local: módulos y flujos

Documento operativo de la réplica en `src/`. Describe flujos que la aplicación local ejecuta hoy y separa claramente las pantallas que necesitan un proveedor externo. La referencia remota se inspeccionó en modo de solo lectura; sus credenciales y datos no se usan en esta copia.

**Alcance vigente al 14/12/2026:** SUNAT/SIRE, WhatsApp y bancos/billeteras externas quedan solo documentados por instrucción del usuario. No implementarlos ni activarlos; no solicitar credenciales ni bloquear por ellos el cierre local. Sus pantallas y registros manuales permanecen. [Mapa de conexiones y diagramas](MAPA-INTEGRACIONES-EXCLUIDAS.md) · [Próximos recorridos locales](CONTINUIDAD.md).

## Arquitectura

```mermaid
flowchart LR
  U[Usuario en navegador] --> N[Next.js: App Router]
  N --> A[API local: sesión y acciones]
  A --> V[Validación de dominio]
  V --> T[Transacción SQLite]
  T --> P[Productos, lotes y stock]
  T --> S[Ventas y pagos]
  T --> R[Registros de módulos]
  N --> C[Componentes React por módulo]
  C --> A
```

- Interfaz: `src/components/sites/facturalaya/`.
- Rutas: `src/app/sys/[[...path]]/page.tsx` y catálogo `src/lib/module-config.ts`.
- Dominio: `src/lib/domain.ts`.
- Escrituras y reglas atómicas: `src/lib/server/store.ts`, `src/lib/server/modules.ts`.
- Base local: `.data/botica.sqlite` (cambiar con `BOTICA_DB_PATH`).
- `/api/live` transmite invalidaciones SSE sin contenido de negocio; cada cliente solicita su propio estado autorizado después del aviso. El registro de eventos en SQLite sincroniza procesos Node que comparten el mismo archivo de base de datos; cada sesión vuelve a pedir su estado autorizado. Instancias con bases aisladas o en otro host no comparten cambios.
- `module_records` conserva datos JSON tipados por módulo; ventas, productos, clientes y movimientos usan tablas propias. `readState` limita registros operativos y configuraciones por sucursal a la sucursal activa; las operaciones de almacén se restringen además al almacén seleccionado. Cada sucursal contiene almacenes; el producto conserva saldo, lotes y costo promedio por almacén y un total compatible por sucursal. Sesiones de colaboradores incluyen sucursal y almacenes autorizados.

## Enlaces directos entre módulos

La ruta App Router lee `searchParams` en el servidor y entrega IDs a la pantalla local. Cada ID se valida contra los registros cargados antes de abrir un detalle o formulario; abrir un enlace no ejecuta una operación.

| Ruta local | Parámetro | Resultado |
|---|---|---|
| `/sys/gestiondecomprasdashboard` | `purchaseId` | Abre la compra seleccionada. |
| `/sys/cuentasporpagar` | `purchaseId` | Abre la compra del saldo seleccionado; los enlaces llevan sucursal y almacén de origen. |
| `/sys/cajachica` | `movementId` | Filtra el movimiento y ajusta período, sucursal, pestaña, moneda y tipo. |
| `/sys/posdivisas` | `exchangeId` | Abre el registro de cambio seleccionado. |
| `/sys/reportedocumentos` | `saleId` | Abre el comprobante local. |
| `/sys/client` | `clientId` / `campos=1` | Abre ficha de cliente o muestra campos personalizados. |
| `/sys/documentoelectronico/index/01/nuevo` o `/03/nuevo` | `cotizacion` | Precarga cliente, moneda, tasa, líneas, descuento y notas de una cotización vigente. |
| `/sys/restaurantepedidos` | `orderId` | Abre el pedido seleccionado. |
| `/sys/restaurante` | `mesa` | Inicia un pedido asociado a la mesa seleccionada. |
| `/sys/hotel` | `bookingId` / `paymentBookingId` | Abre ficha o formulario de abono; CxC selecciona según permiso. |
| `/sys/taller` | `workshopId` / `paymentWorkshopId` | Abre ficha o formulario de abono; CxC selecciona según permiso. |
| `/sys/tallercitas` | `appointmentId` | Filtra la cita de origen vinculada con una orden del taller. |

Cuando un enlace incluye `branchId` y `warehouseId`, la aplicación carga ese contexto antes de montar el módulo. Los enlaces directos de recibos desde Hotel y Taller, el recorrido cita↔orden y los enlaces desde pagos de ventas, compras, Hotel y Taller a Caja preservan el contexto de origen. En CxC, el número del comprobante abre el recibo con sucursal y almacén de origen, incluso en el consolidado administrativo. En CxP, el número abre la compra que generó el saldo y conserva su sucursal/almacén, incluso en el consolidado administrativo. Desde el detalle de un comprobante, quien puede editar Clientes abre la ficha del cliente enlazado por ID; el botón se oculta si falta permiso o el vínculo. Un colaborador solo puede cargar un enlace contextual si la sucursal y el almacén pertenecen a su asignación; el servidor vuelve a validar los datos autorizados.

## Mapa de integración operativa

```mermaid
flowchart LR
  U[Usuario, sucursal, almacén y permisos] --> OP[Operación autorizada]
  ADM[Administración local] --> OP
  INV[Inventario, lotes y costo por almacén] <--> KAR[Kardex e historial]
  OP --> COM[Compras y notas de proveedor]
  COM -->|Recepción| INV
  COM -->|Pago inicial o abono| CASH[Caja Chica]
  COM --> PAY[Saldo de proveedor]
  PAY -->|Abonos enlazados| CASH
  OP --> SALE[POS y ventas locales]
  SALE -->|Descuento FEFO| INV
  SALE -->|Cobros| CASH
  CRM[CRM local] -->|Ganado + permisos CRM y Clientes| CLIENTS[Clientes]
  CLIENTS -->|Ficha disponible para ventas| SALE
  OP --> REST[Pedido, mesa, cocina o Delivery]
  REST -->|Cobro local| SALE
  REST -->|Consumo de productos| INV
  OP --> HOTEL[Reserva y estadía]
  HOTEL --> HBAL[Saldo operativo de estadía]
  HBAL -->|Adelanto/abono| CASH
  HBAL -->|Saldo cero: check-out| SALE
  OP --> WORK[Taller y órdenes]
  WORK -->|Repuestos según etapa| INV
  WORK --> WBAL[Saldo operativo de orden]
  WBAL -->|Abono| CASH
  WBAL -->|Saldo cero: entregar| SALE
  SALE -->|Saldo pendiente del comprobante| AR[Cuentas por cobrar]
  OP --> GUIDE[Guías y traslados]
  GUIDE -->|Traslado interno enlazado| INV
  OP --> FX[POS Divisas]
  FX -->|Compra/venta de moneda| INV
  INV --> REP[Reportes, libros y consultas locales]
  CASH --> REP
  SALE --> REP
  SALE -->|Boletas vigentes por fecha, sucursal y almacén| SUM[Borrador local de resumen de boletas]
  SUM --> REP
  COM --> REP
  CRM -. campañas en borrador; sin envío .-> OP
  WEB[Catálogo público] -. lectura de productos activos .-> INV
```

El mapa representa enlaces locales: stock, pagos, cuentas y reportes usan la misma base SQLite dentro de la instalación. La anulación de una operación aplica sus reversos mediante las reglas de cada módulo. CRM prepara datos, pero no envía mensajes; el catálogo solo lee precios y productos activos; los documentos no son comprobantes fiscales. Las conexiones entre instalaciones con bases distintas y los proveedores externos se detallan como pendientes abajo.

## Acceso y datos

```mermaid
flowchart TD
  A[Abrir /sys/login] --> B{¿Hay administrador local?}
  B -- No --> C[Crear cuenta local con correo y contraseña propios]
  B -- Sí --> D[Ingresar correo y contraseña locales]
  C --> E[Crear sesión HttpOnly inicial]
  D --> F[Validar credenciales y crear sesión]
  F --> G[Publicar invalidación SSE de sesión]
  G --> H[Otras pestañas revalidan identidad y permisos]
  E --> I[Cargar estado SQLite]
  F --> I
  I --> J[Operar módulos]
```

La cuenta web de FacturalaYa no autentica el clon. La contraseña local se almacena como hash; no se exporta ni puede recuperarse desde SQLite. Si se olvida, se puede restablecer desde una terminal local con `npm run admin:reset-password`; el comando cierra las sesiones anteriores de esa cuenta. La sesión expira a las 12 horas y las acciones requieren sesión autenticada.

Administradores eligen sucursal y almacén en la barra superior. Cada colaborador tiene una sucursal y uno o más almacenes asignados; el servidor limita estado, lecturas y acciones a esa asignación. Para operar, colaboradores con Ventas reciben lectura de condiciones de pago y formato de recibo; Caja recibe lectura del formato que imprime la constancia de POS Divisas; Hotel recibe lectura de las reglas del hotel. La configuración permanece solo para administradores. Una sucursal con productos de POS Divisas vinculados no se puede archivar para evitar dejar esos productos reservados sin una ubicación activa.

## Flujos de inventario y ventas

### Productos, lotes y kardex

```mermaid
flowchart TD
  A[Crear producto o servicio] --> B{¿Controla lotes?}
  B -- Sí --> C[Ingresar lote y vencimiento]
  B -- No --> D[Producto sin lotes]
  C --> E[Stock inicial y movimiento de entrada]
  D --> E
  E --> F[Ingreso o salida manual]
  F --> G[Actualizar existencias y kardex]
  G --> H[Alertar stock bajo]
```

El stock no se cambia editando el producto: se registra mediante movimientos para conservar el kardex. Las ventas descuentan primero lotes vigentes con FEFO (próximo a vencer, primero en salir). Un producto servicio no afecta existencias. El catálogo permite importar hasta 200 productos nuevos desde `.xlsx` o `.csv`, con vista previa y confirmación atómica; acepta encabezados Código, Nombre y Precio venta como mínimos, asocia categorías ya creadas y cancela el lote completo ante duplicados o filas inválidas. La plantilla descargable documenta columnas opcionales de precio mínimo de venta, costo, unidad, stock, stock mínimo, IGV, detracción, peso en kg, ICBPER, lotes y vencimientos. También exporta el catálogo y actualiza hasta 200 productos existentes por código, con vista previa, celdas vacías que preservan valores y confirmación atómica; los cambios no alteran stock, lotes ni presentaciones.

El catálogo de afectación observado en la ficha fuente contiene 10–16, 20, 30–36, 40 y la opción 7152 rotulada «Gravado - ICBPER»; los códigos y la casilla ICBPER se guardan y viajan por plantillas/importación/exportación. La referencia no tenía productos, así que no se pudieron cotejar los cálculos. En la réplica, POS/ventas directas y pedidos regulares del Restaurante admiten los tipos 10 (gravado), 20 (exonerado) y 30 (inafecto); si el producto tiene activada la casilla ICBPER, se añade S/ 0.50 por cada unidad base entera al total y se guarda el importe por línea, separado de la base IGV. Las presentaciones cuentan unidades base, por ejemplo bolsas por paquete. El servidor repite la validación. El POS y el selector de productos para documentos locales avisan cuando excluyen artículos por afectaciones aún no admitidas. Los pedidos guardan snapshot por línea; el importe entra en pedido, cobro, adición Delivery y reverso por anulación. ICBPER de combos se calcula por cada componente seleccionado y se suma aparte del precio fijo. Los servicios de Hotel marcados ICBPER ahora guardan unidades, tarifa y monto por línea de estadía y recibo, con cantidades enteras y sin aplicar cargos retroactivos a estadías antiguas; Taller suma ICBPER por cada unidad entera de los repuestos marcados, guarda snapshot en la orden y lo excluye del subtotal e IGV del recibo local. Las órdenes históricas sin snapshot no reciben un cargo retroactivo. También siguen pendientes 11–16, 31–36, 40 y la opción 7152 de la ficha, que se trata como código tributario distinto. Compras usa selección fiscal independiente por línea (10/20/30) basada en el documento del proveedor; no hereda como verdad la afectación de venta del producto. La clasificación local no genera ni autoriza comprobantes SUNAT ni declara/paga el impuesto. El importe unitario vigente desde 2023 es S/ 0.50 y no forma parte de la base IGV, según [orientación ICBP de SUNAT](https://www.gob.pe/7941-impuesto-al-consumo-de-las-bolsas-de-plastico-icbp) y [Ley 30884 publicada por El Peruano](https://cdn.www.gob.pe/uploads/document/file/2780692/Ley%20N%C2%B0%2030884%20que%20regula%20el%20pl%C3%A1stico%20de%20un%20solo%20uso%20y%20los%20recipientes%20o%20envases%20descartables.pdf?v=1643035286#page=4). SUNAT prescribe consignar denominación/sigla ICBPER e importe total en el comprobante; la réplica solo imprime documentos locales, según [Reglamento de Comprobantes de Pago](https://www.sunat.gob.pe/legislacion/comprob/regla/capituloIII.pdf#page=5).

El buscador de inventario permite acotar el texto a Código, Marca, Detalle interno o a un campo personalizado del producto; «Sin filtro» conserva la búsqueda general por nombre, código, marca, presentaciones y campos marcados como buscables. Los campos de destino/tiempo de preparación de Restaurante se ofrecen únicamente si están configurados como campos personalizados locales. La barra sigue la jerarquía observada: búsqueda/columnas/historial/campos/alta, grupo de operaciones de stock, menú «Más acciones» independiente y reporte de movimientos del mes actual. El menú fuente ofrece Kardex, categorías, importación, actualización y exportación; la réplica agrupa esos accesos y añade plantilla y vista de archivados. Al entrar a Archivados queda un botón visible para volver a activos.

En el inventario moderno, el enlace «Versión anterior» abre la ruta legacy; Producto, Stock, Precio compra y Precio ordenan desde sus encabezados; la lista admite navegación de filas con ↑/↓ y Enter abre la ficha. El estado sin productos ofrece crear o importar desde Excel. El valor local de Precio compra se basa en el costo promedio PEN porque la cuenta de referencia no tenía productos para cotejarlo. La ruta antigua `/sys/producto/listaproductos` ya abre el inventario local con el título «Lista de Artículos», aviso de compatibilidad y enlace al módulo actual. Incluye los filtros fuente Producto/Servicio y Almacén, con «Todos los almacenes» como valor inicial; administradores ven la sucursal y colaboradores solo los almacenes asignados. La fila de operaciones legacy muestra Registro, Ingresos, Salidas, Traslados, Transformación, Importar y Actualizar en lote. Stock/costo se agregan en servidor; las vistas de otro almacén o consolidadas quedan de solo lectura y la selección del almacén activo habilita operaciones. «Show» ofrece 10/25/50/100/300 filas; «Filter» busca los artículos y el panel solo muestra los filtros de almacén y tipo del origen. Los encabezados del inventario legacy ordenan ascendente/descendente según la columna; cuando el dato de origen no existe localmente, la celda queda como «—». «EXP. VISTA» exporta todos los artículos filtrados, no solo la página actual; «Exportar Excel» usa el alcance seleccionado. El selector de las 26 columnas reproduce el conjunto visible inicial (ID Almacén, Producto/Servicio, Unidad, Costo, Precio Venta, Stock y Acción) y deja mostrar u ocultar cada campo. Las columnas de costo usan el costo unitario local. Tiene accesos rápidos a Boleta, Factura, Nota de Venta, Cotización y Dashboard; los cuatro de ventas se muestran solo con permiso Ventas. Falta confirmar la semántica de las exportaciones «SUCURSAL» y «TODO» con datos de prueba autorizados.

Archivar un producto lo retira de nuevas ventas y deja visibles sus existencias e historial en la vista **Archivados**. Desde ahí se puede restaurar; el producto vuelve al inventario activo con sus saldos, lotes y movimientos intactos. El estado del producto es común a todas las sucursales; el stock y los lotes siguen separados por almacén. La acción de restaurar está separada en los permisos de Inventario.

El historial de Inventario registra altas, ediciones, archivo/restauración de productos, ajustes manuales, traslados y transformaciones con responsable, fecha, producto y detalle. Administradores pueden consultar una sucursal y almacén, todos los almacenes de una sucursal o el consolidado global; sucursal/almacén se aplican en SQLite antes de leer los 2.000 eventos más recientes de ese alcance. Búsqueda, rango de fechas y paginación operan sobre esos eventos; el CSV incluye sucursal y almacén por fila. El nombre del producto abre su ficha dentro de la sucursal y almacén registrados por el evento. Colaboradores consultan solo la sucursal y el almacén autorizados. Ventas, compras y otros módulos mantienen sus propias bitácoras; sus eventos no se duplican en este historial. La pantalla también enlaza al reporte Kardex. El historial local no reconstruye eventos anteriores a su registro.

```mermaid
flowchart TD
  A[Auditoría de Inventario] --> B{Rol}
  B -- Administrador --> C[Elegir sucursal y almacén]
  B -- Colaborador --> D[Usar alcance autorizado]
  C --> E[Filtrar en SQLite y tomar últimos 2.000]
  D --> E
  E --> F[Buscar, filtrar fechas y paginar]
  F --> G[Exportar CSV con ubicación]
  F --> H[Abrir ficha en contexto de producto]
  F --> I[Ir a reporte Kardex]
```

```mermaid
flowchart LR
  A[Producto activo] --> B[Archivar]
  B --> C[Ocultar de ventas y operaciones]
  C --> D[Conservar stock, lotes e historial]
  D --> E[Vista Archivados]
  E --> F[Restaurar con permiso de Inventario]
  F --> A
```

El catálogo admite hasta 30 campos personalizados tipados (texto corto/largo, número, lista simple, lista múltiple, relación a otros productos, sí/no, fecha y adjunto), con nombre único, búsqueda, obligatoriedad y visibilidad en venta. Los campos se editan desde **Campos personalizados**, se capturan en la ficha del producto, se pueden buscar desde inventario/POS y aparecen como instantánea en el comprobante local si están marcados para venta. La lista múltiple valida sus opciones en servidor; las relaciones guardan IDs de productos existentes, excluyen la relación al mismo producto y muestran nombre/código en búsquedas y documentos. Se pueden guardar hasta 50 esquemas propios como plantillas reutilizables; aplicar una conserva los identificadores para mantener los valores existentes cuando coinciden. Además, hay rubros predefinidos cotejados visualmente en origen: Motos y repuestos, Farmacia, Ropa y calzado, Ferretería, Celulares, Tecnología y Otros. Cada rubro añade campos al esquema en edición, sin sustituirlo; sus IDs son estables. Las opciones de lista se precargan con los ejemplos visibles (no se observó el catálogo completo) y quedan editables; los valores locales de búsqueda, obligatoriedad y visibilidad en venta son aproximaciones configurables, porque no se guardó ni observó una configuración activa de origen. Guardar una plantilla no altera el esquema activo hasta guardar los campos. Plantilla XLSX, importación, actualización y exportación incluyen columnas personalizadas; actualización con celda vacía conserva el valor anterior. XLSX/CSV separa listas por «|» y exporta relaciones por código de producto; la importación resuelve relaciones por código o nombre único existente. La ficha acepta una foto PNG/JPG/WebP de hasta 5 MB y la comprime en el navegador a WebP de máximo 256 KB antes de guardarla; se conserva con el producto y aparece en catálogo, POS y catálogo público publicado. Los campos personalizados también admiten un adjunto privado PDF/JPG/PNG/WebP por producto y campo: máximo local de 8 MB por archivo y 25 MB por producto, con descarga autenticada para usuarios de Inventario y contenido incluido en el respaldo exportado. Excel muestra el nombre, pero no importa ni adjunta el archivo. Los límites de adjuntos aún requieren cotejo con origen.

```mermaid
flowchart TD
  A[Editar campos o añadir rubro] --> B[Guardar esquema de inventario]
  B --> C[Crear o editar producto]
  C --> D{Tipo del campo}
  D -->|Lista múltiple| E[Validar opciones seleccionadas]
  D -->|Productos relacionados| F[Validar IDs y excluir el producto actual]
  D -->|Texto, número, fecha o sí/no| G[Validar formato y obligatoriedad]
  D -->|Adjunto| H[Subir archivo privado]
  E --> I[Guardar valor en producto]
  F --> I
  G --> I
  H --> J[Guardar binario privado del producto]
  I --> L[Si es buscable: inventario y POS]
  I --> M[Si se muestra en venta: copiar instantánea al comprobante local]
  I --> N[XLSX/CSV: exportar y reimportar]
```

Cada almacén mantiene su saldo, lotes y costo promedio. El producto puede tener presentaciones de venta con código propio, unidad, precio y factor de conversión; el comprobante conserva cantidad y unidad vendidas mientras inventario, lotes y kardex descuentan el equivalente en unidad base. La unidad base y la unidad de presentación se eligen de un catálogo, y se conserva el valor de registros anteriores que ya usaban una unidad local. La venta, compra recibida, consumo de repuestos del taller, ingreso/salida manual, anulaciones y ajustes de venta usan el almacén activo. Los datos históricos por sucursal se leen como saldo del almacén principal; primera escritura materializa ese saldo sin duplicarlo. Administradores cambian sucursal y almacén; colaboradores solo pueden operar almacenes asignados.

La ficha incluye **Multi-precio**: puede activarse para que caja elija entre el precio estándar y opciones con nombre e importe (por ejemplo, Mayorista o VIP). Cada venta guarda el nombre de la opción elegida como instantánea. El precio se puede ajustar en la línea de venta, igual que el precio estándar. En la referencia, el editor divide datos en General, Lotes, Presentaciones, Multi-precio e Imágenes; permite alternar Multi-precio, muestra el precio estándar y compara cada precio alternativo por nombre e importe. General incluye precio mínimo; el servidor local rechaza precios unitarios inferiores al mínimo del producto o de la presentación y también exige que los precios configurados respeten el mínimo. La plantilla y los flujos de importación, actualización y exportación de inventario incluyen este valor. En la referencia, presentaciones tienen nombre, código, unidad de venta de catálogo, factor de unidades base, precio con IGV y mínimo opcional; la vista previa muestra su conversión. La copia refleja esos campos y usa catálogo de unidades en la ficha base y las presentaciones. El catálogo fuente estaba vacío, así que aplicación combinada en una venta real sigue sin observarse. En la copia, elegir una presentación mantiene su propio precio y oculta las opciones multi-precio de esa línea.

La ficha fuente muestra moneda (Soles o Dólares Americanos), detracción con códigos SUNAT, peso (Kg), casilla ICBPER y selector de afectación. El Catálogo 07 contiene los tipos 10–16, 20, 30–36 y 40; 7152 pertenece al Catálogo 05 como tributo «Impuesto al Consumo de las bolsas de plástico». La réplica conserva la etiqueta de origen «Gravado - ICBPER», pero ahora aclara esta distinción en la ficha; el cargo por bolsa sigue dependiendo de la casilla ICBPER separada. Fuentes: [Catálogo 07 SUNAT](https://www.sunat.gob.pe/legislacion/superin/2014/anexo8-300-2014.pdf#page=4) y [Catálogo 05 SUNAT](https://www.sunat.gob.pe/legislacion/superin/2019/anexo-244-2019.pdf#page=9). Al cambiar el producto a dólares, los importes de compra, venta y mínimo muestran US$; no se guardó el formulario. La réplica guarda e importa/exporta detracción, peso, casilla ICBPER y los códigos observados 10–16, 20, 30–36, 40 y 7152. POS/ventas directas y pedidos regulares de Restaurante, incluido Delivery, calculan ICBPER por unidad base: S/ 0.50 por bolsa, separado del IGV, con líneas enteras y snapshot en PEN aunque el comprobante se muestre en USD. Hotel ahora suma ICBPER en servicios marcados, exige cantidad entera y conserva unidades/tarifa/monto en la estadía y el recibo; estadías históricas no reciben cargos retroactivos; Taller calcula ICBPER para repuestos marcados con cantidades enteras y snapshot en la orden/recibo. Operaciones gratuitas, exportación y detracción aún no se calculan ni retienen. En compras, la afectación 10/20/30 se elige por línea desde el documento de proveedor y no depende de la clasificación de venta. La moneda por producto ya se conserva como `priceCurrency` (PEN por omisión para registros antiguos). Afecta precio estándar, mínimo, presentaciones y precios alternativos; `cost` y costo promedio por almacén permanecen en PEN. Ventas directas/POS convierten el precio y el mínimo al documento elegido, requieren T.C. al cruzar PEN/USD y guardan moneda/tasa de catálogo por línea junto al importe contable PEN. Restaurant convierte el precio nativo a PEN antes de guardar el pedido, valida la tasa configurada y conserva el snapshot; el menú público muestra la moneda de origen y la carta del restaurante convierte a su moneda configurada. XLSX/CSV incluye Moneda venta. Compras siguen usando la moneda propia de cada documento y convierten sus líneas a PEN para inventario; la moneda de catálogo no cambia el costo promedio. Hotel admite servicios de catálogo PEN/USD con T.C. de sucursal: convierte cargos a PEN y guarda importe nativo, moneda y tasa por estadía; tarifas por noche siguen en PEN. Taller admite repuestos PEN/USD con T.C. por sucursal y snapshots por orden. La cuenta fuente tenía cero productos, así que reglas de catálogo USD se implementan como supuesto local y necesitan cotejo con datos reales. La fuente acepta fotos hasta 5 MB y ofrece autocompletado con IA; la copia también admite 5 MB y comprime en el navegador, sin conectar IA. No se observaron precios o movimientos tributarios reales: el listado fuente tenía cero productos y el formulario se cerró con Cancelar.

### Conversión de moneda del catálogo

```mermaid
flowchart TD
  A[Precio de producto y presentaciones: PEN o USD] --> B{Ruta de venta}
  B --> C[POS / factura / boleta / cotización]
  B --> D[Restaurant: tasa de sucursal]
  C --> E{Moneda del comprobante}
  E -->|Igual a catálogo| F[Conservar importe]
  E -->|PEN a USD o USD a PEN| G[Exigir tipo de cambio]
  G --> H[Validar precio mínimo convertido]
  F --> I[Guardar precio, subtotal e IGV en PEN]
  H --> I
  D --> J[Convertir catálogo a PEN y guardar snapshot]
  I --> K[Guardar moneda y tasa del precio de catálogo por línea]
  J --> K
  B --> L[Hotel: T.C. por servicios]
  L --> M[Convertir servicios USD a PEN y guardar snapshot]
  B --> N[Taller: T.C. PEN/USD por sucursal]
  N --> O[Convertir repuestos USD a PEN y guardar snapshot]
```

### ICBPER en ventas, combos, Hotel y Taller

```mermaid
flowchart TD
  A[Producto marcado ICBPER con afectación 10, 20 o 30] --> B{Ruta de venta}
  B --> C[POS / Factura / Boleta / Cotización]
  B --> D[Pedido Restaurante o Delivery]
  C --> E[Convertir presentación a unidades base]
  D --> F{¿Producto suelto o componente de combo?}
  F -- Suelto --> G[Usar unidades base del producto]
  F -- Combo --> H[Contar una bolsa por cada componente elegido]
  E --> I[Servidor valida afectación y unidades enteras]
  G --> I
  H --> I
  I --> J[Guardar unidades, tarifa y monto ICBPER en PEN]
  J --> K[Sumar ICBPER al total]
  J --> L[Excluir ICBPER de subtotal e IGV]
  K --> M[Recibo y reporte muestran cargo separado]
  L --> M
  N[Servicio de Hotel marcado ICBPER] --> O[Exigir cantidad entera y guardar snapshot por estadía]
  P[Repuestos de Taller marcados ICBPER] --> Q[Guardar unidades y monto con la orden]
  Q --> R[Sumar al presupuesto y al recibo local]
  R --> S[Excluir del subtotal e IGV; preservar snapshot al editar]
```

El precio fijo del combo no cambia por ICBPER: se añade S/ 0.50 por cada componente afecto seleccionado, multiplicado por la cantidad del combo. El pedido conserva la bandera y el cargo por línea; editar la ficha del producto después no reescribe el importe del pedido ya guardado. El cobro local vuelve a validar unidades y tarifa antes de generar la venta.

En Taller, los repuestos de inventario marcados ICBPER cargan S/ 0.50 por cada unidad base entera. El cargo se suma al presupuesto y a los abonos pendientes, se conserva como snapshot de la orden y entra al total de la nota local de entrega separado de su IGV. Editar la ficha del repuesto no cambia órdenes guardadas; las órdenes históricas sin snapshot no reciben cargos retroactivos. Los cargos adicionales del hotel ahora guardan unidades, tarifa y monto ICBPER por línea; el recibo local los suma fuera de la base IGV. Las estadías históricas sin snapshot no reciben cargos retroactivos.

Los traslados entre almacenes registran salida y entrada enlazadas con el mismo identificador, costo promedio de origen y lote. El almacén receptor recalcula su costo promedio. Guías de traslado entre sucursales usan almacén activo como origen y almacén principal como destino; un colaborador no puede transferir fuera de su sucursal.

La **Transformación** permite reempaque o conversión entre dos productos distintos dentro del almacén activo. El usuario indica cantidad consumida y cantidad producida, elige un lote vigente de origen o deja que FEFO distribuya el consumo, e ingresa lote y vencimiento de salida si el producto producido controla lotes. El servidor valida productos activos, stock y lotes, asigna al producto de salida el costo total consumido por unidad producida y actualiza su costo promedio ponderado. Guarda una salida y una entrada con la misma referencia `TF-…`, el producto relacionado y el almacén; todo ocurre en una transacción SQLite. Un error revierte ambos lados. La acción se puede restringir por colaborador desde permisos de Inventario.

El reporte de movimientos separa ingresos, salidas, traslados y transformaciones. Filtra por mes actual, últimos tres meses, año, historial completo o rango manual; busca producto, motivo, lote y referencia; resume movimientos, productos, unidades y valor al costo; y exporta todos los resultados filtrados a Excel.

El enlace **Historial** abre una auditoría separada del Kardex. Registra altas, cambios de producto, importaciones, archivo, ajustes manuales, traslados y transformaciones con usuario, producto, almacén, fecha y detalle; permite buscar, filtrar por fechas y exportar CSV. La consulta valida acceso al módulo y al almacén, y el respaldo JSON incluye sus filas. Compras y ventas conservan sus movimientos en el Kardex.

```mermaid
flowchart TD
  A[Elegir origen y destino en almacén activo] --> B[Indicar cantidades de consumo y rendimiento]
  B --> C{¿Origen controla lotes?}
  C -- Sí --> D[Validar lote vigente o consumir FEFO]
  C -- No --> E[Validar stock disponible]
  D --> F[Validar producto de salida y lote si aplica]
  E --> F
  F --> G[Calcular costo transferido y costo promedio]
  G --> H[Guardar salida y entrada con referencia TF]
  H --> I[Confirmar una transacción SQLite]
  I -- Error --> J[Revertir inventario y kardex]
```

### Almacenes dentro de una sucursal

El módulo **Almacenes** crea ubicaciones por sucursal. Cada sucursal tiene un almacén principal protegido; almacenes adicionales pueden crearse y archivarse si no tienen stock, historial ni usuarios asignados. Los colaboradores pueden recibir acceso a varios almacenes de su sucursal. Ventas, compras, ajustes, taller y movimientos manuales usan el selector activo.

```mermaid
flowchart TD
  A[Crear almacén por sucursal] --> B[Asignar almacenes al colaborador]
  B --> C[Elegir almacén activo]
  C --> D{Validar sucursal y autorización}
  D -- No --> E[Rechazar solicitud]
  D -- Sí --> F{Operación}
  F --> G[Venta o repuesto: FEFO en almacén activo]
  F --> H[Compra: recibir en almacén de compra]
  F --> I[Ajuste: saldo y kardex del almacén]
  F --> J[Transferencia: salida + entrada enlazadas]
  G --> K[Guardar stock, lote, costo y movimiento en transacción]
  H --> K
  I --> K
  J --> K
  L[Inventario anterior por sucursal] --> M[Leer como saldo del almacén principal]
  M --> K
```

`products.branchInventory[branchId].warehouses[warehouseId]` conserva stock, lotes y costo por almacén. El saldo agregado de sucursal y los campos antiguos del producto se mantienen para compatibilidad. `StockMovement` y ventas incluyen `warehouseId`; compras, pedidos, órdenes de taller, guías y notas de ajuste guardan la ubicación asociada. Almacenes del destino se validan contra la sucursal. La migración es compatible con bases existentes: el saldo antiguo se proyecta en el almacén principal y se persiste al siguiente movimiento, sin un movimiento inicial ficticio ni duplicación.

```mermaid
flowchart LR
  A[Elegir sucursal y almacén] --> B[Leer saldo y lotes de esa ubicación]
  B --> C{Operación}
  C --> D[Venta / compra / ajuste / repuesto]
  D --> E[Actualizar saldo del almacén]
  E --> F[Registrar kardex con almacén]
  C --> G[Transferir stock]
  G --> H[Validar origen y destino autorizados]
  H --> I[Descontar origen y sumar destino]
  I --> J[Dos asientos de kardex enlazados]
  I --> K[Una transacción SQLite]
```

Transferencias no duplican stock: origen y destino se actualizan en una transacción, conservan código/vencimiento del lote y escriben movimientos enlazados por identificador. Si una validación falla, toda la operación se revierte.

Al archivar una sucursal, el servidor rechaza la operación si conserva stock, historial, usuarios asignados o productos vinculados a POS Divisas. Si pasa las validaciones, archiva junto con ella sus almacenes activos y guarda el vínculo de archivo en cada almacén. Restaurar la sucursal reactiva esos mismos almacenes con su estado previo en la misma transacción; los almacenes archivados por separado quedan archivados.

```mermaid
flowchart TD
  A[Solicitar archivo de sucursal] --> B{¿Tiene stock, historial, usuarios o divisas vinculadas?}
  B -- Sí --> C[Rechazar y conservar sucursal]
  B -- No --> D[Archivar almacenes activos y sucursal]
  D --> E[Guardar vínculo de archivo por cascada]
  F[Restaurar sucursal] --> G[Restaurar solo almacenes archivados por esa cascada]
  G --> H[Confirmar todo en una transacción]
```

### Clientes y panel principal

```mermaid
flowchart TD
  A[Registrar o actualizar cliente] --> B[Validar documento y correo]
  B --> C{¿Datos y documento válidos?}
  C -- No --> D[Rechazar; conservar el registro anterior]
  C -- Sí --> E{¿Adjuntó foto?}
  E -- Sí --> F[Optimizar y validar imagen hasta 256 KB]
  E -- No --> G[Guardar ficha del cliente]
  F --> G
  G --> H[Consultar foto por ruta privada con permiso Clientes]
  G --> I[Seleccionarlo en una venta]
  I --> J[Guardar los datos del cliente en el comprobante]
  K[Desactivar cliente] --> L[Ocultar en nuevos selectores]
  L --> M[Conservar ventas históricas]
```

DNI y RUC tienen longitud validada; también se valida CE y correo cuando se ingresa. El documento y el código interno se mantienen únicos. Los clientes nuevos reciben fecha de registro; los registros antiguos sin fecha conservan ese dato como no disponible. La ficha guarda código interno, teléfono fijo y cuenta de detracción además de los datos ya descritos. La foto acepta JPG, PNG o WebP, se procesa en el navegador a WebP de hasta 256 KB y se guarda en el JSON privado del cliente; la ruta `/api/client-photo` exige sesión y permiso Clientes, responde sin caché y no se publica en catálogos. Usuarios sin permiso Clientes reciben la ficha sin URL ni contenido de foto, aunque tengan acceso a ventas para buscar clientes. Quitar la foto borra el dato al guardar la ficha. El código local, si se deja vacío, se genera al guardar con 10 caracteres aleatorios únicos; la pantalla ofrece también el botón Generar. «Sin documento» conserva código fiscal 0; DNI/RUC/CE/pasaporte usan 1/6/4/7 y otros identificadores conservan A/B/C/D. La tabla ordena por documento, nombre, correo, celular o estado; su selector de columnas local permite documento, código interno, ID local, dirección, UBIGEO, correo, celular, teléfono fijo, notas, fecha de registro y estado, con nombre siempre visible. La selección se guarda en el navegador. El distrito usa el selector UBIGEO en cascada compartido con proveedores y sucursales; guarda el código validado y permite texto manual para registros antiguos o ubicaciones ausentes del catálogo. El POS permite ingresar manualmente nombre/documento para la venta, pero el alta persistente y la desactivación requieren permiso de Clientes. Al elegir un cliente registrado copia dirección y distrito al comprobante local; las ventas guardan una copia del nombre y documento para conservar el historial.

```mermaid
flowchart LR
  A[Elegir fechas vendedor y sucursal si es administrador] --> B[Filtrar resumen visible]
  B --> C{¿Rango válido?}
  C -- No --> D[Mostrar error y vaciar resultados]
  C -- Sí --> E[Agregar gráfico por Día Mes o Año]
  E --> F[Actualizar totales y comprobantes]
  B --> G[Calcular IGV mensual, proyección local y saldos por cobrar y pagar]
  F --> H{¿Qué pestaña está activa?}
  H -- Comprobantes --> I{¿Vista Pendientes?}
  I -- Sí --> J[Filtrar comprobantes vigentes con saldo]
  I -- No --> K[Filtrar ventas, notas y cotizaciones locales]
  H -- Guías --> L{¿Tiene permiso Guías?}
  L -- No --> M[No mostrar pestañas ni filas de guías]
  L -- Sí --> N{¿Administrador?}
  N -- Sí --> O[Leer resumen autorizado de todas las sucursales]
  N -- No --> P[Leer guías de sucursal y almacén asignados]
  O --> Q[Filtrar remisión o transportista, fecha y búsqueda]
  P --> Q
  G --> R[Abrir módulo operativo]
  J --> R
  K --> R
  Q --> R
```

El dashboard es de consulta y navegación: permite filtrar documentos por fecha y vendedor; administradores también pueden elegir una sucursal o consolidar todas las sucursales activas. El gráfico agrupa por día, mes o año. La banda de seis totales separa facturas, boletas, notas de crédito (negativas), notas de débito, notas de venta y total neto; las notas se suman por su propia fecha de emisión y el vendedor de la venta enlazada. El neto usa totales originales de venta más notas de débito menos notas de crédito, sin volver a contar el total ajustado guardado en la venta. La dona distribuye el rango por efectivo, tarjeta, transferencia/Yape, pagos sin método conocido («Pagado») y saldo al crédito; los historiales sin método se mantienen en «Pagado». Totales, tabla y saldo por cobrar siguen el período seleccionado; el IGV de ventas usa el mes actual. La proyección del próximo mes calcula el promedio del IGV de ventas registrado en los tres meses calendario completos anteriores, incluye meses sin ventas como cero y aparece tras actividad en al menos dos de esos meses; es una fórmula local explicable, no IA ni cálculo fiscal. Por pagar suma los saldos positivos de cada documento recibido en las sucursales seleccionadas, sin compensar el crédito de un proveedor contra la deuda de otro y sin filtro de fecha; los saldos a favor se consultan por separado en Cuentas por Pagar. En el consolidado la tabla muestra la sucursal por documento y el número abre el recibo cargando el contexto de sucursal y almacén, incluso si la venta pertenece a otra sucursal. Los vendedores se derivan de las ventas con atribución disponibles. Las pestañas locales incluyen guías de remisión y transportista con fecha, número, destinatario, destino, peso bruto en KGM y estado «Borrador local» o «Preparada local»; las toneladas se convierten a kilogramos. No representan estado SUNAT ni exponen PDF/XML/CDR. En la fuente, la pestaña observada tiene filtro, selector de páginas, acciones rotuladas «EXP. SUCURSAL» y «CREAR G.R.E.», columnas de PDF/XML/CDR/Sunat y ninguna fila; no se probaron las acciones. GET /api/dashboard exige sesión de administrador y devuelve ventas resumidas con medios de pago, ajustes de crédito/débito mínimos, guías y saldo agregado por sucursal; no incluye líneas ni adjuntos. Colaboradores permanecen restringidos a su sucursal y almacén y solo ven las guías si tienen el permiso correspondiente. «Pendientes» filtra comprobantes vigentes con saldo dentro del período; las acciones de cobro se realizan en Cuentas por Cobrar. Para rangos superiores a diez años al agrupar por día, cincuenta años por mes o ciento cincuenta años por año, la gráfica solicita acotar el período.

### Punto de venta y comprobantes locales

En el POS, F1 abre el selector de productos y F12 envía el formulario con sus validaciones habituales. No se ejecutan con modificadores, repetición de tecla, durante un guardado o después de emitir; F12 espera a que se cierre el selector de productos.

En la inspección autenticada del 9 de diciembre, `/sys/systempos/` no abrió el punto de venta: mostró una prevalidación que exige una sucursal con productos activos. La cuenta fuente no tenía productos y no se crearon registros para desbloquearla; por tanto, el flujo POS se reconstruye desde los formularios y reglas locales, sin cotejo con una venta de origen.

```mermaid
flowchart TD
  A[Elegir factura, boleta, nota o cotización] --> B[Seleccionar cliente y productos]
  Q[Ver cotización local vigente] --> Q1{¿Convertir a factura o boleta?}
  Q1 -- Sí --> Q2[Precargar cliente moneda tasa productos precios y descuento]
  Q2 --> B
  Q1 -- No --> Q3[Conservar e imprimir cotización]
  B --> C{¿Moneda del comprobante?}
  C -- PEN --> D[Validar precio, cantidad, IGV y descuento]
  C -- USD --> FX[Capturar tipo de cambio o consultar cotización]
  FX --> D1[Convertir importes a PEN y validar precio mínimo]
  D --> E{¿Hay stock vigente suficiente?}
  D1 --> E
  E -- No --> F[Rechazar sin cambios]
  E -- Sí --> G[Crear documento y número local]
  G --> G1{¿Es cotización?}
  G1 -- Sí --> Q4[Guardar cotización sin stock ni cobro]
  Q4 --> Q5[Imprimir cotización]
  G1 -- No --> H[Descontar stock y guardar asignación de lotes]
  H --> I[Guardar venta y pago inicial en PEN]
  I --> J[Imprimir o consultar venta en moneda del comprobante]
  J --> K[Registrar abonos posteriores en PEN]
  J --> L[Anular venta]
  L --> M[Devolver stock a los lotes originales]
  M --> N[Crear egreso enlazado por cobros registrados en Caja Chica]
  N --> O[Marcar venta anulada]
  Q1 -- No --> Q5
```

Factura requiere RUC de 11 dígitos; boleta/nota puede usar consumidor final; cotización no descuenta stock ni registra pago. La conversión local de una cotización vigente a factura o boleta precarga cliente, moneda, tasa, líneas, presentaciones, precios y descuento; la persona puede revisar o editar esos datos antes de emitir. El servidor vuelve a comprobar sucursal, almacén, estado, stock y precio mínimo, y bloquea una segunda venta vigente desde la misma cotización. La factura/boleta guarda el ID de origen, visible en recibo, lista y reporte detallado. Para anular la cotización primero se debe anular su venta vinculada. Esta conversión es una integración local funcional; no se confirmó que la aplicación de referencia tenga el mismo flujo. La anulación de una venta restaura el lote que salió originalmente. Cada venta nueva guarda una instantánea del emisor: razón social y RUC de Configuración del Negocio, más dirección y teléfono de la sucursal (con respaldo en datos globales); cambiar esos datos después no altera el comprobante histórico. Las notas de crédito/débito toman identidad de su venta vinculada. Las operaciones de POS Divisas y cada adelanto/abono nuevo del hotel también guardan instantánea del emisor al registrarse. Los documentos antiguos sin instantánea muestran los datos globales actuales. Nota Crédito/Nota Débito local solo aceptan ventas vigentes distintas de cotizaciones: ajustan saldo y guardan el documento de ajuste, pero no modifican inventario ni anulan el comprobante original; quedan vinculadas a la sucursal de la venta y solo se consultan en esa sucursal. Su emisión requiere permiso de Ventas, no solo acceso de lectura a Reportes. Una nota de crédito puede dejar el total ajustado por debajo de los pagos: CxC muestra el saldo negativo como crédito a favor del cliente. Con permiso de Ventas se puede registrar la devolución parcial o total después de confirmar que ya se realizó externamente; el registro agrega un egreso enlazado en Caja Chica, un pago negativo en el historial y una auditoría. La app no transfiere dinero. El historial permite ver e imprimir cada ajuste; selecciona diseño `07` Nota de crédito o `08` Nota de débito en Personaliza tus Comprobantes, y el recibo usa la sucursal/tipo/papel de esa nota.

```mermaid
flowchart TD
  A[Registrar nota de crédito] --> B[Recalcular total ajustado]
  B --> C{¿Pagado supera total ajustado?}
  C -- No --> D[Conservar saldo de deuda o pago]
  C -- Sí --> E[Mostrar crédito del cliente en CxC]
  E --> F{¿Devolución externa ya realizada?}
  F -- No --> G[Conservar crédito pendiente]
  F -- Sí --> H{¿Permiso Ventas, alcance y monto válidos?}
  H -- No --> I[Rechazar y conservar saldo]
  H -- Sí --> J[Guardar egreso enlazado en Caja]
  J --> K[Reducir pago neto y guardar historial/auditoría]
  K --> L[No transferir dinero desde la app]
```

Si existen condiciones de pago activas, la venta exige elegir una. Guarda la condición, método y vencimiento calculado desde sus días de crédito; sin condiciones, conserva selección manual de métodos estándar. Facturas, boletas, notas y cotizaciones locales permiten PEN o USD; en USD se captura una tasa PEN/USD o se consulta la fuente reportada como SUNAT, y se conserva la tasa en el documento, recibo y reporte detallado. Para efectivo captura el total recibido y calcula el vuelto; Caja registra el neto aplicado a la venta. La ficha de producto y el inventario siguen en PEN: precios de línea y pago inicial en USD se convierten y redondean a PEN antes de validar mínimos, calcular stock/IGV, guardar saldos y asentar Caja Chica. El comprobante, historial de pagos y reporte detallado muestran la moneda documental; saldos de Cuentas por Cobrar, Caja, Dashboard y rankings permanecen en PEN. Abonos posteriores se registran en PEN. El cobro inicial y cada abono guardan importe, fecha, medio y referencia; cada pago crea un ingreso enlazado en Caja Chica. Anular una venta revierte stock y genera un egreso enlazado por cada cobro que tenga un ingreso registrado en Caja Chica. Ese asiento no ejecuta una devolución de dinero externa. En ventas al crédito, el medio y referencia del pago inicial se capturan por separado de la condición de crédito.

Cada venta guarda el usuario local que la registró; el dato acompaña comprobantes de POS, pedidos de restaurante y check-out de hotel. «Top Colaboradores» agrupa ventas por ese usuario. Las ventas históricas sin autor conservan la etiqueta «Sin colaborador asignado».

La inspección visual del 9 de diciembre del formulario fuente de Boleta confirmó controles de teléfono, UBIGEO y envío por email al cliente; «Multipagos»; y modos «Solo Firmar e Imprimir», «Enviar a SUNAT ahora mismo» y «Solo Guardar la Venta». Con catálogo vacío no se activaron ni probaron estos controles. La copia ahora toma snapshots editables de teléfono, correo y distrito/UBIGEO en cada documento. También permite dividir el pago inicial entre 2 y 8 medios locales, cada uno con importe y referencia; el servidor comprueba la suma, convierte a PEN y enlaza cada entrada a Caja Chica en la misma transacción. Si una parte es efectivo, se captura su efectivo recibido y vuelto; en venta al crédito, las partes se aplican al pago inicial. Es una implementación local del control visible, no una paridad verificada con el comportamiento fuente. La copia aún no envía emails, firma ni transmite a SUNAT. La captura fuente correspondiente se conserva localmente y no se publica por contener información de terceros.

Los documentos son internos: no se envían a SUNAT, no generan XML firmado, CDR ni validez tributaria.

### Cuentas por cobrar

```mermaid
flowchart TD
  A[Venta local con saldo pendiente] --> Z{¿Administrador?}
  Z -- Sí --> Z1[Consolidar sucursales o elegir una]
  Z -- No --> Z2[Limitar a sucursal y almacenes asignados]
  Z1 --> B[Filtrar ventas vigentes por saldo ajustado]
  Z2 --> B
  B --> C[Filtrar por rango, cliente, estado, documento, sucursal y almacén]
  C --> C1[Buscar en tabla, exportar CSV o abrir estado de cuenta]
  C1 --> D[Ver vencimiento, total, abonos y saldo]
  D --> E[Consultar historial de pagos]
  E --> O[Abrir Caja Chica si el usuario tiene permiso]
  D --> L[Administrador abre Historial y Auditoría]
  L --> N[Abrir comprobante fuente en su sucursal y almacén]
  D --> F[Registrar abono PEN, medio y referencia]
  F --> G{¿Documento, sucursal, almacén y saldo válidos?}
  G -- No --> H[Rechazar y conservar el saldo]
  G -- Sí --> I[Actualizar pagos y saldo en transacción]
  I --> J[Crear ingreso enlazado a Caja Chica]
  I --> M[Guardar evento con actor, fecha y documento]
  J --> K[Publicar invalidación para actualizar pantallas]
```

La lista muestra documentos locales registrados (no cotizaciones ni anulados), ordenados por vencimiento más antiguo; los vencidos llevan una etiqueta visible. El número del documento abre el comprobante local y conserva sucursal y almacén de origen. Por defecto filtra saldos pendientes; Tipo de venta ofrece Todos, Pagado, Pendientes de pago, Pagos vencidos y Saldo a favor. También filtra por fechas, cliente y tipo de documento (boleta, factura o nota de venta). «Limpiar filtros» restablece el estado pendiente y conserva la sucursal. La búsqueda acepta número, cliente y documento; la tabla pagina 10/25/50/100 filas y exporta CSV. El estado de cuenta presenta documentos del cliente seleccionado, totales PEN, abonos y saldos, con impresión desde el navegador. Cuatro tarjetas muestran deuda de facturas, boletas, notas de venta y total, con PEN y USD separados y actualizados según los filtros. USD se calcula desde el saldo PEN y la tasa guardada del documento; documentos USD sin tasa se excluyen y se informan. La inspección del 9 de diciembre confirmó estos controles y el acceso a «Descargar reporte» y «Estado de cuenta del cliente»; la cuenta origen no tenía documentos, así que no se pudo verificar el formato descargado ni el detalle del estado de cuenta. La copia filtra su rango local por fecha de emisión (`sale.date`); la base de fecha usada por el filtro fuente no pudo determinarse con una cuenta vacía. El rango inicial local no limita el historial; el origen mostraba 15/09/2025 hasta la fecha de inspección. Desde cada fila se consulta el historial con fecha, importe, medio y referencia, o se registra un abono total/parcial en PEN. El usuario con permiso Caja puede abrir desde ese historial el movimiento de Caja Chica enlazado a cada pago; los pagos históricos sin ID se identifican como tales. El servidor comprueba de nuevo sucursal, almacén, estado y saldo ajustado dentro de la transacción; cada abono actualiza el pago acumulado e historial y crea el ingreso relacionado de Caja Chica. Si una nota de crédito deja saldo a favor, CxC lo conserva, exporta como saldo negativo y permite abrir el comprobante para registrar la devolución ya realizada externamente. El registro permitido crea el egreso local enlazado en Caja, reduce el abonado neto y agrega evento de auditoría; no mueve dinero externo. Los movimientos antiguos sin detalle histórico se identifican como tales. Esta paginación, la vista de historial y la prioridad de vencimientos se añadieron a la copia; su interacción exacta aún requiere cotejo visual con la cuenta fuente.


En la copia local, los administradores pueden elegir una sucursal o consolidar todas las cuentas por cobrar entre sucursales y almacenes. La fila muestra la sucursal; el historial y el formulario de abono confirman sucursal y almacén, y la acción envía esos identificadores para que el servidor valide el documento en su ubicación y registre el ingreso en la Caja Chica correspondiente. `GET /api/receivables-dashboard` limita su respuesta a los campos de lista, historial, auditoría y saldos operativos resumidos, y solo admite administradores. Para usuarios no administradores, el panel operativo se limita a los registros de Hotel/Taller incluidos en su estado autorizado de la sucursal activa. «Historial y Auditoría» pagina 25 eventos por pantalla y conserva hasta los 5.000 más recientes de la consulta: aplica sucursal/almacén antes del límite cuando se selecciona un alcance, y usa el límite global cuando se consultan todas las ubicaciones. Cada fila incluye fecha, sucursal, almacén, comprobante, acción, responsable y detalle. La bitácora se guarda en la misma transacción al crear comprobantes (incluidos los creados desde Restaurante, Hotel y Taller), registrar su pago inicial, anularlos directamente o desde Pedidos/Hotel/Taller, y registrar abonos; también se incluye en el respaldo JSON. No incluye eventos previos a esta versión ni reconstruye cambios de campos que el servidor no registra; el historial de abonos por comprobante conserva su propia tabla.

Cada número de evento en «Historial y Auditoría» enlaza al comprobante local y carga su sucursal/almacén de origen, incluso desde el consolidado entre sucursales.

**Cruce con Hotel y Taller:** El consolidado de comprobantes sigue leyendo `sales`. CxC añade un panel operativo separado con saldos de estadías reservadas/ocupadas y órdenes de Taller que aún admiten abonos; muestra sucursal, registro, estado, total, abonado y saldo, sin sumarlos a las tarjetas, estados de cuenta, CSV ni auditoría de comprobantes. «Registrar abono» abre la ficha operativa existente; el usuario confirma el abono en Hotel o Taller y se conservan sus validaciones y el ingreso enlazado a Caja Chica. Para administradores, el enlace selecciona la sucursal y el almacén del registro antes de mostrar la ficha; para otros usuarios, el panel solo muestra módulos autorizados, abre el formulario de abono si cuentan con permiso de cobro y ofrece una ficha de consulta si solo tienen acceso de lectura. Es una integración local adicional: la cuenta fuente observada no tenía estadías u órdenes con saldo y no permitió confirmar si su CxC central las mezcla. En la copia, Hotel exige saldo cero para el check-out y Taller para entregar el equipo; después del cierre, el comprobante completo y sus pagos sí aparecen en el consolidado de ventas.

Los filtros administrativos de CxC permiten elegir sucursal y almacén. «Limpiar filtros» conserva ambos alcances. La selección de almacén restringe comprobantes, CSV e historial/auditoría; con «Todas las sucursales», la opción incluye el nombre de su sucursal. Taller queda filtrado por su almacén. Hotel conserva el alcance propio por sucursal: al escoger un almacén con todas las sucursales, sus saldos se limitan a la sucursal propietaria. Las filas y el CSV identifican almacén; «Por sucursal» identifica estadías de Hotel, a las que no se asigna un almacén ficticio.

### Registro rápido de ventas diarias

```mermaid
flowchart TD
  A[Abrir Registro Rápido] --> B[Consultar borradores de la sucursal y almacén]
  A --> C[Crear o editar borrador]
  C --> D[Elegir hoy o ayer; indicar total y tope opcional]
  D --> D1[Seleccionar Mañana, Mediodía, Tarde o Todo el día]
  D1 --> E[Elegir hasta 30 productos activos]
  E --> P[Simular reparto aritmético con tope; sin asociar productos]
  P --> F{¿Pasa validación local?}
  F -- No --> G[Mostrar error; mantener formulario abierto]
  F -- Sí --> H[Guardar parámetros y snapshot de código, nombre, precio y moneda]
  H --> I{¿Revisión humana?}
  I -- No --> C
  I -- Sí --> J[Marcar como revisado y bloquear edición]
  H --> K[Archivar registro reversible]
  J --> K
  K --> L[Restaurar a su estado previo]
```

La fecha admitida es hoy o ayer en hora de Lima; hay accesos rápidos para ambas fechas. La pantalla fuente presenta cuatro periodos: Mañana, Mediodía, Tarde y Todo el día. El total debe ser positivo y el tope opcional no puede superar ese total. La lista admite cero a treinta productos activos del almacén actual, sin duplicados; al guardar se conserva una instantánea de ID, código, nombre, precio y moneda del catálogo de esa sucursal. La selección muestra el precio vigente y el registro conserva el valor usado al guardar. La copia calcula en pantalla una simulación aritmética: número mínimo de boletas bajo el tope, partes iguales y ajuste de céntimos; los productos elegidos no se distribuyen entre ellas. La revisión añade fecha y responsable y deja los parámetros en solo lectura. El historial local registra hasta 100 eventos de creación, edición, revisión, archivo y restauración, con usuario y hora. La interfaz y el API aplican permisos separados para crear, revisar, archivar y restaurar. Los borradores locales guardados antes de incorporar periodos mantienen visible su horario histórico. En la copia, archivar oculta un registro de la lista activa y restaurarlo recupera el estado previo; esta acción de organización local no se observó en la fuente. Ninguna de estas acciones genera boletas, pagos, movimientos de inventario ni comunicaciones externas. En la fuente observada, el contador mensual mostraba S/ 0.00 de S/ 20 000 bajo «Régimen Especial»; la vista previa anuncia total, número de boletas y cuadre. Antes de confirmar, exige declarar bajo juramento que las ventas fueron reales y autorizar su emisión, y después confirmar con un código de WhatsApp. El catálogo de esa cuenta no tenía productos y mostraba «Cargando tu catálogo…», así que no se pudo determinar la regla de reparto ni ver cómo se aplica el límite. La copia no tiene régimen tributario ni límite mensual configurable, y no genera esa declaración o confirmación externa. La réplica calcula el mínimo de boletas y reparte el total en importes iguales con ajuste de céntimos según el tope. Esa fórmula es una estimación local que aún no se pudo cotejar con el origen. No distribuye productos, no tiene límite mensual configurable, no crea declaración ni confirmación por WhatsApp y no emite comprobantes.

## Compras, caja y divisas

### Compras y cuentas por pagar

La captura manual admite descuento global en porcentaje o importe fijo y otros cargos. El servidor valida ambos valores, recalcula el total y guarda una instantánea del modo, valor y resultado; el total actualizado gobierna saldo del proveedor, pago inicial y egreso enlazado en Caja Chica. En esta réplica el porcentaje se calcula sobre el importe bruto de las líneas. Los ajustes globales no reescriben el desglose IGV de las líneas ni su costo unitario de inventario; la fuente mostró los controles, pero no permitió observar cómo distribuye esos ajustes fiscalmente o en el Kardex. El XML UBL sigue rechazando cargos/descuentos no representados por el importador.

```mermaid
flowchart TD
  A[Seleccionar tipo de documento] --> SRC{¿Cómo capturar?}
  SRC -- SUNAT --> SOL[Requiere usuario y clave SOL]
  SOL --> BLOCKED[Consulta deshabilitada sin conexión autorizada]
  SRC -- XML UBL --> ENTRY[Buscar/crear proveedor y mapear líneas]
  SRC -- Manual o Excel/CSV --> ENTRY
  SRC -- Foto/PDF + IA --> AI[Proveedor de extracción pendiente]
  AI --> BLOCKED
  ENTRY --> P{¿Producto existe?}
  P -- Sí --> ADD[Agregar producto existente]
  P -- No --> Q[Crear producto o categoría desde el selector]
  Q --> ADDNEW[Agregar producto nuevo al documento]
  ADD --> KD[Usar la fecha de emisión como fecha del Kardex]
  ADDNEW --> KD
  KD --> C[Revisar proveedor, líneas, IGV y ajustes globales]
  C --> CALC[Recalcular descuento, cargos y total]
  CALC --> DRAFT[Guardar compra en borrador]
  DRAFT --> NEXT{¿Editar o recibir?}
  NEXT -- Editar --> ENTRY
  NEXT -- Recibir --> E[Validar lote, cantidad y costo]
  E --> F[Actualizar stock, Kardex cronológico y costo promedio]
  F --> G[Compra recibida: sin edición]
  G --> H{¿Tiene pago inicial?}
  H -- Sí --> I[Guardar egreso e historial en Caja Chica]
  H -- No --> J{¿Saldo pendiente?}
  I --> J
  J -- Sí --> K[Registrar abonos hasta el saldo]
  J -- No --> L[Compra pagada]
  K --> M[Guardar egreso e historial en Caja Chica]
  M --> L
```

La inspección autenticada del 9 de diciembre confirmó seis tipos del selector (Factura, Boleta, Orden Compra, Otro documento, Nota de Crédito y Nota de Débito) y cuatro vías de captura: buscar en SUNAT, subir XML, foto/PDF con IA y llenado manual. En la pantalla de registro también aparecen campos para Usuario SOL y Clave SOL con el botón «Guardar acceso»; no se introdujeron credenciales ni se guardó ningún acceso. La réplica deja la consulta SUNAT deshabilitada hasta contar con una integración autorizada y almacenamiento seguro de secretos. La opción manual muestra datos de proveedor, serie/número, fecha de emisión, fecha Kardex derivada, moneda, IGV, productos, condición/medio de pago, observación y resumen con descuento/cargos. La fecha Kardex de la fuente está deshabilitada y sigue la fecha de emisión; la réplica asigna esa fecha a los movimientos de recepción y devolución. Para compras ingresadas con fecha anterior, el servidor reconstruye los saldos por producto, sucursal, almacén y día sin alterar el stock actual. Los reportes de Kardex e inventario permanente usan el mismo orden cronológico. `receivedAt` conserva cuándo se registró la recepción.

La captura autenticada muestra el catálogo fuente `0` Otro, `1` DNI, `4` Carnet de Extranjería, `6` RUC, `7` Pasaporte, `A` Cédula Diplomática, `B` identificador de residencia, `C` TIN y `D` IN; permite editar documento, razón social, dirección, ubigeo y correo; el botón de consulta externa no se ejecutó. La réplica permite corregir tipo/documento, nombre, dirección, distrito, correo y celular en cada compra. Esos datos quedan como snapshot para detalle y libros, sin modificar la ficha maestra; el proveedor local sigue siendo obligatorio para agrupar saldos, pagos y notas. Cuando la búsqueda local no encuentra coincidencia, «Crear proveedor para esta compra» guarda la ficha maestra con código local generado y la selecciona para el documento. El servidor rechaza códigos repetidos y documentos activos duplicados dentro del mismo tipo. Esa alta se guarda antes que el borrador de compra y permanece en el directorio aunque luego se cancele la compra. La copia implementa consulta RUC opcional por APIS.NET.PE tanto en el alta rápida como en la instantánea de compra; requiere configurar `APIS_NET_PE_RUC_TOKEN` y no equivale a consulta oficial SUNAT. La búsqueda fuente no se ejecutó, por lo que la equivalencia de sus datos sigue pendiente de cotejo.

El selector `Agregar producto` permite registrar un producto sin salir del borrador, con código generado editable, nombre, unidad, afectación, categoría, moneda/precio de venta, costo de compra en PEN, stock mínimo e inicial e ICBPER. Al guardar, el servidor valida el producto, crea el movimiento inicial de inventario cuando corresponde y lo agrega a la compra con cantidad 1 y costo convertido a la divisa del documento. Desde el mismo formulario se puede crear categoría con código y descripción, y queda seleccionada para el producto; Gestionar Categorías permite luego buscar y actualizar esos metadatos. Ambas altas usan permisos específicos del módulo de compras, registran responsable en las auditorías de inventario y compras, y respetan sucursal/almacén del documento. Las categorías existentes mantienen compatibilidad con bases anteriores mediante migración de código y descripción.

Solo borradores se archivan. Recibir una compra aplica sus líneas dentro de una transacción; si una línea falla, también se revierten el inventario, el kardex y el eventual pago inicial de Caja Chica. Cada abono posterior actualiza el saldo, historial y egreso de Caja Chica en la misma transacción. Se puede consultar el historial de pagos desde el detalle de compra. La ruta `/sys/gestiondecompras/historial`, accesible desde Gestión de Compras y el formulario, muestra a administradores nuevos registros, ediciones de borrador, recepciones, notas aplicadas, abonos, archivo, restauración y altas rápidas de productos/categorías con responsable, fecha, documento, sucursal, almacén y detalle. Los eventos se escriben en la misma transacción que la acción y no se reconstruyen para operaciones previas. Los eventos asociados a una compra/orden enlazan a su detalle en el contexto original de sucursal y almacén; las altas rápidas de catálogo sin registro de compra no muestran ese enlace. El selector de compras también permite altas rápidas de productos y categorías. `Cuentas por Pagar` resume compras recibidas y filtra por fecha, proveedor, `Tipo Venta` (pendientes, saldo a favor, saldadas o todas) y documento; ordena por fecha, documento, proveedor, estado, moneda, total, abono, saldo o vencimiento; pagina la tabla y exporta el resultado filtrado en ese orden a CSV. La captura original muestra `Pendientes de Pago` como valor de `Tipo Venta`, pero no conserva las demás opciones; la copia deja ese valor por defecto y agrega filtros separados para saldos pendientes, saldados y a favor. Administradores pueden filtrar por sucursal o consolidar todas; la vista combina sucursales y almacenes, muestra la sucursal por fila y permite abonar en el contexto correcto sin cambiar la selección global. `GET /api/payables-dashboard` exige rol administrador, proyecta campos de compra necesarios para lista/detalle y excluye XML UBL crudo. Colaboradores siguen limitados a su sucursal y almacén asignados. Cada compra también guarda su condición contado/crédito, que se exporta como dato separado. El IGV del documento ofrece 18% o 10.5%, usa por defecto la tasa de la sucursal y queda guardado como snapshot para que cambios futuros de configuración no alteren el cálculo histórico. Los comprobantes admiten PEN o USD; en USD se exige confirmar una tasa PEN/USD, que puede ingresarse manualmente o consultarse por fecha desde `/api/exchange-rate`. El formulario muestra 3.75 como referencia inicial, no como tasa aceptada: hay que editarla o consultar la cotización antes de guardar. El selector de productos queda desactivado mientras esa tasa siga sin confirmar, para no sugerir costos convertidos con un valor provisional. La cotización externa muestra su origen y fecha —que puede ser anterior a la del comprobante— y, si se conserva sin editar, ambos quedan en el registro y en los reportes; el usuario debe verificar que corresponda al documento. Costos, descuentos fijos, cargos y pagos se muestran en la divisa documental, mientras que inventario, costo promedio, Caja Chica, cuentas por pagar y resúmenes se normalizan a PEN en el servidor. El diálogo de abono baja el importe máximo a centavos válidos para evitar sobrepasar el saldo por redondeo; si el saldo USD convertido es menor que US$ 0.01, bloquea el envío y lo explica. Este flujo no permite abonos en otra moneda ni contabiliza diferencias de cambio; el tratamiento correcto debe validarse con el negocio. Las notas vinculadas pueden usar su propia tasa y ajustan la deuda PEN. Los documentos USD no actualizan el precio/costo del catálogo en dólares; ese flujo sigue pendiente de cotejo.

Los pagos iniciales registrados al recibir y los abonos posteriores guardan también el ID del egreso asociado en Caja Chica. Desde el detalle de compra, el historial muestra el equivalente PEN asentado en Caja y abre el movimiento en su fecha operativa. Los administradores pueden seguir el enlace desde Cuentas por Pagar consolidado aunque el pago pertenezca a otra sucursal; el destino consulta Caja consolidada y enfoca el movimiento por ID, fecha y sucursal. Los colaboradores conservan el alcance de su sucursal/almacén y solo ven el enlace a Caja si tienen ese permiso. Los registros anteriores al vínculo se muestran como históricos sin movimiento enlazado.

En Cuentas por Pagar, los administradores pueden elegir sucursal y almacén; en el consolidado global, cada almacén se identifica con su sucursal. Tabla, filtros de proveedor/saldo, detalle, pagos y CSV se limitan a las compras recibidas del alcance elegido. El CSV añade sucursal y almacén; abonar conserva los identificadores originales de la operación. `GET /api/payables-dashboard` entrega el catálogo de almacenes junto con la proyección restringida de compras. Colaboradores siguen viendo solo su estado autorizado. El historial administrativo de Compras también filtra sucursal/almacén antes de limitar la respuesta a los 5.000 eventos recientes del alcance; búsqueda y paginación operan sobre ese conjunto.

```mermaid
flowchart TD
  A[Acción en compra u orden] --> B[Guardar acción y auditoría en transacción]
  B --> C[Aplicar filtros de sucursal/almacén en SQLite]
  C --> D[Leer hasta 5.000 eventos del alcance]
  D --> E[Buscar y paginar]
  E --> F{¿Tiene registro de compra?}
  F -- Sí --> G[Abrir detalle en sucursal/almacén de origen]
  F -- No --> H[Mostrar alta rápida de catálogo sin enlace]
```

```mermaid
flowchart LR
  P[Pago inicial o abono] -->|cashRecordId| C[Caja Chica]
  C -->|Origen compra · administrador| CP[Cuentas por Pagar consolidado]
  CP -->|purchaseId| D[Detalle de compra]
  D -->|cashRecordId + fecha + sucursal| CF[Caja enfocada]
  C -->|Origen compra · colaborador autorizado| PL[Compra de su sucursal]
  PL -->|Con permiso Caja| CL[Caja local enfocada]
```

El detalle de una compra recibida enumera sus notas de proveedor aplicadas, el motivo y el efecto PEN de cada una, con acceso al documento asociado. Esto permite rastrear desde la compra cómo se llegó al saldo que presenta Cuentas por Pagar. Al abrir una nota vinculada o saltar desde una nota a su compra de origen, la ruta lleva `purchaseId` y conserva sucursal/almacén; la pantalla vuelve a resolver el registro dentro del alcance disponible. Cada línea de producto abre su ficha en Inventario cuando el usuario tiene permiso para editar productos; el enlace conserva la sucursal/almacén de la compra y queda oculto para lectura solamente.

Si una compra tiene importe pagado que no está cubierto por su historial detallado, al registrar el siguiente abono la copia conserva solo el saldo faltante en una fila «Saldo previo sin detalle», con medio y referencia «No registrado». También reconstruye el acumulado en moneda documental desde el total anterior cuando falta ese dato. No duplica pagos ya detallados ni atribuye lo anterior al método del abono nuevo.

El tablero **Gestión de Compras** presenta total comprado, documentos, crédito por pagar y proveedor con mayor compra; el KPI de crédito suma solo saldos positivos por documento y muestra el total a favor por separado en su nota y en el filtro correspondiente, sin compensar proveedores entre sí. Ofrece vistas de CPE (facturas, boletas y notas), órdenes de compra y registros sin documento. En la copia, `Otro documento` se agrupa como «Sin documento». La búsqueda/filtros incluyen proveedor, tipo, estado, usuario, rango de fechas y fecha del documento o de registro; la sucursal y almacén activos vienen del selector global y los registros quedan limitados a ese alcance. **Nuevo ingreso · Excel** exporta líneas positivas de compras recibidas (no notas ni servicios), con fecha de recepción, documento, código, producto, unidad, cantidad ingresada, precio de venta vigente y stock actual del almacén. Omite costos para facilitar su entrega a vendedores. La fuente mostraba filtro de sucursal y usuario; el clon usa el selector global para la sucursal/almacén y el filtro de usuario local.

La captura de productos de una compra admite añadir desde inventario o importar `.xls`, `.xlsx` y `.csv` (máximo 5 MB y 200 filas). El asistente local separa selección de archivo, hoja, mapeo de columnas y revisión; detecta encabezados comunes y deja elegir código, producto, cantidad, costo unitario con IGV, lote y vencimiento. Deshabilita las hojas sin encabezado y línea de producto. La vista previa enlaza productos activos por coincidencia exacta de código/nombre o permite asociar manualmente cada línea de proveedor a un producto existente; valida cantidad, costo y lote/vencimiento según el documento y motivo de devolución, combina filas idénticas y bloquea la importación si quedan líneas sin asociar o filas inválidas. Si se omite el costo, usa el costo actual del inventario y lo señala en la vista previa. La importación no crea productos ni guarda la compra. El asistente observado en el origen también acepta su propia lista de proveedores/productos y menciona uso de IA. Las líneas importadas conservan código/nombre del artículo según el proveedor; tras recibir la compra, la siguiente importación del mismo proveedor sugiere la asociación anterior si no es ambigua y el producto sigue activo. El usuario puede cambiar o confirmar la asociación en la revisión; al recibir esa compra, la elección confirmada pasa a ser la asociación preferida para futuras importaciones del mismo proveedor. Asociaciones previas incompatibles sin confirmación manual se ocultan en vez de elegir un producto al azar. El mapeo no crea productos y queda limitado a ese proveedor local. La extracción IA sigue pendiente.

El botón **Subir XML** lee en el navegador archivos UBL 2.0/2.1 de factura tipo 01, boleta tipo 03, nota de crédito y nota de débito (máximo 5 MB). Carga tipo, número, fecha, proveedor y líneas; exige que el RUC coincida con un proveedor activo local y luego reutiliza la vista previa y asociación manual del importador. La tasa y afectación IGV importadas quedan como instantánea por línea, se ven en revisión/detalle y pueden corregirse antes de guardar; el formato de archivo también acepta las columnas opcionales `Afectación IGV` (10/20/30) y `Tasa IGV` (18/10.5). Admite PEN/USD y precios UBL con impuestos tipo 01; para USD se solicita la tasa PEN/USD antes de guardar. Se rechazan cargos/descuentos globales o por línea, otros tributos positivos, tasas no soportadas y diferencias mayores a 0.05 en la moneda del documento entre líneas y `PayableAmount`. Para notas, el tipo/serie/número/fecha de referencia se precargan cuando están en el XML, pero el usuario debe elegir motivo, confirmar proveedor, lotes y condición/abonos. El parser no verifica firma digital, CDR ni aceptación/estado SUNAT y nunca envía el XML. Las asociaciones confirmadas se guardan en la línea de compra y solo alimentan sugerencias cuando la compra se recibe. La lectura de campos sigue la guía técnica UBL 2.1 de [SUNAT](https://cpe.sunat.gob.pe/sites/default/files/inline-files/guia%2Bxml%2Bfactura%2Bversion%202-1%2B1%2B0%20%282%29_0%20%282%29.pdf); no constituye validación tributaria.

La página pública anuncia autocompletado al ingresar RUC ([fuente](https://facturalaya.com/sys/login), consulta del 8 de diciembre de 2026). La sesión autenticada muestra cuatro métodos de captura: buscar en SUNAT con RUC/serie/número, subir XML, foto o PDF mediante IA y llenado manual. El método SUNAT pide usuario y clave SOL; no ingresé ni guardé credenciales, no subí documentos y no registré operaciones. En el formulario manual se observaron proveedor con RUC, razón social, dirección, ubigeo y correo; serie/número, fecha de emisión, fecha de Kardex derivada, moneda, IGV, productos, pago/crédito, descuento y otros cargos. También vi el botón de búsqueda de datos del proveedor, pero no lo ejecuté. La copia ofrece búsqueda local, lectura UBL XML en el navegador y consulta RUC opcional en APIS.NET.PE para precargar datos editables en una compra o alta rápida. Requiere `APIS_NET_PE_RUC_TOKEN` en `.env.local`; no envía credenciales SOL ni valida directamente con SUNAT. La consulta no modifica el proveedor maestro desde una compra. SUNAT e IA siguen pendientes de integración autorizada.

Las notas de crédito y débito se registran manualmente como borradores con líneas, motivo y referencia obligatoria a Factura/Boleta (tipo, serie, número y fecha). Se pueden vincular de forma opcional a una compra recibida que coincida en proveedor, sucursal y los cuatro datos de referencia; así el ajuste se incorpora una sola vez a su saldo. Al guardar se bloquean números duplicados por proveedor, sucursal y tipo cuando el registro previo no está archivado. Una nota vinculada no genera una segunda cuenta por pagar: la nota de crédito resta su importe de la deuda original y la de débito suma solo la parte aún pendiente después de pagos. Si no se enlaza, la nota de crédito crea crédito a favor del proveedor (saldo negativo) y la de débito crea una deuda independiente. El detalle, la tabla, Cuentas por Pagar y CSV exponen el efecto y saldo netos; las vistas separan saldos pendientes, saldados y a favor.

Al aplicar una nota de crédito, `Anulación de la operación`, `Devolución total` y `Devolución por ítem` descuentan del stock las cantidades de sus líneas al costo promedio vigente y registran kardex; para productos con lote se elige el lote devuelto. Si la nota está enlazada, se rechaza devolver productos, lotes o cantidades que no figuran en la compra, o cantidades ya devueltas en notas anteriores. Los demás motivos solo ajustan deuda. Una nota de débito nunca modifica stock. La falta de stock o un lote inválido detiene la operación completa. Los pagos de notas de débito mantienen los egresos e historial en Caja Chica; una nota de crédito no representa un pago ni admite abonos. Son reglas locales implementadas a partir de campos de referencia observados; el sistema original no aportó registros para verificar casos de ajuste. No se certifican criterios contables o tributarios: el XML importado solo se lee localmente, no se genera ni valida, tampoco se crean CDR o envíos SUNAT.

```mermaid
flowchart TD
  A[Capturar nota del proveedor] --> B[Validar tipo, referencia, motivo y líneas]
  B --> C[Guardar como borrador]
  C --> D{Aplicar nota}
  D --> E{NC con motivo de anulación o devolución?}
  E -- Sí --> F[Descontar cantidades del stock y kardex]
  E -- No --> G[Conservar inventario]
  F --> H{Enlazar compra local?}
  G --> H
  H -- Sí --> I[Aplicar efecto pendiente a factura relacionada]
  H -- No --> J[Crear saldo independiente del proveedor]
  I --> K[Actualizar detalle, Cuentas por Pagar y reportes]
  J --> K
  K --> L{Nota de débito con pago?}
  L -- Sí --> M[Registrar egreso e historial en Caja Chica]
  L -- No --> N[Sin movimiento de caja]
```

El catálogo local de proveedores guarda código, tipo/número de documento, razón social, correo, celular, dirección y distrito/ubigeo. La lista muestra fecha, tipo y número de documento, código, razón social, estado y acciones; permite búsqueda, orden por columna y páginas de 10, 25, 50 o 100 registros. El código admite generación aleatoria de 8 caracteres alfanuméricos en mayúsculas; al guardar, el servidor normaliza y rechaza códigos duplicados. Gestión de Proveedores y Sucursales comparten el selector en cascada de departamento/provincia/distrito, guardan el código UBIGEO validado y conservan un campo manual para datos anteriores o ubicaciones ausentes de la instantánea local. El formulario de compra selecciona un proveedor existente por número y nombre, muestra sus datos de contacto sin modificarlos, y enlaza a Gestión de Proveedores para crear o actualizar el registro principal.

### Caja chica

```mermaid
flowchart TD
  A[Movimiento manual o cobro de otro módulo] --> B[Validar importe, fecha y medio]
  B --> C[Guardar en sucursal activa]
  C --> D{¿Proviene de una operación?}
  D -- Sí --> E[Enlazar módulo e identificador de origen]
  D -- No --> F[Conservar concepto y referencia manual]
  E --> G[Consultar movimientos y saldo local]
  F --> G
  G --> H{¿Hay que corregir?}
  H -- Sí --> I[Crear asiento compensatorio]
  H -- No --> J[Conservar el asiento inmutable]
  G --> K[Filtrar por fechas, sucursal seleccionada, moneda y vendedor/responsable]
  K --> L[Ver ingresos y egresos · exportar CSV]
  K --> M{¿Hoja de liquidación?}
  M -- PEN --> N[Incluir resumen local de ventas por medio]
  M -- USD --> O[Sumar movimientos de caja en USD]
  N --> P[Imprimir o guardar PDF]
  O --> P
```

Los movimientos manuales guardan fecha, moneda, medio, concepto y referencia. También se registran automáticamente aquí los pagos iniciales y abonos de ventas, compras, hotel y taller, y el equivalente PEN de cada operación de divisas, con enlace al registro que los originó. Una devolución por nota de crédito confirmada como ya realizada crea además un egreso local con enlace a la venta y motivo «Devolución por nota de crédito»; no transfiere dinero externo. La vista local resume Factura, Boleta y Nota de Venta por medio de pago, saldo por cobrar y total. La pestaña Caja Chica Premium complementa con balance, abonos por fecha, notas de ajuste separadas de efectivo, crédito pendiente, ventas por tipo y métricas de pagos; imprime en A4 o ticket desde el navegador. Su detalle «Ver comprobantes y sus pagos» enlaza cada número al recibo y, cuando el abono conserva `cashRecordId`, al movimiento exacto de Caja; el administrador carga también la sucursal/almacén de origen. Se respeta el permiso Caja y los pagos históricos sin ID se muestran sin enlace. PEN usa los importes normalizados y pagos fechados del libro. USD incluye documentos y notas con moneda USD y tasa guardada, movimientos anotados en USD y movimientos PEN enlazados a una fuente USD con tasa válida; movimientos sin origen/tasa USD se omiten del total USD. Esta conversión local conserva snapshots y no reescribe los asientos. En la fuente observada el 2026-12-09 también aparecían filas para Notas Crédito, Notas Débito y Abonos, pero la cuenta estaba vacía; la lógica equivalente por moneda y medio sigue pendiente de cotejo. Ingresos y egresos lista los asientos filtrables por fecha, sucursal, vendedor/responsable, moneda, búsqueda y tipo (todos/ingresos/egresos), con totales opcionales. En Ingresos y egresos, CSV y Excel aparecen junto al filtro y respetan su tipo seleccionado. Administradores pueden elegir una sucursal o «Todos»; el filtro consolidado consulta `/api/cash-dashboard` con sesión administrativa y rango de fechas, devuelve ventas resumidas y solo los campos de movimiento necesarios, y añade la sucursal en tabla y exportaciones. Si falla esa consulta, «Todos» queda vacía para evitar presentar una sucursal como consolidado; el administrador puede seleccionar la sucursal activa para consultar su estado local. Colaboradores permanecen en la sucursal activa. Este filtro consolida el libro de movimientos y el resumen de ventas; Apertura y cierre de caja sigue mostrando el turno del usuario en la sucursal activa. La tabla, CSV, Excel y hoja de liquidación muestran el origen; tabla y hoja enlazan ventas, devoluciones, compras, divisas, pedidos, estadías y órdenes de Taller cuando el registro está disponible para la sesión. En Caja consolidada, el administrador puede abrir cada origen verificado de cualquier sucursal, y el destino carga la sucursal y el almacén correspondientes. En la vista local, las ventas y compras abren su recibo o ficha, y los demás orígenes llevan a su módulo; las compras solo se enlazan a colaboradores con permiso. Ningún enlace registra ni cambia movimientos. Los movimientos de compra son navegables para administradores desde Cuentas por Pagar consolidado: la vista remota selecciona la compra por su ID aunque pertenezca a otra sucursal; colaboradores siguen el alcance de su sucursal/almacén y solo reciben enlaces a Compras si tienen ese permiso. Las hojas locales PEN/USD presentan los movimientos del rango y, para PEN, el resumen de ventas, con opción de imprimir o guardar como PDF desde el navegador. La hoja USD solo suma movimientos de caja anotados en USD y su selección es independiente de la moneda elegida en la tabla. POS Divisas registra en Caja el equivalente PEN y controla la cantidad extranjera en el producto de inventario enlazado; no se duplica como otro movimiento USD. Las hojas no incluyen notas de crédito/débito como cobros nuevos; un ajuste de compra puede generar saldo o pago enlazado, pero no altera efectivo sin registrar una operación. No se conectan a bancos ni concilian depósitos o medios de pago externos.

El filtro de vendedor usa el vendedor de la venta original (también para sus devoluciones) y, para movimientos manuales, la persona que los registró; los movimientos automáticos de otros módulos sin vendedor conservan su atribución original y solo aparecen con «Todos». Este filtro local no equivale a una asignación por vendedor en el sistema remoto. Pagos históricos sin detalle de medio aparecen en «Otros / sin detalle» para que el resumen no los atribuya a efectivo o tarjeta. El registro manual guarda tipo, fecha, moneda, monto, medio, descripción, detalle y referencia; permite vincular un proveedor local o consignarlo manualmente y anotar tipo/serie de un comprobante. El autor procede de la sesión local. No consulta SUNAT ni adjunta el archivo original.

En la tabla de Caja y en el detalle de la hoja de liquidación, los orígenes de ventas, devoluciones, compras, divisas, pedidos, estadías y órdenes de Taller enlazan al registro local cuando está disponible en la sucursal y almacén autorizados. Administradores pueden abrir orígenes verificados de cualquier sucursal desde Caja consolidada; el API confirma que el registro fuente exista y el enlace fija branchId/warehouseId para cargar su contexto. Ventas, compras, divisas y pedidos abren su recibo o ficha; Hotel y Taller abren un resumen de solo lectura con estado, importes y pagos, y permiten abrir el recibo vinculado cuando sigue disponible. Colaboradores mantienen alcance y permisos de su sesión. Ningún enlace registra, modifica ni anula movimientos.

En los historiales de abonos de Hotel y Taller, cada pago enlaza al movimiento de Caja original cuando el registro está disponible para la sesión. Caja abre ese movimiento por fecha, moneda y tipo y permite quitar el filtro para volver a la lista.

Los cobros automáticos de ventas, pagos de compras, Hotel y Taller, y las devoluciones de venta conservan el instante completo en el historial del documento; el asiento de Caja usa la fecha de ese instante en la zona `America/Lima`, no la fecha UTC, para mantener los cierres y reportes en el día operativo local.

#### Cálculo de Caja Chica Premium

```mermaid
flowchart TD
  A[Elegir período, sucursal, vendedor y moneda] --> B{¿Usuario administrador?}
  B -- Sí --> C[GET /api/cash-dashboard; validar rol admin]
  B -- No --> D[Leer ventas y movimientos permitidos de la sucursal activa]
  C --> E[Filtrar ventas, pagos, notas y Caja por fecha/sucursal/vendedor]
  D --> E
  E --> F{¿Moneda PEN o USD?}
  F -- PEN --> G[Usar importes normalizados del libro local]
  F -- USD --> H[Usar documentos USD con tasa guardada]
  H --> I[Conservar asientos USD; convertir PEN enlazado a origen USD y tasa válida]
  I --> J[Omitir del total USD los importes PEN sin origen/tasa USD]
  G --> K[Separar cobros, abonos, notas y movimientos manuales]
  J --> K
  K --> L[Calcular neto de Caja, neto de ventas y crédito pendiente]
  L --> M[Desglosar medios, documentos e indicadores]
  M --> N[Ver reporte o imprimir A4/ticket]
```

El neto de ventas suma documentos vigentes, agrega notas de débito y resta notas de crédito. Las notas son ajustes de valor y no entradas/salidas de caja. Abonos se asignan por fecha de cobro; crédito pendiente resta pagos al total ajustado. El ticket promedio se calcula sobre ventas del período en la moneda seleccionada. «Multipago» cuenta los documentos del período con más de un medio reconocido en pagos positivos del rango. La tasa de digitalización local divide tarjeta, transferencia o Yape/Plin entre esos pagos más el efectivo; crédito y pagos sin medio conocido no se atribuyen a digital ni efectivo. El origen observado tenía todas las filas en cero, así que la fórmula exacta sigue por cotejar con actividad autorizada.


### Apertura y cierre de caja por turno

```mermaid
flowchart TD
  A[Administrador activa control global] --> B[Operador abre turno en Caja Chica]
  B --> C[Guardar fondo inicial, usuario y sucursal]
  C --> D[Operador registra cobros y movimientos]
  D --> E{Efectivo PEN y control activo?}
  E -- Sí --> F[Exigir turno abierto del usuario]
  F --> G[Enlazar movimiento al turno]
  E -- No --> G
  G --> H[Consultar ingresos por origen y egresos]
  H --> I[Operador cuenta efectivo]
  I --> J[Servidor calcula efectivo esperado]
  J --> K[Guardar importe contado y diferencia]
  K --> L[Cerrar turno; conservar arqueo]
```

La opción global se puede activar en Administración del negocio o Configuración del Hotel. Al activarla, cada usuario puede tener un solo turno abierto por sucursal; el servidor toma identidad de la sesión y rechaza cobros o movimientos nuevos en efectivo PEN si ese usuario no abrió turno. Los movimientos creados por ventas, anulaciones, compras, hotel, taller, divisas y Caja Chica se enlazan al turno vigente del usuario que ejecutó la acción. La tabla de cierre agrupa ingresos y egresos por origen. El efectivo esperado se calcula como fondo inicial + ingresos en efectivo PEN − egresos en efectivo PEN; tarjeta, transferencia y Yape/Plin aparecen en el resumen, pero no suman al arqueo físico. Se guarda importe contado, diferencia, observación, hora y responsable del cierre; el registro queda inmutable y el historial permanece en Caja Chica.

La función local no concilia con banco, terminal, gaveta física ni otros servidores. No asigna movimientos históricos anteriores a un turno y limita el arqueo físico a PEN. Los abonos digitales de otros módulos se muestran agrupados, pero el turno corresponde al usuario de sesión que los registró; en equipos compartidos con sesión única, el PIN de restaurante no reemplaza esa identidad para caja.

### POS Divisas

```mermaid
flowchart TD
  A[Administrador vincula productos USD y EUR por sucursal] --> B{¿Productos válidos y sin stock previo?}
  B -- No --> C[Rechazar configuración]
  B -- Sí --> D[Guardar mapeo y cargar saldo histórico al inventario]
  D --> E[Registrar operación con tasa consultada para USD o manual]
  E --> F{¿Mapeo y saldo suficientes?}
  F -- No --> G[Rechazar sin cambios]
  F -- Sí --> H[Actualizar stock, costo promedio y kardex]
  H --> I[Crear movimiento PEN enlazado en Caja Chica]
  I --> J[Confirmar en una transacción SQLite]
  J --> K{¿Reporte de utilidad activado por administrador?}
  K -- Sí --> L[Consultar y exportar utilidad realizada]
  K -- No --> M[Reporte opcional no visible]
```

La fuente observada organiza Divisas por sucursal. En la copia, cada operación también usa el almacén activo para mantenerla integrada con el inventario multi-almacén local. Un administrador debe vincular un producto físico distinto para USD y EUR en cada sucursal. El producto debe estar activo, sin lotes, sin saldo ni movimientos previos en esa sucursal. Si ya existían operaciones sin almacén, su saldo y costo promedio se cargan al inventario del almacén principal al vincularlo. El mapeo queda fijo porque los movimientos históricos conservan el producto de moneda. Productos vinculados no se pueden editar, vender en POS general/restaurante, recibir en compras, usar en guías o como repuestos de taller, ajustar manualmente, transferir ni archivar; solo POS Divisas puede alterar su stock.

Cada operación guarda sucursal y almacén activos. Compra/venta, saldo, costo promedio, kardex y utilidades quedan separados por almacén; una venta valida el saldo del libro y del producto de ese almacén. Ambas generan el egreso/ingreso equivalente en PEN en Caja Chica y el movimiento de kardex enlazado dentro de la misma transacción. Los registros históricos sin almacén se interpretan en el principal. «Utilidades» reconstruye el costo promedio ponderado en orden de operación y un administrador puede activarlo permanentemente por sucursal después de mapear ambas monedas. Si no se activa, la pantalla no muestra el informe. Se captura medio de pago, monto recibido para venta, vuelto y tipo/serie de constancia local; el número correlativo se genera por sucursal y tipo. Los atajos observados F9 y F12 limpian el formulario y envían la operación local, respectivamente. La impresión reutiliza la configuración de comprobantes: papel A4/ticket de 78 mm, color y pie. Una corrección requiere registrar la operación inversa. No ejecuta transferencias. USD puede consultar compra/venta mediante la fuente pública de apis.net.pe, con caché de 15 minutos; se puede conservar la tasa manual si falla. Es un proveedor externo que reporta el dato como SUNAT, no una conexión directa con SUNAT. EUR permanece manual. En la inspección del 2026-12-11, la sucursal activa del origen no tenía productos USD/EUR configurados ni comprobantes. El selector rotulado «Condición de pago» mostró «Cargando…» al abrir y luego opciones de efectivo, tarjeta y transferencia; sin productos vinculados no se pudo registrar una operación para cotejar la constancia ni su relación con Ventas. La réplica tampoco crea una venta en el módulo Ventas ni emite un comprobante fiscal; ambos comportamientos requieren una muestra aprobada del negocio.

## Restaurante, hotel y taller

Restaurante POS, salón, cocina, recepción y taller abren como espacios de operación a pantalla completa, con selector de sucursal para administradores y sin navegación lateral. Los cambios guardados se notifican por SSE entre procesos Node que comparten el mismo archivo SQLite; los espacios operativos consultan cada 10 segundos como respaldo y para cambios de tiempo. Si al consultar estado se libera un no-show o se extiende una estadía según configuración, esa transición también se publica por SSE. Instancias con bases aisladas o en otros hosts no comparten cambios. El selector consulta el estado de la sucursal elegida; las acciones siguen usando la validación y transacción del servidor local.

```mermaid
sequenceDiagram
  participant UI as Sesión autorizada
  participant API as API local
  participant DB as SQLite
  participant SSE as Eventos SQLite + SSE
  participant OtraUI as Otra sesión
  UI->>API: Enviar acción
  API->>API: Validar sesión, permisos y datos
  API->>DB: Guardar dentro de la transacción
  DB-->>API: Confirmar operación
  API->>SSE: Publicar tipo y revisión
  SSE-->>OtraUI: Notificación sin datos del negocio
  OtraUI->>API: GET /api/state con su sesión
  API->>API: Filtrar por permisos, sucursal y almacén
  API-->>OtraUI: Estado autorizado
```

### Restaurante

```mermaid
flowchart TD
  A[Editar carta: elegir productos activos] --> B{¿Activar carta?}
  B -- Sí --> C[Activar una carta y pasar anteriores a borrador]
  B -- No --> D[Guardar como borrador]
  C --> E[POS muestra solo productos de carta activa]
  D --> F{¿Hay carta activa?}
  C --> Z[Archivar carta]
  D --> Z
  Z --> ZA[Ver cartas archivadas]
  ZA --> ZB{¿Restaurar?}
  ZB -- No --> ZC[Conservar archivada]
  ZB -- Sí --> ZD{¿Ya hay carta activa?}
  ZD -- Sí --> ZE[Desactivar vigente y reintentar]
  ZD -- No --> ZF[Restaurar estado anterior]
  F -- No --> G[POS muestra inventario activo con cálculo tributario admitido]
  E --> H[Armar pedido]
  G --> H
  H --> HD{¿Es pedido a domicilio?}
  HD -- No --> I{¿Producto pertenece a carta activa?}
  HD -- Sí --> HE{¿Delivery activo en sucursal?}
  HE -- No --> HN[Rechazar pedido]
  HE -- Sí --> HF[Capturar nombre, celular, dirección, canal y costo de envío]
  HF --> I
  I -- No --> J[Rechazar pedido sin cambios]
  I -- Sí --> K{¿Cobro al pedir?}
  K -- Sí --> L[Crear venta local y descontar stock]
  K -- No --> M[Guardar pedido sin comprobante]
  L --> N[Guardar pedido cobrado]
  M --> MP{¿Estado «Preparando» encendido?}
  N --> MP
  MP -- Sí --> MW[En espera]
  MW --> MS[Estación inicia preparación]
  MS --> O[Marcar listo]
  MP -- No --> MX[En preparación]
  MX --> O
  O --> OP{¿Delivery con seguimiento activo?}
  OP -- Sí --> ON[Entregar al repartidor: En camino]
  ON --> P[Cerrar entrega]
  OP -- No --> P[Entregar]
  P --> Q{¿Ya se cobró?}
  Q -- Sí --> R[Cerrar flujo]
  Q -- No --> S[Cobrar pedido]
  S --> T[Crear nota de venta local y actualizar kardex]
  N --> U{¿Anular desde Pedidos?}
  M --> U
  O --> U
  P --> U
  U -- Sí --> V{¿Tiene comprobante local?}
  V -- Sí --> W[Anular venta, restaurar stock y devolver pagos enlazados en Caja Chica]
  V -- No --> X[Cancelar sin cambios de caja o inventario]
  W --> Y[Guardar pedido como anulado]
  X --> Y
```

#### Selección de opciones del plato

```mermaid
flowchart TD
  A[Agregar plato al POS o Delivery] --> B[Cargar grupos de su categoría y grupos asignados al plato]
  B --> C{¿Tiene grupos obligatorios?}
  C -- No --> D[Permitir guardar sin selección]
  C -- Sí --> E[Elegir al menos una opción en cada grupo obligatorio]
  E --> F{¿Cumple modo único, múltiple o retirar ingredientes?}
  F -- No --> G[Deshabilitar envío del pedido]
  F -- Sí --> H[Calcular precio base + recargos]
  D --> H
  H --> I[Servidor valida grupos, opciones, retiro sin recargo y precio vigente]
  I --> J[Guardar instantánea de modo, nombre, opción y recargo]
  J --> K[Mostrar en detalle y comanda de la estación]
  J --> L[Copiar a venta local y descontar inventario]
  L --> M{¿Presentación del grupo?}
  M -- Dentro del plato --> N[Mostrar opción bajo la descripción]
  M -- Línea separada --> O[Mostrar recargo como adicional]
```

#### Impresión de comandas por estación

```mermaid
flowchart TD
  A[Guardar ajustes de comanda por sucursal] --> B[Elegir papel A4, 80 mm o 58 mm]
  B --> C[Elegir mostrar u ocultar precios de línea]
  C --> D[Guardar pie de comanda]
  E[Imprimir desde un pedido] --> F[Agrupar líneas por estación guardada]
  F --> G[Crear una hoja por estación]
  G --> H[Aplicar papel, precios opcionales, observaciones y pie]
  H --> I[Diálogo de impresión local del navegador]
  I -. requiere integración .-> J[Impresoras de red automáticas pendientes]
```

La Carta Virtual vincula una selección de productos activos al POS. La referencia indica un máximo de una carta por local; la copia aplica una carta no archivada por sucursal, permite combos independientes y archiva/restaura la carta. Al archivar la carta se puede crear otra; restaurar una carta archivada requiere archivar primero la carta actual. Si no hay carta activa, el punto de venta muestra el inventario activo completo. El servidor vuelve a comprobar que cada línea pertenezca a la carta activa de la sucursal y valida el precio vigente antes de guardar. El pedido puede asociarse a una mesa, registrar comensales, marcarse para llevar o tomar Delivery si está activo en la sucursal. Delivery requiere nombre, celular y dirección; guarda canal y costo de envío. Si cobra el restaurante, el cargo se agrega como línea de servicio al comprobante local; si cobra el repartidor, queda visible en el despacho, fuera de la venta. Con seguimiento activo, el flujo pasa de «Listo» a «En camino» y luego a «Entregado»; sin seguimiento se entrega directamente. Los canales solo clasifican el origen del pedido: no importan órdenes desde WhatsApp o aplicaciones. «Abrir POS» desde una mesa la deja preseleccionada. El Salón agrupa mesas por ambiente, muestra ocupación, cuentas abiertas, comensales y pedidos listos, y permite administrar las mesas. Las mesas con pedidos abiertos no se pueden archivar. Mesas, habitaciones y equipos tienen vistas separadas de activos/archivados y restauración reversible; las habitaciones con estadías activas y equipos con órdenes abiertas tampoco se pueden archivar. Cocina muestra pedidos abiertos y entregas de hoy, actualiza al recibir cambios SSE y conserva una consulta cada 10 segundos como respaldo; también puede emitir un timbre local cuando llega un pedido listo. La opción «Estado Preparando» agrega las etapas «En espera» y «Preparando». Cada línea de plato avanza de forma independiente: «En espera» → «Preparando» → «Listo»; los botones por línea actualizan el estado agregado del pedido (todos en espera, alguno en preparación o todos listos). Un plato iniciado o listo puede volver a espera; con tablet compartida activa, el servidor exige PIN y registra quién lo hizo. Si se apaga la opción, las líneas nuevas empiezan en «Preparando». La selección queda en cada pedido al crearlo. Configuración elige medio y momento de cobro, tipo de pedido inicial «Comer aquí/Para llevar» y si el nombre de la mesa se agrega a la observación del comprobante: «Al pedir» crea venta y descuenta inventario en la misma transacción; «Al terminar» habilita cobro desde Pedidos al marcar la entrega realizada. La caja también permite elegir precios alternativos activos; la selección se conserva en el pedido y comprobante. La configuración, jornada, canales, IGV y entrega se separan por sucursal. Cada pedido conserva la tasa seleccionada (18% o 10.5%) desde su creación; el comprobante local calcula el IGV de las líneas gravadas con esa tasa, aunque luego cambie la configuración. Moneda por sucursal admite soles o dólares. El catálogo y las existencias se mantienen en PEN; el POS convierte precios y envío a USD con el tipo de cambio PEN por USD. Cada pedido y comprobante conserva una instantánea de moneda y tipo de cambio para que los cambios posteriores no alteren documentos existentes. Caja, pagos y saldos internos siguen normalizados en PEN; el recibo muestra su importe convertido a la moneda del documento. Ventas anteriores sin instantánea se interpretan como PEN. El cierre de jornada organiza entregas y reinicia el correlativo local incluso si opera después de medianoche. La estación predeterminada y el pie se guardan con el pedido. Configuración puede asignar estaciones por nombre de categoría con líneas `Categoría=Estación`; un campo personalizado del producto «Destino de preparación (Restaurante)» tiene prioridad sobre la categoría, y ambas opciones quedan guardadas en cada línea y aparecen en comanda. Desde Pedidos, «Imprimir comandas por estación» genera una hoja por cada estación presente en el pedido. Configuración por sucursal permite imprimir esas hojas en A4, Ticket 80 mm o Ticket 58 mm, elegir diseños Clásica/Letra grande/Enmarcada/Ahorra papel, mostrar precios de comanda y añadir su pie. El panel también configura precuenta Clásica/Con tu negocio/Para factura/Ahorra papel, papel 80/58 mm, precio unitario opcional y mensaje de cierre. Pedidos puede imprimir una precuenta informativa con líneas, total, abonos y saldo; no crea venta ni movimiento de caja. La impresión usa el diálogo local del navegador; la impresión automática en impresoras de red sigue pendiente. Las notas rápidas de «Personalización del plato» se configuran por sucursal, se aplican a cada línea del POS y de las adiciones de Delivery, no alteran precios, quedan copiadas en el pedido y aparecen en la comanda de su estación. La ruta local es `/sys/restauranteconfig/personalizacion`. La pestaña de opciones de platos admite grupos por categoría y por plato (se combinan), selección única o múltiple, modo «Retirar ingredientes» sin recargo, obligatoriedad, opciones con recargo y salida dentro del plato o en línea separada. El modo (incluido retirar), las selecciones y sus precios se copian al pedido, comanda y venta; editar o borrar la configuración no altera pedidos históricos. Los combos locales admiten precio fijo en PEN, entre 1 y 20 grupos de elección, opciones obligatorias u opcionales y selección única o múltiple. El POS permite elegir componentes y cantidad entera; cada componente conserva estación y consume su stock cuando se cobra. Para imputar el precio del paquete en la venta, el servidor distribuye los céntimos según el precio vigente de cada producto y ajusta el último componente por redondeo. Pedido, comanda, comprobante y adiciones de Delivery guardan el nombre y las elecciones como instantánea; si se anula el Delivery, se revierten también sus comprobantes y existencias. En origen, la tarjeta dice «Paquetes a precio fijo donde el cliente elige: menú del día, menú ejecutivo, combos» y Carta Virtual indica un máximo de una carta por local. No había cartas ni productos para observar el editor de combos o una venta; la selección por grupos y distribución de precio entre componentes son inferencias locales pendientes de cotejo con el negocio. Carta y combos se guardan y validan por sucursal; registros históricos sin `branchId` se interpretan como pertenecientes a la sucursal principal. En pedidos Delivery en espera o preparación, Pedidos permite agregar líneas. «Todo el delivery» muestra las líneas anteriores en detalle de solo lectura; «Solo lo nuevo» resume ese pedido y lista únicamente los artículos agregados. Si el Delivery aún no tiene comprobante, el total acumulado se cobra una sola vez según el momento configurado. Si ya se cobró, se crea un comprobante separado por los artículos nuevos y no se repite el envío; al anular el pedido se anulan juntos todos sus comprobantes y se revierten sus existencias. La referencia no permitió observar ejemplos de cobro de esta adición, por lo que el comprobante separado para Delivery ya cobrado es una regla local conservadora que debe validarse con el negocio. Cada pedido se cobra una vez. Desde Pedidos se pueden anular pedidos en espera, preparación, en camino o entregados: si existe comprobante local, una sola transacción anula la venta, restaura el stock y registra egresos de devolución enlazados; sin comprobante, solo cancela el pedido. El estado y motivo quedan en el historial. Las protecciones de Ventas impiden anular si hay notas de ajuste ligadas. Siguen pendientes la conciliación del dinero recibido por el repartidor y la impresión automática de comandas en red. Se anulan platos individuales antes del cobro; se excluyen componentes de combo y pedidos con cobros, que requieren anulación completa coordinada para coordinar caja e inventario. La sincronización entre instalaciones con bases aisladas o en otros hosts sigue pendiente.

Al guardar desde POS Restaurante, la acción «Ver pedido» o «Ver y cobrar pedido» abre el registro recién creado por ID. Los movimientos de Caja enlazan al mismo pedido y la ficha del pedido puede abrir su venta local asociada.

**Reporte Inteligente:** ofrece «Menú Inteligente» y «Pulso del Restaurante», rangos de 7/30 días, mes actual o fechas manuales, y XLSX. El pulso resume comprobantes locales de restaurante vinculados a pedidos; filtra ventas por fecha de comprobante y recepción por fecha de alta. El menú ordena productos por unidades cobradas y agrupa importe según la categoría actual del catálogo. La referencia dejó el análisis cargando y no expuso resultados, por eso estos indicadores son cálculos locales y no una reproducción verificada de IA. No se envían datos a un proveedor de análisis.

#### Carta pública y código QR

```mermaid
flowchart LR
  A[Activar carta] --> B[Mostrar enlace /carta/{id}]
  B --> C[Generar y descargar QR PNG]
  B --> D[Visitante abre la carta pública]
  D --> E{Carta activa y válida?}
  E -- No --> F[404]
  E -- Sí --> G[Leer productos seleccionados que siguen activos]
  G --> H[Mostrar nombre, categoría, unidad y precio actual]
```

La vista pública local `/carta/{id}` y su QR están disponibles para cartas activas. El servidor valida el estado de la carta y limita la respuesta a sus productos activos; las fotos públicas vuelven a comprobar esa relación. Los precios se convierten según moneda y tipo de cambio de la sucursal. Al desactivar o archivar la carta, el enlace deja de mostrar el contenido. El enlace usa el host desde el que se abrió la administración; si se genera desde `localhost`, solo será accesible desde ese equipo. Esta pantalla es solo informativa: no crea pedidos, pagos ni ventas. La referencia confirma enlace y QR, pero la cuenta inspeccionada no tenía cartas para comparar el diseño público.

### Hotel

```mermaid
flowchart TD
  A[Elegir habitación y fechas] --> B{¿Rango se superpone con estadía abierta?}
  B -- Sí --> C[Rechazar reserva]
  B -- No --> D{¿Reserva futura con adelanto obligatorio?}
  D -- Sí, falta el mínimo --> E[Rechazar reserva]
  D -- Sí, cumple --> F[Guardar reserva y adelanto]
  D -- No --> G[Guardar reserva; adelanto opcional]
  F --> H[Guardar historial y crear ingreso de Caja Chica]
  H --> C1{¿Recepción cancela la reserva?}
  G --> C1
  C1 -- No --> NS1{¿Pasó la hora configurada o la llegada informada + 60 min?}
  C1 -- Sí --> C2{¿Tiene adelanto?}
  C2 -- No --> C3[Cancelar reserva; liberar fechas]
  C2 -- Sí --> C4[Exigir permiso y motivo; conservar pago y movimiento de caja]
  NS1 -- No --> I[Check-in]
  NS1 -- Sí --> NS2[Marcar reserva Atrasada]
  NS2 --> NS3{¿Liberar habitación según configuración?}
  NS3 -- Sí --> NS4[Liberar habitación; conservar reserva]
  NS3 -- No --> NS5[Mantener habitación apartada]
  NS4 --> NS6{¿Huésped llega?}
  NS5 --> NS6
  NS6 -- Sí --> I
  NS6 -- No --> NS7[Recepción marca No se presentó]
  NS7 --> NS8[Cancelar reserva; conservar adelanto]
  I --> V{¿Pasó la hora de salida más la tolerancia?}
  V -- No --> J[Registrar abonos con fecha, medio y referencia]
  V -- Sí --> W[Marcar habitación Atrasada en recepción]
  W --> X{¿Extensión automática activada y llegó su hora?}
  X -- Sí --> Y[Sumar noches y actualizar salida y saldo]
  X -- No --> Z[Recepción revisa y decide]
  Y --> J
  Z --> J
  J --> K{¿Saldo cero?}
  K -- No --> J
  K -- Sí --> L[Check-out]
  L --> O[Emitir comprobante local configurado]
  O --> M[Habitación pasa a limpieza]
  M --> N[Marcar limpieza terminada]
  M --> AA[Archivar estadía cerrada]
  O --> S{¿Anular desde historial?}
  S -- Sí --> T[Anular venta, restaurar stock asociado y devolver pagos enlazados]
  T --> U[Marcar estadía anulada; habitación sigue en limpieza]
  U --> AA[Archivar estadía cerrada]
  AA --> AB[Consultar lista archivada]
  AB --> AC[Restaurar al estado previo]
```

Las fechas de salida deben ser posteriores al ingreso. La habitación no admite reservas solapadas. Configuración se guarda por sucursal y permite elegir cobro al ingreso o a la salida, bloquear reservas futuras, definir hora de salida y tolerancia, exigir adelanto mínimo, comprobante local predeterminado y regla no-show. La tolerancia predeterminada es 60 minutos. Pasada la hora de salida más la tolerancia, el tablero marca la habitación como atrasada en rojo; la marca no libera la habitación ni cobra por sí sola. Configuración puede asociar un servicio activo del catálogo al cargo por salida tardía; Recepción lo agrega con un toque, una vez por fecha local vencida. El precio se copia a la cuenta y al comprobante local posterior, pero el cargo no registra un pago. La extensión automática está desactivada inicialmente; si se activa, suma las noches vencidas a una estadía ocupada desde la hora configurada, mueve la fecha de salida y actualiza el saldo sin crear pagos; Recepción muestra cuántas noches añadió. El no-show usa una hora de liberación configurable por sucursal (predeterminada local: 18:00); si se informó una llegada posterior, espera una hora después de esa hora. Al vencer, la reserva queda «Atrasada» y la regla elige liberar la habitación o mantenerla apartada. La reserva nunca se cancela automáticamente: recepción marca «No se presentó» cuando corresponde, conserva los adelantos y no genera una devolución. La cancelación manual sin adelanto libera las fechas. Con adelanto, exige permiso local `bookings:cancelWithAdvance` y motivo; la copia conserva el historial de pagos y sus movimientos de Caja Chica, sin generar devolución automática. La referencia observada ofrece el permiso «Anular cargos y abonos de la cuenta de una estadía», pero no se pudo verificar si al cancelar devuelve, retiene o anula esos abonos; falta confirmar esa regla contable antes de afirmar paridad. Si la habitación ya se reasignó, el check-in tardío se rechaza para evitar doble ocupación. Un adelanto inicial y cada pago posterior guardan fecha, medio, referencia e ID del movimiento de Caja Chica dentro de la misma transacción; el servidor impide exceder el saldo. Cada pago conserva tipo, número, fecha e importe de un recibo local que Recepción puede consultar e imprimir. Es un documento no fiscal, no se envía a SUNAT y no se suma como venta aparte; el comprobante completo del check-out sigue siendo la venta local de la estadía. **Tipos de habitación** se mantienen por sucursal con capacidad y tarifa base. El tablero de recepción agrupa la selección por piso mediante filtros con cantidad de habitaciones; `/sys/hotelconfig/plano` local ofrece una cuadrícula por piso con habitaciones y referencias arrastrables, y guarda posiciones por sucursal. La fuente muestra los mismos controles, pero no tenía piezas; el tamaño, la geometría, los límites y la disposición inicial locales requieren cotejo con habitaciones reales. Al asignar un tipo a una habitación, nombre, capacidad y tarifa se copian como valores iniciales; el hotel puede ajustar la tarifa por habitación. Si se activa reservar por tipo, recepción selecciona el tipo y el servidor asigna una habitación física libre para las fechas solicitadas; si no hay disponibilidad, rechaza la reserva. El registro conserva la habitación asignada para el check-in y la sobreventa queda bloqueada. Cambiar el nombre de un tipo actualiza la etiqueta de las habitaciones asociadas y no cambia su tarifa. Un tipo no se puede archivar mientras una habitación activa lo use. La estadía ofrece servicios activos del catálogo con unidad «Servicio» mediante hasta 8 accesos rápidos configurables y ordenables por sucursal, además de búsqueda completa; mientras no se configure la lista usa los primeros 4 servicios disponibles. Recepción también puede bloquear habitaciones por un motivo configurado (por defecto: reparación, pintura o fumigación); el bloqueo impide reservas y check-in, y no se admite mientras haya una estadía o reserva activa. El precio queda guardado como instantánea, se suma al hospedaje y se muestra como línea propia en el comprobante. Check-out crea el comprobante local en ventas con el historial de pagos y sus IDs de Caja Chica, y aplica la opción de limpieza posterior de la sucursal: pasa a limpieza por defecto o queda libre de inmediato si se apaga; estos servicios no descuentan existencias y no se pueden archivar mientras estén ligados a estadías activas. Desde el historial se puede anular el comprobante de una estadía cerrada: revierte inventario asociado y registra la devolución de pagos enlazados; la estadía pasa a anulada y la habitación permanece en limpieza. Las estadías terminadas o canceladas se pueden archivar y restaurar desde una pestaña aparte sin modificar sus pagos, comprobantes ni movimientos; al restaurar un estado abierto se vuelve a validar que no se solape con otra reserva. Factura requiere RUC válido. Ningún documento se envía a SUNAT. La apertura/cierre de caja por turno está implementada desde Caja Chica y comparte una opción global con Configuración del Hotel y Administración del negocio. IGV (18 % o 10,5 %) y glosa de Amazonía se configuran por sucursal; la tasa y la opción de glosa quedan como instantánea en cada comprobante local nuevo. Siguen pendientes definir la regla contable de cancelación con adelanto y cotejar el plano con habitaciones reales y sincronización entre instalaciones con bases aisladas o en otros hosts.

Clientes admite hasta 30 campos propios tipados de huéspedes, con listas y validación de campos obligatorios. Se administran desde **Clientes → Campos personalizados** o `/sys/client?campos=1`, aparecen en la ficha del cliente y en la reserva/estadía. Al vincular un cliente, sus valores se copian al registro hotelero y las ediciones completadas durante la estadía actualizan su ficha dentro de la misma transacción. El check-in muestra esos datos y vuelve a validar los campos obligatorios antes de confirmar.

La estadía también solicita tipo/número de documento y nacionalidad; nacimiento, sexo, país de residencia, celular y correo se recuperan cuando existen en la ficha. Los cuatro primeros pueden completarse en el formulario hotelero; datos de identidad y nacionalidad se vuelven a validar en servidor antes de guardar y confirmar check-in.

**Reportes del hotel:** elige hoy, 7 días, este mes, mes pasado o un rango manual. El resumen calcula ocupación y noches vendidas mediante el cruce de check-in/check-out de cada reserva con cada noche del rango; cobros se agrupan por la fecha de abono y el promedio por noche divide esos abonos entre las noches vendidas. Cuenta ingresos de estadías con entrada en el período y huéspedes únicos por documento (o nombre si falta documento). Muestra ocupación por medianoche, comprobantes emitidos por tipo de habitación y una tabla de habitaciones que se puede ordenar. **Registro de huéspedes** agrega documento, nacionalidad, estancia y campos personalizados guardados; la descarga XLSX contiene hojas de resumen, habitaciones y estadías, o solo el registro al elegir esa pestaña. Las consultas usan el contexto de sucursal actual. El archivo es local y debe compararse con el formato y requisitos MINCETUR vigentes antes de presentarlo.

El reporte incluye además **Pagos en estadías canceladas**: lista y suma pagos aún asociados a reservas canceladas sin una venta anulada enlazada, filtrados por la fecha de anulación o, en registros antiguos, la última actualización. Se muestran aparte, no se suman a ingresos ni a devoluciones. Identifica no-shows con retención local y cancelaciones manuales cuyo tratamiento sigue por confirmar; el XLSX añade una hoja aparte. La fecha de última actualización en registros antiguos es una aproximación, no una fecha de cancelación confirmada.

```mermaid
flowchart LR
  A[Elegir rango y vista] --> B[Leer estadías, habitaciones y abonos locales]
  B --> C[Calcular noches y ocupación]
  B --> D[Agrupar pagos y comprobantes]
  B --> E[Preparar registro de huéspedes]
  C --> F[Consultar o descargar XLSX local]
  D --> F
  E --> F
```

### Taller

```mermaid
flowchart LR
  A[Configurar serie OSxx y número inicial por sucursal] --> B[Registrar equipo y propietario]
  B --> C[Recibir equipo / orden]
  C --> D[Diagnóstico]
  D --> E[Aprobación del cliente]
  E --> F[Reparación y costos]
  F --> G[Control de calidad]
  G --> H{¿Revisión configurada completa?}
  H -- No --> I[Completar control de calidad]
  I --> H
  H -- Sí --> J[Marcar listo]
  J --> K{¿Saldo pagado?}
  K -- No --> L[Registrar abono: fecha, medio y referencia]
  L --> K
  K -- Sí --> M[Emitir nota de venta local sin nuevo cobro]
  M --> N[Enlazar comprobante, entregar equipo y calcular garantía]
  N --> O{¿Anulación posterior?}
  O -- No --> P[Consultar historial y garantía]
  O -- Sí --> Q[Ingresar motivo y revisar repuestos que regresaron]
  Q --> R{¿La orden conserva asignación original?}
  R -- Sí --> S[Devolver unidades elegidas a sus lotes originales]
  R -- No --> T[Confirmar consumo histórico y elegir lotes existentes]
  S --> U[Anular comprobante y asentar egresos locales]
  T --> U
  U --> V[Marcar orden cancelada y guardar auditoría]
```

La primera puesta en marcha exige configurar la serie (`OS` + dos caracteres) y el número inicial por sucursal antes de recibir equipos. El número inicial se aplica al primer correlativo; el servidor contrasta órdenes existentes al recuperar un contador faltante. Una vez creada una orden, no permite cambiar el número inicial, y editar la serie conserva el contador de la sucursal para evitar duplicados. El tablero enlaza a la configuración cuando falta la serie y solo pide registrar equipo después de configurarla; el editor de columnas incluye serie y número inicial para completar el arranque desde una sola pantalla. La configuración del taller se guarda por sucursal y aporta la serie de órdenes, la lista de técnicos, tipos de equipo, los días de garantía, la lista de control de calidad, el momento de consumo y la puerta de aprobación del presupuesto. Los tipos de equipo se editan uno por línea (hasta 50); los equipos nuevos solo aceptan tipos vigentes y el historial conserva su valor aunque luego se retire de la lista. Si hay técnicos registrados, el formulario los ofrece en un selector y el servidor rechaza asignaciones nuevas fuera de la lista. Cada orden conserva la opción vigente al registrarse: con aprobación, el diagnóstico pasa por autorización antes de reparar; sin aprobación, puede iniciar reparación directamente. Cada sucursal tiene su propio correlativo. Cada revisión configurada debe completarse para marcar la orden como lista. La garantía local se puede activar por sucursal; su plazo predeterminado es 30 días, se fija al aprobar o iniciar reparación y empieza a contar al entregar. La cobertura admite hasta 50 líneas de servicio con días propios y límites opcionales de kilómetros/horómetro acumulados desde la entrega. Las líneas se editan hasta entregar; al entregar, cada una conserva su fecha final y la lectura inicial para límites por uso. La orden admite lecturas opcionales al ingreso y al entregar; si se configura un tope, el sistema pide confirmar la lectura de entrega, la guarda como base y vuelve a validar la lectura actual al abrir una revisión. Al anular una orden entregada con comprobante, la persona ingresa un motivo y registra solo las piezas que regresaron físicamente e inspeccionadas; las órdenes recientes reponen cantidades parciales en sus lotes originales. Para órdenes históricas sin asignación guardada, la interfaz pide confirmar que el consumo ya fue descontado y permite asignar cada devolución a lotes existentes del almacén de la orden; repuestos sin lote usan una cantidad directa. Si falta producto o lote disponible, no se repone automáticamente. La anulación del comprobante genera egresos locales enlazados a los pagos registrados, sin ejecutar una devolución externa de dinero. La garantía general por orden se mantiene para compatibilidad con órdenes antiguas. Cuando vuelve un cliente con cobertura por fecha activa, el sistema abre una nueva orden de revisión enlazada a la original. Se inicia sin cargos, abonos ni movimientos de stock automáticos; el servidor bloquea también los abonos directos. La decisión local de aceptar o rechazar el reclamo requiere fundamento y guarda fecha, responsable y auditoría; no cambia el avance ni agrega cargos o consumo de stock. Los límites por uso y los criterios de decisión requieren cotejo con el negocio y la referencia. Los límites por uso son una regla local inferida y aún requieren cotejo con el negocio y la referencia. Cada abono posterior al registro conserva fecha, medio, referencia y vínculo al ingreso de Caja Chica; el servidor impide superar el saldo. Mano de obra, repuestos del inventario y cargos manuales forman el presupuesto. La configuración define si el stock se descuenta al recibir el equipo (predeterminado local, igual que la referencia observada) o al iniciar reparación; cada orden guarda su opción y cada salida queda en el kardex. Si se elige inicio de reparación, los repuestos añadidos durante esa etapa se descuentan al guardar la orden. La orden no puede entregarse con saldo. Al entregar, el sistema emite y enlaza una nota de venta local NV01 con el historial de pagos existente; no registra otro ingreso de caja ni vuelve a descontar repuestos. La orden muestra su número de comprobante y bloquea su anulación directa desde Ventas. Es un documento local y no se envía a SUNAT. La configuración también controla un enlace manual de WhatsApp: tras cambiar el estado, la orden muestra un botón que abre un texto prellenado con cliente, equipo y estado; el envío lo inicia el usuario. No hay mensajes automáticos ni seguimiento por enlace.

#### Taller: orden cobrada, entregada y enlazada a Caja — UI 17/12/2026

En base desechable se configuraron serie/correlativo, equipo, orden, repuesto, etapas, dos abonos y entrega. Stock se descontó al iniciar reparación; la puerta de saldo rechazó la entrega antes del pago. Al liquidar S/69 se creó la nota local NV01-00000001. Caja muestra ambos pagos y navega a la orden de origen. Evidencia operativa y limitaciones en [pruebas funcionales](PRUEBAS-FUNCIONALES.md#taller--caja-entrega-y-saldo--17-de-diciembre).

```mermaid
flowchart TD
  A[Configurar serie y política de consumo] --> B[Registrar equipo y recibir orden]
  B --> C[Diagnosticar y presupuestar]
  C --> D[Esperar aprobación]
  D --> E[Iniciar reparación: consumir repuesto]
  E --> F[Control de calidad: listo para entregar]
  F --> G{Saldo pendiente?}
  G -->|Sí| H[Registrar abonos locales]
  H --> G
  G -->|No| I[Entregar: generar comprobante local]
  I --> J[Guardar pagos existentes sin duplicarlos]
  J --> K[Caja: movimientos enlazados al origen Taller]
  K --> L[Consultar orden y recibo]
```

En el caso observado: orden OS01-000001, repuesto y labor S/69, stock 2→1, pago S/30 por transferencia y S/39 por tarjeta, saldo cero; la entrega creó NV01-00000001. El intento anterior de entregar con saldo S/69 quedó bloqueado. Esto acepta solo el flujo básico por UI; el apartado de garantía, citas, PIN, lotes en devolución, seguimiento público e impresión requiere recorridos independientes. No certifica paridad 1:1.

### Columnas configurables del tablero

La inspección de `/sys/tallerconfig` confirmó que las columnas pertenecen al tablero de órdenes. La configuración fuente muestra siete etapas iniciales: Recepción → Recibida, Diagnóstico → En diagnóstico, Repuestos → Esperando aprobación, Aprobación → Aprobada, Reparación → En reparación, Control → Lista para entregar y Entrega → Entregada. Recepción y Entrega son los extremos fijos. Cada columna intermedia tiene nombre, estado del sistema, color y activación; se puede ordenar, editar, desactivar o añadir. Más de una columna puede apuntar al mismo estado.

El clon reproduce esas columnas por sucursal. Desde **Configuración del taller → Columnas del tablero** se cambia nombre, estado, color, orden y activación; el clon guarda el conjunto al pulsar **Guardar configuración**, mientras que la referencia indicaba guardado instantáneo. El servidor limita el tablero a 20 columnas, valida nombres/IDs/colores, y mantiene fijas Recepción y Entrega. El tablero aplica los nombres, colores, orden y activación guardados para la sucursal. Incluye contadores que abren la lista de abiertas, vencidas, por vencer hoy, pendientes de aprobación y entregadas hoy, además del orden ascendente/descendente por fecha prometida. Las órdenes guardan el ID de columna además de su estado para distinguir etapas duplicadas; las órdenes anteriores a la función se ubican en la primera columna activa que coincide con su estado. Arrastrar una orden al siguiente estado permitido mueve la columna y conserva las validaciones del flujo: aprobación, consumo de repuestos, lista de control y cobro antes de entregar. También se puede mover una orden entre columnas que comparten estado sin cambiar su etapa del sistema. Las columnas vacías permiten elegir una orden compatible desde una lista, además del arrastre manual. Una orden cuyo estado quedó sin columna activa aparece en **Sin columna activa** para que no se pierda del tablero.

```mermaid
flowchart LR
  A[Configuración del taller] --> B[Ordenar, editar, activar o añadir columnas]
  B --> C[Asignar nombre, estado del sistema y color]
  C --> D{¿Configuración válida?}
  D -- No --> B
  D -- Sí --> E[Guardar columnas y técnicos en la sucursal]
  E --> F[Mostrar órdenes en el tablero]
  F --> G[Arrastrar una orden a una columna de avance permitido]
  G --> H{¿Estado y reglas del negocio válidos?}
  H -- No --> F
  H -- Sí --> I[Guardar estado y columna de la orden]
```

La lista de **Técnicos y permisos** puede vincular hasta 50 colaboradores activos de la misma sucursal con permiso de edición en Taller. Sus cuentas alimentan las opciones de técnico de órdenes y citas; los informes usan el nombre guardado en cada orden. Los nombres manuales existentes se conservan para compatibilidad. La matriz de módulos y acciones de cada colaborador se configura en Gestión de Usuarios. La referencia indicaba un rol vendedor con acceso completo para administradores, pero no tenía colaboradores activos para permitir cotejar si la matriz local coincide. La tablet compartida ya está implementada localmente con PIN scrypt por técnico (4–6 dígitos), bloqueo de cinco minutos, verificación server-side, restricción de cobro/anulación y auditoría por técnico/sesión; la fuente no tenía usuarios ni órdenes para cotejar excepciones. El enlace público de seguimiento muestra número de orden, estado y fecha prometida, se puede renovar o revocar y no revela datos del cliente, diagnóstico ni presupuesto. Después de cambiar el estado, Taller puede abrir un mensaje prellenado de WhatsApp con teléfono, orden y etapa; el usuario inicia el envío y no se automatiza. La paridad de estos flujos con la referencia sigue por cotejar. Siguen pendientes los avisos automáticos y documentos del taller. La resolución local de reclamos guarda decisión, fundamento, fecha y responsable, pero sus criterios de aceptación/rechazo requieren validación con el negocio. La captura de kilometraje/horómetro y validación local de topes está implementada, pero requiere cotejo con la referencia. La agenda local de citas está descrita abajo y su flujo requiere cotejo porque no se observaron citas reales. Las órdenes entregadas, pagos, repuestos y cambios de estado se propagan por SSE entre procesos Node que comparten el mismo archivo SQLite; las pantallas de operación conservan sondeo periódico como respaldo. Bases de datos aisladas no se sincronizan.

```mermaid
flowchart TD
  A[Crear colaborador en Gestión de Usuarios] --> B[Asignar sucursal y permiso Taller con edición]
  B --> C[Marcar como técnico en Configuración del taller]
  C --> D{¿Activo y en la sucursal configurada?}
  D -- No --> E[Servidor rechaza la asignación]
  D -- Sí --> F[Mostrar en órdenes y citas]
  F --> G[Guardar el nombre en la orden e informe]
  H[Desactivar o retirar permiso Taller] --> I[Dejar de ofrecer para nuevas asignaciones]
  I --> J[Conservar nombres históricos]
```

### Agenda de citas del taller (flujo local inferido)

La referencia muestra «Citas en el taller» apagado: mientras está apagado, el menú del Taller no muestra «Citas» y `/sys/tallercitas` devuelve 404. El control indica que el permiso «Crear, mover y cancelar citas» determina quién las gestiona. La cuenta inspeccionada no tenía citas ni colaboradores, así que no se pudieron comprobar disponibilidad, campos ni reglas operativas. En el clon el ajuste es por sucursal, inicia apagado, oculta el enlace y rechaza cambios directos en el servidor; la ruta local muestra un aviso con enlace a configuración. Las agendas locales antiguas sin ajuste explícito siguen visibles para no perder acceso a sus datos.

```mermaid
flowchart LR
  A[Configuración de la sucursal] --> B{¿Citas en el taller encendidas?}
  B -- No --> C[Ocultar menú y bloquear cambios directos]
  B -- Sí --> D[Agendar fecha, hora y duración]
  D --> E[Asociar cliente, equipo opcional y técnico]
  E --> F{¿Equipo o técnico ocupado en ese intervalo?}
  F -- Sí --> D
  F -- No --> G[Programada]
  G --> H[Confirmada]
  G --> I[Llegó]
  H --> I
  G --> J[Cancelada]
  H --> J
  G --> K[No se presentó tras finalizar el horario]
  H --> K
  I --> L{¿Equipo registrado?}
  L -- No --> M[Registrar equipo]
  M --> N[Crear orden de taller una sola vez]
  L -- Sí --> N
  N --> O[Orden enlazada en diagnóstico]
  O --> P[Desde la orden abrir la cita de origen]
```

Las citas se guardan por sucursal con cliente, contacto opcional, horario, duración, equipo y técnico. El servidor evita solapamientos del mismo equipo o técnico y solo permite marcarlas «No se presentó» después del horario reservado. Al marcar llegada se puede crear una orden enlazada en una sola transacción; la orden copia equipo, cliente, técnico, fecha prometida y problema, empieza en «Recibida» y sigue el flujo de diagnóstico del taller; no crea cobros ni consumos de stock ni envía recordatorios al cliente. Si el equipo aún no está registrado, debe agregarse antes de convertir. Canceladas, no presentadas y convertidas son estados terminales; archivar solo oculta la cita del listado activo. La cita conserva el ID de orden y su almacén de origen; el enlace abre el registro en esa sucursal/almacén. Desde el detalle de la orden se puede volver a la cita de origen, que abre filtrada por su ID. El destino solo aplica ese contexto si el usuario es administrador o pertenece a la sucursal y almacén asignados.

Desde **Taller**, una orden entregada se puede anular indicando el motivo. En una transacción local se anula la nota enlazada, se registra la devolución de cada abono en Caja Chica y se marca la orden cancelada; Ventas bloquea la anulación directa de esa nota para conservar el vínculo y los reportes dejan de contar su garantía como activa. Las órdenes cerradas entregadas o canceladas también pueden archivarse y restaurarse desde una vista separada; esta operación solo cambia su visibilidad y conserva el historial de pagos, inventario y comprobantes. Al consumir repuestos, las órdenes nuevas guardan lote, vencimiento y cantidad. La persona que anula puede declarar las unidades que regresaron físicamente y fueron inspeccionadas; el servidor las repone en esos lotes y registra movimientos de entrada enlazados a la orden. La ficha de la orden muestra cantidades devueltas por producto y código de lote; el kardex conserva los movimientos de entrada. Los demás repuestos conservan su salida de stock. En órdenes históricas sin asignación de lote guardada, la anulación ofrece una devolución guiada: quien opera confirma que esos repuestos ya se habían descontado, declara las unidades inspeccionadas y, para productos lotificados, asigna cada cantidad a un lote existente del almacén de la orden. El servidor comprueba que la suma no supere lo usado, registra la entrada por lote y conserva el detalle en la orden. Si el lote no existe, no hay lote disponible, el producto está archivado o su control de lotes cambió desde el consumo, no repone stock; la anulación puede continuar sin devolución. En órdenes con asignación guardada, la cantidad elegida también queda limitada a las unidades asignadas.

```mermaid
flowchart TD
  A[Orden entregada con nota local] --> B[Ingresar motivo e inspeccionar posibles devoluciones]
  B --> C[Validar acceso, sucursal, almacén y vínculo único]
  C --> D{¿La orden guarda asignaciones de lotes?}
  D -- Sí --> E[Restaurar solo cantidades recibidas a sus lotes originales]
  D -- No --> F[Confirmar consumo histórico]
  F --> F1{¿Producto usa lotes?}
  F1 -- Sí --> F2[Asignar unidades recibidas a lotes existentes]
  F1 -- No --> F3[Indicar cantidad recibida]
  E --> G[Anular nota local y devolver abonos registrados]
  F2 --> G
  F3 --> G
  G --> H[Marcar orden cancelada y guardar motivo]
```

**Reporte del taller:** excluye órdenes canceladas o archivadas de métricas y exportaciones; los egresos por anulación se revisan en Caja Chica. Permite elegir hoy, últimos 7 días, este mes, mes pasado o fechas manuales; filtra por técnico, estado y búsqueda. **General** resume abonos por fecha de pago, recepciones y entregas por sus fechas, duración media, ticket de servicios entregados (sin revisiones de garantía), órdenes con al menos una línea de garantía vigente al cierre, revisiones pendientes de decisión, importes de mano de obra/repuestos, ICBPER separado y distribución por estado, clientes y órdenes. **Por técnico** agrupa recepción, entrega, presupuesto y cobro según la asignación actual guardada en cada orden. **Presupuestos** lista las órdenes recibidas con mano de obra, repuestos, ICBPER separado, total, pagos y saldo. Cada pestaña descarga su tabla a XLSX local. Las decisiones y reasignaciones guardan auditoría en la actividad de cada orden, con técnico anterior, asignado, responsable y fecha; el reporte Por técnico sigue agrupando por asignación actual. El indicador de cobertura cuenta órdenes entregadas con al menos una línea vigente al cierre (o con cobertura general en órdenes antiguas), no reclamos atendidos. El Excel distingue servicios de revisiones de garantía e incluye la cobertura, decisión, fundamento, fecha y responsable de cada revisión. Los promedios usan días calendario y los reportes respetan las órdenes visibles para la sucursal/permisos actuales.

```mermaid
flowchart LR
  A[Elegir periodo y filtros] --> B[Leer órdenes y abonos locales]
  B --> C[Calcular métricas generales]
  B --> D[Agrupar por técnico actual]
  B --> E[Desglosar presupuestos y saldos]
  C --> F[Consultar o descargar XLSX]
  D --> F
  E --> F
```

### Guías de remisión locales

```mermaid
flowchart TD
  A[Crear borrador GRL] --> B[Guardar parcial o completo]
  B --> C[Revisar y completar datos pendientes]
  C --> D{¿Preparar borrador?}
  D --> E[Servidor valida todos los datos y productos]
  E --> F{¿Bloqueos?}
  F -- Sí --> G[Mostrar error; conservar borrador]
  G --> C
  F -- No --> H{¿Motivo traslado entre sucursales?}
  H -- No --> I[Preparar sin cambiar stock]
  H -- Sí --> J[Validar saldo, lotes y destino]
  J --> K[Descontar origen y sumar destino]
  K --> L[Guardar dos kardex enlazados]
  I --> M[Consultar lista o detalle]
  L --> M
```

El borrador permite guardarse incompleto, igual que el control fuente «Guardar sin enviar». La ficha lista datos bloqueantes antes de habilitar «Preparar» y el servidor repite la validación; guardar no altera inventario. El checklist también señala formatos incorrectos de documentos (RUC/DNI/CE), placas, TUC y licencias, además de duplicados de placas y documentos de conductor dentro de la guía. El formulario guarda destinatario (tipo/número de documento, nombre y email), motivo, fechas, modalidad, vehículo/conductor principal y hasta dos secundarios, direcciones y peso en kilos. La llegada sigue el validador observado: requiere una dirección o un distrito. Observaciones admite hasta 250 caracteres, como en la referencia. Origen y destino incluyen selección en cascada departamento → provincia → distrito con código UBIGEO; un campo manual conserva valores antiguos o permite ubicaciones ausentes del catálogo. El servidor valida cada código contra la instantánea local de 2026. La opción de reparto en vehículo menor omite la captura de placa y conductor, como en la referencia. La lista muestra líneas y deja editar el borrador. Se pueden adjuntar hasta 10 documentos sustentatorios PDF/JPG/PNG, 8 MB cada uno y 25 MB por guía; los archivos quedan como blobs privados en SQLite. Listado, subida, descarga y borrado validan sucursal y almacén de la guía; colaboradores necesitan permiso de Guías y asignación al almacén concreto. Los archivos se conservan al preparar la guía. Al prepararla como «Traslado entre establecimientos», descuenta el stock de la sucursal y almacén activos, y lo suma al almacén principal de la sucursal elegida, incluyendo lotes; fallos revierten toda la operación. Otros motivos no alteran stock. Ninguna guía se envía a SUNAT ni obtiene autorización fiscal. La pantalla importa archivos `.xlsx` y CSV con columnas `Código` o `Producto` y `Cantidad`, suma líneas repetidas y ofrece plantillas Excel y CSV.

La ruta fuente «Usar la pantalla anterior» abre `/sys/guiaderemisionlegacy`. La copia reconoce esta ruta como alias del módulo de Guías y abre el mismo formulario local; una reconstrucción visual separada de la pantalla anterior queda pendiente porque no hay captura de ese diseño.

### Guía Transportista

```mermaid
flowchart TD
  A[Crear borrador GRT] --> B[Guardar parcial o completo]
  B --> C[Revisar y completar datos pendientes]
  C --> D{¿Preparar borrador?}
  D --> E[Servidor vuelve a validar todos los datos]
  E --> F{¿Bloqueos?}
  F -- Sí --> G[Mostrar error; conservar borrador]
  G --> C
  F -- No --> H[Preparar manifiesto local]
  H --> I[Conservar inventario sin cambios]
  I --> J[Consultar historial]
  J --> K[Sin emisión ni envío SUNAT]
```

El flujo guarda remitente, destinatario, flete, rutas UBIGEO, coordenadas opcionales con rangos de latitud/longitud, peso en KGM o TNE, condiciones (retornos, trasbordo, traslado total y subcontratación), datos MTC/autorización, documentos relacionados y anotación de bienes. Cada bien admite peso unitario en kg, que se precarga desde el peso guardado en su producto y puede editarse; si se completa en todas las líneas, el servidor recalcula el peso bruto total y lo convierte a KGM/TNE, y si se deja vacío se conserva el peso bruto manual. Admite un vehículo/conductor principal y dos secundarios. Usa serie local `GRT`; preparar no cambia stock porque la guía representa la operación del transportista. Las rutas clásica y avanzada abren el mismo historial. No se emite el documento oficial ni se transmiten datos a SUNAT.

## CRM, administración, guías y reportes

### CRM y campañas

```mermaid
flowchart TD
  A[Crear prospecto o contacto] --> B[Guardar datos y responsable local]
  B --> C{¿Panel de atención o equipo?}
  C -- Panel --> D[Nuevo]
  D --> E[Contactado]
  E --> F[Calificado]
  F --> G{Resultado}
  G -- Interés --> H[Ganado]
  H --> J{¿Crear ficha de cliente?}
  J -- Con permisos CRM y Clientes --> K[Crear cliente local sin documento]
  K --> L[Vincular prospecto con ID del cliente]
  J -- Sin permiso de Clientes --> M[Conservar prospecto ganado]
  G -- Sin interés --> I[Perdido]
  C -- Equipo --> N[Consultar directorio interno]
  O[Crear campaña] --> P[Guardar borrador]
  P --> Q[Marcar preparada]
  Q --> R[Sin envío externo disponible]
```

Los prospectos se gestionan manualmente; al marcarlos Ganado, un usuario con permiso de escritura en CRM y Clientes puede crear una ficha local sin documento. El ID queda enlazado al prospecto y la operación es de una sola vez; luego el prospecto queda bloqueado para edición y cambios de estado. Un usuario CRM sin permiso Clientes no recibe el catálogo privado de clientes. Completa el documento del cliente antes de emitir una factura. Esta conversión es una integración local añadida, no un flujo verificado del CRM original, que quedó detrás de una suscripción. El equipo CRM es un directorio y no concede acceso al sistema. Las campañas conservan segmento, contenido y fecha prevista en borrador/preparada; la aplicación no transmite mensajes ni importa consentimientos.

```mermaid
flowchart LR
  A[Abrir WhatsApp / Yape / Push / IA] --> B[Mostrar estado y requisito]
  B --> C{¿Hay proveedor autorizado configurado?}
  C -- No --> D[No enviar ni simular confirmación]
  C -- Sí --> E[Integración aún por implementar]
  E --> F[Definir consentimiento, credenciales y trazabilidad]
```

Facturación del proveedor, WhatsApp/Meta, notificaciones push e importación de carta con IA son pantallas informativas. El módulo local de celulares Yape guarda una lista administrativa y ofrece consulta de ingresos anotados en Caja Chica; el shell avisa de esos registros locales en pantallas abiertas con acceso Caja. Ninguna pantalla lee notificaciones del teléfono ni comprueba una transferencia externa.

### Celulares con Yape y consulta de ingresos

```mermaid
flowchart TD
  A[Administrador registra nombre y teléfono] --> B[Validar 8 a 15 dígitos y evitar duplicados]
  B --> C[Guardar dispositivo local]
  D[Registrar un cobro con medio Yape / Plin] --> E[Guardar pago y su ingreso enlazado en Caja Chica]
  E --> F[Publicar invalidación SSE]
  F --> F1[Mostrar aviso interno en pantallas abiertas con acceso Caja]
  E --> G[Abrir Yapes recibidos]
  G --> H[Filtrar ingresos Yape / Plin por fecha]
  H --> I[Consultar o exportar CSV]
  J[Notificación recibida en un celular] --> K[Conector externo pendiente]
  K -. sin conexión .-> G
```

La lista de teléfonos no activa escucha ni sincronización. Cuando Caja guarda localmente un ingreso Yape / Plin, SSE actualiza las pantallas abiertas y muestra un aviso interno a usuarios con acceso a Caja; se puede abrir el reporte o cerrar el aviso. «Yapes recibidos» reconstruye solo ingresos registrados dentro de esta instalación, enlazados con sus comprobantes cuando corresponde; no acredita que el negocio recibió dinero. Las notificaciones externas de bancos o teléfonos siguen pendientes de un conector autorizado.

### Cuentas bancarias

```mermaid
flowchart TD
  A[Administrador abre Bancos] --> B[Elige banco, tipo de cuenta y moneda]
  B --> C[Ingresa titular, número, CCI opcional y nota privada]
  C --> D{¿Número válido y cuenta sin duplicar?}
  D -- No --> E[Mostrar error; conservar formulario]
  D -- Sí --> F[Guardar cuenta local e historial con usuario]
  F --> G{¿Nueva Factura o Boleta?}
  G -- Sí --> H[Copiar cuentas activas al snapshot del comprobante]
  G -- No --> I[No agregar cuentas al documento]
  H --> J[Imprimir datos de pago del snapshot]
  F --> K[Editar titular, número, CCI o nota]
  K --> L[Conservar banco, tipo y moneda; registrar cambios]
  F --> M[Dejar de imprimir]
  M --> N[Archivar cuenta de forma reversible]
```

El panel de **Bancos** administra cuentas locales con los bancos observados (BCP, Banco de la Nación, BBVA, Interbank, Scotiabank, Mibanco y Otro banco), tipos corriente/ahorro/detracción, moneda PEN/USD, titular, número, CCI y nota interna. El servidor normaliza el CCI y exige 20 dígitos si se proporciona; también evita duplicar un mismo número activo dentro del mismo banco y moneda. Banco, tipo y moneda quedan inmutables después de guardar. El historial conserva fecha, usuario, acción y nombres de campos cambiados, sin copiar números de cuenta a cada evento. Las cuentas activas se copian como snapshot privado en Facturas y Boletas locales nuevas; por eso editar o archivar una cuenta no altera comprobantes ya emitidos. Restaurar una cuenta archivada vuelve a incluirla en documentos nuevos si no existe un duplicado activo. La interfaz permite buscar, ver IDs y revisar cambios. No consulta ni concilia bancos; los documentos siguen siendo locales y no se envían a SUNAT.

### Formas de pago

```mermaid
flowchart TD
  A[Administrador abre Formas de pago] --> B[Elige efectivo, billetera, tarjeta, transferencia o crédito]
  B --> C[Asigna nombre visible en el POS]
  C --> D{¿Billetera digital?}
  D -- Sí --> E[Registra marca, titular y celular opcionales]
  E --> F[Opcional: carga QR JPG/PNG hasta 500 KB]
  D -- No --> G{¿Pago al crédito?}
  G -- Sí --> H[Define días de crédito; solo un crédito activo]
  F --> I[Guardar y auditar usuario, fecha y campos]
  G -- No --> I
  H --> I
  I --> J[POS muestra solo formas activas]
  J --> K{¿Crédito?}
  K -- Sí --> L[Calcular vencimiento y registrar saldo]
  K -- No --> M[Registrar el método elegido]
  J --> N{¿Billetera?}
  N -- Sí --> O[POS muestra titular, celular e imagen QR privada]
  I --> P[Desactivar/reactivar sin borrar historial]
  I --> Q[Consultar historial por fechas, usuario, acción y texto]
  Q --> R{¿Forma activa o inactiva?}
  R -- Sí --> S[Abrir su configuración desde el nombre]
  R -- Archivada --> T[Conservar auditoría sin enlace de edición]
```

La página **Formas de pago** reproduce los filtros Todas, Efectivo, Billeteras, Tarjetas, Transferencias, Al crédito y Desactivadas. El método/categoría queda fijo al crear; la marca de billetera se puede corregir. Cada nombre se valida como único y solo puede existir un pago al crédito activo. Para crédito, el servidor valida entre 1 y 3650 días y el POS calcula vencimiento desde la fecha local de venta. Para billeteras se guardan marca (Yape, Plin, Agora, BIM, Tunki u Otra), titular, celular y descripción; el QR opcional acepta solo firmas JPG/PNG válidas hasta 500 KB. El archivo vive en SQLite, se incluye en la exportación de respaldo y se sirve sin caché únicamente con sesión a administradores, colaboradores con Ventas o colaboradores con Caja que necesitan imprimir una constancia de POS Divisas; solo administradores pueden cargarlo. En el POS activo se ve el QR junto con titular/celular; no se imprime en el comprobante salvo selección separada en el diseño de impresión. Al desactivar una forma, deja de ofrecerse en ventas nuevas y conserva su QR e historial. El historial registra usuario, hora y campos, con filtros por período, usuario, acción y búsqueda; el nombre abre la configuración de métodos activos o inactivos, mientras que los archivados permanecen como registro sin enlace de edición. Las ventas nuevas guardan nombre/método elegidos y vencimiento; las ya registradas no cambian. Falta cotejar en origen los cobros digitales con transacciones reales y el QR impreso por sucursal; no hay conexión bancaria ni confirmación automática del pago.

### Configuración del negocio y de operación

```mermaid
flowchart TD
  A[Administrador actualiza datos de empresa e IGV] --> B[Guardar configuración SQLite local]
  C[Administrador registra condición de pago] --> D[Activa para selección en ventas]
  D --> E{¿Crédito?}
  E -- Sí --> F[Exigir vencimiento y controlar saldo]
  E -- No --> G[Guardar medio de pago elegido]
  H[Configurar diseño por sucursal, comprobante y papel] --> I[Aplicar a venta, Divisas y notas de ajuste locales]
  I --> J[Guardar emisor por comprobante; abonos de hotel conservan formato propio]
  K[Registrar banco y cuenta] --> L[Directorio local]
  L --> M[Sin conciliación ni movimiento bancario]
```

#### Respaldo y restauración JSON

```mermaid
flowchart TD
  A[Administrador solicita respaldo JSON v2] --> B[Servidor incluye datos operativos y adjuntos; excluye hashes y sesiones]
  B --> B1[Leer todas las tablas dentro de una sola instantánea SQLite]
  B1 --> B2{¿JSON de hasta 25 MB?}
  B2 -- No --> B3[Responder 413 y recomendar copia completa de datos]
  B2 -- Sí --> B4[Descargar archivo compatible con restauración]
  C[Administrador selecciona JSON en Configuración] --> D{¿Archivo menor a 25 MB y de versión compatible?}
  D -- No --> E[Rechazar sin modificar SQLite]
  D -- Sí --> F[Previsualizar conteos; validar relaciones, configuración y firmas]
  F --> G{¿Validación completa?}
  G -- No --> E
  G -- Sí --> H[Mostrar resumen y pedir escribir RESTAURAR]
  H --> I{¿Confirmación exacta?}
  I -- No --> J[Conservar base sin cambios]
  I -- Sí --> K[Guardar copia privada junto a la base SQLite]
  K --> L[BEGIN IMMEDIATE]
  L --> M[Reemplazar datos operativos, configuración y contadores]
  M --> N[Conservar usuarios, permisos, sesiones y auditoría administrativa local]
  N --> O{¿Inserción completa?}
  O -- No --> P[ROLLBACK y preservar datos actuales]
  O -- Sí --> Q[COMMIT y publicar evento de actualización]
  Q --> R[Interfaz recarga estado local]
```

Restaurante, hotel, taller y personalización de comprobantes mantienen una sola configuración activa. Se edita el registro vigente; para reemplazarlo se archiva primero y se crea uno nuevo. El servidor impide duplicados activos y restaurar una configuración archivada mientras otra siga activa. Bancos no se conectan a entidades financieras y la personalización solo afecta la impresión interna.

### Reportes, libros e inventario permanente

```mermaid
flowchart TD
  A[Ventas, compras, pagos y kardex locales] --> B[Consultar registros de SQLite]
  B --> C[Elegir módulo, fechas y sucursal]
  C --> D[Calcular agrupación o saldo]
  D --> E[Mostrar tabla o exportar CSV / Excel según módulo]
  E --> F{¿Presentación fiscal/contable oficial?}
  F -- Sí --> G[Validar con fuente autorizada y contador]
  F -- No --> H[Uso de análisis interno]
```

Los reportes muestran datos locales según sucursal y permisos. Libros, SIRE e inventario permanente son consultas derivadas; Resúmenes de Boletas también guarda borradores locales inmutables. Ninguna de estas vistas presenta información a SUNAT ni firma archivos desde esta copia.

**Alcance administrativo de reportes operativos:** Taller y Restaurante permiten elegir todas las sucursales o una sola; también todos sus almacenes o uno específico. La API administrativa valida esa selección y consolida órdenes, pedidos, comprobantes y productos desde SQLite en una sola lectura transaccional. Hotel permite elegir sucursal y resume las reservas/habitaciones de esa sucursal, que son registros propios de la sucursal y no del almacén. Colaboradores conservan únicamente datos de su sucursal y almacenes autorizados. Las tablas y archivos de detalle incluyen sucursal y almacén cuando la fuente registra ese dato.

Los demás reportes consolidados permiten consultar todos los almacenes o elegir uno cuando sus registros están asignados a almacén: ventas, compras, rankings, libros/SIRE, divisas, guías e inventario permanente. Los filtros de sucursal disponibles conservan su comportamiento por reporte; el filtro de almacén se valida en servidor. Los reportes que no manejan almacén, como Yapes recibidos, siguen agrupando por sucursal. Al elegir un almacén con «Todas las sucursales», la API resuelve la sucursal propietaria y devuelve únicamente ese almacén.

En «Lista de Guías», el número de registro abre el detalle de la guía local correspondiente si el usuario tiene permiso de Guías; se conserva sucursal/almacén y las guías del transportista abren su pantalla especializada. El detalle se busca por ID dentro del estado ya autorizado. El enlace no emite PDF/XML/CDR ni agrega estado SUNAT.

**Resumen diario de boletas:** el origen muestra una tabla de resúmenes enviados con búsqueda, ordenamiento y paginación 10/25/50/100, y un selector de fecha para cargar comprobantes; indica que solo admite resúmenes de los últimos siete días, permite envío individual o agrupado, usa los estados «Adicionar», «Modificar» y «Anulado» y limita a 99 999 resúmenes por día. El alta observada abre «Listar Comprobantes», con fecha inicial del día, búsqueda y columnas Fecha, Tipo, Serie, Número y Total; la lista de resúmenes presenta Fecha Envío, Fecha Documento, Documentos, Ticket, PDF, XML, CDR y estado SUNAT. La sesión no tenía comprobantes ni resúmenes, así que no se observó un envío, ticket ni CDR. La copia deja elegir fecha de los últimos siete días, revisar boletas locales del almacén activo, separar anulaciones locales, calcular totales/IGV, buscar, ordenar, paginar, exportar CSV y guardar una selección vigente como borrador persistente e inmutable. El permiso de acción «Preparar borrador local de resumen de boletas» controla la interfaz y el servidor. El borrador registra sucursal, almacén, fecha, usuario, referencias y snapshots locales de documentos e importes; el historial sigue el almacén activo, muestra autor, permite ver/exportar las boletas congeladas y abrir su venta fuente por ID/sucursal/almacén si el usuario tiene permiso de Ventas; no cambia ventas. No reproduce estados SUNAT ni crea XML, ticket, CDR o envío fiscal.

```mermaid
flowchart TD
  A[Elegir fecha de los últimos 7 días] --> B[Leer boletas de la sucursal activa]
  B --> C[Separar vigentes de anuladas localmente]
  C --> D[Seleccionar boletas vigentes]
  D --> E{¿Selección válida?}
  E -- No --> F[Mostrar error de fecha, sucursal o estado]
  E -- Sí --> G[Guardar borrador local con snapshots y autor]
  G --> H[Mostrar borrador persistente por sucursal]
  H --> I[Revisión externa antes de cualquier proceso fiscal]
```

```mermaid
flowchart TD
  A[Elegir una fecha de los últimos 7 días] --> B[Leer boletas locales de la sucursal activa]
  B --> C[Separar vigentes de anuladas localmente]
  C --> D[Mostrar documentos, total e IGV locales]
  D --> E[Exportar CSV de trabajo opcional]
  D --> F[No crear payload fiscal ni enviar a SUNAT]
```

**Inventario permanente:** el período se elige por mes o año sobre movimientos de la sucursal/almacén activos. La vista cambia entre 12.1 Unidades, 13.1 Valorizado o ambos; «Exportar Excel de trabajo» descarga las hojas seleccionadas con las mismas filas. Si el usuario puede editar productos, el código de un movimiento abre la ficha exacta en el contexto de sucursal/almacén de ese movimiento; el enlace se oculta para lectura solamente. La casilla «Incluir productos con saldo sin movimiento» agrega los productos activos con saldo positivo al cierre seleccionado que no tuvieron movimientos en el rango; sus costos quedan «No guardado» si no se conoce la valorización histórica. Son hojas de análisis local, no el formato PLE oficial. La generación y validación del PLE SUNAT 12.1/13.1 sigue pendiente.

**Panel de mi Negocio:** la referencia muestra un analista IA, ventas del mes/cierre estimado, riesgo de quiebre, capital dormido, tendencia de 13 meses, Pareto clientes/productos, variación frente al mes/año anterior y rotación de inventario. Los gráficos de la captura estaban cargando; no se pudo observar el cálculo interno ni sus resultados. La réplica calcula ventas locales y una proyección lineal hasta fin de mes, cobertura de stock con ventas de 30 días, capital al costo sin ventas en 60 días, Pareto 80/20 y productos que más contribuyen a los cambios entre períodos. Si no hay ventas locales con importe en los últimos 13 meses, el gráfico muestra un estado vacío; sin ventas del mes actual, la tarjeta indica que no hay base para proyectar en vez de presentar S/ 0 como estimación, y ofrece crear la primera boleta a usuarios con permiso de Ventas. El mes actual se compara contra los mismos días transcurridos del período anterior; para productos, importes de línea no prorratean notas de ajuste documentales. El selector de período cambia el análisis; la base local no conserva una fecha de registro distinta de la fecha del comprobante. Los datos se limitan a la sucursal y almacén activos. Son indicadores descriptivos reproducibles, no conclusiones causales ni IA, y no sustituyen un reporte fiscal.

```mermaid
flowchart TD
  A[Seleccionar período, sucursal y almacén activos] --> B[Leer comprobantes locales e inventario]
  B --> C[Sumar ventas y proyectar el cierre lineal]
  B --> D[Calcular demanda diaria con ventas de 30 días]
  B --> E[Buscar productos sin rotación en 60 días]
  B --> F[Comparar aportes por cliente/producto y período]
  C --> G[Mostrar indicadores con fórmula visible]
  D --> G
  E --> G
  F --> G
  G --> H[Exportar ventas filtradas a CSV]
```

**Reporte detallado de ventas:** replica las dos vistas observadas («Documentos de Venta» y «Detalle de Doc. Ventas»), con fechas, tipo, estado (incluye anuladas), vendedor, sucursal, moneda y búsqueda local. Presenta cliente/documento, vendedor/sucursal, cotización de origen cuando existe, productos y cantidades, descuento, subtotal, IGV, ICBPER separado, total, pagos, total recibido/vuelto en efectivo, saldo, condición/vencimiento y observaciones; el detalle baja a líneas con cantidad, unidad, precio, IGV e ICBPER. Los montos se muestran en la moneda del comprobante y también conserva total, pagado y saldo base en PEN; permite filtrar por moneda y exporta únicamente las filas filtradas a CSV. La tasa de cambio, tasa de IGV, glosa e ICBPER local quedan guardados como snapshot del comprobante. Las ventas nuevas también guardan el tipo/código de documento del cliente; las anteriores a ese snapshot indican «No guardado».

**Rankings y consolidado de ventas:** Top Clientes, Top Vendedores, Productos Vendidos y Consolidado de Ventas por Producto consultan comprobantes locales filtrables por rango de fechas, vendedor, sucursal, tipo de comprobante y estado local. Top Clientes agrega búsqueda, selección de cliente y límite de 10/25/50/100; Top Vendedores agrega clientes distintos. Los rankings de personas muestran documentos vigentes/anulados, conteo por factura/boleta/nota de venta, importes vigentes/anulados/netos y promedios. Los de productos agregan cantidad base, documentos vigentes/anulados, unidad, stock actual de sucursal, ventas, anulaciones, neto y precio medio; exportan Excel. Anulaciones se muestran aparte y se restan del neto. Costo y utilidad usan el costo histórico guardado por línea de venta; si falta en alguna línea se muestran como «No guardado». El costo de Kardex no se calcula en estos reportes. La copia solo registra facturas, boletas y notas de venta en POS: notas de crédito/débito están en un módulo separado, no participan en esta clasificación. «Vigente/Anulado» es estado local; no hay estados SUNAT de aceptado, pendiente, rechazado o ticket. Los rankings convierten al PEN base guardado y no filtran por moneda documental.

**Reporte detallado de compras:** replica las vistas «Documentos de Compra» y «Detalle de Doc. Compras». Filtra por fecha del documento o fecha de registro, sucursal, moneda, proveedor, tipo, condición y estado; deja visibles los datos del proveedor, productos/cantidades/costos, total, pagos, saldo neto PEN, efecto de las notas, referencia/motivo, historial de abonos y observaciones. La copia persiste subtotal, IGV y valores tributarios por línea para compras nuevas; conserva los importes en moneda documental más tasa, junto con equivalentes PEN para costos de inventario y cuentas por pagar. Descuento y otros cargos se muestran en la moneda del documento y también afectan el saldo PEN. El usuario que crea el borrador queda incluido en el reporte. El CSV separa total documental, equivalente PEN y saldo PEN. Los documentos anteriores se marcan «No guardado» cuando falta el dato. No se calcula desglose de ISC/ICBPER ni diferencia de cambio al pagar.

**Libro Electrónico de Ventas:** consulta comprobantes locales por rango de fechas, sucursal (administradores pueden consolidar todas), tipo, estado local y moneda. El selector de estado permite incluir todos, solo registrados o solo anulados; el de moneda restringe PEN/USD, y ambas selecciones también limitan el XLSX exportado. Conserva filas anuladas y agrega las notas de crédito/débito locales como filas 07/08 vinculadas; muestra período, serie/número, cliente, bases gravadas/exoneradas/inafectas, IGV, descuentos calculables e ICBPER. El Excel conserva también moneda/tipo de cambio e incluye una hoja «Alcance local» con los filtros, hora de generación y aviso de que no es una presentación oficial. Las ventas nuevas guardan tipo/código de documento del cliente. Responsable, historial de medios de pago, estado y observación locales se muestran en columnas separadas; códigos fiscales, régimen y errores SUNAT no guardados quedan como «No guardado». Las notas locales solo guardan importe/motivo y no tienen desglose tributario, por eso sus bases quedan como «No guardado».

**Libro Electrónico de Compras:** usa compras y notas recibidas, con filtros de emisión/registro, sucursal, tipo y moneda PEN/USD. El XLSX respeta las filas visibles y muestra columnas agrupadas para comprobante, proveedor, bases conocidas, IGV, total, moneda/tipo de cambio y documento modificado; incluye autofiltro, una hoja «Alcance local» con filtros y limitaciones, y columnas locales separadas para responsable, medio, estado y notas. El registro guarda snapshots de tipo/número del proveedor y código de sucursal para no depender de cambios posteriores al catálogo. Descuentos y otros cargos globales quedan explicados en observaciones porque no se asignan a bases por línea. Campos tributarios ausentes se marcan «No guardado».

Los dos libros son consultas y hojas de trabajo locales. No generan formatos PLE, propuestas SIRE, tickets, CDR ni envíos a SUNAT; requieren validación contable antes de cualquier uso declarativo.

**SIRE Ventas/Compras:** conserva la secuencia de tres pasos observada y permite seleccionar ejercicio y periodo para revisar el libro local correspondiente. Solicitud del ticket y consulta de propuesta quedan deshabilitadas hasta configurar un proveedor autorizado; no hay campos para credenciales SOL ni se envían solicitudes. La fuente observada mantenía el reporte cargando con error, así que la vista de tabla es una proyección local, no una réplica confirmada de la propuesta.

**Inventario permanente local:** muestra cada movimiento del kardex por fecha, sucursal, almacén, producto, ingreso/salida, saldo después del movimiento, lote y motivo, con filtro de fechas y exportación CSV. Los movimientos nuevos guardan costo unitario; compras usan el costo de la línea, ventas conservan el costo al emitir, las anulaciones revierten al costo de la venta, las devoluciones a proveedor usan el costo promedio vigente, divisas usan la tasa de compra/costo promedio de la operación y los traslados llevan el costo promedio de origen al destino. El reporte calcula valor de entrada/salida y saldo valorizado solo cuando están completos los costos y la existencia de apertura; registros antiguos sin costo o con apertura no registrada se muestran «No guardado». Esto no genera la valorización fiscal PLE 12.1/13.1: antes de presentarla hay que validar método, redondeos y datos históricos con contabilidad.

### Usuarios y permisos locales

```mermaid
flowchart TD
  A[Administrador inicia sesión] --> B[Crear usuario local]
  B --> C{¿Rol?}
  C -- Administrador --> D[Acceso completo]
  C -- Colaborador --> E[Asignar módulos, modo de acceso y operaciones bloqueadas]
  D --> F[Guardar cuenta y registrar auditoría]
  E --> F
  F --> G[Iniciar sesión con credenciales propias]
  G --> H[Filtrar navegación y datos]
  H --> I[Validar permiso y modo de escritura en servidor]
  F --> J{¿Desactivar cuenta?}
  J -- Sí --> K[Revocar sesiones y registrar historial]
```

La pantalla fuente de usuarios expuso un «Enlace de acceso» a una ruta de inicio remoto con token. La copia no reproduce ese acceso por enlace porque su alcance y expiración no se pudieron verificar; cada usuario entra con sus propias credenciales locales.

Solo administradores gestionan cuentas. Las contraseñas se guardan con hash scrypt; el colaborador recibe módulos permitidos, modo edición/solo lectura por módulo, operaciones que no puede ejecutar, sucursal y almacenes asignados. El admin puede limitar por separado ventas, anulaciones y abonos; creación/edición e importación de clientes; alta, edición e importación de productos, entradas/salidas, transformaciones, categorías y traslados de stock; recepción y pagos de compras; estados y cobros de restaurante/hotel/taller; y adjuntos de guías. El servidor filtra estado y valida permiso, sucursal y almacén en cada solicitud. Las cuentas anteriores reciben el almacén principal de su sucursal al migrar. Al desactivar una cuenta se eliminan sus sesiones. El historial registra cambios de permisos sin guardar contraseñas.

- **Panel de atención:** contactos locales con etapas Nuevo → Contactado → Calificado → Ganado/Perdido. Un prospecto Ganado se convierte una vez en cliente «Sin documento» cuando el usuario tiene permiso de escritura en CRM y Clientes; queda enlazado por ID y disponible en Ventas. No recibe ni envía WhatsApp. Es una aproximación local: la ruta observada `fywabpanelatencion` abrió la página de suscripción CRM con IA.
- **Campañas:** guarda borradores y permite marcar su preparación; no envía campañas. Envío requiere proveedor, consentimiento y autorización. La ruta observada `fywabcampania` también abrió la página de suscripción, así que el editor local no se verificó contra un editor original.
- **Equipo CRM:** registro local de contactos/responsables, sin permisos de acceso al sistema. Es una aproximación: `fywabusuario` mostró la misma página de suscripción.
- **Configuración de empresa, usuarios y almacenes:** nombre, documento, dirección, teléfono, moneda PEN e IGV; cuentas locales administrador/colaborador; permisos por módulo/acción, sucursal y almacenes permitidos; historial de acceso. Admin descarga respaldo JSON v2 con ventas y sus asignaciones de lotes, registros, almacenes, auditoría operativa, contadores y adjuntos; se excluyen hashes y sesiones. Exportación y restauración comparten un límite de 25 MB; el sistema rechaza descargas mayores para que todo JSON exportado sea importable. Para bases más grandes se copia la carpeta de datos completa. El administrador puede restaurar JSON v2 tras revisar un resumen y escribir `RESTAURAR`; la operación valida relaciones, configuración y firmas de adjuntos, crea una copia privada previa, reemplaza datos operativos en una transacción y conserva cuentas, permisos, sesiones y auditoría administrativa locales. JSON v1 se rechaza por no incluir asignaciones de lotes de ventas. Almacén principal no se archiva; otro almacén con stock, movimientos o usuarios asignados tampoco.
- **Sucursales, bancos, habitaciones, mesas, equipos y ajustes:** las sucursales contienen almacenes, saldos/lotes independientes y transferencias enlazadas. No crean sucursales fiscales ni conexiones bancarias. Las condiciones de pago activas se ofrecen al emitir ventas. Configuración del restaurante controla cobro al pedir/terminar y medio de cobro.

### Personalización de comprobantes

La referencia presenta la configuración por sucursal, tipo de comprobante (Factura, Boleta, Nota de crédito, Nota de débito, Nota de venta y Cotización) y papel A4/ticket de 78 mm. Ofrece once plantillas, color principal, letra chica/normal/grande y piezas configurables: mensaje superior, texto tras el detalle, texto libre, hasta cuatro imágenes, cuentas bancarias elegidas, hasta tres QR de billeteras, leyenda del negocio y pie. La vista de prueba contempla 1/4/40 productos y escenarios normal, crédito con detracción, pago dividido, retención, percepción, adelanto aplicado y anulado. Guardar aplica solo a la combinación elegida.

La réplica guarda esa combinación por sucursal, Factura/Boleta/Nota de crédito/Nota de débito/Nota de Venta/Cotización y papel. El editor muestra plantillas, piezas de texto, color y tamaño, vista previa con cantidad/escenario, imágenes privadas incluidas en el respaldo (hasta 150 KB cada una por límite de la solicitud), cuentas bancarias activas y hasta tres QR locales activos. El recibo consulta su configuración según sucursal y tipo; cuando existen ambos papeles permite elegir cuál imprimir. Las ventas nuevas conservan snapshot de cuentas bancarias para no cambiar comprobantes históricos. La selección de cuentas filtra esos snapshots; si no se elige ninguna, se muestran todas las guardadas al emitir. Los QR de la forma de pago siguen fuera del recibo salvo que se seleccionen en este diseño. Esta personalización es visual/local: no añade folios fiscales ni cambia los datos contables. La constancia de POS Divisas y las notas de ajuste ya aplican plantilla, color, letra, textos, imágenes, cuentas, QR y papel según sucursal y tipo elegido.

```mermaid
flowchart TD
  A[Elegir sucursal activa] --> B[Elegir comprobante y papel]
  B --> C{¿Ya existe diseño?}
  C -- Sí --> D[Editar diseño de esa combinación]
  C -- No --> E[Elegir plantilla base]
  D --> F[Ajustar color, letra, textos e imágenes]
  E --> F
  F --> G[Elegir cuentas y QR activos]
  G --> H[Revisar vista previa 1/4/40 y escenarios]
  H --> I{Guardar}
  I --> J[Validar permisos, sucursal, selecciones e imágenes]
  J --> K[Imprimir recibo local según sucursal, tipo y papel]
```
- **Guías de remisión:** borrador local con productos, cantidades, origen, destino, transportista y motivo. Preparar una guía por traslado entre sucursales descuenta del almacén activo y recibe en el principal de destino; registra lotes, costos y kardex enlazado en transacción. La variante GRT del transportista guarda sus propios datos y no toca existencias. Falta emisión/autorización SUNAT.
- **Catálogo en línea:** cada sucursal crea catálogos con URL única, teléfono WhatsApp, descripción y productos activos elegidos del inventario. El estado borrador/activo controla su URL pública `/catalog/[slug]`; los precios salen del producto actual, sin copiar costo, stock, datos de clientes ni notas. El botón abre una consulta prellenada en WhatsApp; el sistema no envía mensajes, no cobra ni crea pedidos. La selección excluye productos vinculados a divisas.

```mermaid
flowchart TD
  A[Inventario de la sucursal] --> B[Crear catálogo y elegir productos activos]
  B --> C[Guardar borrador local con slug reservado]
  C --> D{Publicar}
  D -- No --> C
  D -- Sí --> E[Activar URL pública]
  E --> F[Consultar nombres, marcas y precios actuales]
  F --> G[Cliente abre WhatsApp con consulta prellenada]
  E --> H[Editar productos y descripción]
  H --> I[Pausar o archivar]
  I --> J[La URL deja de publicarse]
```

La consulta pública vuelve a leer inventario al abrir cada página, para reflejar precios actuales y omitir productos archivados. El slug es único en todo el negocio y no se reutiliza, incluso si el catálogo se archiva. Con `npm run dev`, el enlace funciona en este Mac; clientes externos necesitan una instalación publicada en una dirección accesible. En la referencia inspeccionada, «Nuevo catálogo» estaba deshabilitado y solo se veían esqueletos; la gestión local y la página pública son una aproximación funcional, no un flujo observado completo.
- **Resúmenes de boletas:** muestra boletas locales y guarda borradores persistentes por fecha/sucursal/almacén; no emite XML firmado, ticket, CDR ni envío SUNAT.
- **Inventario permanente, SIRE, libros y reportes:** vistas/exportaciones locales derivadas de productos, ventas, compras y movimientos. El kardex valoriza movimientos nuevos con snapshots de costo; los antiguos sin dato no se completan. Se requiere definir método, reconstruir historia faltante y validar la salida contable/tributaria antes de presentarla.
- **Top clientes/productos/colaboradores:** agregaciones de ventas locales por cliente, artículo y usuario local creador; ventas anteriores sin autor muestran «Sin colaborador asignado».
- **Facturación, avisos Yape, WhatsApp y push:** pantalla de estado; las conexiones externas requieren proveedor y autorización propios. **Importar carta con IA:** extracción de imagen/PDF pendiente de proveedor; la alternativa XLSX/CSV crea productos y los agrega a la carta local en una transacción, manteniendo una carta existente o creando un borrador si no hay.

```mermaid
flowchart TD
  A[Entrar a una ruta CRM con IA observada] --> B[Página Mi Suscripción - CRM con IA]
  B --> C[Empieza gratis]
  B --> D[Ver planes]
  C --> E[Activación externa no inspeccionada]
  D --> E
  E --> F[La sesión disponible no permitió observar las herramientas internas]
  G[CRM local de la copia] --> H[Guardar prospectos y etapas]
  G --> I[Guardar borradores de campaña]
  G --> J[Registrar contactos/responsables]
```

La página de suscripción se repitió en `fywabmiwhatsappbusiness`, `fywabpanelatencion`, `fywabcampania`, `fywabnotificacionespush` y `fywabusuario`. Se observaron botones «Empieza gratis» y «Ver planes»; no se siguieron porque iniciar una suscripción sería una acción externa. Los registros locales de prospectos, campañas y equipo son funciones de contingencia del clon, no una afirmación de que el proveedor las haya expuesto en esa cuenta.

## Catálogo de rutas locales y huecos observados

La definición única de rutas, nombres, campos y estados vive en `src/lib/module-config.ts`; cada ruta abre el mismo nombre original bajo `/sys/`. El menú «Módulos del sistema» agrupa todas las entradas:

| Grupo | Rutas principales |
|---|---|
| Administración | `configcompany`, `profile/index/facturacion`, `gestionuser`, `branchoffice/lista_sucursales`, `gestioncuentadebanco`, `gestioncondiciondepago`, `personalizacomprobantes` (por sucursal/tipo/papel), `avisospago` y su ruta enlazada `avisospago/hoy` |
| Caja | `cajachica` |
| CRM con IA | `fywabmiwhatsappbusiness`, `fywabpanelatencion`, `fywabcampania`, `fywabnotificacionespush`, `fywabusuario` |
| Módulo Divisas | `posdivisas`, `posdivisasreporte` |
| Restaurante | `restaurante`, `restaurantepedidos`, `restaurantesalon`, `restaurantecarta`, `restauranteimportador`, `restaurantereporte`, `restauranteconfig`, `restauranteconfig/personalizacion` |
| Hotel | `hotel`, `hotelconfig`, `hotelconfig/habitaciones` (acceso local), `hotelconfig/tipos` (acceso directo local a la pestaña Tipos), `hotelreporte` |
| Taller | `taller`, `tallercitas`, `tallerequipo`, `tallerreporte`, `tallerconfig` |
| Operación | `gestiondecomprasdashboard`, `gestiondeproveedores`, `cuentasporpagar`, `guiaderemision`, `reportedocumentos/index/13168/09`, `resumendeboletas`, `inventariopermanente`, `catalogoweb` |
| Reportes y contabilidad | `reportes/top_clientes`, `reportes/top_vendedores`, `reporte_productosvendidos`, `consolidado_ventas_producto`, `libro_eventas`, `libro_ecompras`, `reporte_detallado`, `reporte_detallado_compras`, `sire/ventas`, `sire/compras` |
| Comprobantes | `documentoelectronico/index/07/nuevo` (Nota Crédito), `documentoelectronico/index/08/nuevo` (Nota Débito) |

Además se conservan las rutas base de acceso, dashboard, punto de venta, inventario, clientes, documentos, cuentas por cobrar, kardex, reportes y administración. Alias de compras/perfil aceptan las variantes antiguas observadas.

Las rutas `/sys/guiatransportista` y `/sys/guiatransportistapremiun` abren la variante local de Guía Transportista. `/sys/registrorapidodeventasdiarias` guarda borradores locales con fecha, total declarado, tope, periodo del día y hasta 30 productos. La vista previa aritmética calcula el número mínimo de boletas para respetar el tope y reparte el total en partes iguales a nivel de céntimos; es una simulación local sin asociación de productos ni emisión. La revisión solo marca los parámetros como revisados; el algoritmo original, declaración jurada, régimen y confirmación WhatsApp siguen pendientes de cotejo con productos de prueba autorizados.

## Límites de la réplica

La réplica recrea pantallas y procesos locales, no el backend comercial de FacturalaYa. No tiene la base de datos ni autenticación del proveedor; sí permite crear cuentas locales de administrador y colaborador con permisos por módulo y operación. No incluye emisión fiscal/SUNAT, WhatsApp/Meta, pasarela de pagos, bancos conectados ni IA. La cotización USD opcional usa un proveedor externo por fecha y no es una conexión directa con SUNAT; EUR sigue manual. No se deben ingresar credenciales del sistema original en el clon.

### Estado funcional por área

| Área | Lo que ya funciona localmente | Falta para equivalencia completa |
|---|---|---|
| Acceso y operación | Cuentas locales, permisos por módulo/acción, sucursales, almacenes y persistencia SQLite | Sincronización entre instalaciones aisladas; validar permisos con usuarios reales del negocio |
| Ventas y POS | Factura/boleta/nota/cotización local, inventario, lotes, pagos, Caja, CxC, filtros, CSV, estado impreso e historial/auditoría local de emisión, pago y anulación | Sin emisión SUNAT; el POS fuente no abrió porque la cuenta no tenía productos activos; la bitácora local registra acciones nuevas y requiere cotejo visual |
| Inventario | Catálogo, lotes, kardex, ajustes, traslados y transformaciones; auditoría de producto/almacén por sucursal con consolidado administrativo, búsqueda, fechas y CSV; stock y costos por almacén | Validar reglas fiscales/contables con documentos reales; exportación PLE; auditar visualmente módulos con datos autorizados |
| Compras y proveedores | Compras, notas, pagos, XML UBL local, importación tabular, kardex, snapshots editables y alta rápida local de proveedor desde la compra | Búsqueda externa RUC; validar motivos de notas y tratamiento tributario |
| Caja y cuentas por pagar/cobrar | Pagos enlazados, saldos PEN/USD, historial, filtros y auditoría local. CxC muestra saldo a favor por nota de crédito y admite registrar reembolso ya realizado como egreso enlazado. Mantiene separados sus comprobantes y los saldos operativos abiertos de Hotel/Taller. | Conciliación bancaria; validar tipos de cambio y reglas de devolución con el negocio; cotejar columnas de auditoría con origen sin registros y confirmar en la fuente si CxC central agrega estadías/órdenes abiertas |
| Divisas | Operaciones locales, stock de moneda, reportes y consulta opcional de USD | Validar cotización externa; EUR manual; sin conexión bancaria |
| Restaurante, hotel y taller | Pedidos, mesas, comandas, estadías, abonos, órdenes, repuestos, citas y reportes locales. Administradores filtran los reportes de Restaurante/Taller por sucursal y almacén, y Hotel por sucursal. Hotel/Taller conservan saldos abiertos en sus fichas y en el panel operativo separado de CxC; cada abono crea un ingreso en Caja Chica y los enlaces abren la sucursal/almacén del registro para administradores; se exige pago total al check-out/entrega y el comprobante final se integra con CxC como pagado. | Reglas de negocio no cotejadas con operaciones reales de la cuenta fuente; la cuenta observada no tenía saldos abiertos para comprobar el alcance de su CxC central |
| CRM y comunicaciones | Prospectos, seguimiento manual, conversión local y borradores de campañas | Cinco rutas fuente mostraron suscripción; WhatsApp/Meta, IA y notificaciones no están conectados |
| Reportes y contabilidad | Rankings, libros de revisión, resúmenes de boletas con borradores locales persistentes y reportes calculados desde registros locales; el detalle de ventas y compras muestra sucursal/almacén y enlaza documentos con coincidencia única al origen solo si el usuario tiene permiso del módulo; administradores filtran reportes operativos por sucursal y, donde aplica, por almacén mediante `/api/module-report-data`; Hotel filtra por sucursal; Restaurante/Taller filtran por sucursal y almacén. El costo promedio de Divisas permanece separado por sucursal, almacén y moneda | SIRE/SUNAT y formatos fiscales oficiales no conectados ni validados |

Esta tabla describe funciones observadas en el código local. No certifica equivalencia fiscal, conectividad externa ni comportamiento del proveedor.

### Importación y exportación de clientes

La plantilla generada replica las dos hojas observadas: «Lista Clientes» con TIPO DOCUMENTO, CODIGO, NUM. DOCUMENTO, NOMBRE/RAZON_SOCIAL, DIRECCION, CODIGO UBIGEO, EMAIL, CELULAR, TELEFONO, NUM CUENTA DETRACCION, DETALLE, FECHA NACIMIENTO, SEXO, NACIONALIDAD y PAIS RESIDENCIA; y «Tipo Documento Identidad» con los códigos 0, 1, 4, 6, 7, A, B, C y D. Agrega columnas de campos personalizados locales. La referencia indica XLS/XLSX hasta 700 filas; la copia acepta XLS/XLSX/CSV, 700 clientes y archivos de hasta 5 MB. La solicitud local se limita a 900 KB procesados para respetar el tope JSON del servidor. La vista previa solo crea clientes nuevos y valida DNI/RUC/CE/pasaporte/otro, correo, fechas, UBIGEO, código interno y campos tipados. Se conservan los códigos de tipo de documento de la plantilla. Nacionalidad y país de residencia se reciben como códigos y se guardan como texto; falta validar esos códigos con el catálogo de países del proveedor. Un documento repetido o un error de validación cancela toda la operación; ningún registro parcial queda guardado. Los nuevos clientes quedan activos. Los documentos vacíos se permiten únicamente con tipo «Sin documento».

```mermaid
flowchart TD
  subgraph Importar clientes
    A[Elegir XLS, XLSX o CSV] --> B[Leer columnas compatibles]
    B --> C[Validar límite, documentos y campos]
    C --> D[Revisar vista previa]
    D --> E{¿Archivo y filas válidos?}
    E -- No --> F[Corregir archivo; no guardar]
    E -- Sí --> G[Confirmar importación]
    G --> H[Servidor revalida y crea cada fila en una transacción]
    H --> I{¿Alguna fila falla?}
    I -- Sí --> J[Revertir transacción completa]
    I -- No --> K[Confirmar lote de clientes activos]
  end
  subgraph Exportar clientes
    L[Filtrar activos por búsqueda] --> M[Generar libro XLSX]
    M --> N[Descargar todos los resultados filtrados]
  end
```

La exportación XLSX incluye clientes activos que coinciden con la búsqueda actual, sin limitarse a la página visible; el filtro visual de estado no modifica ese alcance. El sistema fuente mostraba las acciones «Importar desde Excel» y «Exportar Excel» y explicaba que la exportación considera activos y búsqueda, pero la lista quedó cargando y no se pudieron validar sus columnas ni reglas de importación. Los campos y la regla de crear nuevos son una implementación local pendiente de cotejo con archivos reales autorizados.


| Área | Disponible localmente | Falta para igualar el servicio original |
|---|---|---|
| Panel principal | IGV local del mes, promedio local de IGV proyectado, por cobrar y por pagar; filtros por fecha/vendedor y sucursal/consolidado para administradores; seis totales por tipo de comprobante y notas de ajuste, distribución de cobros por medio, gráfico por Día/Mes/Año; listas locales de ventas, cotizaciones y guías; búsqueda, orden por encabezado, páginas 10/25/50/100 y exportación PDF mediante impresión del navegador, CSV/Excel de todos los metadatos locales filtrados en ambas tablas; número de venta enlaza con el recibo imprimible si su sucursal está cargada; vista Pendientes | Cotejar estados, columnas de documentos, distribución de cobros y tarjetas con la aplicación fuente y datos de prueba autorizados |
| Administración | Configuración local del negocio, sucursales, colaboradores y permisos, formas de pago con QR privado e historial, once plantillas de comprobantes por sucursal/tipo/papel con imágenes, textos, cuentas y QR seleccionados, teléfonos Yape y cuentas bancarias con historial; cuentas y emisor se fijan como snapshots en ventas nuevas | Suscripción original, conexión/conciliación bancaria, notificaciones bancarias externas y confirmación automática de Yape; validar diseño contra comprobantes fiscales SUNAT |
| Ventas y cobranzas | POS, documentos internos PEN/USD con tipo de cambio guardado y montos base PEN, consulta opcional de cotización y snapshot de fecha/origen cuando se conserva, recibo y reporte detallado en moneda del documento, stock, pagos, identidad comercial de sucursal guardada en cada venta, notas de ajuste imprimibles con diseño 07/08 e identidad heredada de la venta, ICBPER S/ 0.50 por bolsa separado del IGV en ventas directas, pedidos regulares de Restaurante/Delivery y componentes elegidos de combos de precio fijo, cuentas por cobrar y captura local en borrador de ventas diarias | Cotejar la fórmula de simulación del registro rápido; confirmar régimen/límite mensual y autorización por WhatsApp; emisión SUNAT, XML/CDR y series fiscales reales |
| Clientes | Alta/edición, activación reversible, foto privada optimizada y servida con permiso Clientes, filtros por estado y búsqueda, campos de huésped tipados, importación XLS/XLSX/CSV hasta 700 filas con vista previa y validación atómica, plantilla y exportación XLSX de clientes activos que coinciden con búsqueda | Cotejar reglas de importación con una carga autorizada; comparar columnas y orden visual; consulta/autocompletado SUNAT y validación del catálogo de nacionalidad/residencia |
| Catálogo e inventario | Productos con archivo/restauración reversible, campos personalizados tipados y siete plantillas por rubro, precio mínimo validado en servidor, multi-precio elegible al cobrar, presentaciones con conversión y precio mínimo propio, códigos de afectación observados (10–16, 20, 30–36, 40, 7152), detracción/peso guardados como metadatos e ICBPER calculado en ventas directas, pedidos de Restaurante/Delivery, componentes elegidos de combos, repuestos marcados usados por Taller y servicios marcados de Hotel, importación/actualización XLSX/CSV atómicas, exportación Excel, lotes FEFO, kardex valorizado, movimientos e historial, saldos/costos por almacén, asignación múltiple a colaboradores, traslados/transformaciones enlazados, catálogos públicos por sucursal | Comparar visualmente todos los estados; validar multi-precio/presentaciones con producto de prueba; cotejar conversiones USD del catálogo con un producto de prueba autorizado; programar operaciones gratuitas, exportación y detracción; cotejo fiscal antes de emitir documentos |
| Compras, proveedores y caja | Tablero con vistas CPE/órdenes/sin documento, filtros por usuario y fecha del documento/registro, XLSX de nuevos ingresos sin costos, borradores/recepción con descuento porcentual/fijo y otros cargos integrados a saldo/caja, líneas editables con afectación 10/20/30 y tasa por documento, costo promedio, importación XLS/XLSX/CSV y UBL XML local con vista previa, asociación manual y sugerencia persistente de productos por proveedor, consulta RUC opcional por APIS.NET.PE para precargar razón social/dirección/ubicación, notas locales, saldo neto, historial y egresos enlazados; Caja Chica con apertura/cierre por usuario y sucursal, arqueo PEN y diferencia persistida, consolidado admin por sucursal/Todas, filtros de fecha/vendedor/moneda, exportaciones, liquidación y Caja Premium PEN/USD con notas, abonos, saldos, métricas e impresión A4/ticket | Conectar el token opcional del proveedor RUC en cada instalación y cotejar sus datos; consulta oficial SUNAT y extracción IA, reglas tributarias por motivo, conciliación bancaria y cotejo de arqueo y fórmulas Premium con movimientos aprobados de prueba |
| Divisas | Mapeo USD/EUR por sucursal, saldo/costo/kardex por almacén, cotización externa USD con entrada manual de respaldo, vuelto, constancia con identidad comercial de sucursal guardada al emitir, diseño por sucursal/tipo/papel y utilidad opcional | Acordar el uso operativo de la cotización externa; configurar productos USD/EUR y registrar una operación de prueba autorizada para cotejar costo, medio de pago y constancia/enlace a Ventas; confirmar cualquier emisión fiscal autorizada. En la inspección del 2026-12-11 la sucursal del origen no tenía productos configurados ni comprobantes, por lo que no se pudo verificar ese recorrido |
| Restaurante, hotel y taller | Tablero de configuración por sucursal con paneles editables de cobro, IGV, estaciones, jornada, Delivery y comanda configurable por sucursal (diseños, papel A4/80/58 mm, precios y pie), más precuenta imprimible (diseños, papel 80/58 mm, precio unitario opcional, total, abonos y saldo); flujos locales de pedidos, preparación opcional «En espera → Preparando → Listo», mesas, Delivery con seguimiento, importación Excel/CSV de productos de carta con vista previa, stock inicial opcional y asociación automática a la carta en una sola transacción, combos de precio fijo y elecciones con stock, cobro de envío configurable por sucursal, adiciones de productos/combos a Delivery, grupos por categoría/plato con selección única o múltiple, retiro de ingredientes, obligatoriedad, recargos y herencia, notas rápidas de cocina por línea, estaciones por categoría/producto, IGV de restaurante y hotel por sucursal, glosa local opcional, reservas, habitaciones filtrables por piso, plano gráfico local de habitaciones y referencias arrastrables, tipos de habitación, servicios de catálogo en estadías, adelantos/abonos con recibo local separado e identidad del emisor guardada por pago, check-out con recibo enlazado, anulación coordinada de pedidos y estadías cerradas con reversión local de stock/pagos; órdenes, repuestos con precios PEN/USD y tipo de cambio por sucursal (presupuesto e inventario en PEN con snapshot por línea), servicios de Hotel PEN/USD con T.C. por sucursal (tarifas nocturnas PEN), columnas configurables del tablero por sucursal, técnicos vinculados a colaboradores activos de la sucursal con permiso Taller de edición, tablet compartida con identidad de técnico por PIN de 4–6 dígitos, bloqueo tras cinco fallos y auditoría local de cambios de avance/presupuesto y resolución de reclamos con PIN, puerta de aprobación y consumo configurable por etapa, pagos y nota local enlazada al entregar; anulación de taller con motivo, devolución de pagos y reposición opcional de repuestos inspeccionados a sus lotes; citas locales configurables por sucursal, apagadas inicialmente, con enlace oculto y bloqueo de mutaciones del lado servidor | Restaurante: validar con el negocio el flujo inferido de combos y su recargo ICBPER por componente, y conciliar efectivo recibido por repartidor; Hotel: cotejar el plano con habitaciones reales y contrastar el arqueo local con un turno real; Taller: validar que la matriz local de módulos/acciones y el vínculo con colaboradores equivalgan al rol vendedor del origen; avisos automáticos, cotejar el seguimiento local por enlace y validar criterios de aceptación/rechazo de reclamos y cotejar el origen de las lecturas y límites locales de kilometraje/horómetro; la referencia asocia técnicos a colaboradores con rol vendedor y reserva acceso total a administradores, pero no tenía colaboradores activos para observar la matriz; aunque ya se observó que la referencia oculta Citas cuando la opción está apagada, disponibilidad, campos y reglas de la agenda local (solapamientos, confirmación, llegada y conversión a orden) siguen inferidos y falta cotejarlos; PIN de colaborador con hash, bloqueo por intentos fallidos y verificación server-side al abrir mesa, enviar/anular pedidos y devolver platos individuales a «en espera»; anulación individual disponible antes del cobro, excluyendo componentes de combo; pedidos cobrados se anulan completos para coordinar caja e inventario; sincronización entre instalaciones con bases aisladas o en otros hosts sigue pendiente; integración de pagos/canales externos y emisión fiscal |
| Carta Virtual pública | Enlace `/carta/{id}` para cartas activas, QR descargable en PNG y lista pública de productos activos con precio vigente según moneda de sucursal | Comparar diseño con una carta real; la cuenta inspeccionada no tenía cartas cargadas |
| Guías de remisión | Borrador con líneas de producto, destinatario, adjuntos sustentatorios PDF/JPG/PNG privados, selector UBIGEO en cascada, hasta tres vehículos/conductores, reparto en vehículo menor, importación Excel/CSV y ruta; traslado interno con lotes y kardex enlazado; variante GRT con remitente, flete, condiciones, referencias, georreferencia y peso unitario precargado desde Inventario que recalcula el total | Envío/autorización SUNAT |
| CRM y comunicación | Contactos, etapas, conversión idempotente de prospecto ganado a cliente local, borradores de campaña, lista local de celulares Yape y consulta de ingresos Yape/Plin registrados | Cotejar herramientas CRM si se habilitan en la cuenta; conexiones autorizadas de WhatsApp/Meta, avisos Yape, push y herramientas de IA |
| Reportes y libros | Panel de negocio con proyección lineal, riesgo de stock, capital dormido, tendencia mensual y Pareto; consultas y exportaciones calculadas sobre la base local | IA y métodos de estimación del origen no observables; validación contable/tributaria y presentación oficial ante SUNAT/SIRE |

### Identificación en tablet compartida

La configuración por sucursal activa `sharedTablet`. Gestión de Usuarios guarda PIN de 4 a 8 dígitos como hash scrypt, muestra si está configurado y permite reemplazarlo o quitarlo; usuarios administradores conservan el bypass observado. Cuando el control está activo, el servidor pide colaborador y PIN en creación/edición, anulación, adición de líneas Delivery y devolución de un plato iniciado o listo a «En espera». El selector lista solo colaboradores activos de la sucursal con permiso de escritura, PIN configurado y acceso a la acción solicitada; el servidor repite la validación al ejecutar. Solo PIN fallidos de colaboradores elegibles incrementan el bloqueo, y el contador se actualiza de forma transaccional; cinco errores bloquean durante 15 minutos. No se persiste el PIN en pedidos ni auditoría; se guarda colaborador, acción y hora. La apertura de mesa también solicita PIN y registra al responsable. Cada plato mantiene su propio estado; el pedido pasa a listo cuando todos los platos lo están y vuelve a espera cuando todos quedan en espera. La anulación individual de una línea ya iniciada solicita PIN; retirar una línea aún en espera no pide PIN. Ambas conservan cantidad, estado anterior, responsable y hora. Solo se permite antes del cobro y en líneas fuera de combos; el último plato anulado cancela el pedido. Pedidos con cobros enlazados se anulan completos para coordinar caja e inventario.

```mermaid
flowchart TD
  A[Acción de tableta compartida] --> B{¿Actor administrador?}
  B -- Sí --> C[Continuar con autorización administrativa]
  B -- No --> D{¿PIN de mesa compartida activo?}
  D -- No --> E[Validar permisos de sesión normales]
  D -- Sí --> F[Elegir colaborador e ingresar PIN]
  F --> G[Servidor comprueba usuario, sucursal, módulo y hash]
  G --> H{¿PIN válido y acción permitida?}
  H -- No --> I[Rechazar; registrar intento fallido]
  I --> J{¿Llegó a 5 intentos?}
  J -- Sí --> K[Bloquear colaborador por 15 minutos]
  J -- No --> L[Permitir nuevo intento]
  H -- Sí --> M[Aplicar acción autorizada]
  C --> M
  E --> M
  M --> N[Guardar responsable, acción y hora]
  N --> O[Persistir pedido sin guardar el PIN]
```

### Identificación en tablet compartida de Taller

En `/sys/tallerconfig`, la referencia describe «Tablet compartida del taller»: un usuario colaborador autorizado abre la sesión compartida; cada técnico conserva identidad y PIN propio. El PIN tiene 4–6 dígitos, se solicita al mover una orden/cambiar su avance y al añadir o cambiar líneas del presupuesto; cinco fallos consecutivos bloquean el PIN cinco minutos. La cuenta compartida no puede cobrar ni anular; las acciones restantes que no requieren PIN siguen atribuidas al usuario de tablet. La cuenta observada no tenía colaboradores ni órdenes, por lo que no se pudo recorrer el flujo con datos reales.

En la réplica, cada sucursal activa el control y elige un colaborador de tablet con permiso de edición en Taller; esa cuenta no puede ser también técnico. Gestión de Usuarios asigna hashes scrypt de 4–6 dígitos a colaboradores técnicos ya asignados a la sucursal. El navegador solicita técnico/PIN antes de guardar cambios en el presupuesto, cambiar de etapa o resolver un reclamo; el servidor vuelve a validar sesión de tablet, usuario activo, sucursal, asignación, permiso específico, bloqueo de acción y hash. Cinco errores bloquean al técnico por cinco minutos; al expirar el bloqueo el contador se reinicia, y cambiar o quitar el PIN limpia los intentos. El PIN nunca se persiste en la orden, auditoría ni exportación de respaldo.

El servidor rechaza para la cuenta compartida los cobros y anulaciones, incluso si se construye una petición manual. La transición a Entregado sí pide PIN y conserva validaciones de saldo, pago y lectura de garantía. Cambios con PIN guardan una auditoría acotada con técnico, acción y hora; las demás mutaciones guardan la identidad, acción y hora del usuario de tablet. Como la fuente no ofrecía registros de prueba ni colaboradores activos, la paridad de excepciones y matriz de permisos queda pendiente de cotejo. El respaldo omite hashes PIN, hashes de enlaces públicos y registros de bloqueo.

```mermaid
flowchart TD
  A[Colaborador inicia sesión en tablet] --> B{¿Tablet habilitada para sucursal?}
  B -- No --> C[Permisos normales de la sesión]
  B -- Sí --> D{¿Cobrar o anular?}
  D -- Sí --> E[Servidor rechaza acción]
  D -- No --> F{¿Cambiar avance o presupuesto?}
  F -- No --> G[Guardar acción con atribución a la tablet]
  F -- Sí --> H[Elegir técnico e ingresar PIN]
  H --> I[Servidor comprueba técnico, sucursal, permiso y hash]
  I --> J{¿PIN válido y sin bloqueo?}
  J -- No --> K[Rechazar y contar fallo]
  K --> L{¿Cinco fallos?}
  L -- Sí --> M[Bloquear ese PIN por cinco minutos]
  L -- No --> H
  J -- Sí --> N[Aplicar operación]
  N --> O[Auditar técnico, acción y hora]
```

### Verificación local — 2026-12-12

- `GET /sys/<ruta>`: 81 rutas y alias del menú/configuración respondieron 200 en el servidor local sin sesión. Esto confirma enrutamiento; no sustituye el recorrido de interacciones protegidas.
- `npm test`: 29/29 escenarios backend aprobados, cada uno con una base SQLite temporal. Cubre ventas, stock/lotes, traslados y transformaciones valorizadas, aislamiento por almacén, cotización→comprobante, POS Divisas (compra/venta, reservas, costo promedio, vuelto y caja), compras y devoluciones a proveedor, pagos y caja, anulación coordinada de Restaurante, estadías de Hotel, órdenes de Taller e historial de reasignación de técnicos, borradores de ventas diarias y resumen local, conversión de prospectos CRM, fechas de negocio en zona Lima, bloqueo de acceso tras diez intentos de contraseña incorrecta, respaldo/restauración, permisos, autenticación y validación de solicitudes. Incluye regresión para filtros locales con horas UTC del día siguiente.
- `npm run lint`, `npm run typecheck` y `npm run build`: aprobados; lint sin avisos. El 12 de diciembre, `/health`, `/sys/taller` y `/api/session` devolvieron 200; `/` redirigió a `/sys/dashboard`. El servidor de desarrollo quedó encendido en `http://127.0.0.1:3000`; la sesión de esa comprobación seguía sin usuario autenticado.
- La suite confirma transacciones locales y validaciones; no certifica paridad visual completa, reglas contables del negocio ni emisión o comunicación con servicios externos.

### Verificación local — 2026-12-13

- Primer bloque de esta revisión: `npm test` aprobó 33/33 escenarios. Las nuevas regresiones cubrieron ventas con tasas configuradas de sucursal, aislamiento de resúmenes de boletas, rechazo de sobrepago en PEN y consultas de auditoría con filtros/límites. Incluyeron colaboradores con permiso Reportes y borradores históricos sin almacén. El seguimiento de compras descrito al final amplió la suite a 34.
- Se corrigió la conversión de la tasa de sucursal guardada como texto antes del cálculo de una venta; el comprobante conserva su tasa original aunque la configuración cambie después.
- `readState` ahora filtra `summaries` en servidor por sucursal y almacén. Los registros históricos sin `warehouseId` corresponden al principal de su sucursal; no se envían a los demás almacenes.
- `npm run check` aprobado. El catálogo contiene 58 módulos, contando los 8 generados de Reportes/Contabilidad; la revisión anterior por texto solo contó 50. Los 8 omitidos respondieron HTTP 200 y sus títulos se verificaron en navegador local, sin ejecutar operaciones sobre la base activa.
- `npm run test:http`: 9/9 recorridos aprobados contra el paquete standalone en una base temporal. Se verifican cookies, permisos, compras/CxP, ventas/CxC, restaurante, hotel, taller y respaldo/restauración por HTTP. Esta suite detectó errores 500 de auditoría: las consultas recibían un límite sin `LIMIT ?`; ahora inventario, ventas y compras lo aplican después de filtrar el alcance.
- El paquete standalone también arranca fuera del proyecto. Se apartó un árbol local duplicado `node_modules/node_modules` que producía trazas incompletas, sin cambiar la versión de Next ni su configuración.
- Recorrido UI aislado completado: cuenta temporal→producto con stock 10→venta de dos unidades por S/23,60 con S/5 iniciales→abono S/18,60→auditoría→anulación→stock final 10. La instancia y sus datos fueron eliminados. Comandos y captura en [Pruebas funcionales](PRUEBAS-FUNCIONALES.md).
- Cargar una ruta o aprobar reglas backend todavía no certifica todos los recorridos UI ni equivalencia 1:1. El detalle actualizado está en [el informe completo](INFORME-AUDITORIA-COMPLETA-2026-12-13.md).

### Pendientes para acercarse a una operación completa

1. SUNAT para comprobantes, guías, resúmenes y SIRE: **excluido del cierre**, solo mapa entregado. Se mantienen documentos y vistas locales; no se solicita integración ni acceso.
2. WhatsApp/Meta, bancos y notificaciones externas de billeteras: **excluidos del cierre**, solo mapa entregado. Los avisos internos de Yape ya cubren ingresos guardados localmente. Push e IA siguen sin proveedor y no se presentan como automatizaciones terminadas. La alternativa Excel/CSV crea productos y los agrega a la carta local en una sola transacción; sin carta existente, deja una nueva en borrador.
3. Comparar visualmente cada módulo con capturas autenticadas y datos de prueba, y cerrar diferencias restantes de interacción. Las pantallas operativas principales ya tienen shell independiente, invalidación SSE entre procesos Node que comparten archivo SQLite y sondeo de respaldo; faltan comparativas de todos los estados, precisión visual fina y sincronización entre bases aisladas/hosts. En Inventario, `/sys/producto/listaproductos` ya ofrece selección de todos los almacenes o uno autorizado, consolidación de stock/costo en solo lectura, exportación filtrada, los 26 nombres de columna fuente con valores iniciales observados y accesos rápidos protegidos por permiso Ventas; falta cotejar valores y visuales con productos de prueba, y confirmar la semántica de las exportaciones SUCURSAL/TODO. Restaurante aún requiere validar con el negocio el flujo de combos inferido y conciliar efectivo recibido por el repartidor; los estados por plato, su agregado al pedido y el PIN para devolver un plato a espera ya están implementados. La interfaz solo permite anular platos individuales antes del cobro y bloquea separar componentes de un combo; después del cobro, la anulación del pedido coordina comprobantes vinculados, Caja e inventario dentro de la transacción local. La cobertura backend ahora verifica pedido regular y combo cobrado con dos componentes/lotes, además de la reversión de inventario y caja al anular; falta un caso autorizado para cotejar el flujo con el negocio y el origen. Grupos de opciones (incluido retirar ingredientes), notas rápidas y adición de productos a Delivery ya están implementados localmente, y las comandas se agrupan por estación al imprimir, con diseños, papel A4/80/58 mm, precios opcionales y pie; Pedidos también imprime precuentas con formato, detalle, total, abonos y saldo configurables por sucursal.
4. En POS Divisas, la réplica distingue tasas manuales de cotizaciones externas. Para cada cotización USD seleccionada guarda fecha, origen reportado, proveedor y lado Compra/Venta; los muestra en la constancia local y el CSV, y borra la selección al cambiar moneda, fecha o sentido. EUR conserva tasa manual. El endpoint de apis.net.pe respondió correctamente en consulta directa del 2026-12-09 y devolvió la estructura esperada; la documentación del proveedor dice que v1 no requiere token y que los datos se obtienen de SBS conforme a SUNAT. La API sigue siendo un tercero, no conexión directa con SUNAT; falta acordar su uso operativo, confirmar las condiciones de pago del origen y cotejar la constancia configurada con comprobantes emitidos del negocio.
5. En Compras, validar con documentos/casos aprobados las variantes locales de notas de crédito/débito, motivos, saldos, devoluciones, lotes y pagos. La consulta APIS.NET.PE es opcional; no se necesita token para probar el flujo manual. El sistema de referencia solo dejó observar formularios y motivos, sin registros ni resultado transaccional.
6. Taller: las órdenes nuevas conservan lotes consumidos y admiten devolución parcial a esos lotes; las históricas sin asignación permiten confirmar el consumo y elegir lotes existentes desde la anulación. Falta cotejar con el negocio la devolución física real y el tratamiento del reembolso.
7. Registro rápido de ventas diarias: la copia ya simula el mínimo de boletas bajo el tope y reparte el importe en partes iguales con ajuste de céntimos. Los borradores conservan una instantánea de producto, código, nombre, precio y moneda del catálogo por sucursal; la selección muestra el precio vigente. Cotejar la regla de reparto con el negocio y revisar el mensaje de confirmación. La fuente pedía declarar un total, escoger hasta 30 productos y confirmar con código WhatsApp; en la sesión observada no había productos y la generación no avanzó. La copia conserva productos solo como selección del borrador, no fabrica boletas ni solicita autorización WhatsApp.
8. Moneda USD en productos: la referencia permite PEN o USD y cambia las etiquetas de precio cuando se elige USD, pero la sucursal inspeccionada no tenía productos y no permitió confirmar conversiones ni efectos contables. La réplica ya conserva la moneda del precio estándar, precio mínimo, presentaciones y precios alternativos; la importa/exporta en XLSX/CSV, la usa en POS/ventas directas y Restaurant, y la muestra en el catálogo/carta públicos. Las ventas convierten a PEN y guardan snapshots de moneda/tasa; costo promedio, stock y kardex siguen en PEN. Compras usan la moneda del documento y convierten a PEN independientemente de la moneda del catálogo. Taller convierte los repuestos USD a PEN con el tipo de cambio de la sucursal y conserva moneda/importe/tasa por línea; Hotel convierte servicios USD a PEN con su T.C. por sucursal y conserva snapshots por estadía; tarifas por noche permanecen PEN. Cotejar las reglas locales con un producto de prueba autorizado.
9. Conversión de cotizaciones: la réplica local ya permite precargar una cotización vigente en factura o boleta, enlazar ambos documentos y volver a validar disponibilidad/precios al emitir. Queda por comprobar en la aplicación de referencia el flujo y sus reglas con una cotización de prueba aprobada; no se guardaron registros en el origen durante la inspección.
10. CRM: las cinco rutas inspeccionadas abrieron una página de suscripción, por lo que sus herramientas internas siguen sin cotejo visual ni funcional. La conversión local de prospecto ganado a cliente cubre el enlace CRM→Clientes→Ventas; cuando la sesión también puede leer Clientes, la fila abre directamente la ficha creada. Sigue siendo una mejora de esta copia, no una equivalencia confirmada.
11. Detracciones: los selectores muestran código y descripción sin porcentajes embebidos; SUNAT mantiene el catálogo de bienes/servicios separado de las tasas del SPOT. Estas pueden depender del bien concreto y de condiciones aplicables (por ejemplo, el código 007 corresponde a caña de azúcar y el 10% del Anexo 2 se limita a la subpartida 1212.93.00.00). El código se conserva como metadato y no calcula ni retiene detracción. Antes de implementarlo faltan cotejar visualmente el selector de origen, reconciliar su lista con los códigos aplicables y validar afectación, umbrales y excepciones. Fuentes: [Catálogo 54 SUNAT](https://www.sunat.gob.pe/legislacion/superin/2017/anexosV-318-2017.pdf#page=11) y [Apéndices del Sistema de Detracciones](https://orientacion.sunat.gob.pe/apendices-del-sistema-de-detracciones).

Los módulos locales ya tienen acciones y validaciones descritas arriba; estos pendientes no son integraciones simuladas ni deben tratarse como operación fiscal o bancaria real. Las exclusiones acordadas no forman parte de los bloqueos locales.

### Seguimiento de compras — 13 y 14 de diciembre de 2026

- Se añadió la regresión 34: el máximo USD del formulario coincide con el redondeo aceptado por el servidor. El 13/12 pasaron 34/34 backend y 9/9 HTTP; se observaron por UI cierres de USD 8,75 y USD 0,01 con saldo PEN cero.
- Se corrigió la selección de proveedor que desaparecía del selector y bloqueaba guardar. El build posterior pasó `npm run check`; el 14/12 se probó selección por lista en compra y por RUC completo en nota.
- Compra PEN por S/40 → recepción de dos unidades → devolución de una mediante nota S/20 → abono S/10, además de S/10 iniciales. Saldo final cero, stock 2→4→3, dos egresos en Caja y Kardex con salida valorizada al costo promedio S/28,50. Excel descargado y leído con una fila coincidente.
- `npm run acceptance:ui` ofrece un entorno efímero con fixtures por API, credenciales aleatorias y cierre/eliminación en 60 minutos o `Ctrl+C`. No es una suite E2E ni usa la base operativa.
- [Evidencia detallada](PRUEBAS-FUNCIONALES.md#recorridos-adicionales-de-compras). En ese seguimiento la próxima aceptación UI prevista era Restaurante; las aceptaciones posteriores figuran al final de este documento y en [CONTINUIDAD.md](CONTINUIDAD.md).

Para encender, respaldar y restaurar la aplicación, sigue [COMO-LEVANTAR.md](../COMO-LEVANTAR.md).


### Aceptación adicional de Restaurante y Hotel — 14/12, documentada 15/12

Restaurante básico: mesa→cocina→entrega→cobro S/59→anulación; stock 2→1→2 y Caja +59/-59. Hotel básico: reserva→check-in→cargo de servicio→abonos→check-out→limpieza; total S/120, tres pagos originales, saldo cero. Evidencias, diagramas, preparación y límites en [Pruebas funcionales](PRUEBAS-FUNCIONALES.md#restaurante-y-hotel--aceptación-ui-del-14-de-diciembre). La búsqueda/enlace de Caja Hotel se aceptó en seguimiento separado el 17/12. Impresión y variantes siguen pendientes; no implica aceptación global ni 1:1.


### Trazabilidad de abonos Hotel/Taller — 16/12

Los pagos de estadía y orden ahora guardan el almacén de su operación en Caja. El consolidado incluye referencia al comprobante cuando existe. Build aprobado; la suite HTTP vigente aprobó 12/12. La navegación Caja↔Hotel y el flujo básico Caja↔Taller se aceptaron por UI el 17/12 en bases temporales. [Evidencia backend y diagrama](PRUEBAS-FUNCIONALES.md#brecha-de-almacén-en-abonos-de-hotel-y-taller--16-de-diciembre) · [seguimiento Hotel](PRUEBAS-FUNCIONALES.md#hotel--caja-búsqueda-y-navegación-bidireccional--17-de-diciembre) · [seguimiento Taller](PRUEBAS-FUNCIONALES.md#taller--caja-entrega-y-saldo--17-de-diciembre).

La suite HTTP verifica además consumo tardío de dos repuestos, bloqueo de cambios del presupuesto, deuda antes de entrega, recibo de S/110 y devolución inspeccionada de una unidad al anular, sin duplicarla en una segunda anulación. Stock temporal: 3→1→2. Es evidencia API en base desechable; siguen pendientes UI para devoluciones por lote, garantía, citas y PIN. [Prueba y diagrama](PRUEBAS-FUNCIONALES.md#taller-consumo-diferido-y-devolución-parcial--16-de-diciembre).

La importación de productos en `/api/actions` también tiene regresión HTTP: una fila duplicada hace rollback del lote completo y auditoría; un lote válido persiste ambas filas. Esto cubre la transacción de backend, no el parseo de archivos ni la vista previa. [Prueba y diagrama](PRUEBAS-FUNCIONALES.md#catálogo-importación-atómica-por-http--16-de-diciembre).

Los reportes consolidados también se recorrieron por HTTP: `sales-detail` devuelve solo las ventas de la sucursal seleccionada; `permanent-inventory` conserva stock total 5 y filtros 3/2 por almacén; un almacén ajeno devuelve 404 y colaborador recibe 403. Exportaciones, períodos, cifras mostradas por UI y presentación permanecen por aceptar. [Prueba y diagrama](PRUEBAS-FUNCIONALES.md#reportes-filtros-de-sucursal-y-almacén--16-de-diciembre).

Los adjuntos de guías cuentan con prueba HTTP de firma PDF, descarga idéntica, aislamiento por almacén y permiso de colaborador. La suite exporta el archivo, lo elimina y verifica que la restauración recupera los mismos bytes desde el respaldo. Además, la UI de Administración exportó un JSON con un PDF de guía, mostró el conteo de un adjunto, restauró el respaldo después de retirar el archivo y volvió a ofrecerlo en el detalle. El SHA-256 del PDF descargado coincidió con el original. Las pruebas usaron SQLite temporal; no prepararon guía ni movieron stock. [Prueba y diagrama de adjuntos](PRUEBAS-FUNCIONALES.md#adjuntos-de-guías-permisos-integridad-y-restauración--16-de-diciembre) · [respaldo UI](PRUEBAS-FUNCIONALES.md#respaldo-y-restauración-desde-administración--17-de-diciembre).

### Respaldo desde Administración UI — 17/12/2026

El primer JSON de prueba v2 pesó 9.009 bytes y mostró 1 producto, 2 movimientos, 7 registros de módulos y cero adjuntos. Cambiar el nombre comercial después de descargar y restaurar devolvió `Mi Botica`, producto con stock 2 y sesión activa. En una instancia separada, se adjuntó un PDF sintético de 602 bytes al borrador `GRL-00000001` y se exportó otro JSON v2 de 10.931 bytes; la vista previa informó 1 producto, 2 movimientos, 8 registros de módulos y 1 adjunto. Se retiró el PDF desde la UI, se restauró el respaldo y el enlace volvió a aparecer. El archivo descargado tiene SHA-256 `fc622aa1cc1a787faba9c1180d8a40569df6040d8590ae8aa4f7e672eb9b6c08`, igual al original. La interfaz indicó una copia privada previa y conservó la sesión local. El borrador quedó sin preparar y sin movimiento de stock. Los directorios temporales y archivos descargados se eliminaron.

```mermaid
flowchart LR
  A[Descargar JSON v2] --> B[Cambiar nombre comercial después del respaldo]
  B --> C[Elegir archivo y revisar conteos]
  C --> D[Confirmar escribiendo RESTAURAR]
  D --> E[Crear copia privada antes de reemplazar]
  D --> F[Restaurar Mi Botica y producto con stock 2]
  F --> G[Recargar y comprobar sesión local activa]
  H[Respaldo sin adjuntos en caso básico] -.-> I[Variante separada: PDF restaurado byte a byte]
  I --> J[Hash original igual al descargado]
```

### Delivery de Restaurante: pedido y anulación — 17/12/2026

Aceptación UI en SQLite temporal. Se activaron Delivery, seguimiento, canal Web y envío a cargo del restaurante. El pedido #1 cobró en efectivo al pedir: producto S/59 + envío S/5, total S/64; el comprobante local `NV01-00000001` mostró ambos renglones, pagado S/64 y saldo cero. Inventario bajó de 2 a 1 y Caja registró un ingreso efectivo enlazado a la venta.

La anulación desde Pedidos marcó la nota y el pedido como anulados, restauró una unidad y creó un egreso de Caja S/64 enlazado a la anulación. Kardex mostró salida por venta con saldo 1 y entrada por anulación con saldo 2. El resumen de documentos excluyó la nota anulada. Esta instancia no avanzó el pedido ni imprimió.

En una segunda SQLite temporal se validó por UI el ciclo completo: Preparando→Listo con «Marcar listo»→Para entregar→En camino con «Enviar con repartidor»→Entregado con «Cerrar entrega». Los contadores reflejaron En camino 1→0 y Hoy 1; el detalle conservó dirección, canal, importe cobrado S/59 y enlace al comprobante local #1. El servidor del puerto 64027 se cerró, se eliminó su carpeta temporal y `/health` del servidor habitual respondió 200. No se modificó `.data`.

La impresión sigue sin aceptación: «Imprimir pedido» fue visible en el detalle, pero el clic no produjo una vista o artefacto verificable. Quedan pendientes impresión de pedido, comanda por estación y precuenta, además del cotejo 1:1.

```mermaid
flowchart LR
  A[Configurar canal Web y envío a cargo del restaurante] --> B[Crear Delivery: producto S/59 + envío S/5]
  B --> C[Cobrar S/64 en efectivo]
  C --> D[Nota NV01-00000001 y pedido Preparando]
  D --> E[Stock 2→1 y Caja +S/64 enlazada]
  E --> F[Anular desde Pedidos]
  F --> G[Nota Anulada y documento fuera del resumen]
  F --> H[Stock 1→2 por devolución de inventario]
  F --> I[Caja -S/64 enlazada a la anulación]
  J[Preparando → Listo → En camino → Entregado] --> K[Estados aceptados en segunda SQLite temporal]
  L[Impresión: pedido, comanda y precuenta] -.-> M[Pendiente]
```

### Impresión de Restaurante: vista previa — 21/12/2026

La pantalla Pedidos abre una vista previa de pedido, comandas agrupadas por estación o precuenta. El usuario puede cambiar de vista, cerrarla o pulsar «Imprimir / guardar PDF» para invocar el diálogo del navegador. La vista no registra ventas ni movimientos. Se verificaron las tres vistas con un pedido S/59 en SQLite temporal. La salida PDF, los saltos de página y la impresora física siguen sin verificar.

```mermaid
flowchart LR
  A[Pedido local] --> B{Vista previa}
  B --> C[Pedido]
  B --> D[Comandas por estación]
  B --> E[Precuenta]
  C --> F[Diálogo de impresión]
  D --> F
  E --> F
  F -.-> G[Verificar PDF y paginación]
```
