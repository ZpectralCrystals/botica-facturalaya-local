import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppError, closeDatabase, db, executeAction, exportSnapshot, inspectRestoreSnapshot, readInventoryAudit, readPurchaseAuditRows, readSalesAuditRows, readState, restoreSnapshot } from "../src/lib/server/store";
import { getSession, login, logout, sessionCookie, sessionForToken, setupAccount } from "../src/lib/server/auth";
import { body, sameOrigin } from "../src/lib/server/http";
import { canAccess, canPerformAction, routeAccess, stateForUser } from "../src/lib/access-control";
import type { ProductInput, SaleInput, SessionUser } from "../src/lib/domain";
import { purchaseOpenBalance, purchasePaymentMaxAmount } from "../src/lib/domain";
import { limaBusinessDate } from "../src/lib/business-date";

const directory = mkdtempSync(join(tmpdir(), "botica-backend-test-"));
let caseNumber = 0;
beforeEach(() => { closeDatabase(); process.env.BOTICA_DB_PATH = join(directory, `${++caseNumber}.sqlite`); });
after(() => { closeDatabase(); delete process.env.BOTICA_DB_PATH; rmSync(directory, { recursive: true, force: true }); });
const productInput = (overrides: Partial<ProductInput> = {}): ProductInput => ({ code: "P001", name: "Producto de prueba", unit: "Unidades", brand: "", categoryId: null, price: 11.8, cost: 5, stock: 10, minStock: 2, taxType: "10", notes: "", managesBatches: false, ...overrides });
function addProduct(overrides: Partial<ProductInput> = {}) { return executeAction({ type: "saveProduct", product: productInput(overrides) }).state.products[0]; }
function moduleAction(module: string, operation: string, data: Record<string, unknown> = {}, id?: number, extra: Record<string, unknown> = {}) {
  const state = readState();
  return executeAction({ type: "module", module, operation, ...(id === undefined ? {} : { id }), branchId: state.activeBranchId, warehouseId: state.activeWarehouseId, actorId: 1, actorName: "Prueba", data, ...extra });
}
function limaDate(offsetDays = 0) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());
  return new Date(Date.parse(`${today}T12:00:00-05:00`) + offsetDays * 86_400_000).toISOString().slice(0, 10);
}
const saleInput = (productId: number, overrides: Partial<SaleInput> = {}): SaleInput => ({ type: "77", clientId: null, clientName: "Consumidor final", clientDocument: "", clientAddress: "", items: [{ productId, quantity: 2, price: 11.8 }], discountPercent: 0, paymentMethod: "Efectivo", paid: 23.6, notes: "", dueDate: "", ...overrides });

test("sale persists, uses integer cents, updates stock and kardex, cancellation restores once", () => {
  const product = addProduct();
  const { sale, state } = executeAction({ type: "createSale", sale: saleInput(product.id) });
  assert.equal(sale!.subtotal, 20);
  assert.equal(sale!.tax, 3.6);
  assert.equal(sale!.total, 23.6);
  assert.equal(sale!.number, "NV01-00000001");
  assert.equal(state.products[0].stock, 8);
  assert.equal(state.movements[0].balance, 8);
  closeDatabase();
  assert.equal(readState().sales[0].total, 23.6);
  const cancelled = executeAction({ type: "cancelSale", id: sale!.id }).state;
  assert.equal(cancelled.products[0].stock, 10);
  assert.equal(cancelled.sales[0].status, "cancelled");
  assert.throws(() => executeAction({ type: "cancelSale", id: sale!.id }), AppError);
  assert.equal(readState().products[0].stock, 10);
});

test("multi-line failure rolls back all stock, movement and sequence changes", () => {
  const first = addProduct();
  const second = addProduct({ code: "P002", stock: 1 });
  const input = saleInput(first.id, { paid: 0, dueDate: "2030-01-01", items: [{ productId: first.id, price: 11.8, quantity: 2 }, { productId: second.id, price: 11.8, quantity: 2 }] });
  assert.throws(() => executeAction({ type: "createSale", sale: input }), /Stock insuficiente/);
  const state = readState();
  assert.equal(state.sales.length, 0);
  assert.equal(state.movements.length, 2);
  assert.equal(state.products.find(product => product.id === first.id)!.stock, 10);
  const next = executeAction({ type: "createSale", sale: saleInput(first.id) }).sale!;
  assert.equal(next.number, "NV01-00000001");
});

test("lots use FEFO, reject expired stock and cancellation restores exact batches", () => {
  const product = addProduct({ managesBatches: true, stock: 3, batchCode: "LATE", expiresAt: "2099-12-31" });
  executeAction({ type: "stockMovement", productId: product.id, kind: "in", quantity: 4, reason: "Compra", batchCode: "EARLY", expiresAt: "2098-01-01" });
  executeAction({ type: "stockMovement", productId: product.id, kind: "in", quantity: 10, reason: "Ajuste", batchCode: "EXPIRED", expiresAt: "2000-01-01" });
  const sale = executeAction({ type: "createSale", sale: saleInput(product.id, { items: [{ productId: product.id, quantity: 5, price: 11.8 }], paid: 59 }) }).sale!;
  const batches = readState().products[0].batches;
  assert.equal(batches.find(batch => batch.code === "EARLY")!.stock, 0);
  assert.equal(batches.find(batch => batch.code === "LATE")!.stock, 2);
  assert.equal(batches.find(batch => batch.code === "EXPIRED")!.stock, 10);
  assert.throws(() => executeAction({ type: "createSale", sale: saleInput(product.id, { items: [{ productId: product.id, quantity: 3, price: 11.8 }], paid: 35.4 }) }), /vigente suficiente/);
  executeAction({ type: "cancelSale", id: sale.id });
  const restored = readState().products[0];
  assert.equal(restored.stock, 17);
  assert.equal(restored.batches.find(batch => batch.code === "EARLY")!.stock, 4);
  assert.equal(restored.batches.find(batch => batch.code === "LATE")!.stock, 3);
});

test("sales and stock remain isolated by warehouse", () => {
  const product = addProduct({ stock: 10 });
  const primaryWarehouseId = readState().activeWarehouseId;
  const secondary = moduleAction("warehouses", "save", { name: "Almacén secundario", code: "SEC" }).record!;
  const secondaryWarehouseId = String(secondary.id);
  executeAction({ type: "stockMovement", productId: product.id, kind: "in", quantity: 4, reason: "Apertura de prueba", branchId: "main", warehouseId: secondaryWarehouseId });
  assert.equal(readState("main", primaryWarehouseId).products[0].stock, 10);
  assert.equal(readState("main", secondaryWarehouseId).products[0].stock, 4);

  executeAction({ type: "createSale", sale: saleInput(product.id), branchId: "main", warehouseId: secondaryWarehouseId });
  assert.equal(readState("main", primaryWarehouseId).products[0].stock, 10);
  assert.equal(readState("main", secondaryWarehouseId).products[0].stock, 2);
  assert.equal(readState("main", secondaryWarehouseId).movements.some(movement => movement.warehouseId === secondaryWarehouseId), true);
});

