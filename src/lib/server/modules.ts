import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { limaBusinessDate } from "../business-date";
import { convertCurrencyAmount, ICBPER_UNIT_RATE_PEN, productSupportsDirectSale, purchaseOpenBalance, saleAmount, taxTypeLabel, type ActionResult, type AppState, type Client, type JsonValue, type ModuleRecord, type PaymentMethod, type Product, type Sale, type SaleAuditActor, type SalePayment } from "../domain";
import { defaultWorkshopColumns, workshopStatusOptions, type WorkshopColumn } from "../workshop-columns";
import { workshopAppointmentsEnabled } from "../workshop-appointments";
import { MODULES, type FieldDef, type ModuleDef } from "../module-config";
import { findUbigeo } from "../ubigeo-data";
import { AppError, cancelSale, cents, choice, counter, createSale, date, db, entity, getBusinessIdentitySnapshot, id, initializeCounter, isExchangeProductMapped, normalizeClientCustomValuesInput, number, object, quantity, readProductAtBranch, readProductAtWarehouse, readState, recalculateStockMovementBalances, resolveBranchId, resolveWarehouseId, saleAttribution, saveClient, setCounter, stockMovement, text, transaction, transferStockBetweenBranches, update, updateProductAtWarehouse } from "./store";

const timestamp = () => new Date().toISOString();
const limaDate = (value: string = new Date().toISOString()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
const limaTime = () => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
const timeMinutes = (value: string) => { const [hour, minute] = value.split(":").map(Number); return hour * 60 + minute; };
const rounded = (value: number) => Math.round(value * 100) / 100;
const purchaseTaxType = (value: unknown) => value === "20" || value === "30" ? value : "10";
const activeStatuses = new Set(["reserved", "occupied", "received", "diagnosis", "approval", "approved", "repair", "ready", "waiting", "preparing", "in-transit"]);
const holdsHotelRoom = (item: ModuleRecord) => activeStatuses.has(item.status) && !(item.module === "bookings" && item.status === "reserved" && Boolean(item.data.noShowRoomReleasedAt));
const hotelNoShowPolicy = (value: unknown) => value === "Liberar al día siguiente y retener adelanto" || value === "Liberar habitación" ? "Liberar habitación" : "Mantener habitación apartada";
const singletonSettings = new Set(["restaurant-settings", "hotel-settings", "workshop-settings"]);
const defaultWorkshopEquipmentTypes = ["Vehículo", "Celular", "Computadora", "Electrodoméstico", "Otro"];
const saleAuditActor = (input: Record<string, unknown>): SaleAuditActor => ({
  id: typeof input.actorId === "number" && Number.isSafeInteger(input.actorId) && input.actorId > 0 ? input.actorId : null,
  name: typeof input.actorName === "string" && input.actorName.trim() ? input.actorName.trim().slice(0, 250) : "Sistema",
});

function restaurantSettingsForBranch(branchId: unknown) {
  const selectedBranch = String(branchId || "main");
  return readModuleRecords().find(item => item.module === "restaurant-settings" && item.status !== "archived" && String(item.data.branchId || "main") === selectedBranch);
}

function restaurantTaxRate(settings?: ModuleRecord, snapshot?: unknown) {
  const branchId = String(settings?.data.branchId || "main");
  const branchTaxRate = readModuleRecords().find(item => item.module === "branches" && String(item.id) === branchId)?.data.taxRate;
  const fallback = branchId === "main" ? readState().settings.taxRate : settings?.data.taxRate ?? "18";
  return Number(choice(String(snapshot ?? branchTaxRate ?? fallback), ["18", "10.5"], "IGV del restaurante"));
}

function taxRateForBranch(branchId: string) {
  const branchTaxRate = readModuleRecords().find(item => item.module === "branches" && String(item.id) === branchId)?.data.taxRate;
  const fallback = branchId === "main" ? readState().settings.taxRate : "18";
  return Number(choice(String(branchTaxRate ?? fallback), ["18", "10.5"], "IGV de compra"));
}

function hotelSettingsForBranch(branchId: unknown) {
  const selectedBranch = String(branchId || "main");
  return readModuleRecords().find(item => item.module === "hotel-settings" && item.status !== "archived" && String(item.data.branchId || "main") === selectedBranch);
}

function workshopSettingsForBranch(branchId: unknown) {
  const selectedBranch = String(branchId || "main");
  return readModuleRecords().find(item => item.module === "workshop-settings" && item.status !== "archived" && String(item.data.branchId || "main") === selectedBranch);
}

function nextWorkshopOrderSequence(branchId: string, series: string) {
  const prefix = series + "-";
  let highest = 0;
  for (const item of readModuleRecords()) {
    if (item.module !== "workshop" || String(item.data.branchId || "main") !== branchId) continue;
    const orderNumber = String(item.data.number || "");
    if (!orderNumber.startsWith(prefix)) continue;
    const sequence = Number(orderNumber.slice(prefix.length));
    if (Number.isSafeInteger(sequence) && sequence > highest) highest = sequence;
  }
  return highest + 1;
}

function restaurantBusinessDay(value: Date | string, closingHour: number) {
  const dateValue = value instanceof Date ? value : new Date(value);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(dateValue);
  const part = (type: string) => parts.find(item => item.type === type)?.value || "00";
  const localDate = `${part("year")}-${part("month")}-${part("day")}`;
  return Number(part("hour")) < closingHour
    ? new Date(Date.parse(`${localDate}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
    : localDate;
}

export interface GuideAttachmentInfo { id: number; name: string; mediaType: string; size: number; createdAt: string }
export interface ProductCustomFieldAttachmentInfo { productId: number; fieldId: string; fileName: string; mediaType: string; size: number; createdAt: string }

function productAttachmentField(productId: number, fieldId: string, allowArchived = true) {
  const product = entity<Product>("products", productId, "Producto");
  if (!allowArchived && !product.active) throw new AppError("Activa el producto antes de adjuntar archivos.", 409);
  const settings = JSON.parse(String(db().prepare("SELECT data FROM settings WHERE id=1").get()!.data)) as AppState["settings"];
  const field = (settings.productCustomFields || []).find(item => item.id === fieldId && item.type === "attachment");
  if (!field) throw new AppError("Campo de adjunto no encontrado.", 404);
  return { product, field };
}

export function createProductCustomFieldAttachment(productId: number, fieldId: string, fileName: string, bytes: Uint8Array, uploadedBy: number): ProductCustomFieldAttachmentInfo {
  return transaction(() => {
    productAttachmentField(productId, fieldId, false);
    if (!bytes.length || bytes.length > 8_000_000) throw new AppError("Cada adjunto debe pesar entre 1 byte y 8 MB.", 413);
    const cleanName = text(fileName, "Nombre del archivo", true, 200).split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
    if (!cleanName || cleanName === "." || cleanName === "..") throw new AppError("El nombre del archivo no es válido.");
    const extension = cleanName.split(".").pop()?.toLowerCase();
    const starts = (...signature: number[]) => signature.every((value, index) => bytes[index] === value);
    const mediaType = bytes.length >= 5 && Buffer.from(bytes.subarray(0, 5)).toString("ascii") === "%PDF-" ? "application/pdf"
      : starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) ? "image/png"
      : starts(0xff, 0xd8, 0xff) ? "image/jpeg"
      : bytes.length >= 12 && Buffer.from(bytes.subarray(0, 4)).toString("ascii") === "RIFF" && Buffer.from(bytes.subarray(8, 12)).toString("ascii") === "WEBP" ? "image/webp" : "";
    const matchingExtension = mediaType === "application/pdf" ? extension === "pdf" : mediaType === "image/png" ? extension === "png" : mediaType === "image/jpeg" ? ["jpg", "jpeg"].includes(extension || "") : mediaType === "image/webp" ? extension === "webp" : false;
    if (!mediaType || !matchingExtension) throw new AppError("Adjunta un PDF, JPG, PNG o WebP válido; la extensión y el contenido deben coincidir.");
    const current = db().prepare("SELECT COALESCE(SUM(size),0) AS total FROM product_custom_field_attachments WHERE product_id=? AND field_id<>?").get(productId, fieldId) as Record<string, unknown>;
    if (Number(current.total) + bytes.length > 25_000_000) throw new AppError("Los adjuntos de un producto no pueden superar 25 MB.", 413);
    const createdAt = timestamp();
    db().prepare("INSERT INTO product_custom_field_attachments(product_id,field_id,file_name,media_type,size,content,uploaded_by,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(product_id,field_id) DO UPDATE SET file_name=excluded.file_name,media_type=excluded.media_type,size=excluded.size,content=excluded.content,uploaded_by=excluded.uploaded_by,created_at=excluded.created_at")
      .run(productId, fieldId, cleanName, mediaType, bytes.length, Buffer.from(bytes), uploadedBy, createdAt);
    return { productId, fieldId, fileName: cleanName, mediaType, size: bytes.length, createdAt };
  });
}

export function readProductCustomFieldAttachment(productId: number, fieldId: string) {
  productAttachmentField(productId, fieldId);
  const row = db().prepare("SELECT file_name,media_type,size,content,created_at FROM product_custom_field_attachments WHERE product_id=? AND field_id=?").get(productId, fieldId) as Record<string, unknown> | undefined;
  if (!row) throw new AppError("Adjunto no encontrado.", 404);
  return {
    info: { productId, fieldId, fileName: String(row.file_name), mediaType: String(row.media_type), size: Number(row.size), createdAt: String(row.created_at) } satisfies ProductCustomFieldAttachmentInfo,
    content: Buffer.from(row.content as Uint8Array),
  };
}

export function deleteProductCustomFieldAttachment(productId: number, fieldId: string) {
  return transaction(() => {
    productAttachmentField(productId, fieldId);
    const result = db().prepare("DELETE FROM product_custom_field_attachments WHERE product_id=? AND field_id=?").run(productId, fieldId);
    if (Number(result.changes) !== 1) throw new AppError("Adjunto no encontrado.", 404);
  });
}

function guideAttachmentRecord(guideId: number, branchId?: string, warehouseId?: string) {
  const guide = record("guides", guideId, branchId);
  if (warehouseId) {
    const guideBranchId = String(guide.data.branchId || "main");
    if (resolveWarehouseId(guide.data.warehouseId, guideBranchId) !== resolveWarehouseId(warehouseId, guideBranchId)) throw new AppError("Guía no encontrada en este almacén.", 404);
  }
  return guide;
}

export function listGuideAttachments(guideId: number, branchId?: string, warehouseId?: string): GuideAttachmentInfo[] {
  guideAttachmentRecord(guideId, branchId, warehouseId);
  return db().prepare("SELECT id,file_name,media_type,size,created_at FROM guide_attachments WHERE guide_id=? ORDER BY id").all(guideId).map(row => {
    const value = row as Record<string, unknown>;
    return { id: Number(value.id), name: String(value.file_name), mediaType: String(value.media_type), size: Number(value.size), createdAt: String(value.created_at) };
  });
}

export function createGuideAttachment(guideId: number, fileName: string, bytes: Uint8Array, uploadedBy: number, branchId?: string, warehouseId?: string): GuideAttachmentInfo {
  return transaction(() => {
    const guide = guideAttachmentRecord(guideId, branchId, warehouseId);
    if (guide.status !== "draft") throw new AppError("Solo puedes adjuntar documentos a un borrador de guía.", 409);
    if (!bytes.length || bytes.length > 8_000_000) throw new AppError("Cada adjunto debe pesar entre 1 byte y 8 MB.", 413);
    const cleanName = text(fileName, "Nombre del archivo", true, 200).split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
    if (!cleanName || cleanName === "." || cleanName === "..") throw new AppError("El nombre del archivo no es válido.");
    const extension = cleanName.split(".").pop()?.toLowerCase();
    const starts = (...signature: number[]) => signature.every((value, index) => bytes[index] === value);
    const mediaType = bytes.length >= 5 && Buffer.from(bytes.subarray(0, 5)).toString("ascii") === "%PDF-" ? "application/pdf"
      : starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) ? "image/png"
      : starts(0xff, 0xd8, 0xff) ? "image/jpeg" : "";
    const matchingExtension = mediaType === "application/pdf" ? extension === "pdf" : mediaType === "image/png" ? extension === "png" : mediaType === "image/jpeg" ? ["jpg", "jpeg"].includes(extension || "") : false;
    if (!mediaType || !matchingExtension) throw new AppError("Adjunta un PDF, JPG o PNG válido; la extensión y el contenido deben coincidir.");
    const current = db().prepare("SELECT COUNT(*) AS count,COALESCE(SUM(size),0) AS total FROM guide_attachments WHERE guide_id=?").get(guideId) as Record<string, unknown>;
    if (Number(current.count) >= 10) throw new AppError("Una guía admite hasta 10 documentos sustentatorios.", 409);
    if (Number(current.total) + bytes.length > 25_000_000) throw new AppError("El total de adjuntos de esta guía no puede superar 25 MB.", 413);
    const createdAt = timestamp();
    const result = db().prepare("INSERT INTO guide_attachments(guide_id,branch_id,file_name,media_type,size,content,uploaded_by,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(guideId, String(guide.data.branchId || "main"), cleanName, mediaType, bytes.length, Buffer.from(bytes), uploadedBy, createdAt);
    return { id: Number(result.lastInsertRowid), name: cleanName, mediaType, size: bytes.length, createdAt };
  });
}

export function readGuideAttachment(guideId: number, attachmentId: number, branchId?: string, warehouseId?: string) {
  const guide = guideAttachmentRecord(guideId, branchId, warehouseId);
  const row = db().prepare("SELECT id,file_name,media_type,size,content,created_at FROM guide_attachments WHERE id=? AND guide_id=? AND branch_id=?").get(attachmentId, guideId, String(guide.data.branchId || "main")) as Record<string, unknown> | undefined;
  if (!row) throw new AppError("Documento sustentatorio no encontrado.", 404);
  return {
    info: { id: Number(row.id), name: String(row.file_name), mediaType: String(row.media_type), size: Number(row.size), createdAt: String(row.created_at) } satisfies GuideAttachmentInfo,
    content: Buffer.from(row.content as Uint8Array),
  };
}

export function deleteGuideAttachment(guideId: number, attachmentId: number, branchId?: string, warehouseId?: string) {
  return transaction(() => {
    const guide = guideAttachmentRecord(guideId, branchId, warehouseId);
    if (guide.status !== "draft") throw new AppError("Los adjuntos de una guía preparada se conservan como historial.", 409);
    const result = db().prepare("DELETE FROM guide_attachments WHERE id=? AND guide_id=? AND branch_id=?").run(attachmentId, guideId, String(guide.data.branchId || "main"));
    if (Number(result.changes) !== 1) throw new AppError("Documento sustentatorio no encontrado.", 404);
  });
}

function json(value: unknown): ModuleRecord["data"][string] {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(json);
  if (typeof value === "object") {
    const result: Record<string, ModuleRecord["data"][string]> = {};
    for (const [key, item] of Object.entries(value)) result[key] = json(item);
    return result;
  }
  throw new AppError("Los datos contienen un valor inválido.");
}

function moduleDef(value: unknown): ModuleDef {
  const key = text(value, "Módulo", true, 120);
  const def = MODULES.find(item => item.key === key || item.route === key);
  if (!def) throw new AppError("Módulo no reconocido.", 404);
  if ((def.kind === "report" || def.kind === "integration") && def.key !== "summaries") throw new AppError("Este módulo es de consulta o requiere una integración externa.", 409);
  return def;
}

export function readModuleRecords(): AppState["records"] {
  const qrMethodIds = new Set(db().prepare("SELECT payment_term_id FROM payment_method_qrs").all().map(row => Number((row as Record<string, unknown>).payment_term_id)));
  return db().prepare("SELECT id,module,data,status,created_at,updated_at FROM module_records ORDER BY id DESC").all().map(row => {
    const value = row as Record<string, unknown>;
    const moduleKey = String(value.module);
    const data = JSON.parse(String(value.data)) as ModuleRecord["data"];
    if (moduleKey === "payment-terms") data.qrAvailable = qrMethodIds.has(Number(value.id));
    if (moduleKey === "hotel-settings") {
      data.noShowPolicy = hotelNoShowPolicy(data.noShowPolicy);
      if (typeof data.noShowReleaseTime !== "string") data.noShowReleaseTime = "18:00";
    }
    if (["credit-notes", "debit-notes"].includes(moduleKey) && typeof data.branchId !== "string") {
      const saleRow = db().prepare("SELECT data FROM sales WHERE id=?").get(Number(data.saleId));
      if (saleRow) {
        const sale = JSON.parse(String((saleRow as Record<string, unknown>).data)) as Sale;
        data.branchId = sale.branchId || "main";
      }
    }
    return {
      id: Number(value.id), module: moduleKey, data,
      status: String(value.status), createdAt: String(value.created_at), updatedAt: String(value.updated_at),
    };
  });
}

export function readPublicWorkshopTracking(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const supplied = Buffer.from(createHash("sha256").update(token).digest("hex"), "hex");
  const statuses = new Map(workshopStatusOptions.map(option => [option.value, option.label]));
  for (const item of readModuleRecords()) {
    const storedHash = item.module === "workshop" && typeof item.data.workshopTrackingTokenHash === "string" ? item.data.workshopTrackingTokenHash : "";
    if (!/^[a-f0-9]{64}$/.test(storedHash)) continue;
    const expected = Buffer.from(storedHash, "hex");
    if (!timingSafeEqual(supplied, expected)) continue;
    const storedStatus = item.status === "archived" ? String(item.data.archivedFromStatus || "") : item.status;
    return {
      orderNumber: typeof item.data.number === "string" ? item.data.number : `OS-${String(item.id).padStart(6, "0")}`,
      status: item.status === "cancelled" ? "Anulada" : statuses.get(storedStatus as typeof workshopStatusOptions[number]["value"]) || "En revisión",
      promisedAt: typeof item.data.promisedAt === "string" ? item.data.promisedAt : "",
      updatedAt: item.updatedAt,
      closed: ["delivered", "cancelled"].includes(item.status) || item.status === "archived" && storedStatus === "delivered",
    };
  }
  return null;
}

const branchScopedModules = new Set(["purchases", "bookings", "orders", "tables", "rooms", "room-types", "room-plan", "equipment", "workshop", "workshop-appointments", "guides", "cash", "exchange", "credit-notes", "debit-notes", "catalog", "warehouses", "daily-sales-plan", "restaurant-settings", "hotel-settings", "workshop-settings", "menu", "print-settings", "summaries"]);
const branchSingletonSettings = new Set(["restaurant-settings", "hotel-settings", "workshop-settings"]);
const warehouseScopedModules = new Set(["purchases", "orders", "workshop", "guides", "credit-notes", "debit-notes", "daily-sales-plan", "exchange", "summaries"]);

function record(module: string, recordId: number, branchId?: string): ModuleRecord {
  const row = db().prepare("SELECT id,module,data,status,created_at,updated_at FROM module_records WHERE id=? AND module=?").get(recordId, module);
  if (!row) throw new AppError("Registro no encontrado.", 404);
  const value = row as Record<string, unknown>;
  const result = { id: Number(value.id), module: String(value.module), data: JSON.parse(String(value.data)) as ModuleRecord["data"], status: String(value.status), createdAt: String(value.created_at), updatedAt: String(value.updated_at) };
  if (branchId && branchScopedModules.has(module) && String(result.data.branchId || "main") !== branchId) throw new AppError("Registro no encontrado en esta sucursal.", 404);
  return result;
}

function referencedRecord(module: string, recordId: number, label: string) {
  const row = db().prepare("SELECT id FROM module_records WHERE id=? AND module=? AND status<>'archived'").get(recordId, module);
  if (!row) throw new AppError(`${label}: selecciona un registro activo.`);
}

function validateReference(field: FieldDef, value: unknown): number | null {
  if (value === null || value === "") {
    if (field.required) throw new AppError(`${field.label}: completa este campo.`);
    return null;
  }
  if (!field.ref) return null;
  const refId = id(value);
  if (field.ref === "sales") entity<Sale>("sales", refId, "Documento");
  else referencedRecord(field.ref, refId, field.label);
  return refId;
}

function validateFields(def: ModuleDef, source: Record<string, unknown>, current?: ModuleRecord, branchId = "main", allowIncompleteGuideDraft = false) {
  const canSaveIncompleteGuide = def.key === "guides" && allowIncompleteGuideDraft;
  const data = json(current ? { ...current.data, ...source } : source) as ModuleRecord["data"];
  for (const field of def.fields) {
    const value = source[field.key];
    if (value === undefined && current && field.key in current.data) continue;
    if (value === undefined || value === null || value === "") {
      if (field.required && !canSaveIncompleteGuide) throw new AppError(`${field.label}: completa este campo.`);
      if (field.key in data && (value === null || value === "")) delete data[field.key];
      continue;
    }
    if (field.ref) {
      data[field.key] = validateReference(field, value);
      continue;
    }
    switch (field.type) {
      case "number": data[field.key] = number(value, field.label, field.min ?? 0, field.max ?? 1_000_000); break;
      case "date": data[field.key] = date(value, field.label, field.required && !canSaveIncompleteGuide); break;
      case "time": {
        const time = text(value, field.label, field.required && !canSaveIncompleteGuide, 5);
        if (time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new AppError(`${field.label}: indica una hora válida.`);
        data[field.key] = time;
        break;
      }
      case "select": {
        const carrierWeightUnit = def.key === "guides" && field.key === "weightUnit" && (source.documentRole ?? current?.data.documentRole) === "carrier";
        const allowedValues = def.key === "equipment" && field.key === "type" ? workshopEquipmentTypes(workshopSettingsForBranch(branchId)) : field.options || [];
        const existingValue = current && typeof current.data[field.key] === "string" ? String(current.data[field.key]) : "";
        data[field.key] = choice(value, carrierWeightUnit ? ["KGM", "TNE"] : existingValue && !allowedValues.includes(existingValue) ? [...allowedValues, existingValue] : allowedValues, field.label);
        break;
      }
      case "email": {
        const email = text(value, field.label, field.required && !canSaveIncompleteGuide, 250);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError(`${field.label}: correo inválido.`);
        data[field.key] = email;
        break;
      }
      default: data[field.key] = text(value, field.label, field.required && !canSaveIncompleteGuide, field.type === "textarea" ? 2000 : 500);
    }
  }
  return data;
}

function prepareUbigeo(data: ModuleRecord["data"], labelKey: string, codeKey: string, label: string, invalidMessage: string) {
  const code = text(data[codeKey], `Código UBIGEO de ${label}`, false, 6);
  const location = code ? findUbigeo(code) : undefined;
  if (code && !location) throw new AppError(invalidMessage);
  data[codeKey] = code;
  data[labelKey] = location ? `${location.department} / ${location.province} / ${location.district}` : text(data[labelKey], label, false, 250);
}

function appendBankAccountAudit(data: ModuleRecord["data"], input: Record<string, unknown>, action: string, fields: string[]) {
  const actorId = typeof input.actorId === "number" && Number.isSafeInteger(input.actorId) && input.actorId > 0 ? input.actorId : null;
  if (!actorId) throw new AppError("No se pudo validar al usuario que modifica la cuenta bancaria.", 401);
  const history = Array.isArray(data.bankAudit) ? data.bankAudit.filter((entry): entry is JsonValue => entry !== null && typeof entry === "object" && !Array.isArray(entry)) : [];
  history.push({ at: timestamp(), actorId, actorName: text(input.actorName, "Responsable", true, 150), action, bank: String(data.bank || "Cuenta bancaria"), fields } as unknown as JsonValue);
  data.bankAudit = history.slice(-100) as unknown as JsonValue;
}

function prepareBankAccount(data: ModuleRecord["data"], source: Record<string, unknown>, current: ModuleRecord | undefined, input: Record<string, unknown>) {
  const allowedFields = new Set(["bank", "accountType", "holder", "account", "cci", "currency", "notes", "bankAudit"]);
  for (const key of Object.keys(data)) if (!allowedFields.has(key)) delete data[key];
  const bank = text(source.bank ?? current?.data.bank, "Banco", true, 120);
  const account = text(source.account ?? current?.data.account, "Número de cuenta", true, 80);
  const holder = text(source.holder ?? current?.data.holder, "Titular", true, 200);
  const cci = text(source.cci ?? current?.data.cci, "CCI", false, 40).replace(/\D/g, "");
  const accountTypeValue = text(source.accountType ?? current?.data.accountType, "Tipo de cuenta", !current, 80);
  const accountType = accountTypeValue ? choice(accountTypeValue, ["Cuenta corriente", "Cuenta de ahorro", "Cuenta de detracción"], "Tipo de cuenta") : "";
  const currencyValue = text(source.currency ?? current?.data.currency, "Moneda", true, 8);
  const allowedCurrencies = current?.data.currency === "EUR" ? ["PEN", "USD", "EUR"] : ["PEN", "USD"];
  const currency = choice(currencyValue, allowedCurrencies, "Moneda");
  for (const [key, label, next] of [["bank", "Banco", bank], ["accountType", "Tipo de cuenta", accountType], ["currency", "Moneda", currency]] as const) {
    const prior = current?.data[key];
    if (typeof prior === "string" && prior && next && prior !== next) throw new AppError(`${label}, tipo de cuenta y moneda quedan fijos al guardar la cuenta.`, 409);
  }
  if (!current && !accountType) throw new AppError("Selecciona el tipo de cuenta.");
  if (cci && !/^\d{20}$/.test(cci)) throw new AppError("El CCI debe tener exactamente 20 dígitos.");
  const normalizedAccount = account.replace(/[^a-z0-9]/gi, "").toUpperCase();
  if (!normalizedAccount) throw new AppError("Ingresa un número de cuenta válido.");
  const duplicate = readModuleRecords().some(item => item.module === "banks" && item.id !== current?.id && item.status !== "archived"
    && String(item.data.bank || "").toLocaleLowerCase("es") === bank.toLocaleLowerCase("es")
    && String(item.data.currency || "PEN") === currency
    && String(item.data.account || "").replace(/[^a-z0-9]/gi, "").toUpperCase() === normalizedAccount);
  if (duplicate) throw new AppError("Ya existe una cuenta activa con ese número, banco y moneda.", 409);

  data.bank = bank;
  data.holder = holder;
  data.account = account;
  data.cci = cci;
  data.currency = currency;
  if (accountType) data.accountType = accountType;
  else delete data.accountType;
  data.notes = text(source.notes ?? current?.data.notes, "Nota para ti", false, 500);
  data.bankAudit = Array.isArray(current?.data.bankAudit) ? current.data.bankAudit : [];
  const labels: [string, string][] = [["bank", "Banco"], ["accountType", "Tipo de cuenta"], ["currency", "Moneda"], ["holder", "Titular"], ["account", "Número de cuenta"], ["cci", "CCI"], ["notes", "Nota para ti"]];
  const changes = current ? labels.filter(([key]) => String(current.data[key] || "") !== String(data[key] || "")).map(([, label]) => label) : ["Cuenta creada"];
  if (!current || changes.length) appendBankAccountAudit(data, input, current ? "Actualizó la cuenta" : "Agregó la cuenta", changes);
}

const paymentCategories = ["Efectivo", "Billetera digital", "Tarjeta", "Transferencia bancaria", "Pago al crédito"] as const;
const paymentKindByCategory: Record<(typeof paymentCategories)[number], PaymentMethod> = {
  Efectivo: "Efectivo", "Billetera digital": "Yape / Plin", Tarjeta: "Tarjeta", "Transferencia bancaria": "Transferencia", "Pago al crédito": "Crédito",
};
function inferredPaymentCategory(data: ModuleRecord["data"]): (typeof paymentCategories)[number] {
  if (typeof data.category === "string" && paymentCategories.includes(data.category as (typeof paymentCategories)[number])) return data.category as (typeof paymentCategories)[number];
  const kind = String(data.kind || "");
  return kind === "Crédito" ? "Pago al crédito" : kind === "Yape / Plin" ? "Billetera digital" : kind === "Tarjeta" ? "Tarjeta" : kind === "Transferencia" ? "Transferencia bancaria" : "Efectivo";
}
function appendPaymentAudit(data: ModuleRecord["data"], input: Record<string, unknown>, action: string, fields: string[]) {
  const actorId = typeof input.actorId === "number" && Number.isSafeInteger(input.actorId) && input.actorId > 0 ? input.actorId : null;
  if (!actorId) throw new AppError("No se pudo validar al usuario que modifica la forma de pago.", 401);
  const history = Array.isArray(data.paymentAudit) ? data.paymentAudit.filter((entry): entry is JsonValue => entry !== null && typeof entry === "object" && !Array.isArray(entry)) : [];
  history.push({ at: timestamp(), actorId, actorName: text(input.actorName, "Responsable", true, 150), action, fields } as unknown as JsonValue);
  data.paymentAudit = history.slice(-100) as unknown as JsonValue;
}
function preparePaymentMethod(data: ModuleRecord["data"], source: Record<string, unknown>, current: ModuleRecord | undefined, input: Record<string, unknown>) {
  const allowed = new Set(["name", "category", "kind", "walletBrand", "holder", "phone", "days", "description", "notes", "paymentAudit"]);
  for (const key of Object.keys(data)) if (!allowed.has(key)) delete data[key];
  const category = choice(String(source.category ?? inferredPaymentCategory(current?.data || data)), [...paymentCategories], "Categoría");
  const kind = paymentKindByCategory[category];
  if (current && current.data.kind && current.data.kind !== kind) throw new AppError("La categoría y el tipo de pago quedan fijos al crear la forma.", 409);
  const name = text(source.name ?? current?.data.name, "Nombre", true, 120);
  const duplicate = readModuleRecords().some(item => item.module === "payment-terms" && item.id !== current?.id && item.status !== "archived" && String(item.data.name || "").trim().toLocaleLowerCase("es") === name.toLocaleLowerCase("es"));
  if (duplicate) throw new AppError("Ya existe una forma de pago con ese nombre.", 409);
  if (category === "Pago al crédito" && readModuleRecords().some(item => item.module === "payment-terms" && item.id !== current?.id && item.status === "active" && inferredPaymentCategory(item.data) === "Pago al crédito")) throw new AppError("Solo puede haber una forma de pago al crédito activa.", 409);
  const brand = category === "Billetera digital" ? text(source.walletBrand ?? current?.data.walletBrand, "Billetera digital", true, 60) : "";
  if (brand && !["Yape", "Plin", "Agora", "BIM", "Tunki", "Otra"].includes(brand)) throw new AppError("Selecciona una billetera válida.");
  const phone = category === "Billetera digital" ? text(source.phone ?? current?.data.phone, "Celular", false, 30).replace(/\D/g, "") : "";
  if (phone && !/^\d{8,15}$/.test(phone)) throw new AppError("El celular debe tener entre 8 y 15 dígitos con código de país.");
  const holder = category === "Billetera digital" ? text(source.holder ?? current?.data.holder, "Titular", false, 150) : "";
  const days = category === "Pago al crédito" ? number(source.days ?? current?.data.days, "Días de crédito", 1, 3650) : 0;
  data.name = name; data.category = category; data.kind = kind; data.walletBrand = brand; data.holder = holder; data.phone = phone; data.days = days;
  data.description = text(source.description ?? current?.data.description, "Descripción", false, 500);
  data.notes = text(source.notes ?? current?.data.notes, "Observaciones", false, 1000);
  data.paymentAudit = Array.isArray(current?.data.paymentAudit) ? current.data.paymentAudit : [];
  const labels: [string, string][] = [["name", "Nombre"], ["category", "Categoría"], ["walletBrand", "Billetera"], ["holder", "Titular"], ["phone", "Celular"], ["days", "Días de crédito"], ["description", "Descripción"], ["notes", "Observaciones"]];
  const changed = current ? labels.filter(([key]) => String(current.data[key] ?? (key === "category" ? inferredPaymentCategory(current.data) : "")) !== String(data[key] ?? "")).map(([, label]) => label) : ["Forma creada"];
  if (!current || changed.length) appendPaymentAudit(data, input, current ? "Actualizó la forma" : "Agregó la forma", changed);
}

const printTemplateKeys = ["classic", "band", "tax-id", "detailed", "ticket-cards", "airy", "full-color", "services", "ticket-compact", "boutique", "all-visible"] as const;
function numericSelection(value: unknown, label: string, limit: number): number[] {
  if (value === undefined || value === null || value === "") return [];
  if (!Array.isArray(value) || value.length > limit) throw new AppError(`${label}: selecciona como máximo ${limit} elementos.`);
  const selected = value.map(entry => id(entry));
  if (new Set(selected).size !== selected.length) throw new AppError(`${label}: elimina las selecciones duplicadas.`);
  return selected;
}

function preparePrintSettings(data: ModuleRecord["data"], source: Record<string, unknown>, current: ModuleRecord | undefined, branchId: string) {
  const allowedFields = new Set(["name", "documentType", "paper", "templateKey", "fontSize", "topMessage", "detailMessage", "freeText", "businessLegend", "footer", "color", "showBankAccounts", "showWalletQrs", "bankAccountIds", "walletMethodIds", "images", "branchId"]);
  for (const key of Object.keys(data)) if (!allowedFields.has(key)) delete data[key];
  const name = text(source.name ?? current?.data.name, "Nombre del diseño", true, 120);
  const documentType = choice(source.documentType ?? current?.data.documentType ?? "03", ["01", "03", "07", "08", "77", "88"], "Tipo de comprobante");
  const paper = choice(source.paper ?? current?.data.paper ?? "A4", ["A4", "Ticket 78 mm"], "Papel");
  const templateKey = choice(source.templateKey ?? current?.data.templateKey ?? "classic", printTemplateKeys, "Plantilla");
  const fontSize = choice(source.fontSize ?? current?.data.fontSize ?? "normal", ["small", "normal", "large"], "Tamaño de letra");
  const color = text(source.color ?? current?.data.color, "Color principal", false, 7);
  if (color && !/^#[\da-f]{6}$/i.test(color)) throw new AppError("El color debe escribirse en formato hexadecimal, por ejemplo #4F46E5.");
  data.name = name; data.documentType = documentType; data.paper = paper; data.templateKey = templateKey; data.fontSize = fontSize; data.color = color;
  for (const [key, label, limit] of [["topMessage", "Mensaje superior", 1000], ["detailMessage", "Mensaje de detalle", 1000], ["freeText", "Texto libre", 2000], ["businessLegend", "Leyenda del negocio", 1000], ["footer", "Mensaje al pie", 1000]] as const) {
    data[key] = text(source[key] ?? current?.data[key], label, false, limit);
  }
  const showBankAccounts = source.showBankAccounts ?? current?.data.showBankAccounts;
  const showWalletQrs = source.showWalletQrs ?? current?.data.showWalletQrs;
  if (showBankAccounts !== undefined && typeof showBankAccounts !== "boolean") throw new AppError("La opción de cuentas bancarias no es válida.");
  if (showWalletQrs !== undefined && typeof showWalletQrs !== "boolean") throw new AppError("La opción de QR de billeteras no es válida.");
  data.showBankAccounts = showBankAccounts ?? true;
  data.showWalletQrs = showWalletQrs ?? false;

  const bankAccountIds = numericSelection(source.bankAccountIds ?? current?.data.bankAccountIds, "Cuentas bancarias", 50);
  const walletMethodIds = numericSelection(source.walletMethodIds ?? current?.data.walletMethodIds, "QR de billeteras", 3);
  const records = readModuleRecords();
  const activeBanks = new Set(records.filter(item => item.module === "banks" && item.status !== "archived").map(item => item.id));
  if (bankAccountIds.some(value => !activeBanks.has(value))) throw new AppError("Una cuenta bancaria seleccionada dejó de estar activa. Actualiza el diseño.", 409);
  const activeWalletsWithQr = new Set(records.filter(item => item.module === "payment-terms" && item.status === "active" && item.data.category === "Billetera digital" && item.data.qrAvailable === true).map(item => item.id));
  if (walletMethodIds.some(value => !activeWalletsWithQr.has(value))) throw new AppError("Una billetera seleccionada no está activa o ya no tiene QR.", 409);
  data.bankAccountIds = bankAccountIds as unknown as JsonValue;
  data.walletMethodIds = walletMethodIds as unknown as JsonValue;

  const rawImages = source.images ?? current?.data.images ?? [];
  if (!Array.isArray(rawImages) || rawImages.length > 4) throw new AppError("Adjunta hasta cuatro imágenes al diseño.");
  const images = rawImages.map((value, index) => {
    if (typeof value !== "string") throw new AppError(`La imagen ${index + 1} no es válida.`);
    if (!value) return "";
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
    if (!match) throw new AppError(`La imagen ${index + 1} debe ser PNG, JPG o WebP.`);
    const bytes = Buffer.from(match[2], "base64");
    const mime = match[1].toLowerCase();
    const signatureOk = mime === "png" ? bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
      : mime === "jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        : bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
    if (!signatureOk || bytes.length === 0 || bytes.length > 150_000 || bytes.toString("base64") !== match[2]) throw new AppError(`La imagen ${index + 1} está dañada o supera 150 KB.`);
    return value;
  });
  data.images = images as unknown as JsonValue;
  data.branchId = branchId;
}

export type PaymentMethodQr = { mediaType: "image/png" | "image/jpeg"; bytes: Uint8Array; size: number };
export function readPaymentMethodQr(methodId: number): PaymentMethodQr {
  const method = record("payment-terms", methodId);
  if (method.status !== "active" || inferredPaymentCategory(method.data) !== "Billetera digital") throw new AppError("El QR no está disponible.", 404);
  const row = db().prepare("SELECT media_type,size,content FROM payment_method_qrs WHERE payment_term_id=?").get(methodId) as Record<string, unknown> | undefined;
  if (!row) throw new AppError("Esta billetera aún no tiene QR.", 404);
  return { mediaType: row.media_type === "image/png" ? "image/png" : "image/jpeg", size: Number(row.size), bytes: new Uint8Array(row.content as Uint8Array) };
}
export function savePaymentMethodQr(methodId: number, fileName: string, bytes: Uint8Array, actorId: number, actorName: string) {
  return transaction(() => {
    const current = record("payment-terms", methodId);
    if (current.status === "archived" || inferredPaymentCategory(current.data) !== "Billetera digital") throw new AppError("El QR solo se puede cargar en una billetera activa.", 409);
    if (!bytes.length || bytes.length > 500_000) throw new AppError("El QR debe pesar como máximo 500 KB.", 413);
    const mediaType = bytes[0] === 0x89 && Buffer.from(bytes.subarray(0, 8)).toString("hex") === "89504e470d0a1a0a" ? "image/png"
      : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "image/jpeg" : "";
    const extension = fileName.split(".").pop()?.toLowerCase();
    if (!mediaType || (mediaType === "image/png" ? extension !== "png" : !["jpg", "jpeg"].includes(extension || ""))) throw new AppError("Selecciona un QR JPG o PNG válido; extensión y contenido deben coincidir.");
    const previous = db().prepare("SELECT 1 FROM payment_method_qrs WHERE payment_term_id=?").get(methodId);
    db().prepare("INSERT INTO payment_method_qrs(payment_term_id,media_type,size,content,uploaded_by,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(payment_term_id) DO UPDATE SET media_type=excluded.media_type,size=excluded.size,content=excluded.content,uploaded_by=excluded.uploaded_by,updated_at=excluded.updated_at")
      .run(methodId, mediaType, bytes.length, Buffer.from(bytes), actorId, timestamp());
    appendPaymentAudit(current.data, { actorId, actorName }, previous ? "Actualizó el QR" : "Agregó el QR", ["QR"]);
    persist(MODULES.find(item => item.key === "payment-terms")!, current.data, current.status, current);
    return { methodId, mediaType, size: bytes.length };
  });
}

function persist(def: ModuleDef, data: ModuleRecord["data"], status: string, current?: ModuleRecord) {
  const now = timestamp();
  if (current) {
    const saved: ModuleRecord = { ...current, data, status, updatedAt: now };
    db().prepare("UPDATE module_records SET data=?,status=?,updated_at=? WHERE id=?").run(JSON.stringify(data), status, now, current.id);
    return saved;
  }
  const result = db().prepare("INSERT INTO module_records(module,data,status,created_at,updated_at) VALUES(?,?,?,?,?)").run(def.key, JSON.stringify(data), status, now, now);
  return { id: Number(result.lastInsertRowid), module: def.key, data, status, createdAt: now, updatedAt: now } satisfies ModuleRecord;
}

function recordRestaurantAction(data: ModuleRecord["data"], rawActor: unknown, action: string) {
  if (!rawActor || typeof rawActor !== "object" || Array.isArray(rawActor)) return;
  const actor = rawActor as Record<string, unknown>;
  const staffId = id(actor.id), staffName = text(actor.name, "Colaborador", true, 150), staffCode = text(actor.code, "Código", false, 40);
  const existing = Array.isArray(data.restaurantAudit) ? data.restaurantAudit.filter((entry): entry is JsonValue => typeof entry === "object" && entry !== null && !Array.isArray(entry)) : [];
  const event = { staffId, staffName, staffCode, action: text(action, "Acción", true, 80), createdAt: timestamp() };
  data.restaurantAudit = [...existing.slice(-99), event] as unknown as JsonValue;
  data.restaurantStaffId = staffId;
  data.restaurantStaffName = staffName;
}

function recordWorkshopAction(data: ModuleRecord["data"], rawActor: unknown, action: string): JsonValue | undefined {
  if (!rawActor || typeof rawActor !== "object" || Array.isArray(rawActor)) return;
  const actor = rawActor as Record<string, unknown>;
  const staffId = id(actor.id), staffName = text(actor.name, "Técnico", true, 150), staffCode = text(actor.code, "Código", false, 40);
  const existing = Array.isArray(data.workshopAudit) ? data.workshopAudit.filter((entry): entry is JsonValue => typeof entry === "object" && entry !== null && !Array.isArray(entry)) : [];
  const event = { staffId, staffName, staffCode, action: text(action, "Acción", true, 100), createdAt: timestamp() };
  data.workshopAudit = [...existing.slice(-199), event] as unknown as JsonValue;
  data.lastWorkshopStaffId = staffId;
  data.lastWorkshopStaffName = staffName;
  return event;
}

function recordWorkshopSessionAction(data: ModuleRecord["data"], rawActor: unknown, action: string): JsonValue | undefined {
  if (!rawActor || typeof rawActor !== "object" || Array.isArray(rawActor)) return;
  const actor = rawActor as Record<string, unknown>;
  const actorId = typeof actor.actorId === "number" && Number.isSafeInteger(actor.actorId) && actor.actorId > 0 ? actor.actorId : 0;
  if (!actorId) return;
  const actorName = text(actor.actorName, "Responsable", true, 150);
  const existing = Array.isArray(data.workshopAudit) ? data.workshopAudit.filter((entry): entry is JsonValue => typeof entry === "object" && entry !== null && !Array.isArray(entry)) : [];
  const event = { actorId, actorName, actorType: "session", action: text(action, "Acción", true, 100), createdAt: timestamp() };
  data.workshopAudit = [...existing.slice(-199), event] as unknown as JsonValue;
  data.lastWorkshopActorId = actorId;
  data.lastWorkshopActorName = actorName;
  return event;
}

function recordWorkshopTechnicianChange(data: ModuleRecord["data"], input: Record<string, unknown>, previous: string, assigned: string) {
  const action = assigned ? previous ? "Reasignó técnico" : "Asignó técnico" : "Quitó técnico";
  const event = input.workshopActor
    ? recordWorkshopAction(data, input.workshopActor, action)
    : recordWorkshopSessionAction(data, input, action);
  if (!event || typeof event !== "object" || Array.isArray(event)) return;
  const existing = Array.isArray(data.workshopAudit) ? data.workshopAudit.filter((entry): entry is JsonValue => typeof entry === "object" && entry !== null && !Array.isArray(entry)) : [];
  const eventIndex = existing.lastIndexOf(event);
  if (eventIndex < 0) return;
  data.workshopAudit = [
    ...existing.slice(0, eventIndex),
    { ...event, previousTechnician: previous || "Sin asignar", assignedTechnician: assigned || "Sin asignar" },
    ...existing.slice(eventIndex + 1),
  ] as unknown as JsonValue;
}

function workshopBudgetChanged(current: ModuleRecord | undefined, next: ModuleRecord["data"]) {
  const amount = (value: unknown) => Math.round(Number(value || 0) * 100);
  const partsKey = (value: unknown) => Array.isArray(value) ? JSON.stringify(value.map(entry => {
    const part = object(entry);
    return [Number(part.productId || 0), Number(part.quantity || 0), Number(part.price || 0), part.icbperApplies === true, Number(part.icbperUnits || 0), Number(part.icbperRate || 0), Number(part.icbperAmount || 0), part.catalogPriceCurrency === "USD" ? "USD" : "PEN", Number(part.catalogPriceExchangeRate || 0), Number(part.catalogPriceAmount || 0)];
  }).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)))) : "[]";
  if (!current) return amount(next.laborCost) !== 0 || amount(next.partsCost) !== 0 || partsKey(next.inventoryParts) !== "[]";
  return amount(next.laborCost) !== amount(current.data.laborCost) || amount(next.partsCost) !== amount(current.data.partsCost) || partsKey(next.inventoryParts) !== partsKey(current.data.inventoryParts);
}

function saveDocumentAdjustment(def: ModuleDef, source: Record<string, unknown>, branchId: string, requestedWarehouseId?: unknown) {
  const data = validateFields(def, source);
  const sale = entity<Sale>("sales", id(data.saleId), "Documento");
  if ((sale.branchId || "main") !== branchId) throw new AppError("Documento no encontrado en esta sucursal.", 404);
  const warehouseId = resolveWarehouseId(requestedWarehouseId, branchId);
  if (resolveWarehouseId(sale.warehouseId, branchId) !== warehouseId) throw new AppError("Documento no encontrado en este almacén.", 404);
  if (sale.status !== "registered" || sale.type === "88") throw new AppError("Solo se pueden ajustar documentos de venta vigentes.", 409);
  const amountCents = cents(data.amount, "Importe");
  if (amountCents <= 0) throw new AppError("El importe debe ser mayor que cero.");
  const isCredit = def.key === "credit-notes";
  const adjustments = readModuleRecords().filter(item => ["credit-notes", "debit-notes"].includes(item.module) && Number(item.data.saleId) === sale.id);
  const credited = adjustments.filter(item => item.module === "credit-notes").reduce((sum, item) => sum + cents(item.data.amount, "Nota de crédito"), 0);
  const debited = adjustments.filter(item => item.module === "debit-notes").reduce((sum, item) => sum + cents(item.data.amount, "Nota de débito"), 0);
  const next = Math.round(sale.total * 100) + debited + (isCredit ? -amountCents : amountCents) - credited;
  if (next < 0) throw new AppError("El total ajustado no puede ser menor que cero.", 409);
  if (!Number.isSafeInteger(next) || next > 100_000_000) throw new AppError("El importe ajustado excede el límite permitido.");
  data.previousTotal = sale.adjustedTotal ?? sale.total;
  data.adjustedTotal = next / 100;
  data.saleId = sale.id; data.saleNumber = sale.number; data.branchId = branchId; data.warehouseId = warehouseId; data.amount = amountCents / 100;
  data.reason = text(data.reason, "Motivo", true, 2000); data.date = limaDate();
  data.number = `${isCredit ? "NC01" : "ND01"}-${String(counter(def.key)).padStart(8, "0")}`;
  sale.adjustedTotal = next / 100;
  update("sales", sale.id, sale);
  return persist(def, data, "registered");
}

function defaultStatus(def: ModuleDef, data?: ModuleRecord["data"]) {
  if (def.key === "purchases") return "draft";
  if (def.key === "orders") return data?.preparationStages === "Encendido" ? "waiting" : "preparing";
  if (def.key === "bookings") return "reserved";
  if (def.key === "workshop") return "received";
  if (def.key === "workshop-appointments") return "scheduled";
  if (def.key === "rooms" || def.key === "tables") return "available";
  if (def.key === "menu") return data?.kind !== "combo" && Array.isArray(data?.productIds) && data.productIds.length > 0 && !readModuleRecords().some(item => item.module === "menu" && item.status === "active" && item.data.kind !== "combo" && String(item.data.branchId || "main") === String(data?.branchId || "main")) ? "active" : "draft";
  return def.statuses?.[0] || "active";
}

function save(def: ModuleDef, input: Record<string, unknown>) {
  const branchId = resolveBranchId(input.branchId);
  if (def.key === "bookings") releaseNoShowBookings(branchId);
  const current = input.id === undefined ? undefined : record(def.key, id(input.id), branchId);
  if (current?.status === "archived") throw new AppError("Restaura el registro antes de editarlo.", 409);
  if (def.key === "crm" && Number(current?.data.convertedClientId || 0) > 0) throw new AppError("El prospecto ya está vinculado a un cliente y no admite cambios.", 409);
  if (singletonSettings.has(def.key) && !current && readModuleRecords().some(item => item.module === def.key && item.status !== "archived" && (!branchSingletonSettings.has(def.key) || String(item.data.branchId || "main") === branchId))) throw new AppError("Ya existe una configuración activa; edítala en lugar de crear otra.", 409);
  if (def.key === "cash" && current?.data.recordType === "shift") throw new AppError("Los turnos se modifican solo con las operaciones de apertura y cierre.", 409);
  if (def.key === "cash" && current) throw new AppError("Los movimientos de caja son inmutables; registra un movimiento compensatorio.", 409);
  if (def.key === "exchange" && current) throw new AppError("Las operaciones de divisas son inmutables; registra la operación inversa para corregirla.", 409);
  if (["credit-notes", "debit-notes"].includes(def.key)) {
    if (current) throw new AppError("Las notas de ajuste emitidas son inmutables.", 409);
    return saveDocumentAdjustment(def, object(input.data), branchId, input.warehouseId);
  }
  const closedWorkflowStatuses = ["received", "finished", "delivered", "cancelled", "prepared", "no-show", "converted"]
    .filter(status => !(def.key === "workshop" && status === "received"));
  if (closedWorkflowStatuses.includes(current?.status || "") && ["purchases", "bookings", "orders", "workshop", "workshop-appointments", "guides", "daily-sales-plan"].includes(def.key)) throw new AppError("Este registro ya está cerrado y no admite cambios.", 409);
  const source = object(input.data);
  const allowIncompleteGuideDraft = def.key === "guides" && input.allowIncompleteGuideDraft === true;
  if (def.key === "workshop-settings") {
    const currentEnabled = current?.data.sharedTabletEnabled ?? "Apagado";
    const nextEnabled = source.sharedTabletEnabled ?? currentEnabled;
    const currentTabletUserId = Number(current?.data.sharedTabletUserId || 0);
    const nextTabletUserId = Number((source.sharedTabletUserId !== undefined ? source.sharedTabletUserId : current?.data.sharedTabletUserId) || 0);
    const currentTechnicians = JSON.stringify(current?.data.technicianUserIds || []);
    const nextTechnicians = source.technicianUserIds === undefined ? currentTechnicians : JSON.stringify(source.technicianUserIds);
    if (input.actorRole !== "admin" && (nextEnabled !== currentEnabled || nextTabletUserId !== currentTabletUserId || nextTechnicians !== currentTechnicians)) {
      throw new AppError("Solo un administrador puede configurar la tablet compartida y asignar técnicos.", 403);
    }
  }
  if (def.key === "menu" && source.kind !== "combo" && readModuleRecords().some(item => item.module === "menu" && item.id !== current?.id && item.data.kind !== "combo" && item.status !== "archived" && String(item.data.branchId || "main") === branchId)) throw new AppError("Este local admite una sola carta. Archiva la carta actual antes de crear otra.", 409);
  const data = validateFields(def, source, current, branchId, allowIncompleteGuideDraft);
  if (def.key === "daily-sales-plan") {
    for (const key of ["createdById", "createdByName", "updatedById", "updatedByName", "reviewedAt", "reviewedById", "reviewedByName", "archivedById", "archivedByName", "restoredById", "restoredByName", "dailySalesAudit"] as const) {
      if (current?.data[key] !== undefined) data[key] = current.data[key];
      else delete data[key];
    }
  }
  if (def.key === "cash") {
    for (const key of ["sourceModule", "sourceRecordId", "recordType", "cashierId", "cashierName", "actorId", "actorName", "createdById", "createdByName", "cashShiftId", "openedAt", "closedAt", "initialAmount", "countedAmount", "expectedAmount", "difference", "cashSummary", "closingActorId", "closingActorName", "closingNote"]) delete data[key];
    const actorId = typeof input.actorId === "number" && Number.isSafeInteger(input.actorId) && input.actorId > 0 ? input.actorId : null;
    if (!actorId) throw new AppError("No se pudo validar al usuario que registra el movimiento.", 401);
    data.createdById = actorId;
    data.createdByName = text(input.actorName, "Responsable", true, 150);
  }
  if (branchScopedModules.has(def.key)) data.branchId = current?.data.branchId || branchId;
  if (warehouseScopedModules.has(def.key)) data.warehouseId = current?.data.warehouseId || resolveWarehouseId(input.warehouseId, branchId);
  if (def.key === "warehouses") {
    const name = text(data.name, "Almacén", true, 120);
    const code = text(data.code, "Código", true, 40).toUpperCase();
    if (!/^[A-Z0-9_-]+$/.test(code)) throw new AppError("El código solo admite letras, números, guiones y guiones bajos.");
    const duplicate = readModuleRecords().some(item => item.module === "warehouses" && item.id !== current?.id && item.status !== "archived" && String(item.data.branchId) === branchId && String(item.data.code || "").toUpperCase() === code);
    if (duplicate) throw new AppError("Ese código ya existe en la sucursal.", 409);
    data.name = name; data.code = code; data.branchId = branchId; data.isDefault = current?.data.isDefault === true;
  }
  if (def.key === "purchases") preparePurchase(data, source, current, input);
  if (def.key === "banks") prepareBankAccount(data, source, current, input);
  if (def.key === "payment-terms") preparePaymentMethod(data, source, current, input);
  if (def.key === "hotel-settings") prepareHotelSettings(data, source, current);
  if (def.key === "restaurant-settings") prepareRestaurantSettings(data);
  if (def.key === "workshop-settings") prepareWorkshopSettings(data, source, current);
  if (def.key === "equipment") {
    const phone = text(source.phone ?? current?.data.phone, "Celular de contacto", false, 30).replace(/\D/g, "");
    if (phone && !/^\d{8,15}$/.test(phone)) throw new AppError("El celular debe tener entre 8 y 15 dígitos con código de país.");
    data.phone = phone;
  }
  if (def.key === "equipment" && current?.data.customValues && typeof current.data.customValues === "object" && !Array.isArray(current.data.customValues)) data.customValues = current.data.customValues;
  if (def.key === "cash") prepareCash(data);
  if (def.key === "exchange") prepareExchange(data);
  if (def.key === "orders") prepareOrder(data, source, current);
  if (def.key === "orders") {
    const settings = restaurantSettingsForBranch(data.branchId || branchId);
    data.prepStation = text(settings?.data.station, "Estación de preparación", false, 120);
    data.ticketFooter = text(settings?.data.ticketFooter, "Pie de comanda", false, 500);
    recordRestaurantAction(data, input.restaurantActor, current ? "Actualizó el pedido" : "Envió el pedido");
  }
  if (def.key === "menu") prepareMenu(data, source, current);
  if (def.key === "yape") {
    data.name = text(data.name, "Nombre del equipo", true, 120);
    const phone = text(data.phone, "Celular", true, 30).replace(/\D/g, "");
    if (!/^\d{8,15}$/.test(phone)) throw new AppError("El celular debe tener entre 8 y 15 dígitos con código de país.");
    if (readModuleRecords().some(item => item.module === "yape" && item.id !== current?.id && item.status !== "archived" && item.data.phone === phone)) throw new AppError("Ese celular ya está registrado.", 409);
    data.phone = phone;
  }
  if (def.key === "catalog") prepareCatalog(data, source, current, branchId);
  if (def.key === "guides") prepareGuide(data, source, current, allowIncompleteGuideDraft);
  if (def.key === "suppliers") {
    const code = text(data.code, "Código", true, 40).toUpperCase();
    const duplicate = readModuleRecords().some(item => item.module === "suppliers" && item.id !== current?.id && String(item.data.code || "").trim().toUpperCase() === code);
    if (duplicate) throw new AppError("Ya existe un proveedor con ese código.", 409);
    const documentType = String(data.documentType || "").trim().toUpperCase();
    const document = String(data.document || "").replace(/[^a-z0-9]/gi, "").toUpperCase();
    const duplicateDocument = document && readModuleRecords().some(item => item.module === "suppliers" && item.status !== "archived" && item.id !== current?.id && String(item.data.documentType || "").trim().toUpperCase() === documentType && String(item.data.document || "").replace(/[^a-z0-9]/gi, "").toUpperCase() === document);
    if (duplicateDocument) throw new AppError("Ya existe un proveedor activo con ese tipo y número de documento.", 409);
    data.code = code;
  }
  if (["branches", "suppliers"].includes(def.key)) prepareUbigeo(data, "district", "districtUbigeo", "Distrito / ubigeo", "Selecciona un distrito del catálogo de ubigeos.");
  if (def.key === "branches") {
    data.taxRate = choice(String(data.taxRate ?? current?.data.taxRate ?? readState().settings.taxRate), ["18", "10.5"], "IGV local");
    data.amazonTaxGlosa = choice(String(data.amazonTaxGlosa ?? current?.data.amazonTaxGlosa ?? "No"), ["No", "Sí"], "Glosa de Amazonía");
  }
  if (def.key === "print-settings") preparePrintSettings(data, source, current, branchId);
  if (def.key === "bookings") {
    prepareBooking(data, current);
  }
  if (def.key === "daily-sales-plan") {
    prepareDailySalesPlan(data, branchId);
    const actor = dailySalesPlanActor(input);
    data.createdById = typeof current?.data.createdById === "number" && Number.isSafeInteger(current.data.createdById) && current.data.createdById > 0 ? current.data.createdById : actor.actorId;
    data.createdByName = typeof current?.data.createdByName === "string" && current.data.createdByName ? current.data.createdByName : actor.actorName;
    data.updatedById = actor.actorId;
    data.updatedByName = actor.actorName;
    appendDailySalesPlanAudit(data, actor, current ? "Actualizó borrador" : "Creó borrador", current?.data.dailySalesAudit);
  }
  if (def.key === "room-types") prepareRoomType(data, current, branchId);
  if (def.key === "workshop") {
    const serverManagedFields = [
      "workshopAudit", "lastWorkshopStaffId", "lastWorkshopStaffName", "lastWorkshopActorId", "lastWorkshopActorName",
      "sourceAppointmentId", "appointmentPhone", "warrantyClaimFor", "warrantyClaimLineId", "warrantyClaimServiceName", "warrantyClaimCoverageUntil", "warrantyClaimOpenedAt",
      "warrantyClaimResolution", "warrantyClaimResolutionNote", "warrantyClaimResolvedAt", "warrantyClaimResolvedBy", "warrantyClaimResolvedById",
      "workshopTrackingTokenHash", "workshopTrackingCreatedAt", "workshopTrackingRevokedAt", "workshopTrackingAvailable",
      "documentSaleId", "documentNumber", "documentType", "receiptIssuedAt", "deliveredAt", "warrantyUntil",
      "partsConsumedAt", "inventoryPartAllocations", "returnedInventoryParts", "returnedInventoryPartsAt",
      "cancelledAt", "cancellationReason", "cancelledSaleId", "customerNoticeStatus", "customerNoticeAt",
    ] as const;
    const internalOrigin = input.internalWorkshopOrigin;
    const allowedInitialFields = new Set(internalOrigin === "appointment" ? ["sourceAppointmentId", "appointmentPhone"] : internalOrigin === "warrantyClaim" ? ["warrantyClaimFor"] : []);
    for (const key of serverManagedFields) {
      if (current && key in current.data) data[key] = current.data[key];
      else if (!allowedInitialFields.has(key)) delete data[key];
    }
    for (const key of ["workshopPin", "workshopStaffId", "workshopActor", "actorId", "actorName", "actorRole", "internalWorkshopOrigin"]) delete data[key];
    prepareWorkshop(data, source, current);
  }
  if (def.key === "workshop") {
    const budgetChanged = workshopBudgetChanged(current, data);
    const previousTechnician = String(current?.data.technician || "");
    const assignedTechnician = String(data.technician || "");
    const technicianChanged = Boolean(current) && previousTechnician.trim().toLocaleLowerCase("es") !== assignedTechnician.trim().toLocaleLowerCase("es");
    if (technicianChanged) recordWorkshopTechnicianChange(data, input, previousTechnician, assignedTechnician);
    if (budgetChanged && input.workshopActor) recordWorkshopAction(data, input.workshopActor, "Actualizó líneas del presupuesto");
    else if (!technicianChanged) {
      const action = Number(data.warrantyClaimFor || 0) > 0 ? "Abrió una revisión de garantía"
        : Number(data.sourceAppointmentId || 0) > 0 ? "Convirtió una cita en orden"
          : current ? "Actualizó datos de la orden" : "Registró la recepción del equipo";
      recordWorkshopSessionAction(data, input, action);
    }
  }
  if (def.key === "workshop-appointments") prepareWorkshopAppointment(data, current, branchId);
  if (def.key === "rooms") {
    const roomTypeId = Number(source.roomTypeId ?? current?.data.roomTypeId ?? 0);
    if (roomTypeId > 0) {
      const roomType = record("room-types", roomTypeId, branchId);
      if (roomType.status === "archived") throw new AppError("Restaura el tipo de habitación antes de asignarlo.", 409);
      data.roomTypeId = roomType.id;
      data.type = String(roomType.data.name || data.type || "");
    } else delete data.roomTypeId;
    if (!current && source.status === undefined) data.status = "available";
    if (current) data.status = current.status;
  }
  if (def.key === "workshop" && (!current || !data.number)) {
    const settings = workshopSettingsForBranch(data.branchId || branchId);
    if (!settings) throw new AppError("Configura la serie de órdenes de esta sucursal antes de recibir equipos.", 409);
    const series = text(settings.data.series, "Serie de órdenes", true, 4).toUpperCase();
    if (!/^[A-Z0-9]+$/.test(series)) throw new AppError("La serie de órdenes solo admite letras y números.");
    const orderBranchId = String(data.branchId || branchId);
    const counterName = "workshop-order:" + orderBranchId;
    const initialOrderNumber = Number(settings.data.initialOrderNumber || 1);
    initializeCounter(counterName, Math.max(initialOrderNumber, nextWorkshopOrderSequence(orderBranchId, series)));
    data.number = series + "-" + String(counter(counterName)).padStart(6, "0");
  }
  const orderLineStatuses = def.key === "orders" && Array.isArray(data.items)
    ? data.items.map(value => object(value).prepStatus)
    : [];
  const itemOrderStatus = orderLineStatuses.length
    ? orderLineStatuses.every(value => value === "waiting")
      ? "waiting"
      : orderLineStatuses.every(value => value === "ready")
        ? "ready"
        : "preparing"
    : undefined;
  const status = itemOrderStatus || current?.status || defaultStatus(def, data);
  if (def.key === "print-settings" && readModuleRecords().some(item => item.module === def.key && item.id !== current?.id && item.status !== "archived"
    && String(item.data.branchId || "main") === branchId && String(item.data.documentType || "03") === String(data.documentType)
    && String(item.data.paper || "A4") === String(data.paper))) throw new AppError("Ya existe un diseño para esta sucursal, comprobante y papel. Edita el diseño existente.", 409);
  let saved = persist(def, data, status, current);
  if (def.key === "workshop-settings") {
    const settingsBranchId = String(saved.data.branchId || branchId);
    const counterName = "workshop-order:" + settingsBranchId;
    const initialOrderNumber = Number(saved.data.initialOrderNumber || 1);
    if (!current) {
      const nextOrderNumber = nextWorkshopOrderSequence(settingsBranchId, String(saved.data.series || "OS01"));
      initializeCounter(counterName, Math.max(initialOrderNumber, nextOrderNumber));
    }
    else if (initialOrderNumber !== Number(current.data.initialOrderNumber || 1)) {
      const hasWorkshopOrders = readModuleRecords().some(item => item.module === "workshop" && String(item.data.branchId || "main") === settingsBranchId);
      if (hasWorkshopOrders) throw new AppError("El número inicial no se puede cambiar después de crear órdenes en esta sucursal.", 409);
      setCounter(counterName, initialOrderNumber);
    }
  }
  if (def.key === "workshop" && !saved.data.partsConsumedAt && Array.isArray(saved.data.inventoryParts) && saved.data.inventoryParts.length > 0 && (saved.data.partsConsumption === "Al recibir el equipo" || current?.status === "repair")) {
    saved.data.inventoryPartAllocations = consumeWorkshopParts(saved.data.inventoryParts, saved);
    saved.data.partsConsumedAt = timestamp();
    saved = persist(def, saved.data, saved.status, saved);
  }
  if (def.key === "room-types" && current && current.data.name !== saved.data.name) {
    const roomDef = MODULES.find(item => item.key === "rooms")!;
    for (const room of readModuleRecords().filter(item => item.module === "rooms" && Number(item.data.roomTypeId) === saved.id)) {
      persist(roomDef, { ...room.data, type: String(saved.data.name) }, room.status, room);
    }
  }
  if (def.key === "exchange") {
    recordExchangeInventoryMovement(saved);
    recordExchangeCashMovement(saved);
  }
  if (def.key === "bookings" && !current && Number(saved.data.paid || 0) > 0) {
    const amount = cents(saved.data.paid, "Adelanto") / 100;
    const method = choice(saved.data.initialPaymentMethod ?? "Efectivo", ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio del adelanto");
    const reference = text(saved.data.initialPaymentReference, "Referencia del adelanto", false, 200);
    const paidAt = timestamp();
    const receipt = hotelPaymentReceipt(saved, saved.data.initialReceiptType, branchId, amount, paidAt);
    delete saved.data.initialPaymentMethod;
    delete saved.data.initialPaymentReference;
    delete saved.data.initialReceiptType;
    const cashRecord = recordCashIncome("bookings", saved, amount, method, reference, paidAt);
    saved.data.payments = [{ amount, method, reference, date: paidAt, kind: "Adelanto de reserva", cashRecordId: cashRecord.id, ...receipt }];
    return persist(def, saved.data, saved.status, saved);
  }
  if (def.key === "orders") {
    const restaurantSettings = restaurantSettingsForBranch(saved.data.branchId || branchId);
    if (restaurantSettings?.data.payment === "Al pedir" && !saved.data.saleId) {
      const paymentMethod = choice<PaymentMethod>(restaurantSettings.data.paymentMethod ?? "Efectivo", ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de cobro");
      if (!Array.isArray(saved.data.items)) throw new AppError("El pedido no tiene productos válidos.");
      const sale = createSale({
        type: "77", clientId: null, clientName: saved.data.clientName, clientDocument: "",
        items: restaurantSaleItems(saved), discountPercent: 0, paymentMethod, paid: saved.data.total,
        ...restaurantSaleCurrency(saved),
        clientAddress: String(saved.data.deliveryAddress || ""),
        notes: restaurantSaleNotes(saved), dueDate: "", branchId: String(saved.data.branchId || branchId), warehouseId: String(saved.data.warehouseId || input.warehouseId || ""),
      }, saved.data.branchId || branchId, true, true, saleAttribution(input), restaurantTaxRate(restaurantSettings, saved.data.restaurantTaxRate), true, true, true, 0, saleAuditActor(input));
      saved.data.saleId = sale.id;
      saved.data.saleNumber = sale.number;
      saved.data.paymentMethod = sale.paymentMethod;
      return persist(def, saved.data, saved.status, saved);
    }
  }
  return saved;
}

function prepareMenu(data: ModuleRecord["data"], source: Record<string, unknown>, current?: ModuleRecord) {
  const kind = choice(source.kind ?? current?.data.kind ?? "menu", ["menu", "combo"], "Tipo de carta");
  const branchId = String(current?.data.branchId || data.branchId || "main");
  data.branchId = branchId;
  data.kind = kind;
  data.name = text(data.name, kind === "combo" ? "Nombre del combo" : "Nombre de la carta", true, 120);
  data.description = text(data.description, "Descripción", false, 2000);
  if (kind === "combo") {
    const priceCents = cents(Number(data.price ?? source.price), "Precio fijo del combo");
    if (priceCents <= 0) throw new AppError("El precio fijo del combo debe ser mayor a cero.");
    const rawGroups = Array.isArray(source.groups) ? source.groups : Array.isArray(current?.data.groups) ? current.data.groups : [];
    if (rawGroups.length < 1 || rawGroups.length > 20) throw new AppError("Configura de 1 a 20 grupos de elección para el combo.");
    const groups = rawGroups.map((value, index) => {
      const group = object(value);
      const groupId = text(group.id ?? `group-${index + 1}`, `Identificador del grupo ${index + 1}`, true, 80);
      const name = text(group.name, `Nombre del grupo ${index + 1}`, true, 80);
      const selectionMode = choice(group.selectionMode ?? "single", ["single", "multiple"], `Selección de ${name}`);
      if (group.required !== undefined && typeof group.required !== "boolean") throw new AppError(`Indica si el grupo «${name}» es obligatorio.`);
      if (!Array.isArray(group.productIds) || group.productIds.length < 1 || group.productIds.length > 100) throw new AppError(`Agrega productos al grupo «${name}».`);
      const selected = new Set<number>();
      const productIds = group.productIds.map(value => {
        const productId = id(value);
        if (selected.has(productId)) throw new AppError(`El producto está repetido en «${name}».`);
        selected.add(productId);
        const product = readProductAtBranch(productId, branchId);
        if (!product.active || product.system || product.exchangeProduct) throw new AppError(`${product.name} no se puede usar en un combo.`);
        if (!productSupportsDirectSale(product.taxType)) throw new AppError(`${product.name}: ${taxTypeLabel(product.taxType)} requiere un cálculo tributario que los combos locales aún no implementan.`);
        return productId;
      });
      return { id: groupId, name, required: group.required === true, selectionMode, productIds };
    });
    if (new Set(groups.map(group => group.id)).size !== groups.length) throw new AppError("No repitas identificadores de grupos en el combo.");
    data.price = priceCents / 100;
    data.groups = groups;
    data.productIds = [];
    return;
  }
  const rawIds = source.productIds === undefined ? current?.data.productIds : source.productIds;
  if (!Array.isArray(rawIds) || rawIds.length > 300) throw new AppError("Selecciona hasta 300 productos para la carta.");
  const seen = new Set<number>();
  const productIds = rawIds.map(value => {
    const productId = id(value);
    if (isExchangeProductMapped(productId)) throw new AppError("Los productos de moneda se administran en POS Divisas.", 409);
    if (seen.has(productId)) throw new AppError("Un producto aparece repetido en la carta.");
    seen.add(productId);
    const product = readProductAtBranch(productId, branchId);
    if (!product.active || product.system) throw new AppError(`${product.name} no está disponible para la carta.`);
    if (!productSupportsDirectSale(product.taxType)) throw new AppError(`${product.name}: no puede agregarse a una carta activa hasta implementar su cálculo tributario local.`);
    return productId;
  });
  data.price = 0;
  data.groups = [];
  data.productIds = productIds;
}

function prepareCatalog(data: ModuleRecord["data"], source: Record<string, unknown>, current: ModuleRecord | undefined, branchId: string) {
  const name = text(data.name, "Nombre del catálogo", true, 120);
  const slug = text(data.slug, "Enlace", true, 80).toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new AppError("El enlace usa solo letras sin tilde, números y guiones.");
  if (current?.status === "active" && current.data.slug !== slug) throw new AppError("Pausa el catálogo antes de cambiar su enlace.", 409);
  if (readModuleRecords().some(item => item.module === "catalog" && item.id !== current?.id && item.data.slug === slug)) throw new AppError("Ese enlace ya pertenece a otro catálogo o está reservado por uno archivado.", 409);
  const rawIds = source.productIds === undefined ? current?.data.productIds : source.productIds;
  if (!Array.isArray(rawIds) || rawIds.length < 1 || rawIds.length > 300) throw new AppError("Selecciona entre 1 y 300 productos para el catálogo.");
  const seen = new Set<number>();
  const productIds = rawIds.map(value => {
    const productId = id(value);
    if (seen.has(productId)) throw new AppError("Un producto aparece repetido en el catálogo.");
    seen.add(productId);
    const product = readProductAtBranch(productId, branchId);
    if (!product.active || product.system) throw new AppError(`${product.name} no está disponible para el catálogo.`);
    if (isExchangeProductMapped(productId)) throw new AppError("Los productos de moneda se administran en POS Divisas.", 409);
    return productId;
  });
  const whatsapp = text(data.whatsapp, "WhatsApp", true, 30).replace(/\D/g, "");
  if (!/^\d{8,15}$/.test(whatsapp)) throw new AppError("Escribe el número de WhatsApp con código de país, entre 8 y 15 dígitos.");
  data.name = name;
  data.slug = slug;
  data.description = text(data.description, "Descripción", false, 2000);
  data.whatsapp = whatsapp;
  data.productIds = productIds;
}

function prepareCash(data: ModuleRecord["data"]) {
  data.amount = cents(data.amount, "Importe") / 100;
  if (!data.amount) throw new AppError("El importe debe ser mayor que cero.");
  data.date = date(data.date, "Fecha", true);
  data.kind = choice(data.kind, ["Ingreso", "Egreso"], "Tipo");
  data.currency = choice(data.currency, ["PEN", "USD", "EUR"], "Moneda");
  data.reason = text(data.reason, "Concepto", true, 300);
  data.detail = text(data.detail, "Detalle adicional", false, 250);
  data.method = choice(data.method ?? "Efectivo", ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de pago");
  data.reference = text(data.reference, "Referencia", false, 200);
  data.supplierName = text(data.supplierName, "Proveedor", false, 250);
  data.supplierDocument = text(data.supplierDocument, "Documento del proveedor", false, 20);
  data.supplierDocumentType = data.supplierDocumentType ? choice(data.supplierDocumentType, ["DNI", "RUC", "Otro documento"], "Tipo de documento del proveedor") : "";
  const supplierId = typeof data.supplierId === "number" ? data.supplierId : 0;
  if (supplierId > 0) {
    const supplier = readModuleRecords().find(record => record.module === "suppliers" && record.id === supplierId && record.status !== "archived");
    if (!supplier) throw new AppError("El proveedor seleccionado ya no está disponible.", 409);
    if (!data.supplierName) data.supplierName = typeof supplier.data.name === "string" ? supplier.data.name : "";
    if (!data.supplierDocument) data.supplierDocument = typeof supplier.data.document === "string" ? supplier.data.document : "";
    if (!data.supplierDocumentType) {
      const documentType = supplier.data.documentType;
      data.supplierDocumentType = ["DNI", "RUC", "CE"].includes(String(documentType)) ? String(documentType) : "Otro documento";
    }
  }
  data.voucherIncluded = choice(data.voucherIncluded ?? "Sin comprobante", ["Sin comprobante", "Con comprobante"], "Comprobante");
  if (data.voucherIncluded === "Con comprobante") {
    data.voucherType = choice(data.voucherType, ["Boleta", "Factura", "Nota de Venta"], "Tipo de comprobante");
    data.voucherNumber = text(data.voucherNumber, "Serie - número", true, 80);
  } else {
    data.voucherType = "";
    data.voucherNumber = "";
  }
}

function prepareExchange(data: ModuleRecord["data"]) {
  const amount = number(data.amount, "Cantidad", 0.01, 1_000_000);
  const rate = number(data.rate, "Tipo de cambio", 0.0001, 10_000);
  data.kind = choice(data.kind, ["Compra", "Venta"], "Operación");
  const currency = choice(data.currency, ["USD", "EUR"], "Moneda");
  data.currency = currency;
  data.amount = cents(amount, "Cantidad") / 100;
  data.rate = Math.round(rate * 10_000) / 10_000;
  data.date = date(data.date, "Fecha", true);
  data.exchangeRateMode = choice(data.exchangeRateMode ?? "Ingreso manual", ["Ingreso manual", "Cotización externa"], "Origen de la tasa");
  const quoteFields = [data.exchangeRateDate, data.exchangeRateSource, data.exchangeRateProvider, data.exchangeRateSide];
  const hasQuoteMetadata = quoteFields.some(value => value !== undefined && value !== null && String(value).trim() !== "");
  if (data.exchangeRateMode === "Cotización externa") {
    if (currency !== "USD" || quoteFields.some(value => value === undefined || value === null || String(value).trim() === "")) {
      throw new AppError("La cotización solo se guarda completa para operaciones USD.");
    }
    data.exchangeRateDate = date(data.exchangeRateDate, "Fecha de cotización", true);
    data.exchangeRateSource = text(data.exchangeRateSource, "Origen de cotización", true, 120);
    data.exchangeRateProvider = text(data.exchangeRateProvider, "Proveedor de cotización", true, 120);
    data.exchangeRateSide = choice(data.exchangeRateSide, ["Compra", "Venta"], "Tipo de cotización");
    if (String(data.exchangeRateProvider) !== "apis.net.pe" || !String(data.exchangeRateSource).toLocaleLowerCase("es").includes("sunat")) {
      throw new AppError("La cotización externa no coincide con la fuente configurada.");
    }
    if (String(data.exchangeRateDate) > String(data.date)) throw new AppError("La fecha de cotización no puede ser posterior a la operación.");
  } else {
    if (hasQuoteMetadata) throw new AppError("Una tasa manual no puede incluir datos de cotización externa.");
    delete data.exchangeRateDate;
    delete data.exchangeRateSource;
    delete data.exchangeRateProvider;
    delete data.exchangeRateSide;
  }
  data.clientName = text(data.clientName, "Cliente", true, 250);
  data.document = text(data.document, "Documento", false, 20);
  const branchId = String(data.branchId || "main");
  data.businessSnapshot = { ...getBusinessIdentitySnapshot(branchId) };
  const warehouseId = resolveWarehouseId(data.warehouseId, branchId);
  data.warehouseId = warehouseId;
  data.paymentMethod = choice(data.paymentMethod ?? "Efectivo", ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de pago");
  data.paymentCondition = "Contado";
  data.receiptType = choice(data.receiptType ?? "Nota de venta", ["Boleta", "Factura", "Nota de venta"], "Comprobante local");
  data.series = text(data.series ?? "B001", "Serie local", true, 8).toUpperCase();
  if (!/^[A-Z0-9]{1,8}$/.test(String(data.series))) throw new AppError("La serie admite de 1 a 8 letras o números.");
  if (data.receiptType === "Factura" && !/^\d{11}$/.test(String(data.document))) throw new AppError("La factura local requiere un RUC de 11 dígitos.");
  data.receiptNumber = `${String(data.series)}-${String(counter(`exchange-receipt:${branchId}:${String(data.receiptType)}`)).padStart(8, "0")}`;
  const receivedPen = cents(data.receivedPen ?? rounded(amount * Number(data.rate)), "Importe recibido") / 100;
  const operationTotal = rounded(Number(data.amount) * Number(data.rate));
  if (data.kind === "Venta" && receivedPen < operationTotal) throw new AppError("El importe recibido no cubre el total de la operación.");
  data.receivedPen = receivedPen;
  data.changePen = data.kind === "Venta" ? rounded(receivedPen - operationTotal) : 0;
  if (rounded(amount * Number(data.rate)) <= 0) throw new AppError("El equivalente en soles debe ser mayor que cero.");
  const mappings = readState(branchId).settings.exchangeProductsByBranch?.[branchId];
  const productId = mappings?.[currency];
  if (!productId) throw new AppError(`Configura el producto de ${currency} para esta sucursal antes de operar.`, 409);
  const product = readProductAtWarehouse(productId, branchId, warehouseId);
  if (!product.active || product.system || product.unit.toLowerCase() === "servicio" || product.managesBatches) throw new AppError("El producto vinculado a la moneda ya no cumple los requisitos de inventario.", 409);
  data.productId = productId;
  data.productName = product.name;
  if (data.kind === "Venta") {
    const available = readModuleRecords().filter(item => item.module === "exchange" && String(item.data.branchId || "main") === branchId && resolveWarehouseId(item.data.warehouseId, branchId) === warehouseId && item.data.currency === data.currency && !["cancelled", "archived"].includes(item.status)).reduce((sum, item) => sum + (item.data.kind === "Compra" ? 1 : -1) * Number(item.data.amount || 0), 0);
    if (amount > available) throw new AppError(`Saldo insuficiente de ${currency}. Disponible: ${rounded(available)}.`, 409);
    if (amount > product.stock) throw new AppError(`El inventario de ${currency} está desincronizado. Revisa el historial antes de continuar.`, 409);
    data.averageCost = Math.round(product.cost * 10_000) / 10_000;
    data.profit = rounded(amount * (Number(data.rate) - product.cost));
  } else {
    if (product.stock + amount > 1_000_000) throw new AppError("El saldo de la moneda supera el límite permitido.");
    data.averageCost = Math.round(((product.stock * product.cost + amount * Number(data.rate)) / (product.stock + amount)) * 10_000) / 10_000;
    data.profit = 0;
  }
}

function preparePurchase(data: ModuleRecord["data"], source: Record<string, unknown>, current: ModuleRecord | undefined, actor: Record<string, unknown>) {
  const branchId = resolveBranchId(data.branchId);
  const warehouseId = resolveWarehouseId(data.warehouseId, branchId);
  const supplierId = id(data.supplierId);
  const supplier = record("suppliers", supplierId);
  if (supplier.status === "archived") throw new AppError("El proveedor está archivado.");
  const documentType = choice(source.documentType ?? current?.data.documentType ?? "Factura", ["Factura", "Boleta", "Orden de compra", "Otro documento", "Nota de Crédito", "Nota de Débito"], "Tipo de documento");
  const adjustment = documentType === "Nota de Crédito" || documentType === "Nota de Débito";
  const creditReasons = ["Anulación de la operación", "Anulación por error en el RUC", "Corrección por error en la descripción", "Descuento global", "Descuento por ítem", "Devolución total", "Devolución por ítem", "Bonificación", "Disminución en el valor", "Otros Conceptos", "Modificación Fecha Crédito"];
  const debitReasons = ["Intereses por mora", "Aumento en el valor", "Penalidades/ otros conceptos"];
  const noteReason = adjustment ? choice(source.noteReason ?? current?.data.noteReason, documentType === "Nota de Crédito" ? creditReasons : debitReasons, "Motivo de la nota") : "";
  const returnsStock = documentType === "Nota de Crédito" && ["Anulación de la operación", "Devolución total", "Devolución por ítem"].includes(noteReason);
  if (!Array.isArray(source.items) || source.items.length === 0 || source.items.length > 300) throw new AppError("Agrega entre 1 y 300 productos a la compra.");
  const currency = choice(source.currency ?? current?.data.currency ?? "PEN", ["PEN", "USD"], "Moneda de compra");
  const exchangeRate = currency === "USD"
    ? Math.round(number(source.exchangeRate ?? current?.data.exchangeRate, "Tipo de cambio (PEN por USD)", 0.0001, 1_000_000) * 10_000) / 10_000
    : 1;
  const toPenCents = (amount: number) => currency === "USD" ? Math.round(amount * exchangeRate) : amount;
  const taxRate = Number(choice(String(source.taxRate ?? current?.data.taxRate ?? taxRateForBranch(branchId)), ["18", "10.5"], "IGV de compra"));
  data.taxRate = taxRate;
  const items = source.items.map((value, index) => {
    const line = object(value);
    const productId = id(line.productId);
    if (isExchangeProductMapped(productId)) throw new AppError("Los productos de moneda no se reciben mediante compras.", 409);
    const product = entity<ReturnType<typeof readState>["products"][number]>("products", productId, "Producto");
    if (!product.active) throw new AppError(`${product.name} está archivado.`);
    const amount = quantity(line.quantity, `Cantidad de la línea ${index + 1}`, 0.001);
    const documentCostCents = cents(line.cost, `Costo de la línea ${index + 1}`);
    const costCents = toPenCents(documentCostCents);
    const lineTotalCents = Math.round(amount * costCents);
    const documentLineTotalCents = Math.round(amount * documentCostCents);
    const lineTaxType = line.taxType === undefined ? purchaseTaxType(product.taxType) : choice(line.taxType, ["10", "20", "30"], `Afectación IGV de la línea ${index + 1}`);
    const lineTaxRate = line.taxRate === undefined ? taxRate : Number(choice(String(line.taxRate), ["18", "10.5"], `Tasa IGV de la línea ${index + 1}`));
    const lineSubtotalCents = lineTaxType === "10" ? Math.round(lineTotalCents / (1 + lineTaxRate / 100)) : lineTotalCents;
    const documentLineSubtotalCents = lineTaxType === "10" ? Math.round(documentLineTotalCents / (1 + lineTaxRate / 100)) : documentLineTotalCents;
    const supplierCode = text(line.supplierCode, "Código del proveedor", false, 120);
    const supplierName = text(line.supplierName, "Nombre del producto del proveedor", false, 250);
    const batchCode = text(line.batchCode, "Lote", false, 80);
    const expiresAt = product.managesBatches && !adjustment ? date(line.expiresAt, "Vencimiento", true) : "";
    if (product.managesBatches && (!adjustment || returnsStock) && !batchCode) throw new AppError(`Indica el lote para ${product.name}.`);
    return {
      productId, code: product.code, name: product.name, unit: product.unit, taxType: lineTaxType,
      ...(lineTaxType === "10" ? { taxRate: lineTaxRate } : {}),
      ...(supplierCode ? { supplierCode } : {}), ...(supplierName ? { supplierName } : {}),
      quantity: amount, cost: costCents / 100, documentCost: documentCostCents / 100,
      subtotal: lineSubtotalCents / 100, documentSubtotal: documentLineSubtotalCents / 100,
      tax: (lineTotalCents - lineSubtotalCents) / 100, total: lineTotalCents / 100,
      documentTax: (documentLineTotalCents - documentLineSubtotalCents) / 100, documentTotal: documentLineTotalCents / 100,
      ...(line.supplierAliasConfirmed === true && (supplierCode || supplierName) ? { supplierAliasConfirmed: true } : {}),
      batchCode, expiresAt,
    };
  });
  const itemsTotalCents = items.reduce((sum, item) => sum + Math.round(item.total * 100), 0);
  const documentItemsTotalCents = items.reduce((sum, item) => sum + Math.round(item.documentTotal * 100), 0);
  if (!Number.isSafeInteger(itemsTotalCents)) throw new AppError("El total de las líneas supera el límite seguro de cálculo.");
  const discountMode = choice(source.discountMode ?? current?.data.discountMode ?? "percent", ["percent", "fixed"], "Modo de descuento");
  const documentDiscountValueCents = cents(source.discountValue ?? current?.data.documentDiscountValue ?? current?.data.discountValue ?? 0, "Descuento");
  if (discountMode === "percent" && documentDiscountValueCents > 10_000) throw new AppError("El descuento porcentual no puede superar el 100%.");
  const discountValueCents = discountMode === "fixed" ? toPenCents(documentDiscountValueCents) : documentDiscountValueCents;
  const discountAmountCents = discountMode === "percent" ? Math.round(itemsTotalCents * discountValueCents / 10_000) : discountValueCents;
  const documentDiscountAmountCents = discountMode === "percent" ? Math.round(documentItemsTotalCents * documentDiscountValueCents / 10_000) : documentDiscountValueCents;
  if (discountAmountCents > itemsTotalCents) throw new AppError("El descuento no puede superar el importe de las líneas.");
  const documentOtherChargesCents = cents(source.otherCharges ?? current?.data.documentOtherCharges ?? current?.data.otherCharges ?? 0, "Otros cargos");
  const otherChargesCents = toPenCents(documentOtherChargesCents);
  const totalCents = itemsTotalCents - discountAmountCents + otherChargesCents;
  const documentTotalCents = documentItemsTotalCents - documentDiscountAmountCents + documentOtherChargesCents;
  if (!Number.isSafeInteger(totalCents)) throw new AppError("El total de la compra supera el límite seguro de cálculo.");
  const total = totalCents / 100;
  const subtotal = rounded(items.reduce((sum, item) => sum + item.subtotal, 0));
  const tax = rounded(items.reduce((sum, item) => sum + item.tax, 0));
  const documentPaidCents = cents(source.paid ?? current?.data.documentPaid ?? (currency === "USD" ? Number(current?.data.paid || 0) / exchangeRate : current?.data.paid) ?? 0, "Importe pagado");
  const paidCents = toPenCents(documentPaidCents);
  const paid = paidCents / 100;
  if (paid > total) throw new AppError("El abono no puede superar el total de la compra.");
  const rawSupplierType = String(source.supplierDocumentType ?? current?.data.supplierDocumentType ?? supplier.data.documentType ?? "");
  const legacySupplierTypes: Record<string, string> = { RUC: "6", "R.U.C.": "6", DNI: "1", "D.N.I.": "1", CE: "4", Pasaporte: "7", "Otro documento": "0", Otro: "0" };
  const supplierType = legacySupplierTypes[rawSupplierType] || rawSupplierType || "0";
  data.supplierDocumentType = choice(supplierType, ["0", "1", "4", "6", "7", "A", "B", "C", "D"], "Tipo de documento del proveedor");
  data.supplierDocument = text(source.supplierDocument ?? current?.data.supplierDocument ?? supplier.data.document, "Documento del proveedor", false, 20);
  const supplierName = text(source.supplierName ?? current?.data.supplierName ?? supplier.data.name, "Proveedor", true, 250);
  data.supplierAddress = text(source.supplierAddress ?? current?.data.supplierAddress ?? supplier.data.address, "Dirección del proveedor", false, 250);
  data.supplierDistrict = text(source.supplierDistrict ?? current?.data.supplierDistrict ?? supplier.data.district, "Distrito del proveedor", false, 250);
  const supplierEmail = text(source.supplierEmail ?? current?.data.supplierEmail ?? supplier.data.email, "Correo del proveedor", false, 250);
  if (supplierEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supplierEmail)) throw new AppError("Correo del proveedor: correo inválido.");
  data.supplierEmail = supplierEmail;
  data.supplierPhone = text(source.supplierPhone ?? current?.data.supplierPhone ?? supplier.data.phone, "Celular del proveedor", false, 30);
  const branch = readModuleRecords().find(item => item.module === "branches" && String(item.id) === branchId);
  data.supplierId = supplierId;
  data.supplierName = supplierName;
  data.branchCode = typeof current?.data.branchCode === "string" ? current.data.branchCode : typeof branch?.data.code === "string" ? branch.data.code : "";
  if (current) {
    if (typeof current.data.createdById === "number") data.createdById = current.data.createdById;
    if (typeof current.data.createdByName === "string") data.createdByName = current.data.createdByName;
  } else if (typeof actor.actorId === "number" && Number.isSafeInteger(actor.actorId) && actor.actorId > 0) {
    data.createdById = actor.actorId;
    data.createdByName = text(actor.actorName, "Usuario creador", true, 150);
  }
  data.items = items;
  data.subtotal = subtotal;
  data.tax = tax;
  data.total = total;
  data.currency = currency;
  data.documentSubtotal = rounded(items.reduce((sum, item) => sum + item.documentSubtotal, 0));
  data.documentTax = rounded(items.reduce((sum, item) => sum + item.documentTax, 0));
  data.documentTotal = documentTotalCents / 100;
  data.documentDiscountValue = documentDiscountValueCents / 100;
  data.documentDiscountAmount = documentDiscountAmountCents / 100;
  data.documentOtherCharges = documentOtherChargesCents / 100;
  if (currency === "USD") {
    data.exchangeRate = exchangeRate;
    const quoteSource = source.exchangeRateSource ?? current?.data.exchangeRateSource;
    const quoteDate = source.exchangeRateDate ?? current?.data.exchangeRateDate;
    if (typeof quoteSource === "string" && quoteSource.trim()) {
      data.exchangeRateSource = text(quoteSource, "Origen del tipo de cambio", true, 120);
      data.exchangeRateDate = date(quoteDate, "Fecha del tipo de cambio", true);
      if (String(data.exchangeRateDate) > String(data.date)) throw new AppError("La fecha de cotización no puede ser posterior a la compra.");
    } else {
      delete data.exchangeRateSource;
      delete data.exchangeRateDate;
    }
  } else {
    delete data.exchangeRate;
    delete data.exchangeRateSource;
    delete data.exchangeRateDate;
  }
  data.discountMode = discountMode;
  data.discountValue = discountValueCents / 100;
  data.discountAmount = discountAmountCents / 100;
  data.otherCharges = otherChargesCents / 100;
  data.documentType = documentType;
  data.paid = documentType === "Nota de Crédito" ? 0 : paid;
  data.documentPaid = documentType === "Nota de Crédito" ? 0 : documentPaidCents / 100;
  data.number = text(data.number, "Serie y número", true, 80);
  data.date = date(data.date, "Fecha", true);
  const normalizedDocumentNumber = String(data.number).replace(/[^a-z0-9]/gi, "").toUpperCase();
  const duplicateDocument = readModuleRecords().find(item => item.module === "purchases" && item.id !== current?.id && item.status !== "archived" && item.data.documentType === documentType && Number(item.data.supplierId) === supplierId && String(item.data.branchId || "main") === String(data.branchId || "main") && String(item.data.number || "").replace(/[^a-z0-9]/gi, "").toUpperCase() === normalizedDocumentNumber);
  if (duplicateDocument) throw new AppError(`Ya existe el documento ${String(data.number)} para este proveedor y sucursal.`, 409);
  if (adjustment) {
    const modifiedDocumentType = choice(source.modifiedDocumentType ?? current?.data.modifiedDocumentType ?? "Factura", ["Factura", "Boleta"], "Tipo de documento modificado");
    const modifiedSeries = text(source.modifiedSeries ?? current?.data.modifiedSeries, "Serie del documento modificado", true, 8).toUpperCase();
    if (!/^[A-Z0-9]{1,8}$/.test(modifiedSeries)) throw new AppError("La serie del documento modificado admite de 1 a 8 letras o números.");
    const modifiedNumber = text(source.modifiedNumber ?? current?.data.modifiedNumber, "Número del documento modificado", true, 20);
    const modifiedDate = date(source.modifiedDate ?? current?.data.modifiedDate, "Fecha del documento modificado", true);
    const rawAdjustsPurchaseId = source.adjustsPurchaseId ?? current?.data.adjustsPurchaseId;
    if (rawAdjustsPurchaseId !== undefined && rawAdjustsPurchaseId !== null && rawAdjustsPurchaseId !== "") {
      const targetId = id(rawAdjustsPurchaseId);
      const target = readModuleRecords().find(item => item.module === "purchases" && item.id === targetId);
      if (!target || target.id === current?.id || target.status !== "received" || ["Nota de Crédito", "Nota de Débito"].includes(String(target.data.documentType))) throw new AppError("La compra local de referencia debe estar recibida y no ser otra nota.");
      if (Number(target.data.supplierId) !== supplierId || String(target.data.branchId || "main") !== branchId || resolveWarehouseId(target.data.warehouseId, branchId) !== warehouseId) throw new AppError("La compra local de referencia debe corresponder al mismo proveedor, sucursal y almacén.");
      const normalizedTarget = String(target.data.number || "").replace(/[^a-z0-9]/gi, "").toUpperCase();
      const normalizedReference = `${modifiedSeries}-${modifiedNumber}`.replace(/[^a-z0-9]/gi, "").toUpperCase();
      if (target.data.documentType !== modifiedDocumentType || normalizedTarget !== normalizedReference || String(target.data.date || "") !== modifiedDate) throw new AppError("El tipo, número o fecha del documento modificado no coincide con la compra local seleccionada.");
      data.adjustsPurchaseId = targetId;
    } else delete data.adjustsPurchaseId;
    data.modifiedDocumentType = modifiedDocumentType;
    data.modifiedSeries = modifiedSeries;
    data.modifiedNumber = modifiedNumber;
    data.modifiedDate = modifiedDate;
    data.noteReason = noteReason;
    if (documentType === "Nota de Crédito") {
      if (paid > 0) throw new AppError("Una nota de crédito se registra como saldo a favor, no como un pago a proveedor.");
      data.paymentCondition = "Contado";
      data.dueDate = "";
    } else {
      data.paymentCondition = choice(source.paymentCondition ?? current?.data.paymentCondition ?? (data.dueDate ? "Crédito" : "Contado"), ["Contado", "Crédito"], "Condición de pago");
      data.dueDate = data.paymentCondition === "Crédito" ? date(data.dueDate, "Vencimiento") : "";
    }
  } else {
    for (const key of ["adjustsPurchaseId", "modifiedDocumentType", "modifiedSeries", "modifiedNumber", "modifiedDate", "noteReason"]) delete data[key];
    data.paymentCondition = choice(source.paymentCondition ?? current?.data.paymentCondition ?? (data.dueDate ? "Crédito" : "Contado"), ["Contado", "Crédito"], "Condición de pago");
    data.dueDate = data.paymentCondition === "Crédito" ? date(data.dueDate, "Vencimiento") : "";
  }
  data.paymentMethod = choice(source.paymentMethod ?? current?.data.paymentMethod ?? "Efectivo", ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de pago");
  data.paymentReference = text(source.paymentReference ?? current?.data.paymentReference, "Referencia", false, 200);
  data.paymentHistory = Array.isArray(current?.data.paymentHistory) ? current.data.paymentHistory : [];
  if (data.paymentCondition === "Crédito" && !data.dueDate) throw new AppError("Indica el vencimiento de la compra al crédito.");
  if (data.documentType !== "Nota de Crédito" && paid < total && !data.dueDate) throw new AppError("Indica el vencimiento de la deuda pendiente.");
}

function prepareRestaurantSettings(data: ModuleRecord["data"]) {
  data.sharedTablet = choice(data.sharedTablet ?? "Apagado", ["Apagado", "Encendido"], "Control de tablet compartida");
  data.taxRate = choice(data.taxRate ?? "18", ["18", "10.5"], "IGV del restaurante");
  data.kitchenTicketPaper = choice(data.kitchenTicketPaper ?? "A4", ["A4", "Ticket 80 mm", "Ticket 58 mm"], "Papel de comanda");
  data.kitchenTicketTemplate = choice(data.kitchenTicketTemplate ?? "Clásica", ["Clásica", "Letra grande", "Enmarcada", "Ahorra papel"], "Diseño de comanda");
  data.kitchenTicketShowPrices = choice(data.kitchenTicketShowPrices ?? "No", ["No", "Sí"], "Mostrar precios en comandas");
  data.ticketFooter = text(data.ticketFooter, "Pie de comanda", false, 500);
  data.prebillPaper = choice(data.prebillPaper ?? "Ticket 80 mm", ["Ticket 80 mm", "Ticket 58 mm"], "Papel de precuenta");
  data.prebillTemplate = choice(data.prebillTemplate ?? "Clásica", ["Clásica", "Con tu negocio", "Para factura", "Ahorra papel"], "Diseño de precuenta");
  data.prebillShowUnitPrices = choice(data.prebillShowUnitPrices ?? "No", ["No", "Sí"], "Mostrar precios unitarios en precuenta");
  data.prebillFooter = text(data.prebillFooter, "Pie de precuenta", false, 500);
  const currency = choice(data.currency ?? "PEN", ["PEN", "USD"], "Moneda del restaurante");
  data.currency = currency;
  const exchangeRateValue = typeof data.exchangeRate === "string" ? data.exchangeRate.trim() ? Number(data.exchangeRate) : undefined : data.exchangeRate;
  if (currency === "USD" || (exchangeRateValue !== undefined && exchangeRateValue !== null)) {
    const exchangeRate = number(exchangeRateValue, "Tipo de cambio (PEN por USD)", 0.0001, 1_000_000);
    data.exchangeRate = Math.round(exchangeRate * 10_000) / 10_000;
  } else {
    data.exchangeRate = "";
  }
  data.defaultService = choice(data.defaultService ?? "Aquí", ["Aquí", "Llevar"], "Tipo de pedido por defecto");
  data.tableOnReceipt = choice(data.tableOnReceipt ?? "Apagado", ["Apagado", "Encendido"], "Mesa en boleta o factura");
  data.preparationStages = choice(data.preparationStages ?? "Apagado", ["Apagado", "Encendido"], "Estado «Preparando»");
  const quickNotes = Array.isArray(data.quickNotes) ? data.quickNotes : [];
  if (quickNotes.length > 50) throw new AppError("Configura hasta 50 notas rápidas.");
  const quickNoteIds = new Set<string>(), quickNoteNames = new Set<string>();
  data.quickNotes = quickNotes.map((value, index) => {
    const source = object(value), noteId = text(source.id, `Identificador de nota ${index + 1}`, true, 80), name = text(source.name, `Nota rápida ${index + 1}`, true, 80).trim();
    const color = choice(source.color ?? "Gris", ["Gris", "Rojo (crítico)", "Naranja", "Ámbar", "Verde", "Azul", "Morado", "Rosa"], `Color de la nota ${index + 1}`);
    const key = name.toLocaleLowerCase("es");
    if (quickNoteIds.has(noteId) || quickNoteNames.has(key)) throw new AppError("No repitas el identificador ni el texto de una nota rápida.");
    quickNoteIds.add(noteId); quickNoteNames.add(key);
    return { id: noteId, name, color };
  });
  const branchId = resolveBranchId(data.branchId);
  const categories = readState(branchId).categories;
  const products = readState(branchId).products.filter(product => product.active && !product.system && !product.exchangeProduct);
  const dishGroups = Array.isArray(data.dishOptionGroups) ? data.dishOptionGroups : [];
  if (dishGroups.length > 80) throw new AppError("Configura hasta 80 grupos de opciones para platos.");
  const groupIds = new Set<string>(), groupNames = new Set<string>();
  data.dishOptionGroups = dishGroups.map((value, index) => {
    const source = object(value);
    const groupId = text(source.id, `Identificador del grupo ${index + 1}`, true, 80);
    const name = text(source.name, `Grupo de opciones ${index + 1}`, true, 80).trim();
    const key = name.toLocaleLowerCase("es");
    if (groupIds.has(groupId) || groupNames.has(key)) throw new AppError("No repitas el identificador ni el nombre de un grupo de opciones.");
    groupIds.add(groupId); groupNames.add(key);
    const selectionMode = choice(source.selectionMode ?? "single", ["single", "multiple", "remove"], `Tipo de selección de ${name}`);
    if (source.required !== undefined && typeof source.required !== "boolean") throw new AppError(`Indica si el grupo ${name} es obligatorio.`);
    const required = source.required === true;
    const receiptMode = choice(source.receiptMode ?? "inline", ["inline", "separate"], `Presentación en comprobante de ${name}`);
    const categoryIdsRaw = Array.isArray(source.categoryIds) ? source.categoryIds : [];
    const productIdsRaw = Array.isArray(source.productIds) ? source.productIds : [];
    if (categoryIdsRaw.length > 50 || productIdsRaw.length > 100) throw new AppError(`El grupo ${name} supera el número permitido de categorías o platos.`);
    const categoryIds = categoryIdsRaw.map(value => id(value));
    const productIds = productIdsRaw.map(value => id(value));
    if (!categoryIds.length && !productIds.length) throw new AppError(`Asigna el grupo ${name} al menos a una categoría o plato.`);
    if (new Set(categoryIds).size !== categoryIds.length || categoryIds.some(categoryId => !categories.some(category => category.id === categoryId))) throw new AppError(`Una categoría del grupo ${name} ya no está disponible.`, 409);
    if (new Set(productIds).size !== productIds.length || productIds.some(productId => !products.some(product => product.id === productId))) throw new AppError(`Un plato del grupo ${name} ya no está disponible.`, 409);
    const optionsRaw = Array.isArray(source.options) ? source.options : [];
    if (optionsRaw.length < 1 || optionsRaw.length > 20) throw new AppError(`El grupo ${name} necesita entre 1 y 20 opciones.`);
    const optionIds = new Set<string>(), optionNames = new Set<string>();
    const options = optionsRaw.map((optionValue, optionIndex) => {
      const option = object(optionValue);
      const optionId = text(option.id, `Identificador de la opción ${optionIndex + 1} de ${name}`, true, 80);
      const optionName = text(option.name, `Opción ${optionIndex + 1} de ${name}`, true, 80).trim();
      const optionKey = optionName.toLocaleLowerCase("es");
      if (optionIds.has(optionId) || optionNames.has(optionKey)) throw new AppError(`No repitas opciones dentro del grupo ${name}.`);
      optionIds.add(optionId); optionNames.add(optionKey);
      const price = cents(option.price ?? 0, `Precio adicional de ${optionName}`);
      if (selectionMode === "remove" && price > 0) throw new AppError(`Retirar ${optionName} no puede tener recargo.`);
      return { id: optionId, name: optionName, price: price / 100 };
    });
    return { id: groupId, name, selectionMode, required, receiptMode, categoryIds, productIds, options };
  });
  const categoryRoutes = text(data.categoryStations, "Destinos por categoría", false, 4000).split(/\r?\n/).map(item => item.trim()).filter(Boolean).map((line, index) => {
    const separator = line.indexOf("=");
    if (separator < 1) throw new AppError(`Destino por categoría ${index + 1}: usa el formato Categoría=Estación.`);
    const requestedName = line.slice(0, separator).trim(), station = text(line.slice(separator + 1), "Estación", true, 120);
    const category = categories.find(item => item.name.toLocaleLowerCase("es") === requestedName.toLocaleLowerCase("es"));
    if (!category) throw new AppError(`La categoría ${requestedName || "indicada"} no existe en esta sucursal.`, 409);
    return { name: category.name, station };
  });
  if (categoryRoutes.length > 50) throw new AppError("Configura hasta 50 destinos por categoría.");
  if (new Set(categoryRoutes.map(item => item.name.toLocaleLowerCase("es"))).size !== categoryRoutes.length) throw new AppError("No repitas categorías en los destinos de preparación.");
  data.categoryStations = categoryRoutes.map(item => `${item.name}=${item.station}`).join("\n");
  data.deliveryEnabled = choice(data.deliveryEnabled ?? "Apagado", ["Apagado", "Encendido"], "Delivery");
  data.deliveryFeePayer = choice(data.deliveryFeePayer ?? "El restaurante", ["El repartidor", "El restaurante"], "Quién cobra el envío");
  data.deliveryTracking = choice(data.deliveryTracking ?? "Apagado", ["Apagado", "Encendido"], "Seguimiento de entrega");
  data.deliveryAddMode = choice(data.deliveryAddMode ?? "Todo el delivery", ["Todo el delivery", "Solo lo nuevo"], "Al agregar a un delivery");
  const channels = text(data.deliveryChannels, "Canales del pedido", false, 2000).split(/\r?\n/).map(item => item.trim()).filter(Boolean);
  if (channels.length > 20 || channels.some(item => item.length > 50)) throw new AppError("Registra hasta 20 canales; cada nombre admite 50 caracteres.");
  const channelKeys = channels.map(item => item.toLocaleLowerCase("es"));
  if (new Set(channelKeys).size !== channelKeys.length) throw new AppError("No repitas canales del pedido.");
  data.deliveryChannels = channels.join("\n");
}

function restaurantDishGroupsForProduct(settings: ModuleRecord | undefined, product: Product) {
  const groups = Array.isArray(settings?.data.dishOptionGroups) ? settings.data.dishOptionGroups.map(value => object(value)) : [];
  return groups.filter(group =>
    (Array.isArray(group.categoryIds) && group.categoryIds.some(value => Number(value) === product.categoryId)) ||
    (Array.isArray(group.productIds) && group.productIds.some(value => Number(value) === product.id))
  ).sort((left, right) => {
    const leftCategory = Array.isArray(left.categoryIds) && left.categoryIds.some(value => Number(value) === product.categoryId) ? 0 : 1;
    const rightCategory = Array.isArray(right.categoryIds) && right.categoryIds.some(value => Number(value) === product.categoryId) ? 0 : 1;
    return leftCategory - rightCategory;
  });
}

function restaurantSaleNotes(order: ModuleRecord) {
  const base = `Pedido de restaurante #${String(order.data.dailyNumber || order.id)}`;
  const settings = restaurantSettingsForBranch(order.data.branchId);
  const tableId = Number(order.data.tableId || 0);
  const table = settings?.data.tableOnReceipt === "Encendido" && tableId > 0
    ? readModuleRecords().find(item => item.module === "tables" && item.id === tableId && String(item.data.branchId || "main") === String(order.data.branchId || "main"))
    : undefined;
  const tableNote = table ? ` · Mesa ${String(table.data.name || tableId)}` : "";
  const delivery = order.data.service === "Delivery"
    ? ` · Delivery ${String(order.data.deliveryChannel || "Directo")} · ${String(order.data.deliveryPhone || "")}`
    : "";
  const notes = String(order.data.notes || "");
  return `${base}${tableNote}${delivery}${notes ? ` · ${notes}` : ""}`;
}

function restaurantDeliveryServiceProduct(): Product {
  const code = "SYS-RESTAURANT-DELIVERY";
  const row = db().prepare("SELECT id,data FROM products WHERE code=?").get(code) as Record<string, unknown> | undefined;
  if (row) {
    const product = JSON.parse(String(row.data)) as Product;
    if (!product.system || product.unit.toLowerCase() !== "servicio") throw new AppError("El código interno del envío del restaurante está ocupado por otro producto.", 409);
    return product;
  }
  const product: Product = { id: 0, code, name: "Envío delivery", unit: "Servicio", brand: "", categoryId: null, price: 0, cost: 0, stock: 0, minStock: 0, taxType: "10", active: true, notes: "Cargo interno de delivery; no pertenece al catálogo público.", managesBatches: false, batches: [], branchInventory: { main: { stock: 0, batches: [] } }, system: true };
  product.id = Number(db().prepare("INSERT INTO products(code,data) VALUES(?,'{}')").run(code).lastInsertRowid);
  db().prepare("UPDATE products SET data=? WHERE id=?").run(JSON.stringify(product), product.id);
  return product;
}

function restaurantSaleItems(order: ModuleRecord) {
  const items: Record<string, unknown>[] = [];
  for (const value of Array.isArray(order.data.items) ? order.data.items : []) {
    const line = object(value), productId = id(line.productId), optionSignature = JSON.stringify(line.dishOptions || []), existing = line.comboId ? undefined : items.find(item => !item.comboId && Number(item.productId) === productId && JSON.stringify(item.dishOptions || []) === optionSignature && Boolean(item.icbperApplies) === (line.icbperApplies === true));
    if (!existing) { items.push({ ...line, catalogPriceCurrency: line.catalogPriceCurrency === "USD" ? "USD" : "PEN" }); continue; }
    if (Number(existing.price) !== Number(line.price) || Number(existing.priceOptionId || 0) !== Number(line.priceOptionId || 0)) throw new AppError("El Delivery contiene el mismo producto con opciones de precio distintas.", 409);
    existing.quantity = quantity(Number(existing.quantity) + Number(line.quantity), "Cantidad de venta", 0.001);
    if (existing.icbperApplies === true || line.icbperApplies === true) {
      existing.icbperApplies = true;
      existing.icbperUnits = Number(existing.quantity);
      existing.icbperRate = ICBPER_UNIT_RATE_PEN;
      existing.icbperAmount = Math.round(Number(existing.icbperUnits) * ICBPER_UNIT_RATE_PEN * 100) / 100;
    }
  }
  if (order.data.service === "Delivery" && order.data.deliveryFeePayer === "El restaurante" && Number(order.data.deliveryFee || 0) > 0) {
    items.push({ productId: restaurantDeliveryServiceProduct().id, quantity: 1, price: Number(order.data.deliveryFee) });
  }
  return items;
}

function restaurantSaleCurrency(order: ModuleRecord) {
  const currency = choice(order.data.restaurantCurrency ?? "PEN", ["PEN", "USD"], "Moneda del pedido");
  const exchangeRate = Number(order.data.restaurantExchangeRate ?? 1);
  if (currency === "USD" && (!Number.isFinite(exchangeRate) || exchangeRate <= 0)) throw new AppError("Configura un tipo de cambio válido antes de emitir el comprobante.", 409);
  const priceExchangeRate = Number(order.data.restaurantPriceExchangeRate || (currency === "USD" ? exchangeRate : 0));
  return { currency, exchangeRate: currency === "USD" ? exchangeRate : 1, ...(priceExchangeRate > 0 ? { priceExchangeRate } : {}) };
}

function prepareRoomType(data: ModuleRecord["data"], current: ModuleRecord | undefined, branchId: string) {
  const name = text(data.name, "Tipo de habitación", true, 40);
  const key = name.toLocaleLowerCase("es");
  if (readModuleRecords().some(item => item.module === "room-types" && item.id !== current?.id && item.status !== "archived" && String(item.data.branchId || "main") === branchId && String(item.data.name || "").toLocaleLowerCase("es") === key)) {
    throw new AppError("Ya existe ese tipo de habitación en la sucursal.", 409);
  }
  data.name = name;
  data.capacity = number(data.capacity, "Personas", 1, 100);
  data.rate = cents(data.rate, "Tarifa por noche") / 100;
  data.branchId = branchId;
}

function prepareRestaurantCombos(raw: unknown, branchId: string, warehouseId: string, fallbackStation: string, categoryStations: Map<string, string>, destinationField?: { id: string }, previousItems: Record<string, unknown>[] = [], priceExchangeRate = 1) {
  if (raw === undefined) return { lines: [] as Record<string, unknown>[], snapshots: [] as Record<string, unknown>[] };
  if (!Array.isArray(raw) || raw.length > 50) throw new AppError("Agrega hasta 50 combos por pedido.");
  const records = readModuleRecords();
  const lines: Record<string, unknown>[] = [];
  const snapshots: Record<string, unknown>[] = [];
  for (const value of raw) {
    const requested = object(value), comboId = id(requested.comboId);
    const combo = records.find(item => item.module === "menu" && item.id === comboId && item.status === "active" && item.data.kind === "combo" && String(item.data.branchId || "main") === branchId);
    if (!combo) throw new AppError("El combo seleccionado ya no está disponible.", 409);
    const amount = quantity(requested.quantity, "Cantidad del combo", 1);
    if (!Number.isInteger(amount)) throw new AppError("La cantidad del combo debe ser entera.");
    const priceCents = cents(Number(combo.data.price), "Precio del combo");
    const groups = Array.isArray(combo.data.groups) ? combo.data.groups.map(value => object(value)) : [];
    const selections = Array.isArray(requested.selections) ? requested.selections : [];
    const requestedByGroup = new Map<string, number[]>();
    for (const selectionValue of selections) {
      const selection = object(selectionValue), groupId = text(selection.groupId, "Grupo del combo", true, 80);
      if (requestedByGroup.has(groupId)) throw new AppError("Un grupo del combo está repetido.");
      const productIds = Array.isArray(selection.productIds) ? selection.productIds.map(value => id(value)) : [];
      if (new Set(productIds).size !== productIds.length) throw new AppError("Una elección está repetida en el combo.");
      requestedByGroup.set(groupId, productIds);
    }
    if (requestedByGroup.size > groups.length) throw new AppError("El combo recibió grupos que ya no están disponibles.", 409);
    const components: { productId: number; product: Product; groupName: string }[] = [];
    const savedSelections: Record<string, unknown>[] = [];
    for (const group of groups) {
      const groupId = text(group.id, "Grupo del combo", true, 80), groupName = text(group.name, "Grupo del combo", true, 80);
      const chosen = requestedByGroup.get(groupId) || [];
      const productIds = Array.isArray(group.productIds) ? group.productIds.filter((value): value is number => typeof value === "number") : [];
      const selectionMode = choice(group.selectionMode ?? "single", ["single", "multiple"], `Selección de ${groupName}`);
      if (group.required === true && chosen.length === 0) throw new AppError(`Elige una opción de «${groupName}» para ${String(combo.data.name)}.`);
      if (selectionMode === "single" && chosen.length > 1) throw new AppError(`El grupo «${groupName}» permite una sola elección.`);
      if (chosen.some(productId => !productIds.includes(productId))) throw new AppError(`Una opción de «${groupName}» ya no está disponible.`, 409);
      const savedNames: string[] = [];
      for (const productId of chosen) {
        const product = readProductAtWarehouse(productId, branchId, warehouseId);
        if (!product.active || product.system || product.exchangeProduct) throw new AppError(`${product.name} no se puede usar en el combo.`, 409);
        if (!productSupportsDirectSale(product.taxType)) throw new AppError(`${product.name}: ${taxTypeLabel(product.taxType)} requiere un cálculo tributario que los combos locales aún no implementan.`, 409);
        components.push({ productId, product, groupName });
        savedNames.push(product.name);
      }
      savedSelections.push({ groupId, groupName, productIds: chosen, productNames: savedNames });
    }
    if (!components.length) throw new AppError(`Elige al menos un producto para ${String(combo.data.name)}.`);
    const weights = components.map(component => {
      const productCurrency = component.product.priceCurrency || "PEN";
      if (productCurrency === "USD" && priceExchangeRate <= 0) throw new AppError("Configura el tipo de cambio antes de crear un combo con productos en USD.", 409);
      return Math.max(0, Math.round(convertCurrencyAmount(component.product.price, productCurrency, "PEN", priceExchangeRate || 1) * 100));
    });
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    let allocatedCents = 0;
    components.forEach((component, index) => {
      const share = index === components.length - 1
        ? priceCents - allocatedCents
        : totalWeight > 0
          ? Math.floor(priceCents * weights[index] / totalWeight)
          : Math.floor(priceCents / components.length);
      allocatedCents += share;
      const customStation = destinationField ? component.product.customValues?.[destinationField.id] : undefined;
      const categoryName = readState(branchId).categories.find(item => item.id === component.product.categoryId)?.name;
      const station = typeof customStation === "string" && customStation.trim() ? text(customStation, "Destino de preparación", true, 120) : categoryName ? categoryStations.get(categoryName.toLocaleLowerCase("es")) || fallbackStation : fallbackStation;
      const comboSelections = [`${component.groupName}: ${component.product.name}`];
      const previousLine = previousItems.find(item => Number(item.productId) === component.productId && Number(item.comboId || 0) === combo.id && JSON.stringify(item.comboSelections || []) === JSON.stringify(comboSelections));
      const icbperApplies = previousLine ? previousLine.icbperApplies === true : component.product.icbper === true;
      if (icbperApplies && !Number.isInteger(amount)) throw new AppError(`${component.product.name}: ICBPER requiere cantidades enteras dentro del combo.`);
      const icbperUnits = icbperApplies ? amount : 0;
      const icbperAmount = Math.round(icbperUnits * ICBPER_UNIT_RATE_PEN * 100) / 100;
      lines.push({ productId: component.productId, quantity: amount, price: share / 100, basePrice: share / 100, icbperApplies, ...(icbperApplies ? { icbperUnits, icbperRate: ICBPER_UNIT_RATE_PEN, icbperAmount } : {}), comboId: combo.id, comboName: String(combo.data.name), comboSelections, prepStation: station, quickNotes: [], dishOptions: [] });
    });
    snapshots.push({ comboId: combo.id, name: String(combo.data.name), quantity: amount, price: priceCents / 100, selections: savedSelections });
  }
  return { lines, snapshots };
}

function prepareOrder(data: ModuleRecord["data"], source: Record<string, unknown>, current?: ModuleRecord, options: { allowPaidDeliveryAppend?: boolean; allowExistingDelivery?: boolean } = {}) {
  if (current?.data.saleId && !options.allowPaidDeliveryAppend) throw new AppError("El pedido ya fue cobrado y no admite cambios.", 409);
  const branchId = String(data.branchId || "main");
  const settings = restaurantSettingsForBranch(branchId);
  const currency = choice(current ? current.data.restaurantCurrency ?? "PEN" : settings?.data.currency ?? "PEN", ["PEN", "USD"], "Moneda del pedido");
  const exchangeRate = Number(current ? current.data.restaurantExchangeRate ?? 1 : settings?.data.exchangeRate ?? 0);
  const priceExchangeRate = Number(current?.data.restaurantPriceExchangeRate ?? settings?.data.exchangeRate ?? (currency === "USD" ? exchangeRate : 0));
  if (currency === "USD" && (!Number.isFinite(exchangeRate) || exchangeRate <= 0)) throw new AppError("Configura un tipo de cambio válido antes de tomar pedidos en dólares.", 409);
  data.restaurantCurrency = currency;
  data.restaurantExchangeRate = currency === "USD" ? exchangeRate : 1;
  data.restaurantPriceExchangeRate = priceExchangeRate;
  data.restaurantTaxRate = String(restaurantTaxRate(settings, current?.data.restaurantTaxRate));
  data.preparationStages = String(current?.data.preparationStages ?? settings?.data.preparationStages ?? "Apagado");
  const closingTime = String(settings?.data.dayCloseHour || "00:00");
  const closingHour = Number(closingTime.slice(0, 2));
  if (!current) data.dailyNumber = counter(`restaurant-order:${branchId}:${restaurantBusinessDay(new Date(), Number.isFinite(closingHour) ? closingHour : 0)}`);
  else data.dailyNumber = current.data.dailyNumber ?? current.id;
  const regularItems = Array.isArray(source.items) ? source.items : [];
  const previousItems = !options.allowPaidDeliveryAppend && Array.isArray(current?.data.items)
    ? current.data.items.map(value => object(value))
    : [];
  const requestedCombos = source.combos === undefined ? [] : source.combos;
  if (regularItems.length > 100) throw new AppError("El pedido admite hasta 100 productos.");
  const activeMenu = readModuleRecords().find(item => item.module === "menu" && item.status === "active" && item.data.kind !== "combo" && String(item.data.branchId || "main") === branchId);
  const allowedProductIds = Array.isArray(activeMenu?.data.productIds) ? activeMenu.data.productIds.filter((value): value is number => typeof value === "number") : null;
  const branchState = readState(branchId);
  const productFields = branchState.settings.productCustomFields || [];
  const destinationField = productFields.find(field => /destino de preparaci[oó]n(?:\s*\(restaurante\))?/i.test(field.name.trim()));
  const fallbackStation = text(settings?.data.station, "Estación de preparación", false, 120);
  const categoryStations = new Map((typeof settings?.data.categoryStations === "string" ? settings.data.categoryStations.split(/\r?\n/) : []).flatMap(line => {
    const separator = line.indexOf("=");
    return separator > 0 ? [[line.slice(0, separator).trim().toLocaleLowerCase("es"), line.slice(separator + 1).trim()] as const] : [];
  }));
  const configuredQuickNotes = Array.isArray(settings?.data.quickNotes) ? settings.data.quickNotes.map(value => object(value)) : [];
  const seen = new Set<number>();
  const items = regularItems.map(value => {
    const line = object(value);
    const productId = id(line.productId);
    if (isExchangeProductMapped(productId)) throw new AppError("Los productos de moneda no se venden como productos de restaurante.", 409);
    if (seen.has(productId)) throw new AppError("Un producto aparece repetido en el pedido.");
    seen.add(productId);
    const product = entity<ReturnType<typeof readState>["products"][number]>("products", productId, "Producto");
    if (!product.active || product.system) throw new AppError(`${product.name} no está disponible para pedidos.`);
    if (!productSupportsDirectSale(product.taxType)) throw new AppError(`${product.name}: ${taxTypeLabel(product.taxType)} requiere un cálculo tributario que los pedidos locales aún no implementan.`);
    if (allowedProductIds && !allowedProductIds.includes(productId)) throw new AppError(`${product.name} no pertenece a la carta activa.`, 409);
    const hasPriceOption = line.priceOptionId !== undefined && line.priceOptionId !== null && line.priceOptionId !== "";
    const priceOption = hasPriceOption && product.multiplePrices ? product.priceOptions?.find(item => item.id === id(line.priceOptionId)) : undefined;
    if (hasPriceOption && !priceOption) throw new AppError(`El precio alternativo de ${product.name} ya no está disponible.`, 409);
    const customStation = destinationField ? product.customValues?.[destinationField.id] : undefined;
    const categoryName = branchState.categories.find(item => item.id === product.categoryId)?.name;
    const categoryStation = categoryName ? categoryStations.get(categoryName.toLocaleLowerCase("es")) : undefined;
    const prepStation = typeof customStation === "string" && customStation.trim() ? text(customStation, "Destino de preparación", true, 120) : categoryStation || fallbackStation;
    const basePrice = cents(line.basePrice ?? line.price, "Precio base");
    const catalogPriceCurrency = product.priceCurrency || "PEN";
    if (catalogPriceCurrency === "USD" && priceExchangeRate <= 0) throw new AppError("Configura el tipo de cambio en Restaurante para vender productos con precio USD.", 409);
    const expectedBasePrice = Math.round(convertCurrencyAmount(priceOption?.price ?? product.price, catalogPriceCurrency, "PEN", priceExchangeRate || 1) * 100);
    if (basePrice !== expectedBasePrice) throw new AppError(`El precio de ${product.name} cambió. Actualiza el pedido antes de guardar.`, 409);
    const configuredGroups = restaurantDishGroupsForProduct(settings, product);
    const requestedGroups = Array.isArray(line.dishOptions) ? line.dishOptions : [];
    if (requestedGroups.length > 80) throw new AppError(`El producto ${product.name} tiene demasiados grupos de opciones.`);
    const requestedByGroup = new Map<string, string[]>();
    for (const value of requestedGroups) {
      const request = object(value), groupId = text(request.groupId, "Grupo de opciones", true, 80);
      if (requestedByGroup.has(groupId)) throw new AppError(`El grupo ${groupId} está repetido en ${product.name}.`);
      if (!configuredGroups.some(group => String(group.id) === groupId)) throw new AppError(`Una opción de ${product.name} ya no está disponible. Actualiza el pedido.`, 409);
      const optionIds = Array.isArray(request.optionIds) ? request.optionIds.map(optionId => text(optionId, "Opción de plato", true, 80)) : [];
      if (new Set(optionIds).size !== optionIds.length) throw new AppError(`Una opción de ${product.name} está repetida.`);
      requestedByGroup.set(groupId, optionIds);
    }
    let modifierCents = 0;
    const dishOptions: { groupId: string; groupName: string; selectionMode: "single" | "multiple" | "remove"; optionId: string; optionName: string; price: number; receiptMode: "inline" | "separate" }[] = [];
    for (const group of configuredGroups) {
      const groupId = text(group.id, "Grupo de opciones", true, 80), groupName = text(group.name, "Grupo de opciones", true, 80);
      const optionIds = requestedByGroup.get(groupId) || [];
      const selectionMode = choice(group.selectionMode ?? "single", ["single", "multiple", "remove"], `Selección de ${groupName}`);
      const required = group.required === true;
      if (required && !optionIds.length) throw new AppError(`Selecciona una opción en «${groupName}» para ${product.name}.`);
      if (selectionMode === "single" && optionIds.length > 1) throw new AppError(`El grupo «${groupName}» permite una sola opción.`);
      const options = Array.isArray(group.options) ? group.options.map(value => object(value)) : [];
      for (const optionId of optionIds) {
        const option = options.find(value => String(value.id) === optionId);
        if (!option) throw new AppError(`Una opción del grupo «${groupName}» ya no está disponible. Actualiza el pedido.`, 409);
        const optionName = text(option.name, "Opción de plato", true, 80), optionPrice = cents(option.price ?? 0, `Precio de ${optionName}`);
        modifierCents += optionPrice;
        dishOptions.push({ groupId, groupName, selectionMode, optionId, optionName, price: optionPrice / 100, receiptMode: choice(group.receiptMode ?? "inline", ["inline", "separate"], `Comprobante de ${groupName}`) });
      }
    }
    const priceCents = basePrice + modifierCents;
    if (cents(line.price, "Precio") !== priceCents) throw new AppError(`El importe de las opciones de ${product.name} cambió. Actualiza el pedido antes de guardar.`, 409);
    const price = priceCents / 100;
    const requestedQuickNotes = Array.isArray(line.quickNotes) ? line.quickNotes : [];
    if (requestedQuickNotes.length > 20) throw new AppError(`El producto ${product.name} admite hasta 20 notas rápidas.`);
    const quickNoteIds = new Set<string>();
    const quickNotes = requestedQuickNotes.map(value => {
      const requestedId = typeof value === "string" ? value : String(object(value).id || "");
      const configured = configuredQuickNotes.find(note => String(note.id) === requestedId);
      if (!configured) throw new AppError(`Una nota rápida de ${product.name} ya no está disponible. Actualiza el pedido.`, 409);
      if (quickNoteIds.has(requestedId)) throw new AppError(`La nota «${String(configured.name)}» está repetida en ${product.name}.`);
      quickNoteIds.add(requestedId);
      return { id: requestedId, name: text(configured.name, "Nota rápida", true, 80), color: choice(configured.color ?? "Gris", ["Gris", "Rojo (crítico)", "Naranja", "Ámbar", "Verde", "Azul", "Morado", "Rosa"], "Color de nota") };
    });
    const amount = quantity(line.quantity, "Cantidad", 0.001);
    const previousLine = !options.allowPaidDeliveryAppend && Array.isArray(current?.data.items)
      ? current.data.items.map(value => object(value)).find(value => Number(value.productId) === productId && Number(value.comboId || 0) === Number(line.comboId || 0) && Number(value.priceOptionId || 0) === Number(priceOption?.id || 0) && JSON.stringify(value.comboSelections || []) === JSON.stringify(line.comboSelections || []))
      : undefined;
    const icbperApplies = previousLine ? previousLine.icbperApplies === true : product.icbper === true;
    if (icbperApplies && !Number.isInteger(amount)) throw new AppError(`${product.name}: ICBPER requiere vender bolsas en cantidades enteras.`);
    const icbperUnits = icbperApplies ? amount : 0;
    const icbperAmount = Math.round(icbperUnits * ICBPER_UNIT_RATE_PEN * 100) / 100;
    return { productId, quantity: amount, price, basePrice: basePrice / 100, catalogPriceCurrency, ...(catalogPriceCurrency === "USD" ? { catalogPriceExchangeRate: priceExchangeRate } : {}), icbperApplies, ...(icbperApplies ? { icbperUnits, icbperRate: ICBPER_UNIT_RATE_PEN, icbperAmount } : {}), ...(priceOption ? { priceOptionId: priceOption.id, priceOptionName: priceOption.name } : {}), prepStation, quickNotes, dishOptions };
  });
  const preparedCombos = prepareRestaurantCombos(requestedCombos, branchId, String(data.warehouseId || resolveWarehouseId(undefined, branchId)), fallbackStation, categoryStations, destinationField, previousItems, priceExchangeRate);
  if (source.combos !== undefined) data.combos = preparedCombos.snapshots as unknown as JsonValue[];
  items.push(...preparedCombos.lines as unknown as typeof items);
  if (items.length < 1 || items.length > 100) throw new AppError("Agrega entre 1 y 100 productos o componentes de combo al pedido.");
  const usedPreviousItems = new Set<number>();
  const initialPrepStatus = data.preparationStages === "Encendido" ? "waiting" : "preparing";
  const fallbackPrepStatus = current && ["waiting", "preparing", "ready"].includes(current.status) ? current.status : initialPrepStatus;
  const mutableItems = items as unknown as Record<string, unknown>[];
  for (const item of mutableItems) {
    const signature = JSON.stringify([item.productId, item.comboId || 0, item.comboSelections || [], item.priceOptionId || 0, item.prepStation || "", item.quickNotes || [], item.dishOptions || []]);
    const previousIndex = previousItems.findIndex((previous, index) => !usedPreviousItems.has(index) && JSON.stringify([
      previous.productId, previous.comboId || 0, previous.comboSelections || [], previous.priceOptionId || 0, previous.prepStation || "", previous.quickNotes || [], previous.dishOptions || [],
    ]) === signature);
    const previous = previousIndex >= 0 ? previousItems[previousIndex] : undefined;
    if (previousIndex >= 0) usedPreviousItems.add(previousIndex);
    const previousStatus = previous?.prepStatus;
    item.prepStatus = previousStatus === "waiting" || previousStatus === "preparing" || previousStatus === "ready"
      ? previousStatus
      : previous ? fallbackPrepStatus : initialPrepStatus;
  }
  if (data.tableId !== null && data.tableId !== undefined) referencedRecord("tables", id(data.tableId), "Mesa");
  data.clientName = text(data.clientName || "Consumidor final", "Cliente", true, 250);
  data.service = choice(data.service, ["Aquí", "Llevar", "Delivery"], "Tipo de pedido");
  if (data.service === "Delivery") {
    if (settings?.data.deliveryEnabled !== "Encendido" && !options.allowExistingDelivery) throw new AppError("Activa Delivery en la configuración de esta sucursal antes de registrar pedidos.", 409);
    data.clientName = text(data.clientName, "Cliente de delivery", true, 250);
    data.deliveryAddress = text(source.deliveryAddress ?? current?.data.deliveryAddress, "Dirección de entrega", true, 500);
    const phone = text(source.deliveryPhone ?? current?.data.deliveryPhone, "Celular de delivery", true, 30).replace(/\D/g, "");
    if (!/^\d{7,15}$/.test(phone)) throw new AppError("El celular de delivery debe tener entre 7 y 15 dígitos.");
    data.deliveryPhone = phone;
    const channels = typeof settings?.data.deliveryChannels === "string" ? settings.data.deliveryChannels.split(/\r?\n/).map(item => item.trim()).filter(Boolean) : [];
    const channel = text(source.deliveryChannel ?? current?.data.deliveryChannel ?? channels[0] ?? "Directo", "Canal del pedido", true, 50);
    if (channels.length && !options.allowExistingDelivery && !channels.some(item => item.toLocaleLowerCase("es") === channel.toLocaleLowerCase("es"))) throw new AppError("El canal de delivery ya no está disponible; selecciona otro.", 409);
    data.deliveryChannel = channel;
    data.deliveryFee = cents(source.deliveryFee ?? current?.data.deliveryFee ?? 0, "Costo de envío") / 100;
    if (data.deliveryFee > 100_000) throw new AppError("El costo de envío no puede superar S/ 100,000.");
    data.deliveryFeePayer = choice(settings?.data.deliveryFeePayer ?? current?.data.deliveryFeePayer ?? "El restaurante", ["El repartidor", "El restaurante"], "Quién cobra el envío");
    data.deliveryTracking = choice(settings?.data.deliveryTracking ?? current?.data.deliveryTracking ?? "Apagado", ["Apagado", "Encendido"], "Seguimiento de entrega");
  } else {
    for (const key of ["deliveryAddress", "deliveryPhone", "deliveryChannel", "deliveryFee", "deliveryFeePayer", "deliveryTracking"]) delete data[key];
  }
  if (source.guests !== undefined) {
    if (source.guests === null || source.guests === "") delete data.guests;
    else data.guests = number(source.guests, "Comensales", 1, 100);
  }
  data.notes = text(data.notes, "Observaciones", false, 2000);
  data.items = items as unknown as JsonValue[];
  const itemTotal = items.reduce((sum, item) => sum + item.quantity * item.price + Number(item.icbperAmount || 0), 0);
  data.total = rounded(itemTotal + (data.service === "Delivery" && data.deliveryFeePayer === "El restaurante" ? Number(data.deliveryFee || 0) : 0));
  if (data.service === "Llevar") data.tableId = null;
}

function addDeliveryItems(def: ModuleDef, input: Record<string, unknown>, branchId: string, warehouseId: string): Pick<ActionResult, "record" | "sale"> {
  if (def.key !== "orders") throw new AppError("Esta operación solo admite pedidos de restaurante.", 409);
  const current = record("orders", id(input.id), branchId);
  if (current.data.service !== "Delivery") throw new AppError("Solo puedes agregar productos a un pedido Delivery.", 409);
  if (!["waiting", "preparing"].includes(current.status)) throw new AppError("Solo se agregan productos mientras el Delivery está en espera o preparación.", 409);
  const rawItems = input.items ?? object(input.data).items;
  const rawCombos = input.combos ?? object(input.data).combos ?? [];
  const newItems = Array.isArray(rawItems) ? rawItems : [];
  if (!Array.isArray(rawCombos) || newItems.length + rawCombos.length === 0) throw new AppError("Agrega al menos un producto o combo nuevo al Delivery.");

  const source = { ...current.data, service: "Delivery", items: newItems, combos: rawCombos };
  const prepared = { ...current.data };
  prepareOrder(prepared, source, current, { allowPaidDeliveryAppend: true, allowExistingDelivery: true });
  const additions = (prepared.items as unknown as Record<string, JsonValue>[]).map(item => ({ ...item }));
  const addedCombos = Array.isArray(prepared.combos) ? prepared.combos : [];
  const items: Record<string, JsonValue>[] = Array.isArray(current.data.items) ? current.data.items.map(value => ({ ...object(value) }) as Record<string, JsonValue>) : [];
  let addedCents = 0;
  for (const addition of additions) {
    const productId = id(addition.productId), amount = quantity(addition.quantity, "Cantidad nueva", 0.001);
    const existingLines = items.filter(item => Number(item.productId) === productId);
    if (existingLines.some(item => Number(item.basePrice ?? item.price) !== Number(addition.basePrice ?? addition.price) || Number(item.priceOptionId || 0) !== Number(addition.priceOptionId || 0))) {
      throw new AppError("El producto ya está en el Delivery con otra opción de precio. Conserva la opción original.", 409);
    }
    const additionNotes = JSON.stringify(addition.quickNotes || []);
    const additionDishOptions = JSON.stringify(addition.dishOptions || []);
    const sameStationLine = existingLines.find(item => Number(item.comboId || 0) === Number(addition.comboId || 0) && JSON.stringify(item.comboSelections || []) === JSON.stringify(addition.comboSelections || []) && Number(item.price) === Number(addition.price) && Boolean(item.icbperApplies) === (addition.icbperApplies === true) && String(item.prepStation || "") === String(addition.prepStation || "") && JSON.stringify(item.quickNotes || []) === additionNotes && JSON.stringify(item.dishOptions || []) === additionDishOptions && String(item.prepStatus || "") === String(addition.prepStatus || ""));
    if (sameStationLine) {
      sameStationLine.quantity = quantity(Number(sameStationLine.quantity) + amount, "Cantidad acumulada", 0.001);
      if (sameStationLine.icbperApplies === true) {
        sameStationLine.icbperUnits = Number(sameStationLine.quantity);
        sameStationLine.icbperAmount = Math.round(Number(sameStationLine.icbperUnits) * ICBPER_UNIT_RATE_PEN * 100) / 100;
      }
    } else items.push({ ...addition });
    addedCents += Math.round((amount * Number(addition.price) + Number(addition.icbperAmount || 0)) * 100);
  }
  if (!Number.isSafeInteger(addedCents) || addedCents <= 0) throw new AppError("El importe de la adición no es válido.");
  const additionTotal = addedCents / 100;
  current.data.items = items;
  if (addedCombos.length) current.data.combos = [...(Array.isArray(current.data.combos) ? current.data.combos : []), ...addedCombos];
  current.data.total = (cents(current.data.total, "Total actual del Delivery") + addedCents) / 100;
  const additionTime = timestamp();
  current.data.deliveryUpdatedAt = additionTime;
  const additionsHistory = Array.isArray(current.data.deliveryAdditions) ? current.data.deliveryAdditions : [];
  const historyEntry: Record<string, JsonValue> = { createdAt: additionTime, items: additions, combos: addedCombos, total: additionTotal, saleId: null };
  let sale: Sale | undefined;
  const settings = restaurantSettingsForBranch(branchId);
  const paymentMethod = choice<PaymentMethod>(current.data.paymentMethod ?? settings?.data.paymentMethod ?? "Efectivo", ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de cobro");

  if (current.data.saleId) {
    sale = createSale({
      type: "77", clientId: null, clientName: current.data.clientName, clientDocument: "", clientAddress: String(current.data.deliveryAddress || ""),
      items: additions, discountPercent: 0, paymentMethod, paid: additionTotal,
      ...restaurantSaleCurrency(current),
      notes: `Adición al Delivery #${String(current.data.dailyNumber || current.id)}; solo productos nuevos.`, dueDate: "", branchId, warehouseId: String(current.data.warehouseId || warehouseId),
    }, branchId, true, true, saleAttribution(input), restaurantTaxRate(settings, current.data.restaurantTaxRate), true, true, true, 0, saleAuditActor(input));
    const supplementIds = Array.isArray(current.data.deliverySupplementSaleIds) ? current.data.deliverySupplementSaleIds.filter((value): value is number => typeof value === "number") : [];
    const supplementNumbers = Array.isArray(current.data.deliverySupplementSaleNumbers) ? current.data.deliverySupplementSaleNumbers.filter((value): value is string => typeof value === "string") : [];
    current.data.deliverySupplementSaleIds = [...supplementIds, sale.id];
    current.data.deliverySupplementSaleNumbers = [...supplementNumbers, sale.number];
    historyEntry.saleId = sale.id;
    historyEntry.saleNumber = sale.number;
  } else if (settings?.data.payment === "Al pedir") {
    sale = createSale({
      type: "77", clientId: null, clientName: current.data.clientName, clientDocument: "", clientAddress: String(current.data.deliveryAddress || ""),
      items: restaurantSaleItems(current), discountPercent: 0, paymentMethod, paid: current.data.total,
      ...restaurantSaleCurrency(current),
      notes: restaurantSaleNotes(current), dueDate: "", branchId, warehouseId: String(current.data.warehouseId || warehouseId),
    }, branchId, true, true, saleAttribution(input), restaurantTaxRate(settings, current.data.restaurantTaxRate), true, true, true, 0, saleAuditActor(input));
    current.data.saleId = sale.id;
    current.data.saleNumber = sale.number;
    current.data.paymentMethod = sale.paymentMethod;
    historyEntry.saleId = sale.id;
    historyEntry.saleNumber = sale.number;
  }

  current.data.deliveryAdditions = [...additionsHistory, historyEntry];
  return { record: persist(def, current.data, current.status, current), ...(sale ? { sale } : {}) };
}

function prepareGuide(data: ModuleRecord["data"], source: Record<string, unknown>, current?: ModuleRecord, allowIncompleteDraft = false) {
  const rawItems = source.items === undefined ? current?.data.items : source.items;
  if (!Array.isArray(rawItems) || rawItems.length > 300 || (!allowIncompleteDraft && rawItems.length === 0)) throw new AppError("Agrega entre 1 y 300 productos a la guía.");
  const documentRole = choice(source.documentRole ?? current?.data.documentRole ?? data.documentRole ?? "sender", ["sender", "carrier"], "Tipo de guía");
  data.documentRole = documentRole;
  const seen = new Set<number>();
  const items = rawItems.map((value, index) => {
    const line = object(value), productId = id(line.productId);
    if (isExchangeProductMapped(productId)) throw new AppError("Los productos de moneda no se trasladan mediante guías.", 409);
    if (seen.has(productId)) throw new AppError("Un producto aparece repetido en la guía.");
    seen.add(productId);
    const product = entity<ReturnType<typeof readState>["products"][number]>("products", productId, "Producto");
    if (!product.active) throw new AppError(`${product.name} está archivado.`);
    const unitWeightKg = documentRole === "carrier" && line.unitWeightKg !== undefined && line.unitWeightKg !== null && line.unitWeightKg !== ""
      ? number(line.unitWeightKg, `Peso unitario de la línea ${index + 1} (kg)`, 0.001, 1_000_000)
      : undefined;
    return { productId, code: product.code, name: product.name, unit: product.unit, quantity: quantity(line.quantity, `Cantidad de la línea ${index + 1}`, 0.001), ...(unitWeightKg === undefined ? {} : { unitWeightKg }) };
  });
  const weightedLines = items.filter(item => item.unitWeightKg !== undefined).length;
  if (documentRole === "carrier" && weightedLines > 0 && weightedLines !== items.length && !allowIncompleteDraft) throw new AppError("Completa el peso unitario de todos los bienes o quítalos para usar el peso bruto manual.");
  const dateValue = date(data.date, "Fecha de emisión", !allowIncompleteDraft), transferDate = date(data.transferDate, "Inicio del traslado", !allowIncompleteDraft);
  if (dateValue && transferDate && transferDate < dateValue) throw new AppError("El traslado no puede iniciar antes de la fecha de emisión.");
  data.name = text(data.name, "Referencia", !allowIncompleteDraft, 120);
  data.date = dateValue; data.transferDate = transferDate;
  data.clientName = text(data.clientName, "Destinatario", !allowIncompleteDraft, 250);
  data.documentType = choice(data.documentType || "RUC", ["RUC", "DNI", "CE"], "Tipo de documento del destinatario");
  data.document = text(data.document, "Documento destinatario", !allowIncompleteDraft, 20);
  if (data.document && data.documentType === "RUC" && !/^\d{11}$/.test(String(data.document))) throw new AppError("El RUC del destinatario debe tener 11 dígitos.");
  if (data.document && data.documentType === "DNI" && !/^\d{8}$/.test(String(data.document))) throw new AppError("El DNI del destinatario debe tener 8 dígitos.");
  if (data.document && data.documentType === "CE" && !/^[a-zA-Z0-9]{5,20}$/.test(String(data.document))) throw new AppError("El documento CE del destinatario debe tener entre 5 y 20 caracteres alfanuméricos.");
  data.email = text(data.email, "Email del destinatario", false, 250);
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(data.email))) throw new AppError("El email del destinatario no es válido.");
  data.reason = documentRole === "carrier" ? "Otros" : allowIncompleteDraft && !data.reason ? "" : choice(data.reason, ["Venta", "Compra", "Traslado entre establecimientos", "Devolución", "Otros"], "Motivo");
  if (documentRole === "carrier") {
    data.senderDocumentType = choice(data.senderDocumentType || "RUC", ["RUC", "DNI", "CE"], "Tipo de documento del remitente");
    data.senderDocument = text(data.senderDocument, "Documento del remitente", !allowIncompleteDraft, 20);
    if (data.senderDocument && data.senderDocumentType === "RUC" && !/^\d{11}$/.test(String(data.senderDocument))) throw new AppError("El RUC del remitente debe tener 11 dígitos.");
    if (data.senderDocument && data.senderDocumentType === "DNI" && !/^\d{8}$/.test(String(data.senderDocument))) throw new AppError("El DNI del remitente debe tener 8 dígitos.");
    if (data.senderDocument && data.senderDocumentType === "CE" && !/^[a-zA-Z0-9]{5,20}$/.test(String(data.senderDocument))) throw new AppError("El documento CE del remitente debe tener entre 5 y 20 caracteres alfanuméricos.");
    data.senderName = text(data.senderName, "Nombre del remitente", !allowIncompleteDraft, 250);
    data.freightPayer = allowIncompleteDraft && !data.freightPayer ? "" : choice(data.freightPayer, ["El remitente", "El destinatario", "Otro"], "Quién paga el flete");
    data.carrierMtcRegistry = text(data.carrierMtcRegistry, "Registro MTC de la empresa transportista", false, 40);
    data.carrierAuthorization = text(data.carrierAuthorization, "Autorización especial de la empresa", false, 120);
    data.carrierAuthorizationNumber = text(data.carrierAuthorizationNumber, "Número de autorización especial", false, 80);
    data.referenceDocuments = text(data.referenceDocuments, "Documentos relacionados", false, 2000);
    data.goodsAnnotation = text(data.goodsAnnotation, "Anotación sobre los bienes", false, 500);
    for (const key of ["emptyVehicleReturn", "emptyContainersReturn", "transshipmentScheduled", "totalGoodsTransfer", "subcontracted"] as const) {
      const value = source[key] ?? data[key] ?? false;
      if (typeof value !== "boolean") throw new AppError("Una condición del traslado no es válida.");
      data[key] = value;
    }
    if (data.emptyVehicleReturn && data.emptyContainersReturn) throw new AppError("El retorno de vehículo vacío y el retorno de envases vacíos no pueden marcarse juntos.");
  }
  const sourceBranchId = resolveBranchId(data.branchId);
  if (data.reason === "Traslado entre establecimientos") {
    const rawDestinationBranchId = source.destinationBranchId ?? data.destinationBranchId;
    if (typeof rawDestinationBranchId !== "string" || !rawDestinationBranchId.trim()) {
      if (!allowIncompleteDraft) throw new AppError("Selecciona una sucursal de destino para el traslado.");
      delete data.destinationBranchId;
    } else {
      const destinationBranchId = resolveBranchId(rawDestinationBranchId);
      if (destinationBranchId === sourceBranchId) throw new AppError("La sucursal de destino debe ser diferente a la de origen.");
      if (items.some(item => readProductAtBranch(item.productId, sourceBranchId).unit.toLowerCase() === "servicio")) throw new AppError("Una guía de traslado solo puede mover productos físicos.");
      data.destinationBranchId = destinationBranchId;
    }
  } else delete data.destinationBranchId;
  data.transport = allowIncompleteDraft && !data.transport ? "" : choice(data.transport, ["Público", "Privado"], "Modalidad de transporte");
  data.transportCompany = text(data.transportCompany, "Empresa de transporte", false, 250);
  data.transportDocument = text(data.transportDocument, "RUC de la empresa de transporte", false, 20);
  if (data.transportDocument && !/^\d{11}$/.test(String(data.transportDocument))) throw new AppError("El RUC de la empresa de transporte debe tener 11 dígitos.");
  if (documentRole === "carrier" && (!data.transportCompany || !data.transportDocument) && !allowIncompleteDraft) throw new AppError("Completa la razón social y el RUC del transportista.");
  data.originCode = text(data.originCode, "Código del local anexo de partida", false, 20);
  data.origin = text(data.origin, "Dirección de partida", !allowIncompleteDraft, 500);
  prepareUbigeo(data, "originDistrict", "originDistrictUbigeo", "Distrito de partida (ubigeo)", "Selecciona un distrito de partida del catálogo de ubigeos.");
  for (const [key, label, min, max] of [
    ["originLatitude", "Latitud del punto de partida", -90, 90],
    ["originLongitude", "Longitud del punto de partida", -180, 180],
    ["destinationLatitude", "Latitud del punto de llegada", -90, 90],
    ["destinationLongitude", "Longitud del punto de llegada", -180, 180],
  ] as const) {
    const value = source[key] !== undefined ? source[key] : data[key];
    if (documentRole !== "carrier" || value === undefined || value === null || value === "") { delete data[key]; continue; }
    data[key] = number(value, label, min, max);
  }
  if ((data.originLatitude !== undefined) !== (data.originLongitude !== undefined)) throw new AppError("Completa latitud y longitud del punto de partida, o déjalas ambas vacías.");
  if ((data.destinationLatitude !== undefined) !== (data.destinationLongitude !== undefined)) throw new AppError("Completa latitud y longitud del punto de llegada, o déjalas ambas vacías.");
  data.destination = text(data.destination, "Dirección de llegada", !allowIncompleteDraft && documentRole === "carrier", 500);
  prepareUbigeo(data, "destinationDistrict", "destinationDistrictUbigeo", "Distrito de llegada (ubigeo)", "Selecciona un distrito de llegada del catálogo de ubigeos.");
  if (documentRole === "sender" && !allowIncompleteDraft && !data.destination && !data.destinationDistrict && !data.destinationDistrictUbigeo) throw new AppError("Completa la dirección o el distrito del punto de llegada.");
  if (documentRole === "carrier" && (!data.originDistrictUbigeo || !data.destinationDistrictUbigeo) && !allowIncompleteDraft) throw new AppError("Selecciona los distritos de partida y llegada del catálogo UBIGEO.");
  const smallVehicle = documentRole === "carrier" ? false : source.smallVehicle ?? data.smallVehicle ?? false;
  if (typeof smallVehicle !== "boolean") throw new AppError("La opción de reparto en vehículo menor no es válida.");
  data.smallVehicle = smallVehicle;
  if (smallVehicle) {
    data.plate = ""; data.vehicleCard = ""; data.driverDocumentType = ""; data.driverDocument = "";
    data.driverName = ""; data.driverLastName = ""; data.license = "";
  }
  data.plate = text(data.plate, "Placa del vehículo", false, 30).toUpperCase();
  if (data.plate && !/^[A-Z0-9]{6,8}$/.test(String(data.plate))) throw new AppError("La placa debe tener entre 6 y 8 letras o números, sin espacios ni guiones.");
  data.vehicleCard = text(data.vehicleCard, "Tarjeta de circulación", false, 20);
  if (data.vehicleCard && !/^[a-zA-Z0-9]{10,15}$/.test(String(data.vehicleCard))) throw new AppError("La tarjeta de circulación debe tener entre 10 y 15 caracteres alfanuméricos.");
  data.driverDocumentType = data.driverDocumentType ? choice(data.driverDocumentType, ["DNI", "RUC", "CE"], "Tipo de documento del conductor") : "";
  data.driverDocument = text(data.driverDocument, "Documento del conductor", false, 20);
  if (data.driverDocument && !data.driverDocumentType) throw new AppError("Elige el tipo de documento del conductor.");
  if (data.driverDocumentType === "DNI" && data.driverDocument && !/^\d{8}$/.test(String(data.driverDocument))) throw new AppError("El DNI del conductor debe tener 8 dígitos.");
  if (data.driverDocumentType === "RUC" && data.driverDocument && !/^\d{11}$/.test(String(data.driverDocument))) throw new AppError("El RUC del conductor debe tener 11 dígitos.");
  if (data.driverDocumentType === "CE" && data.driverDocument && !/^[a-zA-Z0-9]{5,20}$/.test(String(data.driverDocument))) throw new AppError("El CE del conductor debe tener entre 5 y 20 caracteres.");
  data.driverName = text(data.driverName, "Nombres del conductor", false, 120);
  data.driverLastName = text(data.driverLastName, "Apellidos del conductor", false, 120);
  data.license = text(data.license, "Licencia de conducir", false, 40).toUpperCase();
  if (data.license && !/^[A-Z0-9]{9,10}$/.test(String(data.license))) throw new AppError("La licencia de conducir debe tener entre 9 y 10 caracteres alfanuméricos.");
  if (documentRole === "carrier" && (!data.plate || !data.vehicleCard || !data.driverDocumentType || !data.driverDocument || !data.driverName || !data.driverLastName || !data.license) && !allowIncompleteDraft) throw new AppError("Completa placa, TUC y los datos obligatorios del conductor principal.");
  if (documentRole === "sender" && data.transport === "Privado" && !smallVehicle && (!data.plate || !data.driverDocumentType || !data.driverDocument || !data.driverName || !data.driverLastName || !data.license) && !allowIncompleteDraft) throw new AppError("Completa el vehículo y los datos del conductor principal.");
  if (documentRole === "sender" && data.transport === "Público" && (!data.transportCompany || !data.transportDocument) && !allowIncompleteDraft) throw new AppError("Completa la empresa y el RUC del transportista.");
  const rawVehicles = smallVehicle ? [] : source.vehicles ?? data.vehicles ?? [];
  if (!Array.isArray(rawVehicles) || rawVehicles.length > 2) throw new AppError("Puedes agregar hasta dos vehículos secundarios.");
  const mainPlate = String(data.plate || "");
  const seenPlates = new Set(mainPlate ? [mainPlate] : []);
  data.vehicles = rawVehicles.map((raw, index) => {
    const vehicle = object(raw), plate = text(vehicle.plate, `Placa del vehículo secundario ${index + 1}`, !allowIncompleteDraft, 30).toUpperCase();
    if (plate && !/^[A-Z0-9]{6,8}$/.test(plate)) throw new AppError(`La placa secundaria ${index + 1} debe tener entre 6 y 8 letras o números, sin espacios ni guiones.`);
    if (plate && seenPlates.has(plate)) throw new AppError("Una placa no puede repetirse en la misma guía.");
    if (plate) seenPlates.add(plate);
    const vehicleCard = text(vehicle.vehicleCard, `Tarjeta de circulación del vehículo secundario ${index + 1}`, false, 20);
    if (vehicleCard && !/^[a-zA-Z0-9]{10,15}$/.test(vehicleCard)) throw new AppError(`La tarjeta de circulación secundaria ${index + 1} debe tener entre 10 y 15 caracteres alfanuméricos.`);
    return { plate, vehicleCard };
  });
  const rawDrivers = smallVehicle ? [] : source.drivers ?? data.drivers ?? [];
  if (!Array.isArray(rawDrivers) || rawDrivers.length > 2) throw new AppError("Puedes agregar hasta dos conductores secundarios.");
  const mainDriverDocument = String(data.driverDocument || "");
  const seenDrivers = new Set(mainDriverDocument ? [mainDriverDocument] : []);
  data.drivers = rawDrivers.map((raw, index) => {
    const driver = object(raw), driverIndex = index + 1;
    const documentType = choice(driver.documentType || "DNI", ["DNI", "RUC", "CE"], `Tipo de documento del conductor secundario ${driverIndex}`);
    const document = text(driver.document, `Documento del conductor secundario ${driverIndex}`, !allowIncompleteDraft, 20);
    if (document && documentType === "DNI" && !/^\d{8}$/.test(document)) throw new AppError(`El DNI del conductor secundario ${driverIndex} debe tener 8 dígitos.`);
    if (document && documentType === "RUC" && !/^\d{11}$/.test(document)) throw new AppError(`El RUC del conductor secundario ${driverIndex} debe tener 11 dígitos.`);
    if (document && documentType === "CE" && !/^[a-zA-Z0-9]{5,20}$/.test(document)) throw new AppError(`El CE del conductor secundario ${driverIndex} debe tener entre 5 y 20 caracteres.`);
    if (document && seenDrivers.has(document)) throw new AppError("Un documento de conductor no puede repetirse en la misma guía.");
    if (document) seenDrivers.add(document);
    const license = text(driver.license, `Licencia del conductor secundario ${driverIndex}`, !allowIncompleteDraft, 40).toUpperCase();
    if (license && !/^[A-Z0-9]{9,10}$/.test(license)) throw new AppError(`La licencia del conductor secundario ${driverIndex} debe tener entre 9 y 10 caracteres alfanuméricos.`);
    return { documentType, document, name: text(driver.name, `Nombres del conductor secundario ${driverIndex}`, !allowIncompleteDraft, 120), lastName: text(driver.lastName, `Apellidos del conductor secundario ${driverIndex}`, !allowIncompleteDraft, 120), license };
  });
  data.weightUnit = documentRole === "carrier"
    ? choice(data.weightUnit || "KGM", ["KGM", "TNE"], "Unidad de peso")
    : choice(data.weightUnit || "Kilos (KGM)", ["Kilos (KGM)"], "Unidad de peso");
  const calculatedWeightKg = weightedLines === items.length && weightedLines > 0
    ? items.reduce((sum, item) => sum + Number(item.unitWeightKg) * item.quantity, 0)
    : null;
  if (calculatedWeightKg !== null) data.weight = number(data.weightUnit === "TNE" ? calculatedWeightKg / 1000 : calculatedWeightKg, "Peso bruto calculado", 0.001, 1_000_000);
  else if (allowIncompleteDraft && (data.weight === undefined || data.weight === null || data.weight === "")) delete data.weight;
  else data.weight = number(data.weight, "Peso bruto", 0.001, 1_000_000);
  if (allowIncompleteDraft && (data.packages === undefined || data.packages === null || data.packages === "")) delete data.packages;
  else data.packages = number(data.packages, "Bultos", 1, 1_000_000);
  data.notes = text(data.notes, "Observaciones", false, documentRole === "sender" ? 250 : 2000);
  data.items = items;
  data.number = current?.data.number || `${documentRole === "carrier" ? "GRT" : "GRL"}-${String(counter(documentRole === "carrier" ? "guide-transportista" : "guides")).padStart(8, "0")}`;
}

function prepareHotelSettings(data: ModuleRecord["data"], source: Record<string, unknown>, current?: ModuleRecord) {
  data.paymentTiming = choice(data.paymentTiming, ["Al ingresar", "Al salir"], "Momento de cobro");
  const exchangeRateInput = source.exchangeRate ?? current?.data.exchangeRate;
  if (exchangeRateInput === undefined || exchangeRateInput === null || exchangeRateInput === "" || Number(exchangeRateInput) === 0) delete data.exchangeRate;
  else data.exchangeRate = Math.round(number(exchangeRateInput, "Tipo de cambio PEN por USD para servicios", 0.0001, 1_000_000) * 10_000) / 10_000;
  data.reservations = choice(data.reservations, ["Sí", "No"], "Reservas futuras");
  data.reservationsByType = choice(data.reservationsByType ?? "No", ["No", "Sí"], "Reservas por tipo de habitación");
  data.checkOutTime = text(data.checkOutTime || "12:00", "Hora de salida", true, 5);
  if (typeof data.checkOutTime !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(data.checkOutTime)) throw new AppError("La hora de salida debe ser válida y usar el formato de 24 horas.");
  data.advancePolicy = choice(data.advancePolicy ?? "Opcional", ["Opcional", "Obligatorio"], "Adelanto para reservar");
  data.minimumAdvance = cents(data.minimumAdvance ?? 0, "Adelanto mínimo") / 100;
  data.defaultReceipt = choice(data.defaultReceipt ?? "Boleta", ["Boleta", "Factura", "Nota de venta"], "Comprobante local predeterminado");
  data.noShowPolicy = choice(hotelNoShowPolicy(data.noShowPolicy), ["Liberar habitación", "Mantener habitación apartada"], "Regla de no-show");
  data.noShowReleaseTime = text(data.noShowReleaseTime || "18:00", "Hora de liberación del día de llegada", true, 5);
  if (typeof data.noShowReleaseTime !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(data.noShowReleaseTime)) throw new AppError("La hora de liberación debe ser válida y usar el formato de 24 horas.");
  data.overdueGraceMinutes = number(data.overdueGraceMinutes ?? 60, "Tolerancia antes de marcar la salida atrasada", 0, 1440);
  data.autoExtendNight = choice(data.autoExtendNight || "No", ["No", "Sí"], "Extensión automática de estadía");
  data.autoExtendTime = text(data.autoExtendTime || "18:00", "Hora para sumar la noche adicional", true, 5);
  if (typeof data.autoExtendTime !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(data.autoExtendTime)) throw new AppError("La hora para sumar la noche adicional debe ser válida y usar el formato de 24 horas.");
  data.cleaningAfterCheckout = choice(data.cleaningAfterCheckout ?? "Encendido", ["Encendido", "Apagado"], "Limpieza al hacer check-out");
  const rawBlockReasons = source.roomBlockReasons !== undefined ? source.roomBlockReasons : current?.data.roomBlockReasons ?? ["Reparación", "Pintura", "Fumigación"];
  if (!Array.isArray(rawBlockReasons) || rawBlockReasons.length < 1 || rawBlockReasons.length > 20) throw new AppError("Configura entre 1 y 20 motivos para bloquear habitaciones.");
  const blockReasons = rawBlockReasons.map(value => text(value, "Motivo de bloqueo", true, 80));
  if (new Set(blockReasons.map(value => value.toLocaleLowerCase("es"))).size !== blockReasons.length) throw new AppError("No repitas motivos para bloquear habitaciones.");
  data.roomBlockReasons = blockReasons;
  if (source.lateCheckoutProductId === null || source.lateCheckoutProductId === "" || source.lateCheckoutProductId === 0) delete data.lateCheckoutProductId;
  else {
    const rawProductId = source.lateCheckoutProductId ?? current?.data.lateCheckoutProductId;
    if (rawProductId !== undefined) {
      const productId = id(rawProductId), product = readState().products.find(item => item.id === productId);
      if (!product || !product.active || product.system || product.exchangeProduct || product.unit.trim().toLowerCase() !== "servicio" || !productSupportsDirectSale(product.taxType)) {
        if (current && Number(current.data.lateCheckoutProductId) === productId) delete data.lateCheckoutProductId;
        else throw new AppError("El cargo por salida tardía debe usar un servicio activo del catálogo.");
      } else data.lateCheckoutProductId = productId;
    }
  }
  if (source.quickServiceIds !== undefined) {
    if (!Array.isArray(source.quickServiceIds) || source.quickServiceIds.length > 8) throw new AppError("Selecciona hasta 8 servicios rápidos.");
    const ids = source.quickServiceIds.map(value => {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new AppError("La lista de servicios rápidos contiene un identificador inválido.");
      return value;
    });
    if (new Set(ids).size !== ids.length) throw new AppError("No repitas servicios rápidos.");
    const products = readState().products;
    for (const productId of ids) {
      const product = products.find(item => item.id === productId);
      if (!product || !product.active || product.system || product.exchangeProduct || product.unit.trim().toLowerCase() !== "servicio" || !productSupportsDirectSale(product.taxType)) throw new AppError("Los accesos rápidos solo admiten servicios activos con cálculo tributario local disponible.");
    }
    data.quickServiceIds = ids;
  } else if (current && Array.isArray(current.data.quickServiceIds)) {
    const products = readState().products;
    data.quickServiceIds = current.data.quickServiceIds.filter((value): value is number => typeof value === "number" && products.some(product => product.id === value && product.active && !product.system && !product.exchangeProduct && product.unit.trim().toLowerCase() === "servicio" && productSupportsDirectSale(product.taxType)));
  }
}

export function extendOccupiedHotelStays(requestedBranchId: unknown): number {
  const branchId = resolveBranchId(requestedBranchId), records = readModuleRecords();
  const settings = hotelSettingsForBranch(branchId);
  if (settings?.data.autoExtendNight !== "Sí" || limaTime() < String(settings.data.autoExtendTime || "18:00")) return 0;
  const definition = MODULES.find(item => item.key === "bookings");
  if (!definition) return 0;
  const today = limaDate(), dayMs = 86_400_000;
  let extended = 0;
  for (const booking of records.filter(item => item.module === "bookings" && item.status === "occupied" && String(item.data.branchId || "main") === branchId)) {
    const checkOut = String(booking.data.checkOut || ""), checkIn = String(booking.data.checkIn || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checkOut) || !/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || checkOut > today) continue;
    const nightsToAdd = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${checkOut}T00:00:00Z`)) / dayMs) + 1;
    if (!Number.isSafeInteger(nightsToAdd) || nightsToAdd < 1) continue;
    const rate = Number(booking.data.rate || 0);
    if (!Number.isFinite(rate) || rate < 0) continue;
    const originalNights = Math.max(1, Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / dayMs));
    const accommodationBefore = Number(booking.data.accommodationTotal ?? rounded(rate * originalNights));
    const accommodationTotal = rounded(accommodationBefore + rate * nightsToAdd);
    const extraServices = Array.isArray(booking.data.extraServices) ? booking.data.extraServices : [];
    let extras = 0;
    for (const value of extraServices) {
      const line = object(value), quantityValue = Number(line.quantity), price = Number(line.price);
      if (Number.isFinite(quantityValue) && Number.isFinite(price)) extras += (Math.round(quantityValue * price * 100) + Math.round(Number(line.icbperAmount || 0) * 100)) / 100;
    }
    const total = rounded(accommodationTotal + extras);
    if (!Number.isFinite(total) || total > 100_000_000) throw new AppError(`No se pudo extender la estadía #${booking.id}: el total excedería el límite permitido.`, 409);
    const data = booking.data;
    data.autoExtendedFrom = checkOut;
    data.autoExtendedAt = timestamp();
    data.autoExtendedNights = Number(data.autoExtendedNights || 0) + nightsToAdd;
    data.checkOut = new Date(Date.parse(`${checkOut}T00:00:00Z`) + nightsToAdd * dayMs).toISOString().slice(0, 10);
    data.accommodationTotal = accommodationTotal;
    data.total = total;
    persist(definition, data, booking.status, booking);
    extended += 1;
  }
  return extended;
}

export function releaseNoShowBookings(requestedBranchId: unknown): number {
  const branchId = resolveBranchId(requestedBranchId);
  const settings = hotelSettingsForBranch(branchId);
  const definition = MODULES.find(item => item.key === "bookings");
  if (!definition) return 0;
  const policy = settings?.data.noShowPolicy === "Liberar habitación" ? "Liberar habitación" : "Mantener habitación apartada";
  const configuredTime = String(settings?.data.noShowReleaseTime || "18:00");
  const now = timestamp(), today = limaDate(), nowMinutes = timeMinutes(limaTime());
  let updated = 0;
  for (const booking of readModuleRecords().filter(item => item.module === "bookings" && item.status === "reserved" && String(item.data.branchId || "main") === branchId && typeof item.data.checkIn === "string")) {
    const checkIn = String(booking.data.checkIn);
    if (checkIn > today) continue;
    const expectedTime = typeof booking.data.expectedArrivalTime === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(booking.data.expectedArrivalTime) ? booking.data.expectedArrivalTime : null;
    const cutoffMinutes = timeMinutes(expectedTime || configuredTime) + (expectedTime ? 60 : 0);
    if (!(checkIn < today || nowMinutes >= cutoffMinutes)) continue;
    let changed = false;
    if (!booking.data.noShowOverdueAt) { booking.data.noShowOverdueAt = now; changed = true; }
    if (policy === "Liberar habitación" && !booking.data.noShowRoomReleasedAt) { booking.data.noShowRoomReleasedAt = now; changed = true; }
    if (changed) {
      persist(definition, booking.data, "reserved", booking);
      updated += 1;
    }
  }
  return updated;
}

function persistSaleCash(sale: Sale, amount: number, method: string, reference: string, paidAt: string, kind: "Ingreso" | "Egreso", reason: string): number {
  const cashDef = MODULES.find(item => item.key === "cash");
  if (!cashDef) throw new AppError("No se encontró la definición de Caja Chica.", 500);
  const data: ModuleRecord["data"] = {
    date: limaDate(paidAt), kind, amount, currency: "PEN", reason, method, reference,
    sourceModule: kind === "Ingreso" ? "sales" : "sales-refund", sourceRecordId: sale.id, branchId: String(sale.branchId || "main"), warehouseId: String(sale.warehouseId || ""),
  };
  prepareCash(data);
  return persist(cashDef, data, "active").id;
}

export function recordSaleCashIncome(sale: Sale, amount: number, method: string, reference: string, paidAt: string, paymentKind: string): number {
  return persistSaleCash(sale, amount, method, reference, paidAt, "Ingreso", `${paymentKind} · venta ${sale.number}`);
}

export function recordSaleCashRefundPayment(sale: Sale, amount: number, method: string, reference: string, paidAt: string): number {
  return persistSaleCash(sale, amount, method, reference, paidAt, "Egreso", `Devolución por nota de crédito · venta ${sale.number}`);
}

export function recordSaleCashRefund(sale: Sale) {
  const payments = Array.isArray(sale.payments) ? sale.payments.filter(payment => payment.cashRecordId) : [];
  for (const payment of payments) persistSaleCash(sale, payment.amount, payment.method, payment.reference, timestamp(), "Egreso", `Devolución por anulación ${sale.number}`);
}

function recordExchangeCashMovement(source: ModuleRecord) {
  const cashDef = MODULES.find(item => item.key === "cash");
  if (!cashDef) throw new AppError("No se encontró la definición de Caja Chica.", 500);
  const amount = rounded(Number(source.data.amount) * Number(source.data.rate));
  const data: ModuleRecord["data"] = {
    date: String(source.data.date),
    kind: source.data.kind === "Venta" ? "Ingreso" : "Egreso",
    amount,
    currency: "PEN",
    reason: `${String(source.data.kind)} de ${String(source.data.currency)} · operación #${source.id}`,
    method: choice(source.data.paymentMethod ?? "Efectivo", ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de pago"),
    reference: `${String(source.data.series || "")} · T.C. ${Number(source.data.rate).toFixed(4)}`,
    sourceModule: "exchange",
    sourceRecordId: source.id,
    branchId: String(source.data.branchId || "main"),
  };
  prepareCash(data);
  persist(cashDef, data, "active");
}

function recordExchangeInventoryMovement(source: ModuleRecord) {
  const branchId = resolveBranchId(source.data.branchId);
  const warehouseId = resolveWarehouseId(source.data.warehouseId, branchId);
  const productId = id(source.data.productId);
  const amount = quantity(source.data.amount, "Cantidad", 0.01);
  const currency = choice(source.data.currency, ["USD", "EUR"], "Moneda");
  const isPurchase = source.data.kind === "Compra";
  const unitCost = number(isPurchase ? source.data.rate : source.data.averageCost, "Costo unitario", 0, 10_000);
  stockMovement({
    productId,
    kind: isPurchase ? "in" : "out",
    quantity: amount,
    reason: `${String(source.data.kind)} de ${currency} · operación #${source.id}`,
    branchId,
    warehouseId,
  }, branchId, true, unitCost);
  if (isPurchase) {
    const product = readProductAtWarehouse(productId, branchId, warehouseId);
    product.cost = number(source.data.averageCost, "Costo promedio", 0, 10_000);
    updateProductAtWarehouse(product, branchId, warehouseId);
  }
}

function hotelServiceProduct(): Product {
  const code = "SYS-HOTEL-SERVICE";
  const row = db().prepare("SELECT id,data FROM products WHERE code=?").get(code) as Record<string, unknown> | undefined;
  if (row) {
    const product = JSON.parse(String(row.data)) as Product;
    if (!product.system || product.unit.toLowerCase() !== "servicio") throw new AppError("El código interno del servicio hotelero está ocupado por otro producto.", 409);
    return product;
  }
  const product: Product = { id: 0, code, name: "Servicio de hospedaje", unit: "Servicio", brand: "", categoryId: null, price: 0, cost: 0, stock: 0, minStock: 0, taxType: "10", active: true, notes: "Servicio interno para emitir comprobantes locales del hotel.", managesBatches: false, batches: [], branchInventory: { main: { stock: 0, batches: [] } }, system: true };
  product.id = Number(db().prepare("INSERT INTO products(code,data) VALUES(?,'{}')").run(code).lastInsertRowid);
  db().prepare("UPDATE products SET data=? WHERE id=?").run(JSON.stringify(product), product.id);
  return product;
}

function hotelPaymentReceipt(booking: ModuleRecord, receiptTypeValue: unknown, branchId: string, amount: number, issuedAt: string) {
  const receiptType = choice(receiptTypeValue ?? hotelSettingsForBranch(branchId)?.data.defaultReceipt ?? "Boleta", ["Boleta", "Factura", "Nota de venta"], "Comprobante del pago");
  if (receiptType === "Factura" && (booking.data.documentType !== "RUC" || !/^\d{11}$/.test(String(booking.data.document || "")))) throw new AppError("La factura local del pago requiere un huésped con RUC de 11 dígitos.");
  const prefix = receiptType === "Factura" ? "HFA" : receiptType === "Nota de venta" ? "HNV" : "HBO";
  const receiptNumber = `${prefix}-${String(counter(`hotel-payment-receipt:${branchId}:${receiptType}`)).padStart(8, "0")}`;
  return { receiptType, receiptNumber, receiptIssuedAt: issuedAt, receiptAmount: amount, businessSnapshot: { ...getBusinessIdentitySnapshot(branchId) } };
}

function issueHotelReceipt(booking: ModuleRecord, branchId: string, input: Record<string, unknown>): Sale {
  const settings = hotelSettingsForBranch(branchId);
  const label = choice(settings?.data.defaultReceipt ?? "Boleta", ["Boleta", "Factura", "Nota de venta"], "Comprobante local predeterminado");
  const type = ({ "Boleta": "03", "Factura": "01", "Nota de venta": "77" } as const)[label];
  const sourcePayments = Array.isArray(booking.data.payments) ? booking.data.payments : [];
  const payments: SalePayment[] = sourcePayments.map(value => {
    const payment = object(value);
    const cashRecordId = Number(payment.cashRecordId || 0);
    return {
      amount: cents(payment.amount, "Pago de estadía") / 100,
      method: text(payment.method, "Medio de pago", true, 30),
      date: text(payment.date, "Fecha de pago", true, 40),
      reference: text(payment.reference, "Referencia", false, 200),
      kind: text(payment.kind || "Pago de estadía", "Tipo de pago", true, 60),
      ...(Number.isSafeInteger(cashRecordId) && cashRecordId > 0 ? { cashRecordId } : {}),
    };
  });
  const latest = payments[payments.length - 1]?.method;
  const method = choice<PaymentMethod>(latest || "Efectivo", ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de pago del hospedaje");
  const amount = cents(booking.data.total, "Total de estadía") / 100;
  const accommodationAmount = cents(booking.data.accommodationTotal ?? amount, "Hospedaje") / 100;
  const extraServices = Array.isArray(booking.data.extraServices) ? booking.data.extraServices.map(value => object(value)) : [];
  const items = [
    ...(accommodationAmount > 0 || extraServices.length === 0 ? [{ productId: hotelServiceProduct().id, quantity: 1, price: accommodationAmount }] : []),
    ...extraServices.map(line => ({ productId: id(line.productId), quantity: quantity(line.quantity, "Cantidad del servicio", 0.001), price: cents(line.price, "Precio del servicio") / 100, catalogPriceCurrency: line.catalogPriceCurrency === "USD" ? "USD" : "PEN", icbperApplies: line.icbperApplies === true, ...(line.icbperApplies === true ? { icbperUnits: line.icbperUnits, icbperRate: line.icbperRate, icbperAmount: line.icbperAmount } : {}) })),
  ];
  const sale = createSale({
    type, clientId: booking.data.clientId ? id(booking.data.clientId) : null, clientName: text(booking.data.clientName, "Huésped", true, 250), clientDocument: text(booking.data.document, "Documento del huésped", false, 20), clientAddress: "", currency: "PEN",
    items, discountPercent: 0, paymentMethod: method, paid: amount, ...(Number(booking.data.priceExchangeRate || 0) > 0 ? { priceExchangeRate: Number(booking.data.priceExchangeRate) } : {}),
    notes: `Hospedaje · estadía #${booking.id} · ${String(booking.data.checkIn)} a ${String(booking.data.checkOut)}`, dueDate: "", branchId, warehouseId: String(input.warehouseId || ""),
  }, branchId, true, false, saleAttribution(input), undefined, false, true, true, 0, saleAuditActor(input));
  if (payments.length) sale.payments = payments;
  update("sales", sale.id, sale);
  return sale;
}

function workshopServiceProduct(): Product {
  const code = "SYS-WORKSHOP-SERVICE";
  const row = db().prepare("SELECT id,data FROM products WHERE code=?").get(code) as Record<string, unknown> | undefined;
  if (row) {
    const product = JSON.parse(String(row.data)) as Product;
    if (!product.system || product.unit.toLowerCase() !== "servicio") throw new AppError("El código interno del servicio de taller está ocupado por otro producto.", 409);
    return product;
  }
  const product: Product = { id: 0, code, name: "Servicio de taller", unit: "Servicio", brand: "", categoryId: null, price: 0, cost: 0, stock: 0, minStock: 0, taxType: "10", active: true, notes: "Servicio interno para emitir notas de venta locales del taller.", managesBatches: false, batches: [], branchInventory: { main: { stock: 0, batches: [] } }, system: true };
  product.id = Number(db().prepare("INSERT INTO products(code,data) VALUES(?,'{}')").run(code).lastInsertRowid);
  db().prepare("UPDATE products SET data=? WHERE id=?").run(JSON.stringify(product), product.id);
  return product;
}

function issueWorkshopReceipt(order: ModuleRecord, branchId: string, input: Record<string, unknown>): Sale {
  const total = cents(order.data.total, "Total de la orden");
  const paid = cents(order.data.paid, "Pagado de la orden");
  const sourcePayments = Array.isArray(order.data.payments) ? order.data.payments : [];
  const payments: SalePayment[] = sourcePayments.map(value => {
    const payment = object(value);
    const cashRecordId = Number(payment.cashRecordId || 0);
    return {
      amount: cents(payment.amount, "Pago de taller") / 100,
      method: text(payment.method, "Medio de pago", true, 30),
      date: text(payment.date, "Fecha de pago", true, 40),
      reference: text(payment.reference, "Referencia", false, 200),
      kind: text(payment.kind || "Abono de taller", "Tipo de pago", true, 60),
      ...(Number.isSafeInteger(cashRecordId) && cashRecordId > 0 ? { cashRecordId } : {}),
    };
  });
  const paymentsTotal = payments.reduce((sum, payment) => sum + cents(payment.amount, "Pago de taller"), 0);
  if (paymentsTotal !== paid) {
    if (payments.length || paid !== 0) throw new AppError("El historial de pagos no coincide con el total abonado; revisa la orden antes de entregar.", 409);
  }
  if (paid !== total) throw new AppError("La orden debe estar pagada por completo antes de emitir la nota de venta.", 409);
  const method = choice<PaymentMethod>(payments[payments.length - 1]?.method || "Efectivo", ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de pago del taller");
  const equipment = record("equipment", id(order.data.equipmentId), branchId);
  const orderNumber = String(order.data.number || `OS-${String(order.id).padStart(6, "0")}`);
  const inventoryParts = Array.isArray(order.data.inventoryParts) ? order.data.inventoryParts.map(value => object(value)) : [];
  const separateIcbperUnits = inventoryParts.reduce((sum, line) => sum + (line.icbperApplies === true ? number(line.icbperUnits, "Unidades ICBPER", 0, 1_000_000) : 0), 0);
  const separateIcbperCents = inventoryParts.reduce((sum, line) => sum + (line.icbperApplies === true ? cents(line.icbperAmount ?? 0, "ICBPER de repuestos") : 0), 0);
  if (!Number.isInteger(separateIcbperUnits) || separateIcbperCents !== Math.round(separateIcbperUnits * ICBPER_UNIT_RATE_PEN * 100)) throw new AppError("El snapshot ICBPER de los repuestos no coincide con la orden. Revisa el presupuesto antes de entregar.", 409);
  const baseAmount = total - separateIcbperCents;
  if (baseAmount < 0) throw new AppError("El ICBPER de los repuestos supera el presupuesto de la orden.", 409);
  const sale = createSale({
    type: "77", clientId: null, clientName: text(order.data.clientName, "Cliente", true, 250), clientDocument: "", clientAddress: "",
    items: [{ productId: workshopServiceProduct().id, quantity: 1, price: baseAmount / 100 }],
    discountPercent: 0, paymentMethod: method, paid: paid / 100,
    notes: `Servicio de taller · orden ${orderNumber} · equipo ${String(equipment.data.identifier || equipment.data.name || equipment.id)}${separateIcbperUnits ? ` · ICBPER de repuestos: ${separateIcbperUnits} bolsa(s)` : ""}`,
    dueDate: "", branchId, warehouseId: String(input.warehouseId || ""),
  }, branchId, true, false, saleAttribution(input), undefined, false, false, true, separateIcbperUnits, saleAuditActor(input));
  sale.payments = payments;
  update("sales", sale.id, sale);
  return sale;
}

function validateGuestIdentity(data: Record<string, unknown>) {
  const documentType = choice(data.documentType, ["DNI", "RUC", "CE", "Pasaporte"] as const, "Tipo de documento del huésped");
  const document = text(data.document, "Documento del huésped", true, 20);
  if (documentType === "DNI" && !/^\d{8}$/.test(document)) throw new AppError("El DNI del huésped debe tener 8 dígitos.");
  if (documentType === "RUC" && !/^\d{11}$/.test(document)) throw new AppError("El RUC del huésped debe tener 11 dígitos.");
  if ((documentType === "CE" || documentType === "Pasaporte") && !/^[a-zA-Z0-9]{5,20}$/.test(document)) throw new AppError("El documento del huésped debe tener entre 5 y 20 caracteres alfanuméricos.");
  data.documentType = documentType;
  data.document = document;
  data.nationality = text(data.nationality, "Nacionalidad", true, 100);
  data.birthDate = date(data.birthDate, "Fecha de nacimiento");
  data.sex = text(data.sex, "Sexo", false, 40);
  data.countryOfResidence = text(data.countryOfResidence, "País de residencia", false, 100);
}

function prepareBooking(data: ModuleRecord["data"], current?: ModuleRecord) {
  const branchId = resolveBranchId(data.branchId);
  for (const key of ["noShowOverdueAt", "noShowRoomReleasedAt", "noShowAt", "noShowReason", "checkedInAt"] as const) {
    if (current?.data[key] !== undefined && data[key] === undefined) data[key] = current.data[key];
  }
  const checkIn = date(data.checkIn, "Ingreso", true), checkOut = date(data.checkOut, "Salida", true);
  if (checkOut <= checkIn) throw new AppError("La salida debe ser posterior al ingreso.");
  const expectedArrivalTime = text(data.expectedArrivalTime, "Hora de llegada informada", false, 5);
  if (expectedArrivalTime && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(expectedArrivalTime)) throw new AppError("La hora de llegada debe ser válida y usar el formato de 24 horas.");
  if (expectedArrivalTime) data.expectedArrivalTime = expectedArrivalTime;
  else delete data.expectedArrivalTime;
  const hotelSettings = hotelSettingsForBranch(branchId);
  const requestedRoomId = data.roomId === undefined || data.roomId === null || data.roomId === "" ? null : id(data.roomId);
  const requestedRoomTypeId = data.roomTypeId === undefined || data.roomTypeId === null || data.roomTypeId === "" ? null : id(data.roomTypeId);
  let room: ModuleRecord;
  if (requestedRoomId) {
    room = record("rooms", requestedRoomId, branchId);
    data.reservationMode = "room";
    const assignedTypeId = Number(room.data.roomTypeId || 0);
    if (assignedTypeId > 0) data.roomTypeId = assignedTypeId;
    else delete data.roomTypeId;
  } else {
    if (hotelSettings?.data.reservationsByType !== "Sí" || !requestedRoomTypeId) throw new AppError("Selecciona una habitación física. Para reservar por tipo, activa esa opción en Configuración del hotel.", 409);
    const roomType = record("room-types", requestedRoomTypeId, branchId);
    if (roomType.status === "archived") throw new AppError("Restaura el tipo de habitación antes de reservarlo.", 409);
    const candidates = readModuleRecords().filter(item => item.module === "rooms" && item.status === "available" && String(item.data.branchId || "main") === branchId && (Number(item.data.roomTypeId || 0) === roomType.id || String(item.data.type || "").toLocaleLowerCase("es") === String(roomType.data.name || "").toLocaleLowerCase("es")));
    room = candidates.find(candidate => !readModuleRecords().some(item => item.module === "bookings" && item.id !== current?.id && String(item.data.branchId || "main") === branchId && holdsHotelRoom(item) && Number(item.data.roomId) === candidate.id && String(item.data.checkIn) < checkOut && String(item.data.checkOut) > checkIn)) as ModuleRecord;
    if (!room) throw new AppError("No hay habitaciones libres de ese tipo para las fechas seleccionadas.", 409);
    data.roomId = room.id;
    data.roomTypeId = roomType.id;
    data.reservationMode = "type";
  }
  const roomId = room.id;
  if (room.status === "archived" || room.status === "blocked") throw new AppError("La habitación no está disponible.", 409);
  if (checkIn > limaDate() && hotelSettings?.data.reservations === "No" && (!current || String(current.data.checkIn) !== checkIn)) throw new AppError("La configuración del hotel no admite reservas para fechas futuras.", 409);
  const overlap = readModuleRecords().some(item => item.module === "bookings" && item.id !== current?.id && String(item.data.branchId || "main") === branchId && holdsHotelRoom(item) && Number(item.data.roomId) === roomId && String(item.data.checkIn) < checkOut && String(item.data.checkOut) > checkIn);
  if (overlap) throw new AppError("La habitación ya tiene una reserva activa en esas fechas.", 409);
  const rate = cents(data.rate, "Tarifa por noche") / 100;
  const nights = Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000);
  const accommodationTotal = rounded(rate * nights);
  const rawServices = data.extraServices ?? current?.data.extraServices ?? [];
  if (!Array.isArray(rawServices) || rawServices.length > 50) throw new AppError("Agrega hasta 50 servicios adicionales.");
  const previousServices = Array.isArray(current?.data.extraServices) ? current.data.extraServices.map(value => object(value)) : [];
  const previousUsdService = previousServices.find(line => line.catalogPriceCurrency === "USD");
  const priorExchangeRate = Number(current?.data.priceExchangeRate || previousUsdService?.catalogPriceExchangeRate || 0);
  const exchangeRate = previousUsdService && priorExchangeRate > 0 ? priorExchangeRate : Number(hotelSettings?.data.exchangeRate || 0);
  const seenServices = new Set<number>();
  const extraServices = rawServices.map((value, index) => {
    const line = object(value), productId = id(line.productId);
    if (seenServices.has(productId)) throw new AppError("Un servicio aparece repetido. Ajusta la cantidad en una sola línea.");
    seenServices.add(productId);
    if (isExchangeProductMapped(productId)) throw new AppError("Los productos de moneda no se usan como servicios hoteleros.", 409);
    const product = entity<Product>("products", productId, "Servicio");
    if (!product.active || product.unit.trim().toLowerCase() !== "servicio" || product.system) throw new AppError(`${product.name} no es un servicio activo del catálogo.`);
    if (!productSupportsDirectSale(product.taxType)) throw new AppError(`${product.name}: la afectación tributaria aún no tiene cálculo local para servicios de hotel.`, 409);
    const amount = quantity(line.quantity, `Cantidad del servicio ${index + 1}`, 0.001);
    const previous = previousServices.find(item => Number(item.productId) === productId);
    const catalogPriceCurrency = previous?.catalogPriceCurrency === "USD" || previous?.catalogPriceCurrency === "PEN" ? previous.catalogPriceCurrency : previous ? "PEN" : product.priceCurrency || "PEN";
    if (catalogPriceCurrency === "USD" && exchangeRate <= 0) throw new AppError(`${product.name}: configura el tipo de cambio PEN/USD en Hotel antes de añadir servicios en dólares.`, 409);
    const catalogPriceExchangeRate = catalogPriceCurrency === "USD" ? Number(previous?.catalogPriceExchangeRate || exchangeRate) : 1;
    const catalogPriceAmount = previous && typeof previous.catalogPriceAmount === "number" ? previous.catalogPriceAmount : previous && typeof previous.price === "number" ? previous.price : product.price;
    const price = cents(previous && typeof previous.price === "number" ? previous.price : convertCurrencyAmount(catalogPriceAmount, catalogPriceCurrency, "PEN", catalogPriceExchangeRate), "Precio del servicio") / 100;
    const icbperApplies = typeof previous?.icbperApplies === "boolean" ? previous.icbperApplies : !previous && product.icbper === true;
    if (icbperApplies && !Number.isInteger(amount)) throw new AppError(`${product.name}: ICBPER requiere cantidades enteras de bolsas.`);
    const icbperUnits = icbperApplies ? amount : 0;
    const icbperAmount = rounded(icbperUnits * ICBPER_UNIT_RATE_PEN);
    return { productId, code: product.code, name: product.name, unit: product.unit, quantity: amount, price, catalogPriceCurrency, catalogPriceAmount, ...(catalogPriceCurrency === "USD" ? { catalogPriceExchangeRate } : {}), icbperApplies, ...(icbperApplies ? { icbperUnits, icbperRate: ICBPER_UNIT_RATE_PEN, icbperAmount } : {}) };
  });
  const extraServicesTotal = extraServices.reduce((sum, item) => sum + Math.round(item.quantity * item.price * 100) + Math.round((item.icbperAmount || 0) * 100), 0) / 100;
  const total = rounded(accommodationTotal + extraServicesTotal), paid = cents(data.paid, "Abono") / 100;
  if (paid > total) throw new AppError("El abono no puede superar el total de la estadía.");
  if (current && paid !== Number(current.data.paid || 0)) throw new AppError("Registra los pagos desde el panel de abonos de la estadía.");
  if (!current && checkIn > limaDate() && hotelSettings?.data.advancePolicy === "Obligatorio") {
    const minimum = cents(hotelSettings.data.minimumAdvance ?? 0, "Adelanto mínimo") / 100;
    if (paid < Math.max(minimum, 0.01)) throw new AppError(`Para confirmar esta reserva se requiere un adelanto mínimo de ${rounded(Math.max(minimum, 0.01))}.`, 409);
  }
  if (!current && paid > 0) {
    data.initialPaymentMethod = choice(data.initialPaymentMethod ?? "Efectivo", ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio del adelanto");
    data.initialPaymentReference = text(data.initialPaymentReference, "Referencia del adelanto", false, 200);
    data.initialReceiptType = choice(data.initialReceiptType ?? hotelSettings?.data.defaultReceipt ?? "Boleta", ["Boleta", "Factura", "Nota de venta"], "Comprobante del adelanto");
  } else { delete data.initialPaymentMethod; delete data.initialPaymentReference; delete data.initialReceiptType; }
  const rawClientId = data.clientId;
  const clientId = rawClientId === undefined || rawClientId === null || rawClientId === "" ? null : id(rawClientId);
  const client = clientId ? entity<Client>("clients", clientId, "Cliente") : null;
  if (client && !client.active) throw new AppError("El huésped seleccionado está inactivo.", 409);
  const storedGuestValues = current?.data.guestCustomValues && typeof current.data.guestCustomValues === "object" && !Array.isArray(current.data.guestCustomValues) ? current.data.guestCustomValues as Record<string, string | number | boolean> : {};
  const sourceGuestValues = data.guestCustomValues && typeof data.guestCustomValues === "object" && !Array.isArray(data.guestCustomValues) ? data.guestCustomValues as Record<string, string | number | boolean> : {};
  const guestCustomValues = normalizeClientCustomValuesInput({ ...(client?.customValues || {}), ...storedGuestValues, ...sourceGuestValues });
  if (client) {
    client.customValues = guestCustomValues;
    update("clients", client.id, client);
  }
  data.clientId = clientId;
  data.guestCustomValues = guestCustomValues as Record<string, JsonValue>;
  data.roomId = roomId; data.checkIn = checkIn; data.checkOut = checkOut; data.rate = rate; data.accommodationTotal = accommodationTotal; data.extraServices = extraServices; data.total = total; data.paid = paid;
  if (extraServices.some(item => item.catalogPriceCurrency === "USD")) data.priceExchangeRate = exchangeRate;
  else delete data.priceExchangeRate;
  data.payments = current?.data.payments ?? [];
  data.clientName = text(client?.name || data.clientName, "Huésped", true, 250);
  data.documentType = client && client.documentType !== "Sin documento" ? client.documentType : data.documentType || "DNI";
  data.document = client?.document || data.document;
  data.nationality = data.nationality || client?.nationality || "";
  data.birthDate = data.birthDate || client?.birthDate || "";
  data.sex = data.sex || client?.sex || "";
  data.countryOfResidence = data.countryOfResidence || client?.countryOfResidence || "";
  validateGuestIdentity(data);
  if (data.initialReceiptType === "Factura" && (data.documentType !== "RUC" || !/^\d{11}$/.test(String(data.document || "")))) throw new AppError("La factura local del adelanto requiere un huésped con RUC de 11 dígitos.");
  if (client) {
    client.nationality = String(data.nationality); client.birthDate = String(data.birthDate); client.sex = String(data.sex); client.countryOfResidence = String(data.countryOfResidence);
    update("clients", client.id, client);
  }
  data.notes = text(data.notes, "Observaciones", false, 2000);
}

function prepareDailySalesPlan(data: ModuleRecord["data"], branchId: string) {
  const saleDate = date(data.saleDate, "Fecha de ventas", true);
  const today = limaDate(), yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  if (saleDate !== today && saleDate !== yesterday) throw new AppError("Este borrador solo admite ventas de hoy o ayer.");
  const declaredTotalCents = cents(data.declaredTotal, "Total declarado");
  if (declaredTotalCents <= 0) throw new AppError("El total declarado debe ser mayor que cero.");
  const declaredTotal = declaredTotalCents / 100;
  const maxReceiptAmount = data.maxReceiptAmount === undefined || data.maxReceiptAmount === null || data.maxReceiptAmount === "" ? 0 : cents(data.maxReceiptAmount, "Tope por boleta") / 100;
  if (maxReceiptAmount > 0 && maxReceiptAmount > declaredTotal) throw new AppError("El tope por boleta no puede superar el total declarado.");
  const startTime = text(data.startTime, "Hora inicial", false, 5), endTime = text(data.endTime, "Hora final", false, 5);
  const dayPeriod = choice(data.dayPeriod ?? (startTime && endTime ? "custom" : "all-day"), ["morning", "midday", "afternoon", "all-day", "custom"] as const, "Momento de venta");
  if (dayPeriod === "custom" && (!startTime || !endTime)) throw new AppError("El horario anterior debe incluir hora inicial y final.");
  if (dayPeriod === "custom" && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime))) throw new AppError("El horario debe usar horas válidas en formato HH:MM.");
  if (dayPeriod === "custom" && startTime === endTime) throw new AppError("La hora inicial y final deben ser distintas.");
  if (!Array.isArray(data.productIds) || data.productIds.length > 30) throw new AppError("Selecciona hasta 30 productos del catálogo.");
  const productIds = data.productIds.map((value, index) => {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new AppError(`Producto ${index + 1}: selección inválida.`);
    return id(value);
  });
  if (new Set(productIds).size !== productIds.length) throw new AppError("No repitas productos en el borrador.");
  const products = readState(branchId).products;
  const selectedProducts = productIds.map(productId => {
    const product = products.find(item => item.id === productId);
    if (!product || !product.active || product.system || isExchangeProductMapped(productId)) throw new AppError("Todos los productos deben estar activos en la sucursal seleccionada.", 409);
    return {
      productId,
      code: product.code,
      name: product.name,
      price: Math.round(product.price * 100) / 100,
      priceCurrency: product.priceCurrency === "USD" ? "USD" : "PEN",
    };
  });
  data.saleDate = saleDate;
  data.declaredTotal = declaredTotal;
  data.maxReceiptAmount = maxReceiptAmount;
  data.dayPeriod = dayPeriod;
  data.startTime = dayPeriod === "custom" ? startTime : "";
  data.endTime = dayPeriod === "custom" ? endTime : "";
  data.productIds = productIds;
  data.selectedProductSnapshot = selectedProducts;
}

function dailySalesPlanActor(input: Record<string, unknown>) {
  const actorId = typeof input.actorId === "number" && Number.isSafeInteger(input.actorId) && input.actorId > 0 ? input.actorId : null;
  if (!actorId) throw new AppError("No se pudo validar al usuario del registro rápido de ventas.", 401);
  return { actorId, actorName: text(input.actorName, "Responsable", true, 250) };
}

function dailySalesPlanAuditHistory(value: unknown): JsonValue[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const event = item as Record<string, unknown>;
    if (typeof event.at !== "string" || typeof event.actorId !== "number" || !Number.isSafeInteger(event.actorId) || event.actorId < 1 || typeof event.actorName !== "string" || typeof event.action !== "string") return [];
    return [{ at: event.at.slice(0, 50), actorId: event.actorId, actorName: event.actorName.slice(0, 250), action: event.action.slice(0, 100) }];
  });
}

