import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { startIsolatedTestServer } from '../scripts/isolated-test-server.mjs';

// Sequential acceptance circuit through the built app. The helper always creates
// its own server and disposable database; it never accepts a production URL.
let server;
let admin;
let scope;
let product;
let purchase;
let sale;
let otherWarehouse;
let guide;
let guideAttachment;
const guidePdf = Buffer.from('%PDF-1.7\nDisposable evidence file\n%%EOF');
const account = { name: 'Administrador de aceptación', email: 'admin@example.test', password: randomBytes(24).toString('hex') };
before(async () => { server = await startIsolatedTestServer(); });
after(async () => { await server?.stop(); });

function client() {
  let cookie = '';
  return {
    async request(path, { method = 'GET', json, form, status = 200, headers = {} } = {}) {
      const response = await fetch(`${server.baseUrl}${path}`, {
        method, redirect: 'manual', signal: AbortSignal.timeout(10_000),
        headers: { ...(cookie ? { Cookie: cookie } : {}),
          ...(method !== 'GET' ? { Origin: server.baseUrl } : {}),
          ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: form ?? (json !== undefined ? JSON.stringify(json) : undefined),
      });
      const body = await response.json();
      assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(body.error || 'estado inesperado')}`);
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return { body, headers: response.headers };
    },
    async bytes(path, { status = 200 } = {}) {
      const response = await fetch(`${server.baseUrl}${path}`, {
        method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10_000),
        headers: cookie ? { Cookie: cookie } : {},
      });
      assert.equal(response.status, status, `GET ${path}: estado inesperado`);
      return { body: new Uint8Array(await response.arrayBuffer()), headers: response.headers };
    },
  };
}
const today = (offset = 0) => {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  return new Date(Date.parse(`${date}T12:00:00-05:00`) + offset * 86_400_000).toISOString().slice(0, 10);
};
const productInput = overrides => ({ code: 'HTTP-001', name: 'Producto de aceptación', unit: 'Unidades', brand: '', categoryId: null,
  price: 11.8, cost: 5, stock: 0, minStock: 2, taxType: '10', notes: '', managesBatches: false, ...overrides });
async function action(input, status = 200, actor = admin) {
  return (await actor.request('/api/actions', { method: 'POST', json: { ...scope, ...input }, status })).body;
}
const moduleAction = (module, operation, data = {}, id, extra = {}, status = 200) =>
  action({ type: 'module', module, operation, data, ...(id === undefined ? {} : { id }), ...extra }, status);
const state = async () => (await admin.request('/api/state')).body;

test('HTTP setup, cookies, login and protected endpoints use a fresh isolated database', async () => {
  admin = client();
  const initial = (await admin.request('/api/session')).body;
  assert.deepEqual(initial, { needsSetup: true, user: null });
  await admin.request('/api/state', { status: 401 });
  const created = await admin.request('/api/setup', { method: 'POST', json: account, status: 201 });
  assert.equal(created.body.user.role, 'admin');
  assert.match(created.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  await admin.request('/api/setup', { method: 'POST', json: account, status: 409 });
  await admin.request('/api/logout', { method: 'POST' });
  await admin.request('/api/state', { status: 401 });
  await admin.request('/api/login', { method: 'POST', json: { ...account, password: 'wrong-password' }, status: 401 });
  await admin.request('/api/login', { method: 'POST', json: account });
  const current = await state();
  assert.equal(current.products.length, 0);
  scope = { branchId: current.activeBranchId, warehouseId: current.activeWarehouseId };
});

test('HTTP mutations reject foreign origins and preserve state', async () => {
  const before = await state();
  const payload = { type: 'saveProduct', product: productInput() };
  await admin.request('/api/actions', { method: 'POST', json: payload, headers: { Origin: 'https://foreign.example.invalid' }, status: 403 });
  await admin.request('/api/actions', { method: 'POST', json: payload, headers: { 'Sec-Fetch-Site': 'cross-site' }, status: 403 });
  assert.deepEqual(await state(), before);
  const saved = await action(payload);
  product = saved.state.products.find(item => item.code === 'HTTP-001');
  assert.equal(product.stock, 0);
  const inventoryAudit = (await admin.request('/api/inventory/audit')).body;
  assert.ok(inventoryAudit.some(item => item.productId === product.id));
});

test('HTTP catalog import is atomic when one row is invalid', async () => {
  const before = await state();
  const auditBefore = await admin.request('/api/inventory/audit');
  await action({ type: 'importProducts', products: [
    productInput({ code: 'HTTP-IMPORT-ROLLBACK', name: 'Fila válida descartada' }),
    productInput({ code: 'HTTP-001', name: 'Código duplicado' }),
  ] }, 409);
  assert.deepEqual(await state(), before);
  assert.deepEqual(await admin.request('/api/inventory/audit'), auditBefore);

  const imported = await action({ type: 'importProducts', products: [
    productInput({ code: 'HTTP-IMPORT-A', name: 'Importación A' }),
    productInput({ code: 'HTTP-IMPORT-B', name: 'Importación B' }),
  ] });
  const created = imported.state.products.filter(item => ['HTTP-IMPORT-A', 'HTTP-IMPORT-B'].includes(item.code));
  assert.deepEqual(created.map(item => item.code).sort(), ['HTTP-IMPORT-A', 'HTTP-IMPORT-B']);
  assert.ok(created.every(item => item.stock === 0));
  const audit = await admin.request('/api/inventory/audit');
  assert.equal(audit.body.filter(item => created.some(product => product.id === item.productId)).length, 2);
});

test('HTTP purchase receipt, payable report, exact payment and overpayment rollback reconcile', async () => {
  const supplier = (await moduleAction('suppliers', 'save', { code: 'HTTP-SUP', name: 'Proveedor de aceptación', documentType: 'RUC', document: '20123456789' })).record;
  purchase = (await moduleAction('purchases', 'save', {
    supplierId: supplier.id, documentType: 'Factura', number: 'F001-HTTP', date: today(),
    currency: 'PEN', paymentCondition: 'Crédito', dueDate: today(30), paid: 2, paymentMethod: 'Efectivo',
    items: [{ productId: product.id, quantity: 10, cost: 5 }],
  })).record;
  const received = await moduleAction('purchases', 'receivePurchase', {}, purchase.id);
  assert.equal(received.record.status, 'received');
  assert.equal(received.state.products.find(item => item.id === product.id).stock, 10);
  let report = (await admin.request('/api/payables-dashboard')).body;
  assert.equal(report.records.find(item => item.id === purchase.id).data.openBalance, 48);
  const before = await state();
  const audit = (await admin.request('/api/purchases-audit')).body;
  await moduleAction('purchases', 'payPurchase', { method: 'Transferencia' }, purchase.id, { amount: 48.01 }, 400);
  assert.deepEqual(await state(), before);
  assert.deepEqual((await admin.request('/api/purchases-audit')).body, audit);
  const settled = (await moduleAction('purchases', 'payPurchase', { method: 'Transferencia', reference: 'HTTP-PAGO' }, purchase.id, { amount: 48 })).record;
  assert.equal(settled.data.paid, 50);
  assert.equal(settled.data.documentPaid, 50);
  report = (await admin.request('/api/payables-dashboard')).body;
  assert.equal(report.records.find(item => item.id === purchase.id).data.openBalance, 0);
  const cash = (await state()).records.filter(item => item.module === 'cash' && item.data.sourceModule === 'purchases' && item.data.sourceRecordId === purchase.id);
  assert.equal(cash.reduce((sum, item) => sum + item.data.amount, 0), 50);
});

test('HTTP sale, collection, receivables and cancellation preserve stock and linked cash', async () => {
  const created = await action({ type: 'createSale', sale: {
    type: '77', clientId: null, clientName: 'Cliente de aceptación', clientDocument: '', clientAddress: '',
    items: [{ productId: product.id, quantity: 2, price: 11.8 }], discountPercent: 0,
    paymentMethod: 'Efectivo', paid: 5, notes: '', dueDate: today(30),
  } });
  sale = created.sale;
  assert.equal(sale.total, 23.6);
  assert.equal(created.state.products.find(item => item.id === product.id).stock, 8);
  const report = (await admin.request('/api/receivables-dashboard')).body;
  assert.equal(report.sales.find(item => item.id === sale.id).paid, 5);
  const paid = await action({ type: 'recordPayment', id: sale.id, amount: 18.6, method: 'Transferencia', reference: 'HTTP-CXC' });
  const paidSale = paid.state.sales.find(item => item.id === sale.id);
  assert.equal(paidSale.paid, 23.6);
  for (const payment of paidSale.payments) {
    assert.equal(paid.state.records.find(item => item.id === payment.cashRecordId && item.module === 'cash').data.amount, payment.amount);
  }
  await action({ type: 'recordPayment', id: sale.id, amount: 0.01, method: 'Efectivo' }, 400);
  const cancelled = await action({ type: 'cancelSale', id: sale.id });
  assert.equal(cancelled.state.sales.find(item => item.id === sale.id).status, 'cancelled');
  assert.equal(cancelled.state.products.find(item => item.id === product.id).stock, 10);
  await action({ type: 'cancelSale', id: sale.id }, 409);
  assert.equal((await state()).products.find(item => item.id === product.id).stock, 10);
});

test('HTTP restaurant preparation, checkout and cancellation restore inventory', async () => {
  const order = (await moduleAction('orders', 'save', { clientName: 'Mesa de aceptación', service: 'Aquí',
    items: [{ productId: product.id, quantity: 1, basePrice: 11.8, price: 11.8 }],
  })).record;
  await moduleAction('orders', 'transition', {}, order.id, { status: 'ready' });
  await moduleAction('orders', 'transition', {}, order.id, { status: 'delivered' });
  const checkout = await moduleAction('orders', 'checkout', {}, order.id);
  assert.equal(checkout.sale.total, 11.8);
  assert.equal(checkout.state.products.find(item => item.id === product.id).stock, 9);
  const cancelled = await moduleAction('orders', 'cancel', {}, order.id, { reason: 'Prueba de reverso' });
  assert.equal(cancelled.state.sales.find(item => item.id === checkout.sale.id).status, 'cancelled');
  assert.equal(cancelled.state.products.find(item => item.id === product.id).stock, 10);
});

test('HTTP hotel settlement keeps three payments, receipt references and service stock consistent', async () => {
  const service = (await action({ type: 'saveProduct', product: {
    ...productInput(), code: 'HTTP-HOTEL-SERVICE', name: 'Servicio adicional', unit: 'Servicio', price: 20, stock: 0,
  } })).state.products.find(item => item.code === 'HTTP-HOTEL-SERVICE');
  const before = await state();
  const room = (await moduleAction('rooms', 'save', { name: 'HTTP-101', floor: '1', type: 'Simple', capacity: 2, rate: 100 })).record;
  const booking = (await moduleAction('bookings', 'save', { roomId: room.id, clientName: 'Huésped de aceptación',
    documentType: 'DNI', document: '12345678', nationality: 'Peruana', checkIn: today(), checkOut: today(1), rate: 100, paid: 20,
    extraServices: [{ productId: service.id, quantity: 1, price: 20 }],
  })).record;
  await moduleAction('bookings', 'transition', {}, booking.id, { status: 'occupied' });
  await moduleAction('bookings', 'transition', {}, booking.id, { status: 'finished' }, 409);
  await moduleAction('bookings', 'collectBookingPayment', { method: 'Efectivo' }, booking.id, { amount: 100.01 }, 400);
  await moduleAction('bookings', 'collectBookingPayment', { method: 'Efectivo', reference: 'ABONO-40' }, booking.id, { amount: 40 });
  const payment = (await moduleAction('bookings', 'collectBookingPayment', { method: 'Efectivo', reference: 'SALDO-60' }, booking.id, { amount: 60 })).record;
  const checkout = await moduleAction('bookings', 'transition', {}, booking.id, { status: 'finished' });
  const receipt = checkout.state.sales.find(item => item.id === checkout.record.data.documentSaleId);
  assert.equal(receipt.total, 120);
  assert.equal(receipt.paid, 120);
  assert.deepEqual(receipt.payments.map(item => item.amount), [20, 40, 60]);
  assert.deepEqual(receipt.payments.map(item => item.cashRecordId), payment.data.payments.map(item => item.cashRecordId));
  assert.equal(checkout.state.records.find(item => item.id === room.id).status, 'cleaning');
  assert.equal(checkout.state.products.find(item => item.id === service.id).stock, 0);
  assert.deepEqual(checkout.state.movements.filter(item => item.productId === service.id), before.movements.filter(item => item.productId === service.id));
  const dashboard = (await admin.request(`/api/cash-dashboard?from=${today()}&to=${today()}`)).body;
  const movements = dashboard.records.filter(item => item.data.sourceModule === 'bookings' && item.data.sourceId === booking.id);
  assert.equal(movements.length, 3);
  assert.equal(movements.reduce((sum, item) => sum + item.data.amount, 0), 120);
  for (const movement of movements) {
    assert.equal(movement.data.originLabel, `Estadía #${booking.id} · ${receipt.number}`);
    assert.equal(movement.data.sourceAvailable, true);
    assert.equal(movement.data.sourceWarehouseId, scope.warehouseId);
  }
});

