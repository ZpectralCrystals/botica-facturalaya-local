# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- CxC ahora representa saldos a favor tras notas de crédito y permite anotar una devolución ya ejecutada: reduce el pago neto, guarda historial/auditoría y enlaza un egreso en Caja Chica; no mueve dinero. El recibo solo ofrece esa acción con nota registrada. El Dashboard separa el importe devuelto del detalle de cobros originales y muestra el pago neto.
- Los reportes detallados de ventas y compras muestran el almacén del documento y enlazan su número al origen conservando sucursal/almacén; los enlaces requieren permiso del módulo y una coincidencia única.
- Las notas de proveedor y sus compras relacionadas abren el documento correcto conservando sucursal/almacén.
- En Inventario permanente, el código del movimiento abre la ficha del producto en el contexto correcto; el enlace requiere permiso de edición de productos.
- Lista de Guías abre detalle local de la guía por ID, con permiso de Guías y contexto de sucursal/almacén, incluidas guías de transportista.
- En Cuentas por Cobrar, el número del documento abre el comprobante conservando sucursal y almacén de origen.
- En Cuentas por Pagar, el número abre la compra origen y conserva sucursal/almacén del saldo, también en el consolidado administrativo.
- Desde el detalle de compra, el usuario con permiso de edición puede abrir cada producto en Inventario en el contexto de origen.
- El detalle del comprobante enlaza la ficha del cliente cuando la venta conserva su ID y la sesión puede editar Clientes.
- El historial de Inventario filtra para administradores por sucursal y almacén (incluido consolidado global), aplica el alcance antes del límite de 2.000 eventos y exporta cada ubicación; colaboradores conservan su alcance autorizado.
- Desde una fila del historial de Inventario se abre la ficha de producto en el contexto de sucursal/almacén del evento.
- Cuentas por Cobrar consolida el catálogo de almacenes para administradores y permite filtrar comprobantes, CSV, Taller y auditoría por sucursal/almacén. Hotel conserva su alcance por sucursal y se identifica como tal; la exportación CSV incluye sucursal y almacén.
- Cuentas por Pagar filtra compras recibidas por almacén, muestra sucursal/almacén y conserva esos alcances al abrir detalles o abonar; el CSV incluye ambas ubicaciones.
- El historial de Compras limita los 5.000 eventos después de aplicar sucursal/almacén en SQLite y expone filtros administrativos por ambas ubicaciones.
- Las filas del historial de Compras enlazan al registro de compra/orden y abren su detalle en la sucursal y almacén de origen; las altas rápidas de catálogo sin documento no presentan un enlace falso.
- El historial de Cuentas por Cobrar enlaza cada evento al comprobante local correspondiente y conserva su sucursal/almacén al abrirlo.
- El historial de pagos de ventas enlaza al movimiento de Caja Chica por ID y fecha de Lima; la acción solo aparece con permiso de Caja.
- El historial de formas de pago enlaza a la configuración de métodos activos/inactivos; los archivados conservan el registro sin ofrecer edición directa.
- Caja consolidada y su hoja de liquidación enlazan ventas, devoluciones, compras, estadías, taller, pedidos y divisas con su origen verificado en cualquier sucursal; el destino recibe branchId/warehouseId y conserva permisos por módulo.
- Los reportes locales de ventas, compras, rankings, Yape, libros/SIRE, divisas, guías e inventario permanente consultan datos administrativos por alcance; los que tienen registros por almacén permiten filtrar uno o todos los almacenes, además de su filtro por sucursal cuando aplica. Restaurante y Taller muestran sucursal/almacén en exportaciones; Hotel consolida por sucursal. `/api/module-report-data` limita campos por reporte, valida el almacén dentro del alcance solicitado y rechaza colaboradores. El costo promedio de divisas se calcula por sucursal, almacén y moneda.
- Registro Rápido de Ventas Diarias ahora conserva autor de creación/edición y un historial protegido de hasta 100 eventos con actor y hora para revisar, archivar y restaurar; la ficha muestra el historial y la interfaz aplica permisos por acción, sin alterar ventas, caja o inventario.
- Resúmenes de boletas validan comprobantes vigentes en la sucursal y el almacén activos, guardan ese alcance en el borrador y conservan ambos IDs al abrir la venta fuente; el permiso «Preparar borrador local de resumen de boletas» se aplica en interfaz y servidor, y la operación no cambia ventas ni simula estados o envío SUNAT.
- El historial de pagos de compras conserva el ID del egreso de Caja Chica; administradores pueden abrirlo desde Cuentas por Pagar consolidado, incluso entre sucursales, y Caja enfoca el registro por fecha y sucursal; el enlace no se ofrece a colaboradores sin permiso de Caja.
- Caja consolidada enlaza el origen «Compra» al detalle seleccionado de Cuentas por Pagar; la vista carga y abre compras de otras sucursales desde la consulta administrativa.
- El detalle de compra enumera las notas de proveedor aplicadas con su motivo, efecto PEN y enlace al documento.
- El detalle de Cuentas por Pagar consolidado conserva los snapshots de identidad y contacto del proveedor para abrir e imprimir la compra entre sucursales.
- Caja Chica ahora publica avisos internos de ingresos Yape / Plin en las pantallas abiertas de usuarios con acceso a Caja; enlazan al reporte local y no validan transferencias externas.
- Taller ahora permite devolver repuestos de órdenes históricas sin asignación de lotes: exige confirmar el consumo previo, deja asignar cantidades a lotes existentes del almacén y valida el total por producto; las órdenes con asignaciones guardadas siguen devolviendo a sus lotes originales. La ficha cancelada muestra cantidades y códigos de lote devueltos. La anulación puede continuar sin reponer productos archivados, no disponibles o con control de lotes cambiado; en órdenes recientes la cantidad se limita a la asignación guardada.
- El Reporte del Hotel ahora separa y exporta pagos todavía asociados a estadías canceladas sin venta anulada enlazada. Los muestra como saldo por revisar, fuera de ingresos y devoluciones, y distingue no-shows de cancelaciones manuales con política pendiente.
- Administration can export, preview, and restore version 2 JSON backups up to 25 MB. Export reads one consistent SQLite snapshot, includes full audit history, validates restorability, and rejects oversized files; larger or inconsistent databases use the full SQLite data-folder backup. Restore validates references, settings, and attachment signatures; preserves local accounts/sessions; writes a private pre-restore recovery copy; and restores sale lot allocations.
- Purchase entry now supports inline product and category creation, carries the product into the open purchase, records the initial stock movement, and audits both catalog additions under purchase history. Category management can search and edit those fields, and existing databases migrate to optional code and description columns.
- Cuentas por Cobrar now shows Hotel and Taller operational balances in a separate panel. Administrators can jump to the record's branch and warehouse; collaborators see only authorized modules and receive payment forms only with collection permission.
- Internal links now open selected purchases, cash movements, exchanges, sales, clients, restaurant orders/tables, hotel stays, and workshop orders from server-parsed route parameters; quote conversion preloads the selected quote, and payment links continue to honor collection permissions.
- The observed `/sys/guiaderemisionlegacy` route now resolves to local Guide management, matching the source screen's “Usar la pantalla anterior” link; its separate legacy design remains unreconstructed pending a source capture.

