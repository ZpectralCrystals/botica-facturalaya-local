import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dashboardGuideWeightKg, ICBPER_UNIT_RATE_PEN, productDetractionOptions, productSupportsDirectSale, productTaxTypeOptions, taxTypeLabel, type AccessArea, type ActionResult, type AppState, type BranchInventory, type BusinessIdentitySnapshot, type BusinessSettings, type Category, type Client, type ClientCustomFieldDefinition, type ClientCustomFieldType, type DashboardGuide, type DashboardSale, type DocumentType, type ExchangeProductMappings, type InventoryAuditEntry, type InventoryBranch, type InventoryWarehouse, type PaymentMethod, type Product, type ProductCustomFieldAttachment, type ProductCustomFieldDefinition, type ProductCustomFieldTemplate, type ProductCustomFieldType, type ProductCustomFieldValue, type ProductPresentation, type ProductPriceOption, type PurchaseAuditEvent, type ReceivablesAuditEvent, type Sale, type SaleAuditActor, type SaleItem, type SalePayment, type SessionUser, type StockMovement, type TaxType, type UserRole, type WarehouseInventory } from "../domain";
import { findUbigeo } from "../ubigeo-data";
import { executeModuleAction, readModuleRecords, recordSaleCashIncome, recordSaleCashRefund, recordSaleCashRefundPayment } from "./modules";

export class AppError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

let database: DatabaseSync | undefined;
let databasePath = "";
export function db(): DatabaseSync {
  const path = process.env.BOTICA_DB_PATH || resolve(process.cwd(), ".data/botica.sqlite");
  if (database && path === databasePath) return database;
  database?.close();
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  database = new DatabaseSync(path);
  databasePath = path;
  database.exec(`
    PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE COLLATE NOCASE, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS categories(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, code TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS clients(id INTEGER PRIMARY KEY AUTOINCREMENT, document TEXT UNIQUE, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sales(id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL UNIQUE, data TEXT NOT NULL, allocations TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS movements(id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS inventory_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, branch_id TEXT NOT NULL, warehouse_id TEXT NOT NULL, actor_id INTEGER, actor_name TEXT NOT NULL, product_id INTEGER NOT NULL, product_code TEXT NOT NULL, product_name TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS inventory_audit_scope ON inventory_audit(branch_id, warehouse_id, id DESC);
    CREATE TABLE IF NOT EXISTS sales_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, sale_id INTEGER NOT NULL, sale_number TEXT NOT NULL, branch_id TEXT NOT NULL, warehouse_id TEXT NOT NULL, actor_id INTEGER, actor_name TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS sales_audit_scope ON sales_audit(branch_id, warehouse_id, id DESC);
    CREATE TABLE IF NOT EXISTS purchase_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, record_id INTEGER NOT NULL, record_module TEXT NOT NULL, record_number TEXT NOT NULL, branch_id TEXT NOT NULL, warehouse_id TEXT NOT NULL, actor_id INTEGER, actor_name TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS purchase_audit_scope ON purchase_audit(branch_id, warehouse_id, id DESC);
    CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS counters(name TEXT PRIMARY KEY, value INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL COLLATE NOCASE, password_hash TEXT NOT NULL, restaurant_pin_hash TEXT, workshop_pin_hash TEXT, role TEXT NOT NULL DEFAULT 'admin', permissions TEXT NOT NULL DEFAULT '[]', read_only_permissions TEXT NOT NULL DEFAULT '[]', blocked_actions TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1, code TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS user_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id INTEGER NOT NULL REFERENCES users(id), target_user_id INTEGER NOT NULL REFERENCES users(id), action TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS login_attempts(email TEXT PRIMARY KEY, failures INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS restaurant_pin_attempts(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, failures INTEGER NOT NULL, locked_until INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS workshop_pin_attempts(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, failures INTEGER NOT NULL, locked_until INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS live_events(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS module_records(id INTEGER PRIMARY KEY AUTOINCREMENT, module TEXT NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS module_records_module ON module_records(module);
    CREATE UNIQUE INDEX IF NOT EXISTS module_default_warehouse_per_branch ON module_records(json_extract(data,'$.branchId')) WHERE module='warehouses' AND json_extract(data,'$.isDefault')=1 AND status!='archived';
    CREATE TABLE IF NOT EXISTS guide_attachments(id INTEGER PRIMARY KEY AUTOINCREMENT, guide_id INTEGER NOT NULL, branch_id TEXT NOT NULL, file_name TEXT NOT NULL, media_type TEXT NOT NULL, size INTEGER NOT NULL, content BLOB NOT NULL, uploaded_by INTEGER NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS guide_attachments_guide ON guide_attachments(guide_id, id);
    CREATE TABLE IF NOT EXISTS product_custom_field_attachments(product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, field_id TEXT NOT NULL, file_name TEXT NOT NULL, media_type TEXT NOT NULL, size INTEGER NOT NULL, content BLOB NOT NULL, uploaded_by INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(product_id,field_id));
    CREATE INDEX IF NOT EXISTS product_custom_field_attachments_product ON product_custom_field_attachments(product_id);
    CREATE TABLE IF NOT EXISTS payment_method_qrs(payment_term_id INTEGER PRIMARY KEY REFERENCES module_records(id) ON DELETE CASCADE, media_type TEXT NOT NULL, size INTEGER NOT NULL, content BLOB NOT NULL, uploaded_by INTEGER NOT NULL, updated_at TEXT NOT NULL);
  `);
  const userColumns = new Set(database.prepare("PRAGMA table_info(users)").all().map(row => String((row as Record<string, unknown>).name)));
  const migrations: [string, string][] = [
    ["role", "TEXT NOT NULL DEFAULT 'admin'"], ["restaurant_pin_hash", "TEXT"], ["workshop_pin_hash", "TEXT"], ["permissions", "TEXT NOT NULL DEFAULT '[]'"], ["read_only_permissions", "TEXT NOT NULL DEFAULT '[]'"], ["blocked_actions", "TEXT NOT NULL DEFAULT '[]'"], ["active", "INTEGER NOT NULL DEFAULT 1"],
    ["code", "TEXT NOT NULL DEFAULT ''"], ["phone", "TEXT NOT NULL DEFAULT ''"], ["created_at", "TEXT NOT NULL DEFAULT ''"], ["branch_id", "TEXT NOT NULL DEFAULT 'main'"], ["warehouse_ids", "TEXT NOT NULL DEFAULT '[]'"],
  ];
  for (const [column, definition] of migrations) if (!userColumns.has(column)) database.exec(`ALTER TABLE users ADD COLUMN ${column} ${definition}`);
  const categoryColumns = new Set(database.prepare("PRAGMA table_info(categories)").all().map(row => String((row as Record<string, unknown>).name)));
  if (!categoryColumns.has("code")) database.exec("ALTER TABLE categories ADD COLUMN code TEXT NOT NULL DEFAULT ''");
  if (!categoryColumns.has("description")) database.exec("ALTER TABLE categories ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  database.prepare("INSERT OR IGNORE INTO settings(id,data) VALUES(1,?)").run(JSON.stringify({ name: "Mi Botica", document: "", address: "", phone: "", currency: "PEN", taxRate: 18 }));
  return database;
}

export function closeDatabase() { database?.close(); database = undefined; databasePath = ""; }

function readSnapshotRows() {
  const userRows = db().prepare("SELECT id,name,email,role,permissions,read_only_permissions,blocked_actions,active,code,phone,created_at,branch_id,warehouse_ids FROM users ORDER BY id").all() as Record<string, unknown>[];
  const users = userRows.map(row => ({ ...publicUser(row), active: Number(row.active) === 1, code: String(row.code || ""), phone: String(row.phone || ""), createdAt: String(row.created_at || "") }));
  const attachments = db().prepare("SELECT id,guide_id,branch_id,file_name,media_type,size,content,uploaded_by,created_at FROM guide_attachments ORDER BY id").all().map(row => {
    const value = row as Record<string, unknown>;
    return { id: Number(value.id), guideId: Number(value.guide_id), branchId: String(value.branch_id), fileName: String(value.file_name), mediaType: String(value.media_type), size: Number(value.size), contentBase64: Buffer.from(value.content as Uint8Array).toString("base64"), uploadedBy: Number(value.uploaded_by), createdAt: String(value.created_at) };
  });
  const paymentMethodQrs = db().prepare("SELECT payment_term_id,media_type,size,content,uploaded_by,updated_at FROM payment_method_qrs ORDER BY payment_term_id").all().map(row => {
    const value = row as Record<string, unknown>;
    return { paymentTermId: Number(value.payment_term_id), mediaType: String(value.media_type), size: Number(value.size), contentBase64: Buffer.from(value.content as Uint8Array).toString("base64"), uploadedBy: Number(value.uploaded_by), updatedAt: String(value.updated_at) };
  });
  const productCustomFieldAttachments = db().prepare("SELECT product_id,field_id,file_name,media_type,size,content,uploaded_by,created_at FROM product_custom_field_attachments ORDER BY product_id,field_id").all().map(row => {
    const value = row as Record<string, unknown>;
    return { productId: Number(value.product_id), fieldId: String(value.field_id), fileName: String(value.file_name), mediaType: String(value.media_type), size: Number(value.size), contentBase64: Buffer.from(value.content as Uint8Array).toString("base64"), uploadedBy: Number(value.uploaded_by), createdAt: String(value.created_at) };
  });
  const audit = db().prepare("SELECT id,actor_id,target_user_id,action,details,created_at FROM user_audit ORDER BY id").all().map(row => {
    const value = row as Record<string, unknown>;
    let details: unknown = {};
    try { details = JSON.parse(String(value.details)); } catch { details = {}; }
    return { id: Number(value.id), actorId: Number(value.actor_id), targetUserId: Number(value.target_user_id), action: String(value.action), details, createdAt: String(value.created_at) };
  });
  return {
    format: "facturalaya-local-backup",
    version: 2,
    exportedAt: new Date().toISOString(),
    data: {
      products: all<Product>("products"),
      categories: db().prepare("SELECT id,name,code,description FROM categories ORDER BY id").all(),
      clients: all<Client>("clients"),
      sales: all<Sale>("sales"),
      saleAllocations: db().prepare("SELECT id,allocations FROM sales ORDER BY id").all().map(row => {
        const value = row as Record<string, unknown>;
        return { saleId: Number(value.id), allocations: JSON.parse(String(value.allocations)) as Allocation[] };
      }),
      movements: all<StockMovement>("movements"),
      settings: JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)),
      moduleRecords: readModuleRecords().map(record => {
        if (record.module !== "workshop") return record;
        const data = { ...record.data };
        delete data.workshopTrackingTokenHash;
        return { ...record, data };
      }),
      users,
      userAudit: audit,
      inventoryAudit: readInventoryAuditRows(null),
      salesAudit: readSalesAuditRows(null),
      purchaseAudit: readPurchaseAuditRows(null),
      guideAttachments: attachments,
      productCustomFieldAttachments,
      paymentMethodQrs,
      counters: db().prepare("SELECT name,value FROM counters ORDER BY name").all(),
    },
    excluded: ["hashes de contraseñas, PIN y enlaces públicos", "sesiones activas", "intentos de inicio de sesión y PIN"],
  };
}