test('HTTP workshop approval, repair, collection and delivery create one linked receipt', async () => {
  await moduleAction('workshop-settings', 'save', { name: 'Taller de aceptación', series: 'OS01', partsConsumption: 'Al iniciar reparación' });
  const spare = (await action({ type: 'saveProduct', product: productInput({ code: 'HTTP-WORKSHOP-PART', name: 'Repuesto de aceptación', price: 30, cost: 7, stock: 3 }) })).state.products.find(item => item.code === 'HTTP-WORKSHOP-PART');
  const equipment = (await moduleAction('equipment', 'save', { type: 'Computadora', identifier: 'HTTP-SER', brand: 'Prueba', model: 'Local', clientName: 'Cliente de aceptación', document: '12345678' })).record;
  const order = (await moduleAction('workshop', 'save', { equipmentId: equipment.id, clientName: 'Cliente de aceptación', promisedAt: today(1), problem: 'Diagnóstico de aceptación', laborCost: 50, partsCost: 0, paid: 0, inventoryParts: [{ productId: spare.id, quantity: 2 }] })).record;
  assert.equal(order.data.total, 110);
  assert.equal(order.data.partsConsumedAt, undefined);
  assert.equal((await state()).products.find(item => item.id === spare.id).stock, 3);
  for (const status of ['diagnosis', 'approval', 'approved', 'repair', 'ready']) await moduleAction('workshop', 'transition', {}, order.id, { status });
  const repaired = await state();
  const repairedOrder = repaired.records.find(item => item.id === order.id && item.module === 'workshop');
  assert.equal(repaired.products.find(item => item.id === spare.id).stock, 1);
  assert.equal(repairedOrder.data.inventoryPartAllocations.reduce((sum, item) => sum + item.quantity, 0), 2);
  const beforeRejectedEdit = await state();
  await moduleAction('workshop', 'save', { inventoryParts: [{ productId: spare.id, quantity: 1 }] }, order.id, {}, 409);
  assert.deepEqual(await state(), beforeRejectedEdit);
  await moduleAction('workshop', 'transition', {}, order.id, { status: 'delivered' }, 409);
  const payment = (await moduleAction('workshop', 'collectWorkshopPayment', { method: 'Transferencia' }, order.id, { amount: 110 })).record;
  const delivered = await moduleAction('workshop', 'transition', {}, order.id, { status: 'delivered' });
  const receipt = delivered.state.sales.find(item => item.id === delivered.record.data.documentSaleId);
  assert.equal(receipt.total, 110);
  assert.equal(receipt.paid, 110);
  assert.equal(receipt.payments[0].cashRecordId, payment.data.payments[0].cashRecordId);
  const dashboard = (await admin.request(`/api/cash-dashboard?from=${today()}&to=${today()}`)).body;
  const movement = dashboard.records.find(item => item.id === receipt.payments[0].cashRecordId);
  assert.equal(movement.data.originLabel, `Taller ${delivered.record.data.number} · ${receipt.number}`);
  const cancelled = await moduleAction('workshop', 'cancel', {}, order.id, { reason: 'Prueba de devolución parcial', data: { returnedParts: [{ productId: spare.id, quantity: 1 }] } });
  assert.equal(cancelled.record.status, 'cancelled');
  assert.equal(cancelled.state.sales.find(item => item.id === receipt.id).status, 'cancelled');
  assert.equal(cancelled.state.products.find(item => item.id === spare.id).stock, 2);
  await moduleAction('workshop', 'cancel', {}, order.id, { reason: 'Segundo intento', data: { returnedParts: [{ productId: spare.id, quantity: 1 }] } }, 409);
  assert.equal((await state()).products.find(item => item.id === spare.id).stock, 2);
});