function appendDailySalesPlanAudit(data: ModuleRecord["data"], actor: ReturnType<typeof dailySalesPlanActor>, action: string, previous: unknown) {
  data.dailySalesAudit = [...dailySalesPlanAuditHistory(previous), { at: timestamp(), actorId: actor.actorId, actorName: actor.actorName, action }].slice(-100);
}

function prepareWorkshop(data: ModuleRecord["data"], source: Record<string, unknown>, current?: ModuleRecord) {
  const branchId = resolveBranchId(data.branchId);
  const settings = workshopSettingsForBranch(branchId);
  const equipmentId = id(data.equipmentId);
  const equipment = record("equipment", equipmentId, branchId);
  if (equipment.status === "archived") throw new AppError("El equipo está archivado.");
  const clientPhone = text(source.clientPhone ?? current?.data.clientPhone ?? equipment.data.phone, "Celular de contacto", false, 30).replace(/\D/g, "");
  if (clientPhone && !/^\d{8,15}$/.test(clientPhone)) throw new AppError("El celular de contacto debe tener entre 8 y 15 dígitos con código de país.");
  const laborCost = cents(data.laborCost, "Mano de obra") / 100, partsCost = cents(data.partsCost, "Repuestos") / 100;
  const rawParts = source.inventoryParts ?? current?.data.inventoryParts ?? [];
  if (!Array.isArray(rawParts) || rawParts.length > 100) throw new AppError("Agrega hasta 100 líneas de repuestos del inventario.");
  const previousParts = Array.isArray(current?.data.inventoryParts) ? current.data.inventoryParts : [];
  const previousUsdPart = previousParts.map(value => object(value)).find(line => line.catalogPriceCurrency === "USD");
  const priorExchangeRate = Number(current?.data.priceExchangeRate || previousUsdPart?.catalogPriceExchangeRate || 0);
  const exchangeRate = previousUsdPart && priorExchangeRate > 0 ? priorExchangeRate : Number(settings?.data.exchangeRate || 0);
  const seenParts = new Set<number>();
  const inventoryParts = rawParts.map((value, index) => {
    const line = object(value), productId = id(line.productId);
    if (isExchangeProductMapped(productId)) throw new AppError("Los productos de moneda no se usan como repuestos de taller.", 409);
    if (seenParts.has(productId)) throw new AppError("Un repuesto aparece repetido. Ajusta la cantidad en una sola línea.");
    seenParts.add(productId);
    const product = entity<ReturnType<typeof readState>["products"][number]>("products", productId, "Repuesto");
    if (!product.active || product.unit.toLowerCase() === "servicio") throw new AppError(`${product.name} no es un repuesto de inventario activo.`);
    const amount = quantity(line.quantity, `Cantidad del repuesto ${index + 1}`, 0.001);
    const prior = previousParts.filter((item): item is Record<string, JsonValue> => typeof item === "object" && item !== null && !Array.isArray(item)).find(item => Number(item.productId) === productId);
    const catalogPriceCurrency = prior?.catalogPriceCurrency === "USD" || prior?.catalogPriceCurrency === "PEN" ? prior.catalogPriceCurrency : prior ? "PEN" : product.priceCurrency || "PEN";
    if (catalogPriceCurrency === "USD" && exchangeRate <= 0) throw new AppError(`${product.name}: configura el tipo de cambio PEN/USD en Taller antes de usar repuestos con precio en dólares.`, 409);
    const catalogPriceExchangeRate = catalogPriceCurrency === "USD" ? Number(prior?.catalogPriceExchangeRate || exchangeRate) : 1;
    const catalogPriceAmount = prior && typeof prior.catalogPriceAmount === "number" ? prior.catalogPriceAmount : prior && typeof prior.price === "number" ? prior.price : product.price;
    const price = cents(prior && typeof prior.price === "number" ? prior.price : convertCurrencyAmount(catalogPriceAmount, catalogPriceCurrency, "PEN", catalogPriceExchangeRate), "Precio del repuesto") / 100;
    const icbperApplies = prior ? prior.icbperApplies === true : product.icbper === true;
    if (icbperApplies && !Number.isInteger(amount)) throw new AppError(`${product.name}: ICBPER requiere cantidades enteras de bolsas.`);
    const icbperUnits = icbperApplies ? amount : 0;
    const icbperAmount = rounded(icbperUnits * ICBPER_UNIT_RATE_PEN);
    return { productId, code: product.code, name: product.name, unit: product.unit, quantity: amount, price, catalogPriceCurrency, catalogPriceAmount, ...(catalogPriceCurrency === "USD" ? { catalogPriceExchangeRate } : {}), icbperApplies, ...(icbperApplies ? { icbperUnits, icbperRate: ICBPER_UNIT_RATE_PEN, icbperAmount } : {}) };
  });
  if (current?.data.partsConsumedAt) {
    const before = previousParts.map(item => object(item)).map(item => `${Number(item.productId)}:${Number(item.quantity)}:${Number(item.price)}`).sort();
    const after = inventoryParts.map(item => `${item.productId}:${item.quantity}:${item.price}`).sort();
    if (JSON.stringify(before) !== JSON.stringify(after)) throw new AppError("Los repuestos no se pueden cambiar después de descontarlos del inventario.", 409);
  }
  const inventoryPartsTotal = rounded(inventoryParts.reduce((sum, item) => sum + item.quantity * item.price, 0));
  const inventoryPartsIcbperTotal = rounded(inventoryParts.reduce((sum, item) => sum + Number(item.icbperAmount || 0), 0));
  const paid = cents(data.paid, "Abonos") / 100, total = rounded(laborCost + partsCost + inventoryPartsTotal + inventoryPartsIcbperTotal);
  if (!Number.isSafeInteger(Math.round(total * 100)) || total > 100_000_000) throw new AppError("El presupuesto de la orden excede el límite permitido.");
  if (paid > total) throw new AppError("Los abonos superan el presupuesto.");
  if (!current && paid !== 0) throw new AppError("Registra los pagos desde el panel de abonos de la orden.");
  if (current && paid !== Number(current.data.paid || 0)) throw new AppError("Registra los pagos desde el panel de abonos de la orden.");
  data.equipmentId = equipmentId; data.clientName = text(data.clientName, "Cliente", true, 250);
  data.clientPhone = clientPhone;
  data.technician = text(data.technician, "Técnico", false, 250); data.promisedAt = date(data.promisedAt, "Fecha prometida", true);
  data.problem = text(data.problem, "Problema informado", true, 2000); data.diagnosis = text(data.diagnosis, "Diagnóstico", false, 2000);
  const readMeter = (key: "kilometers" | "hourMeter", label: string) => {
    const value = source[key] === undefined ? current?.data[key] : source[key];
    if (value === undefined || value === null || value === "") return undefined;
    return number(value, label, 0, 10_000_000);
  };
  const kilometers = readMeter("kilometers", "Kilometraje"), hourMeter = readMeter("hourMeter", "Horómetro");
  if (kilometers === undefined) delete data.kilometers; else data.kilometers = kilometers;
  if (hourMeter === undefined) delete data.hourMeter; else data.hourMeter = hourMeter;
  data.laborCost = laborCost; data.partsCost = partsCost; data.total = total; data.paid = paid; data.notes = text(data.notes, "Observaciones", false, 2000);
  data.inventoryParts = inventoryParts;
  data.inventoryPartsTotal = inventoryPartsTotal;
  data.inventoryPartsIcbperTotal = inventoryPartsIcbperTotal;
  if (Array.isArray(current?.data.workshopAudit)) data.workshopAudit = current.data.workshopAudit;
  if (typeof current?.data.lastWorkshopStaffId === "number") data.lastWorkshopStaffId = current.data.lastWorkshopStaffId;
  if (typeof current?.data.lastWorkshopStaffName === "string") data.lastWorkshopStaffName = current.data.lastWorkshopStaffName;
  if (inventoryParts.some(item => item.catalogPriceCurrency === "USD")) data.priceExchangeRate = exchangeRate;
  else delete data.priceExchangeRate;
  const warrantyClaimFor = Number(current?.data.warrantyClaimFor || 0);
  if (warrantyClaimFor > 0) {
    if (laborCost || partsCost || inventoryParts.length || paid) throw new AppError("La revisión de garantía no admite cargos, abonos ni consumo de repuestos en esta versión.", 409);
    data.warrantyClaimFor = warrantyClaimFor;
    data.warrantyClaimLineId = text(current?.data.warrantyClaimLineId, "Línea de garantía", true, 80);
    data.warrantyClaimServiceName = text(current?.data.warrantyClaimServiceName, "Servicio de garantía", true, 250);
    data.warrantyClaimCoverageUntil = date(current?.data.warrantyClaimCoverageUntil, "Vigencia de garantía", true);
    data.warrantyClaimOpenedAt = text(current?.data.warrantyClaimOpenedAt, "Fecha de apertura de garantía", true, 40);
    for (const key of ["warrantyClaimResolution", "warrantyClaimResolutionNote", "warrantyClaimResolvedAt", "warrantyClaimResolvedBy", "warrantyClaimResolvedById"] as const) {
      const value = current?.data[key];
      if (value !== undefined) data[key] = value;
    }
  }
  const rawWarrantyLines = source.warrantyLines ?? current?.data.warrantyLines ?? [];
  if (!Array.isArray(rawWarrantyLines) || rawWarrantyLines.length > 50) throw new AppError("Agrega hasta 50 servicios con garantía.");
  const warrantyEnabled = current ? current.data.warrantyEnabled === "Encendido" : settings?.data.warrantyEnabled === "Encendido";
  if (rawWarrantyLines.length > 0 && !warrantyEnabled) throw new AppError("Activa la garantía para la sucursal antes de agregar servicios cubiertos.", 409);
  const warrantyIds = new Set<string>();
  data.warrantyLines = rawWarrantyLines.map((entry, index) => {
    const line = object(entry), lineId = text(line.id, `Identificador del servicio ${index + 1}`, true, 80);
    if (!/^[a-zA-Z0-9_-]+$/.test(lineId) || warrantyIds.has(lineId)) throw new AppError("Los identificadores de servicios cubiertos deben ser únicos.", 409);
    warrantyIds.add(lineId);
    const description = text(line.description, `Servicio cubierto ${index + 1}`, true, 250).trim();
    const days = number(line.warrantyDays, `Días de cobertura del servicio ${index + 1}`, 1, 3650);
    if (!Number.isInteger(days)) throw new AppError("Los días de cobertura por servicio deben ser un número entero.");
    const kilometerLimit = line.kilometerLimit === undefined || line.kilometerLimit === null || line.kilometerLimit === "" ? undefined : number(line.kilometerLimit, `Límite de kilómetros del servicio ${index + 1}`, 1, 10_000_000);
    const hourMeterLimit = line.hourMeterLimit === undefined || line.hourMeterLimit === null || line.hourMeterLimit === "" ? undefined : number(line.hourMeterLimit, `Límite de horas del servicio ${index + 1}`, 0.1, 10_000_000);
    return { id: lineId, description, warrantyDays: days, ...(kilometerLimit !== undefined ? { kilometerLimit } : {}), ...(hourMeterLimit !== undefined ? { hourMeterLimit } : {}) };
  });
  const columns = normalizeWorkshopColumns(settings?.data.workshopColumns);
  const currentColumnId = String(current?.data.workshopColumnId || "");
  const assignedColumn = columns.find(column => column.active && column.id === currentColumnId && column.status === (current?.status || "received"))
    || columns.find(column => column.active && column.status === (current?.status || "received"));
  if (assignedColumn) data.workshopColumnId = assignedColumn.id;
  else delete data.workshopColumnId;
  data.approvalRequired = choice(current?.data.approvalRequired ?? settings?.data.approvalRequired ?? "Sí", ["Sí", "No"], "Aprobación del presupuesto");
  data.partsConsumption = choice(current?.data.partsConsumption ?? settings?.data.partsConsumption ?? "Al recibir el equipo", ["Al recibir el equipo", "Al iniciar reparación"], "Momento de consumo de repuestos");
  const technicians = workshopTechnicians(settings);
  if (data.technician && technicians.length && !technicians.some(item => item.toLocaleLowerCase("es") === String(data.technician).toLocaleLowerCase("es")) && data.technician !== current?.data.technician) throw new AppError("Selecciona un técnico registrado en la configuración de esta sucursal.", 409);
  const configuredChecks = typeof settings?.data.checklist === "string" ? settings.data.checklist.split(/\r?\n/).map(item => item.trim()).filter(Boolean).slice(0, 50) : [];
  const rawChecks = data.completedChecks ?? current?.data.completedChecks ?? [];
  if (!Array.isArray(rawChecks) || rawChecks.some(item => typeof item !== "string")) throw new AppError("La lista de control no es válida.");
  const allowedChecks = new Set(configuredChecks);
  data.completedChecks = [...new Set(rawChecks as string[])].filter(item => allowedChecks.has(item));
  data.payments = current?.data.payments ?? [];
  if (current?.data.partsConsumedAt) data.partsConsumedAt = current.data.partsConsumedAt;
  else delete data.partsConsumedAt;
}