export function exportSnapshot() {
  const database = db();
  database.exec("BEGIN DEFERRED");
  try {
    const snapshot = readSnapshotRows();
    database.exec("COMMIT");
    return snapshot;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

type BackupRow = Record<string, unknown>;
type RestoreSummary = { exportedAt: string; counts: Record<string, number> };
type PreparedRestore = {
  root: BackupRow;
  data: BackupRow;
  products: BackupRow[];
  categories: BackupRow[];
  clients: BackupRow[];
  sales: BackupRow[];
  allocationsBySale: Map<number, Allocation[]>;
  movements: BackupRow[];
  moduleRecords: BackupRow[];
  inventoryAudit: BackupRow[];
  salesAudit: BackupRow[];
  purchaseAudit: BackupRow[];
  guideAttachments: { row: BackupRow; content: Buffer }[];
  productCustomFieldAttachments: { row: BackupRow; content: Buffer }[];
  paymentMethodQrs: { row: BackupRow; content: Buffer }[];
  counters: BackupRow[];
  settings: BusinessSettings;
  summary: RestoreSummary;
};

function backupRows(data: BackupRow, key: string): BackupRow[] {
  const value = data[key];
  if (!Array.isArray(value) || value.length > 100_000) throw new AppError(`El respaldo no contiene una lista válida de ${key}.`);
  return value.map((row, index) => {
    try { return object(row); }
    catch { throw new AppError(`El respaldo contiene una fila inválida en ${key} (${index + 1}).`); }
  });
}
function backupId(row: BackupRow, key: string, label: string) {
  try { return id(row[key] ?? row[camelToSnake(key)]); }
  catch { throw new AppError(`${label}: identificador inválido en el respaldo.`); }
}
function camelToSnake(value: string) { return value.replace(/[A-Z]/g, letter => `_${letter.toLocaleLowerCase()}`); }
function backupString(row: BackupRow, key: string, label: string, max = 1000, required = true) { return text(row[key], label, required, max); }
function backupFinite(value: unknown, label: string, allowNegative = false) {
  if (typeof value !== "number" || !Number.isFinite(value) || (!allowNegative && value < 0)) throw new AppError(`${label}: valor inválido en el respaldo.`);
  return value;
}
function backupRowsWithUniqueIds(rows: BackupRow[], name: string) {
  const seen = new Set<number>();
  for (const row of rows) {
    const rowId = backupId(row, "id", name);
    if (seen.has(rowId)) throw new AppError(`El respaldo repite identificadores en ${name}.`);
    seen.add(rowId);
  }
  return seen;
}
function backupBinary(rows: BackupRow[], label: string, allowedTypes: readonly string[], maxBytes: number) {
  return rows.map((row, index) => {
    const encoded = backupString(row, "contentBase64", `${label} ${index + 1}`, maxBytes * 2);
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new AppError(`${label} ${index + 1}: archivo codificado inválido.`);
    const content = Buffer.from(encoded, "base64");
    const size = backupFinite(row.size, `${label} ${index + 1} · tamaño`);
    if (!size || content.length !== size || size > maxBytes || content.toString("base64") !== encoded) throw new AppError(`${label} ${index + 1}: tamaño de archivo inválido.`);
    const mediaType = backupString(row, "mediaType", `${label} ${index + 1} · tipo`, 100);
    if (!allowedTypes.includes(mediaType)) throw new AppError(`${label} ${index + 1}: tipo de archivo no permitido.`);
    const signature = mediaType === "application/pdf" ? content.subarray(0, 5).toString("ascii") === "%PDF-"
      : mediaType === "image/png" ? content.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
      : mediaType === "image/jpeg" ? content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff
      : mediaType === "image/webp" ? content.subarray(0, 4).toString("ascii") === "RIFF" && content.subarray(8, 12).toString("ascii") === "WEBP"
      : false;
    if (!signature) throw new AppError(`${label} ${index + 1}: el contenido no coincide con su tipo de archivo.`);
    if ("fileName" in row) {
      const fileName = backupString(row, "fileName", `${label} ${index + 1} · nombre`, 120);
      if (/[\\/\u0000-\u001f\u007f]/.test(fileName) || fileName === "." || fileName === "..") throw new AppError(`${label} ${index + 1}: nombre de archivo inválido.`);
      const extension = fileName.split(".").pop()?.toLowerCase();
      const matchingExtension = mediaType === "application/pdf" ? extension === "pdf" : mediaType === "image/png" ? extension === "png" : mediaType === "image/jpeg" ? ["jpg", "jpeg"].includes(extension || "") : mediaType === "image/webp" ? extension === "webp" : false;
      if (!matchingExtension) throw new AppError(`${label} ${index + 1}: extensión y contenido no coinciden.`);
    }
    return { row, content };
  });
}

function prepareRestore(value: unknown): PreparedRestore {
  const root = object(value);
  if (root.format !== "facturalaya-local-backup" || root.version !== 2) throw new AppError("Formato de respaldo no compatible. Descarga un respaldo JSON nuevo desde esta instalación.", 415);
  const exportedAt = backupString(root, "exportedAt", "Fecha del respaldo", 40);
  const data = object(root.data);
  const products = backupRows(data, "products"), categories = backupRows(data, "categories");
  const clients = backupRows(data, "clients"), sales = backupRows(data, "sales");
  const allocations = backupRows(data, "saleAllocations"), movements = backupRows(data, "movements");
  const moduleRecords = backupRows(data, "moduleRecords"), inventoryAudit = backupRows(data, "inventoryAudit");
  const salesAudit = backupRows(data, "salesAudit"), purchaseAudit = backupRows(data, "purchaseAudit");
  const guideAttachments = backupBinary(backupRows(data, "guideAttachments"), "Adjunto de guía", ["application/pdf", "image/png", "image/jpeg"], 8_000_000);
  const productCustomFieldAttachments = backupBinary(backupRows(data, "productCustomFieldAttachments"), "Adjunto de producto", ["application/pdf", "image/png", "image/jpeg", "image/webp"], 8_000_000);
  const paymentMethodQrs = backupBinary(backupRows(data, "paymentMethodQrs"), "QR de pago", ["image/png", "image/jpeg"], 500_000);
  const counters = backupRows(data, "counters");
  const productIds = backupRowsWithUniqueIds(products, "productos");
  const categoryIds = backupRowsWithUniqueIds(categories, "categorías");
  const clientIds = backupRowsWithUniqueIds(clients, "clientes");
  const saleIds = backupRowsWithUniqueIds(sales, "ventas");
  backupRowsWithUniqueIds(movements, "movimientos");
  const moduleIds = backupRowsWithUniqueIds(moduleRecords, "registros");
  backupRowsWithUniqueIds(inventoryAudit, "auditoría de inventario");
  backupRowsWithUniqueIds(salesAudit, "auditoría de ventas");
  backupRowsWithUniqueIds(purchaseAudit, "auditoría de compras");
  const categoryNames = new Set<string>(), productCodes = new Set<string>(), clientDocuments = new Set<string>();
  for (const category of categories) {
    backupString(category, "name", "Nombre de categoría", 100);
    backupString(category, "code", "Código de categoría", 20, false);
    backupString(category, "description", "Descripción de categoría", 500, false);
    const name = String(category.name).toLocaleUpperCase();
    if (categoryNames.has(name)) throw new AppError("El respaldo contiene nombres de categoría repetidos.");
    categoryNames.add(name);
  }
  for (const product of products) {
    backupString(product, "code", "Código de producto", 80);
    backupString(product, "name", "Nombre de producto", 250);
    backupString(product, "unit", "Unidad de producto", 50);
    backupFinite(product.price, "Precio del producto"); backupFinite(product.cost, "Costo del producto");
    const code = String(product.code).toLocaleUpperCase();
    if (productCodes.has(code)) throw new AppError("El respaldo contiene códigos de producto repetidos.");
    productCodes.add(code);
    const categoryId = product.categoryId;
    if (categoryId !== null && (!Number.isSafeInteger(categoryId) || !categoryIds.has(Number(categoryId)))) throw new AppError(`El producto ${String(product.name)} apunta a una categoría que no existe en el respaldo.`);
  }
  for (const client of clients) {
    backupString(client, "name", "Nombre de cliente", 250);
    const document = backupString(client, "document", "Documento de cliente", 20, false).toLocaleUpperCase();
    if (document && clientDocuments.has(document)) throw new AppError("El respaldo contiene documentos de cliente repetidos.");
    if (document) clientDocuments.add(document);
  }
  const allocationsBySale = new Map<number, Allocation[]>();
  for (const item of allocations) {
    const saleId = backupId(item, "saleId", "asignación de venta");
    if (!saleIds.has(saleId) || allocationsBySale.has(saleId) || !Array.isArray(item.allocations) || item.allocations.length > 10_000) throw new AppError("Las asignaciones de lotes del respaldo no corresponden a sus ventas.");
    const normalized = item.allocations.map((raw, index) => {
      const allocation = object(raw);
      const productId = id(allocation.productId);
      const batchId = allocation.batchId === null ? null : id(allocation.batchId);
      const quantityValue = backupFinite(allocation.quantity, `Asignación ${index + 1} · cantidad`);
      if (!productIds.has(productId) || quantityValue <= 0) throw new AppError("El respaldo contiene una asignación de venta inválida.");
      return { ...allocation, productId, batchId, quantity: quantityValue } as Allocation;
    });
    allocationsBySale.set(saleId, normalized);
  }
  if (allocationsBySale.size !== sales.length) throw new AppError("Faltan asignaciones de lotes en el respaldo de ventas.");
  for (const sale of sales) {
    backupString(sale, "number", "Número de venta", 80);
    if (sale.clientId !== null && (!Number.isSafeInteger(sale.clientId) || !clientIds.has(Number(sale.clientId)))) throw new AppError("Una venta del respaldo apunta a un cliente inexistente.");
    if (!allocationsBySale.has(backupId(sale, "id", "venta"))) throw new AppError("Faltan asignaciones de lotes para una venta.");
  }
  for (const movement of movements) {
    const productId = backupId(movement, "productId", "movimiento");
    if (!productIds.has(productId)) throw new AppError("Un movimiento del respaldo apunta a un producto inexistente.");
    backupFinite(movement.quantity, "Cantidad de movimiento");
  }
  for (const record of moduleRecords) {
    backupString(record, "module", "Módulo", 100); backupString(record, "status", "Estado", 100);
    backupString(record, "createdAt", "Fecha de creación", 50); backupString(record, "updatedAt", "Fecha de actualización", 50);
    object(record.data);
  }
  for (const [label, rows] of [["auditoría de inventario", inventoryAudit], ["auditoría de ventas", salesAudit], ["auditoría de compras", purchaseAudit]] as const) {
    for (const row of rows) {
      backupString(row, "branchId", `${label} · sucursal`, 100); backupString(row, "warehouseId", `${label} · almacén`, 100);
      backupString(row, "actorName", `${label} · responsable`, 250); backupString(row, "action", `${label} · acción`, 100);
      backupString(row, "details", `${label} · detalle`, 1000, false); backupString(row, "createdAt" in row ? "createdAt" : "date", `${label} · fecha`, 50);
    }
  }
  for (const entry of guideAttachments) {
    const guide = moduleRecords.find(record => Number(record.id) === Number(entry.row.guideId) && record.module === "guides");
    if (!guide) throw new AppError("Un archivo de guía no corresponde a una guía del respaldo.");
    if (String(entry.row.branchId) !== String(object(guide.data).branchId || "main")) throw new AppError("Un archivo de guía tiene una sucursal distinta a su guía.");
    backupString(entry.row, "branchId", "Sucursal de adjunto", 100);
  }
  const guideAttachmentIds = new Set<number>(), guideCounts = new Map<number, { count: number; bytes: number }>();
  for (const { row, content } of guideAttachments) {
    const attachmentId = backupId(row, "id", "adjunto de guía"), guideId = backupId(row, "guideId", "adjunto de guía");
    if (guideAttachmentIds.has(attachmentId)) throw new AppError("El respaldo repite identificadores de adjuntos de guía.");
    guideAttachmentIds.add(attachmentId);
    const totals = guideCounts.get(guideId) || { count: 0, bytes: 0 };
    totals.count += 1; totals.bytes += content.length;
    if (totals.count > 10 || totals.bytes > 25_000_000) throw new AppError("Los adjuntos de una guía exceden los límites permitidos.");
    guideCounts.set(guideId, totals);
  }
  const productAttachmentFields = new Set<string>(), productAttachmentBytes = new Map<number, number>();
  for (const entry of productCustomFieldAttachments) {
    const productId = backupId(entry.row, "productId", "adjunto de producto");
    if (!productIds.has(productId)) throw new AppError("Un adjunto apunta a un producto inexistente.");
    backupString(entry.row, "fieldId", "Campo de adjunto", 80);
    const key = `${productId}:${String(entry.row.fieldId)}`;
    if (productAttachmentFields.has(key)) throw new AppError("El respaldo repite adjuntos del mismo campo de producto.");
    productAttachmentFields.add(key);
    const total = (productAttachmentBytes.get(productId) || 0) + entry.content.length;
    if (total > 25_000_000) throw new AppError("Los adjuntos de un producto exceden los 25 MB permitidos.");
    productAttachmentBytes.set(productId, total);
  }
  const qrMethodIds = new Set<number>();
  for (const entry of paymentMethodQrs) {
    const methodId = backupId(entry.row, "paymentTermId", "QR de pago");
    if (!moduleIds.has(methodId) || !moduleRecords.some(record => Number(record.id) === methodId && record.module === "payment-terms")) throw new AppError("Un QR apunta a una forma de pago inexistente.");
    if (qrMethodIds.has(methodId)) throw new AppError("El respaldo repite QRs para una forma de pago.");
    qrMethodIds.add(methodId);
  }
  const counterNames = new Set<string>();
  for (const counterRow of counters) {
    const name = backupString(counterRow, "name", "Nombre de contador", 100);
    const value = counterRow.value;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new AppError("El respaldo contiene un contador inválido.");
    if (counterNames.has(name)) throw new AppError("El respaldo contiene contadores repetidos.");
    counterNames.add(name);
  }
  const settingsData = object(data.settings);
  const document = backupString(settingsData, "document", "Documento del negocio", 11, false);
  if (document && !/^\d{11}$/.test(document)) throw new AppError("El RUC del respaldo debe tener 11 dígitos.");
  const settings: BusinessSettings = {
    name: backupString(settingsData, "name", "Nombre del negocio", 250), document,
    address: backupString(settingsData, "address", "Dirección del negocio", 500, false),
    phone: backupString(settingsData, "phone", "Teléfono del negocio", 30, false),
    currency: choice(settingsData.currency, ["PEN"], "Moneda"), taxRate: number(settingsData.taxRate, "Tasa IGV", 0, 100),
  };
  if (settingsData.amazonTaxGlosa !== undefined) settings.amazonTaxGlosa = bool(settingsData.amazonTaxGlosa, "Glosa de Amazonía");
  if (settingsData.cashShiftEnabled !== undefined) settings.cashShiftEnabled = bool(settingsData.cashShiftEnabled, "Turno de caja");
  if (settingsData.productCustomFields !== undefined) settings.productCustomFields = normalizeCustomFieldDefinitions(settingsData.productCustomFields);
  if (settingsData.productCustomFieldTemplates !== undefined) settings.productCustomFieldTemplates = normalizeProductCustomFieldTemplates(settingsData.productCustomFieldTemplates);
  if (settingsData.clientCustomFields !== undefined) settings.clientCustomFields = normalizeClientCustomFieldDefinitions(settingsData.clientCustomFields);
  const branchIds = new Set([mainBranchId, ...moduleRecords.filter(record => record.module === "branches").map(record => String(record.id))]);
  if (settingsData.exchangeProfitReports !== undefined) {
    const reports = object(settingsData.exchangeProfitReports), normalized: Record<string, boolean> = {};
    for (const [branchId, enabled] of Object.entries(reports)) {
      if (!branchIds.has(branchId)) throw new AppError("Una configuración del reporte de divisas apunta a una sucursal inexistente.");
      normalized[branchId] = bool(enabled, "Reporte de divisas");
    }
    settings.exchangeProfitReports = normalized;
  }
  if (settingsData.exchangeProductsByBranch !== undefined) {
    const source = object(settingsData.exchangeProductsByBranch), normalized: Record<string, ExchangeProductMappings> = {};
    for (const [branchId, rawMapping] of Object.entries(source)) {
      if (!branchIds.has(branchId)) throw new AppError("Una asignación de divisas apunta a una sucursal inexistente.");
      const mapping = object(rawMapping), USD = id(mapping.USD), EUR = id(mapping.EUR);
      if (USD === EUR || !productIds.has(USD) || !productIds.has(EUR)) throw new AppError("Los productos vinculados a USD y EUR deben existir y ser distintos.");
      for (const previous of Object.values(normalized)) if (previous.USD === EUR || previous.EUR === USD) throw new AppError("Un producto no puede representar monedas distintas entre sucursales.");
      normalized[branchId] = { USD, EUR };
    }
    settings.exchangeProductsByBranch = normalized;
  }
  return {
    root, data, products, categories, clients, sales, allocationsBySale, movements, moduleRecords, inventoryAudit, salesAudit, purchaseAudit,
    guideAttachments, productCustomFieldAttachments, paymentMethodQrs, counters, settings,
    summary: { exportedAt, counts: { products: products.length, categories: categories.length, clients: clients.length, sales: sales.length, movements: movements.length, moduleRecords: moduleRecords.length, attachments: guideAttachments.length + productCustomFieldAttachments.length + paymentMethodQrs.length } },
  };
}

export function inspectRestoreSnapshot(value: unknown): RestoreSummary { return prepareRestore(value).summary; }

export function restoreSnapshot(value: unknown, actorId: number): { summary: RestoreSummary; recoveryFile: string } {
  const snapshot = prepareRestore(value);
  const current = JSON.stringify(exportSnapshot());
  const dbDirectory = databasePath === ":memory:" ? resolve(process.cwd(), ".data") : dirname(databasePath);
  const recoveryDirectory = resolve(dbDirectory, "restore-backups");
  mkdirSync(recoveryDirectory, { recursive: true, mode: 0o700 });
  chmodSync(recoveryDirectory, 0o700);
  const recoveryFile = `before-restore-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(4).toString("hex")}.json`;
  writeFileSync(resolve(recoveryDirectory, recoveryFile), current, { encoding: "utf8", mode: 0o600, flag: "wx" });
  transaction(() => {
    const database = db();
    database.exec("DELETE FROM guide_attachments; DELETE FROM product_custom_field_attachments; DELETE FROM payment_method_qrs; DELETE FROM inventory_audit; DELETE FROM sales_audit; DELETE FROM purchase_audit; DELETE FROM movements; DELETE FROM sales; DELETE FROM clients; DELETE FROM categories; DELETE FROM products; DELETE FROM module_records; DELETE FROM counters;");
    const insertProduct = database.prepare("INSERT INTO products(id,code,data) VALUES(?,?,?)");
    for (const row of snapshot.products) insertProduct.run(id(row.id), text(row.code, "Código", true, 80), JSON.stringify(row));
    const insertCategory = database.prepare("INSERT INTO categories(id,name,code,description) VALUES(?,?,?,?)");
    for (const row of snapshot.categories) insertCategory.run(id(row.id), text(row.name, "Categoría", true, 100), text(row.code ?? "", "Código", false, 20), text(row.description ?? "", "Descripción", false, 500));
    const insertClient = database.prepare("INSERT INTO clients(id,document,data) VALUES(?,?,?)");
    for (const row of snapshot.clients) insertClient.run(id(row.id), text(row.document ?? "", "Documento", false, 20) || null, JSON.stringify(row));
    const insertSale = database.prepare("INSERT INTO sales(id,number,data,allocations) VALUES(?,?,?,?)");
    for (const row of snapshot.sales) insertSale.run(id(row.id), text(row.number, "Número de venta", true, 80), JSON.stringify(row), JSON.stringify(snapshot.allocationsBySale.get(Number(row.id))));
    const insertMovement = database.prepare("INSERT INTO movements(id,data) VALUES(?,?)");
    for (const row of snapshot.movements) insertMovement.run(id(row.id), JSON.stringify(row));
    const insertRecord = database.prepare("INSERT INTO module_records(id,module,data,status,created_at,updated_at) VALUES(?,?,?,?,?,?)");
    for (const source of snapshot.moduleRecords) {
      const row: BackupRow = { ...source, data: { ...object(source.data) } };
      if (row.module === "workshop") delete object(row.data).workshopTrackingTokenHash;
      insertRecord.run(id(row.id), text(row.module, "Módulo", true, 100), JSON.stringify(row.data), text(row.status, "Estado", true, 100), text(row.createdAt, "Fecha de creación", true, 50), text(row.updatedAt, "Fecha de actualización", true, 50));
    }
    database.prepare("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify(snapshot.settings));
    const insertInventoryAudit = database.prepare("INSERT INTO inventory_audit(id,branch_id,warehouse_id,actor_id,actor_name,product_id,product_code,product_name,action,details,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)");
    for (const row of snapshot.inventoryAudit) insertInventoryAudit.run(id(row.id), text(row.branchId, "Sucursal", true, 100), text(row.warehouseId, "Almacén", true, 100), row.actorId === null ? null : id(row.actorId), text(row.actorName, "Responsable", true, 250), id(row.productId), text(row.productCode, "Código", true, 80), text(row.productName, "Producto", true, 250), text(row.action, "Acción", true, 100), text(row.details ?? "", "Detalle", false, 1000), text(row.date, "Fecha", true, 50));
    const insertSalesAudit = database.prepare("INSERT INTO sales_audit(id,sale_id,sale_number,branch_id,warehouse_id,actor_id,actor_name,action,details,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)");
    for (const row of snapshot.salesAudit) insertSalesAudit.run(id(row.id), id(row.saleId), text(row.saleNumber, "Documento", true, 120), text(row.branchId, "Sucursal", true, 100), text(row.warehouseId, "Almacén", true, 100), row.actorId === null ? null : id(row.actorId), text(row.actorName, "Responsable", true, 250), text(row.action, "Acción", true, 100), text(row.details ?? "", "Detalle", false, 1000), text(row.createdAt, "Fecha", true, 50));
    const insertPurchaseAudit = database.prepare("INSERT INTO purchase_audit(id,record_id,record_module,record_number,branch_id,warehouse_id,actor_id,actor_name,action,details,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)");
    for (const row of snapshot.purchaseAudit) insertPurchaseAudit.run(id(row.id), backupFinite(row.recordId, "Registro de compra"), text(row.recordModule, "Módulo", true, 100), text(row.recordNumber, "Documento", true, 120), text(row.branchId, "Sucursal", true, 100), text(row.warehouseId, "Almacén", true, 100), row.actorId === null ? null : id(row.actorId), text(row.actorName, "Responsable", true, 250), text(row.action, "Acción", true, 100), text(row.details ?? "", "Detalle", false, 1000), text(row.createdAt, "Fecha", true, 50));
    const insertGuideAttachment = database.prepare("INSERT INTO guide_attachments(id,guide_id,branch_id,file_name,media_type,size,content,uploaded_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)");
    for (const { row, content } of snapshot.guideAttachments) insertGuideAttachment.run(id(row.id), id(row.guideId), text(row.branchId, "Sucursal", true, 100), text(row.fileName, "Archivo", true, 250), text(row.mediaType, "Tipo", true, 100), content.length, content, id(row.uploadedBy), text(row.createdAt, "Fecha", true, 50));
    const insertProductAttachment = database.prepare("INSERT INTO product_custom_field_attachments(product_id,field_id,file_name,media_type,size,content,uploaded_by,created_at) VALUES(?,?,?,?,?,?,?,?)");
    for (const { row, content } of snapshot.productCustomFieldAttachments) insertProductAttachment.run(id(row.productId), text(row.fieldId, "Campo", true, 80), text(row.fileName, "Archivo", true, 250), text(row.mediaType, "Tipo", true, 100), content.length, content, id(row.uploadedBy), text(row.createdAt, "Fecha", true, 50));
    const insertQr = database.prepare("INSERT INTO payment_method_qrs(payment_term_id,media_type,size,content,uploaded_by,updated_at) VALUES(?,?,?,?,?,?)");
    for (const { row, content } of snapshot.paymentMethodQrs) insertQr.run(id(row.paymentTermId), text(row.mediaType, "Tipo", true, 100), content.length, content, id(row.uploadedBy), text(row.updatedAt, "Fecha", true, 50));
    const insertCounter = database.prepare("INSERT INTO counters(name,value) VALUES(?,?)");
    for (const row of snapshot.counters) insertCounter.run(text(row.name, "Contador", true, 100), id(row.value));
    database.prepare("INSERT INTO user_audit(actor_id,target_user_id,action,details,created_at) VALUES(?,?,?,?,?)").run(actorId, actorId, "Restauró datos del respaldo", JSON.stringify(snapshot.summary.counts), new Date().toISOString());
  });
  return { summary: snapshot.summary, recoveryFile };
}

export function transaction<T>(work: () => T): T {
  const database = db();
  database.exec("BEGIN IMMEDIATE");
  try { const result = work(); database.exec("COMMIT"); return result; }
  catch (error) {
    database.exec("ROLLBACK");
    if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) throw new AppError("Ya existe un registro con ese código, documento o nombre.", 409);
    throw error;
  }
}

type Table = "products" | "clients" | "sales" | "movements";
function all<T>(table: Table): T[] {
  return db().prepare(`SELECT data FROM ${table} ORDER BY id DESC`).all().map(row => JSON.parse(String(row.data)) as T);
}
export function readDashboardSales(branchIds: string[]): DashboardSale[] {
  const allowedBranches = new Set(branchIds);
  return all<Sale>("sales").flatMap(sale => {
    const branchId = sale.branchId || mainBranchId;
    if (!allowedBranches.has(branchId)) return [];
    return [{
      id: sale.id, number: sale.number, type: sale.type, date: sale.date,
      clientName: sale.clientName, clientDocument: sale.clientDocument,
      total: sale.total, adjustedTotal: sale.adjustedTotal, tax: sale.tax, paid: sale.paid,
      status: sale.status, sellerId: sale.sellerId, sellerName: sale.sellerName,
      paymentMethod: sale.paymentMethod,
      ...(sale.payments ? { payments: sale.payments.map(payment => ({ amount: payment.amount, method: payment.method })) } : {}),
      branchId, ...(sale.warehouseId ? { warehouseId: sale.warehouseId } : {}),
    }];
  });
}
export function readDashboardGuides(branchIds: string[]): DashboardGuide[] {
  const allowedBranches = new Set(branchIds);
  return readModuleRecords().flatMap(record => {
    if (record.module !== "guides" || record.status === "archived") return [];
    const branchId = String(record.data.branchId || mainBranchId);
    if (!allowedBranches.has(branchId)) return [];
    return [{
      id: record.id, number: String(record.data.number || `GR local #${record.id}`),
      date: typeof record.data.date === "string" ? record.data.date : record.createdAt,
      documentRole: record.data.documentRole === "carrier" ? "carrier" as const : "sender" as const,
      clientName: String(record.data.clientName || ""), destination: String(record.data.destination || ""),
      weightKg: dashboardGuideWeightKg(record.data.weight, record.data.weightUnit),
      status: record.status, branchId,
    }];
  });
}
function readInventoryAuditRows(limit: number | null = 10_000, scope: { branchId?: string; warehouseId?: string } = {}): InventoryAuditEntry[] {
  const conditions: string[] = [];
  const values: string[] = [];
  if (scope.branchId) { conditions.push("branch_id = ?"); values.push(scope.branchId); }
  if (scope.warehouseId) { conditions.push("warehouse_id = ?"); values.push(scope.warehouseId); }
  const query = `SELECT id,branch_id,warehouse_id,actor_id,actor_name,product_id,product_code,product_name,action,details,created_at FROM inventory_audit${conditions.length ? ` WHERE ${conditions.join(" AND ")}` : ""} ORDER BY id DESC${limit === null ? "" : " LIMIT ?"}`;
  const statement = db().prepare(query);
  const rows = limit === null ? statement.all(...values) : statement.all(...values, limit);
  return rows.map(row => {
    const value = row as Record<string, unknown>;
    return { id: Number(value.id), branchId: String(value.branch_id), warehouseId: String(value.warehouse_id), actorId: value.actor_id === null ? null : Number(value.actor_id), actorName: String(value.actor_name), productId: Number(value.product_id), productCode: String(value.product_code), productName: String(value.product_name), action: String(value.action), details: String(value.details), date: String(value.created_at) };
  });
}
export function readInventoryAudit(requestedBranchId: unknown, requestedWarehouseId: unknown): InventoryAuditEntry[] {
  const branchId = requestedBranchId === null || requestedBranchId === "all" ? undefined : resolveBranchId(requestedBranchId);
  const warehouseId = requestedWarehouseId === null || requestedWarehouseId === "all"
    ? undefined
    : branchId ? resolveWarehouseId(requestedWarehouseId, branchId) : undefined;
  return readInventoryAuditRows(2_000, { branchId, warehouseId });
}
function recordInventoryAudit(input: { branchId: string; warehouseId: string; actorId: number | null; actorName: string; product: Product; action: string; details: string }) {
  db().prepare("INSERT INTO inventory_audit(branch_id,warehouse_id,actor_id,actor_name,product_id,product_code,product_name,action,details,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(input.branchId, input.warehouseId, input.actorId, input.actorName, input.product.id, input.product.code, input.product.name, input.action.slice(0, 100), input.details.slice(0, 1000), timestamp());
}
function recordSalesAudit(sale: Sale, actor: SaleAuditActor, action: string, details: string, createdAt = timestamp()) {
  db().prepare("INSERT INTO sales_audit(sale_id,sale_number,branch_id,warehouse_id,actor_id,actor_name,action,details,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
    .run(sale.id, sale.number, sale.branchId || mainBranchId, sale.warehouseId || "", actor.id, actor.name.slice(0, 250), action.slice(0, 100), details.slice(0, 1000), createdAt);
}
export function readSalesAuditRows(limit: number | null = 5_000, scope: { branchId?: string; warehouseId?: string } = {}): Omit<ReceivablesAuditEvent, "branchName" | "warehouseName">[] {
  const conditions: string[] = [];
  const values: string[] = [];
  if (scope.branchId) { conditions.push("branch_id = ?"); values.push(scope.branchId); }
  if (scope.warehouseId) { conditions.push("warehouse_id = ?"); values.push(scope.warehouseId); }
  const query = `SELECT id,sale_id,sale_number,branch_id,warehouse_id,actor_id,actor_name,action,details,created_at FROM sales_audit${conditions.length ? ` WHERE ${conditions.join(" AND ")}` : ""} ORDER BY id DESC${limit === null ? "" : " LIMIT ?"}`;
  const statement = db().prepare(query);
  const rows = limit === null ? statement.all(...values) : statement.all(...values, limit);
  return rows.map(row => {
    const value = row as Record<string, unknown>;
    return { id: Number(value.id), saleId: Number(value.sale_id), saleNumber: String(value.sale_number), branchId: String(value.branch_id), warehouseId: String(value.warehouse_id), actorId: value.actor_id === null ? null : Number(value.actor_id), actorName: String(value.actor_name), action: String(value.action), details: String(value.details), createdAt: String(value.created_at) };
  });
}
function recordPurchaseAudit(record: { id: number; module: string; data: Record<string, unknown> }, actor: { id: number | null; name: string }, action: string, details: string) {
  const branchId = String(record.data.branchId || mainBranchId);
  const warehouseId = String(record.data.warehouseId || "");
  db().prepare("INSERT INTO purchase_audit(record_id,record_module,record_number,branch_id,warehouse_id,actor_id,actor_name,action,details,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
    .run(record.id, record.module, String(record.data.number || `#${record.id}`).slice(0, 120), branchId, warehouseId, actor.id, actor.name.slice(0, 250), action.slice(0, 100), details.slice(0, 1000), new Date().toISOString());
}
function recordPurchaseCatalogAudit(input: { branchId: string; warehouseId: string; actorId: number | null; actorName: string; action: string; details: string }) {
  db().prepare("INSERT INTO purchase_audit(record_id,record_module,record_number,branch_id,warehouse_id,actor_id,actor_name,action,details,created_at) VALUES(0,'purchases','Alta desde compra',?,?,?,?,?,?,?)")
    .run(input.branchId, input.warehouseId, input.actorId, input.actorName.slice(0, 250), input.action.slice(0, 100), input.details.slice(0, 1000), new Date().toISOString());
}
export function readPurchaseAuditRows(limit: number | null = 5_000, scope: { branchId?: string; warehouseId?: string } = {}): Omit<PurchaseAuditEvent, "branchName" | "warehouseName">[] {
  const conditions: string[] = [];
  const values: string[] = [];
  if (scope.branchId) { conditions.push("branch_id = ?"); values.push(scope.branchId); }
  if (scope.warehouseId) { conditions.push("warehouse_id = ?"); values.push(scope.warehouseId); }
  const query = `SELECT id,record_id,record_module,record_number,branch_id,warehouse_id,actor_id,actor_name,action,details,created_at FROM purchase_audit${conditions.length ? ` WHERE ${conditions.join(" AND ")}` : ""} ORDER BY id DESC${limit === null ? "" : " LIMIT ?"}`;
  const statement = db().prepare(query);
  const rows = limit === null ? statement.all(...values) : statement.all(...values, limit);
  return rows.map(row => {
    const value = row as Record<string, unknown>;
    return { id: Number(value.id), recordId: Number(value.record_id), recordModule: String(value.record_module), recordNumber: String(value.record_number), branchId: String(value.branch_id), warehouseId: String(value.warehouse_id), actorId: value.actor_id === null ? null : Number(value.actor_id), actorName: String(value.actor_name), action: String(value.action), details: String(value.details), createdAt: String(value.created_at) };
  });
}
export function entity<T>(table: Table, id: number, label: string): T {
  const row = db().prepare(`SELECT data FROM ${table} WHERE id=?`).get(id);
  if (!row) throw new AppError(`${label} no encontrado.`, 404);
  return JSON.parse(String(row.data)) as T;
}
export function update<T>(table: Table, id: number, value: T) { db().prepare(`UPDATE ${table} SET data=? WHERE id=?`).run(JSON.stringify(value), id); }
export function counter(name: string) {
  db().prepare("INSERT INTO counters(name,value) VALUES(?,1) ON CONFLICT(name) DO UPDATE SET value=value+1").run(name);
  return Number(db().prepare("SELECT value FROM counters WHERE name=?").get(name)!.value);
}
export function initializeCounter(name: string, firstValue: number) {
  const initial = Number.isSafeInteger(firstValue) && firstValue > 0 ? firstValue : 1;
  db().prepare("INSERT INTO counters(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=MAX(counters.value,excluded.value)").run(name, initial - 1);
}
export function setCounter(name: string, nextValue: number) {
  const initial = Number.isSafeInteger(nextValue) && nextValue > 0 ? nextValue : 1;
  db().prepare("INSERT INTO counters(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").run(name, initial - 1);
}

const mainBranchId = "main";
const branchScopedModules = new Set(["purchases", "bookings", "orders", "tables", "rooms", "room-types", "room-plan", "equipment", "workshop", "workshop-appointments", "guides", "cash", "exchange", "credit-notes", "debit-notes", "catalog", "warehouses", "daily-sales-plan", "restaurant-settings", "hotel-settings", "workshop-settings", "menu", "print-settings", "summaries"]);
const warehouseScopedModules = new Set(["purchases", "orders", "workshop", "guides", "credit-notes", "debit-notes", "daily-sales-plan", "exchange", "summaries"]);

export function resolveBranchId(value: unknown = mainBranchId): string {
  const branchId = value === undefined || value === null || value === "" ? mainBranchId : text(value, "Sucursal", true, 30);
  if (branchId === mainBranchId) return mainBranchId;
  if (!/^\d+$/.test(branchId) || !readModuleRecords().some(record => record.module === "branches" && String(record.id) === branchId && record.status !== "archived")) throw new AppError("La sucursal seleccionada no está disponible.", 404);
  return branchId;
}

export function getBranchName(branchId: string, records = readModuleRecords()): string {
  if (branchId === mainBranchId) return "Sucursal principal";
  const record = records.find(item => item.module === "branches" && String(item.id) === branchId);
  return typeof record?.data.name === "string" ? record.data.name : "Sucursal";
}

export function getBusinessIdentitySnapshot(requestedBranchId: unknown): BusinessIdentitySnapshot {
  const branchId = requestedBranchId === undefined || requestedBranchId === null || requestedBranchId === "" ? mainBranchId : text(requestedBranchId, "Sucursal", true, 30);
  const settingsRow = db().prepare("SELECT data FROM settings WHERE id=1").get() as { data: string };
  const settings = JSON.parse(settingsRow.data) as BusinessSettings;
  let branchData: Record<string, unknown> | undefined;
  if (branchId !== mainBranchId) {
    if (!/^\d+$/.test(branchId)) throw new AppError("La sucursal seleccionada no está disponible.", 404);
    const branchRow = db().prepare("SELECT data FROM module_records WHERE id=? AND module='branches' AND status!='archived'").get(Number(branchId)) as { data: string } | undefined;
    if (!branchRow) throw new AppError("La sucursal seleccionada no está disponible.", 404);
    branchData = JSON.parse(branchRow.data) as Record<string, unknown>;
  }
  const branchText = (key: string, fallback: string) => {
    const value = branchData?.[key];
    return typeof value === "string" && value.trim() ? value.trim() : fallback;
  };
  return {
    name: settings.name,
    document: settings.document,
    address: branchText("address", settings.address),
    phone: branchText("phone", settings.phone),
    branchName: branchText("name", "Sucursal principal"),
    branchCode: branchText("code", "PRINCIPAL"),
  };
}

function ensureDefaultWarehouse(branchId: string): InventoryWarehouse {
  const records = db().prepare("SELECT id,data FROM module_records WHERE module='warehouses' AND status!='archived'").all() as Record<string, unknown>[];
  const current = records.find(row => {
    try { const data = JSON.parse(String(row.data)) as Record<string, unknown>; return data.branchId === branchId && data.isDefault === true; }
    catch { return false; }
  });
  if (current) {
    const data = JSON.parse(String(current.data)) as Record<string, unknown>;
    return { id: String(current.id), branchId, name: String(data.name || "Almacén principal"), code: String(data.code || "ALM-PRINCIPAL"), isDefault: true };
  }
  const now = new Date().toISOString();
  const data = { branchId, name: "Almacén principal", code: "ALM-PRINCIPAL", isDefault: true };
  db().prepare("INSERT OR IGNORE INTO module_records(module,data,status,created_at,updated_at) VALUES('warehouses',?,'active',?,?)").run(JSON.stringify(data), now, now);
  const created = db().prepare("SELECT id,data FROM module_records WHERE module='warehouses' AND status!='archived'").all() as Record<string, unknown>[];
  const found = created.find(row => { try { const value = JSON.parse(String(row.data)) as Record<string, unknown>; return value.branchId === branchId && value.isDefault === true; } catch { return false; } });
  if (!found) throw new AppError("No se pudo inicializar el almacén principal.", 500);
  const saved = JSON.parse(String(found.data)) as Record<string, unknown>;
  return { id: String(found.id), branchId, name: String(saved.name || data.name), code: String(saved.code || data.code), isDefault: true };
}

export function resolveWarehouseId(value: unknown, branchId: string): string {
  const fallback = ensureDefaultWarehouse(branchId);
  if (value === undefined || value === null || value === "") return fallback.id;
  const warehouseId = text(value, "Almacén", true, 30);
  if (!/^\d+$/.test(warehouseId) || Number(warehouseId) <= 0) throw new AppError("El almacén seleccionado no está disponible.", 404);
  const normalizedId = String(Number(warehouseId));
  const row = db().prepare("SELECT data FROM module_records WHERE module='warehouses' AND id=? AND status!='archived'").get(Number(normalizedId)) as Record<string, unknown> | undefined;
  if (!row) throw new AppError("El almacén seleccionado no está disponible.", 404);
  const data = JSON.parse(String(row.data)) as Record<string, unknown>;
  if (data.branchId !== branchId) throw new AppError("El almacén no pertenece a la sucursal seleccionada.", 403);
  return normalizedId;
}

function aggregateInventory(warehouses: Record<string, WarehouseInventory>, fallbackCost = 0): WarehouseInventory {
  const values = Object.values(warehouses);
  const stock = values.reduce((sum, inventory) => sum + inventory.stock, 0);
  const batches = values.flatMap(inventory => Array.isArray(inventory.batches) ? inventory.batches.map(batch => ({ ...batch })) : []);
  const cost = stock > 0 ? values.reduce((sum, inventory) => sum + inventory.stock * (inventory.cost ?? fallbackCost), 0) / stock : fallbackCost;
  return { stock: Math.round(stock * 1000) / 1000, batches, cost: Math.round(cost * 10_000) / 10_000 };
}

function branchInventoryFor(product: Product, branchId: string): BranchInventory {
  const legacy = product.branchInventory?.[branchId] || (branchId === mainBranchId ? { stock: product.stock, batches: product.batches, cost: product.cost } : { stock: 0, batches: [] });
  if (legacy.warehouses) return { ...legacy, ...aggregateInventory(legacy.warehouses, legacy.cost ?? product.cost), warehouses: legacy.warehouses };
  const defaultWarehouse = ensureDefaultWarehouse(branchId);
  const warehouses = { [defaultWarehouse.id]: { stock: legacy.stock, batches: Array.isArray(legacy.batches) ? legacy.batches.map(batch => ({ ...batch })) : [], cost: legacy.cost ?? product.cost } };
  return { ...legacy, ...aggregateInventory(warehouses, legacy.cost ?? product.cost), warehouses };
}

function productAtBranch(product: Product, branchId: string): Product {
  const inventory = branchInventoryFor(product, branchId);
  const branchInventory = { ...(product.branchInventory || {}), [branchId]: inventory };
  return { ...product, branchInventory, cost: inventory.cost ?? product.cost, stock: inventory.stock, batches: inventory.batches.map(batch => ({ ...batch })) };
}

function productAtWarehouse(product: Product, branchId: string, warehouseId: string): Product {
  const branch = branchInventoryFor(product, branchId);
  const inventory = branch.warehouses?.[warehouseId] || { stock: 0, batches: [], cost: branch.cost ?? product.cost };
  const branchInventory = { ...(product.branchInventory || {}), [branchId]: branch };
  return { ...product, branchInventory, cost: inventory.cost ?? product.cost, stock: inventory.stock, batches: inventory.batches.map(batch => ({ ...batch })) };
}

export function readProductAtBranch(productId: number, requestedBranchId: unknown = mainBranchId): Product {
  const branchId = resolveBranchId(requestedBranchId);
  return productAtBranch(entity<Product>("products", productId, "Producto"), branchId);
}

export function readProductAtWarehouse(productId: number, requestedBranchId: unknown, requestedWarehouseId: unknown): Product {
  const branchId = resolveBranchId(requestedBranchId);
  const warehouseId = resolveWarehouseId(requestedWarehouseId, branchId);
  return productAtWarehouse(entity<Product>("products", productId, "Producto"), branchId, warehouseId);
}

export function readConsolidatedInventory(requestedBranchId: unknown, requestedWarehouseIds?: string[]) {
  const branchId = resolveBranchId(requestedBranchId);
  ensureDefaultWarehouse(branchId);
  const branchWarehouses = readModuleRecords().filter(record => record.module === "warehouses" && record.status !== "archived" && String(record.data.branchId || mainBranchId) === branchId);
  const allowedWarehouseIds = new Set(requestedWarehouseIds ?? branchWarehouses.map(record => String(record.id)));
  const warehouses = branchWarehouses.filter(record => allowedWarehouseIds.has(String(record.id))).map(record => ({
    id: String(record.id), name: String(record.data.name || "Almacén"),
  }));
  const products = all<Product>("products").filter(product => !product.system).map(product => {
    const branch = branchInventoryFor(product, branchId);
    const warehouseInventory = Object.fromEntries(Object.entries(branch.warehouses || {}).filter(([warehouseId]) => allowedWarehouseIds.has(warehouseId)));
    const inventory = aggregateInventory(warehouseInventory, branch.cost ?? product.cost);
    const view = { ...product, ...inventory };
    delete view.branchInventory;
    delete view.photoDataUrl;
    if (product.photoDataUrl) view.photoUrl = `/api/product-photo?id=${product.id}`;
    else delete view.photoUrl;
    return view;
  });
  return { products, warehouses };
}

function persistWarehouseInventory(product: Product, branchId: string, warehouseId: string) {
  let stored: Product | null = null;
  try { stored = entity<Product>("products", product.id, "Producto"); } catch { /* New product has no JSON payload yet. */ }
  const currentInventory = stored?.branchInventory || (typeof stored?.name === "string" ? { [mainBranchId]: { stock: stored.stock, batches: stored.batches, cost: stored.cost } } : product.branchInventory || {});
  const branchInventory = { ...currentInventory };
  const existingBranch = branchInventoryFor({ ...(stored || product), branchInventory: currentInventory } as Product, branchId);
  const warehouses = { ...(existingBranch.warehouses || {}), [warehouseId]: { stock: product.stock, batches: product.batches.map(batch => ({ ...batch })), cost: product.cost } };
  branchInventory[branchId] = { ...existingBranch, ...aggregateInventory(warehouses, existingBranch.cost ?? product.cost), warehouses };
  const mainInventory = branchInventory[mainBranchId] || { stock: 0, batches: [], cost: stored?.cost ?? product.cost };
  const saved = { ...product, branchInventory, cost: mainInventory.cost ?? stored?.cost ?? product.cost, stock: mainInventory.stock, batches: mainInventory.batches.map(batch => ({ ...batch })) };
  update("products", product.id, saved);
}

function persistBranchInventory(product: Product, branchId: string) { persistWarehouseInventory(product, branchId, ensureDefaultWarehouse(branchId).id); }

export function updateProductAtWarehouse(product: Product, branchId: string, warehouseId: string) { persistWarehouseInventory(product, branchId, warehouseId); }

export function updateProductAtBranch(product: Product, branchId: string) { persistBranchInventory(product, branchId); }

export function isExchangeProductMapped(productId: number) {
  const settings = JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)) as BusinessSettings;
  return Object.values(settings.exchangeProductsByBranch || {}).some(mapping => mapping && (mapping.USD === productId || mapping.EUR === productId));
}

function exchangeBalance(branchId: string, currency: "USD" | "EUR", warehouseId: string) {
  let stock = 0, averageCost = 0;
  const records = readModuleRecords().filter(record => record.module === "exchange" && String(record.data.branchId || mainBranchId) === branchId && resolveWarehouseId(record.data.warehouseId, branchId) === warehouseId && record.data.currency === currency && !["archived", "cancelled"].includes(record.status)).sort((a, b) => a.id - b.id);
  for (const record of records) {
    const amount = Number(record.data.amount || 0), rate = Number(record.data.rate || 0);
    if (record.data.kind === "Compra") {
      const next = stock + amount;
      averageCost = next ? (stock * averageCost + amount * rate) / next : 0;
      stock = next;
    } else {
      stock = Math.max(0, stock - amount);
      if (stock < 0.0005) { stock = 0; averageCost = 0; }
    }
  }
  return { stock: Math.round(stock * 100) / 100, averageCost: Math.round(averageCost * 10000) / 10000 };
}

function saveExchangeProductMappings(value: unknown, branchId: string) {
  const input = object(value), currentSettings = JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)) as BusinessSettings;
  const previous = currentSettings.exchangeProductsByBranch?.[branchId] || { USD: null, EUR: null };
  const next: ExchangeProductMappings = {
    USD: input.USD === null || input.USD === "" ? null : id(input.USD),
    EUR: input.EUR === null || input.EUR === "" ? null : id(input.EUR),
  };
  if (!next.USD || !next.EUR) throw new AppError("Configura un producto exclusivo para USD y otro para EUR.");
  if (next.USD && next.USD === next.EUR) throw new AppError("Asigna un producto distinto para USD y EUR.");
  for (const [otherBranchId, mapping] of Object.entries(currentSettings.exchangeProductsByBranch || {})) {
    if (otherBranchId === branchId || !mapping) continue;
    if ((mapping.USD && mapping.USD === next.EUR) || (mapping.EUR && mapping.EUR === next.USD)) throw new AppError("Un producto de divisa no puede representar monedas distintas entre sucursales.", 409);
  }
  const defaultWarehouseId = ensureDefaultWarehouse(branchId).id;
  for (const currency of ["USD", "EUR"] as const) {
    const priorId = previous[currency], nextId = next[currency];
    if (priorId && priorId !== nextId) throw new AppError(`El producto de ${currency} ya tiene movimientos vinculados y no se puede reemplazar.`, 409);
    if (!nextId || priorId) continue;
    const product = readProductAtBranch(nextId, branchId);
    if (!product.active || product.system || product.unit.toLowerCase() === "servicio" || product.managesBatches) throw new AppError(`El producto de ${currency} debe estar activo y no puede ser servicio ni controlar lotes.`);
    if (product.stock > 0 || all<StockMovement>("movements").some(movement => movement.productId === nextId && String(movement.branchId || mainBranchId) === branchId)) throw new AppError(`El producto de ${currency} debe tener saldo cero y no tener movimientos previos.`, 409);
    const balance = exchangeBalance(branchId, currency, defaultWarehouseId);
    if (balance.stock > 0) {
      stockMovement({ productId: nextId, kind: "in", quantity: balance.stock, reason: `Saldo inicial de divisa ${currency}`, warehouseId: defaultWarehouseId }, branchId, true);
      const seeded = readProductAtWarehouse(nextId, branchId, defaultWarehouseId); seeded.cost = balance.averageCost; updateProductAtWarehouse(seeded, branchId, defaultWarehouseId);
    }
  }
  const mappings = { ...(currentSettings.exchangeProductsByBranch || {}), [branchId]: next };
  db().prepare("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify({ ...currentSettings, exchangeProductsByBranch: mappings } satisfies BusinessSettings));
}

export function readState(requestedBranchId: unknown = mainBranchId, requestedWarehouseId?: unknown): AppState {
  const activeBranchId = resolveBranchId(requestedBranchId);
  const records = readModuleRecords();
  const branches: InventoryBranch[] = [
    { id: mainBranchId, name: "Sucursal principal", code: "PRINCIPAL" },
    ...records.filter(record => record.module === "branches" && record.status !== "archived").map(record => ({ id: String(record.id), name: String(record.data.name || `Sucursal ${record.id}`), code: String(record.data.code || "") })),
  ];
  for (const branch of branches) ensureDefaultWarehouse(branch.id);
  const currentRecords = readModuleRecords();
  const warehouses: InventoryWarehouse[] = currentRecords.filter(record => record.module === "warehouses" && record.status !== "archived").map(record => ({
    id: String(record.id), branchId: String(record.data.branchId || mainBranchId), name: String(record.data.name || "Almacén"), code: String(record.data.code || ""), isDefault: record.data.isDefault === true,
  }));
  const activeWarehouseId = resolveWarehouseId(requestedWarehouseId, activeBranchId);
  const exchangeProductIds = new Set(Object.values((JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)) as BusinessSettings).exchangeProductsByBranch || {}).flatMap(mapping => [mapping?.USD, mapping?.EUR]).filter((productId): productId is number => typeof productId === "number"));
  const attachmentsByProduct = new Map<number, Record<string, ProductCustomFieldAttachment>>();
  for (const row of db().prepare("SELECT product_id,field_id,file_name,media_type,size,created_at FROM product_custom_field_attachments ORDER BY field_id").all()) {
    const value = row as Record<string, unknown>;
    const productId = Number(value.product_id), fieldId = String(value.field_id);
    const attachments = attachmentsByProduct.get(productId) || {};
    attachments[fieldId] = { fileName: String(value.file_name), mediaType: String(value.media_type), size: Number(value.size), createdAt: String(value.created_at) };
    attachmentsByProduct.set(productId, attachments);
  }
  const products = all<Product>("products").filter(product => !product.system).map(product => {
    const view = productAtWarehouse(product, activeBranchId, activeWarehouseId);
    delete view.branchInventory;
    delete view.photoDataUrl;
    view.customAttachments = attachmentsByProduct.get(product.id);
    if (product.photoDataUrl) view.photoUrl = `/api/product-photo?id=${product.id}`;
    else delete view.photoUrl;
    view.exchangeProduct = exchangeProductIds.has(product.id);
    return view;
  });
  const clients = all<Client>("clients").map(client => {
    const view = { ...client };
    delete view.photoDataUrl;
    if (client.photoDataUrl) view.photoUrl = `/api/client-photo?id=${client.id}`;
    else delete view.photoUrl;
    return view;
  });
  const defaultWarehouseByBranch = new Map(warehouses.filter(warehouse => warehouse.isDefault).map(warehouse => [warehouse.branchId, warehouse.id]));
  return {
    products,
    categories: db().prepare("SELECT id,name,code,description FROM categories ORDER BY name").all() as unknown as Category[],
    clients,
    sales: all<Sale>("sales").filter(sale => (sale.branchId || mainBranchId) === activeBranchId && (sale.warehouseId || defaultWarehouseByBranch.get(sale.branchId || mainBranchId)) === activeWarehouseId),
    movements: all<StockMovement>("movements").filter(movement => (movement.branchId || mainBranchId) === activeBranchId && (movement.warehouseId || defaultWarehouseByBranch.get(movement.branchId || mainBranchId)) === activeWarehouseId),
    settings: JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)) as BusinessSettings,
    records: currentRecords.filter(record => {
      const branchId = String(record.data.branchId || mainBranchId);
      if (branchScopedModules.has(record.module) && branchId !== activeBranchId) return false;
      return !warehouseScopedModules.has(record.module) || String(record.data.warehouseId || defaultWarehouseByBranch.get(branchId)) === activeWarehouseId;
    }).map(record => {
      if (record.module !== "workshop") return record;
      const data = { ...record.data }, trackingAvailable = typeof data.workshopTrackingTokenHash === "string";
      delete data.workshopTrackingTokenHash;
      data.workshopTrackingAvailable = trackingAvailable;
      return { ...record, data };
    }),
    branches, activeBranchId, warehouses, activeWarehouseId,
  };
}

