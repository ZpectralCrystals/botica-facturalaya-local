import { randomBytes } from 'node:crypto';
import { startIsolatedTestServer } from './isolated-test-server.mjs';

// The only destination is a newly created standalone copy and disposable SQLite.
// Never accept a URL or database path here: fixtures must not reach real data.
const server = await startIsolatedTestServer();
let stopping = false;
let expiry;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  clearTimeout(expiry);
  await server.stop();
  process.exit(code);
}
// npm/terminal shutdown can deliver SIGHUP after SIGINT. Keep handlers installed
// while the child exits so a second signal cannot interrupt temporary cleanup.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { void stop(); });
expiry = setTimeout(() => { void stop(); }, 60 * 60 * 1_000);

try {
  let cookie = '';
  async function request(path, json) {
    const response = await fetch(`${server.baseUrl}${path}`, {
      method: json === undefined ? 'GET' : 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { Origin: server.baseUrl, ...(cookie ? { Cookie: cookie } : {}),
        ...(json === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: json === undefined ? undefined : JSON.stringify(json),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(`${path}: ${body.error || response.status}`);
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    return body;
  }
  const account = { name: 'Aceptación UI', email: 'ui@example.test', password: randomBytes(18).toString('hex') };
  await request('/api/setup', account);
  const initial = await request('/api/state');
  const scope = { branchId: initial.activeBranchId, warehouseId: initial.activeWarehouseId };
  const action = input => request('/api/actions', { ...scope, ...input });
  const moduleAction = (module, operation, data = {}, id, extra = {}) => action({ type: 'module', module, operation, data, ...(id === undefined ? {} : { id }), ...extra });
  const product = (await action({ type: 'saveProduct', product: {
    code: 'UI-USD', name: 'Producto compras UI', unit: 'Unidades', brand: '', categoryId: null,
    price: 59, cost: 20, stock: 0, minStock: 0, taxType: '10', notes: '', managesBatches: false,
  } })).state.products.find(item => item.code === 'UI-USD');
  const supplier = (await moduleAction('suppliers', 'save', {
    code: 'UI-SUP', name: 'Proveedor de prueba UI', documentType: 'RUC', document: '20123456789',
  })).record;
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  const dueDate = new Date(Date.parse(`${date}T12:00:00-05:00`) + 30 * 86_400_000).toISOString().slice(0, 10);
  for (const number of ['F001-USD-01', 'F001-USD-02']) {
    const purchase = (await moduleAction('purchases', 'save', {
      supplierId: supplier.id, documentType: 'Factura', number, date, currency: 'USD', exchangeRate: 3.7,
      exchangeRateDate: date, exchangeRateSource: 'Manual · aceptación', paymentCondition: 'Crédito',
      dueDate, paid: 1.25, paymentMethod: 'Efectivo', items: [{ productId: product.id, quantity: 1, cost: 10 }],
    })).record;
    await moduleAction('purchases', 'receivePurchase', {}, purchase.id);
    if (number === 'F001-USD-02') await moduleAction('purchases', 'payPurchase', { method: 'Efectivo', reference: 'PREPARACIÓN-UI' }, purchase.id, { amount: 8.74 });
  }
  await request('/api/logout', {});
  console.log(JSON.stringify({
    url: `${server.baseUrl}/sys/login`, email: account.email, password: account.password,
    directory: server.directory,
    environment: 'TEMPORAL: datos ficticios creados por API. No usa .data ni proveedores externos.',
    fixtures: 'Producto con stock 2, proveedor y dos compras USD con saldos PEN 32.37 y 0.03.',
    stop: 'Ctrl+C. Cierre y eliminación automáticos en 60 minutos. Credenciales solo válidas aquí.',
  }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  await stop(1);
}