function workshopTechnicians(settings?: ModuleRecord) {
  const branchId = String(settings?.data.branchId || "main");
  const userIds = Array.isArray(settings?.data.technicianUserIds) ? settings.data.technicianUserIds.filter((value): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0) : [];
  const linkedNames = userIds.flatMap(userId => {
    const candidate = eligibleWorkshopTechnician(userId, branchId);
    return candidate ? [candidate.name] : [];
  });
  const legacyNames = typeof settings?.data.technicians === "string" ? settings.data.technicians.split(/\r?\n/).map(item => item.trim()).filter(Boolean) : [];
  return [...new Map([...linkedNames, ...legacyNames].map(name => [name.toLocaleLowerCase("es"), name])).values()];
}

function eligibleWorkshopTechnician(userId: number, branchId: string) {
  const row = db().prepare("SELECT name,role,permissions,read_only_permissions,active,branch_id FROM users WHERE id=?").get(userId) as Record<string, unknown> | undefined;
  if (!row || Number(row.active) !== 1 || String(row.role) !== "collaborator" || String(row.branch_id || "main") !== branchId) return null;
  let permissions: unknown = [], readOnlyPermissions: unknown = [];
  try { permissions = JSON.parse(String(row.permissions || "[]")); } catch { return null; }
  try { readOnlyPermissions = JSON.parse(String(row.read_only_permissions || "[]")); } catch { return null; }
  if (!Array.isArray(permissions) || !permissions.includes("workshop") || !Array.isArray(readOnlyPermissions) || readOnlyPermissions.includes("workshop")) return null;
  return { name: String(row.name || "") };
}