test("inventory transfers preserve lots and cost; transformations value output and roll back on failure", () => {
  const lotProduct = addProduct({ code: "LOTTR", name: "Producto por lote", cost: 5, stock: 3, managesBatches: true, batchCode: "LOTE-TR", expiresAt: "2099-12-31" });
  const primaryWarehouseId = readState().activeWarehouseId;
  const secondary = moduleAction("warehouses", "save", { name: "Almacén traslado", code: "TRF" }).record!;
  const secondaryWarehouseId = String(secondary.id);
  executeAction({ type: "transferStock", productId: lotProduct.id, quantity: 2, batchCode: "LOTE-TR", destinationWarehouseId: secondaryWarehouseId, warehouseId: primaryWarehouseId });

  const sourceInventory = readState("main", primaryWarehouseId).products.find(product => product.id === lotProduct.id)!;
  const destinationInventory = readState("main", secondaryWarehouseId).products.find(product => product.id === lotProduct.id)!;
  assert.equal(sourceInventory.stock, 1);
  assert.equal(sourceInventory.batches.find(batch => batch.code === "LOTE-TR")!.stock, 1);
  assert.equal(destinationInventory.stock, 2);
  assert.equal(destinationInventory.batches.find(batch => batch.code === "LOTE-TR")!.stock, 2);
  assert.equal(destinationInventory.cost, 5);
  const sourceTransfer = readState("main", primaryWarehouseId).movements.find(movement => movement.productId === lotProduct.id && movement.kind === "out")!;
  const destinationTransfer = readState("main", secondaryWarehouseId).movements.find(movement => movement.productId === lotProduct.id && movement.kind === "in")!;
  assert.ok(sourceTransfer.transferId);
  assert.equal(destinationTransfer.transferId, sourceTransfer.transferId);
  assert.equal(sourceTransfer.counterpartWarehouseId, secondaryWarehouseId);
  assert.equal(destinationTransfer.counterpartWarehouseId, primaryWarehouseId);

  assert.throws(() => executeAction({ type: "transferStock", productId: lotProduct.id, quantity: 2, destinationWarehouseId: secondaryWarehouseId, warehouseId: primaryWarehouseId }), /Stock insuficiente/);
  assert.equal(readState("main", primaryWarehouseId).products.find(product => product.id === lotProduct.id)!.stock, 1);
  assert.equal(readState("main", secondaryWarehouseId).products.find(product => product.id === lotProduct.id)!.stock, 2);
  assert.equal(readState("main", primaryWarehouseId).movements.filter(movement => movement.productId === lotProduct.id).length, 2);
  assert.equal(readState("main", secondaryWarehouseId).movements.filter(movement => movement.productId === lotProduct.id).length, 1);

  const raw = addProduct({ code: "RAW001", name: "Materia prima", stock: 10, cost: 5 });
  const finished = addProduct({ code: "FIN001", name: "Producto terminado", stock: 5, cost: 8 });
  executeAction({ type: "transformStock", sourceProductId: raw.id, destinationProductId: finished.id, sourceQuantity: 2, destinationQuantity: 2, reason: "Producción de prueba" });
  const transformed = readState();
  assert.equal(transformed.products.find(product => product.id === raw.id)!.stock, 8);
  assert.equal(transformed.products.find(product => product.id === finished.id)!.stock, 7);
  assert.equal(transformed.products.find(product => product.id === finished.id)!.cost, 7.1429);
  const sourceTransform = transformed.movements.find(movement => movement.productId === raw.id && movement.kind === "out")!;
  const destinationTransform = transformed.movements.find(movement => movement.productId === finished.id && movement.kind === "in")!;
  assert.ok(sourceTransform.transformationId);
  assert.equal(destinationTransform.transformationId, sourceTransform.transformationId);
  assert.equal(sourceTransform.counterpartProductId, finished.id);
  assert.equal(destinationTransform.counterpartProductId, raw.id);
  assert.equal(destinationTransform.unitCost, 5);

  assert.throws(() => executeAction({ type: "transformStock", sourceProductId: raw.id, destinationProductId: finished.id, sourceQuantity: 100, destinationQuantity: 1, reason: "Producción imposible" }), /Stock insuficiente/);
  const afterFailure = readState();
  assert.equal(afterFailure.products.find(product => product.id === raw.id)!.stock, 8);
  assert.equal(afterFailure.products.find(product => product.id === finished.id)!.stock, 7);
  assert.equal(afterFailure.movements.filter(movement => movement.transformationId).length, 2);
});

test("quotes never reduce stock or accept payments", () => {
  const product = addProduct({ stock: 0 });
  const quote = executeAction({ type: "createSale", sale: saleInput(product.id, { type: "88", paid: 0 }) });
  assert.equal(quote.state.products[0].stock, 0);
  assert.equal(quote.state.movements.length, 0);
  assert.equal(quote.sale!.number, "C001-00000001");
  assert.throws(() => executeAction({ type: "recordPayment", id: quote.sale!.id, amount: 1, method: "Efectivo" }), /no admite pagos/);
});

test("quote converts once to a linked receipt and cancellation restores eligibility", () => {
  const product = addProduct();
  const quote = executeAction({ type: "createSale", sale: saleInput(product.id, { type: "88", paid: 0 }) }).sale!;
  const convert = () => executeAction({ type: "createSale", sale: { ...saleInput(product.id, { type: "03" }), quoteId: quote.id } }).sale!;
  const receipt = convert();
  assert.equal(receipt.quoteId, quote.id);
  assert.equal(readState().products[0].stock, 8);
  assert.throws(() => convert(), /ya está vinculada/);

  executeAction({ type: "cancelSale", id: receipt.id });
  assert.equal(readState().products[0].stock, 10);
  assert.equal(convert().quoteId, quote.id);
});

test("local receipt summary drafts include only selected current-day receipts", () => {
  const product = addProduct();
  const sale = executeAction({ type: "createSale", sale: saleInput(product.id, { type: "03" }) }).sale!;
  const saleData = JSON.parse(String(db().prepare("SELECT data FROM sales WHERE id=?").get(sale.id)!.data)) as typeof sale;
  saleData.date = new Date(`${limaDate()}T20:00:00-05:00`).toISOString();
  db().prepare("UPDATE sales SET data=? WHERE id=?").run(JSON.stringify(saleData), sale.id);
  const summary = moduleAction("summaries", "createLocalSummary", { date: limaDate(), saleIds: [sale.id] }).record!;
  assert.equal(summary.status, "draft");
  assert.equal(summary.data.documentCount, 1);
  assert.equal(summary.data.total, sale.total);
  assert.equal((summary.data.saleIds as number[])[0], sale.id);
  assert.equal(readState().records.filter(record => record.module === "summaries").length, 1);
});