export function readPublicCatalog(slug: string) {
  const catalog = readModuleRecords().find(item => item.module === "catalog" && item.status === "active" && item.data.slug === slug);
  if (!catalog) return null;
  const branchId = String(catalog.data.branchId || mainBranchId);
  let state: AppState;
  try { state = readState(branchId); }
  catch { return null; }
  const productIds = Array.isArray(catalog.data.productIds) ? catalog.data.productIds.filter((value): value is number => typeof value === "number") : [];
  const products = state.products.filter(product => productIds.includes(product.id) && product.active && !product.exchangeProduct).map(product => ({
    id: product.id,
    name: product.name,
    brand: product.brand,
    unit: product.unit,
    price: product.price,
    priceCurrency: product.priceCurrency || "PEN",
    photoUrl: product.photoUrl ? `/api/product-photo?id=${product.id}&catalog=${encodeURIComponent(slug)}` : "",
    category: state.categories.find(category => category.id === product.categoryId)?.name || "",
  }));
  return {
    businessName: state.settings.name,
    name: String(catalog.data.name || "Catálogo"),
    slug,
    description: String(catalog.data.description || ""),
    whatsapp: String(catalog.data.whatsapp || ""),
    products,
  };
}

export function readPublicMenu(menuId: number) {
  const menu = readModuleRecords().find(item => item.id === menuId && item.module === "menu" && item.status === "active" && item.data.kind !== "combo");
  if (!menu) return null;
  const branchId = String(menu.data.branchId || mainBranchId);
  let state: AppState;
  try { state = readState(branchId); }
  catch { return null; }
  const productIds = Array.isArray(menu.data.productIds) ? menu.data.productIds.filter((value): value is number => typeof value === "number") : [];
  const products = state.products.filter(product => productIds.includes(product.id) && product.active && !product.exchangeProduct).map(product => ({
    id: product.id,
    name: product.name,
    unit: product.unit,
    price: product.price,
    priceCurrency: product.priceCurrency || "PEN",
    photoUrl: product.photoUrl ? `/api/product-photo?id=${product.id}&menu=${menu.id}` : "",
    category: state.categories.find(category => category.id === product.categoryId)?.name || "",
  }));
  const restaurantSettings = state.records.find(record => record.module === "restaurant-settings" && String(record.data.branchId || mainBranchId) === branchId);
  const exchangeRate = Number(restaurantSettings?.data.exchangeRate || 1);
  return {
    businessName: state.settings.name,
    name: String(menu.data.name || "Carta"),
    description: String(menu.data.description || ""),
    currency: restaurantSettings?.data.currency === "USD" ? "USD" as const : "PEN" as const,
    exchangeRate: exchangeRate > 0 ? exchangeRate : 1,
    products,
  };
}