function prepareWorkshopSettings(data: ModuleRecord["data"], source: Record<string, unknown>, current?: ModuleRecord) {
  const series = text(source.series ?? current?.data.series, "Serie de órdenes", true, 4).toUpperCase();
  const unchangedLegacySeries = current && series === String(current.data.series || "").toUpperCase();
  if (!/^OS[A-Z0-9]{2}$/.test(series) && !unchangedLegacySeries) throw new AppError("La serie debe empezar con OS y terminar con dos letras o números (por ejemplo, OS01).");
  data.series = series;
  const initialOrderNumber = number(source.initialOrderNumber ?? current?.data.initialOrderNumber ?? 1, "Número inicial", 1, 999_999_999);
  if (!Number.isInteger(initialOrderNumber)) throw new AppError("El número inicial de la orden debe ser entero.");
  data.initialOrderNumber = initialOrderNumber;
  const exchangeRateInput = source.exchangeRate ?? current?.data.exchangeRate;
  if (exchangeRateInput === undefined || exchangeRateInput === null || exchangeRateInput === "" || Number(exchangeRateInput) === 0) delete data.exchangeRate;
  else data.exchangeRate = Math.round(number(exchangeRateInput, "Tipo de cambio PEN por USD", 0.0001, 1_000_000) * 10_000) / 10_000;
  data.approvalRequired = choice(source.approvalRequired ?? current?.data.approvalRequired ?? "Sí", ["Sí", "No"], "Aprobación del presupuesto");
  data.partsConsumption = choice(source.partsConsumption ?? current?.data.partsConsumption ?? "Al recibir el equipo", ["Al recibir el equipo", "Al iniciar reparación"], "Momento de consumo de repuestos");
  data.whatsappOnMove = choice(source.whatsappOnMove ?? current?.data.whatsappOnMove ?? "Encendido", ["Encendido", "Apagado"], "Enlace de WhatsApp al mover la orden");
  data.warrantyEnabled = choice(source.warrantyEnabled ?? current?.data.warrantyEnabled ?? "Apagado", ["Apagado", "Encendido"], "Garantía en las órdenes");
  data.sharedTabletEnabled = choice(source.sharedTabletEnabled ?? current?.data.sharedTabletEnabled ?? "Apagado", ["Apagado", "Encendido"], "Tablet compartida del taller");
  const tabletUserValue = source.sharedTabletUserId !== undefined ? source.sharedTabletUserId : current?.data.sharedTabletUserId;
  const tabletUserId = tabletUserValue === undefined || tabletUserValue === null || tabletUserValue === "" ? 0 : id(tabletUserValue);
  if (data.sharedTabletEnabled === "Encendido") {
    if (!tabletUserId || !eligibleWorkshopTechnician(tabletUserId, String(data.branchId || "main"))) throw new AppError("Selecciona un colaborador activo de esta sucursal con permiso de edición en Taller para usar la tablet.", 409);
    const rawTechnicianIds = source.technicianUserIds ?? current?.data.technicianUserIds;
    const technicianIds = Array.isArray(rawTechnicianIds) ? rawTechnicianIds.filter((value): value is number => typeof value === "number") : [];
    if (technicianIds.includes(tabletUserId)) throw new AppError("La cuenta compartida de la tablet debe ser distinta a los técnicos asignados.", 409);
    data.sharedTabletUserId = tabletUserId;
  } else if (tabletUserId && eligibleWorkshopTechnician(tabletUserId, String(data.branchId || "main"))) data.sharedTabletUserId = tabletUserId;
  else delete data.sharedTabletUserId;
  data.appointmentsEnabled = choice(source.appointmentsEnabled ?? current?.data.appointmentsEnabled ?? "Apagado", ["Apagado", "Encendido"], "Citas en el taller");
  const warrantyDays = number(source.warrantyDays ?? current?.data.warrantyDays ?? 30, "Días de garantía", 0, 3650);
  if (!Number.isInteger(warrantyDays)) throw new AppError("Los días de garantía deben ser un número entero.");
  if (data.warrantyEnabled === "Encendido" && warrantyDays < 1) throw new AppError("La garantía activa debe cubrir al menos un día.");
  data.warrantyDays = warrantyDays;
  const technicians = text(source.technicians ?? current?.data.technicians, "Técnicos", false, 2000).split(/\r?\n/).map(item => item.trim()).filter(Boolean);
  if (technicians.length > 50 || technicians.some(item => item.length > 100)) throw new AppError("Registra hasta 50 técnicos; cada nombre admite 100 caracteres.");
  if (new Set(technicians.map(item => item.toLocaleLowerCase("es"))).size !== technicians.length) throw new AppError("No repitas técnicos en la lista.");
  data.technicians = technicians.join("\n");
  const rawTechnicianUserIds = source.technicianUserIds ?? current?.data.technicianUserIds ?? [];
  if (!Array.isArray(rawTechnicianUserIds) || rawTechnicianUserIds.length > 50) throw new AppError("Selecciona hasta 50 colaboradores como técnicos.");
  const technicianUserIds = rawTechnicianUserIds.map(value => id(value));
  if (new Set(technicianUserIds).size !== technicianUserIds.length) throw new AppError("No repitas colaboradores en la lista de técnicos.");
  const settingsBranchId = String(data.branchId || current?.data.branchId || "main");
  const eligibleTechnicianUserIds = technicianUserIds.filter(userId => eligibleWorkshopTechnician(userId, settingsBranchId));
  if (source.technicianUserIds !== undefined && eligibleTechnicianUserIds.length !== technicianUserIds.length) throw new AppError("Cada técnico seleccionado debe ser un colaborador activo de esta sucursal con permiso de edición en Taller.", 409);
  data.technicianUserIds = eligibleTechnicianUserIds;
  const equipmentTypes = text(source.equipmentTypes ?? current?.data.equipmentTypes ?? defaultWorkshopEquipmentTypes.join("\n"), "Tipos de equipo", false, 2000).split(/\r?\n/).map(item => item.trim()).filter(Boolean);
  if (!equipmentTypes.length) equipmentTypes.push(...defaultWorkshopEquipmentTypes);
  if (equipmentTypes.length > 50 || equipmentTypes.some(item => item.length > 100)) throw new AppError("Registra hasta 50 tipos de equipo; cada nombre admite 100 caracteres.");
  if (new Set(equipmentTypes.map(item => item.toLocaleLowerCase("es"))).size !== equipmentTypes.length) throw new AppError("No repitas tipos de equipo.");
  data.equipmentTypes = equipmentTypes.join("\n");
  data.workshopColumns = normalizeWorkshopColumns(source.workshopColumns ?? current?.data.workshopColumns).map(column => ({ ...column }));
}