test("sales use the configured branch tax rate and preserve its receipt snapshot", () => {
  const product = addProduct({ unit: "Servicio", stock: 0 });
  for (const rate of [18, 10.5]) {
    const branch = moduleAction("branches", "save", { name: `Sucursal ${rate}`, code: `S${rate}`.replace(".", ""), address: "Dirección de prueba", taxRate: String(rate), amazonTaxGlosa: "No" }).record!;
    const branchId = String(branch.id);
    const warehouseId = readState(branchId).activeWarehouseId;
    const price = 100 + rate;
    const sale = executeAction({ type: "createSale", branchId, warehouseId, sale: saleInput(product.id, { items: [{ productId: product.id, quantity: 1, price }], paid: price }) }).sale!;
    assert.equal(sale.taxRate, rate);
    assert.equal(sale.subtotal, 100);
    assert.equal(sale.tax, rate);
    assert.equal(sale.total, price);
    assert.equal(sale.branchId, branchId);
    assert.equal(readState(branchId, warehouseId).records.find(record => record.module === "cash")?.data.amount, price);

    moduleAction("branches", "save", { taxRate: rate === 18 ? "10.5" : "18" }, branch.id);
    const savedSale = readState(branchId, warehouseId).sales.find(item => item.id === sale.id)!;
    assert.equal(savedSale.taxRate, rate);
    assert.equal(savedSale.tax, rate);
  }
});

test("local receipt summaries isolate branch and warehouse data for report collaborators", () => {
  const product = addProduct({ unit: "Servicio", stock: 0 });
  const mainWarehouseId = readState().activeWarehouseId;
  const secondWarehouse = moduleAction("warehouses", "save", { name: "Segundo almacén", code: "SEGUNDO" }).record!;
  const secondBranch = moduleAction("branches", "save", { name: "Otra sucursal", code: "OTRA", address: "Dirección de prueba", taxRate: "18", amazonTaxGlosa: "No" }).record!;
  const secondBranchId = String(secondBranch.id);
  const secondBranchWarehouseId = readState(secondBranchId).activeWarehouseId;
  const createSummary = (branchId: string, warehouseId: string) => {
    const sale = executeAction({ type: "createSale", branchId, warehouseId, sale: saleInput(product.id, { type: "03" }) }).sale!;
    return executeAction({
      type: "module", module: "summaries", operation: "createLocalSummary", branchId, warehouseId,
      actorId: 1, actorName: "Prueba", data: { date: limaDate(), saleIds: [sale.id] },
    }).record!;
  };
  const mainSummary = createSummary("main", mainWarehouseId);
  const secondWarehouseSummary = createSummary("main", String(secondWarehouse.id));
  const secondBranchSummary = createSummary(secondBranchId, secondBranchWarehouseId);
  const scopes = [
    { branchId: "main", warehouseId: mainWarehouseId, summaryId: mainSummary.id },
    { branchId: "main", warehouseId: String(secondWarehouse.id), summaryId: secondWarehouseSummary.id },
    { branchId: secondBranchId, warehouseId: secondBranchWarehouseId, summaryId: secondBranchSummary.id },
  ];
  for (const scope of scopes) {
    const state = readState(scope.branchId, scope.warehouseId);
    assert.deepEqual(state.records.filter(record => record.module === "summaries").map(record => record.id), [scope.summaryId]);
    const user: SessionUser = {
      id: 2, name: "Reportes", email: "reports@example.test", role: "collaborator", permissions: ["reports"],
      readOnlyPermissions: [], blockedActions: [], branchId: scope.branchId, warehouseIds: [scope.warehouseId],
    };
    const visible = stateForUser(state, user);
    assert.deepEqual(visible.records.filter(record => record.module === "summaries").map(record => record.id), [scope.summaryId]);
  }

  // Historical summaries without a warehouse remain in their branch's default warehouse.
  const legacyData = { ...mainSummary.data };
  delete legacyData.warehouseId;
  db().prepare("UPDATE module_records SET data=? WHERE id=?").run(JSON.stringify(legacyData), mainSummary.id);
  assert.deepEqual(readState("main", mainWarehouseId).records.filter(record => record.module === "summaries").map(record => record.id), [mainSummary.id]);
  assert.deepEqual(readState("main", String(secondWarehouse.id)).records.filter(record => record.module === "summaries").map(record => record.id), [secondWarehouseSummary.id]);
});

test("Lima business dates preserve date-only values and classify UTC timestamps locally", () => {
  assert.equal(limaBusinessDate("2026-12-12"), "2026-12-12");
  assert.equal(limaBusinessDate("2026-12-13T01:00:00.000Z"), "2026-12-12");
  assert.equal(limaBusinessDate("2026-12-12T04:59:59.000Z"), "2026-12-11");
});

test("discount, mixed tax types and fractional quantities reconcile in cents", () => {
  const first = addProduct({ price: 0.1 });
  const second = addProduct({ code: "P002", price: 3.33, taxType: "20" });
  const third = addProduct({ code: "P003", price: 1.11, taxType: "30" });
  const { sale } = executeAction({ type: "createSale", sale: saleInput(first.id, { items: [{ productId: first.id, quantity: 3, price: 0.1 }, { productId: second.id, quantity: 0.5, price: 3.33 }, { productId: third.id, quantity: 2, price: 1.11 }], discountPercent: 10, paid: 0, dueDate: "2030-01-01" }) });
  assert.equal(Math.round((sale!.subtotal + sale!.tax) * 100), Math.round(sale!.total * 100));
  assert.equal(sale!.items[1].tax, 0);
  assert.equal(sale!.items[2].tax, 0);
  assert.equal(readState().products.find(product => product.id === second.id)!.stock, 9.5);
});

test("payments enforce balances; invalid payloads do not mutate state", () => {
  const product = addProduct();
  const sale = executeAction({ type: "createSale", sale: saleInput(product.id, { paid: 0, paymentMethod: "Crédito", dueDate: "2030-01-01" }) }).sale!;
  executeAction({ type: "recordPayment", id: sale.id, amount: 10, method: "Efectivo" });
  assert.throws(() => executeAction({ type: "recordPayment", id: sale.id, amount: 14, method: "Efectivo" }), /superar el saldo/);
  assert.equal(readState().sales[0].paid, 10);
  executeAction({ type: "recordPayment", id: sale.id, amount: 13.6, method: "Transferencia" });
  assert.equal(readState().sales[0].paid, 23.6);
  assert.throws(() => executeAction({ type: "stockMovement", productId: product.id, kind: "out", quantity: -2, reason: "bad" }), AppError);
  assert.throws(() => executeAction({ type: "saveProduct", product: productInput({ id: product.id, stock: 20 }) }), /mediante Ingreso/);
  assert.throws(() => executeAction({ type: "createSale", sale: saleInput(product.id, { discountPercent: Number.NaN }) }), AppError);
  assert.throws(() => executeAction({ type: "createSale", sale: saleInput(product.id, { paid: 0 }) }), /vencimiento/);
  assert.equal(readState().products[0].stock, 8);
});