export function readProductPhoto(productId: number): { bytes: Uint8Array; mediaType: string } | null {
  const product = entity<Product>("products", id(productId), "Producto");
  if (!product.photoDataUrl) return null;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(product.photoDataUrl);
  if (!match) return null;
  return { bytes: new Uint8Array(Buffer.from(match[2], "base64")), mediaType: `image/${match[1]}` };
}

export function readClientPhoto(clientId: number): { bytes: Uint8Array; mediaType: string } | null {
  const client = entity<Client>("clients", id(clientId), "Cliente");
  if (!client.photoDataUrl) return null;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(client.photoDataUrl);
  if (!match) return null;
  return { bytes: new Uint8Array(Buffer.from(match[2], "base64")), mediaType: `image/${match[1]}` };
}

export function readPublicProductPhoto(slug: string, productId: number) {
  const catalog = readModuleRecords().find(item => item.module === "catalog" && item.status === "active" && item.data.slug === slug);
  if (!catalog || !Array.isArray(catalog.data.productIds) || !catalog.data.productIds.includes(productId)) return null;
  const branchId = String(catalog.data.branchId || mainBranchId);
  const product = readState(branchId).products.find(item => item.id === productId && item.active && !item.exchangeProduct && item.photoUrl);
  return product ? readProductPhoto(productId) : null;
}

export function readPublicMenuPhoto(menuId: number, productId: number) {
  const menu = readModuleRecords().find(item => item.id === menuId && item.module === "menu" && item.status === "active" && item.data.kind !== "combo");
  if (!menu || !Array.isArray(menu.data.productIds) || !menu.data.productIds.includes(productId)) return null;
  const branchId = String(menu.data.branchId || mainBranchId);
  let state: AppState;
  try { state = readState(branchId); }
  catch { return null; }
  const product = state.products.find(item => item.id === productId && item.active && !item.exchangeProduct && item.photoUrl);
  return product ? readProductPhoto(productId) : null;
}

export function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new AppError("Datos de formulario inválidos.");
  return value as Record<string, unknown>;
}
export function text(value: unknown, label: string, required = false, max = 500): string {
  if (typeof value !== "string") { if (value === undefined && !required) return ""; throw new AppError(`${label}: texto inválido.`); }
  const result = value.trim();
  if ((required && !result) || result.length > max) throw new AppError(`${label}: completa un valor válido (máximo ${max} caracteres).`);
  return result;
}
export function number(value: unknown, label: string, min = 0, max = 1_000_000): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new AppError(`${label}: valor inválido.`);
  return value;
}
export function id(value: unknown): number { const result = number(value, "Identificador", 1, Number.MAX_SAFE_INTEGER); if (!Number.isInteger(result)) throw new AppError("Identificador inválido."); return result; }
export function choice<T extends string>(value: unknown, values: readonly T[], label: string): T {
  if (!values.includes(value as T)) throw new AppError(`${label}: opción inválida.`);
  return value as T;
}
function bool(value: unknown, label: string) { if (typeof value !== "boolean") throw new AppError(`${label}: valor inválido.`); return value; }
const units = (value: number) => Math.round(value * 1000);
const quantityTextForAudit = (value: number) => new Intl.NumberFormat("es-PE", { maximumFractionDigits: 3 }).format(value);
export function quantity(value: unknown, label = "Cantidad", min = 0) {
  const result = number(value, label, min);
  if (Math.abs(units(result) / 1000 - result) > 1e-9) throw new AppError(`${label}: usa hasta tres decimales.`);
  return units(result) / 1000;
}
export function cents(value: unknown, label = "Importe") { return Math.round(number(value, label) * 100); }
export function date(value: unknown, label: string, required = false) {
  const result = text(value, label, required, 10);
  if (!result) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(Date.parse(result)) || new Date(result).toISOString().slice(0,10) !== result) throw new AppError(`${label}: fecha inválida.`);
  return result;
}
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const timestamp = () => new Date().toISOString();
const payments: readonly PaymentMethod[] = ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin", "Crédito"];

function movement(product: Product, kind: "in" | "out", amount: number, reason: string, saleId: number | null, batchCode = "", branchId = mainBranchId, transferId?: string, counterpartBranchId?: string, unitCost = product.cost, warehouseId = ensureDefaultWarehouse(branchId).id, counterpartWarehouseId?: string, transformationId?: string, counterpartProductId?: number, movementDate?: string) {
  const result = db().prepare("INSERT INTO movements(data) VALUES('{}')").run();
  const entry: StockMovement = { id: Number(result.lastInsertRowid), productId: product.id, productName: product.name, productCode: product.code, date: movementDate || timestamp(), kind, quantity: amount, balance: product.stock, reason, saleId, batchCode, branchId, warehouseId, unitCost: Math.round(unitCost * 10_000) / 10_000, ...(transferId ? { transferId } : {}), ...(counterpartBranchId ? { counterpartBranchId } : {}), ...(counterpartWarehouseId ? { counterpartWarehouseId } : {}), ...(transformationId ? { transformationId } : {}), ...(counterpartProductId ? { counterpartProductId } : {}) };
  update("movements", entry.id, entry);
}
function movementDay(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(parsed);
}
function recalculateMovementBalances(entries: StockMovement[], expectedBalance: number) {
  if (!entries.length) return;
  const oldestRecorded = [...entries].sort((left, right) => left.id - right.id)[0];
  const signedUnits = (entry: StockMovement) => (entry.kind === "in" ? 1 : -1) * units(entry.quantity);
  const days = new Map(entries.map(entry => [entry.id, movementDay(entry.date)]));
  let balanceUnits = units(oldestRecorded.balance) - signedUnits(oldestRecorded);
  for (const entry of [...entries].sort((left, right) => (days.get(left.id) || "").localeCompare(days.get(right.id) || "") || left.id - right.id)) {
    balanceUnits += signedUnits(entry);
    const balance = balanceUnits / 1000;
    if (units(entry.balance) !== balanceUnits) update("movements", entry.id, { ...entry, balance });
  }
  if (balanceUnits !== units(expectedBalance)) throw new AppError("No se pudo reconstruir el saldo cronológico del Kardex; la recepción fue cancelada.", 409);
}
export function recalculateStockMovementBalances(productIds: number[], requestedBranchId: unknown, requestedWarehouseId: unknown) {
  const branchId = resolveBranchId(requestedBranchId), warehouseId = resolveWarehouseId(requestedWarehouseId, branchId);
  const productSet = new Set(productIds.filter(productId => Number.isSafeInteger(productId) && productId > 0));
  if (!productSet.size) return;
  const defaultWarehouseId = ensureDefaultWarehouse(branchId).id;
  const entriesByProduct = new Map<number, StockMovement[]>();
  for (const entry of all<StockMovement>("movements")) {
    if (!productSet.has(entry.productId) || (entry.branchId || mainBranchId) !== branchId || (entry.warehouseId || defaultWarehouseId) !== warehouseId) continue;
    const entries = entriesByProduct.get(entry.productId) || [];
    entries.push(entry);
    entriesByProduct.set(entry.productId, entries);
  }
  for (const productId of productSet) {
    const entries = entriesByProduct.get(productId);
    if (!entries?.length) continue;
    const product = productAtWarehouse(entity<Product>("products", productId, "Producto"), branchId, warehouseId);
    recalculateMovementBalances(entries, product.stock);
  }
}
function normalizeCustomFieldDefinitions(value: unknown): ProductCustomFieldDefinition[] {
  if (!Array.isArray(value) || value.length > 30) throw new AppError("Configura hasta 30 campos personalizados.");
  const ids = new Set<string>(), names = new Set<string>();
  return value.map((entry, index) => {
    const field = object(entry);
    const fieldId = text(field.id, `Identificador del campo ${index + 1}`, true, 80);
    const name = text(field.name, `Nombre del campo ${index + 1}`, true, 80);
    const normalizedName = name.toLocaleLowerCase();
    if (ids.has(fieldId) || names.has(normalizedName)) throw new AppError("Los campos personalizados deben tener identificadores y nombres únicos.", 409);
    ids.add(fieldId); names.add(normalizedName);
    const type = choice<ProductCustomFieldType>(field.type, ["text", "longText", "number", "select", "multiSelect", "productRelation", "boolean", "date", "attachment"], `Tipo del campo ${name}`);
    if (field.options !== undefined && !Array.isArray(field.options)) throw new AppError(`Las opciones de ${name} no son válidas.`);
    const options = type === "select" || type === "multiSelect" ? [...new Set((field.options as unknown[] | undefined || []).map((item, optionIndex) => text(item, `Opción ${optionIndex + 1} de ${name}`, true, 80)))] : [];
    if ((type === "select" || type === "multiSelect") && (!options.length || options.length > 30)) throw new AppError(`${name} requiere entre 1 y 30 opciones.`);
    const searchable = bool(field.searchable, `${name}: búsqueda`), required = bool(field.required, `${name}: obligatorio`), showAtSale = bool(field.showAtSale, `${name}: mostrar en venta`);
    return { id: fieldId, name, type, options, searchable: type === "attachment" ? false : searchable, required: type === "attachment" ? false : required, showAtSale: type === "attachment" ? false : showAtSale };
  });
}

function saveProductCustomFields(value: unknown) {
  const fields = normalizeCustomFieldDefinitions(value);
  const settings = JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)) as BusinessSettings;
  db().prepare("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify({ ...settings, productCustomFields: fields } satisfies BusinessSettings));
}

function normalizeProductCustomFieldTemplates(value: unknown): ProductCustomFieldTemplate[] {
  if (!Array.isArray(value) || value.length > 50) throw new AppError("Guarda hasta 50 plantillas de campos de productos.");
  const ids = new Set<string>(), names = new Set<string>();
  return value.map((entry, index) => {
    const template = object(entry);
    const templateId = text(template.id, `Identificador de plantilla ${index + 1}`, true, 80);
    const name = text(template.name, `Nombre de plantilla ${index + 1}`, true, 80);
    const normalizedName = name.toLocaleLowerCase();
    if (ids.has(templateId) || names.has(normalizedName)) throw new AppError("Las plantillas deben tener identificadores y nombres únicos.", 409);
    ids.add(templateId); names.add(normalizedName);
    const fields = normalizeCustomFieldDefinitions(template.fields);
    if (!fields.length) throw new AppError(`La plantilla «${name}» debe tener al menos un campo.`);
    return { id: templateId, name, fields };
  });
}

function saveProductCustomFieldTemplates(value: unknown) {
  const templates = normalizeProductCustomFieldTemplates(value);
  const settings = JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)) as BusinessSettings;
  db().prepare("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify({ ...settings, productCustomFieldTemplates: templates } satisfies BusinessSettings));
}

function normalizeClientCustomFieldDefinitions(value: unknown): ClientCustomFieldDefinition[] {
  if (!Array.isArray(value) || value.length > 30) throw new AppError("Configura hasta 30 campos personalizados de clientes.");
  const ids = new Set<string>(), names = new Set<string>();
  return value.map((entry, index) => {
    const field = object(entry);
    const fieldId = text(field.id, `Identificador del campo ${index + 1}`, true, 80);
    const name = text(field.name, `Nombre del campo ${index + 1}`, true, 80);
    const normalizedName = name.toLocaleLowerCase();
    if (ids.has(fieldId) || names.has(normalizedName)) throw new AppError("Los campos de clientes deben tener identificadores y nombres únicos.", 409);
    ids.add(fieldId); names.add(normalizedName);
    const type = choice<ClientCustomFieldType>(field.type, ["text", "longText", "number", "select", "boolean", "date"], `Tipo del campo ${name}`);
    if (field.options !== undefined && !Array.isArray(field.options)) throw new AppError(`Las opciones de ${name} no son válidas.`);
    const options = type === "select" ? [...new Set((field.options as unknown[] | undefined || []).map((item, optionIndex) => text(item, `Opción ${optionIndex + 1} de ${name}`, true, 80)))] : [];
    if (type === "select" && (!options.length || options.length > 30)) throw new AppError(`${name} requiere entre 1 y 30 opciones.`);
    return { id: fieldId, name, type, options, required: bool(field.required, `${name}: obligatorio`) };
  });
}

function saveClientCustomFields(value: unknown) {
  const fields = normalizeClientCustomFieldDefinitions(value);
  const settings = JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)) as BusinessSettings;
  db().prepare("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify({ ...settings, clientCustomFields: fields } satisfies BusinessSettings));
}


function normalizeClientCustomValues(value: unknown, fields: ClientCustomFieldDefinition[], existing?: Record<string, string | number | boolean>) {
  const source = value === undefined ? existing || {} : object(value);
  const result: Record<string, string | number | boolean> = {};
  for (const field of fields) {
    const raw = source[field.id];
    if (raw === undefined || raw === null || raw === "") {
      if (field.required) throw new AppError(`Completa el campo obligatorio «${field.name}».`);
      continue;
    }
    if (field.type === "text") result[field.id] = text(raw, field.name, true, 250);
    else if (field.type === "longText") result[field.id] = text(raw, field.name, true, 2000);
    else if (field.type === "number") result[field.id] = number(raw, field.name, 0, 1_000_000_000);
    else if (field.type === "date") result[field.id] = date(raw, field.name, true);
    else if (field.type === "select") {
      const selected = text(raw, field.name, true, 80);
      if (!field.options.includes(selected)) throw new AppError(`El valor de «${field.name}» no está en sus opciones.`);
      result[field.id] = selected;
    } else {
      if (typeof raw !== "boolean") throw new AppError(`El campo «${field.name}» debe ser Sí o No.`);
      result[field.id] = raw;
    }
  }
  return result;
}

export function normalizeClientCustomValuesInput(value: unknown, existing?: Record<string, string | number | boolean>) {
  const settings = JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)) as BusinessSettings;
  return normalizeClientCustomValues(value, settings.clientCustomFields || [], existing);
}