function normalizeWorkshopColumns(value: unknown): WorkshopColumn[] {
  if (value === undefined || value === null) return defaultWorkshopColumns.map(column => ({ ...column }));
  if (!Array.isArray(value) || value.length < 2 || value.length > 20) throw new AppError("Configura entre 2 y 20 columnas para el tablero del taller.");
  const ids = new Set<string>(), names = new Set<string>();
  const validStatuses = workshopStatusOptions.map(item => item.value);
  const columns = value.map((entry, index) => {
    const field = object(entry);
    const columnId = text(field.id, `Identificador de columna ${index + 1}`, true, 80);
    if (!/^[a-zA-Z0-9_-]+$/.test(columnId) || ids.has(columnId)) throw new AppError("Los identificadores de columnas deben ser únicos y usar letras, números, guiones o guiones bajos.", 409);
    ids.add(columnId);
    const name = text(field.name, `Nombre de columna ${index + 1}`, true, 60).trim();
    const normalizedName = name.toLocaleLowerCase("es");
    if (names.has(normalizedName)) throw new AppError("Los nombres de columnas deben ser únicos.", 409);
    names.add(normalizedName);
    const status = choice<WorkshopColumn["status"]>(field.status, validStatuses, `Estado del sistema de ${name}`);
    const color = text(field.color, `Color de ${name}`, true, 7).toUpperCase();
    if (!/^#[\da-f]{6}$/i.test(color)) throw new AppError(`El color de «${name}» debe usar formato hexadecimal.`);
    if (field.active !== undefined && typeof field.active !== "boolean") throw new AppError(`El estado de «${name}» no es válido.`);
    if (columnId === "receive") return { ...defaultWorkshopColumns[0] };
    if (columnId === "delivery") return { ...defaultWorkshopColumns[6] };
    return { id: columnId, name, status, color, active: field.active !== false };
  });
  const receiveIndex = columns.findIndex(column => column.id === "receive"), deliveryIndex = columns.findIndex(column => column.id === "delivery");
  if (receiveIndex < 0 || deliveryIndex < 0) throw new AppError("Recepción y Entrega son columnas obligatorias.", 409);
  if (receiveIndex !== 0 || deliveryIndex !== columns.length - 1) throw new AppError("Recepción debe ser la primera columna y Entrega la última.", 409);
  if (new Set(columns.map(column => column.name.toLocaleLowerCase("es"))).size !== columns.length) throw new AppError("Los nombres de columnas deben ser únicos.", 409);
  return columns;
}

function workshopEquipmentTypes(settings?: ModuleRecord) {
  const configured = typeof settings?.data.equipmentTypes === "string" ? settings.data.equipmentTypes.split(/\r?\n/).map(item => item.trim()).filter(Boolean) : [];
  return configured.length ? configured : defaultWorkshopEquipmentTypes;
}

function prepareWorkshopAppointment(data: ModuleRecord["data"], current: ModuleRecord | undefined, branchId: string) {
  const dateValue = date(data.date, "Fecha", true);
  const timeValue = text(data.time, "Hora", true, 5);
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(timeValue)) throw new AppError("Hora: indica una hora válida.");
  const duration = number(data.durationMinutes, "Duración", 15, 480);
  if (!Number.isInteger(duration)) throw new AppError("La duración debe expresarse en minutos enteros.");
  const start = timeMinutes(timeValue), end = start + duration;
  if (end > 24 * 60) throw new AppError("La cita debe terminar antes de la medianoche.");
  const clientName = text(data.clientName, "Cliente", true, 250);
  const technician = text(data.technician, "Técnico", false, 250);
  const phone = text(data.phone, "Celular", false, 30);
  const identifier = text(data.equipmentIdentifier, "Placa / IMEI / serie", false, 120);
  const problem = text(data.problem, "Motivo de la cita", true, 2000);
  const equipmentId = data.equipmentId === null || data.equipmentId === undefined ? 0 : id(data.equipmentId);
  let equipmentIdentifier = identifier;
  if (equipmentId) {
    const equipment = record("equipment", equipmentId, branchId);
    if (equipment.status === "archived") throw new AppError("Restaura el equipo antes de agendar la cita.", 409);
    equipmentIdentifier = text(equipment.data.identifier, "Identificador del equipo", true, 120);
  }
  const technicianList = workshopTechnicians(workshopSettingsForBranch(branchId));
  if (technician && technicianList.length && !technicianList.some(item => item.toLocaleLowerCase("es") === technician.toLocaleLowerCase("es"))) throw new AppError("Selecciona un técnico registrado en la configuración de esta sucursal.", 409);
  const active = readModuleRecords().filter(item => item.module === "workshop-appointments" && item.id !== current?.id && item.status !== "archived" && !["cancelled", "no-show", "converted"].includes(item.status) && String(item.data.branchId || "main") === branchId && String(item.data.date || "") === dateValue);
  for (const item of active) {
    const priorStart = timeMinutes(String(item.data.time || "00:00"));
    const priorDuration = Number(item.data.durationMinutes || 30);
    const overlaps = start < priorStart + priorDuration && priorStart < end;
    const sameEquipment = equipmentId > 0 && Number(item.data.equipmentId || 0) === equipmentId;
    const sameTechnician = technician && String(item.data.technician || "").toLocaleLowerCase("es") === technician.toLocaleLowerCase("es");
    if (overlaps && (sameEquipment || sameTechnician)) {
      const endLabel = `${String(Math.floor((priorStart + priorDuration) / 60)).padStart(2, "0")}:${String((priorStart + priorDuration) % 60).padStart(2, "0")}`;
      throw new AppError(`El equipo o técnico ya tiene una cita entre ${String(item.data.time || "00:00")} y ${endLabel}.`, 409);
    }
  }
  data.date = dateValue;
  data.time = timeValue;
  data.durationMinutes = duration;
  data.clientName = clientName;
  data.phone = phone;
  data.equipmentId = equipmentId || null;
  data.equipmentIdentifier = equipmentIdentifier;
  data.technician = technician;
  data.problem = problem;
  data.notes = text(data.notes, "Observaciones", false, 2000);
}