test("exchange buys and sells reconcile warehouse stock, weighted cost, cash, change and insufficient balances", () => {
  const usd = addProduct({ code: "USD001", name: "Dólares de prueba", unit: "Dólares", stock: 0, cost: 0 });
  const eur = addProduct({ code: "EUR001", name: "Euros de prueba", unit: "Euros", stock: 0, cost: 0 });
  executeAction({ type: "saveExchangeProducts", branchId: "main", mappings: { USD: usd.id, EUR: eur.id } });
  const warehouseId = readState().activeWarehouseId;
  assert.throws(() => executeAction({ type: "stockMovement", productId: usd.id, kind: "in", quantity: 1, reason: "Movimiento manual" }), /solo se modifica desde POS Divisas/);
  assert.throws(() => executeAction({ type: "createSale", sale: saleInput(usd.id) }), /solo se operan desde POS Divisas/);

  const purchase = moduleAction("exchange", "save", {
    date: limaDate(), kind: "Compra", currency: "USD", amount: 100, rate: 3.5,
    clientName: "Cliente de prueba", document: "", paymentMethod: "Efectivo",
    receiptType: "Nota de venta", series: "N001", receivedPen: 350,
  }).record!;
  assert.equal(purchase.status, "active");
  assert.equal(purchase.data.averageCost, 3.5);
  assert.equal(purchase.data.profit, 0);
  assert.equal(readState("main", warehouseId).products.find(product => product.id === usd.id)!.stock, 100);
  assert.equal(readState("main", warehouseId).products.find(product => product.id === usd.id)!.cost, 3.5);

  const sale = moduleAction("exchange", "save", {
    date: limaDate(), kind: "Venta", currency: "USD", amount: 40, rate: 3.7,
    clientName: "Cliente de prueba", document: "", paymentMethod: "Transferencia",
    receiptType: "Nota de venta", series: "N001", receivedPen: 150,
  }).record!;
  assert.equal(sale.data.averageCost, 3.5);
  assert.equal(sale.data.profit, 8);
  assert.equal(sale.data.changePen, 2);
  assert.equal(readState("main", warehouseId).products.find(product => product.id === usd.id)!.stock, 60);
  assert.equal(readState("main", warehouseId).products.find(product => product.id === usd.id)!.cost, 3.5);

  const currencyMovements = readState("main", warehouseId).movements.filter(movement => movement.productId === usd.id);
  assert.equal(currencyMovements.length, 2);
  assert.deepEqual(currencyMovements.find(movement => movement.kind === "in") && [currencyMovements.find(movement => movement.kind === "in")!.quantity, currencyMovements.find(movement => movement.kind === "in")!.unitCost], [100, 3.5]);
  assert.deepEqual(currencyMovements.find(movement => movement.kind === "out") && [currencyMovements.find(movement => movement.kind === "out")!.quantity, currencyMovements.find(movement => movement.kind === "out")!.unitCost], [40, 3.5]);
  const cashMovements = readState().records.filter(record => record.module === "cash" && record.data.sourceModule === "exchange");
  const purchaseCash = cashMovements.find(record => record.data.sourceRecordId === purchase.id)!;
  const saleCash = cashMovements.find(record => record.data.sourceRecordId === sale.id)!;
  assert.deepEqual([purchaseCash.data.kind, purchaseCash.data.amount, purchaseCash.data.currency], ["Egreso", 350, "PEN"]);
  assert.deepEqual([saleCash.data.kind, saleCash.data.amount, saleCash.data.currency], ["Ingreso", 148, "PEN"]);

  const secondaryWarehouse = moduleAction("warehouses", "save", { name: "Almacén divisas secundario", code: "FX2" }).record!;
  const secondaryWarehouseId = String(secondaryWarehouse.id);
  assert.throws(() => executeAction({ type: "transferStock", productId: usd.id, quantity: 1, destinationWarehouseId: secondaryWarehouseId, warehouseId }), /no se puede transferir/);
  const secondaryPurchase = moduleAction("exchange", "save", {
    date: limaDate(), kind: "Compra", currency: "USD", amount: 10, rate: 4,
    clientName: "Cliente de prueba", document: "", paymentMethod: "Efectivo",
    receiptType: "Nota de venta", series: "N001", receivedPen: 40,
  }, undefined, { warehouseId: secondaryWarehouseId }).record!;
  assert.equal(readState("main", warehouseId).products.find(product => product.id === usd.id)!.stock, 60);
  assert.equal(readState("main", secondaryWarehouseId).products.find(product => product.id === usd.id)!.stock, 10);
  assert.equal(readState("main", secondaryWarehouseId).products.find(product => product.id === usd.id)!.cost, 4);
  assert.deepEqual(readState().records.find(record => record.module === "cash" && record.data.sourceRecordId === secondaryPurchase.id)?.data.amount, 40);

  assert.throws(() => moduleAction("exchange", "save", {
    date: limaDate(), kind: "Venta", currency: "USD", amount: 70, rate: 3.7,
    clientName: "Cliente de prueba", document: "", paymentMethod: "Efectivo",
    receiptType: "Nota de venta", series: "N001", receivedPen: 300,
  }), /Saldo insuficiente/);
  assert.throws(() => moduleAction("exchange", "save", {
    date: limaDate(), kind: "Venta", currency: "USD", amount: 11, rate: 4,
    clientName: "Cliente de prueba", document: "", paymentMethod: "Efectivo",
    receiptType: "Nota de venta", series: "N001", receivedPen: 50,
  }, undefined, { warehouseId: secondaryWarehouseId }), /Saldo insuficiente/);
  assert.equal(readState("main", warehouseId).products.find(product => product.id === usd.id)!.stock, 60);
  assert.equal(readState("main", secondaryWarehouseId).products.find(product => product.id === usd.id)!.stock, 10);
  assert.equal(readState("main", warehouseId).records.filter(record => record.module === "exchange").length, 2);
  assert.equal(readState("main", secondaryWarehouseId).records.filter(record => record.module === "exchange").length, 1);
  assert.equal(readState().records.filter(record => record.module === "cash" && record.data.sourceModule === "exchange").length, 3);
  assert.equal(readState("main", warehouseId).movements.filter(movement => movement.productId === usd.id).length, 2);
  assert.equal(readState("main", secondaryWarehouseId).movements.filter(movement => movement.productId === usd.id).length, 1);
});

test("purchase receipt updates stock, weighted cost, payables, and cash expenses", () => {
  const product = addProduct({ stock: 0, cost: 4 });
  const supplier = moduleAction("suppliers", "save", { code: "SUP001", name: "Proveedor de prueba", documentType: "RUC", document: "20123456789" }).record!;
  const purchase = moduleAction("purchases", "save", {
    supplierId: supplier.id, documentType: "Factura", number: "F001-0001", date: "2026-12-11",
    currency: "PEN", paymentCondition: "Crédito", dueDate: "2026-12-31", paid: 2,
    paymentMethod: "Efectivo", items: [{ productId: product.id, quantity: 2, cost: 11.8 }],
  }).record!;

  const received = moduleAction("purchases", "receivePurchase", {}, purchase.id).record!;
  assert.equal(received.status, "received");
  assert.equal(readState().products[0].stock, 2);
  assert.equal(readState().products[0].cost, 11.8);
  assert.equal(received.data.total, 23.6);
  assert.equal(received.data.taxRate, 18);
  assert.equal(received.data.tax, 3.6);
  assert.equal(received.data.paid, 2);

  const paid = moduleAction("purchases", "payPurchase", { method: "Transferencia", reference: "TRX-1" }, purchase.id, { amount: 5 }).record!;
  assert.equal(paid.data.paid, 7);
  assert.equal((paid.data.paymentHistory as unknown[]).length, 2);
  const cashRecords = readState().records.filter(record => record.module === "cash");
  assert.equal(cashRecords.length, 2);
  assert.equal(cashRecords.reduce((sum, record) => sum + Number(record.data.amount), 0), 7);
  assert.equal(cashRecords.every(record => record.data.kind === "Egreso"), true);
});