function normalizeProductCustomValues(value: unknown, fields: ProductCustomFieldDefinition[], existing?: Record<string, ProductCustomFieldValue>, selfProductId?: number) {
  const source = value === undefined ? existing || {} : object(value);
  const result: Record<string, ProductCustomFieldValue> = {};
  for (const field of fields) {
    if (field.type === "attachment") continue;
    const raw = source[field.id];
    if (raw === undefined || raw === null || raw === "" || (Array.isArray(raw) && raw.length === 0)) {
      if (field.required) throw new AppError(`Completa el campo obligatorio «${field.name}».`);
      continue;
    }
    if (field.type === "text") result[field.id] = text(raw, field.name, true, 250);
    else if (field.type === "longText") result[field.id] = text(raw, field.name, true, 2000);
    else if (field.type === "number") result[field.id] = number(raw, field.name, 0, 1_000_000_000);
    else if (field.type === "date") result[field.id] = date(raw, field.name, true);
    else if (field.type === "select") {
      const selected = text(raw, field.name, true, 80);
      if (!field.options.includes(selected)) throw new AppError(`El valor de «${field.name}» no está en sus opciones.`);
      result[field.id] = selected;
    } else if (field.type === "multiSelect") {
      if (!Array.isArray(raw) || raw.length > 30) throw new AppError(`El campo «${field.name}» debe contener una lista válida.`);
      const selected = [...new Set(raw.map((item, index) => text(item, `${field.name}, opción ${index + 1}`, true, 80)))];
      if (selected.some(item => !field.options.includes(item))) throw new AppError(`El campo «${field.name}» contiene una opción no permitida.`);
      if (field.required && !selected.length) throw new AppError(`Completa el campo obligatorio «${field.name}».`);
      if (selected.length) result[field.id] = selected;
    } else if (field.type === "productRelation") {
      if (!Array.isArray(raw) || raw.length > 30) throw new AppError(`El campo «${field.name}» debe contener una lista de productos válida.`);
      const productIds = [...new Set(raw.map((item, index) => {
        const id = text(item, `${field.name}, producto ${index + 1}`, true, 20);
        if (!/^\d+$/.test(id) || Number(id) === selfProductId) throw new AppError(`El campo «${field.name}» contiene un producto no válido.`);
        if (!db().prepare("SELECT 1 FROM products WHERE id=?").get(Number(id))) throw new AppError(`Uno de los productos de «${field.name}» ya no existe.`);
        return String(Number(id));
      }))];
      if (field.required && !productIds.length) throw new AppError(`Completa el campo obligatorio «${field.name}».`);
      if (productIds.length) result[field.id] = productIds;
    } else {
      if (typeof raw !== "boolean") throw new AppError(`El campo «${field.name}» debe ser Sí o No.`);
      result[field.id] = raw;
    }
  }
  return result;
}

function validateProductPhoto(value: unknown, previous?: string): string {
  if (value === undefined) return previous || "";
  if (value === "") return "";
  if (typeof value !== "string" || value.length > 360_000) throw new AppError("La foto debe ser PNG, JPG o WebP y pesar como máximo 256 KB.", 413);
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new AppError("El formato de la foto no es válido.");
  const bytes = Buffer.from(match[2], "base64"), type = match[1];
  if (!bytes.length || bytes.length > 256_000) throw new AppError("La foto debe pesar como máximo 256 KB.", 413);
  const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const webp = bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (!(type === "png" && png) && !(type === "jpeg" && jpeg) && !(type === "webp" && webp)) throw new AppError("El contenido de la foto no coincide con su formato.");
  return value;
}

function validateClientPhoto(value: unknown, previous?: string): string {
  if (value === undefined) return previous || "";
  if (value === "") return "";
  if (typeof value !== "string" || value.length > 360_000) throw new AppError("La foto del cliente debe ser PNG, JPG o WebP y pesar como máximo 256 KB.", 413);
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new AppError("El formato de la foto del cliente no es válido.");
  const bytes = Buffer.from(match[2], "base64"), type = match[1];
  if (!bytes.length || bytes.length > 256_000 || bytes.toString("base64") !== match[2]) throw new AppError("La foto del cliente debe pesar como máximo 256 KB.", 413);
  const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const webp = bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (!(type === "png" && png) && !(type === "jpeg" && jpeg) && !(type === "webp" && webp)) throw new AppError("El contenido de la foto del cliente no coincide con su formato.");
  return value;
}

function saveProduct(input: Record<string, unknown>, requestedBranchId: string, requestedWarehouseId?: unknown): Product {
  const warehouseId = resolveWarehouseId(requestedWarehouseId, requestedBranchId);
  const existingRecord = input.id === undefined ? null : entity<Product>("products", id(input.id), "Producto");
  if (existingRecord?.system) throw new AppError("Los servicios internos del sistema no se pueden editar.", 409);
  if (existingRecord && isExchangeProductMapped(existingRecord.id)) throw new AppError("Este producto está vinculado a POS Divisas y se administra desde ese módulo.", 409);
  const existing = existingRecord ? productAtWarehouse(existingRecord, requestedBranchId, warehouseId) : null;
  const categoryId = input.categoryId === null ? null : id(input.categoryId);
  if (categoryId !== null && !db().prepare("SELECT id FROM categories WHERE id=?").get(categoryId)) throw new AppError("La categoría no existe.");
  const price = cents(input.price, "Precio") / 100;
  const minPrice = cents(input.minPrice ?? existingRecord?.minPrice ?? 0, "Precio mínimo") / 100;
  const priceCurrency = choice<"PEN" | "USD">(input.priceCurrency ?? existingRecord?.priceCurrency ?? "PEN", ["PEN", "USD"], "Moneda de venta");
  if (minPrice > price) throw new AppError("El precio mínimo no puede superar el precio de venta.");
  const stock = quantity(input.stock, "Stock");
  const detraccionCode = text(input.detraccionCode ?? existingRecord?.detraccionCode ?? "", "Detracción", false, 3).trim();
  if (detraccionCode && !productDetractionOptions.some(([code]) => code === detraccionCode)) throw new AppError("Selecciona un código de detracción válido.");
  const weightKg = number(input.weightKg ?? existingRecord?.weightKg ?? 0, "Peso (Kg)", 0, 100_000);
  const icbper = bool(input.icbper ?? existingRecord?.icbper ?? false, "ICBPER");
  const taxType = choice<TaxType>(input.taxType, productTaxTypeOptions.map(([code]) => code), "Afectación IGV");
  const managesBatches = bool(input.managesBatches, "Gestión de lotes");
  const rawPresentations = input.presentations === undefined ? existingRecord?.presentations || [] : input.presentations;
  if (!Array.isArray(rawPresentations) || rawPresentations.length > 50) throw new AppError("Un producto admite hasta 50 presentaciones.");
  const rawPriceOptions = input.priceOptions === undefined ? existingRecord?.priceOptions || [] : input.priceOptions;
  if (!Array.isArray(rawPriceOptions) || rawPriceOptions.length > 50) throw new AppError("Un producto admite hasta 50 precios alternativos.");
  const multiplePrices = bool(input.multiplePrices ?? existingRecord?.multiplePrices ?? false, "Precios alternativos");
  const priceOptions: ProductPriceOption[] = [];
  const priceOptionNames = new Set<string>();
  for (const [index, raw] of rawPriceOptions.entries()) {
    const source = object(raw);
    const name = text(source.name, `Nombre de precio alternativo ${index + 1}`, true, 100).trim();
    const normalizedName = name.toLocaleUpperCase();
    if (priceOptionNames.has(normalizedName)) throw new AppError(`El nombre de precio alternativo «${name}» está repetido.`);
    priceOptionNames.add(normalizedName);
    const currentOption = existingRecord?.priceOptions?.find(item => item.id === Number(source.id));
    const optionPrice = cents(source.price, `Precio alternativo ${index + 1}`) / 100;
    if (optionPrice < minPrice) throw new AppError(`El precio alternativo «${name}» no puede ser menor al precio mínimo de ${minPrice.toFixed(2)}.`);
    priceOptions.push({ id: currentOption?.id || counter("product-price-option"), name, price: optionPrice });
  }
  const presentations: ProductPresentation[] = [];
  const presentationCodes = new Set<string>();
  const otherProducts = all<Product>("products").filter(item => item.id !== existingRecord?.id);
  const reservedCodes = new Set(otherProducts.flatMap(item => [item.code, ...(item.presentations || []).map(presentation => presentation.code)]).map(code => code.trim().toLocaleUpperCase()));
  const productCode = text(input.code, "Código", true, 80).trim();
  if (reservedCodes.has(productCode.toLocaleUpperCase())) throw new AppError("El código ya está usado por otro producto o presentación.", 409);
  for (const [index, raw] of rawPresentations.entries()) {
    const source = object(raw);
    const code = text(source.code, `Código de presentación ${index + 1}`, true, 80).trim();
    const normalizedCode = code.toLocaleUpperCase();
    if (normalizedCode === productCode.toLocaleUpperCase() || reservedCodes.has(normalizedCode) || presentationCodes.has(normalizedCode)) throw new AppError(`El código ${code} ya está asignado a otro producto o presentación.`, 409);
    presentationCodes.add(normalizedCode);
    const price = cents(source.price, `Precio de presentación ${index + 1}`) / 100;
    const minPrice = cents(source.minPrice ?? 0, `Precio mínimo de presentación ${index + 1}`) / 100;
    if (minPrice > price) throw new AppError(`El precio mínimo de ${code} no puede superar su precio de venta.`);
    const currentPresentation = existingRecord?.presentations?.find(item => item.id === Number(source.id));
    presentations.push({
      id: currentPresentation?.id || counter("presentation"),
      name: text(source.name, `Nombre de presentación ${index + 1}`, true, 100),
      code,
      unit: text(source.unit, `Unidad de presentación ${index + 1}`, true, 50),
      factor: quantity(source.factor, `Factor de conversión ${index + 1}`, 0.001),
      price,
      minPrice,
    });
  }
  if (existing && units(stock) !== units(existing.stock)) throw new AppError("Modifica el stock mediante Ingreso o Salida para conservar el kardex.");
  if (existing && managesBatches !== existing.managesBatches && (existing.stock > 0 || all<StockMovement>("movements").some(entry => entry.productId === existing.id))) throw new AppError("No se puede cambiar el control de lotes de un producto con movimientos registrados.");
  const product: Product = {
    id: existing?.id || 0, code: productCode, name: text(input.name, "Nombre", true, 250),
    unit: text(input.unit, "Unidad", true, 50), brand: text(input.brand, "Marca", false, 100), categoryId,
    price, minPrice, priceCurrency, cost: cents(input.cost, "Costo") / 100, stock,
    minStock: quantity(input.minStock, "Stock mínimo"), taxType,
    active: existing?.active ?? true, notes: text(input.notes, "Notas", false, 2000), managesBatches,
    detraccionCode, weightKg, icbper,
    batches: existing?.batches || [], branchInventory: existing?.branchInventory, presentations,
    multiplePrices, priceOptions,
    photoDataUrl: validateProductPhoto(input.photoDataUrl, existingRecord?.photoDataUrl),
    customValues: normalizeProductCustomValues(input.customValues, (JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)) as BusinessSettings).productCustomFields || [], existingRecord?.customValues, existing?.id),
  };
  if (!existing && managesBatches && stock > 0) {
    product.batches.push({ id: counter("batch"), code: text(input.batchCode, "Lote", true, 80), expiresAt: date(input.expiresAt, "Vencimiento", true), stock });
  }
  if (!existing) {
    const result = db().prepare("INSERT INTO products(code,data) VALUES(?,'{}')").run(product.code);
    product.id = Number(result.lastInsertRowid);
  } else db().prepare("UPDATE products SET code=? WHERE id=?").run(product.code, product.id);
  persistWarehouseInventory(product, requestedBranchId, warehouseId);
  if (!existing && stock > 0) movement(product, "in", stock, "Stock inicial", null, product.batches[0]?.code || "", requestedBranchId, undefined, undefined, product.cost, warehouseId);
  return product;
}

type Allocation = { productId: number; batchId: number | null; quantity: number; batchCode?: string; expiresAt?: string; unitCost?: number };
function removeStock(product: Product, amount: number, requireNotExpired: boolean, requestedBatch?: string): Allocation[] {
  if (units(product.stock) < units(amount)) throw new AppError(`Stock insuficiente para ${product.name}. Disponible: ${product.stock}.`, 409);
  const allocations: Allocation[] = [];
  if (product.managesBatches) {
    let remaining = units(amount);
    const candidates = product.batches.filter(batch => batch.stock > 0 && (!requestedBatch || batch.code === requestedBatch) && (!requireNotExpired || batch.expiresAt >= today())).sort((a, b) => a.expiresAt.localeCompare(b.expiresAt) || a.id - b.id);
    for (const batch of candidates) {
      const take = Math.min(units(batch.stock), remaining);
      if (take > 0) { batch.stock = (units(batch.stock) - take) / 1000; remaining -= take; allocations.push({ productId: product.id, batchId: batch.id, batchCode: batch.code, expiresAt: batch.expiresAt, quantity: take / 1000, unitCost: product.cost }); }
      if (remaining === 0) break;
    }
    if (remaining > 0) throw new AppError(requireNotExpired ? `No hay stock vigente suficiente en los lotes de ${product.name}.` : `Stock insuficiente en el lote seleccionado de ${product.name}.`, 409);
  } else allocations.push({ productId: product.id, batchId: null, quantity: amount, unitCost: product.cost });
  product.stock = (units(product.stock) - units(amount)) / 1000;
  return allocations;
}

export function stockMovement(input: Record<string, unknown>, requestedBranchId: unknown = input.branchId, allowExchangeProduct = false, movementUnitCost?: number, kardexDate?: string): Allocation[] {
  const branchId = resolveBranchId(requestedBranchId);
  const warehouseId = resolveWarehouseId(input.warehouseId, branchId);
  const product = productAtWarehouse(entity<Product>("products", id(input.productId), "Producto"), branchId, warehouseId);
  if (!allowExchangeProduct && isExchangeProductMapped(product.id)) throw new AppError("El inventario de moneda solo se modifica desde POS Divisas.", 409);
  if (product.system) throw new AppError("Los servicios internos no manejan inventario.", 409);
  if (!product.active) throw new AppError("El producto está archivado.");
  const kind = choice(input.kind, ["in", "out"], "Movimiento");
  const amount = quantity(input.quantity, "Cantidad", 0.001);
  const reason = text(input.reason, "Motivo", true, 300);
  const batchCode = text(input.batchCode, "Lote", false, 80);
  let allocations: Allocation[] = [];
  if (kind === "in") {
    if (product.stock + amount > 1_000_000) throw new AppError("El stock excede el límite permitido.");
    if (product.managesBatches) {
      if (!batchCode) throw new AppError("Indica el lote del ingreso.");
      const expiry = date(input.expiresAt, "Vencimiento", true);
      const batch = product.batches.find(item => item.code === batchCode);
      if (batch && batch.expiresAt !== expiry) throw new AppError("El lote existente tiene otra fecha de vencimiento.");
      if (batch) batch.stock = (units(batch.stock) + units(amount)) / 1000;
      else product.batches.push({ id: counter("batch"), code: batchCode, expiresAt: expiry, stock: amount });
    }
    product.stock = (units(product.stock) + units(amount)) / 1000;
  } else allocations = removeStock(product, amount, false, batchCode);
  persistWarehouseInventory(product, branchId, warehouseId);
  const consumedBatches = kind === "out" ? [...new Set(allocations.map(item => item.batchCode).filter((code): code is string => Boolean(code)))].join(", ") : "";
  const movementBatches = consumedBatches || batchCode;
  const movementDate = kardexDate ? date(kardexDate, "Fecha Kardex", true) : undefined;
  movement(product, kind, amount, reason, null, movementBatches, branchId, undefined, undefined, movementUnitCost ?? product.cost, warehouseId, undefined, undefined, undefined, movementDate);
  return allocations;
}

function transformStock(input: Record<string, unknown>, branchId: string, warehouseId: string): string {
  const sourceProductId = id(input.sourceProductId);
  const destinationProductId = id(input.destinationProductId);
  if (sourceProductId === destinationProductId) throw new AppError("El producto de origen y destino deben ser distintos.");
  const source = productAtWarehouse(entity<Product>("products", sourceProductId, "Producto de origen"), branchId, warehouseId);
  const destination = productAtWarehouse(entity<Product>("products", destinationProductId, "Producto de destino"), branchId, warehouseId);
  for (const product of [source, destination]) {
    if (!product.active) throw new AppError(`${product.name} está archivado.`);
    if (product.system || product.unit.toLocaleLowerCase() === "servicio") throw new AppError("Los servicios internos no se pueden transformar.", 409);
    if (isExchangeProductMapped(product.id)) throw new AppError("Los productos de moneda no se pueden transformar.", 409);
  }
  const sourceQuantity = quantity(input.sourceQuantity, "Cantidad de origen", 0.001);
  const destinationQuantity = quantity(input.destinationQuantity, "Cantidad producida", 0.001);
  if (destination.stock + destinationQuantity > 1_000_000) throw new AppError("El stock producido excede el límite permitido.");
  const reason = text(input.reason, "Motivo", true, 300);
  const sourceBatchCode = source.managesBatches ? text(input.sourceBatchCode, "Lote de origen", false, 80) : "";
  const destinationBatchCode = destination.managesBatches ? text(input.destinationBatchCode, "Lote producido", false, 80) : "";
  const destinationExpiresAt = date(input.destinationExpiresAt, "Vencimiento del lote producido", destination.managesBatches);
  if (source.managesBatches && sourceBatchCode && !source.batches.some(batch => batch.code === sourceBatchCode && batch.stock > 0 && batch.expiresAt >= today())) {
    throw new AppError("El lote de origen no tiene stock vigente disponible.", 409);
  }
  if (destination.managesBatches) {
    if (!destinationBatchCode) throw new AppError("Indica el lote producido.");
    if (destinationExpiresAt < today()) throw new AppError("El vencimiento del lote producido debe ser hoy o posterior.");
    const existingBatch = destination.batches.find(batch => batch.code === destinationBatchCode);
    if (existingBatch && existingBatch.expiresAt !== destinationExpiresAt) throw new AppError("El lote de destino ya existe con otra fecha de vencimiento.", 409);
  }

  const sourceCost = source.cost;
  const previousDestinationStock = destination.stock;
  const destinationCost = destination.cost;
  const allocations = removeStock(source, sourceQuantity, true, sourceBatchCode || undefined);
  const sourceLots = [...new Set(allocations.map(allocation => source.batches.find(batch => batch.id === allocation.batchId)?.code).filter((code): code is string => Boolean(code)))];
  if (destination.managesBatches) {
    const batch = destination.batches.find(item => item.code === destinationBatchCode);
    if (batch) batch.stock = (units(batch.stock) + units(destinationQuantity)) / 1000;
    else destination.batches.push({ id: counter("batch"), code: destinationBatchCode, expiresAt: destinationExpiresAt, stock: destinationQuantity });
  }
  destination.stock = (units(destination.stock) + units(destinationQuantity)) / 1000;
  const outputUnitCost = Math.round(sourceQuantity * sourceCost / destinationQuantity * 10_000) / 10_000;
  destination.cost = Math.round(((previousDestinationStock * destinationCost + destinationQuantity * outputUnitCost) / destination.stock) * 10_000) / 10_000;
  const transformationId = `TF-${String(counter("stock-transformation")).padStart(8, "0")}`;
  persistWarehouseInventory(source, branchId, warehouseId);
  persistWarehouseInventory(destination, branchId, warehouseId);
  movement(source, "out", sourceQuantity, `Transformación ${transformationId} · ${reason} · consumo`, null, sourceLots.join(", ") || sourceBatchCode, branchId, undefined, undefined, sourceCost, warehouseId, undefined, transformationId, destination.id);
  movement(destination, "in", destinationQuantity, `Transformación ${transformationId} · ${reason} · producción`, null, destinationBatchCode, branchId, undefined, undefined, outputUnitCost, warehouseId, undefined, transformationId, source.id);
  return transformationId;
}