test('HTTP consolidated reports respect branch and warehouse filters', async () => {
  const branch = (await moduleAction('branches', 'save', { name: 'Sucursal de reporte', code: 'HTTP-REP', address: 'Dirección de prueba' })).record;
  const branchId = String(branch.id);
  const branchState = (await admin.request(`/api/state?branchId=${branchId}`)).body;
  const mainWarehouse = branchState.warehouses.find(item => item.isDefault);
  assert.ok(mainWarehouse);
  const productResult = await action({ type: 'saveProduct', branchId, warehouseId: mainWarehouse.id,
    product: productInput({ code: 'HTTP-REPORT-PRODUCT', name: 'Producto consolidado', price: 12, cost: 4, stock: 4 }) });
  const reportProduct = productResult.state.products.find(item => item.code === 'HTTP-REPORT-PRODUCT');
  const other = (await moduleAction('warehouses', 'save', { name: 'Segundo almacén', code: 'HTTP-REP-2' }, undefined,
    { branchId, warehouseId: mainWarehouse.id })).record;
  await action({ type: 'stockMovement', productId: reportProduct.id, kind: 'in', quantity: 2, reason: 'Prueba de consolidación', branchId, warehouseId: String(other.id) });
  await action({ type: 'createSale', branchId, warehouseId: mainWarehouse.id, sale: {
    type: '77', clientId: null, clientName: 'Cliente de reporte', clientDocument: '', clientAddress: '',
    items: [{ productId: reportProduct.id, quantity: 1, price: 12 }], discountPercent: 0,
    paymentMethod: 'Efectivo', paid: 12, notes: '', dueDate: '', branchId, warehouseId: mainWarehouse.id,
  } });

  const branchSales = (await admin.request(`/api/module-report-data?module=sales-detail&branchId=${branchId}&warehouseId=all`)).body;
  assert.equal(branchSales.sales.length, 1);
  assert.equal(branchSales.sales[0].branchId, branchId);
  const mainSales = (await admin.request(`/api/module-report-data?module=sales-detail&branchId=${scope.branchId}&warehouseId=all`)).body;
  assert.equal(mainSales.sales.some(item => item.branchId === branchId), false);

  const allInventory = (await admin.request(`/api/module-report-data?module=permanent-inventory&branchId=${branchId}&warehouseId=all`)).body;
  assert.equal(allInventory.products.find(item => item.id === reportProduct.id).stock, 5);
  assert.deepEqual([...new Set(allInventory.movements.filter(item => item.productId === reportProduct.id).map(item => item.warehouseId))].sort(), [String(mainWarehouse.id), String(other.id)].sort());
  const oneWarehouse = (await admin.request(`/api/module-report-data?module=permanent-inventory&branchId=${branchId}&warehouseId=${mainWarehouse.id}`)).body;
  assert.equal(oneWarehouse.products.find(item => item.id === reportProduct.id).stock, 3);
  assert.ok(oneWarehouse.movements.filter(item => item.productId === reportProduct.id).every(item => item.warehouseId === String(mainWarehouse.id)));
  await admin.request(`/api/module-report-data?module=permanent-inventory&branchId=${scope.branchId}&warehouseId=${other.id}`, { status: 404 });
});