### Fixed
- Compras y Restaurante normalizan a texto el IGV predeterminado numérico antes de validar las tasas permitidas; crear una compra o pedido local ya no falla si se conserva la tasa inicial del negocio.
- SQLite ahora tolera registros antiguos de inventario sin lotes por almacén; la suite backend vuelve a compilar datos UBIGEO y cubre esa apertura inicial. Los paneles de historial, CxC y reportes derivan su estado de carga del alcance consultado y evitan mostrar resultados de otro filtro.
- Docker Compose conserva SQLite en volúmenes separados para producción y desarrollo; la imagen de producción prepara `.data` con permisos del usuario `node`, y el servidor dev escucha en la interfaz del contenedor.
- El tablero suma por separado los saldos positivos de compras y muestra el crédito a favor de proveedores como importe independiente; las notas de crédito ya no compensan la deuda de otros documentos.
- Los asientos automáticos de ventas, compras, Hotel y Taller usan la fecha local de Lima del mismo instante que guarda el historial; las devoluciones de venta también mantienen su día operativo al cruzar medianoche UTC.
- Los avisos de Yape/Plin en móvil quedan encima del indicador fijo de guardado y ya no se superponen.
- Hotel reservations with an advance now require the separate `bookings:cancelWithAdvance` permission and a cancellation reason; direct generic status changes cannot bypass the server check. The ledger and Caja Chica entries remain intact until the source cancellation/refund policy is confirmed.
- Gestión de Usuarios now labels the workshop appointment-to-order permission in Spanish instead of exposing its internal operation key.
- Removed fixed percentages from detraction catalog labels; SUNAT lists catalog codes separately from rates, whose applicability can depend on the specific goods and conditions. The product form now makes clear that it stores the code only; automatic detraction calculation remains unimplemented.
- Successful login now publishes a session invalidation so already-open tabs reload the current identity and permissions.
- Purchase receipts and stock-returning credit notes now use the source-observed issue date for Kardex movements. The server recalculates per-warehouse running balances chronologically, and inventory reports read the same order while preserving current on-hand stock.
- The administrator Dashboard and consolidated Caja Chica now include every warehouse in each branch. Dashboard supplier balances and purchase-note adjustments previously omitted non-default-warehouse records; Caja Chica now also resolves sales and source records from every warehouse without duplicating branch-wide cash entries.
- Caja Chica settlement sheets now use their own PEN/USD selection regardless of the movement table currency filter, and the printed scope label matches the selected branch or consolidated branch set. Consolidated origin links open only when the source record belongs to the active branch and warehouse.
- Caja Chica CSV exports now honor the visible income/expense filter, matching the XLSX export.
- Supplier payment dialog now rounds the document-currency maximum down to a valid cent so its default cannot exceed the balance. It explains when a USD residual is below the minimum payable amount; cross-currency settlement and exchange differences still need business rules.
- Recording a new purchase payment now reconciles partial legacy payment history and restores missing document-currency totals, without duplicating recorded payments or inventing a method or reference.
- Collaborators without Clients access receive only client fields needed by their permitted Sales, Hotel or report flows; CRM-only users receive no client catalog. Creating a client from a prospect still requires Clients write permission.
- Report-only collaborators now receive only source records needed by local reports (purchases, adjustment notes, guides, restaurant orders, hotel stays/rooms and workshop orders), plus records from areas they separately have access to. Product costs remain available for reporting, while internal notes, private attachments, price floors, field templates, photo links and bank-account snapshots stay hidden unless the user has relevant operational access. Unrelated global bank and payment-method records are no longer exposed through `/api/state`.
- Collaborators without Inventory or Reports no longer receive product costs, warehouse cost maps, internal notes, custom attachments or minimum sale prices (including presentation floors); Purchases keeps only the current cost needed for purchase drafts, Sales/Cash omit historical and newly returned sale-line unit costs, and minimum-price rejection messages no longer reveal the threshold. Report access still includes its source records and cost data.