function transferStock(input: Record<string, unknown>, sourceBranchId: string): string {
  const destinationBranchId = resolveBranchId(input.destinationBranchId ?? sourceBranchId);
  const productId = id(input.productId);
  const raw = entity<Product>("products", productId, "Producto");
  if (isExchangeProductMapped(productId)) throw new AppError("El inventario de moneda no se puede transferir entre sucursales.", 409);
  if (!raw.active) throw new AppError("El producto está archivado.");
  const amount = quantity(input.quantity, "Cantidad", 0.001);
  const batchCode = text(input.batchCode, "Lote", false, 80);
  const sourceWarehouseId = resolveWarehouseId(input.warehouseId, sourceBranchId);
  const destinationWarehouseId = resolveWarehouseId(input.destinationWarehouseId, destinationBranchId);
  if (destinationWarehouseId === sourceWarehouseId) throw new AppError("Elige un almacén de destino diferente.");
  const source = productAtWarehouse(raw, sourceBranchId, sourceWarehouseId);
  const destination = productAtWarehouse(raw, destinationBranchId, destinationWarehouseId);
  const sourceUnitCost = source.cost;
  const previousDestinationStock = destination.stock;
  const allocations = removeStock(source, amount, false, batchCode || undefined);
  if (source.managesBatches) {
    for (const allocation of allocations) {
      if (allocation.batchId === null) continue;
      const batch = source.batches.find(item => item.id === allocation.batchId);
      if (!batch) throw new AppError("No se encontró el lote de origen.", 409);
      let target = destination.batches.find(item => item.code === batch.code);
      if (target && target.expiresAt !== batch.expiresAt) throw new AppError("El lote de destino tiene otra fecha de vencimiento.", 409);
      if (!target) {
        target = { id: counter("batch"), code: batch.code, expiresAt: batch.expiresAt, stock: 0 };
        destination.batches.push(target);
      }
      target.stock = (units(target.stock) + units(allocation.quantity)) / 1000;
    }
  }
  destination.stock = (units(destination.stock) + units(amount)) / 1000;
  destination.cost = Math.round(((previousDestinationStock * destination.cost + amount * sourceUnitCost) / destination.stock) * 10_000) / 10_000;
  if (destination.stock > 1_000_000) throw new AppError("El stock de destino excede el límite permitido.");
  persistWarehouseInventory(source, sourceBranchId, sourceWarehouseId);
  persistWarehouseInventory(destination, destinationBranchId, destinationWarehouseId);
  const suppliedTransferId = text(input.transferId, "Referencia de transferencia", false, 80);
  const transferId = suppliedTransferId || `TR-${String(counter("stock-transfer")).padStart(8, "0")}`;
  const sourceName = getBranchName(sourceBranchId), destinationName = getBranchName(destinationBranchId);
  const transferredBatches = [...new Set(allocations.map(item => source.batches.find(batch => batch.id === item.batchId)?.code).filter((code): code is string => Boolean(code)))].join(", ");
  movement(source, "out", amount, `Transferencia ${transferId} a ${destinationName}`, null, transferredBatches || batchCode, sourceBranchId, transferId, destinationBranchId, sourceUnitCost, sourceWarehouseId, destinationWarehouseId);
  movement(destination, "in", amount, `Transferencia ${transferId} desde ${sourceName}`, null, transferredBatches || batchCode, destinationBranchId, transferId, sourceBranchId, sourceUnitCost, destinationWarehouseId, sourceWarehouseId);
  return transferId;
}

export function transferStockBetweenBranches(input: Record<string, unknown>, sourceBranchId: unknown): string {
  return transferStock(input, resolveBranchId(sourceBranchId));
}

function generateClientCode(clients: Client[]) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const existingCodes = new Set(clients.map(client => client.code?.trim().toLocaleUpperCase()).filter((code): code is string => Boolean(code)));
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = [...randomBytes(10)].map(byte => alphabet[byte % alphabet.length]).join("");
    if (!existingCodes.has(candidate)) return candidate;
  }
  throw new AppError("No se pudo generar un código interno único. Inténtalo otra vez.", 409);
}

export function saveClient(input: Record<string, unknown>): number {
  const existing = input.id === undefined ? null : entity<Client>("clients", id(input.id), "Cliente");
  const documentType = choice<Client["documentType"]>(input.documentType, ["DNI", "RUC", "CE", "Pasaporte", "Otro", "Sin documento"], "Tipo de documento");
  const document = text(input.document, "Documento", false, 20);
  if (documentType === "DNI" && !/^\d{8}$/.test(document)) throw new AppError("El DNI debe tener 8 dígitos.");
  if (documentType === "RUC" && !/^\d{11}$/.test(document)) throw new AppError("El RUC debe tener 11 dígitos.");
  if (documentType === "CE" && !/^[a-zA-Z0-9]{5,20}$/.test(document)) throw new AppError("El documento de extranjería no es válido.");
  if (documentType === "Pasaporte" && !/^[a-zA-Z0-9]{5,20}$/.test(document)) throw new AppError("El pasaporte debe tener entre 5 y 20 caracteres alfanuméricos.");
  if (documentType === "Otro" && !/^[a-zA-Z0-9-]{1,20}$/.test(document)) throw new AppError("El otro documento debe tener entre 1 y 20 caracteres alfanuméricos.");
  const defaultSourceCodes: Record<Client["documentType"], string> = { DNI: "1", RUC: "6", CE: "4", Pasaporte: "7", Otro: "A", "Sin documento": "0" };
  const documentTypeSourceCode = input.documentTypeSourceCode === undefined ? defaultSourceCodes[documentType] : text(input.documentTypeSourceCode, "Código de tipo de documento", false, 1);
  const validSourceCodes: Record<Client["documentType"], string[]> = { DNI: ["1"], RUC: ["6"], CE: ["4"], Pasaporte: ["7"], Otro: ["A", "B", "C", "D"], "Sin documento": ["0", ""] };
  if (!validSourceCodes[documentType].includes(documentTypeSourceCode)) throw new AppError("El código de tipo de documento no corresponde a su tipo.");
  const clients = all<Client>("clients");
  const requestedCode = text(input.code, "Código interno", false, 50);
  const code = requestedCode || existing?.code || generateClientCode(clients);
  if (clients.some(client => client.id !== existing?.id && client.code?.trim().toLocaleUpperCase() === code.toLocaleUpperCase())) throw new AppError("El código interno ya está asignado.", 409);
  const email = text(input.email, "Correo", false, 250);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError("Correo electrónico inválido.");
  const districtUbigeo = text(input.districtUbigeo, "Código UBIGEO", false, 6);
  const districtLocation = districtUbigeo ? findUbigeo(districtUbigeo) : undefined;
  if (districtUbigeo && !districtLocation) throw new AppError("Selecciona un distrito del catálogo de ubigeos.");
  const client: Client = { id: existing?.id || 0, name: text(input.name, "Nombre", true, 250), documentType, document: documentType === "Sin documento" ? "" : document, email, phone: text(input.phone, "Celular", false, 30), address: text(input.address, "Dirección", false, 500), district: districtLocation ? `${districtLocation.department} / ${districtLocation.province} / ${districtLocation.district}` : text(input.district, "Distrito", false, 250), districtUbigeo, notes: text(input.notes, "Notas", false, 2000), active: existing?.active ?? true, nationality: text(input.nationality, "Nacionalidad", false, 100), birthDate: date(input.birthDate, "Fecha de nacimiento"), sex: text(input.sex, "Sexo", false, 40), countryOfResidence: text(input.countryOfResidence, "País de residencia", false, 100), customValues: normalizeClientCustomValuesInput(input.customValues, existing?.customValues), photoDataUrl: validateClientPhoto(input.photoDataUrl, existing?.photoDataUrl) };
  if (!existing) client.id = Number(db().prepare("INSERT INTO clients(document,data) VALUES(?,'{}')").run(client.document || null).lastInsertRowid);
  else db().prepare("UPDATE clients SET document=? WHERE id=?").run(client.document || null, client.id);
  client.documentTypeSourceCode = documentTypeSourceCode;
  client.code = code;
  client.createdAt = existing ? existing.createdAt : timestamp();
  client.landline = text(input.landline, "Teléfono fijo", false, 30);
  client.detraccionAccount = text(input.detraccionAccount, "Cuenta de detracción", false, 50);
  update("clients", client.id, client);
  return client.id;
}

export function saleAttribution(input: Record<string, unknown>): Pick<SessionUser, "id" | "name"> | undefined {
  if (typeof input.actorId !== "number" || !Number.isSafeInteger(input.actorId) || input.actorId <= 0 || typeof input.actorName !== "string" || !input.actorName.trim()) return undefined;
  return { id: input.actorId, name: text(input.actorName, "Colaborador", true, 250) };
}

export function createSale(input: Record<string, unknown>, requestedBranchId: unknown = input.branchId, allowSystemProducts = false, recordCash = true, seller?: Pick<SessionUser, "id" | "name">, taxRateOverride?: number, allowDuplicateProducts = false, allowRestaurantSnapshot = false, allowIcbper = false, separateIcbperUnits = 0, auditActor?: SaleAuditActor): Sale {
  const branchId = resolveBranchId(requestedBranchId);
  const warehouseId = resolveWarehouseId(input.warehouseId, branchId);
  const type = choice<DocumentType>(input.type, ["01", "03", "77", "88"], "Comprobante");
  const discountPercent = number(input.discountPercent, "Descuento", 0, 100);
  const paymentTermId = input.paymentTermId === undefined || input.paymentTermId === null ? null : id(input.paymentTermId);
  const paymentTerm = paymentTermId === null ? undefined : readModuleRecords().find(item => item.module === "payment-terms" && item.id === paymentTermId);
  if (paymentTermId !== null && (!paymentTerm || paymentTerm.status !== "active")) throw new AppError("La condición de pago seleccionada no está disponible.", 409);
  const paymentMethod = choice<PaymentMethod>(paymentTerm ? paymentTerm.data.kind : input.paymentMethod, payments, "Medio de pago");
  const currency = input.currency === undefined ? (allowRestaurantSnapshot ? undefined : "PEN") : choice<"PEN" | "USD">(input.currency, ["PEN", "USD"], "Moneda del comprobante");
  const exchangeRate = currency === "USD" ? Math.round(number(input.exchangeRate, "Tipo de cambio (PEN por USD)", 0.0001, 1_000_000) * 10_000) / 10_000 : undefined;
  let sourceQuote: Sale | undefined;
  if (input.quoteId !== undefined && input.quoteId !== null && input.quoteId !== "") {
    if (!["01", "03"].includes(type)) throw new AppError("Una cotización solo se convierte en factura o boleta.");
    sourceQuote = entity<Sale>("sales", id(input.quoteId), "Cotización");
    if (sourceQuote.type !== "88" || sourceQuote.status !== "registered") throw new AppError("La cotización no está vigente.", 409);
    if ((sourceQuote.branchId || mainBranchId) !== branchId || resolveWarehouseId(sourceQuote.warehouseId, branchId) !== warehouseId) throw new AppError("La cotización pertenece a otra sucursal o almacén.", 409);
    const existingConversion = all<Sale>("sales").find(sale => sale.quoteId === sourceQuote!.id && sale.status === "registered");
    if (existingConversion) throw new AppError(`La cotización ya está vinculada a la venta ${existingConversion.number}.`, 409);
  }
  let exchangeRateDate: string | undefined;
  let exchangeRateSource: string | undefined;
  if (input.exchangeRateDate !== undefined || input.exchangeRateSource !== undefined) {
    const quoteSource = text(input.exchangeRateSource, "Origen del tipo de cambio", false, 120);
    const quoteDate = date(input.exchangeRateDate, "Fecha del tipo de cambio");
    if (Boolean(quoteSource) !== Boolean(quoteDate)) throw new AppError("La fecha y el origen de la cotización deben enviarse juntos.");
    if (quoteSource && currency !== "USD") throw new AppError("Solo se guarda una cotización para documentos USD.");
    if (quoteDate && quoteDate > today()) throw new AppError("La fecha de cotización no puede ser futura.");
    if (quoteSource && quoteDate) { exchangeRateSource = quoteSource; exchangeRateDate = quoteDate; }
  }
  const convertDocumentAmounts = currency === "USD" && !allowRestaurantSnapshot;
  const enteredPaid = cents(input.paid, "Pago recibido");
  const enteredCashReceived = input.cashReceived === undefined ? undefined : cents(input.cashReceived, "Total recibido");
  let requestedPaid = convertDocumentAmounts ? Math.round(enteredPaid * (exchangeRate || 1)) : enteredPaid;
  let cashReceived = enteredCashReceived === undefined ? undefined : convertDocumentAmounts ? Math.round(enteredCashReceived * (exchangeRate || 1)) : enteredCashReceived;
  const paymentTermDays = paymentTerm ? number(paymentTerm.data.days, "Días de crédito", 0, 3650) : 0;
  const dueDate = paymentTerm
    ? paymentMethod === "Crédito" ? date(new Date(Date.parse(`${today()}T12:00:00Z`) + paymentTermDays * 86_400_000).toISOString().slice(0, 10), "Vencimiento", true) : ""
    : date(input.dueDate, "Vencimiento");
  const notes = text(input.notes, "Observación", false, 2000);
  const clientId = input.clientId === null ? null : id(input.clientId);
  const client = clientId ? entity<Client>("clients", clientId, "Cliente") : null;
  if (client && !client.active) throw new AppError("El cliente está inactivo.");
  const clientName = client?.name || text(input.clientName, "Cliente", false, 250) || "PÚBLICO EN GENERAL";
  const clientDocument = client?.document || text(input.clientDocument, "Documento del cliente", false, 20);
  const clientAddress = client?.address || text(input.clientAddress, "Dirección del cliente", false, 500);
  const clientEmail = text(input.clientEmail === undefined ? client?.email || "" : input.clientEmail, "Correo del cliente", false, 254);
  const clientPhone = text(input.clientPhone === undefined ? client?.phone || "" : input.clientPhone, "Celular del cliente", false, 30);
  const clientDistrict = text(input.clientDistrict === undefined ? client?.district || "" : input.clientDistrict, "Distrito del cliente", false, 250);
  const clientDistrictUbigeo = text(input.clientDistrictUbigeo === undefined ? client?.districtUbigeo || "" : input.clientDistrictUbigeo, "UBIGEO del cliente", false, 6);
  if (clientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail)) throw new AppError("Correo electrónico inválido.");
  if (clientDistrictUbigeo && (!/^\d{6}$/.test(clientDistrictUbigeo) || !findUbigeo(clientDistrictUbigeo))) throw new AppError("Selecciona un distrito del catálogo de ubigeos.");
  if (type === "01" && !/^\d{11}$/.test(clientDocument)) throw new AppError("La factura requiere un cliente con RUC de 11 dígitos.");
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 500) throw new AppError("Agrega entre 1 y 500 productos al documento.");
  if (!allowRestaurantSnapshot && input.items.some(value => { const line = object(value); return line.comboName !== undefined || line.comboId !== undefined; })) throw new AppError("Los combos solo se registran desde pedidos del restaurante.", 403);
  const hasUsdCatalogPrice = input.items.some(value => {
    const line = object(value);
    const product = entity<Product>("products", id(line.productId), "Producto");
    const snapshotCurrency = line.catalogPriceCurrency === "PEN" || line.catalogPriceCurrency === "USD" ? line.catalogPriceCurrency : undefined;
    return (snapshotCurrency || product.priceCurrency || "PEN") === "USD";
  });
  const priceExchangeRate = currency === "USD"
    ? exchangeRate || 0
    : hasUsdCatalogPrice ? Math.round(number(input.priceExchangeRate, "Tipo de cambio para precios USD", 0.0001, 1_000_000) * 10_000) / 10_000 : 0;
  if (hasUsdCatalogPrice && priceExchangeRate <= 0) throw new AppError("Indica el tipo de cambio PEN por USD para vender productos con precio en dólares.");
  const settings = readState().settings;
  const branchSettings = branchId === mainBranchId ? undefined : readModuleRecords().find(record => record.module === "branches" && String(record.id) === branchId);
  const storedTaxRate = branchSettings?.data.taxRate ?? settings.taxRate;
  const taxRate = taxRateOverride === undefined ? number(typeof storedTaxRate === "string" ? Number(storedTaxRate) : storedTaxRate, "IGV", 0, 100) : number(taxRateOverride, "IGV", 0, 100);
  const amazonTaxGlosa = branchSettings ? branchSettings.data.amazonTaxGlosa === "Sí" : settings.amazonTaxGlosa === true;
  const seen = new Set<number>();
  const prepared = input.items.map(value => {
    const line = object(value);
    const product = productAtWarehouse(entity<Product>("products", id(line.productId), "Producto"), branchId, warehouseId);
    if (isExchangeProductMapped(product.id)) throw new AppError("Los productos de moneda solo se operan desde POS Divisas.", 409);
    if (product.system && !allowSystemProducts) throw new AppError("Ese producto interno no está disponible para ventas manuales.", 409);
    if (!product.active) throw new AppError(`${product.name} está archivado.`);
    if (!productSupportsDirectSale(product.taxType) || (product.icbper && !allowIcbper)) throw new AppError(`${product.name}: ${taxTypeLabel(product.taxType)} no tiene cálculo disponible para este flujo local. ICBPER solo se admite en ventas directas y pedidos regulares de restaurante; las operaciones gratuitas siguen pendientes.`);
    if (seen.has(product.id) && !allowDuplicateProducts) throw new AppError("Un producto aparece repetido. Ajusta su cantidad en una sola línea.");
    seen.add(product.id);
    const amount = quantity(line.quantity, "Cantidad", 0.001);
    const presentation = line.presentationId === undefined || line.presentationId === null || line.presentationId === ""
      ? undefined
      : product.presentations?.find(item => item.id === id(line.presentationId));
    if (line.presentationId !== undefined && line.presentationId !== null && line.presentationId !== "" && !presentation) throw new AppError(`La presentación seleccionada de ${product.name} ya no está disponible.`, 409);
    const hasPriceOption = line.priceOptionId !== undefined && line.priceOptionId !== null && line.priceOptionId !== "";
    if (presentation && hasPriceOption) throw new AppError("Selecciona una presentación o un precio alternativo para cada producto, no ambos.");
    const priceOption = hasPriceOption && product.multiplePrices
      ? product.priceOptions?.find(item => item.id === id(line.priceOptionId))
      : undefined;
    if (hasPriceOption && !priceOption) throw new AppError(`El precio alternativo de ${product.name} ya no está disponible.`, 409);
    const baseAmount = presentation ? quantity(amount * presentation.factor, "Cantidad convertida", 0.001) : amount;
    const catalogPriceCurrency = line.catalogPriceCurrency === "USD" || line.catalogPriceCurrency === "PEN" ? line.catalogPriceCurrency : product.priceCurrency || "PEN";
    const catalogPriceExchangeRate = catalogPriceCurrency === "USD" ? priceExchangeRate : 1;
    const hasRestaurantIcbperSnapshot = allowRestaurantSnapshot && typeof line.icbperApplies === "boolean";
    const icbperApplies = allowIcbper && (hasRestaurantIcbperSnapshot ? line.icbperApplies === true : product.icbper === true);
    const icbperUnits = icbperApplies ? baseAmount : 0;
    if (icbperUnits > 0 && !Number.isInteger(icbperUnits)) throw new AppError(`${product.name}: la cantidad de bolsas afectas a ICBPER debe ser un número entero.`);
    if (hasRestaurantIcbperSnapshot && icbperApplies && (number(line.icbperUnits, "Unidades ICBPER", 0, 1_000_000) !== icbperUnits || number(line.icbperRate, "Tarifa ICBPER", 0, 10) !== ICBPER_UNIT_RATE_PEN)) throw new AppError(`${product.name}: cambió el detalle ICBPER del pedido. Actualiza el pedido antes de cobrarlo.`, 409);
    const enteredPrice = cents(line.price, "Precio");
    const price = convertDocumentAmounts ? Math.round(enteredPrice * (exchangeRate || 1)) : enteredPrice;
    const minUnitPrice = presentation?.minPrice ?? product.minPrice ?? 0;
    const minUnitPriceInPEN = catalogPriceCurrency === "USD" ? Math.round(cents(minUnitPrice) * catalogPriceExchangeRate) : cents(minUnitPrice);
    if (price < minUnitPriceInPEN) {
      throw new AppError(`El precio de ${presentation?.name || product.name} está por debajo del mínimo permitido.`);
    }
    const lineTotal = Math.round(price * amount * (1 - discountPercent / 100));
    const icbperCents = Math.round(icbperUnits * ICBPER_UNIT_RATE_PEN * 100);
    const total = lineTotal + icbperCents;
    if (!Number.isSafeInteger(total)) throw new AppError("El importe excede el límite permitido.");
    const subtotal = product.taxType === "10" ? Math.round(lineTotal / (1 + taxRate / 100)) : lineTotal;
    const productNameById = new Map(all<Product>("products").map(item => [String(item.id), `${item.name}${item.code ? ` (${item.code})` : ""}`]));
    const customValues = Object.fromEntries((settings.productCustomFields || []).filter(field => field.showAtSale && product.customValues?.[field.id] !== undefined).map(field => {
      const value = product.customValues?.[field.id];
      const snapshot = field.type === "productRelation" && Array.isArray(value) ? value.map(id => productNameById.get(id) || `Producto #${id}`) : value;
      return [field.name, snapshot as ProductCustomFieldValue];
    }));
    const dishOptions = Array.isArray(line.dishOptions) ? line.dishOptions.map(value => object(value)).map(option => ({ groupId: text(option.groupId, "Grupo de opciones", true, 80), groupName: text(option.groupName, "Grupo de opciones", true, 80), selectionMode: choice(option.selectionMode ?? "single", ["single", "multiple", "remove"], "Tipo de selección de opción") as "single" | "multiple" | "remove", optionId: text(option.optionId, "Opción de plato", true, 80), optionName: text(option.optionName, "Opción de plato", true, 80), price: cents(option.price ?? 0, "Precio de opción") / 100, receiptMode: choice(option.receiptMode ?? "inline", ["inline", "separate"], "Presentación de opción") as "inline" | "separate" })) : [];
    const comboName = line.comboName === undefined ? undefined : text(line.comboName, "Nombre del combo", true, 120);
    const comboSelections = Array.isArray(line.comboSelections) ? line.comboSelections.map(value => text(value, "Elección del combo", true, 160)) : [];
    if (comboName && (!allowRestaurantSnapshot || !comboSelections.length)) throw new AppError("Las elecciones del combo no son válidas.", 409);
    const item: SaleItem = { productId: product.id, code: product.code, name: product.name, unit: presentation?.unit || product.unit, quantity: amount, price: price / 100, taxType: product.taxType, unitCost: Math.round(product.cost * 10_000) / 10_000, catalogPriceCurrency, ...(catalogPriceCurrency === "USD" ? { catalogPriceExchangeRate } : {}), ...(presentation ? { baseQuantity: baseAmount, presentationId: presentation.id, presentationName: presentation.name } : {}), ...(priceOption ? { priceOptionId: priceOption.id, priceOptionName: priceOption.name } : {}), ...(comboName ? { comboName, comboSelections } : {}), ...(dishOptions.length ? { dishOptions } : {}), ...(Object.keys(customValues).length ? { customValues } : {}), ...(icbperUnits ? { icbperUnits, icbperRate: ICBPER_UNIT_RATE_PEN, icbperAmount: icbperCents / 100 } : {}), subtotal: subtotal / 100, tax: (lineTotal - subtotal) / 100, total: total / 100 };
    return { product, item };
  });
  const separateIcbperUnitCount = number(separateIcbperUnits, "Unidades ICBPER adicionales", 0, 1_000_000);
  if (separateIcbperUnitCount > 0 && !allowIcbper) throw new AppError("Este flujo no admite un cargo ICBPER adicional.", 403);
  if (!Number.isInteger(separateIcbperUnitCount)) throw new AppError("Las unidades adicionales de ICBPER deben ser enteras.");
  const separateIcbperCents = Math.round(separateIcbperUnitCount * ICBPER_UNIT_RATE_PEN * 100);
  const totalCents = prepared.reduce((sum, entry) => sum + Math.round(entry.item.total * 100), separateIcbperCents);
  const baseCents = prepared.reduce((sum, entry) => sum + Math.round(entry.item.subtotal * 100), 0);
  const taxCents = prepared.reduce((sum, entry) => sum + Math.round(entry.item.tax * 100), 0);
  const icbperTotalCents = prepared.reduce((sum, entry) => sum + Math.round((entry.item.icbperAmount || 0) * 100), separateIcbperCents);
  if (!Number.isSafeInteger(totalCents) || !Number.isSafeInteger(baseCents) || !Number.isSafeInteger(taxCents) || !Number.isSafeInteger(icbperTotalCents)) throw new AppError("El total excede el límite permitido.");
  if (convertDocumentAmounts && type !== "88" && enteredPaid > 0 && enteredPaid === Math.round(totalCents / (exchangeRate || 1))) {
    requestedPaid = totalCents;
    if (enteredCashReceived === enteredPaid) cashReceived = totalCents;
  }
  if (requestedPaid > totalCents) throw new AppError("El pago recibido no puede superar el total. Registra únicamente el importe aplicado a la venta.");
  if (type === "88" && requestedPaid > 0) throw new AppError("Las cotizaciones no registran pagos.");
  if (type !== "88" && requestedPaid < totalCents && !dueDate) throw new AppError("Indica la fecha de vencimiento del saldo pendiente.");
  const rawInitialPayments = input.initialPayments;
  let splitPayments: { amountCents: number; sourceAmountCents: number; method: PaymentMethod; reference: string; cashReceivedCents?: number }[] | null = null;
  if (rawInitialPayments !== undefined) {
    if (!Array.isArray(rawInitialPayments) || rawInitialPayments.length < 2 || rawInitialPayments.length > 8) throw new AppError("Los pagos divididos requieren de 2 a 8 medios de pago.");
    if (paymentTermId !== null && paymentMethod !== "Crédito") throw new AppError("Los pagos divididos no se combinan con una condición de pago no crediticia.");
    if (input.cashReceived !== undefined) throw new AppError("En pagos divididos, indica el efectivo recibido en cada línea en efectivo.");
    splitPayments = rawInitialPayments.map((value, index) => {
      const entry = object(value);
      const method = choice<PaymentMethod>(entry.method, payments.filter(item => item !== "Crédito"), `Medio del pago ${index + 1}`);
      const enteredAmountCents = cents(entry.amount, `Importe del pago ${index + 1}`);
      if (enteredAmountCents <= 0) throw new AppError(`El pago ${index + 1} debe ser mayor que cero.`);
      const amountCents = convertDocumentAmounts ? Math.round(enteredAmountCents * (exchangeRate || 1)) : enteredAmountCents;
      const reference = text(entry.reference, `Referencia del pago ${index + 1}`, false, 200);
      let cashReceivedCents: number | undefined;
      if (method === "Efectivo") {
        const enteredCashCents = entry.cashReceived === undefined || entry.cashReceived === "" ? enteredAmountCents : cents(entry.cashReceived, `Efectivo recibido del pago ${index + 1}`);
        cashReceivedCents = convertDocumentAmounts ? Math.round(enteredCashCents * (exchangeRate || 1)) : enteredCashCents;
        if (cashReceivedCents < amountCents) throw new AppError(`El efectivo recibido en el pago ${index + 1} no cubre su importe.`);
      } else if (entry.cashReceived !== undefined && entry.cashReceived !== "") {
        throw new AppError(`El pago ${index + 1} no es en efectivo y no admite vuelto.`);
      }
      return { amountCents, sourceAmountCents: enteredAmountCents, method, reference, ...(cashReceivedCents !== undefined ? { cashReceivedCents } : {}) };
    });
    const sourceTotalCents = splitPayments.reduce((sum, entry) => sum + entry.sourceAmountCents, 0);
    if (sourceTotalCents !== enteredPaid) throw new AppError("La suma de los pagos divididos debe coincidir con el importe ingresado.");
    const splitTotalCents = splitPayments.reduce((sum, entry) => sum + entry.amountCents, 0);
    const conversionRemainder = requestedPaid - splitTotalCents;
    if (Math.abs(conversionRemainder) > splitPayments.length) throw new AppError("No se pudo cuadrar la conversión de los pagos divididos.");
    const lastPayment = splitPayments.at(-1)!;
    lastPayment.amountCents += conversionRemainder;
    if (lastPayment.amountCents <= 0) throw new AppError("El pago dividido final debe permanecer mayor que cero después de convertir la moneda.");
    if (lastPayment.cashReceivedCents !== undefined) lastPayment.cashReceivedCents += conversionRemainder;
  }
  const series = { "01": "F001", "03": "B001", "77": "NV01", "88": "C001" }[type];
  const documentNumber = `${series}-${String(counter(`document-${type}`)).padStart(8, "0")}`;
  const createdAt = timestamp();
  const initialPaymentMethod = requestedPaid
    ? splitPayments?.[0]?.method ?? choice<PaymentMethod>(paymentMethod === "Crédito" ? input.initialPaymentMethod ?? "Efectivo" : paymentMethod, payments.filter(method => method !== "Crédito"), "Medio de pago del pago inicial")
    : paymentMethod;
  let cashChange: number | undefined;
  if (splitPayments) {
    const cashEntries = splitPayments.filter(entry => entry.cashReceivedCents !== undefined);
    if (cashEntries.length) {
      cashReceived = cashEntries.reduce((sum, entry) => sum + (entry.cashReceivedCents || 0), 0);
      cashChange = cashEntries.reduce((sum, entry) => sum + (entry.cashReceivedCents || 0) - entry.amountCents, 0);
    } else cashReceived = undefined;
  } else {
    if (cashReceived !== undefined && initialPaymentMethod !== "Efectivo") throw new AppError("El total recibido y el vuelto solo aplican a pagos en efectivo.");
    if (cashReceived !== undefined && cashReceived < requestedPaid) throw new AppError("El total recibido no puede ser menor que el importe aplicado a la venta.");
    cashChange = cashReceived === undefined ? undefined : cashReceived - requestedPaid;
  }
  const initialPaymentReference = text(input.initialPaymentReference, "Referencia del pago inicial", false, 200);
  const saleId = Number(db().prepare("INSERT INTO sales(number,data,allocations) VALUES(?,'{}','[]')").run(documentNumber).lastInsertRowid);
  const allocations: Allocation[] = [];
  if (type !== "88") {
    const inventoryQuantities = new Map<number, number>();
    for (const { product, item } of prepared) {
      if (product.unit.toLowerCase() === "servicio") continue;
      inventoryQuantities.set(product.id, (inventoryQuantities.get(product.id) || 0) + (item.baseQuantity ?? item.quantity));
    }
    for (const [productId, amount] of inventoryQuantities) {
      const product = productAtWarehouse(entity<Product>("products", productId, "Producto"), branchId, warehouseId);
      const consumed = removeStock(product, amount, true);
      allocations.push(...consumed);
      persistWarehouseInventory(product, branchId, warehouseId);
      movement(product, "out", amount, `Venta ${documentNumber}`, saleId, consumed.map(part => product.batches.find(batch => batch.id === part.batchId)?.code).filter(Boolean).join(", "), branchId, undefined, undefined, product.cost, warehouseId);
    }
  }
  const paymentKind = paymentMethod === "Crédito" ? "Pago inicial" : "Cobro al emitir";
  const paymentHistory: SalePayment[] = requestedPaid <= 0 ? [] : splitPayments
    ? splitPayments.map(entry => ({ amount: entry.amountCents / 100, method: entry.method, date: createdAt, reference: entry.reference, kind: paymentKind }))
    : [{ amount: requestedPaid / 100, method: initialPaymentMethod, date: createdAt, reference: initialPaymentReference, kind: paymentKind }];
  const paymentAccounts = ["01", "03"].includes(type)
    ? readModuleRecords().filter(record => record.module === "banks" && record.status !== "archived").flatMap(record => {
      const bank = typeof record.data.bank === "string" ? record.data.bank : "";
      const holder = typeof record.data.holder === "string" ? record.data.holder : "";
      const account = typeof record.data.account === "string" ? record.data.account : "";
      const accountCurrency = typeof record.data.currency === "string" ? record.data.currency : "PEN";
      if (!bank || !holder || !account) return [];
      return [{ id: record.id, bank, holder, account, currency: accountCurrency,
        ...(typeof record.data.accountType === "string" ? { accountType: record.data.accountType } : {}),
        ...(typeof record.data.cci === "string" && record.data.cci ? { cci: record.data.cci } : {}) }];
    })
    : [];
  const sale: Sale = { id: saleId, number: documentNumber, type, date: createdAt, clientId, clientName, clientDocument, ...(client ? { clientDocumentType: client.documentType, clientDocumentTypeSourceCode: client.documentTypeSourceCode } : {}), clientAddress, ...(clientEmail ? { clientEmail } : {}), ...(clientPhone ? { clientPhone } : {}), ...(clientDistrict ? { clientDistrict } : {}), ...(clientDistrictUbigeo ? { clientDistrictUbigeo } : {}), items: prepared.map(entry => entry.item), discountPercent, subtotal: baseCents / 100, tax: taxCents / 100, total: totalCents / 100, paid: requestedPaid / 100, taxRate, amazonTaxGlosa, ...(icbperTotalCents ? { icbperTotal: icbperTotalCents / 100 } : {}), paymentMethod, status: "registered", notes, dueDate, payments: paymentHistory, branchId, warehouseId, businessSnapshot: getBusinessIdentitySnapshot(branchId), ...(cashReceived !== undefined ? { cashReceived: cashReceived / 100, cashChange: (cashChange || 0) / 100 } : {}), ...(paymentAccounts.length ? { paymentAccounts } : {}), ...(currency ? { currency, ...(exchangeRate ? { exchangeRate } : {}) } : {}), ...(exchangeRateDate && exchangeRateSource ? { exchangeRateDate, exchangeRateSource } : {}), ...(sourceQuote ? { quoteId: sourceQuote.id } : {}), ...(seller ? { sellerId: seller.id, sellerName: seller.name } : {}), ...(paymentTerm ? { paymentTerm: String(paymentTerm.data.name), paymentTermId: paymentTermId! } : {}) };
  if (recordCash) for (const payment of paymentHistory) payment.cashRecordId = recordSaleCashIncome(sale, payment.amount, choice<PaymentMethod>(payment.method, payments.filter(method => method !== "Crédito"), "Medio de pago"), payment.reference, createdAt, payment.kind);
  db().prepare("UPDATE sales SET data=?,allocations=? WHERE id=?").run(JSON.stringify(sale), JSON.stringify(allocations), sale.id);
  recordSalesAudit(sale, auditActor || { id: null, name: "Sistema" }, "Documento registrado", `Tipo ${type} · total contable S/ ${(sale.adjustedTotal ?? sale.total).toFixed(2)}.`, createdAt);
  if (requestedPaid > 0) recordSalesAudit(sale, auditActor || { id: null, name: "Sistema" }, "Pago inicial registrado", `Pago de S/ ${(requestedPaid / 100).toFixed(2)} por ${paymentHistory.map(payment => payment.method).join(" + ")}.`, createdAt);
  return sale;
}