test("supplier payments in PEN reject a one-cent excess without changing balances, cash or audit", () => {
  const product = addProduct({ stock: 0 });
  const supplier = moduleAction("suppliers", "save", { code: "SUP-PEN", name: "Proveedor de prueba", documentType: "RUC", document: "20123456789" }).record!;
  const purchase = moduleAction("purchases", "save", {
    supplierId: supplier.id, documentType: "Factura", number: "F001-PEN", date: limaDate(),
    currency: "PEN", paymentCondition: "Crédito", dueDate: limaDate(30), paid: 2,
    paymentMethod: "Efectivo", items: [{ productId: product.id, quantity: 1, cost: 10 }],
  }).record!;
  moduleAction("purchases", "receivePurchase", {}, purchase.id);
  const before = readState();
  const auditBefore = db().prepare("SELECT * FROM purchase_audit ORDER BY id").all();

  assert.throws(() => moduleAction("purchases", "payPurchase", { method: "Transferencia", reference: "EXCESO" }, purchase.id, { amount: 8.01 }), /no superar el saldo/);
  assert.deepEqual(readState(), before);
  assert.deepEqual(db().prepare("SELECT * FROM purchase_audit ORDER BY id").all(), auditBefore);

  const paid = moduleAction("purchases", "payPurchase", { method: "Transferencia", reference: "EXACTO" }, purchase.id, { amount: 8 }).record!;
  assert.equal(paid.data.paid, 10);
  assert.equal(paid.data.documentPaid, 10);
  const payments = paid.data.paymentHistory as { amount: number; documentAmount: number }[];
  assert.equal(payments.reduce((sum, payment) => sum + payment.amount, 0), 10);
  assert.equal(payments.reduce((sum, payment) => sum + payment.documentAmount, 0), 10);
  const cash = readState().records.filter(record => record.module === "cash" && record.data.sourceRecordId === purchase.id);
  assert.equal(cash.reduce((sum, record) => sum + Number(record.data.amount), 0), 10);

  const settled = readState();
  assert.throws(() => moduleAction("purchases", "payPurchase", { method: "Efectivo" }, purchase.id, { amount: 0.01 }), /no superar el saldo/);
  assert.deepEqual(readState(), settled);
});

test("USD supplier payments can settle the displayed balance and the last cent after partial payments", () => {
  const product = addProduct({ stock: 0 });
  const supplier = moduleAction("suppliers", "save", { code: "SUP-USD", name: "Proveedor USD", documentType: "RUC", document: "20123456789" }).record!;
  for (const [index, payments] of [[8.75], [8.74, 0.01]].entries()) {
    const purchase = moduleAction("purchases", "save", {
      supplierId: supplier.id, documentType: "Factura", number: `F001-USD-${index}`, date: limaDate(),
      currency: "USD", exchangeRate: 3.7, paymentCondition: "Crédito", dueDate: limaDate(30), paid: 1.25,
      paymentMethod: "Efectivo", items: [{ productId: product.id, quantity: 1, cost: 10 }],
    }).record!;
    let received = moduleAction("purchases", "receivePurchase", {}, purchase.id).record!;
    assert.equal(received.data.total, 37);
    assert.equal(received.data.paid, 4.63);
    assert.equal(purchasePaymentMaxAmount(received, purchaseOpenBalance(received, readState().records)), 8.75);
    const before = readState();
    assert.throws(() => moduleAction("purchases", "payPurchase", { method: "Transferencia" }, received.id, { amount: 8.76 }), /no superar el saldo/);
    assert.deepEqual(readState(), before);
    for (const amount of payments) {
      const balance = purchaseOpenBalance(received, readState().records);
      assert.ok(amount <= purchasePaymentMaxAmount(received, balance), "El formulario debe admitir el pago que cierra el saldo.");
      received = moduleAction("purchases", "payPurchase", { method: "Transferencia" }, received.id, { amount }).record!;
    }
    assert.equal(received.data.paid, 37);
    assert.equal(received.data.documentPaid, 10);
    assert.equal(purchaseOpenBalance(received, readState().records), 0);
    assert.equal(purchasePaymentMaxAmount(received, 0), 0);
    const cash = readState().records.filter(record => record.module === "cash" && record.data.sourceModule === "purchases" && record.data.sourceRecordId === received.id);
    assert.equal(Math.round(cash.reduce((sum, record) => sum + Number(record.data.amount), 0) * 100), 3700);
  }
});

test("audit readers apply warehouse filters before row limits and retain complete backup history", () => {
  const product = addProduct({ stock: 10 });
  const warehouseId = readState().activeWarehouseId;
  const secondary = moduleAction("warehouses", "save", { name: "Almacén de auditoría", code: "AUD" }).record!;
  const secondaryWarehouseId = String(secondary.id);
  executeAction({ type: "stockMovement", productId: product.id, kind: "in", quantity: 10, reason: "Prueba de auditoría", warehouseId: secondaryWarehouseId });
  executeAction({ type: "createSale", sale: saleInput(product.id), warehouseId });
  const latest = executeAction({ type: "createSale", sale: saleInput(product.id), warehouseId }).sale!;
  executeAction({ type: "createSale", sale: saleInput(product.id), warehouseId: secondaryWarehouseId });
  const scope = { branchId: "main", warehouseId };
  assert.deepEqual(readSalesAuditRows(1, scope).map(event => event.saleId), [latest.id]);
  assert.equal(new Set(readSalesAuditRows(null, scope).map(event => event.saleId)).size, 2);
  assert.equal(readSalesAuditRows(0, scope).length, 0);
  assert.equal(new Set(readSalesAuditRows(null).map(event => event.saleId)).size, 3);

  const supplier = moduleAction("suppliers", "save", { code: "SUP-AUD", name: "Proveedor de auditoría", documentType: "RUC", document: "20123456789" }).record!;
  const purchases = [warehouseId, warehouseId, secondaryWarehouseId].map((targetWarehouseId, index) => moduleAction("purchases", "save", {
    supplierId: supplier.id, documentType: "Factura", number: `F001-AUD-${index}`, date: limaDate(),
    currency: "PEN", paymentCondition: "Crédito", dueDate: limaDate(30), paid: 0,
    items: [{ productId: product.id, quantity: 1, cost: 5 }],
  }, undefined, { warehouseId: targetWarehouseId }).record!);
  assert.deepEqual(readPurchaseAuditRows(1, scope).map(event => event.recordId), [purchases[1].id]);
  assert.equal(readPurchaseAuditRows(null, scope).length, 2);
  assert.equal(readPurchaseAuditRows(0, scope).length, 0);
  assert.equal(readPurchaseAuditRows(null).length, 3);

  for (const targetWarehouseId of [warehouseId, secondaryWarehouseId]) {
    const events = readInventoryAudit("main", targetWarehouseId);
    assert.ok(events.length > 0);
    assert.equal(events.every(event => event.branchId === "main" && event.warehouseId === targetWarehouseId), true);
  }
  const snapshot = exportSnapshot();
  assert.equal(new Set(snapshot.data.salesAudit.map(event => event.saleId)).size, 3);
  assert.equal(snapshot.data.purchaseAudit.length, 3);
});