### Added
- Administration can preview and restore version 2 JSON backups up to 25 MB. Restore validates references, preserves local accounts/sessions, writes a private pre-restore recovery copy, and restores sale lot allocations.
- Gestión de Compras ahora tiene `/sys/gestiondecompras/historial`: bitácora administrativa transaccional de registros, ediciones de borrador, recepciones, aplicación de notas, abonos, archivo y restauración. Los eventos nuevos incluyen responsable, sucursal, almacén y detalle; el respaldo completo incluye esa bitácora. No se reconstruye historial anterior.
- Purchase supplier search now offers inline creation when no local supplier matches. It generates a unique 8-character code, validates RUC/DNI/CE locally, rejects duplicate active document identities server-side, saves through the supplier module, and selects the record for the purchase; SUNAT lookup remains disconnected.
- Cuentas por Cobrar now includes an administrator-only, paginated audit view for newly registered documents, initial payments, cancellations (including coordinated order/hotel/workshop cancellations), and installments. Entries save actor, scope, action, timestamp, and document in the same SQLite transaction; older actions are not backfilled.
- Cuentas por Cobrar now filters by issue-date range, customer, payment state, and document type; shows invoice/receipt/sales-note debt in separate PEN and USD totals, exports filtered rows to CSV, and opens a printable customer statement. Admin branch selection remains available.
- Purchase forms now allow editing supplier identity and contact details as a per-document snapshot; details and purchase books retain those values without changing the supplier master. Supplier selection remains required for payables grouping, and XML RUC matching checks both the selected supplier and captured document.
- Supplier management now matches the observed source list columns, date-descending default sort, sortable headers, search, and 10/25/50/100-row pagination. The form generates an 8-character uppercase alphanumeric code and the server rejects duplicate codes.
- The business intelligence panel now shows an explicit empty trend state, withholds the current-month estimate until there is local sales activity, and offers a permission-gated first-boleta link.
- Taller now supports branch-configured shared tablets with an assigned collaborator account, technician-specific 4–6 digit scrypt PINs, server-side verification for stage/budget changes, five-failure five-minute lockout, technician/session activity audit, and server-enforced payment/cancellation restrictions. Backups omit PIN hashes and lockout attempts.
- Workshop warranty reviews can now be resolved as accepted or rejected with a required rationale, timestamp, responsible user, and activity audit. Resolution requires the dedicated action permission and a technician PIN on shared tablets; the workshop report and XLSX include decision details and pending-review count.
- Workshop orders can now create, renew, and revoke private read-only tracking links with random bearer tokens. SQLite keeps only SHA-256 token hashes; app state, action responses, and backups omit the hash. The public page reveals only order number, status, and promised date.
- Taller now exposes the configured manual WhatsApp notice after an order changes stage. It opens a prefilled status message for a valid customer phone; staff still choose whether to send it.
- Local sales and purchase books now mirror the source's grouped electronic-book columns, filter by period, branch and document type, include local cancellations/adjustment notes, and export grouped XLSX sheets. Sales books add local registered/cancelled and currency filters; both books filter PEN/USD, and exports follow the visible selection. Workbooks include an "Alcance local" sheet with the selected filters and a non-fiscal-use notice. Sales rows include payment history. New sales snapshot client document type; new purchases snapshot supplier identity and branch code. Missing fiscal fields remain labeled "No guardado"; these books do not generate PLE/SIRE submissions.
- SIRE Sales/Purchases now have year/month selection and a three-step local preview flow. Ticket requests and proposal queries remain visibly unavailable without an authorized connector; the view never asks for SOL credentials or simulates a ticket.
- Caja Chica Premium now provides a local period report with branch/seller/currency filters, credit-payment history, adjustment notes, cash movement totals, payment methods, document mix, KPIs and A4/ticket browser printing. USD uses saved document FX snapshots and omits movements without a valid linked USD source; the digitalization KPI counts only recognized electronic methods against known cash/electronic payments. Formulas remain unverified against non-empty source data.
- Caja Chica Premium payment details now link each receipt and, when a payment retains its cash movement ID, the exact Caja row. Consolidated admin links preserve the source branch/warehouse, and users without Caja permission cannot open the movement.
- Consolidated Dashboard document links now carry each sale's branch and warehouse, so admins can open receipts from remote branches without relying on the currently loaded local sale list.
- Workshop appointment conversion now stores the target order warehouse; its link reopens the order in the original branch/warehouse, and the app applies linked contexts only for admins or collaborators assigned to both.
- Workshop order details now return to the originating appointment, opening the appointments list filtered to that appointment ID.
- Hotel and Workshop receipt links now carry the source sale branch/warehouse. Linked context navigation remains restricted to the user's assigned branch and warehouse.
- Sale and purchase payment history links to Caja now include source branch/warehouse along with the movement ID and date.
- Hotel and Workshop payment histories now route back to the exact Caja movement with its date, branch and warehouse context.
- POS Divisas now supports the source-observed F9 reset and F12 save shortcuts, with key hints visible on the controls and shortcuts disabled while a receipt is open or an operation is saving.
- CRM prospects marked Won can be converted atomically into local clients with a saved prospect-to-client link; the action requires write access to both CRM and Clients and cannot create a second client from the same prospect. The original CRM flow remains unverified because the source routes opened a subscription page.
- Daily sales drafts now retain the selected branch catalog product's code, name, price, and currency snapshot and display the current catalog price during selection; the local arithmetic preview still does not assign products to receipts or emit documents.
- Daily receipt summaries now show branch-scoped boletas for a selected date within the last seven days, separate locally cancelled documents, calculate active totals/IGV, and export a work CSV; this remains a local review and does not create a SUNAT summary.
- Products now support PEN/USD selling-price currency across catalog editing/import/export, direct sales, restaurant POS and public catalog/menu displays. Sale lines retain catalog-currency and exchange-rate snapshots while costs and inventory remain PEN; Workshop converts USD-priced inventory parts using the branch PEN/USD rate and snapshots native price/currency/rate per order line; Hotel converts USD-priced catalog services with its branch rate and snapshots them per stay. Hotel room-night rates remain PEN.
- Inventory now separates the observed "Más acciones" menu from stock operations and includes local Kardex/category/import/update/export links; template/archive remain local additions. The toolbar follows the source order and archived mode keeps a direct return action.
- The legacy `/sys/producto/listaproductos` inventory URL now opens the authenticated local inventory with a compatibility banner, permission-scoped quick links, source Register/Income/Exit/Transfer/Transformation/Import/Batch update controls, product/service and warehouse filters, stock/cost consolidation, 10/25/50/100/300 paging, a table-level Filter input, sortable column headers, filtered Excel export, and a 26-column chooser with observed defaults where every field can be toggled. Consolidated/other-warehouse rows are read-only; branch/all export scope semantics remain pending.
- The modern inventory list links to the legacy route, supports sortable Product/Stock/Purchase price/Price headers, arrow-key row navigation and Enter to open a product; its empty state now offers both product creation and Excel import.
- Direct POS, invoice, receipt, quote, and regular restaurant orders (including selected components in fixed-price combos) calculate ICBPER for flagged products at S/ 0.50 per whole base unit, exclude it from the IGV base, snapshot per-line units/rate/amount, and show it separately in local receipts and reports. Workshop now adds the same charge for flagged inventory-part lines, snapshots it on the order, includes it in the local delivery receipt outside the IGV base, and leaves historical orders without snapshots unchanged. Hotel service charges now calculate ICBPER for flagged services, require whole quantities, snapshot the units/rate/amount per stay and receipt, and leave historical stays without snapshots unchanged.
- Workshop reports and XLSX budget exports now show the order's ICBPER amount as a separate field alongside labor, parts, total, payments, and balance.
- Registered sales quotes can prefill a local invoice or receipt, retain an origin link in the receipt and detailed report, and convert only once while the sale is active. The server revalidates branch, warehouse, stock, and minimum price, and prevents cancelling a quote before its linked sale is cancelled.
- Sales, POS, and quotes now support PEN/USD per document with a saved exchange-rate snapshot. USD prices and payments convert to the PEN ledger; when a queried quote is retained, its date and source are saved for receipts and detailed reports. Cash payments record received amount/change while Caja records the net amount applied.
- Workshop setup now saves a branch series in `OSxx` format and starting order number alongside board columns; the server recovers a missing counter from saved orders and rejects resetting it after orders exist.
- Purchases now default the IGV rate from the selected branch, allow 18% or 10.5% per document, and save that rate with the purchase so later branch configuration changes do not rewrite historical tax calculations.
- Purchases now support PEN/USD supplier documents with manual or date-based external exchange-rate lookup, saved quote date/source, native-currency invoice and payment amounts, PEN-normalized inventory/cash/payables, and PEN/USD UBL imports; a provisional 3.75 rate must be edited or queried before saving, and product cost suggestions stay disabled until confirmation.
- Workshop orders can record optional intake odometer and hour-meter readings. Per-service warranties can set additional km/hour limits from handoff; delivery requires confirming the matching reading, and the server checks current readings when opening a warranty review.
- Product custom-field schemas can be saved as up to 50 reusable templates and applied before saving the active schema. Applying keeps field IDs so matching product values remain linked; source-provided industry presets remain unverified.
- Product custom fields can hold one private PDF/JPG/PNG/WebP attachment per product and field. Uploads verify the file signature and extension, enforce 8 MB per file and 25 MB per product, require Inventory access, and appear in backup exports without exposing file bytes through the normal product-state response. XLSX exports filenames; spreadsheet imports do not upload files.
- Active restaurant cartas now expose a public `/carta/{id}` page with selected active products, current branch currency pricing, shareable absolute link, QR preview, and PNG download. Deactivation/archive closes the public page; no public ordering or payment flow is added.
- Receipt design now supports one configuration per branch, document type, and paper (including credit/debit notes), with 11 templates, preview scenarios, font size, color, text pieces, four private custom images, selected bank snapshots, up to three selected wallet QR codes, and print-time paper choice when both sizes exist. Preview and local receipts use branch address/phone with global fallback. Sales, exchange confirmations, and local adjustment notes use the matching branch/type design. New sales and exchange receipts snapshot issuer name, tax ID, and branch-specific address/phone; adjustment notes inherit the linked sale identity.
- Payment methods now have source-aligned categories, immutable payment type, wallet holder/phone/description and private JPG/PNG QR uploads (500 KB cap), active/inactive state, one-active-credit validation, user-attributed audit filters, and live POS instructions. New sales require an active method; QR images are session-protected for sales/cash access, included in backups, and printed only when separately selected in a receipt design.
- Bank account administration now has bank/type/currency choices, immutable identity fields, 20-digit CCI validation, duplicate prevention, reversible archive, user-attributed change history, and receipt preview. New local invoices and boletas keep a private bank-account snapshot that remains unchanged when account settings later change.
- Caja Chica now has date, active-branch, seller, and currency filters; income/expense filters and optional totals; manual supplier and receipt snapshots; an XLSX/CSV movement export; a receipt-method sales summary; PEN/USD settlement sheets; and browser print-to-PDF.
- POS Divisas receipts now use the branch/document print design, including paper choice, templates, custom text and images, selected bank accounts and wallet QR codes; cash-only staff receive read-only access to that configuration.
- Purchase entry now searches saved suppliers by RUC or legal name; an exact RUC or unique exact name selects the supplier and fills its saved contact details. No external registry lookup is performed.
- Purchase lines can be imported from XLS/XLSX/CSV (up to 5 MB and 200 rows) through file, sheet selection, column-mapping, product association, and review steps, with exact or manual active-inventory matching, quantity/cost and document-specific batch validation, and downloadable templates; imports do not create products or persist a purchase before the user saves its draft.
- Purchases now read supported UBL 2.0/2.1 invoices, receipts, and supplier credit/debit notes locally from XML, match supplier RUC, reuse product association/review, and preserve imported tax type/rate per line; they do not verify signatures, CDR, SUNAT status, or submit XML.
- Purchase drafts can review and edit IGV affectation/rate per line; totals and historical detail use those line snapshots instead of the current product tax configuration.
- Received purchase imports now retain supplier item codes/names and suggest their prior product association on later imports for that supplier; manually corrected associations become the preferred mapping after receipt, while conflicting unconfirmed aliases are ignored.
- The purchase dashboard now separates CPE, purchase orders, and no-document records, filters by creator and document/registration date, and exports received product entries to XLSX without costs.
- Manual purchase drafts now accept global percentage/fixed discounts and other charges. The server recomputes the payable total, and purchase balances, initial cash outflows, detail receipts, purchase reports, and CSV exports use the saved adjustment snapshot. Tax-line allocation and inventory-cost distribution remain unverified against the source.
- Administrator Cuentas por Pagar now consolidates received purchases across every branch and warehouse, labels the source branch, and shows the branch/warehouse context before recording a payment there without changing the active branch. The admin-only API projects purchase fields needed for display/payment and omits raw UBL XML; collaborators remain scoped to assigned locations.
- Administrator Cuentas por Cobrar now filters a consolidated all-branch/all-warehouse view, shows branch and warehouse before opening payment history or recording an installment, and sends each payment to that sale's cash context. The API returns only list/history fields; collaborators remain scoped to their assigned state. The cross-branch view is a local extension pending comparison with the source.
- Added an architecture reference for the local request flow, SQLite data model, authorization, SSE updates, and extension boundaries.
- Module documentation now includes an operational integration map for inventory, sales, purchases, cash, restaurant, hotel, workshop, guides, exchange, CRM, the public catalog, and local reports.
- New purchase drafts retain the authenticated creator ID and name; detailed purchase reports expose the creator and label legacy records without that metadata.
- Restaurant menu import now accepts Excel/CSV lists with a row preview, category/code checks, and optional initial stock. One transaction creates products and adds them to the branch's existing carta, or creates a draft carta when none exists; image/PDF AI extraction remains provider-dependent.
- Restaurant tickets now support branch-specific kitchen layouts (Classic, Large, Framed, Compact), A4/80/58 mm paper, optional line prices, and a footer. Orders can also print an informational prebill with four layouts, 80/58 mm paper, optional unit prices, line totals, paid amount, and balance; printing does not create a sale or cash movement. Settings are validated by the server; network-printer automation remains external.
- Daily sales registration drafts now show a transparent equal-split simulation that honors the optional per-receipt cap, handles cent rounding, and summarizes large receipt counts without emitting documents.
- Inventory product forms now support a base minimum sale price with server-side checks for manual sales, alternate price tiers, and Excel/CSV import, update, template, and export flows.
- Workshop appointments now follow a per-branch enable switch, default off. The navigation hides the entry while disabled and the server rejects direct appointment mutations; older local agendas remain reachable until an explicit branch setting is saved.
- Workshop settings can assign active, same-branch collaborators with writable Workshop access as technicians. The server validates roster membership and uses linked account names in order and appointment assignment while preserving legacy manual names.
- Local administrator password recovery command prompts without echo, updates the scrypt hash in SQLite, and revokes existing sessions for that account.
- Workshop warranty can be enabled per branch; its day limit is snapshotted when an order is approved or enters repair and starts at delivery. Approved service lines can carry individual day limits and delivery-based expiry dates. A date-valid return can open a linked local warranty review order; it starts without charges, payments, or stock consumption, and the server rejects direct payment actions on review orders. Claim decisions, mileage, and horometer rules remain pending.
- Workshop orders in the initial Received stage can now save intake edits; it had been mistakenly treated as a closed stage by the shared workflow guard.
- Workshop reports identify warranty review orders and exclude their no-charge totals from ticket-average and labor/parts cost metrics; XLSX rows keep the original service name.
- Workshop can prepare a WhatsApp message link after a status change, using the equipment contact number and a branch setting; the user sends the message manually.
- Workshop cancellation now guides inspected returns from historical orders without saved lot allocations, requires confirmation that the parts were already deducted, and records quantities by existing lot.
- Hotel stay advances and later payments now retain separate numbered local receipt snapshots with issuer identity, which reception can preview and print without duplicating the full check-out sale.
- POS Divisas can retrieve selected-date USD buy/sell reference rates server-side through apis.net.pe with a 15-minute upstream cache; manual entry remains available and EUR remains manual.
- Restaurant shared-tablet PIN control is scoped by branch, stores scrypt hashes, locks repeated failures, verifies collaborator permissions server-side, and audits table-open plus order send/cancel/return actions; per-dish return remains pending.
- Hotel now has a branch-scoped floor plan with draggable room cards and reference markers; saved positions stay in SQLite, and references can be removed reversibly.
- Authenticated server-sent events now refresh authorized sessions immediately for local actions, account changes, guide attachments, logout, and automatic hotel deadline transitions; operational pages retain a polling fallback, while cross-process/instance delivery remains pending.
- Receipt, restaurant, hotel, and workshop settings now enforce a single active configuration and hide the duplicate-creation action while one is active.
- The product inventory now exposes archived products and restores them without losing per-warehouse stock, lots, or movement history; restoration has its own collaborator permission.
- Restoring an archived branch now also restores only the warehouses archived by that branch action, preserving prior warehouse status and leaving independently archived warehouses untouched.
- Per-branch warehouse records with per-warehouse stock, batches, costs, transfers, user assignments, and server-side scope checks. Legacy branch balances appear in the default warehouse without duplicate stock.
- Guide attachment list, upload, download, and delete now enforce the guide's branch and warehouse scope.
- Product presentations support their own code, unit, conversion factor, sale price, and minimum price; POS converts package quantities to base stock while preserving the sale unit on the receipt.
- Product catalog imports up to 200 new rows from XLSX/CSV with preview and one transaction for the whole batch.
- Product catalog exports XLSX and updates existing records by product code from XLSX/CSV, preserving blank cells and stock.
- Inventory transformations consume one product and produce another with lot-aware stock updates, weighted costs, and linked kardex entries in one transaction.
- Inventory movement reports separate receipts, issues, transfers, and transformations, with date ranges, cost summaries, search, and XLSX export.
- Inventory change history records product edits, imports, archive actions, manual adjustments, transfers, and transformations with user, warehouse, and date scope.
- Product catalog supports up to 30 typed custom fields, required values, searchable POS/catalog fields, receipt snapshots, and XLSX template/import/update/export columns.
- Product records support validated PNG/JPG/WebP photos up to 256 KB, stored in the local backup and served to the POS and public catalogs without adding image bytes to the main app-state response.
- Client and hotel guest records support up to 30 typed custom fields, with required validation, client profile editing, booking capture, and check-in summary.
- Hotel stays now collect and validate guest document type/number and nationality; birth date, sex, residence, email, and phone flow from or back to the client profile.
- Hotel stays offer quick picks and search for active catalog services with saved price snapshots; charges are included in checkout receipts, linked to the guest record, and do not reduce inventory. Active stays prevent archiving a referenced service.
- Hotel settings can optionally extend occupied stays after a configured local time, add missed nights to the balance, and move the checkout date without creating automatic payments.
- Hotel reception marks occupied rooms overdue in red after the configured checkout time and grace period; this warning never releases a room or charges the guest.
- Hotel payment history now retains each linked cash movement ID through checkout receipts.
- Hotel reports now summarize occupancy, sold nights, payments, receipts by room type, and guest records with local XLSX export.
- Restaurant reports now provide date-filtered sales pulse and menu rankings from locally linked order receipts, with XLSX export.
- Workshop reports now include date presets, local payment and delivery metrics, technician and budget views, order filters, and XLSX export; warranty counts represent active coverage rather than claim history.
- Top client, collaborator, and product reports now filter local sales by period, seller, branch, receipt type, and local status; rankings add client/product search, Top N controls, product cost/profit availability, and XLSX export.
- Ranking report headings and sidebar labels now follow the separately observed Facturalaya names.
- Workshop delivery issues and links a local sales note with the existing payment history, without duplicating cash income or inventory deductions; linked notes cannot be cancelled directly from Sales.
- Restaurant orders and closed hotel stays can be cancelled from their owning module; linked receipts, allocated stock, and recorded cash refunds are reversed in one local transaction. Delivered workshop orders can now be cancelled from Taller with a required reason and linked cash refund; new orders retain consumed lot allocations so inspected physical returns can be restored to their original lots, while older orders without snapshots require a manual stock adjustment.
- Added a separate local carrier-guide workflow at the observed classic and advanced routes, with sender/recipient details, route, freight, conditions, MTC fields, references, goods, and up to three vehicles/drivers. It remains a local draft/prepared record without SUNAT emission.
- Added a local draft capture for quick daily sales: date, declared total, optional per-receipt cap, time window, and up to 30 active products. Reviewing parameters does not generate receipts; the source algorithm and confirmation remain pending because the observed account had no catalog products.
- Daily-sales plans now have active and archived views, reversible archive/restore actions, and read-only snapshots for archived or reviewed records.
- Virtual menus now expose archived records and restore them; restoring a previously active menu is blocked while another menu is active.
- Workshop history now archives closed orders reversibly and restores them to their prior state without changing linked payments or inventory. The board now renders each branch’s configured column names, order, colors, active states, and duplicate system stages; orders can be dragged to the next allowed stage or moved between columns sharing the same stage, while orders whose stage has no active column remain visible in a recovery section. Added clickable open, overdue, due today, awaiting approval, and delivered today counters plus soonest/latest promised-date sorting. Empty board columns offer a selector of orders that can legally move there.
- Hotel reception now archives closed or cancelled stays reversibly; restoring any open state checks for overlapping bookings before it is reopened.
- Tables, rooms, and workshop equipment now have archived views and restore actions; server blocks archiving tables with open orders.
- Documented the daily-sales draft flow, local validation rules, branch scope, and review lock without describing unverified source behavior.
- Added API route/access/effect and screen-to-component maps to `docs/ARQUITECTURA.md` for easier maintenance and architecture review.
- Cash movement tables and CSV exports now show the source module and link to its local record when the current user can access it.
- Full admin JSON snapshot export with all branches, warehouses, module records, audit history, counters, and guide attachments; credential hashes and sessions are excluded.
- Action-level write restrictions for local collaborators, enforced by the server and recorded in the user access audit log.
- Cascading UBIGEO selection and validated district codes for client records.
- POS receipts now include a selected client's saved district in the local address snapshot.