test('HTTP guide attachments validate scope, content signature and download bytes', async () => {
  guide = (await moduleAction('guides', 'save', { items: [] }, undefined, { allowIncompleteGuideDraft: true })).record;
  const wrongWarehouse = (await moduleAction('warehouses', 'save', { name: 'Guía en almacén ajeno', code: 'HTTP-GUIDE-WH' }, undefined, scope)).record;
  const root = `/api/guides/${guide.id}/attachments?warehouseId=${scope.warehouseId}`;
  const invalid = new FormData();
  invalid.set('file', new File(['not a PDF'], 'invalid.pdf', { type: 'application/pdf' }));
  await admin.request(root, { method: 'POST', form: invalid, status: 400 });
  assert.deepEqual((await admin.request(root)).body.attachments, []);

  const upload = new FormData();
  upload.set('file', new File([guidePdf], 'guia-prueba.pdf', { type: 'application/pdf' }));
  guideAttachment = (await admin.request(root, { method: 'POST', form: upload, status: 201 })).body.attachment;
  const listed = await admin.request(root);
  assert.deepEqual(listed.body.attachments.map(item => ({ name: item.name, mediaType: item.mediaType, size: item.size })), [
    { name: 'guia-prueba.pdf', mediaType: 'application/pdf', size: guidePdf.length },
  ]);
  const downloaded = await admin.bytes(`/api/guides/${guide.id}/attachments/${guideAttachment.id}?warehouseId=${scope.warehouseId}`);
  assert.deepEqual(Buffer.from(downloaded.body), guidePdf);
  assert.match(downloaded.headers.get('content-disposition'), /filename\*=UTF-8''guia-prueba\.pdf/);
  await admin.bytes(`/api/guides/${guide.id}/attachments/${guideAttachment.id}?warehouseId=${wrongWarehouse.id}`, { status: 404 });
});