export function cancelSale(saleId: number, requestedBranchId = mainBranchId, requestedWarehouseId?: unknown, linkedOwner?: { module: "orders" | "bookings" | "workshop"; id: number }, auditActor: SaleAuditActor = { id: null, name: "Sistema" }) {
  const sale = entity<Sale>("sales", saleId, "Venta");
  if ((sale.branchId || mainBranchId) !== requestedBranchId) throw new AppError("Documento no encontrado en esta sucursal.", 404);
  if (resolveWarehouseId(sale.warehouseId, requestedBranchId) !== resolveWarehouseId(requestedWarehouseId, requestedBranchId)) throw new AppError("Documento no encontrado en este almacén.", 404);
  if (sale.status === "cancelled") throw new AppError("El documento ya está anulado.", 409);
  if (sale.type === "88" && all<Sale>("sales").some(linkedSale => linkedSale.quoteId === sale.id && linkedSale.status === "registered")) throw new AppError("Anula primero la factura o boleta vinculada antes de anular esta cotización.", 409);
  const linkedRecords = readModuleRecords().filter(record => (record.module === "bookings" && Number(record.data.documentSaleId) === sale.id) || (record.module === "orders" && (Number(record.data.saleId) === sale.id || Array.isArray(record.data.deliverySupplementSaleIds) && record.data.deliverySupplementSaleIds.some(value => Number(value) === sale.id))) || (record.module === "workshop" && Number(record.data.documentSaleId) === sale.id));
  const expectedLinkedRecord = linkedOwner && linkedRecords.length === 1 && linkedRecords[0].module === linkedOwner.module && linkedRecords[0].id === linkedOwner.id;
  if ((linkedRecords.length > 0 && !expectedLinkedRecord) || (linkedOwner && !expectedLinkedRecord)) throw new AppError("Este comprobante está ligado a otro proceso. Ábrelo desde su módulo para anularlo junto con su origen.", 409);
  if (readModuleRecords().some(record => ["credit-notes", "debit-notes"].includes(record.module) && Number(record.data.saleId) === sale.id)) throw new AppError("Este documento tiene notas de ajuste emitidas y no se puede anular directamente.", 409);
  const row = db().prepare("SELECT allocations FROM sales WHERE id=?").get(saleId)!;
  const allocations = JSON.parse(String(row.allocations)) as Allocation[];
  const grouped = new Map<number, Allocation[]>();
  for (const allocation of allocations) grouped.set(allocation.productId, [...(grouped.get(allocation.productId) || []), allocation]);
  for (const [productId, parts] of grouped) {
    const branchId = resolveBranchId(sale.branchId || mainBranchId);
    const warehouseId = resolveWarehouseId(sale.warehouseId, branchId);
    const product = productAtWarehouse(entity<Product>("products", productId, "Producto"), branchId, warehouseId);
    let amount = 0;
    for (const part of parts) {
      amount += units(part.quantity);
      if (part.batchId !== null) {
        const batch = product.batches.find(item => item.id === part.batchId);
        if (!batch) throw new AppError("No se encontró el lote original; no se puede restaurar el stock.", 409);
        batch.stock = (units(batch.stock) + units(part.quantity)) / 1000;
      }
    }
    product.stock = (units(product.stock) + amount) / 1000;
    persistWarehouseInventory(product, branchId, warehouseId);
    const saleUnitCost = sale.items.find(item => item.productId === productId)?.unitCost;
    movement(product, "in", amount / 1000, `Anulación ${sale.number}`, sale.id, parts.map(part => product.batches.find(batch => batch.id === part.batchId)?.code).filter(Boolean).join(", "), branchId, undefined, undefined, typeof saleUnitCost === "number" ? saleUnitCost : product.cost, warehouseId);
  }
  recordSaleCashRefund(sale);
  sale.status = "cancelled";
  update("sales", sale.id, sale);
  recordSalesAudit(sale, auditActor, "Documento anulado", `Documento ${sale.number} anulado${linkedOwner ? ` desde ${linkedOwner.module} #${linkedOwner.id}` : ""}.`);
}

export function executeAction(value: unknown): ActionResult {
  const input = object(value);
  return transaction(() => {
    const branchId = resolveBranchId(input.branchId);
    const warehouseId = resolveWarehouseId(input.warehouseId, branchId);
    const actorId = typeof input.actorId === "number" && Number.isSafeInteger(input.actorId) && input.actorId > 0 ? input.actorId : null;
    const actorName = typeof input.actorName === "string" && input.actorName.trim() ? text(input.actorName, "Usuario", true, 250) : "Administrador";
    const cashRecordStartId = Number((db().prepare("SELECT COALESCE(MAX(id),0) AS id FROM module_records WHERE module='cash'").get() as Record<string, unknown>).id);
    const auditProduct = (product: Product, action: string, details: string, auditBranch = branchId, auditWarehouse = warehouseId) => recordInventoryAudit({ branchId: auditBranch, warehouseId: auditWarehouse, actorId, actorName, product, action, details });
    const saveAndAuditProduct = (productInput: Record<string, unknown>, action: string): Product => {
      const existingId = productInput.id === undefined ? null : id(productInput.id);
      const before = existingId ? readProductAtWarehouse(existingId, branchId, warehouseId) : null;
      const saved = saveProduct(productInput, branchId, warehouseId);
      const labels: [keyof Product, string][] = [["name", "nombre"], ["code", "código"], ["unit", "unidad"], ["brand", "marca"], ["categoryId", "categoría"], ["price", "precio"], ["cost", "costo"], ["minStock", "stock mínimo"], ["taxType", "IGV"], ["managesBatches", "control de lotes"], ["notes", "notas"], ["presentations", "presentaciones"]];
      const changes = before ? labels.filter(([key]) => JSON.stringify(before[key]) !== JSON.stringify(saved[key])).map(([, label]) => label) : [];
      auditProduct(saved, action, before ? changes.length ? `Campos actualizados: ${changes.join(", ")}.` : "Se guardó el producto sin cambios detectables." : "Producto creado en el catálogo.");
      return saved;
    };
    let sale: Sale | undefined;
    let clientId: number | undefined;
    let createdProduct: ActionResult["createdProduct"];
    let createdCategory: Category | undefined;
    let moduleResult: Pick<ActionResult, "sale" | "record" | "trackingToken"> = {};
    switch (input.type) {
      case "module": {
        if (input.module === "purchases" && input.operation === "createProductFromPurchase") {
          const product = saveAndAuditProduct(object(input.data), "Producto creado desde compras");
          createdProduct = { id: product.id, code: product.code, name: product.name, unit: product.unit, categoryId: product.categoryId, taxType: product.taxType, icbper: product.icbper };
          recordPurchaseCatalogAudit({ branchId, warehouseId, actorId, actorName, action: "Creó producto desde compras", details: `${product.name} · ${product.code}.` });
        } else if (input.module === "purchases" && input.operation === "createCategoryFromPurchase") {
          const data = object(input.data);
          const name = text(data.name, "Categoría", true, 100);
          const code = text(data.code, "Código", true, 20).trim();
          const description = text(data.description, "Descripción", false, 500);
          if (db().prepare("SELECT id FROM categories WHERE code=? COLLATE NOCASE AND code!=''").get(code)) throw new AppError("El código de categoría ya está usado.", 409);
          const result = db().prepare("INSERT INTO categories(name,code,description) VALUES(?,?,?)").run(name, code, description);
          createdCategory = { id: Number(result.lastInsertRowid), name, code, description };
          recordPurchaseCatalogAudit({ branchId, warehouseId, actorId, actorName, action: "Creó categoría desde compras", details: `${name} · ${code}.` });
        } else moduleResult = executeModuleAction({ ...input, branchId, warehouseId });
        break;
      }
      case "saveProduct": saveAndAuditProduct(object(input.product), "Producto guardado"); break;
      case "importProducts": {
        if (!Array.isArray(input.products) || input.products.length < 1 || input.products.length > 500) throw new AppError("Importa entre 1 y 500 productos por archivo.");
        for (const value of input.products) {
          const product = object(value);
          if (product.id !== undefined) throw new AppError("La importación solo crea productos nuevos.");
          saveAndAuditProduct(product, "Producto importado");
        }
        break;
      }
      case "importRestaurantMenu": {
        if (!Array.isArray(input.products) || input.products.length < 1 || input.products.length > 200) throw new AppError("Importa entre 1 y 200 productos para la carta.");
        const existingMenu = readModuleRecords().find(item => item.module === "menu" && item.data.kind !== "combo" && item.status !== "archived" && String(item.data.branchId || "main") === branchId);
        const menuName = text(existingMenu?.data.name ?? input.menuName, "Nombre de la carta", true, 120);
        const importedProducts: Product[] = [];
        for (const value of input.products) {
          const product = object(value);
          if (product.id !== undefined) throw new AppError("La importación solo crea productos nuevos.");
          importedProducts.push(saveAndAuditProduct(product, "Producto importado para carta"));
        }
        const existingIds = Array.isArray(existingMenu?.data.productIds)
          ? existingMenu.data.productIds.filter((value): value is number => typeof value === "number")
          : [];
        const productIds = [...new Set([...existingIds, ...importedProducts.map(product => product.id)])];
        const description = String(existingMenu?.data.description || "Importada desde Excel/CSV.");
        if (existingMenu) {
          moduleResult = executeModuleAction({ module: "menu", operation: "save", id: existingMenu.id, branchId, warehouseId, data: { ...existingMenu.data, kind: "menu", name: menuName, description, productIds } });
        } else {
          const draft = executeModuleAction({ module: "menu", operation: "save", branchId, warehouseId, data: { kind: "menu", name: menuName, description, productIds: [] } });
          if (!draft.record) throw new AppError("No se pudo preparar la carta importada.");
          moduleResult = executeModuleAction({ module: "menu", operation: "save", id: draft.record.id, branchId, warehouseId, data: { kind: "menu", name: menuName, description, productIds } });
        }
        break;
      }
      case "updateProducts": {
        if (!Array.isArray(input.products) || input.products.length < 1 || input.products.length > 500) throw new AppError("Actualiza entre 1 y 500 productos por archivo.");
        const updatedIds = new Set<number>();
        for (const value of input.products) {
          const product = object(value);
          const productId = id(product.id);
          if (updatedIds.has(productId)) throw new AppError("El archivo contiene el mismo producto más de una vez.", 409);
          updatedIds.add(productId);
          saveAndAuditProduct(product, "Producto actualizado");
        }
        break;
      }
      case "saveProductCustomFields": saveProductCustomFields(input.fields); break;
      case "saveProductCustomFieldTemplates": saveProductCustomFieldTemplates(input.templates); break;
      case "archiveProduct": { const product = entity<Product>("products", id(input.id), "Producto"); if (product.system) throw new AppError("Los servicios internos del sistema no se pueden archivar.", 409); if (isExchangeProductMapped(product.id)) throw new AppError("El producto está reservado para POS Divisas y no se puede archivar.", 409); const usedByActiveStay = readModuleRecords().some(item => item.module === "bookings" && ["reserved", "occupied"].includes(item.status) && Array.isArray(item.data.extraServices) && item.data.extraServices.some(value => typeof value === "object" && value !== null && !Array.isArray(value) && Number(value.productId) === product.id)); if (usedByActiveStay) throw new AppError("El servicio pertenece a una estadía activa; archívalo cuando termine.", 409); product.active = false; update("products", product.id, product); auditProduct(readProductAtWarehouse(product.id, branchId, warehouseId), "Producto archivado", "El producto se archivó y dejó de estar disponible para nuevas operaciones."); break; }
      case "restoreProduct": { const product = entity<Product>("products", id(input.id), "Producto"); if (product.system) throw new AppError("Los servicios internos del sistema no se pueden restaurar.", 409); if (product.active) throw new AppError("El producto ya está activo.", 409); if (isExchangeProductMapped(product.id)) throw new AppError("El producto está reservado para POS Divisas y debe reactivarse desde ese módulo.", 409); product.active = true; update("products", product.id, product); auditProduct(readProductAtWarehouse(product.id, branchId, warehouseId), "Producto restaurado", "El producto volvió a estar disponible para nuevas operaciones."); break; }
      case "stockMovement": {
        const productId = id(input.productId), kind = choice(input.kind, ["in", "out"], "Movimiento"), amount = quantity(input.quantity, "Cantidad", 0.001), reason = text(input.reason, "Motivo", true, 300);
        stockMovement(input, branchId);
        auditProduct(readProductAtWarehouse(productId, branchId, warehouseId), kind === "in" ? "Ingreso de stock" : "Salida de stock", `${quantityTextForAudit(amount)} unidades. ${reason}`);
        break;
      }
      case "transferStock": {
        const productId = id(input.productId), amount = quantity(input.quantity, "Cantidad", 0.001);
        const destinationBranchId = resolveBranchId(input.destinationBranchId ?? branchId), destinationWarehouseId = resolveWarehouseId(input.destinationWarehouseId, destinationBranchId);
        const reference = transferStock(input, branchId);
        auditProduct(readProductAtWarehouse(productId, branchId, warehouseId), "Traslado de salida", `${quantityTextForAudit(amount)} unidades · ${reference}.`, branchId, warehouseId);
        auditProduct(readProductAtWarehouse(productId, destinationBranchId, destinationWarehouseId), "Traslado de entrada", `${quantityTextForAudit(amount)} unidades · ${reference}.`, destinationBranchId, destinationWarehouseId);
        break;
      }
      case "transformStock": {
        const sourceProductId = id(input.sourceProductId), destinationProductId = id(input.destinationProductId);
        const sourceAmount = quantity(input.sourceQuantity, "Cantidad de origen", 0.001), destinationAmount = quantity(input.destinationQuantity, "Cantidad producida", 0.001);
        const reference = transformStock(input, branchId, warehouseId);
        auditProduct(readProductAtWarehouse(sourceProductId, branchId, warehouseId), "Transformación · consumo", `${quantityTextForAudit(sourceAmount)} unidades · ${reference}.`, branchId, warehouseId);
        auditProduct(readProductAtWarehouse(destinationProductId, branchId, warehouseId), "Transformación · producción", `${quantityTextForAudit(destinationAmount)} unidades · ${reference}.`, branchId, warehouseId);
        break;
      }
      case "saveExchangeProducts": saveExchangeProductMappings(input.mappings, branchId); break;
      case "activateExchangeReport": {
        const settings = JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)) as BusinessSettings;
        if (!settings.exchangeProductsByBranch?.[branchId]?.USD || !settings.exchangeProductsByBranch?.[branchId]?.EUR) throw new AppError("Vincula los productos USD y EUR antes de activar el reporte.", 409);
        if (settings.exchangeProfitReports?.[branchId]) throw new AppError("El reporte de utilidades ya está activo en esta sucursal.", 409);
        db().prepare("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify({ ...settings, exchangeProfitReports: { ...(settings.exchangeProfitReports || {}), [branchId]: true } } satisfies BusinessSettings));
        break;
      }
      case "saveCategory": {
        const name = text(input.name, "Categoría", true, 100);
        const code = text(input.code ?? "", "Código", false, 20).trim();
        const description = text(input.description ?? "", "Descripción", false, 500);
        if (code && db().prepare("SELECT id FROM categories WHERE code=? COLLATE NOCASE AND id!=? AND code!=''").get(code, input.id === undefined ? 0 : id(input.id))) throw new AppError("El código de categoría ya está usado.", 409);
        if (input.id === undefined) db().prepare("INSERT INTO categories(name,code,description) VALUES(?,?,?)").run(name, code, description);
        else if (!db().prepare("UPDATE categories SET name=?,code=CASE WHEN ?=1 THEN ? ELSE code END,description=CASE WHEN ?=1 THEN ? ELSE description END WHERE id=?").run(name, input.code === undefined ? 0 : 1, code, input.description === undefined ? 0 : 1, description, id(input.id)).changes) throw new AppError("Categoría no encontrada.", 404);
        break;
      }
      case "deleteCategory": {
        const categoryId = id(input.id);
        if (all<Product>("products").some(product => product.categoryId === categoryId)) throw new AppError("La categoría tiene productos asociados.", 409);
        if (!db().prepare("DELETE FROM categories WHERE id=?").run(categoryId).changes) throw new AppError("Categoría no encontrada.", 404);
        break;
      }
      case "saveClient": clientId = saveClient(object(input.client)); break;
      case "importClients": {
        if (!Array.isArray(input.clients) || input.clients.length < 1 || input.clients.length > 700) throw new AppError("Importa entre 1 y 700 clientes por archivo.");
        const existingDocuments = new Set(all<Client>("clients").map(client => client.document.trim().toLocaleUpperCase()).filter(Boolean));
        for (const [index, value] of input.clients.entries()) {
          const client = object(value);
          if (client.id !== undefined) throw new AppError("La importación solo crea clientes nuevos.");
          const documentType = choice<Client["documentType"]>(client.documentType, ["DNI", "RUC", "CE", "Pasaporte", "Otro", "Sin documento"], "Tipo de documento");
          const document = documentType === "Sin documento" ? "" : text(client.document, "Documento", true, 20);
          const key = document.toLocaleUpperCase();
          if (key && existingDocuments.has(key)) throw new AppError("Fila " + (index + 2) + ": el documento " + document + " ya está registrado.");
          if (key) existingDocuments.add(key);
          saveClient(client);
        }
        break;
      }
      case "saveClientCustomFields": saveClientCustomFields(input.fields); break;
      case "toggleClient": { const client = entity<Client>("clients", id(input.id), "Cliente"); client.active = !client.active; update("clients", client.id, client); break; }
      case "createSale": sale = createSale({ ...object(input.sale), warehouseId }, branchId, false, true, saleAttribution(input), undefined, false, false, true, 0, { id: actorId, name: actorName }); break;
      case "cancelSale": cancelSale(id(input.id), branchId, warehouseId, undefined, { id: actorId, name: actorName }); break;
      case "recordPayment": {
        const document = entity<Sale>("sales", id(input.id), "Venta");
        if ((document.branchId || mainBranchId) !== branchId) throw new AppError("Documento no encontrado en esta sucursal.", 404);
        if (resolveWarehouseId(document.warehouseId, branchId) !== warehouseId) throw new AppError("Documento no encontrado en este almacén.", 404);
        if (document.type === "88" || document.status === "cancelled") throw new AppError("Este documento no admite pagos.");
        const amount = cents(input.amount, "Pago");
        if (!amount || amount + Math.round(document.paid * 100) > Math.round((document.adjustedTotal ?? document.total) * 100)) throw new AppError("El pago debe ser positivo y no superar el saldo pendiente.");
        const method = choice<PaymentMethod>(input.method, payments.filter(method => method !== "Crédito"), "Medio de pago");
        const reference = text(input.reference, "Referencia del pago", false, 200);
        const history = Array.isArray(document.payments) ? document.payments : document.paid > 0 ? [{ amount: document.paid, method: document.paymentMethod === "Crédito" ? "No registrado" : document.paymentMethod, date: document.date, reference: "", kind: "Saldo anterior sin historial" }] : [];
        const paidAt = timestamp();
        document.paid = (Math.round(document.paid * 100) + amount) / 100;
        document.paymentMethod = method;
        const payment: SalePayment = { amount: amount / 100, method, date: paidAt, reference, kind: "Abono" };
        payment.cashRecordId = recordSaleCashIncome(document, payment.amount, method, reference, paidAt, payment.kind);
        document.payments = [...history, payment];
        update("sales", document.id, document);
        recordSalesAudit(document, { id: actorId, name: actorName }, "Abono registrado", `Abono de S/ ${(amount / 100).toFixed(2)} por ${method}.`, paidAt);
        break;
      }
      case "recordSaleRefund": {
        const document = entity<Sale>("sales", id(input.id), "Venta");
        if ((document.branchId || mainBranchId) !== branchId) throw new AppError("Documento no encontrado en esta sucursal.", 404);
        if (resolveWarehouseId(document.warehouseId, branchId) !== warehouseId) throw new AppError("Documento no encontrado en este almacén.", 404);
        if (document.type === "88" || document.status !== "registered") throw new AppError("Solo se pueden devolver pagos de una venta vigente.", 409);
        if (input.confirmed !== true) throw new AppError("Confirma que devolución ya se realizó fuera de la aplicación.", 409);
        if (!readModuleRecords().some(item => item.module === "credit-notes" && item.status === "registered" && Number(item.data.saleId) === document.id)) throw new AppError("Registra una nota de crédito antes de devolver saldo al cliente.", 409);
        const amount = cents(input.amount, "Devolución");
        const paidCents = cents(document.paid, "Pagado");
        const totalCents = cents(document.adjustedTotal ?? document.total, "Total ajustado");
        const refundableCents = paidCents - totalCents;
        if (amount <= 0 || refundableCents <= 0 || amount > refundableCents) throw new AppError("La devolución debe ser positiva y no superar el saldo a favor del cliente.", 409);
        const method = choice<PaymentMethod>(input.method, payments.filter(method => method !== "Crédito"), "Medio de devolución");
        const reference = text(input.reference, "Referencia de devolución", false, 200);
        const paidAt = timestamp();
        const history = Array.isArray(document.payments) ? document.payments : document.paid > 0 ? [{ amount: document.paid, method: document.paymentMethod === "Crédito" ? "No registrado" : document.paymentMethod, date: document.date, reference: "", kind: "Saldo anterior sin historial" }] : [];
        const cashRecordId = recordSaleCashRefundPayment(document, amount / 100, method, reference, paidAt);
        document.paid = (paidCents - amount) / 100;
        document.payments = [...history, { amount: -amount / 100, method, date: paidAt, reference, kind: "Devolución por nota de crédito", cashRecordId }];
        update("sales", document.id, document);
        recordSalesAudit(document, { id: actorId, name: actorName }, "Devolución registrada", `Devolución local de S/ ${(amount / 100).toFixed(2)} por ${method}.`, paidAt);
        sale = document;
        break;
      }
      case "saveSettings": {
        const setting = object(input.settings);
        const document = text(setting.document, "RUC", false, 11);
        if (document && !/^\d{11}$/.test(document)) throw new AppError("El RUC debe tener 11 dígitos.");
        const previous = JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)) as BusinessSettings;
        const settings: BusinessSettings = { ...previous, name: text(setting.name, "Nombre del negocio", true, 250), document, address: text(setting.address, "Dirección", false, 500), phone: text(setting.phone, "Teléfono", false, 30), currency: choice(setting.currency, ["PEN"], "Moneda"), taxRate: number(setting.taxRate, "Tasa IGV", 0, 100), amazonTaxGlosa: setting.amazonTaxGlosa === undefined ? previous.amazonTaxGlosa ?? false : setting.amazonTaxGlosa === true, cashShiftEnabled: setting.cashShiftEnabled === undefined ? previous.cashShiftEnabled ?? false : setting.cashShiftEnabled === true };
        db().prepare("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify(settings));
        break;
      }
      default: throw new AppError("Acción no reconocida.");
    }
    if (input.type === "module" && input.module === "purchases" && moduleResult.record) {
      const record = moduleResult.record;
      const operation = String(input.operation || "");
      const documentType = String(record.data.documentType || "Compra");
      const isOrder = documentType === "Orden de compra";
      let auditAction = "";
      let details = "";
      if (operation === "save") {
        auditAction = input.id === undefined ? (isOrder ? "Registró orden de compra" : "Registró compra") : "Actualizó borrador";
        details = `${String(record.data.supplierName || "Proveedor")} · ${Number(record.data.documentTotal ?? record.data.total ?? 0).toFixed(2)} ${String(record.data.currency || "PEN")}.`;
      } else if (operation === "receivePurchase") {
        auditAction = documentType === "Nota de Crédito" || documentType === "Nota de Débito" ? "Aplicó nota de proveedor" : isOrder ? "Recibió orden de compra" : "Recibió compra";
        details = `${String(record.data.number || `#${record.id}`)} · ${String(record.data.supplierName || "Proveedor")} · inventario y kardex actualizados.`;
      } else if (operation === "payPurchase") {
        auditAction = "Registró abono";
        const history = Array.isArray(record.data.paymentHistory) ? record.data.paymentHistory : [];
        const latest = history.at(-1);
        const payment = latest && typeof latest === "object" && !Array.isArray(latest) ? latest as Record<string, unknown> : {};
        const amount = Number(payment.documentAmount ?? payment.amount ?? input.amount ?? 0);
        details = `${amount.toFixed(2)} ${String(payment.currency || record.data.currency || "PEN")} · ${String(payment.method || "Medio no registrado")}${payment.reference ? ` · Ref. ${String(payment.reference)}` : ""}.`;
      } else if (operation === "archive") {
        auditAction = "Archivó borrador";
        details = `${documentType} ${String(record.data.number || `#${record.id}`)} · ${String(record.data.supplierName || "Proveedor")}.`;
      } else if (operation === "restore") {
        auditAction = "Restauró borrador";
        details = `${documentType} ${String(record.data.number || `#${record.id}`)} · ${String(record.data.supplierName || "Proveedor")}.`;
      }
      if (auditAction) recordPurchaseAudit(record, { id: actorId, name: actorName }, auditAction, details);
    }
    const cashRecords = db().prepare("SELECT id,data FROM module_records WHERE module='cash' AND id>? ORDER BY id").all(cashRecordStartId) as Record<string, unknown>[];
    if (cashRecords.length) {
      const openShift = readModuleRecords().find(record => record.module === "cash" && record.data.recordType === "shift" && record.status === "open" && String(record.data.branchId || "main") === branchId && Number(record.data.cashierId) === actorId);
      const settings = readState(branchId, warehouseId).settings;
      for (const row of cashRecords) {
        const data = JSON.parse(String(row.data)) as Record<string, unknown>;
        if (data.recordType === "shift" || String(data.branchId || "main") !== branchId) continue;
        if (settings.cashShiftEnabled && data.currency === "PEN" && data.method === "Efectivo" && !openShift) throw new AppError("Abre tu turno de caja antes de registrar un cobro o movimiento en efectivo.", 409);
        data.actorId = actorId;
        data.actorName = actorName;
        if (openShift && data.currency === "PEN") data.cashShiftId = openShift.id;
        db().prepare("UPDATE module_records SET data=? WHERE id=? AND module='cash'").run(JSON.stringify(data), Number(row.id));
      }
    }
    return { state: readState(branchId, warehouseId), ...(sale ? { sale } : {}), ...(clientId ? { clientId } : {}), ...(createdProduct ? { createdProduct } : {}), ...(createdCategory ? { createdCategory } : {}), ...moduleResult };
  });
}