## [0.6.2] - 2026-11-25

### Security
- Update Next.js to 16.4.6 and React to 19.3.1, along with the other dependencies, clearing every open `npm audit` and Dependabot advisory, including remote code execution in `next/og`.

### Added
- Administration can preview and restore version 2 JSON backups up to 25 MB. Restore validates references, preserves local accounts/sessions, writes a private pre-restore recovery copy, and restores sale lot allocations.
- The README's Star History chart now refreshes daily, in light and dark versions.
- Monthly grouped Dependabot updates for npm packages and GitHub Actions.

### Fixed
- The Docker app container now reports healthy. Its healthcheck used `wget`, which the slim Node image doesn't include.
- The README token badge is counted in CI, so it reflects the current default branch instead of a stale hosted count.

### Removed
- An unused Copilot setup file left over from the earlier multi-platform support.

## [0.6.1] - 2026-10-05

### Changed
- Generalize cloning guidance: treat each observation as a sample of a rule found by varying width, height, input, and state; use the source's actual files; and build shared components from every observed state.

## [0.6.0] - 2026-10-05

### Changed
- Simplify the shared website-cloning workflow, improve responsive and motion guidance, and align the project documentation.

## [0.5.1] - 2026-09-26

### Changed
- Recommend Claude Code with Opus 5.5 in the README
- Refreshed the static Star History chart through September 2026
- Removed a redundant note about editing the canonical skill from the README