test('HTTP collaborator permissions, warehouse scope and action limits cannot be overridden by payload', async () => {
  otherWarehouse = (await moduleAction('warehouses', 'save', { name: 'Almacén restringido', code: 'HTTP-SEC' })).record;
  const readerAccount = { name: 'Ventas lectura', email: 'reader@example.test', password: randomBytes(24).toString('hex'),
    role: 'collaborator', permissions: ['sales'], readOnlyPermissions: ['sales'], branchId: scope.branchId, warehouseIds: [scope.warehouseId] };
  await admin.request('/api/users', { method: 'POST', json: { operation: 'save', user: readerAccount } });
  const reader = client();
  await reader.request('/api/login', { method: 'POST', json: readerAccount });
  const visible = (await reader.request('/api/state')).body;
  assert.deepEqual(visible.warehouses.map(item => item.id), [scope.warehouseId]);
  assert.equal(visible.products.find(item => item.id === product.id).cost, 0);
  assert.deepEqual(visible.movements, []);
  assert.equal(visible.sales.find(item => item.id === sale.id).items[0].unitCost, undefined);
  const before = await state();
  await action({ type: 'createSale', actorRole: 'admin', actorId: 1, sale: {} }, 403, reader);
  await action({ type: 'saveProduct', product: productInput({ code: 'FORBIDDEN' }) }, 403, reader);
  await reader.request(`/api/state?warehouseId=${otherWarehouse.id}`, { status: 403 });
  await reader.request(`/api/module-report-data?module=sales-detail&branchId=all&warehouseId=all`, { status: 403 });
  await reader.request(`/api/guides/${guide.id}/attachments?warehouseId=${scope.warehouseId}`, { status: 403 });
  await reader.request('/api/users', { status: 403 });
  await reader.request('/api/export', { status: 403 });
  assert.deepEqual(await state(), before);
  await reader.request('/api/logout', { method: 'POST' });
  await reader.request('/api/state', { status: 401 });
});