test("supplier credit notes return stock once and reject over-return", () => {
  const product = addProduct({ stock: 0, cost: 4 });
  const supplier = moduleAction("suppliers", "save", { code: "SUP002", name: "Proveedor de prueba", documentType: "RUC", document: "20123456790" }).record!;
  const purchase = moduleAction("purchases", "save", {
    supplierId: supplier.id, documentType: "Factura", number: "F001-0001", date: "2026-12-11",
    currency: "PEN", paymentCondition: "Crédito", dueDate: "2026-12-31", paid: 0,
    items: [{ productId: product.id, quantity: 2, cost: 11.8 }],
  }).record!;
  moduleAction("purchases", "receivePurchase", {}, purchase.id);

  const creditNote = moduleAction("purchases", "save", {
    supplierId: supplier.id, documentType: "Nota de Crédito", noteReason: "Devolución por ítem",
    number: "FC01-0001", date: "2026-12-11", currency: "PEN", paid: 0,
    adjustsPurchaseId: purchase.id, modifiedDocumentType: "Factura", modifiedSeries: "F001",
    modifiedNumber: "0001", modifiedDate: "2026-12-11",
    items: [{ productId: product.id, quantity: 1, cost: 11.8 }],
  }).record!;
  const returned = moduleAction("purchases", "receivePurchase", {}, creditNote.id).record!;
  assert.equal(returned.status, "received");
  assert.equal(readState().products[0].stock, 1);

  const excessNote = moduleAction("purchases", "save", {
    supplierId: supplier.id, documentType: "Nota de Crédito", noteReason: "Devolución por ítem",
    number: "FC01-0002", date: "2026-12-11", currency: "PEN", paid: 0,
    adjustsPurchaseId: purchase.id, modifiedDocumentType: "Factura", modifiedSeries: "F001",
    modifiedNumber: "0001", modifiedDate: "2026-12-11",
    items: [{ productId: product.id, quantity: 2, cost: 11.8 }],
  }).record!;
  assert.throws(() => moduleAction("purchases", "receivePurchase", {}, excessNote.id), /supera la cantidad/);
  assert.equal(readState().products[0].stock, 1);
  assert.equal(readState().records.find(record => record.id === excessNote.id)!.status, "draft");
});

test("cash shifts prevent duplicates and reconcile counted cash", () => {
  const settings = readState().settings;
  executeAction({ type: "saveSettings", settings: { ...settings, cashShiftEnabled: true } });
  const shift = moduleAction("cash", "openShift", { initialAmount: 100 }).record!;
  assert.equal(shift.status, "open");
  assert.throws(() => moduleAction("cash", "openShift", { initialAmount: 50 }), /Ya tienes un turno abierto/);
  assert.throws(() => moduleAction("cash", "closeShift", { countedAmount: 105 }, shift.id, { actorId: 2 }), /Solo la persona que abrió/);

  const closed = moduleAction("cash", "closeShift", { countedAmount: 105, closingNote: "Conteo de prueba" }, shift.id).record!;
  assert.equal(closed.status, "closed");
  assert.equal(closed.data.expectedAmount, 100);
  assert.equal(closed.data.countedAmount, 105);
  assert.equal(closed.data.difference, 5);
});

test("paid restaurant order cancellation reverses sale, stock, and cash atomically", () => {
  const product = addProduct({ stock: 5, price: 11.8 });
  const order = moduleAction("orders", "save", {
    clientName: "Mesa de prueba", service: "Aquí",
    items: [{ productId: product.id, quantity: 1, basePrice: 11.8, price: 11.8 }],
  }).record!;
  moduleAction("orders", "transition", {}, order.id, { status: "ready" });
  moduleAction("orders", "transition", {}, order.id, { status: "delivered" });
  const checkout = moduleAction("orders", "checkout", {}, order.id);
  assert.equal(checkout.sale!.total, 11.8);
  assert.equal(checkout.sale!.tax, 1.8);
  assert.equal(readState().products[0].stock, 4);

  const cancelled = moduleAction("orders", "cancel", {}, order.id, { reason: "Pedido duplicado" }).record!;
  const state = readState();
  assert.equal(cancelled.status, "cancelled");
  assert.equal(state.sales.find(sale => sale.id === checkout.sale!.id)!.status, "cancelled");
  assert.equal(state.products[0].stock, 5);
  const cash = state.records.filter(record => record.module === "cash");
  assert.equal(cash.length, 2);
  assert.equal(cash.filter(record => record.data.kind === "Ingreso").reduce((sum, record) => sum + Number(record.data.amount), 0), 11.8);
  assert.equal(cash.filter(record => record.data.kind === "Egreso").reduce((sum, record) => sum + Number(record.data.amount), 0), 11.8);
  assert.throws(() => moduleAction("orders", "cancel", {}, order.id, { reason: "Duplicado" }), /ya está anulado/);
});

test("paid combo order cancellation restores every selected component and its original lots", () => {
  const rice = addProduct({ code: "COMBO-RICE", name: "Arroz", stock: 4, price: 5.9, managesBatches: true, batchCode: "RICE-LOT", expiresAt: "2099-12-31" });
  const drink = addProduct({ code: "COMBO-DRINK", name: "Bebida", stock: 3, price: 11.8, managesBatches: true, batchCode: "DRINK-LOT", expiresAt: "2099-12-31" });
  const combo = moduleAction("menu", "save", {
    kind: "combo", name: "Combo doble", price: 15,
    groups: [{ id: "choice", name: "Elige dos", required: true, selectionMode: "multiple", productIds: [rice.id, drink.id] }],
  }).record!;
  moduleAction("menu", "transition", {}, combo.id, { status: "active" });
  const order = moduleAction("orders", "save", {
    clientName: "Combo de prueba", service: "Aquí", items: [],
    combos: [{ comboId: combo.id, quantity: 1, selections: [{ groupId: "choice", productIds: [rice.id, drink.id] }] }],
  }).record!;
  assert.equal(order.data.total, 15);
  assert.equal((order.data.items as Array<Record<string, unknown>>).reduce((sum, item) => sum + Number(item.price), 0), 15);

  assert.equal(order.status, "preparing");
  moduleAction("orders", "transition", {}, order.id, { status: "ready" });
  moduleAction("orders", "transition", {}, order.id, { status: "delivered" });
  const checkout = moduleAction("orders", "checkout", {}, order.id);
  assert.equal(checkout.sale!.total, 15);
  assert.equal(readState().products.find(product => product.id === rice.id)!.stock, 3);
  assert.equal(readState().products.find(product => product.id === drink.id)!.stock, 2);

  moduleAction("orders", "cancel", {}, order.id, { reason: "Combo duplicado" });
  const state = readState();
  for (const [productId, batchCode, stock] of [[rice.id, "RICE-LOT", 4], [drink.id, "DRINK-LOT", 3]] as const) {
    const product = state.products.find(item => item.id === productId)!;
    assert.equal(product.stock, stock);
    assert.equal(product.batches.find(batch => batch.code === batchCode)!.stock, stock);
  }
  const sale = state.sales.find(item => item.id === checkout.sale!.id)!;
  assert.equal(sale.status, "cancelled");
  const cash = state.records.filter(record => record.module === "cash");
  assert.equal(cash.length, 2);
  assert.equal(cash.filter(record => record.data.kind === "Ingreso").reduce((sum, record) => sum + Number(record.data.amount), 0), 15);
  assert.equal(cash.filter(record => record.data.kind === "Egreso").reduce((sum, record) => sum + Number(record.data.amount), 0), 15);
});