### Security
- Update Next.js and eslint-config-next to 16.3.5 with exact version pins, and refresh vulnerable transitive dependencies. Thanks to @atahan150 for the report in [#117](https://github.com/JCodesMore/ai-website-cloner-template/issues/117) and proposed fix in [#118](https://github.com/JCodesMore/ai-website-cloner-template/pull/118).

## [0.5.0] - 2026-09-17

### Added
- Administration can preview and restore version 2 JSON backups up to 25 MB. Restore validates references, preserves local accounts/sessions, writes a private pre-restore recovery copy, and restores sale lot allocations.
- Repository ranking badges in the README

### Changed
- Simplified Quick Start with a copyable agent setup prompt, a template button, and one cloning command example
- Consolidated Claude Code, Codex, Cursor, and OpenCode support around one canonical Agent Skill in `.agents/skills/clone-website/`
- Reduced the Claude Code integration to a thin command bridge that forwards arguments to the canonical skill without creating a duplicate skill in other agents
- Moved the website inspection guide into the canonical skill's on-demand references

### Removed
- Expired sponsor integrations
- Japanese and Simplified Chinese READMEs; the English README is the single maintained entry point
- Redundant workflow diagrams from the READMEs
- Generated skill and instruction copies for unsupported or redundant agent platforms
- The agent-rule and skill synchronization scripts and their generated-file CI gate

## [0.4.0] - 2026-08-10

### Added
- Administration can preview and restore version 2 JSON backups up to 25 MB. Restore validates references, preserves local accounts/sessions, writes a private pre-restore recovery copy, and restores sale lot allocations.
- Docker workflows for local development and multi-stage production builds
- Kiro support through a generated workspace `/clone-website` skill
- Complete generated workspace skills for Cline and Roo Code, including a Roo slash-command bridge
- Simplified Chinese and Japanese READMEs with the same onboarding and workflow guidance as the English documentation
- Contributor and security policies, including a private vulnerability-reporting path
- CI enforcement that generated agent rules and skills remain synchronized with their source files
- Compact pipeline diagrams and a static Star History chart in every README

### Changed
- Raised the project Node.js baseline to 24 across local development, CI, Docker, and contributor-facing documentation
- Refreshed Next.js to 16.3, React to 19.2.4, and related dependencies
- Updated `/clone-website` so later runs preserve existing pages and isolate routes, research, components, assets, and downloaders for each target
- Improved multi-origin and query/fragment planning with collision-resistant output namespaces and explicit route verification
- Redesigned README onboarding around the template workflow, Opus 5 recommendation, supported platforms, and community links
- Hardened the rule and skill generators for current platform schemas and deterministic output

### Fixed
- Gemini CLI command validation by adding the required name and flattening the prompt schema
- Cline and Roo Code invocation, frontmatter, and argument handling
- Next.js documentation resolution in generated agent rules
- Vulnerable framework dependencies and generated-file consistency checks

### Removed
- Aider from the officially supported-platform list because its current capabilities cannot run the complete browser and subagent workflow reliably; `.aider.conf.yml` remains available for loading general project context

### Security
- Documented responsible vulnerability disclosure through GitHub private vulnerability reporting
- Updated vulnerable dependencies to patched releases

## [0.3.1] - 2026-03-29

### Fixed
- `sync-agent-rules.sh` failing to resolve `@file` imports on Windows due to CRLF line endings — platform instruction files now correctly inline the Inspection Guide content

## [0.3.0] - 2026-03-29

### Added
- Administration can preview and restore version 2 JSON backups up to 25 MB. Restore validates references, preserves local accounts/sessions, writes a private pre-restore recovery copy, and restores sale lot allocations.
- Multi-URL support for `/clone-website` — clone multiple sites in a single command with parallel processing and isolated output
- CI quality gates via GitHub Actions — automated lint, typecheck, and build on every push and PR
- `npm run typecheck` and `npm run check` scripts for local quality validation
- `.gitattributes` for cross-platform line ending normalization
- `.nvmrc` to pin Node.js 20 for contributor consistency

### Changed
- Streamlined PR template — removed redundant checklist items and screenshots section
- Improved project description and README — clearer use cases, limitations, and modern wording
- Refined documentation and agent rules across all platforms for clarity and consistency
- Fixed CRLF handling in `sync-skills.mjs` for reliable Windows operation

### Removed
- Outdated use case from README documentation

## [0.2.0] - 2026-03-28

### Added
- Administration can preview and restore version 2 JSON backups up to 25 MB. Restore validates references, preserves local accounts/sessions, writes a private pre-restore recovery copy, and restores sale lot allocations.
- Multi-platform AI agent support: Claude Code, Codex CLI, OpenCode, GitHub Copilot, Cursor, Windsurf, Gemini CLI, Cline/Roo Code, Continue, Amazon Q, Augment Code, Aider
- Platform-specific instruction files and `/clone-website` skill for each supported agent
- `scripts/sync-agent-rules.sh` to regenerate platform instruction files from AGENTS.md
- `scripts/sync-skills.mjs` to regenerate `/clone-website` skill across all platforms
- GEMINI.md for Gemini CLI configuration
- Supported Platforms table in README
- "Updating for Other Platforms" documentation section in README

### Changed
- README now describes the project as multi-agent (Claude Code recommended, not required)
- AGENTS.md updated with sync script reminders

## [0.1.1] - 2026-03-28

### Added
- Administration can preview and restore version 2 JSON backups up to 25 MB. Restore validates references, preserves local accounts/sessions, writes a private pre-restore recovery copy, and restores sale lot allocations.
- Bug report and feature request issue templates
- Pull request template with checklist
- CHANGELOG.md following Keep a Changelog format
- Package.json metadata (description, repository, homepage, keywords, engines)

### Fixed
- LICENSE copyright holder now attributed to JCodesMore

## [0.1.0] - 2026-03-28

### Added
- Administration can preview and restore version 2 JSON backups up to 25 MB. Restore validates references, preserves local accounts/sessions, writes a private pre-restore recovery copy, and restores sale lot allocations.
- Initial template scaffold for website reverse-engineering with Claude Code
- `/clone-website` skill for full-site cloning pipeline
- `/build-from-spec` and `/customize` skills
- Parallel builder agents with git worktree isolation
- Chrome MCP integration for design token extraction
- Comprehensive inspection guide and project structure documentation
- Next.js 16 + shadcn/ui + Tailwind CSS v4 base scaffold
- MIT license
- README with badges, demo section, quick start, and star history

[Unreleased]: https://github.com/JCodesMore/ai-website-cloner-template/compare/v0.6.2...HEAD
[0.6.2]: https://github.com/JCodesMore/ai-website-cloner-template/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/JCodesMore/ai-website-cloner-template/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/JCodesMore/ai-website-cloner-template/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/JCodesMore/ai-website-cloner-template/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/JCodesMore/ai-website-cloner-template/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/JCodesMore/ai-website-cloner-template/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/JCodesMore/ai-website-cloner-template/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/JCodesMore/ai-website-cloner-template/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/JCodesMore/ai-website-cloner-template/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/JCodesMore/ai-website-cloner-template/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/JCodesMore/ai-website-cloner-template/releases/tag/v0.1.0