test('HTTP backup preview and restore preserve local accounts and active sessions', async () => {
  const before = await state();
  const snapshot = (await admin.request('/api/export')).body;
  assert.equal(snapshot.data.guideAttachments.length, 1);
  assert.equal(snapshot.data.guideAttachments[0].contentBase64, guidePdf.toString('base64'));
  assert.equal(snapshot.data.products.filter(item => !item.system).length, before.products.length);
  assert.doesNotMatch(JSON.stringify(snapshot), /"(?:password_hash|token_hash|restaurant_pin_hash|workshop_pin_hash)"/);
  assert.equal(JSON.stringify(snapshot).includes(account.password), false);
  const restoreForm = mode => {
    const form = new FormData();
    form.set('file', new File([JSON.stringify(snapshot)], 'acceptance.json', { type: 'application/json' }));
    form.set('mode', mode);
    if (mode === 'restore') form.set('confirmation', 'RESTAURAR');
    return form;
  };
  const preview = (await admin.request('/api/restore', { method: 'POST', form: restoreForm('preview') })).body;
  assert.equal(preview.summary.counts.products, snapshot.data.products.length);
  assert.equal(preview.summary.counts.attachments, 1);
  await action({ type: 'saveProduct', product: productInput({ code: 'AFTER-BACKUP' }) });
  assert.equal((await state()).products.length, before.products.length + 1);
  await admin.request(`/api/guides/${guide.id}/attachments/${guideAttachment.id}?warehouseId=${scope.warehouseId}`, { method: 'DELETE', json: {} });
  assert.deepEqual((await admin.request(`/api/guides/${guide.id}/attachments?warehouseId=${scope.warehouseId}`)).body.attachments, []);
  await admin.request('/api/restore', { method: 'POST', form: restoreForm('restore') });
  const restored = await state();
  assert.deepEqual(restored.products, before.products);
  assert.deepEqual(restored.sales, before.sales);
  const restoredAttachments = (await admin.request(`/api/guides/${guide.id}/attachments?warehouseId=${scope.warehouseId}`)).body.attachments;
  assert.equal(restoredAttachments.length, 1);
  const restoredFile = await admin.bytes(`/api/guides/${guide.id}/attachments/${restoredAttachments[0].id}?warehouseId=${scope.warehouseId}`);
  assert.deepEqual(Buffer.from(restoredFile.body), guidePdf);
  assert.equal((await admin.request('/api/session')).body.user.email, account.email);
  await admin.request('/api/logout', { method: 'POST' });
  await admin.request('/api/export', { status: 401 });
});