test("hotel stay requires full payment before checkout and issues one linked receipt", () => {
  const room = moduleAction("rooms", "save", { name: "101", floor: "1", type: "Simple", capacity: 2, rate: 50 }).record!;
  const booking = moduleAction("bookings", "save", {
    roomId: room.id, clientName: "Huésped de prueba", documentType: "DNI", document: "12345678", nationality: "Peruana",
    checkIn: limaDate(), checkOut: limaDate(1), rate: 50, paid: 0, extraServices: [],
  }).record!;
  moduleAction("bookings", "transition", {}, booking.id, { status: "occupied" });
  assert.throws(() => moduleAction("bookings", "transition", {}, booking.id, { status: "finished" }), /pago total/);

  const paid = moduleAction("bookings", "collectBookingPayment", { method: "Efectivo", reference: "HOTEL-1" }, booking.id, { amount: 50 }).record!;
  assert.equal(paid.data.paid, 50);
  assert.equal(readState().records.filter(record => record.module === "cash").reduce((sum, record) => sum + Number(record.data.amount), 0), 50);
  const finished = moduleAction("bookings", "transition", {}, booking.id, { status: "finished" }).record!;
  const state = readState();
  const receipt = state.sales.find(sale => sale.id === finished.data.documentSaleId)!;
  assert.equal(finished.status, "finished");
  assert.equal(receipt.total, 50);
  assert.equal(receipt.paid, 50);
  assert.equal(receipt.payments?.[0].cashRecordId, (paid.data.payments as Array<Record<string, unknown>>)[0].cashRecordId);
  assert.equal(state.records.find(record => record.module === "rooms" && record.id === room.id)!.status, "cleaning");
});

test("workshop order validates approval, payment, and local delivery receipt", () => {
  moduleAction("workshop-settings", "save", { name: "Taller de prueba", series: "OS01" });
  const equipment = moduleAction("equipment", "save", {
    type: "Computadora", identifier: "SER-TEST-1", brand: "Prueba", model: "Local", clientName: "Cliente de prueba", document: "12345678",
  }).record!;
  const order = moduleAction("workshop", "save", {
    equipmentId: equipment.id, clientName: "Cliente de prueba", promisedAt: limaDate(1), problem: "Diagnóstico de prueba",
    laborCost: 50, partsCost: 0, paid: 0, inventoryParts: [],
  }).record!;
  moduleAction("workshop", "transition", {}, order.id, { status: "diagnosis" });
  moduleAction("workshop", "transition", {}, order.id, { status: "approval" });
  moduleAction("workshop", "transition", {}, order.id, { status: "approved" });
  moduleAction("workshop", "transition", {}, order.id, { status: "repair" });
  moduleAction("workshop", "transition", {}, order.id, { status: "ready" });
  assert.throws(() => moduleAction("workshop", "transition", {}, order.id, { status: "delivered" }), /pago total/);

  const paid = moduleAction("workshop", "collectWorkshopPayment", { method: "Transferencia", reference: "TALLER-1" }, order.id, { amount: 50 }).record!;
  const delivered = moduleAction("workshop", "transition", {}, order.id, { status: "delivered" }).record!;
  const state = readState();
  const receipt = state.sales.find(sale => sale.id === delivered.data.documentSaleId)!;
  assert.equal(paid.data.paid, 50);
  assert.equal(delivered.status, "delivered");
  assert.equal(receipt.total, 50);
  assert.equal(receipt.paid, 50);
  assert.equal(receipt.payments?.[0].cashRecordId, (paid.data.payments as Array<Record<string, unknown>>)[0].cashRecordId);
});

test("workshop technician assignment changes keep before and after values in order activity", () => {
  moduleAction("workshop-settings", "save", { name: "Taller de prueba", series: "OS01" });
  const equipment = moduleAction("equipment", "save", {
    type: "Computadora", identifier: "SER-TECH-1", brand: "Prueba", model: "Local", clientName: "Cliente de prueba", document: "12345678",
  }).record!;
  const order = moduleAction("workshop", "save", {
    equipmentId: equipment.id, clientName: "Cliente de prueba", technician: "Técnico A", promisedAt: limaDate(1), problem: "Diagnóstico de prueba",
    laborCost: 0, partsCost: 0, paid: 0, inventoryParts: [],
  }).record!;
  const reassigned = moduleAction("workshop", "save", { technician: "Técnico B" }, order.id).record!;
  const reassignment = (reassigned.data.workshopAudit as Array<Record<string, unknown>>).slice(-1)[0];
  assert.equal(reassignment.action, "Reasignó técnico");
  assert.equal(reassignment.previousTechnician, "Técnico A");
  assert.equal(reassignment.assignedTechnician, "Técnico B");
  assert.equal(reassignment.actorName, "Prueba");
  assert.equal(typeof reassignment.createdAt, "string");

  const unassigned = moduleAction("workshop", "save", { technician: "" }, order.id).record!;
  const removal = (unassigned.data.workshopAudit as Array<Record<string, unknown>>).slice(-1)[0];
  assert.equal(removal.action, "Quitó técnico");
  assert.equal(removal.previousTechnician, "Técnico B");
  assert.equal(removal.assignedTechnician, "Sin asignar");
});

test("daily sales plan snapshots selected products but never issues receipts or changes stock", () => {
  const product = addProduct({ code: "PLAN-1", name: "Producto para plan", price: 18.5, stock: 7 });
  const plan = moduleAction("daily-sales-plan", "save", {
    saleDate: limaDate(), declaredTotal: 120, maxReceiptAmount: 50, dayPeriod: "morning", productIds: [product.id], notes: "Prueba local",
  }).record!;
  assert.equal(plan.status, "draft");
  assert.equal(plan.data.declaredTotal, 120);
  assert.deepEqual(plan.data.selectedProductSnapshot, [{ productId: product.id, code: product.code, name: product.name, price: 18.5, priceCurrency: "PEN" }]);
  assert.equal((plan.data.dailySalesAudit as Array<Record<string, unknown>>)[0].action, "Creó borrador");

  const reviewed = moduleAction("daily-sales-plan", "transition", {}, plan.id, { status: "prepared" }).record!;
  assert.equal(reviewed.status, "prepared");
  assert.equal((reviewed.data.dailySalesAudit as Array<Record<string, unknown>>).at(-1)!.action, "Revisó parámetros");
  const state = readState();
  assert.equal(state.sales.length, 0);
  assert.equal(state.products.find(item => item.id === product.id)!.stock, 7);
  assert.equal(state.records.some(item => item.module === "cash"), false);
});