function consumeWorkshopParts(rawParts: unknown, order: ModuleRecord): JsonValue[] {
  if (!Array.isArray(rawParts)) throw new AppError("La orden no contiene repuestos válidos.");
  const allocations: JsonValue[] = [];
  for (const value of rawParts) {
    const line = object(value);
    const consumed = stockMovement({
      productId: id(line.productId), kind: "out", quantity: quantity(line.quantity, "Cantidad de repuesto", 0.001),
      reason: `Repuesto para orden ${String(order.data.number || `OS-${String(order.id).padStart(6, "0")}`)}`,
      branchId: String(order.data.branchId || "main"), warehouseId: String(order.data.warehouseId || ""),
    }, order.data.branchId || "main");
    allocations.push(...consumed.map(item => ({ productId: item.productId, batchId: item.batchId, batchCode: item.batchCode || "", expiresAt: item.expiresAt || "", quantity: item.quantity, unitCost: item.unitCost ?? 0 })));
  }
  return allocations;
}

function restoreWorkshopParts(current: ModuleRecord, requested: unknown, branchId: string, warehouseId: string, confirmHistoricalConsumption: unknown = false) {
  if (requested === undefined) return [];
  if (!Array.isArray(requested) || requested.length > 100) throw new AppError("La devolución de repuestos no es válida.");
  const sourceParts = Array.isArray(current.data.inventoryParts) ? current.data.inventoryParts.map(value => object(value)) : [];
  const allocations = Array.isArray(current.data.inventoryPartAllocations) ? current.data.inventoryPartAllocations.map(value => object(value)) : [];
  const hasSavedAllocations = allocations.length > 0;
  if (requested.length && !hasSavedAllocations && confirmHistoricalConsumption !== true) {
    throw new AppError("Confirma que los repuestos de esta orden ya fueron descontados del stock antes de reponerlos.", 409);
  }
  const returned: JsonValue[] = [];
  const seen = new Set<number>();
  const orderLabel = String(current.data.number || "OS-" + String(current.id).padStart(6, "0"));
  for (const value of requested) {
    const line = object(value), productId = id(line.productId), amount = quantity(line.quantity, "Cantidad devuelta", 0.001);
    if (seen.has(productId)) throw new AppError("Cada repuesto solo puede aparecer una vez en la devolución.");
    seen.add(productId);
    const source = sourceParts.find(item => Number(item.productId) === productId);
    if (!source || amount > Number(source.quantity || 0)) throw new AppError("La cantidad devuelta supera los repuestos registrados en la orden.", 409);
    const product = readProductAtWarehouse(productId, branchId, String(current.data.warehouseId || warehouseId));

    if (!hasSavedAllocations) {
      const requestedBatches = line.batches;
      if (product.managesBatches) {
        if (!Array.isArray(requestedBatches) || requestedBatches.length < 1 || requestedBatches.length > 20) throw new AppError("Asigna cada unidad devuelta a un lote existente.", 409);
        const seenBatchCodes = new Set<string>();
        const restoredBatches: JsonValue[] = [];
        let batchTotal = 0;
        for (const batchValue of requestedBatches) {
          const batchLine = object(batchValue);
          const batchCode = text(batchLine.batchCode, "Lote devuelto", true, 80);
          const batchQuantity = quantity(batchLine.quantity, "Cantidad por lote", 0.001);
          if (seenBatchCodes.has(batchCode)) throw new AppError("Usa cada lote una sola vez por repuesto.");
          seenBatchCodes.add(batchCode);
          const existingBatch = product.batches.find(item => item.code === batchCode);
          if (!existingBatch) throw new AppError("El lote elegido ya no existe en el almacén de la orden.", 409);
          stockMovement({
            productId, kind: "in", quantity: batchQuantity, batchCode, expiresAt: existingBatch.expiresAt,
            reason: "Devolución revisada de orden " + orderLabel,
            warehouseId: String(current.data.warehouseId || warehouseId),
          }, branchId, false, product.cost);
          batchTotal = Math.round((batchTotal + batchQuantity) * 1000) / 1000;
          restoredBatches.push({ batchCode, expiresAt: existingBatch.expiresAt, quantity: batchQuantity });
        }
        if (Math.abs(batchTotal - amount) > 0.0005) throw new AppError("La suma de unidades por lote debe coincidir con la devolución declarada.", 409);
        returned.push({ productId, quantity: amount, legacyAllocation: true, batches: restoredBatches });
      } else {
        if (Array.isArray(requestedBatches) && requestedBatches.length) throw new AppError("Este producto no utiliza lotes; quita la asignación de lotes y registra las unidades devueltas.", 409);
        stockMovement({
          productId, kind: "in", quantity: amount,
          reason: "Devolución revisada de orden " + orderLabel,
          warehouseId: String(current.data.warehouseId || warehouseId),
        }, branchId, false, product.cost);
        returned.push({ productId, quantity: amount, legacyAllocation: true });
      }
      continue;
    }

    const productAllocations = allocations.filter(item => Number(item.productId) === productId);
    const allocated = productAllocations.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    if (allocated + 0.0000001 < amount) throw new AppError("La orden no tiene una asignación de lotes completa para este repuesto. Registra un ajuste manual tras revisar los repuestos.", 409);
    let remaining = amount;
    const restoredBatches: JsonValue[] = [];
    for (const allocation of productAllocations) {
      const batchQuantity = quantity(allocation.quantity, "Lote consumido", 0.001);
      const restoreQuantity = Math.min(remaining, batchQuantity);
      if (restoreQuantity <= 0) continue;
      const batchCode = String(allocation.batchCode || ""), expiresAt = String(allocation.expiresAt || "");
      if (allocation.batchId !== null && (!batchCode || !expiresAt)) throw new AppError("Faltan datos del lote original. Registra un ajuste manual tras revisar los repuestos.", 409);
      if (product.managesBatches !== (allocation.batchId !== null)) throw new AppError("El control de lotes del producto cambió desde que se consumió. Registra un ajuste manual tras revisar los repuestos.", 409);
      const unitCost = typeof allocation.unitCost === "number" ? number(allocation.unitCost, "Costo del lote", 0, 1_000_000) : undefined;
      stockMovement({
        productId, kind: "in", quantity: restoreQuantity, batchCode, expiresAt,
        reason: "Devolución revisada de orden " + orderLabel,
        warehouseId: String(current.data.warehouseId || warehouseId),
      }, branchId, false, unitCost);
      if (product.managesBatches) restoredBatches.push({ batchCode, expiresAt, quantity: restoreQuantity });
      remaining = Math.round((remaining - restoreQuantity) * 1000) / 1000;
      if (remaining <= 0) break;
    }
    if (remaining > 0.0000001) throw new AppError("No se pudo completar la devolución del repuesto.", 409);
    returned.push({ productId, quantity: amount, ...(restoredBatches.length ? { batches: restoredBatches } : {}) });
  }
  return returned;
}