export function hasUsers() { return Number(db().prepare("SELECT COUNT(*) AS count FROM users").get()!.count) > 0; }
export function publicUser(row: Record<string, unknown>): SessionUser {
  let parsed: unknown = [];
  try { parsed = JSON.parse(String(row.permissions || "[]")); } catch { parsed = []; }
  const permissions = Array.isArray(parsed) ? parsed.filter((value): value is AccessArea => typeof value === "string") : [];
  let readOnlyParsed: unknown = [];
  try { readOnlyParsed = JSON.parse(String(row.read_only_permissions || "[]")); } catch { readOnlyParsed = []; }
  const readOnlyPermissions = Array.isArray(readOnlyParsed) ? readOnlyParsed.filter((value): value is AccessArea => typeof value === "string") : [];
  let blockedParsed: unknown = [];
  try { blockedParsed = JSON.parse(String(row.blocked_actions || "[]")); } catch { blockedParsed = []; }
  const blockedActions = Array.isArray(blockedParsed) ? blockedParsed.filter((value): value is string => typeof value === "string") : [];
  let warehousesParsed: unknown = [];
  try { warehousesParsed = JSON.parse(String(row.warehouse_ids || "[]")); } catch { warehousesParsed = []; }
  const parsedWarehouseIds = Array.isArray(warehousesParsed) ? warehousesParsed.filter((value): value is string => typeof value === "string") : [];
  const branchId = String(row.branch_id || mainBranchId);
  const warehouseIds = row.role === "collaborator" && !parsedWarehouseIds.length ? [ensureDefaultWarehouse(branchId).id] : parsedWarehouseIds;
  return { id: Number(row.id), name: String(row.name), email: String(row.email), role: (row.role === "collaborator" ? "collaborator" : "admin") as UserRole, permissions, readOnlyPermissions, blockedActions, branchId, warehouseIds };
}