test("CRM prospect converts to one local client only after becoming won", () => {
  const prospect = moduleAction("crm", "save", { name: "Prospecto de prueba", phone: "+51987654321", email: "prospect@example.test" }).record!;
  assert.equal(prospect.status, "new");
  assert.throws(() => moduleAction("crm", "convertProspect", {}, prospect.id), /Ganado/);

  moduleAction("crm", "transition", {}, prospect.id, { status: "won" });
  const converted = moduleAction("crm", "convertProspect", {}, prospect.id).record!;
  const clientId = Number(converted.data.convertedClientId);
  const client = readState().clients.find(item => item.id === clientId)!;
  assert.equal(converted.status, "won");
  assert.equal(client.name, "Prospecto de prueba");
  assert.equal(client.documentType, "Sin documento");
  assert.equal(client.phone, "+51987654321");
  assert.throws(() => moduleAction("crm", "convertProspect", {}, prospect.id), /vinculado a un cliente/);
  assert.equal(readState().clients.filter(item => item.name === "Prospecto de prueba").length, 1);
});

test("category and document uniqueness, archived data and invoice requirements", () => {
  const category = executeAction({ type: "saveCategory", name: "Analgésicos" }).state.categories[0];
  const product = addProduct({ categoryId: category.id });
  assert.throws(() => executeAction({ type: "deleteCategory", id: category.id }), /asociados/);
  assert.throws(() => addProduct(), /ya está usado/);
  assert.throws(() => executeAction({ type: "createSale", sale: saleInput(product.id, { type: "01" }) }), /RUC/);
  executeAction({ type: "archiveProduct", id: product.id });
  assert.throws(() => executeAction({ type: "createSale", sale: saleInput(product.id) }), /archivado/);
  const client = { documentType: "DNI", document: "12345678", name: "Prueba", email: "", phone: "", address: "", district: "", notes: "" };
  executeAction({ type: "saveClient", client });
  assert.throws(() => executeAction({ type: "saveClient", client }), /Ya existe/);
});

test("auth stores hashes, setup is single-use, sessions expire and logout revokes", () => {
  const account = { email: "local@example.test", password: "local-test-pass", name: "Administrador local" };
  const session = setupAccount(account);
  assert.equal(sessionForToken(session.token)?.email, account.email);
  const row = db().prepare("SELECT password_hash FROM users").get()!;
  assert.notEqual(row.password_hash, account.password);
  const saved = db().prepare("SELECT token_hash FROM sessions").get()!;
  assert.notEqual(saved.token_hash, session.token);
  assert.throws(() => setupAccount(account), /ya está configurado/);
  assert.throws(() => login({ ...account, password: "incorrect-pass" }), /incorrectos/);
  const signedIn = login(account);
  const request = new Request("http://localhost:3000/api/session", { headers: { cookie: `botica_session=${signedIn.token}` } });
  assert.equal(getSession(request).needsSetup, false);
  assert.equal(getSession(request).user!.email, account.email);
  assert.match(sessionCookie(request, signedIn.token), /HttpOnly; SameSite=Strict/);
  logout(request);
  assert.equal(getSession(request).user, null);
  db().prepare("UPDATE sessions SET expires_at=0").run();
  assert.equal(sessionForToken(session.token), null);
});

test("auth locks an account after ten invalid password attempts", () => {
  const account = { email: "limited@example.test", password: "local-test-pass", name: "Administrador local" };
  setupAccount(account);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.throws(() => login({ email: account.email, password: "incorrect-pass" }), /incorrectos/);
  }
  assert.throws(() => login(account), (error: unknown) => error instanceof AppError && error.status === 429);
  assert.equal(Number(db().prepare("SELECT failures FROM login_attempts WHERE email=?").get(account.email)!.failures), 10);
});

test("backup preview and restore recover business data while preserving local users and sessions", () => {
  const account = setupAccount({ email: "backup@example.test", password: "local-test-pass", name: "Administrador local" });
  const product = addProduct({ code: "BACKUP-1", name: "Producto respaldado" });
  const snapshot = exportSnapshot();
  const preview = inspectRestoreSnapshot(snapshot);
  assert.equal(preview.counts.products, 1);
  assert.equal(preview.counts.clients, 0);

  addProduct({ code: "AFTER-BACKUP", name: "Producto posterior" });
  const result = restoreSnapshot(snapshot, account.user.id);
  assert.equal(result.summary.counts.products, 1);
  assert.deepEqual(readState().products.map(item => item.code), [product.code]);
  assert.equal(db().prepare("SELECT COUNT(*) AS count FROM users").get()!.count, 1);
  assert.equal(sessionForToken(account.token)?.email, account.user.email);
});

test("collaborator permissions gate routes/actions and redact costs and unrelated state", () => {
  const product = addProduct({ cost: 8 });
  const { sale } = executeAction({ type: "createSale", sale: saleInput(product.id) });
  const state = readState();
  const user: SessionUser = {
    id: 2, name: "Colaborador", email: "collaborator@example.test", role: "collaborator", permissions: ["sales"],
    readOnlyPermissions: [], blockedActions: [], branchId: "main", warehouseIds: [state.activeWarehouseId],
  };
  assert.equal(canAccess(user, routeAccess("systempos")), true);
  assert.equal(canAccess(user, routeAccess("producto/listaproductos")), false);
  assert.equal(canPerformAction(user, { type: "createSale" }), true);
  assert.equal(canPerformAction(user, { type: "saveProduct" }), false);
  assert.equal(canPerformAction({ ...user, readOnlyPermissions: ["sales"] }, { type: "createSale" }), false);
  assert.equal(canPerformAction({ ...user, blockedActions: ["createSale"] }, { type: "createSale" }), false);

  const scoped = stateForUser(state, user);
  assert.equal(scoped.products[0].cost, 0);
  assert.equal(scoped.products[0].branchInventory, undefined);
  assert.deepEqual(scoped.movements, []);
  assert.equal(scoped.sales[0].items[0].unitCost, undefined);
  assert.equal(scoped.sales[0].id, sale!.id);
  assert.deepEqual(scoped.warehouses.map(warehouse => warehouse.id), [state.activeWarehouseId]);
});

test("sender guide saves complete logistics data and prepares locally without external emission", () => {
  const product = addProduct();
  const date = limaDate();
  const guide = moduleAction("guides", "save", {
    documentRole: "sender", name: "Despacho de prueba", date, transferDate: date,
    clientName: "Destinatario de prueba", documentType: "DNI", document: "12345678", reason: "Venta",
    transport: "Público", transportCompany: "Transportes de prueba", transportDocument: "20123456789",
    origin: "Dirección de partida", destination: "Dirección de llegada", items: [{ productId: product.id, quantity: 1 }],
    weightUnit: "Kilos (KGM)", weight: 5, packages: 1,
  }).record!;
  assert.equal(guide.status, "draft");
  assert.equal(guide.data.number, "GRL-00000001");
  const prepared = moduleAction("guides", "transition", {}, guide.id, { status: "prepared" }).record!;
  assert.equal(prepared.status, "prepared");
  assert.equal(prepared.data.stockTransferredAt, undefined);
  assert.equal(readState().products[0].stock, 10);
});

test("mutation origin and request body validation reject cross-site and malformed input", async () => {
  assert.throws(() => sameOrigin(new Request("http://localhost:3000/api/actions", { headers: { origin: "https://example.invalid" } })), /origen/);
  assert.throws(() => sameOrigin(new Request("http://localhost:3000/api/actions")), /origen/);
  sameOrigin(new Request("http://localhost:3000/api/actions", { headers: { origin: "http://localhost:3000" } }));
  await assert.rejects(() => body(new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: "{" })), /inválidos/);
});