function transition(def: ModuleDef, input: Record<string, unknown>) {
  const branchId = resolveBranchId(input.branchId);
  if (def.key === "bookings") releaseNoShowBookings(branchId);
  const current = record(def.key, id(input.id), branchId);
  const previousStatus = current.status;
  const previousWorkshopColumnId = String(current.data.workshopColumnId || "");
  if (def.key === "crm" && Number(current.data.convertedClientId || 0) > 0) throw new AppError("El prospecto ya está vinculado a un cliente y no admite cambios de estado.", 409);
  const next = text(input.status, "Estado", true, 40);
  let workshopTargetColumn: WorkshopColumn | undefined;
  if (def.key === "workshop") {
    const settings = workshopSettingsForBranch(branchId);
    const columns = normalizeWorkshopColumns(settings?.data.workshopColumns);
    const targetColumnId = text(input.targetColumnId, "Columna destino", false, 80);
    workshopTargetColumn = targetColumnId
      ? columns.find(column => column.id === targetColumnId && column.active)
      : columns.find(column => column.status === next && column.active);
    if (targetColumnId && !workshopTargetColumn) throw new AppError("La columna de destino no está activa en esta sucursal.", 409);
    if (workshopTargetColumn && workshopTargetColumn.status !== next) throw new AppError("El estado de la columna no coincide con el estado solicitado.", 409);
  }
  const markingNoShow = def.key === "bookings" && next === "cancelled" && input.noShow === true;
  if (markingNoShow && (current.status !== "reserved" || !current.data.noShowOverdueAt)) throw new AppError("La reserva aún no cumple la hora para marcarla como no presentada.", 409);
  if (def.key === "bookings" && next === "cancelled" && !markingNoShow && Number(current.data.paid || 0) > 0) {
    throw new AppError("Esta reserva tiene adelantos. Usa la anulación autorizada para conservar el historial financiero.", 409);
  }
  const requiresWorkshopApproval = current.data.approvalRequired !== "No";
  const flows: Record<string, Record<string, string[]>> = {
    orders: { waiting: ["preparing"], preparing: ["ready", "waiting"], ready: [current.data.service === "Delivery" && current.data.deliveryTracking === "Encendido" ? "in-transit" : "delivered", "waiting"], "in-transit": ["delivered"] },
    guides: { draft: ["prepared"] },
    "daily-sales-plan": { draft: ["prepared"] },
    bookings: { reserved: ["occupied", "cancelled"], occupied: ["finished"] },
    workshop: { received: ["diagnosis"], diagnosis: [requiresWorkshopApproval ? "approval" : "repair"], approval: ["approved", "repair"], approved: ["repair"], repair: ["ready"], ready: ["delivered"] },
    "workshop-appointments": { scheduled: ["confirmed", "arrived", "cancelled", "no-show"], confirmed: ["arrived", "cancelled", "no-show"], arrived: ["cancelled"] },
    rooms: { available: ["blocked"], blocked: ["available"], cleaning: ["available"] },
    tables: { available: ["blocked"], blocked: ["available"] },
  };
  const sameWorkshopColumnMove = def.key === "workshop" && !["delivered", "cancelled", "archived"].includes(current.status) && current.status === next && Boolean(workshopTargetColumn) && workshopTargetColumn?.id !== String(current.data.workshopColumnId || "");
  const specializedFlow = flows[def.key]?.[current.status]?.includes(next) || sameWorkshopColumnMove;
  const genericFlow = !flows[def.key] && def.statuses?.includes(current.status) && def.statuses.includes(next) && current.status !== next;
  if (!specializedFlow && !genericFlow) throw new AppError(`No se puede cambiar ${current.status} a ${next}.`, 409);
  if (def.key === "workshop-appointments" && next === "no-show") {
    const startsAt = Date.parse(`${String(current.data.date)}T${String(current.data.time)}:00-05:00`);
    const endsAt = startsAt + Number(current.data.durationMinutes || 30) * 60_000;
    if (!Number.isFinite(startsAt) || endsAt > Date.now()) throw new AppError("Marca «No se presentó» después de terminar el horario reservado.", 409);
    current.data.noShowAt = timestamp();
  }
  if (def.key === "workshop-appointments" && next === "cancelled") current.data.cancelledAt = timestamp();
  if (def.key === "rooms" && next === "blocked") {
    const settings = hotelSettingsForBranch(branchId);
    const configuredReasons = Array.isArray(settings?.data.roomBlockReasons) ? settings.data.roomBlockReasons.filter((value): value is string => typeof value === "string") : ["Reparación", "Pintura", "Fumigación"];
    const reason = text(object(input.data).reason, "Motivo de bloqueo", true, 80);
    if (!configuredReasons.includes(reason)) throw new AppError("Selecciona un motivo de bloqueo configurado para esta sucursal.", 409);
    const activeStay = readModuleRecords().some(item => item.module === "bookings" && ["reserved", "occupied"].includes(item.status) && !item.data.noShowRoomReleasedAt && String(item.data.branchId || "main") === branchId && Number(item.data.roomId) === current.id);
    if (activeStay) throw new AppError("No puedes bloquear una habitación con una reserva o estadía activa.", 409);
    current.data.blockReason = reason;
    current.data.blockedAt = timestamp();
  }
  if (def.key === "rooms" && next === "available" && current.status === "blocked") {
    delete current.data.blockReason;
    delete current.data.blockedAt;
  }
  if (def.key === "guides" && next === "prepared") {
    prepareGuide(current.data, current.data, current, false);
    if (!Array.isArray(current.data.items) || current.data.items.length === 0) throw new AppError("Agrega productos antes de preparar la guía.", 409);
    if (current.data.reason === "Traslado entre establecimientos") {
      const destinationBranchId = resolveBranchId(current.data.destinationBranchId);
      const reference = `Guía ${String(current.data.number || current.id)}`;
      for (const value of current.data.items) {
        const line = object(value);
        transferStockBetweenBranches({ productId: id(line.productId), quantity: quantity(line.quantity, "Cantidad de la guía", 0.001), destinationBranchId, transferId: reference, warehouseId: input.warehouseId }, branchId);
      }
      current.data.stockTransferredAt = timestamp();
    }
  }
  if (def.key === "payment-terms") {
    if (!(["active", "inactive"] as string[]).includes(next)) throw new AppError("Estado no válido para la forma de pago.", 409);
    if (next === "active" && inferredPaymentCategory(current.data) === "Pago al crédito" && readModuleRecords().some(item => item.module === "payment-terms" && item.id !== current.id && item.status === "active" && inferredPaymentCategory(item.data) === "Pago al crédito")) throw new AppError("Ya hay otra forma de pago al crédito activa.", 409);
    appendPaymentAudit(current.data, input, next === "inactive" ? "Desactivó la forma" : "Reactivó la forma", ["Estado"]);
  }
  if (def.key === "menu" && next === "active") {
    if (current.data.kind === "combo") {
      if (!Array.isArray(current.data.groups) || current.data.groups.length === 0 || Number(current.data.price) <= 0) throw new AppError("Completa el precio y las elecciones antes de activar el combo.", 409);
    } else if (!Array.isArray(current.data.productIds) || current.data.productIds.length === 0) throw new AppError("Agrega al menos un producto antes de activar la carta.", 409);
    for (const active of readModuleRecords().filter(item => item.module === "menu" && item.status === "active" && item.data.kind !== "combo" && item.id !== current.id && current.data.kind !== "combo" && String(item.data.branchId || "main") === String(current.data.branchId || branchId))) {
      active.status = "draft";
      persist(def, active.data, "draft", active);
    }
  }
  if (def.key === "catalog" && next === "active") prepareCatalog(current.data, current.data, current, branchId);
  if (def.key === "bookings") {
    if (next === "occupied") {
      validateGuestIdentity(current.data);
      const room = record("rooms", id(current.data.roomId), branchId);
      if (room.status === "blocked" || room.status === "cleaning") throw new AppError("La habitación no está lista para el check-in.", 409);
      const today = limaDate();
      const conflict = readModuleRecords().some(item => item.module === "bookings" && item.id !== current.id && String(item.data.branchId || "main") === branchId && holdsHotelRoom(item) && Number(item.data.roomId) === Number(current.data.roomId) && (String(item.data.checkIn) < String(current.data.checkOut) && String(item.data.checkOut) > String(current.data.checkIn) || item.status === "occupied" || item.status === "reserved" && String(item.data.checkIn) <= today && String(item.data.checkOut) > today));
      if (conflict) throw new AppError("La habitación fue asignada a otra estadía y ya no está libre para este check-in.", 409);
      delete current.data.noShowOverdueAt;
      delete current.data.noShowRoomReleasedAt;
      current.data.checkedInAt = timestamp();
      const settings = hotelSettingsForBranch(branchId);
      if (settings?.data.paymentTiming === "Al ingresar" && Number(current.data.paid || 0) < Number(current.data.total || 0)) throw new AppError("Cancela el saldo antes de confirmar el check-in: el hotel cobra al ingresar.", 409);
      const guestValues = normalizeClientCustomValuesInput(current.data.guestCustomValues || {});
      current.data.guestCustomValues = guestValues as Record<string, JsonValue>;
      if (Number(current.data.clientId || 0) > 0) {
        const client = entity<Client>("clients", id(current.data.clientId), "Cliente");
        client.customValues = guestValues;
        update("clients", client.id, client);
      }
    }
    if (markingNoShow) {
      current.data.noShowAt = timestamp();
      current.data.noShowRoomReleasedAt = current.data.noShowRoomReleasedAt || timestamp();
      current.data.noShowReason = "No se presentó; se conservó el adelanto y no se registró devolución.";
    }
    if (next === "finished") {
      if (Number(current.data.paid || 0) < Number(current.data.total || 0)) throw new AppError("Registra el pago total antes del check-out.", 409);
      const room = record("rooms", id(current.data.roomId), branchId);
      if (!current.data.documentSaleId) {
        const receipt = issueHotelReceipt(current, branchId, input);
        current.data.documentSaleId = receipt.id;
        current.data.documentNumber = receipt.number;
        current.data.documentType = receipt.type;
        current.data.receiptIssuedAt = timestamp();
      }
      const hotelSettings = hotelSettingsForBranch(branchId);
      room.status = hotelSettings?.data.cleaningAfterCheckout === "Apagado" ? "available" : "cleaning";
      room.data.cleaningCompletedAt = room.status === "available" ? timestamp() : null;
      persist(MODULES.find(item => item.key === "rooms")!, room.data, room.status, room);
    }
  }
  if (def.key === "workshop" && next === "repair" && !current.data.partsConsumedAt) {
    const parts = Array.isArray(current.data.inventoryParts) ? current.data.inventoryParts : [];
    if (parts.length) {
      current.data.inventoryPartAllocations = consumeWorkshopParts(parts, current);
      current.data.partsConsumedAt = timestamp();
    }
  }
  if (def.key === "workshop" && !Number(current.data.warrantyClaimFor || 0) && ["approved", "repair"].includes(next) && current.data.warrantyEnabled === undefined) {
    const warrantySettings = workshopSettingsForBranch(branchId);
    current.data.warrantyEnabled = warrantySettings?.data.warrantyEnabled === "Encendido" ? "Encendido" : "Apagado";
    current.data.warrantyDays = current.data.warrantyEnabled === "Encendido" ? number(warrantySettings?.data.warrantyDays ?? 30, "Días de garantía", 1, 3650) : 0;
  }
  if (def.key === "workshop" && next === "ready") {
    const settings = workshopSettingsForBranch(branchId);
    const checks = typeof settings?.data.checklist === "string" ? settings.data.checklist.split(/\r?\n/).map(item => item.trim()).filter(Boolean).slice(0, 50) : [];
    const completed = Array.isArray(current.data.completedChecks) ? current.data.completedChecks.filter((item): item is string => typeof item === "string") : [];
    const missing = checks.filter(item => !completed.includes(item));
    if (missing.length) throw new AppError(`Completa el control de calidad: ${missing.join(", ")}.`, 409);
  }
  if (def.key === "workshop" && next === "delivered") {
    if (Number(current.data.paid || 0) < Number(current.data.total || 0)) throw new AppError("Registra el pago total antes de entregar el equipo.", 409);
    const deliveryReadings = object(input.data);
    const warrantyLinesForDelivery = Array.isArray(current.data.warrantyLines) ? current.data.warrantyLines.map(object) : [];
    const needsKilometers = warrantyLinesForDelivery.some(line => typeof line.kilometerLimit === "number");
    const needsHourMeter = warrantyLinesForDelivery.some(line => typeof line.hourMeterLimit === "number");
    if (needsKilometers && deliveryReadings.kilometers === undefined) throw new AppError("Confirma el kilometraje actual al entregar la orden.", 409);
    if (needsHourMeter && deliveryReadings.hourMeter === undefined) throw new AppError("Confirma el horómetro actual al entregar la orden.", 409);
    if (deliveryReadings.kilometers !== undefined) {
      if (deliveryReadings.kilometers === null || deliveryReadings.kilometers === "") delete current.data.kilometers;
      else current.data.kilometers = number(deliveryReadings.kilometers, "Kilometraje al entregar", 0, 10_000_000);
    }
    if (deliveryReadings.hourMeter !== undefined) {
      if (deliveryReadings.hourMeter === null || deliveryReadings.hourMeter === "") delete current.data.hourMeter;
      else current.data.hourMeter = number(deliveryReadings.hourMeter, "Horómetro al entregar", 0, 10_000_000);
    }
    const warrantyDays = !Number(current.data.warrantyClaimFor || 0) && current.data.warrantyEnabled === "Encendido" ? number(current.data.warrantyDays ?? 30, "Días de garantía", 1, 3650) : 0;
    current.data.deliveredAt = limaDate();
    current.data.warrantyDays = warrantyDays;
    current.data.warrantyUntil = warrantyDays ? new Date(Date.parse(`${limaDate()}T12:00:00Z`) + warrantyDays * 86_400_000).toISOString().slice(0, 10) : "";
    if (warrantyDays && Array.isArray(current.data.warrantyLines)) {
      current.data.warrantyLines = current.data.warrantyLines.map(value => {
        const line = object(value), days = number(line.warrantyDays, "Días de cobertura del servicio", 1, 3650);
        const kilometerLimit = typeof line.kilometerLimit === "number" ? number(line.kilometerLimit, "Límite de kilómetros", 1, 10_000_000) : undefined;
        const hourMeterLimit = typeof line.hourMeterLimit === "number" ? number(line.hourMeterLimit, "Límite de horas", 0.1, 10_000_000) : undefined;
        if (kilometerLimit !== undefined && typeof current.data.kilometers !== "number") throw new AppError("Registra el kilometraje antes de entregar una orden con garantía por kilómetros.", 409);
        if (hourMeterLimit !== undefined && typeof current.data.hourMeter !== "number") throw new AppError("Registra el horómetro antes de entregar una orden con garantía por horas.", 409);
        return { ...line, warrantyUntil: new Date(Date.parse(`${limaDate()}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10), ...(kilometerLimit !== undefined ? { warrantyStartKilometers: current.data.kilometers } : {}), ...(hourMeterLimit !== undefined ? { warrantyStartHourMeter: current.data.hourMeter } : {}) } as JsonValue;
      });
    }
    if (!Number(current.data.warrantyClaimFor || 0) && !current.data.documentSaleId) {
      const receipt = issueWorkshopReceipt(current, branchId, input);
      current.data.documentSaleId = receipt.id;
      current.data.documentNumber = receipt.number;
      current.data.documentType = receipt.type;
      current.data.receiptIssuedAt = timestamp();
    }
  }
  if (def.key === "daily-sales-plan" && next === "prepared") {
    const actor = dailySalesPlanActor(input);
    current.data.reviewedAt = timestamp();
    current.data.reviewedById = actor.actorId;
    current.data.reviewedByName = actor.actorName;
    appendDailySalesPlanAudit(current.data, actor, "Revisó parámetros", current.data.dailySalesAudit);
  }
  if (def.key === "orders") {
    if (["waiting", "preparing", "ready"].includes(next) && Array.isArray(current.data.items)) {
      current.data.items = current.data.items.map(value => ({ ...object(value), prepStatus: next })) as unknown as JsonValue[];
    }
    recordRestaurantAction(current.data, input.restaurantActor, next === "waiting" ? "Devolvió el pedido a espera" : `Cambió el pedido a ${next}`);
  }
  if (def.key === "workshop") {
    const columnChanged = Boolean(workshopTargetColumn) && workshopTargetColumn?.id !== previousWorkshopColumnId;
    if (next !== previousStatus || columnChanged) {
      const action = next !== previousStatus
        ? `Cambió el avance a ${workshopTargetColumn?.name || next}`
        : `Movió la orden a ${workshopTargetColumn?.name || "otra columna"}`;
      if (input.workshopActor) recordWorkshopAction(current.data, input.workshopActor, action);
      else recordWorkshopSessionAction(current.data, input, action);
    }
    if (workshopTargetColumn) current.data.workshopColumnId = workshopTargetColumn.id;
    else delete current.data.workshopColumnId;
    if (next !== current.status) {
      if (workshopSettingsForBranch(branchId)?.data.whatsappOnMove !== "Apagado") {
        current.data.customerNoticeStatus = next;
        current.data.customerNoticeAt = timestamp();
      } else {
        delete current.data.customerNoticeStatus;
        delete current.data.customerNoticeAt;
      }
    }
  }
  current.status = next;
  return persist(def, current.data, next, current);
}

function transitionOrderItem(def: ModuleDef, input: Record<string, unknown>, branchId: string) {
  if (def.key !== "orders") throw new AppError("Esta operación solo admite pedidos de restaurante.", 409);
  const current = record("orders", id(input.id), branchId);
  if (!["waiting", "preparing", "ready"].includes(current.status)) throw new AppError("Solo se cambia el estado de platos en espera, preparación o listos.", 409);
  const items = Array.isArray(current.data.items) ? current.data.items.map(value => ({ ...object(value) })) : [];
  if (!items.length) throw new AppError("El pedido no tiene platos para actualizar.", 409);
  for (const item of items) {
    if (item.prepStatus !== "waiting" && item.prepStatus !== "preparing" && item.prepStatus !== "ready") item.prepStatus = current.status;
  }
  const itemIndex = number(input.itemIndex, "Índice de plato", 0, items.length - 1);
  if (!Number.isInteger(itemIndex)) throw new AppError("Índice de plato inválido.");
  const line = items[itemIndex];
  const productId = id(line.productId);
  if (input.productId !== undefined && id(input.productId) !== productId) throw new AppError("El pedido cambió; actualiza la pantalla antes de cambiar este plato.", 409);
  const next = choice(input.status, ["waiting", "preparing", "ready"], "Estado del plato");
  const previous = line.prepStatus === "waiting" || line.prepStatus === "preparing" || line.prepStatus === "ready"
    ? line.prepStatus
    : current.status;
  const allowed: Record<string, string[]> = { waiting: ["preparing"], preparing: ["ready", "waiting"], ready: ["waiting"] };
  if (!allowed[previous]?.includes(next)) throw new AppError(`No se puede cambiar el plato de ${previous} a ${next}.`, 409);
  line.prepStatus = next;
  items[itemIndex] = line;
  current.data.items = items as unknown as JsonValue[];
  current.status = items.every(item => item.prepStatus === "waiting")
    ? "waiting"
    : items.every(item => item.prepStatus === "ready")
      ? "ready"
      : "preparing";
  const productName = readState(branchId).products.find(item => item.id === productId)?.name || `Producto #${productId}`;
  const action = next === "waiting" ? `Volvió a espera: ${productName}` : `${productName}: ${next === "preparing" ? "inició preparación" : "marcó listo"}`;
  recordRestaurantAction(current.data, input.restaurantActor, action.slice(0, 80));
  return persist(def, current.data, current.status, current);
}

function cancelOrderItem(def: ModuleDef, input: Record<string, unknown>, branchId: string) {
  if (def.key !== "orders") throw new AppError("Esta operación solo admite pedidos de restaurante.", 409);
  const current = record("orders", id(input.id), branchId);
  if (!["waiting", "preparing", "ready"].includes(current.status)) throw new AppError("Solo se anulan platos de pedidos en espera, preparación o listos.", 409);
  if (current.data.saleId || (Array.isArray(current.data.deliverySupplementSaleIds) && current.data.deliverySupplementSaleIds.length > 0)) throw new AppError("El pedido ya tiene cobros enlazados; anúlalo completo desde Pedidos para coordinar caja e inventario.", 409);
  const items = Array.isArray(current.data.items) ? current.data.items.map(value => ({ ...object(value) })) : [];
  if (!items.length) throw new AppError("El pedido no tiene platos para anular.", 409);
  for (const item of items) {
    if (item.prepStatus !== "waiting" && item.prepStatus !== "preparing" && item.prepStatus !== "ready") item.prepStatus = current.status;
  }
  const itemIndex = number(input.itemIndex, "Índice de plato", 0, items.length - 1);
  if (!Number.isInteger(itemIndex)) throw new AppError("Índice de plato inválido.");
  const line = items[itemIndex], productId = id(line.productId);
  if (input.productId !== undefined && id(input.productId) !== productId) throw new AppError("El pedido cambió; actualiza la pantalla antes de anular este plato.", 409);
  if (Number(line.comboId || 0) > 0) throw new AppError("Anula el combo completo desde el pedido; no se separan sus componentes.", 409);
  const productName = readState(branchId).products.find(item => item.id === productId)?.name || `Producto #${productId}`;
  const cancelledAt = timestamp();
  const actor = typeof input.restaurantActor === "object" && input.restaurantActor !== null && !Array.isArray(input.restaurantActor) ? input.restaurantActor as Record<string, unknown> : null;
  const actorName = text(actor?.name || input.actorName || "Administrador", "Responsable", true, 150);
  const cancelledItems = Array.isArray(current.data.cancelledItems)
    ? current.data.cancelledItems.filter((value): value is JsonValue => typeof value === "object" && value !== null && !Array.isArray(value))
    : [];
  cancelledItems.push({ productId, productName, quantity: number(line.quantity, "Cantidad", 0.001), price: number(line.price, "Precio"), icbperAmount: number(line.icbperAmount ?? 0, "ICBPER", 0), preparationStatus: String(line.prepStatus), cancelledAt, actorName });
  current.data.cancelledItems = cancelledItems.slice(-100);
  items.splice(itemIndex, 1);
  current.data.items = items as unknown as JsonValue[];
  current.data.total = items.length
    ? rounded(items.reduce((sum, value) => sum + number(value.quantity, "Cantidad", 0.001) * number(value.price, "Precio") + number(value.icbperAmount ?? 0, "ICBPER", 0), 0)
      + (current.data.service === "Delivery" && current.data.deliveryFeePayer === "El restaurante" ? cents(current.data.deliveryFee ?? 0, "Costo de envío") / 100 : 0))
    : 0;
  if (!items.length) {
    current.status = "cancelled";
    current.data.cancelledAt = cancelledAt;
    current.data.cancellationReason = "Todos los platos fueron anulados individualmente.";
  } else {
    current.status = items.every(item => item.prepStatus === "waiting")
      ? "waiting"
      : items.every(item => item.prepStatus === "ready")
        ? "ready"
        : "preparing";
  }
  recordRestaurantAction(current.data, input.restaurantActor, `Anuló plato: ${productName}`.slice(0, 80));
  return persist(def, current.data, current.status, current);
}

function receivePurchase(current: ModuleRecord, def: ModuleDef, requestedWarehouseId?: unknown) {
  const branchId = resolveBranchId(current.data.branchId);
  const warehouseId = resolveWarehouseId(current.data.warehouseId ?? requestedWarehouseId, branchId);
  if (current.status !== "draft") throw new AppError("Solo se pueden recibir compras en borrador.", 409);
  const items = current.data.items;
  if (!Array.isArray(items)) throw new AppError("La compra no tiene líneas válidas.");
  const documentType = String(current.data.documentType || "Factura");
  const isCreditNote = documentType === "Nota de Crédito", isDebitNote = documentType === "Nota de Débito";
  const returnReasons = new Set(["Anulación de la operación", "Devolución total", "Devolución por ítem"]);
  const returnsStock = isCreditNote && returnReasons.has(String(current.data.noteReason || ""));
  const linkedPurchaseId = Number(current.data.adjustsPurchaseId || 0);
  if (returnsStock && linkedPurchaseId) {
    const linkedPurchase = readModuleRecords().find(item => item.module === "purchases" && item.id === linkedPurchaseId);
    if (!linkedPurchase || linkedPurchase.status !== "received" || Number(linkedPurchase.data.supplierId) !== Number(current.data.supplierId) || String(linkedPurchase.data.branchId || "main") !== branchId || resolveWarehouseId(linkedPurchase.data.warehouseId, branchId) !== warehouseId) throw new AppError("La compra relacionada ya no está disponible para esta devolución.", 409);
    const quantityKey = (productId: number, batchCode: string, batchTracked: boolean) => batchTracked ? `${productId}:${batchCode}` : String(productId);
    const originalQuantities = new Map<string, number>(), priorReturnQuantities = new Map<string, number>(), currentReturnQuantities = new Map<string, number>();
    const addQuantities = (target: Map<string, number>, line: Record<string, unknown>) => {
      const productId = id(line.productId), product = readProductAtWarehouse(productId, branchId, warehouseId);
      const amount = quantity(line.quantity, "Cantidad devuelta", 0.001), batchCode = String(line.batchCode || "");
      if (product.managesBatches && !batchCode) throw new AppError(`Indica el lote devuelto para ${product.name}.`);
      const key = quantityKey(productId, batchCode, product.managesBatches);
      target.set(key, (target.get(key) || 0) + amount);
    };
    for (const value of Array.isArray(linkedPurchase.data.items) ? linkedPurchase.data.items : []) addQuantities(originalQuantities, object(value));
    for (const prior of readModuleRecords().filter(item => item.module === "purchases" && item.status === "received" && item.id !== current.id && Number(item.data.adjustsPurchaseId || 0) === linkedPurchaseId && item.data.documentType === "Nota de Crédito" && returnReasons.has(String(item.data.noteReason || "")))) {
      for (const value of Array.isArray(prior.data.items) ? prior.data.items : []) addQuantities(priorReturnQuantities, object(value));
    }
    for (const value of items) addQuantities(currentReturnQuantities, object(value));
    for (const [key, amount] of currentReturnQuantities) {
      const purchased = originalQuantities.get(key) || 0, returned = priorReturnQuantities.get(key) || 0;
      if (amount + returned > purchased + 0.0005) throw new AppError("La devolución supera la cantidad o lote registrado en la compra relacionada.", 409);
    }
  }
  const initialPayment = isCreditNote ? 0 : cents(current.data.paid ?? 0, "Importe pagado") / 100;
  if (initialPayment > 0) {
    const method = choice(current.data.paymentMethod ?? "Efectivo", ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de pago");
    const reference = text(current.data.paymentReference, "Referencia", false, 200);
    const paidAt = timestamp();
    const cashRecord = recordPurchaseCashExpense(current, initialPayment, method, reference, paidAt);
    current.data.paymentHistory = [...(Array.isArray(current.data.paymentHistory) ? current.data.paymentHistory : []), { paidAt, amount: initialPayment, documentAmount: Number(current.data.documentPaid || 0), currency: String(current.data.currency || "PEN"), method, reference, kind: "Pago inicial", cashRecordId: cashRecord.id }];
  }
  const kardexProductIds = new Set<number>();
  for (const value of items) {
    const line = object(value);
    const productId = id(line.productId), amount = quantity(line.quantity, "Cantidad", 0.001), cost = cents(line.cost, "Costo") / 100;
    const product = readProductAtWarehouse(productId, branchId, warehouseId);
    if (product.unit.toLowerCase() !== "servicio" && returnsStock) {
      stockMovement({ productId, kind: "out", quantity: amount, reason: `Devolución ${String(current.data.number)} · nota de crédito`, batchCode: line.batchCode, branchId, warehouseId }, branchId, false, product.cost, String(current.data.date || ""));
      kardexProductIds.add(productId);
    } else if (product.unit.toLowerCase() !== "servicio" && !isCreditNote && !isDebitNote) {
      const priorStock = product.stock;
      stockMovement({ productId, kind: "in", quantity: amount, reason: `Compra ${String(current.data.number)}`, batchCode: line.batchCode, expiresAt: line.expiresAt, branchId, warehouseId }, branchId, false, cost, String(current.data.date || ""));
      kardexProductIds.add(productId);
      const updated = readProductAtWarehouse(productId, branchId, warehouseId);
      updated.cost = rounded((priorStock * product.cost + amount * cost) / (priorStock + amount));
      updateProductAtWarehouse(updated, branchId, warehouseId);
    }
  }
  recalculateStockMovementBalances([...kardexProductIds], branchId, warehouseId);
  current.data.receivedAt = timestamp();
  return persist(def, current.data, "received", current);
}

function payPurchase(current: ModuleRecord, input: Record<string, unknown>, def: ModuleDef) {
  if (current.status !== "received") throw new AppError("Registra el abono después de recibir la compra.", 409);
  if (current.data.documentType === "Nota de Crédito") throw new AppError("La nota de crédito deja saldo a favor y no admite abonos.", 409);
  const documentAmount = cents(input.amount, "Abono");
  const exchangeRate = current.data.currency === "USD" ? number(current.data.exchangeRate, "Tipo de cambio (PEN por USD)", 0.0001, 1_000_000) : 1;
  const convertedAmount = Math.round(documentAmount * exchangeRate);
  const paid = cents(current.data.paid, "Pagado");
  const openBalance = cents(purchaseOpenBalance(current, readModuleRecords()), "Saldo pendiente");
  const conversionRounding = current.data.currency === "USD" ? 1 : 0;
  if (openBalance === 0 || convertedAmount <= 0 || convertedAmount > openBalance + conversionRounding) throw new AppError("El abono debe ser positivo y no superar el saldo pendiente luego de aplicar notas de ajuste.");
  const amount = Math.min(convertedAmount, openBalance);
  const existingPayments = Array.isArray(current.data.paymentHistory)
    ? current.data.paymentHistory.filter((value): value is JsonValue => value !== null && typeof value === "object" && !Array.isArray(value))
    : [];
  const trackedPaidCents = existingPayments.reduce<number>((sum, value) => {
    const payment = value as Record<string, JsonValue>;
    return sum + (typeof payment.amount === "number" ? cents(payment.amount, "Pago histórico") : 0);
  }, 0);
  const storedDocumentPaidCents = typeof current.data.documentPaid === "number" && current.data.documentPaid > 0
    ? cents(current.data.documentPaid, "Pago en moneda documental")
    : Math.round(paid / exchangeRate);
  const trackedDocumentPaidCents = existingPayments.reduce<number>((sum, value) => {
    const payment = value as Record<string, JsonValue>;
    const amount = typeof payment.documentAmount === "number"
      ? payment.documentAmount
      : typeof payment.amount === "number" ? payment.amount / exchangeRate : 0;
    return sum + cents(amount, "Pago histórico documental");
  }, 0);
  const legacyPaidCents = Math.max(0, paid - trackedPaidCents);
  const legacyDocumentPaidCents = Math.max(0, storedDocumentPaidCents - trackedDocumentPaidCents);
  const legacyPayments: JsonValue[] = legacyPaidCents > 0 ? [{
    paidAt: typeof current.data.receivedAt === "string" ? current.data.receivedAt : typeof current.data.date === "string" ? current.data.date : current.createdAt,
    amount: legacyPaidCents / 100,
    documentAmount: legacyDocumentPaidCents / 100,
    currency: String(current.data.currency || "PEN"), method: "No registrado", reference: "", kind: "Saldo previo sin detalle",
  }] : [];
  current.data.paid = (paid + amount) / 100;
  current.data.documentPaid = (storedDocumentPaidCents + documentAmount) / 100;
  const method = choice(object(input.data).method, ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de pago");
  const reference = text(object(input.data).reference, "Referencia", false, 200);
  const paidAt = timestamp();
  current.data.paymentMethod = method;
  current.data.lastPaymentReference = reference;
  current.data.lastPaymentAt = paidAt;
  const cashRecord = recordPurchaseCashExpense(current, amount / 100, method, reference, paidAt);
  current.data.paymentHistory = [...legacyPayments, ...existingPayments, { paidAt, amount: amount / 100, documentAmount: documentAmount / 100, currency: String(current.data.currency || "PEN"), method, reference, kind: "Abono", cashRecordId: cashRecord.id }];
  return persist(def, current.data, current.status, current);
}

function recordPurchaseCashExpense(source: ModuleRecord, amount: number, method: string, reference: string, paidAt: string) {
  const cashDef = MODULES.find(item => item.key === "cash");
  if (!cashDef) throw new AppError("No se encontró la definición de Caja Chica.", 500);
  const sourceType = source.data.documentType === "Nota de Débito" ? "nota de débito" : "compra";
  const data: ModuleRecord["data"] = {
    date: limaDate(paidAt), kind: "Egreso", amount, currency: "PEN",
    reason: `Pago a ${String(source.data.supplierName || "proveedor")} · ${sourceType} ${String(source.data.number || `#${source.id}`)}`,
    method, reference, sourceModule: "purchases", sourceRecordId: source.id, branchId: String(source.data.branchId || "main"),
  };
  prepareCash(data);
  return persist(cashDef, data, "active");
}

function recordCashIncome(sourceModule: "bookings" | "workshop", source: ModuleRecord, amount: number, method: string, reference: string, paidAt: string) {
  const cashDef = MODULES.find(item => item.key === "cash");
  if (!cashDef) throw new AppError("No se encontró la definición de Caja Chica.", 500);
  const sourceLabel = sourceModule === "bookings"
    ? `estadía #${source.id}`
    : `orden ${String(source.data.number || `OS-${String(source.id).padStart(6, "0")}`)}`;
  const data: ModuleRecord["data"] = {
    date: limaDate(paidAt), kind: "Ingreso", amount, currency: readState().settings.currency,
    reason: `Abono de ${sourceLabel}`, method, reference,
    sourceModule, sourceRecordId: source.id, branchId: String(source.data.branchId || "main"),
    warehouseId: resolveWarehouseId(source.data.warehouseId, String(source.data.branchId || "main")),
  };
  prepareCash(data);
  return persist(cashDef, data, "active");
}

function collectWorkshopPayment(current: ModuleRecord, input: Record<string, unknown>, def: ModuleDef) {
  if (def.key !== "workshop" || ["delivered", "cancelled", "archived"].includes(current.status)) throw new AppError("Esta orden ya no admite abonos.", 409);
  if (Number(current.data.warrantyClaimFor || 0) > 0) throw new AppError("La revisión de garantía no admite abonos.", 409);
  const amount = cents(input.amount, "Abono");
  const paid = cents(current.data.paid, "Pagado");
  const total = cents(current.data.total, "Total");
  if (amount <= 0 || paid + amount > total) throw new AppError("El abono debe ser positivo y no superar el saldo de la orden.");
  const paymentData = object(input.data);
  const method = choice(paymentData.method, ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de pago");
  const reference = text(paymentData.reference, "Referencia", false, 200);
  const history = Array.isArray(current.data.payments)
    ? current.data.payments.filter((item): item is Record<string, JsonValue> => typeof item === "object" && item !== null && !Array.isArray(item))
    : [];
  current.data.paid = (paid + amount) / 100;
  const paidAt = timestamp();
  const cashRecord = recordCashIncome("workshop", current, amount / 100, method, reference, paidAt);
  current.data.payments = [...history, { amount: amount / 100, method, reference, date: paidAt, cashRecordId: cashRecord.id }];
  recordWorkshopSessionAction(current.data, input, "Registró un abono");
  return persist(def, current.data, current.status, current);
}

function collectBookingPayment(current: ModuleRecord, input: Record<string, unknown>, def: ModuleDef) {
  if (def.key !== "bookings" || ["finished", "cancelled", "archived"].includes(current.status)) throw new AppError("Esta estadía ya no admite abonos.", 409);
  const amount = cents(input.amount, "Abono");
  const paid = cents(current.data.paid, "Pagado");
  const total = cents(current.data.total, "Total");
  if (amount <= 0 || paid + amount > total) throw new AppError("El abono debe ser positivo y no superar el saldo de la estadía.");
  const paymentData = object(input.data);
  const method = choice(paymentData.method, ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de pago");
  const reference = text(paymentData.reference, "Referencia", false, 200);
  const history = Array.isArray(current.data.payments)
    ? current.data.payments.filter((item): item is Record<string, JsonValue> => typeof item === "object" && item !== null && !Array.isArray(item))
    : [];
  current.data.paid = (paid + amount) / 100;
  const paidAt = timestamp();
  const receipt = hotelPaymentReceipt(current, paymentData.receiptType, String(current.data.branchId || "main"), amount / 100, paidAt);
  const cashRecord = recordCashIncome("bookings", current, amount / 100, method, reference, paidAt);
  current.data.payments = [...history, { amount: amount / 100, method, reference, date: paidAt, cashRecordId: cashRecord.id, kind: "Abono", ...receipt }];
  return persist(def, current.data, current.status, current);
}

function addLateCheckoutCharge(current: ModuleRecord, input: Record<string, unknown>, def: ModuleDef, branchId: string) {
  if (def.key !== "bookings" || current.status !== "occupied") throw new AppError("El cargo por salida tardía solo se agrega a una estadía ocupada.", 409);
  const settings = hotelSettingsForBranch(branchId), serviceId = Number(settings?.data.lateCheckoutProductId || 0);
  if (!Number.isSafeInteger(serviceId) || serviceId <= 0) throw new AppError("Configura primero el servicio de salida tardía en Configuración del hotel.", 409);
  const checkOut = String(current.data.checkOut || ""), today = limaDate();
  const cutoffMinutes = timeMinutes(String(settings?.data.checkOutTime || "12:00")) + Number(settings?.data.overdueGraceMinutes ?? 60);
  const overdue = checkOut < today || checkOut === today && timeMinutes(limaTime()) >= cutoffMinutes;
  if (!overdue) throw new AppError("La estadía todavía no superó la tolerancia de salida.", 409);
  const chargedDates = Array.isArray(current.data.lateCheckoutChargeDates) ? current.data.lateCheckoutChargeDates.filter((value): value is string => typeof value === "string") : [];
  if (chargedDates.includes(today)) throw new AppError("Ya agregaste el cargo por salida tardía de hoy.", 409);
  const product = entity<Product>("products", serviceId, "Servicio");
  if (!product.active || product.system || product.exchangeProduct || product.unit.trim().toLowerCase() !== "servicio") throw new AppError("El servicio de salida tardía ya no está disponible. Revisa la configuración del hotel.", 409);
    if (!productSupportsDirectSale(product.taxType)) throw new AppError(`${product.name}: la afectación tributaria no está disponible para cargos del hotel. Elige un servicio con cálculo local admitido.`, 409);
  const extras = Array.isArray(current.data.extraServices) ? current.data.extraServices.map(value => object(value)) : [];
  const existing = extras.find(line => Number(line.productId) === product.id);
  const previousUsdService = extras.find(line => line.catalogPriceCurrency === "USD");
  const exchangeRate = Number(current.data.priceExchangeRate || previousUsdService?.catalogPriceExchangeRate || settings?.data.exchangeRate || 0);
  const catalogPriceCurrency = existing?.catalogPriceCurrency === "USD" || existing?.catalogPriceCurrency === "PEN" ? existing.catalogPriceCurrency : existing ? "PEN" : product.priceCurrency || "PEN";
  if (catalogPriceCurrency === "USD" && exchangeRate <= 0) throw new AppError("Configura el tipo de cambio PEN/USD en Hotel antes de añadir el servicio de salida tardía.", 409);
  const catalogPriceExchangeRate = catalogPriceCurrency === "USD" ? Number(existing?.catalogPriceExchangeRate || exchangeRate) : 1;
  const catalogPriceAmount = typeof existing?.catalogPriceAmount === "number" ? existing.catalogPriceAmount : typeof existing?.price === "number" ? existing.price : product.price;
  const unitPrice = cents(typeof existing?.price === "number" ? existing.price : convertCurrencyAmount(catalogPriceAmount, catalogPriceCurrency, "PEN", catalogPriceExchangeRate), "Precio del servicio") / 100;
  const nextQuantity = existing ? quantity(existing.quantity, "Cantidad del servicio", 0.001) + 1 : 1;
  const icbperApplies = typeof existing?.icbperApplies === "boolean" ? existing.icbperApplies : !existing && product.icbper === true;
  if (icbperApplies && !Number.isInteger(nextQuantity)) throw new AppError(`${product.name}: el cargo ICBPER requiere cantidades enteras de bolsas.`, 409);
  const icbperUnits = icbperApplies ? nextQuantity : 0;
  const icbperAmount = rounded(icbperUnits * ICBPER_UNIT_RATE_PEN);
  if (existing) {
    existing.catalogPriceCurrency = existing.catalogPriceCurrency === "USD" ? "USD" : "PEN";
    existing.catalogPriceAmount = catalogPriceAmount;
    if (catalogPriceCurrency === "USD") existing.catalogPriceExchangeRate = catalogPriceExchangeRate;
    existing.quantity = nextQuantity;
    existing.icbperApplies = icbperApplies;
    if (icbperApplies) { existing.icbperUnits = icbperUnits; existing.icbperRate = ICBPER_UNIT_RATE_PEN; existing.icbperAmount = icbperAmount; }
  } else extras.push({ productId: product.id, code: product.code, name: product.name, unit: product.unit, quantity: nextQuantity, price: unitPrice, catalogPriceCurrency, catalogPriceAmount, ...(catalogPriceCurrency === "USD" ? { catalogPriceExchangeRate } : {}), icbperApplies, ...(icbperApplies ? { icbperUnits, icbperRate: ICBPER_UNIT_RATE_PEN, icbperAmount } : {}) });
  const accommodation = cents(current.data.accommodationTotal ?? Number(current.data.rate || 0), "Hospedaje");
  const extrasTotal = extras.reduce((sum, line) => sum + Math.round(quantity(line.quantity, "Cantidad del servicio", 0.001) * cents(line.price, "Precio del servicio")) + cents(line.icbperAmount ?? 0, "ICBPER del servicio"), 0);
  const total = accommodation + extrasTotal;
  if (!Number.isSafeInteger(total) || total > 100_000_000) throw new AppError("El cargo excede el límite de la cuenta de estadía.", 409);
  const now = timestamp(), actorId = Number(input.actorId || 0), actorName = text(input.actorName || "Recepción", "Responsable", true, 150);
  const history = Array.isArray(current.data.lateCheckoutChargeHistory) ? current.data.lateCheckoutChargeHistory.filter((value): value is JsonValue => value !== null && typeof value === "object" && !Array.isArray(value)) : [];
  current.data.extraServices = extras as unknown as JsonValue;
  current.data.total = total / 100;
  if (extras.some(line => line.catalogPriceCurrency === "USD")) current.data.priceExchangeRate = exchangeRate;
  else delete current.data.priceExchangeRate;
  current.data.lateCheckoutChargeDates = [...chargedDates, today];
  current.data.lateCheckoutChargeHistory = [...history, { date: today, productId: product.id, productName: product.name, amount: unitPrice, icbperAmount, addedAt: now, actorId, actorName }];
  return persist(def, current.data, current.status, current);
}

function checkout(current: ModuleRecord, def: ModuleDef, input: Record<string, unknown>): Pick<ActionResult, "record" | "sale"> {
  if (current.module !== "orders" || current.status === "paid" || current.data.saleId) throw new AppError("Este pedido no admite otro cobro.", 409);
  const restaurantSettings = restaurantSettingsForBranch(current.data.branchId || "main");
  if (restaurantSettings?.data.payment !== "Al pedir" && current.status !== "delivered") throw new AppError("Entrega el pedido antes de cobrarlo.", 409);
  const paymentMethod = choice<PaymentMethod>(restaurantSettings?.data.paymentMethod ?? "Efectivo", ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"], "Medio de cobro");
  if (!Array.isArray(current.data.items) || !current.data.items.length) throw new AppError("El pedido no tiene productos.");
  const sale = createSale({
    type: "77", clientId: null, clientName: current.data.clientName, clientDocument: "", clientAddress: String(current.data.deliveryAddress || ""),
    items: restaurantSaleItems(current), discountPercent: 0, paymentMethod, paid: current.data.total,
    ...restaurantSaleCurrency(current),
    notes: restaurantSaleNotes(current), dueDate: "", branchId: String(current.data.branchId || "main"), warehouseId: String(current.data.warehouseId || input.warehouseId || ""),
  }, current.data.branchId || "main", true, true, saleAttribution(input), restaurantTaxRate(restaurantSettings, current.data.restaurantTaxRate), true, true, true, 0, saleAuditActor(input));
  current.data.saleId = sale.id;
  const saved = persist(def, current.data, "delivered", current);
  return { sale, record: saved };
}

function archive(def: ModuleDef, current: ModuleRecord, rawActor?: unknown) {
  if (current.status === "archived") throw new AppError("El registro ya está archivado.");
  if (["credit-notes", "debit-notes"].includes(def.key)) throw new AppError("Las notas de ajuste emitidas son inmutables.", 409);
  if (def.key === "cash") throw new AppError("Los movimientos de caja no se archivan; registra un movimiento compensatorio.", 409);
  if (def.key === "exchange") throw new AppError("Las operaciones de divisas no se archivan; registra la operación inversa para corregirla.", 409);
  if (def.key === "warehouses") {
    if (current.data.isDefault === true) throw new AppError("El almacén principal de la sucursal no se puede archivar.", 409);
    const warehouseId = String(current.id), branchId = String(current.data.branchId || "main");
    const hasStock = db().prepare("SELECT data FROM products").all().some(row => {
      try { const product = JSON.parse(String((row as Record<string, unknown>).data)) as Product; const stock = product.branchInventory?.[branchId]?.warehouses?.[warehouseId]; return !!stock && (stock.stock > 0 || stock.batches.some(batch => batch.stock > 0)); }
      catch { return false; }
    });
    const hasHistory = db().prepare("SELECT 1 FROM movements WHERE json_extract(data,'$.warehouseId')=? LIMIT 1").get(warehouseId)
      || db().prepare("SELECT 1 FROM sales WHERE json_extract(data,'$.warehouseId')=? LIMIT 1").get(warehouseId)
      || db().prepare("SELECT 1 FROM users,json_each(users.warehouse_ids) WHERE json_each.value=? LIMIT 1").get(warehouseId)
      || readModuleRecords().some(item => item.id !== current.id && String(item.data.branchId || "main") === branchId && String(item.data.warehouseId || "") === warehouseId);
    if (hasStock || hasHistory) throw new AppError("El almacén tiene existencias o historial. Traslada el stock y conserva los registros.", 409);
  }
  if (def.key === "branches") {
    const branchId = String(current.id);
    const branchState = readState(branchId);
    const hasStock = db().prepare("SELECT data FROM products").all().some(row => {
      try {
        const product = JSON.parse(String((row as Record<string, unknown>).data)) as Product;
        const inventory = product.branchInventory?.[branchId];
        return inventory?.warehouses ? Object.values(inventory.warehouses).some(warehouse => warehouse.stock > 0) : (inventory?.stock ?? (branchId === "main" ? product.stock : 0)) > 0;
      } catch { return false; }
    });
    const hasExchangeMapping = Boolean(branchState.settings.exchangeProductsByBranch?.[branchId]);
    const branchRecords = readModuleRecords().filter(item => String(item.data.branchId || "main") === branchId);
    const customWarehouses = branchRecords.filter(item => item.module === "warehouses" && item.data.isDefault !== true && item.status !== "archived");
    const hasHistory = branchRecords.some(item => item.id !== current.id && item.module !== "warehouses") || customWarehouses.length > 0
      || db().prepare("SELECT 1 FROM movements WHERE json_extract(data,'$.branchId')=? LIMIT 1").get(branchId)
      || db().prepare("SELECT 1 FROM sales WHERE json_extract(data,'$.branchId')=? LIMIT 1").get(branchId)
      || db().prepare("SELECT 1 FROM users WHERE branch_id=? LIMIT 1").get(branchId);
    if (hasExchangeMapping) throw new AppError("No se puede archivar la sucursal mientras tenga productos vinculados a POS Divisas.", 409);
    if (hasStock || hasHistory) throw new AppError("Transfiere o cierra el inventario y conserva sus registros antes de archivar esta sucursal.", 409);
    const warehouseDef = MODULES.find(item => item.key === "warehouses")!;
    for (const warehouse of branchRecords.filter(item => item.module === "warehouses" && item.status !== "archived")) persist(warehouseDef, { ...warehouse.data, archivedAt: timestamp(), archivedFromStatus: warehouse.status, archivedWithBranch: current.id }, "archived", warehouse);
  }
  if (def.key === "purchases" && current.status !== "draft") throw new AppError("Solo se pueden archivar compras en borrador.", 409);
  if (def.key === "room-types" && readModuleRecords().some(item => item.module === "rooms" && item.status !== "archived" && String(item.data.branchId || "main") === String(current.data.branchId || "main") && Number(item.data.roomTypeId) === current.id)) throw new AppError("Cambia primero el tipo asignado a las habitaciones activas de esta sucursal.", 409);
  if (["bookings", "orders", "workshop"].includes(def.key) && activeStatuses.has(current.status)) throw new AppError("Cierra el proceso activo antes de archivarlo.", 409);
  if (def.key === "tables" && readModuleRecords().some(item => item.module === "orders" && Number(item.data.tableId) === current.id && activeStatuses.has(item.status))) throw new AppError("La mesa tiene pedidos abiertos; ciérralos antes de archivarla.", 409);
  if (def.key === "guides" && current.status !== "draft") throw new AppError("Solo se pueden archivar borradores de guías.", 409);
  if (def.key === "orders" && !current.data.saleId) throw new AppError("Cobra el pedido o completa su entrega antes de archivarlo.", 409);
  if (def.key === "rooms" && readModuleRecords().some(item => item.module === "bookings" && String(item.data.branchId || "main") === String(current.data.branchId || "main") && Number(item.data.roomId) === current.id && holdsHotelRoom(item))) throw new AppError("La habitación tiene una estadía o reserva activa.", 409);
  if (def.key === "equipment" && readModuleRecords().some(item => item.module === "workshop" && String(item.data.branchId || "main") === String(current.data.branchId || "main") && Number(item.data.equipmentId) === current.id && activeStatuses.has(item.status))) throw new AppError("El equipo tiene una orden de trabajo abierta.", 409);
  current.data.archivedAt = timestamp();
  current.data.archivedFromStatus = current.status;
  if (def.key === "daily-sales-plan") {
    const actorInput = rawActor && typeof rawActor === "object" && !Array.isArray(rawActor) ? rawActor as Record<string, unknown> : {};
    const actor = dailySalesPlanActor(actorInput);
    current.data.archivedById = actor.actorId;
    current.data.archivedByName = actor.actorName;
    appendDailySalesPlanAudit(current.data, actor, "Archivó borrador", current.data.dailySalesAudit);
  }
  if (def.key === "workshop") recordWorkshopSessionAction(current.data, rawActor, "Archivó la orden");
  return persist(def, current.data, "archived", current);
}

function cancelProcess(def: ModuleDef, input: Record<string, unknown>, branchId: string, warehouseId: string) {
  if (!["orders", "bookings", "workshop"].includes(def.key)) throw new AppError("La anulación coordinada no está disponible para este módulo.", 409);
  const current = record(def.key, id(input.id), branchId);
  if (["cancelled", "archived"].includes(current.status)) throw new AppError("Este proceso ya está anulado o archivado.", 409);
  const reason = text(input.reason, "Motivo de anulación", def.key === "workshop", 300);
  let saleId = 0;
  if (def.key === "orders") {
    if (!["waiting", "preparing", "ready", "in-transit", "delivered"].includes(current.status)) throw new AppError("Solo se pueden anular pedidos en curso o entregados.", 409);
    saleId = Number(current.data.saleId || 0);
    if (current.data.saleId !== undefined && current.data.saleId !== null && current.data.saleId !== "") {
      const saleIds = [...new Set([saleId, ...(Array.isArray(current.data.deliverySupplementSaleIds) ? current.data.deliverySupplementSaleIds.map(value => Number(value)).filter(value => Number.isSafeInteger(value) && value > 0) : [])])];
      for (const linkedSaleId of saleIds) cancelSale(linkedSaleId, branchId, warehouseId, { module: "orders", id: current.id }, saleAuditActor(input));
      current.data.cancelledSaleIds = saleIds;
    }
  } else if (def.key === "bookings") {
    if (current.status !== "finished" || !current.data.documentSaleId) throw new AppError("Solo se puede anular desde aquí una estadía cerrada que tenga comprobante local.", 409);
    saleId = id(current.data.documentSaleId);
    cancelSale(saleId, branchId, current.data.warehouseId || warehouseId, { module: "bookings", id: current.id }, saleAuditActor(input));
  } else {
    const warrantyClaim = Number(current.data.warrantyClaimFor || 0) > 0;
    if (current.status !== "delivered" || (!warrantyClaim && !current.data.documentSaleId)) throw new AppError("Solo se puede anular desde aquí una orden entregada con comprobante local o una revisión de garantía.", 409);
    if (!warrantyClaim) {
      saleId = id(current.data.documentSaleId);
      const data = input.data === undefined ? {} : object(input.data);
      const returnedParts = restoreWorkshopParts(current, data.returnedParts, branchId, String(current.data.warehouseId || warehouseId), data.confirmHistoricalConsumption);
      if (returnedParts.length) {
        current.data.returnedInventoryParts = returnedParts;
        current.data.returnedInventoryPartsAt = timestamp();
      }
      cancelSale(saleId, branchId, current.data.warehouseId || warehouseId, { module: "workshop", id: current.id }, saleAuditActor(input));
    }
  }
  current.data.cancelledAt = timestamp();
  current.data.cancellationReason = reason || (def.key === "orders" ? "Anulación coordinada desde Pedidos" : "Anulación coordinada desde Historial de estadías");
  if (def.key === "orders") recordRestaurantAction(current.data, input.restaurantActor, "Anuló el pedido");
  if (def.key === "workshop") recordWorkshopSessionAction(current.data, input, "Anuló la orden");
  if (saleId) current.data.cancelledSaleId = saleId;
  return persist(def, current.data, "cancelled", current);
}

function cancelBookingWithAdvance(def: ModuleDef, input: Record<string, unknown>, branchId: string) {
  if (def.key !== "bookings") throw new AppError("Esta operación solo admite reservas del hotel.", 400);
  const current = record("bookings", id(input.id), branchId);
  if (current.status !== "reserved") throw new AppError("Solo se puede cancelar una reserva pendiente con adelanto.", 409);
  if (Number(current.data.paid || 0) <= 0) throw new AppError("Esta operación requiere una reserva con adelanto.", 409);
  const reason = text(input.reason, "Motivo de anulación", true, 300);
  current.data.cancelledAt = timestamp();
  current.data.cancellationReason = reason;
  current.data.cancellationActorId = Number(input.actorId || 0);
  current.data.cancellationActorName = String(input.actorName || "Usuario local").slice(0, 120);
  current.data.advanceCancellationHandling = "retained-pending-policy";
  return { record: persist(def, current.data, "cancelled", current) };
}

function convertWorkshopAppointment(def: ModuleDef, input: Record<string, unknown>, branchId: string, warehouseId: string) {
  if (def.key !== "workshop-appointments") throw new AppError("Esta operación solo admite citas del taller.", 400);
  const appointment = record(def.key, id(input.id), branchId);
  if (appointment.status !== "arrived") throw new AppError("Marca la llegada del cliente antes de convertir la cita en orden.", 409);
  if (Number(appointment.data.workshopOrderId || 0) > 0 || readModuleRecords().some(item => item.module === "workshop" && Number(item.data.sourceAppointmentId || 0) === appointment.id && item.status !== "archived")) throw new AppError("Esta cita ya tiene una orden de taller.", 409);
  const equipmentId = Number(appointment.data.equipmentId || 0);
  if (!equipmentId) throw new AppError("Registra el equipo del cliente antes de convertir la cita en orden.", 409);
  const workshopDef = MODULES.find(item => item.key === "workshop");
  if (!workshopDef) throw new AppError("El módulo Taller no está disponible.", 500);
  const order = save(workshopDef, {
    branchId,
    warehouseId,
    internalWorkshopOrigin: "appointment",
    actorId: input.actorId,
    actorName: input.actorName,
    data: {
      equipmentId,
      clientName: appointment.data.clientName,
      technician: appointment.data.technician || "",
      promisedAt: appointment.data.date,
      problem: appointment.data.problem,
      diagnosis: "",
      laborCost: 0,
      partsCost: 0,
      paid: 0,
      notes: `Creada desde la cita #${appointment.id} · ${String(appointment.data.date)} ${String(appointment.data.time)}${appointment.data.phone ? ` · ${String(appointment.data.phone)}` : ""}`,
      sourceAppointmentId: appointment.id,
      appointmentPhone: appointment.data.phone || "",
      clientPhone: appointment.data.phone || undefined,
    },
  });
  appointment.data.workshopOrderId = order.id;
  appointment.data.workshopWarehouseId = warehouseId;
  appointment.data.convertedAt = timestamp();
  return { record: persist(def, appointment.data, "converted", appointment) };
}

function convertProspectToClient(def: ModuleDef, input: Record<string, unknown>, branchId: string) {
  if (def.key !== "crm") throw new AppError("Esta operación solo admite prospectos del CRM.", 400);
  const current = record("crm", id(input.id), branchId);
  if (current.status !== "won") throw new AppError("Marca el prospecto como Ganado antes de crear el cliente.", 409);
  if (Number(current.data.convertedClientId || 0) > 0) throw new AppError("Este prospecto ya está vinculado a un cliente.", 409);
  const clientId = saveClient({
    documentType: "Sin documento",
    document: "",
    name: current.data.name,
    email: current.data.email,
    phone: current.data.phone,
    address: "",
    district: "",
    notes: current.data.notes,
  });
  current.data.convertedClientId = clientId;
  current.data.convertedAt = timestamp();
  current.data.convertedBy = text(input.actorName, "Responsable", false, 250);
  return { record: persist(def, current.data, current.status, current) };
}

function openWorkshopWarrantyClaim(input: Record<string, unknown>, branchId: string, warehouseId: string) {
  if (input.module !== "workshop") throw new AppError("La revisión de garantía solo está disponible en el Taller.", 400);
  const original = record("workshop", id(input.id), branchId);
  if (original.status !== "delivered" || original.data.cancelledAt) throw new AppError("La orden original debe estar entregada y vigente.", 409);
  const payload = object(input.data), lineId = text(payload.warrantyLineId, "Servicio cubierto", true, 80);
  let selectedLine: Record<string, unknown> | undefined;
  let serviceName = "Garantía general", coverageUntil = typeof original.data.warrantyUntil === "string" ? original.data.warrantyUntil : "";
  const rawLines = Array.isArray(original.data.warrantyLines) ? original.data.warrantyLines : [];
  if (rawLines.length > 0) {
    const line = rawLines.map(object).find(item => item.id === lineId);
    if (!line || typeof line.description !== "string" || typeof line.warrantyUntil !== "string") throw new AppError("El servicio seleccionado no tiene cobertura por fecha guardada.", 409);
    selectedLine = line;
    serviceName = text(line.description, "Servicio cubierto", true, 250);
    coverageUntil = line.warrantyUntil;
  } else if (lineId !== "general") {
    throw new AppError("Selecciona la cobertura general guardada en la orden.", 409);
  }
  if (!coverageUntil || coverageUntil < limaDate()) throw new AppError("La cobertura seleccionada venció; no se puede abrir una revisión de garantía.", 409);
  const currentKilometers = typeof selectedLine?.kilometerLimit === "number" ? number(payload.kilometers, "Kilometraje actual", number(selectedLine.warrantyStartKilometers, "Kilometraje de entrega", 0, 10_000_000), 10_000_000) : undefined;
  const currentHourMeter = typeof selectedLine?.hourMeterLimit === "number" ? number(payload.hourMeter, "Horómetro actual", number(selectedLine.warrantyStartHourMeter, "Horómetro de entrega", 0, 10_000_000), 10_000_000) : undefined;
  if (selectedLine && typeof selectedLine.kilometerLimit === "number" && currentKilometers !== undefined && currentKilometers - Number(selectedLine.warrantyStartKilometers) > selectedLine.kilometerLimit) throw new AppError("La cobertura por kilómetros ya venció.", 409);
  if (selectedLine && typeof selectedLine.hourMeterLimit === "number" && currentHourMeter !== undefined && currentHourMeter - Number(selectedLine.warrantyStartHourMeter) > selectedLine.hourMeterLimit) throw new AppError("La cobertura por horas ya venció.", 409);
  const problem = text(payload.problem, "Falla informada", true, 2000);
  const def = MODULES.find(item => item.key === "workshop");
  if (!def) throw new AppError("El módulo Taller no está disponible.", 500);
  const originalNumber = text(original.data.number || `OS-${String(original.id).padStart(6, "0")}`, "Orden original", true, 40);
  const created = save(def, {
    branchId,
    warehouseId: original.data.warehouseId || warehouseId,
    internalWorkshopOrigin: "warrantyClaim",
    actorId: input.actorId,
    actorName: input.actorName,
    data: {
      equipmentId: original.data.equipmentId,
      clientName: original.data.clientName,
      clientPhone: original.data.clientPhone || "",
      technician: "",
      promisedAt: limaDate(),
      problem: `Revisión de garantía · ${serviceName}: ${problem}`,
      diagnosis: "",
      laborCost: 0,
      partsCost: 0,
      inventoryParts: [],
      ...(currentKilometers !== undefined ? { kilometers: currentKilometers } : {}),
      ...(currentHourMeter !== undefined ? { hourMeter: currentHourMeter } : {}),
      paid: 0,
      warrantyClaimFor: original.id,
      notes: `Solicitud vinculada a la orden ${originalNumber}. La aceptación o rechazo del reclamo queda pendiente de evaluación.`,
    },
  });
  created.data.warrantyClaimFor = original.id;
  created.data.warrantyClaimLineId = lineId;
  created.data.warrantyClaimServiceName = serviceName;
  created.data.warrantyClaimCoverageUntil = coverageUntil;
  created.data.warrantyClaimOpenedAt = timestamp();
  return { record: persist(def, created.data, created.status, created) };
}

function resolveWorkshopWarrantyClaim(input: Record<string, unknown>, branchId: string) {
  if (input.module !== "workshop") throw new AppError("El reclamo solo se puede resolver en el Taller.", 400);
  const current = record("workshop", id(input.id), branchId);
  const originalId = Number(current.data.warrantyClaimFor || 0);
  if (!originalId) throw new AppError("La orden seleccionada no es una revisión de garantía.", 409);
  if (["delivered", "cancelled", "archived"].includes(current.status)) throw new AppError("La revisión debe estar abierta para registrar su resolución.", 409);
  if (current.data.warrantyClaimResolution === "accepted" || current.data.warrantyClaimResolution === "rejected") throw new AppError("Este reclamo ya tiene una resolución registrada.", 409);

  const original = record("workshop", originalId, branchId);
  const originalWasDelivered = original.status === "delivered" || original.status === "archived" && original.data.archivedFromStatus === "delivered";
  if (!originalWasDelivered || original.data.cancelledAt) throw new AppError("La orden original debe conservar su entrega y comprobante vigentes.", 409);
  const lineId = text(current.data.warrantyClaimLineId, "Servicio cubierto", true, 80);
  const coverageUntil = text(current.data.warrantyClaimCoverageUntil, "Vigencia de garantía", true, 10);
  if (lineId !== "general") {
    const lines = Array.isArray(original.data.warrantyLines) ? original.data.warrantyLines.map(object) : [];
    const coverage = lines.find(line => line.id === lineId);
    if (!coverage || coverage.warrantyUntil !== coverageUntil) throw new AppError("La cobertura ya no coincide con la orden original.", 409);
  }

  const payload = object(input.data);
  const outcome = choice(payload.outcome, ["accepted", "rejected"], "Resolución");
  const note = text(payload.note, "Fundamento de la resolución", true, 2000).trim();
  if (!note) throw new AppError("Registra el fundamento de la resolución.");
  const workshopActor = input.workshopActor && typeof input.workshopActor === "object" && !Array.isArray(input.workshopActor)
    ? input.workshopActor as Record<string, unknown>
    : undefined;
  const actorId = workshopActor ? id(workshopActor.id) : id(input.actorId);
  const actorName = workshopActor ? text(workshopActor.name, "Técnico", true, 150) : text(input.actorName, "Responsable", true, 150);
  const outcomeLabel = outcome === "accepted" ? "aceptado" : "rechazado";
  current.data.warrantyClaimResolution = outcome;
  current.data.warrantyClaimResolutionNote = note;
  current.data.warrantyClaimResolvedAt = timestamp();
  current.data.warrantyClaimResolvedBy = actorName;
  current.data.warrantyClaimResolvedById = actorId;
  if (workshopActor) recordWorkshopAction(current.data, workshopActor, `Reclamo de garantía ${outcomeLabel}`);
  else recordWorkshopSessionAction(current.data, input, `Reclamo de garantía ${outcomeLabel}`);
  return { record: persist(MODULES.find(item => item.key === "workshop")!, current.data, current.status, current) };
}

function manageWorkshopTrackingLink(input: Record<string, unknown>, branchId: string, create: boolean) {
  if (input.module !== "workshop") throw new AppError("El seguimiento solo está disponible en el Taller.", 400);
  const current = record("workshop", id(input.id), branchId);
  if (["cancelled", "archived"].includes(current.status)) throw new AppError("Restaura la orden activa antes de administrar su enlace de seguimiento.", 409);
  if (create) {
    const token = randomBytes(32).toString("base64url");
    current.data.workshopTrackingTokenHash = createHash("sha256").update(token).digest("hex");
    current.data.workshopTrackingCreatedAt = timestamp();
    delete current.data.workshopTrackingRevokedAt;
    return { record: persist(MODULES.find(item => item.key === "workshop")!, current.data, current.status, current), trackingToken: token };
  }
  if (typeof current.data.workshopTrackingTokenHash !== "string") throw new AppError("La orden no tiene un enlace activo de seguimiento.", 409);
  delete current.data.workshopTrackingTokenHash;
  current.data.workshopTrackingRevokedAt = timestamp();
  return { record: persist(MODULES.find(item => item.key === "workshop")!, current.data, current.status, current) };
}

function cashShiftSummary(shift: ModuleRecord) {
  const movements = readModuleRecords().filter(item => item.module === "cash" && item.data.recordType !== "shift" && Number(item.data.cashShiftId) === shift.id && item.status === "active");
  const amount = (item: ModuleRecord) => Math.round(Number(item.data.amount || 0) * 100);
  const incomeTotal = movements.filter(item => item.data.kind === "Ingreso").reduce((sum, item) => sum + amount(item), 0);
  const expenseTotal = movements.filter(item => item.data.kind === "Egreso").reduce((sum, item) => sum + amount(item), 0);
  const cashIncome = movements.filter(item => item.data.currency === "PEN" && item.data.method === "Efectivo" && item.data.kind === "Ingreso").reduce((sum, item) => sum + amount(item), 0);
  const cashExpense = movements.filter(item => item.data.currency === "PEN" && item.data.method === "Efectivo" && item.data.kind === "Egreso").reduce((sum, item) => sum + amount(item), 0);
  const expectedAmount = Math.round(Number(shift.data.initialAmount || 0) * 100) + cashIncome - cashExpense;
  return { movementCount: movements.length, incomeTotal: incomeTotal / 100, expenseTotal: expenseTotal / 100, cashIncome: cashIncome / 100, cashExpense: cashExpense / 100, expectedAmount: expectedAmount / 100 };
}

function executeCashShift(def: ModuleDef, operation: "openShift" | "closeShift", input: Record<string, unknown>, branchId: string, warehouseId: string): Pick<ActionResult, "record"> {
  if (def.key !== "cash") throw new AppError("Esta operación solo está disponible en Caja Chica.", 400);
  const actorId = typeof input.actorId === "number" && Number.isSafeInteger(input.actorId) && input.actorId > 0 ? input.actorId : null;
  if (!actorId) throw new AppError("No se pudo validar al usuario de la sesión.", 401);
  const actorName = text(input.actorName, "Responsable", true, 150);
  if (operation === "openShift") {
    if (!readState(branchId, warehouseId).settings.cashShiftEnabled) throw new AppError("Activa apertura y cierre por turno en la configuración de empresa.", 409);
    const existing = readModuleRecords().find(item => item.module === "cash" && item.data.recordType === "shift" && item.status === "open" && String(item.data.branchId || "main") === branchId && Number(item.data.cashierId) === actorId);
    if (existing) throw new AppError("Ya tienes un turno abierto en esta sucursal.", 409);
    const amount = cents(object(input.data).initialAmount, "Fondo inicial") / 100;
    const now = timestamp();
    const data: ModuleRecord["data"] = { recordType: "shift", branchId, currency: "PEN", cashierId: actorId, cashierName: actorName, openedAt: now, initialAmount: amount };
    return { record: persist(def, data, "open") };
  }
  const current = record("cash", id(input.id), branchId);
  if (current.data.recordType !== "shift") throw new AppError("Turno de caja no encontrado.", 404);
  if (current.status !== "open") throw new AppError("Este turno ya está cerrado.", 409);
  if (Number(current.data.cashierId) !== actorId && input.actorRole !== "admin") throw new AppError("Solo la persona que abrió el turno puede cerrarlo.", 403);
  const countedAmount = cents(object(input.data).countedAmount, "Importe contado") / 100;
  const summary = cashShiftSummary(current);
  const now = timestamp();
  current.data.closedAt = now;
  current.data.closingActorId = actorId;
  current.data.closingActorName = actorName;
  current.data.countedAmount = countedAmount;
  current.data.expectedAmount = summary.expectedAmount;
  current.data.difference = Math.round((countedAmount - summary.expectedAmount) * 100) / 100;
  current.data.cashSummary = summary as unknown as JsonValue;
  current.data.closingNote = text(object(input.data).closingNote, "Observación", false, 500);
  return { record: persist(def, current.data, "closed", current) };
}

function createLocalReceiptSummary(def: ModuleDef, input: Record<string, unknown>, branchId: string, warehouseId: string): ModuleRecord {
  const source = object(input.data);
  const selectedDate = text(source.date, "Fecha de boletas", true, 10);
  const today = limaDate();
  const parsedDate = new Date(`${selectedDate}T12:00:00-05:00`);
  const earliest = new Date(`${today}T12:00:00-05:00`);
  earliest.setUTCDate(earliest.getUTCDate() - 6);
  const earliestDate = limaDate(earliest.toISOString());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate) || Number.isNaN(parsedDate.getTime()) || limaDate(parsedDate.toISOString()) !== selectedDate || selectedDate < earliestDate || selectedDate > today) {
    throw new AppError("La fecha debe estar entre hoy y los seis días anteriores.");
  }
  const saleIds = numericSelection(source.saleIds, "Boletas", 99999);
  if (!saleIds.length) throw new AppError("Selecciona al menos una boleta vigente.");
  const selected = new Set(saleIds);
  const sales = readState(branchId, warehouseId).sales.filter(sale => selected.has(sale.id));
  if (sales.length !== saleIds.length || sales.some(sale => sale.type !== "03" || sale.status !== "registered" || limaBusinessDate(sale.date) !== selectedDate || String(sale.branchId || "main") !== branchId)) {
    throw new AppError("La selección contiene boletas anuladas, fuera de fecha o de otra sucursal.", 409);
  }
  const actorId = typeof input.actorId === "number" && Number.isSafeInteger(input.actorId) && input.actorId > 0 ? input.actorId : null;
  if (!actorId) throw new AppError("No se pudo validar al usuario que prepara el borrador.", 401);
  const actorName = text(input.actorName, "Responsable", true, 250);
  const receipts = sales.map(sale => ({ id: sale.id, number: sale.number, date: sale.date, clientName: sale.clientName, total: rounded(saleAmount(sale)), tax: rounded(sale.tax) }));
  const data: ModuleRecord["data"] = {
    branchId, warehouseId, date: selectedDate, saleIds, receipts, documentCount: sales.length,
    total: rounded(sales.reduce((sum, sale) => sum + saleAmount(sale), 0)),
    tax: rounded(sales.reduce((sum, sale) => sum + sale.tax, 0)),
    createdById: actorId, createdByName: actorName,
  };
  return persist(def, data, "draft");
}

export function executeModuleAction(input: Record<string, unknown>): Pick<ActionResult, "record" | "sale" | "trackingToken"> {
  const def = moduleDef(input.module);
  const branchId = resolveBranchId(input.branchId);
  if (def.key === "workshop-appointments" && !workshopAppointmentsEnabled(readModuleRecords(), branchId)) throw new AppError("Las citas del taller están desactivadas en esta sucursal.", 409);
  const warehouseId = resolveWarehouseId(input.warehouseId, branchId);
  if (warehouseScopedModules.has(def.key) && input.id !== undefined) {
    const current = record(def.key, id(input.id), branchId);
    if (resolveWarehouseId(current.data.warehouseId, branchId) !== warehouseId) throw new AppError("Registro no encontrado en este almacén.", 404);
  }
  const operation = choice(input.operation, ["save", "archive", "restore", "transition", "transitionOrderItem", "cancelOrderItem", "cancel", "cancelWithAdvance", "receivePurchase", "payPurchase", "checkout", "addDeliveryItems", "adjustDocument", "collectWorkshopPayment", "collectBookingPayment", "addLateCheckoutCharge", "updatePlanPosition", "openTable", "convertAppointment", "convertProspect", "openWarrantyClaim", "resolveWarrantyClaim", "createWorkshopTrackingLink", "revokeWorkshopTrackingLink", "openShift", "closeShift", "createLocalSummary"], "Operación");
  if (def.key === "summaries") {
    if (operation !== "createLocalSummary") throw new AppError("Los borradores de resúmenes solo admiten creación local.", 400);
    return { record: createLocalReceiptSummary(def, input, branchId, warehouseId) };
  }
  if (def.key === "cash" && !["save", "openShift", "closeShift"].includes(operation)) throw new AppError("Operación no disponible para Caja Chica.", 400);
  if (operation === "openShift" || operation === "closeShift") return executeCashShift(def, operation, input, branchId, warehouseId);
  if (operation === "convertAppointment") return convertWorkshopAppointment(def, input, branchId, warehouseId);
  if (operation === "convertProspect") return convertProspectToClient(def, input, branchId);
  if (operation === "openWarrantyClaim") return openWorkshopWarrantyClaim(input, branchId, warehouseId);
  if (operation === "resolveWarrantyClaim") return resolveWorkshopWarrantyClaim(input, branchId);
  if (operation === "createWorkshopTrackingLink") return manageWorkshopTrackingLink(input, branchId, true);
  if (operation === "revokeWorkshopTrackingLink") return manageWorkshopTrackingLink(input, branchId, false);
  if (operation === "openTable") {
    if (def.key !== "tables") throw new AppError("Esta operación solo admite mesas.", 400);
    const current = record("tables", id(input.id), branchId);
    if (current.status === "blocked" || current.status === "archived") throw new AppError("Esta mesa no está disponible para abrir.", 409);
    recordRestaurantAction(current.data, input.restaurantActor, "Abrió la mesa");
    return { record: persist(def, current.data, current.status, current) };
  }
  if (operation === "updatePlanPosition") {
    if (def.key !== "rooms") throw new AppError("Esta operación solo se aplica a habitaciones.", 400);
    const current = record("rooms", id(input.id), branchId);
    if (current.status === "archived") throw new AppError("Restaura la habitación antes de moverla en el plano.", 409);
    const position = object(input.data);
    current.data.planX = number(position.x, "Posición horizontal", 0, 86);
    current.data.planY = number(position.y, "Posición vertical", 0, 82);
    return { record: persist(def, current.data, current.status, current) };
  }
  if (operation === "save") return { record: save(def, input) };
  if (operation === "addDeliveryItems") return addDeliveryItems(def, input, branchId, warehouseId);
  if (operation === "transitionOrderItem") return { record: transitionOrderItem(def, input, branchId) };
  if (operation === "cancelOrderItem") return { record: cancelOrderItem(def, input, branchId) };
  if (operation === "transition") return { record: transition(def, input) };
  if (operation === "cancelWithAdvance") return cancelBookingWithAdvance(def, input, branchId);
  if (operation === "cancel") return { record: cancelProcess(def, input, branchId, warehouseId) };
  if (operation === "checkout") return checkout(record(def.key, id(input.id), branchId), def, input);
  if (operation === "receivePurchase") return { record: receivePurchase(record(def.key, id(input.id), branchId), def, warehouseId) };
  if (operation === "payPurchase") return { record: payPurchase(record(def.key, id(input.id), branchId), input, def) };
  if (operation === "collectWorkshopPayment") return { record: collectWorkshopPayment(record(def.key, id(input.id), branchId), input, def) };
  if (operation === "collectBookingPayment") return { record: collectBookingPayment(record(def.key, id(input.id), branchId), input, def) };
  if (operation === "addLateCheckoutCharge") return { record: addLateCheckoutCharge(record(def.key, id(input.id), branchId), input, def, branchId) };
  if (operation === "restore" && def.key === "banks") {
    const current = record(def.key, id(input.id));
    if (current.status !== "archived") throw new AppError("Esta cuenta no está archivada.", 409);
    const bank = String(current.data.bank || "").toLocaleLowerCase("es"), currency = String(current.data.currency || "PEN");
    const account = String(current.data.account || "").replace(/[^a-z0-9]/gi, "").toUpperCase();
    if (readModuleRecords().some(item => item.module === "banks" && item.id !== current.id && item.status !== "archived"
      && String(item.data.bank || "").toLocaleLowerCase("es") === bank && String(item.data.currency || "PEN") === currency
      && String(item.data.account || "").replace(/[^a-z0-9]/gi, "").toUpperCase() === account)) throw new AppError("Ya existe otra cuenta activa con ese número, banco y moneda.", 409);
    const prior = typeof current.data.archivedFromStatus === "string" ? current.data.archivedFromStatus : "active";
    const data = { ...current.data };
    delete data.archivedAt; delete data.archivedFromStatus;
    appendBankAccountAudit(data, input, "Restauró la cuenta", ["Estado"]);
    return { record: persist(def, data, prior, current) };
  }
  if (operation === "restore") {
    const current = record(def.key, id(input.id), branchId);
    if (current.status !== "archived") throw new AppError("Este registro no está archivado.", 409);
    if (["credit-notes", "debit-notes"].includes(def.key)) throw new AppError("Las notas de ajuste emitidas son inmutables.", 409);
    const prior = typeof current.data.archivedFromStatus === "string" ? current.data.archivedFromStatus : defaultStatus(def);
    if (def.key === "bookings" && activeStatuses.has(prior) && readModuleRecords().some(item => item.module === "bookings" && item.id !== current.id && String(item.data.branchId || "main") === branchId && activeStatuses.has(item.status) && Number(item.data.roomId) === Number(current.data.roomId) && String(item.data.checkIn) < String(current.data.checkOut) && String(item.data.checkOut) > String(current.data.checkIn))) throw new AppError("Existe otra reserva activa para esas fechas.", 409);
    if (def.key === "room-types" && readModuleRecords().some(item => item.module === "room-types" && item.id !== current.id && item.status !== "archived" && String(item.data.branchId || "main") === String(current.data.branchId || "main") && String(item.data.name || "").toLocaleLowerCase("es") === String(current.data.name || "").toLocaleLowerCase("es"))) throw new AppError("Ya existe ese tipo de habitación activo en la sucursal.", 409);
    if (def.key === "menu" && current.data.kind !== "combo" && readModuleRecords().some(item => item.module === "menu" && item.data.kind !== "combo" && item.id !== current.id && item.status !== "archived" && String(item.data.branchId || "main") === String(current.data.branchId || branchId))) throw new AppError("Archiva la carta de esta sucursal antes de restaurar la carta guardada.", 409);
    if (singletonSettings.has(def.key) && readModuleRecords().some(item => item.module === def.key && item.id !== current.id && item.status !== "archived" && (!branchSingletonSettings.has(def.key) || String(item.data.branchId || "main") === String(current.data.branchId || "main")))) throw new AppError("Ya existe otra configuración activa; deja solo una activa antes de restaurar esta.", 409);
    if (def.key === "print-settings" && readModuleRecords().some(item => item.module === def.key && item.id !== current.id && item.status !== "archived"
      && String(item.data.branchId || "main") === String(current.data.branchId || "main")
      && String(item.data.documentType || "03") === String(current.data.documentType || "03")
      && String(item.data.paper || "A4") === String(current.data.paper || "A4"))) throw new AppError("Ya existe un diseño activo para esta sucursal, comprobante y papel.", 409);
    if (def.key === "branches") {
      const warehouseDef = MODULES.find(item => item.key === "warehouses")!;
      const children = readModuleRecords().filter(item => item.module === "warehouses" && item.status === "archived" && item.data.archivedWithBranch === current.id && String(item.data.branchId) === String(current.id));
      for (const warehouse of children) {
        const warehouseStatus = typeof warehouse.data.archivedFromStatus === "string" ? warehouse.data.archivedFromStatus : "active";
        const data = { ...warehouse.data };
        delete data.archivedAt;
        delete data.archivedFromStatus;
        delete data.archivedWithBranch;
        persist(warehouseDef, data, warehouseStatus, warehouse);
      }
    }
    delete current.data.archivedAt;
    delete current.data.archivedFromStatus;
    if (def.key === "daily-sales-plan") {
      const actor = dailySalesPlanActor(input);
      current.data.restoredById = actor.actorId;
      current.data.restoredByName = actor.actorName;
      appendDailySalesPlanAudit(current.data, actor, "Restauró borrador", current.data.dailySalesAudit);
    }
    if (def.key === "workshop") recordWorkshopSessionAction(current.data, input, "Restauró la orden");
    return { record: persist(def, current.data, prior, current) };
  }
  if (operation === "archive" && def.key === "banks") {
    const current = record(def.key, id(input.id));
    if (current.status === "archived") throw new AppError("La cuenta ya está archivada.", 409);
    const data = { ...current.data, archivedAt: timestamp(), archivedFromStatus: current.status };
    appendBankAccountAudit(data, input, "Dejó de imprimir la cuenta", ["Estado"]);
    return { record: persist(def, data, "archived", current) };
  }
  if (operation === "archive") return { record: archive(def, record(def.key, id(input.id), branchId), input) };
  if (operation === "adjustDocument") {
    if (!["credit-notes", "debit-notes"].includes(def.key)) throw new AppError("Esta operación solo admite notas de crédito o débito.", 409);
    if (input.id !== undefined) throw new AppError("Las notas de ajuste emitidas son inmutables.", 409);
    return { record: saveDocumentAdjustment(def, object(input.data), branchId, warehouseId) };
  }
  throw new AppError("Operación no reconocida.");
}
