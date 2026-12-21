"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BedDouble, Bell, Check, ChefHat, ClipboardList, Clock3, Download, FileSpreadsheet, Home, Package, Paperclip, Plus, Search, Settings, Trash2, Truck, Utensils, Wrench, X } from "lucide-react";
import { convertCurrencyAmount, ICBPER_UNIT_RATE_PEN, money, moneyInCurrency, productSupportsDirectSale, restaurantDishOptionLabel, type Action, type ActionResult, type AppState, type ClientCustomFieldDefinition, type DispatchAction, type JsonValue, type ModuleRecord, type Product } from "@/lib/domain";
import { MODULES, type FieldDef } from "@/lib/module-config";
import { canPerformAction } from "@/lib/access-control";
import { defaultWorkshopColumns, workshopStatusOptions, type WorkshopColumn } from "@/lib/workshop-columns";
import { UbigeoSelector } from "./ubigeo-selector";
import "./specialized.css";

type Props = { moduleKey: string; state: AppState; onAction: DispatchAction; currentUser: import("@/lib/domain").SessionUser; initialTableId?: string; routeQuery?: Record<string, string>; transportistaMode?: boolean };
type PageProps = Omit<Props, "moduleKey" | "currentUser"> & { currentUser?: Props["currentUser"] };
type RecordData = Record<string, JsonValue>;
function linkedModuleRecord(rawId: string | undefined, records: ModuleRecord[]) {
  if (!rawId || !/^\d+$/.test(rawId)) return undefined;
  const id = Number(rawId);
  return Number.isSafeInteger(id) && id > 0 ? records.find(record => record.id === id) : undefined;
}
function saleReceiptHref(saleId: number, state: AppState, fallbackBranchId = state.activeBranchId, fallbackWarehouseId = "") {
  const sale = state.sales.find(item => item.id === saleId);
  const branchId = sale?.branchId || fallbackBranchId;
  const warehouseId = sale?.warehouseId || fallbackWarehouseId;
  return `/sys/reportedocumentos?saleId=${saleId}&branchId=${encodeURIComponent(branchId)}${warehouseId ? `&warehouseId=${encodeURIComponent(warehouseId)}` : ""}`;
}
function cashMovementHref(movementId: number, rawDate: string, branchId: string, warehouseId = "") {
  const date = rawDate.includes("T") ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(rawDate)) : rawDate.slice(0, 10);
  return `/sys/cajachica?movementId=${movementId}${date ? `&date=${encodeURIComponent(date)}` : ""}&branch=${encodeURIComponent(branchId)}&branchId=${encodeURIComponent(branchId)}${warehouseId ? `&warehouseId=${encodeURIComponent(warehouseId)}` : ""}`;
}
type WorkshopWarrantyLine = { id: string; description: string; warrantyDays: number; warrantyUntil?: string; kilometerLimit?: number; hourMeterLimit?: number; warrantyStartKilometers?: number; warrantyStartHourMeter?: number };
type WorkshopWarrantyCoverage = { id: string; description: string; until: string; kilometerLimit?: number; hourMeterLimit?: number; warrantyStartKilometers?: number; warrantyStartHourMeter?: number };
type WorkshopWarrantyClaim = { record: ModuleRecord; coverages: WorkshopWarrantyCoverage[]; lineId: string; problem: string; kilometers: string; hourMeter: string };
type WorkshopWarrantyDecision = { record: ModuleRecord; outcome: "accepted" | "rejected"; note: string };
type WorkshopTrackingLink = { record: ModuleRecord; url: string };
type QuickNote = { id: string; name: string; color: string };
type DishOption = { id: string; name: string; price: number };
type DishOptionGroup = { id: string; name: string; selectionMode: "single" | "multiple" | "remove"; required: boolean; receiptMode: "inline" | "separate"; categoryIds: number[]; productIds: number[]; options: DishOption[] };
type DishOptionSelection = { groupId: string; optionIds: string[] };
type SavedDishOption = { groupId: string; groupName: string; selectionMode?: "single" | "multiple" | "remove"; optionId: string; optionName: string; price: number; receiptMode: "inline" | "separate" };
type SavedOrderLine = { productId: number; quantity: number; price: number; basePrice?: number; icbperApplies?: boolean; icbperUnits?: number; icbperRate?: number; icbperAmount?: number; priceOptionId?: number; priceOptionName?: string; comboName?: string; comboSelections?: string[]; comboId?: number; prepStation?: string; prepStatus?: "waiting" | "preparing" | "ready"; quickNotes?: QuickNote[]; dishOptions?: SavedDishOption[] };
type CartLine = { productId: number; quantity: number; price: number; basePrice?: number; priceOptionId?: number; priceOptionName?: string; prepStation?: string; quickNotes?: QuickNote[]; dishOptions?: DishOptionSelection[]; icbperApplies?: boolean; icbperUnits?: number; icbperRate?: number; icbperAmount?: number; catalogPriceCurrency?: "PEN" | "USD"; catalogPriceExchangeRate?: number; catalogPriceAmount?: number };
type WorkshopPartLine = { productId: number; quantity: number; price: number; icbperApplies: boolean; icbperUnits?: number; icbperRate?: number; icbperAmount?: number; catalogPriceCurrency?: "PEN" | "USD"; catalogPriceExchangeRate?: number; catalogPriceAmount?: number };
type RestaurantComboGroup = { id: string; name: string; required: boolean; selectionMode: "single" | "multiple"; productIds: number[] };
type RestaurantComboChoice = { groupId: string; productIds: number[] };
type RestaurantComboCartLine = { comboId: number; quantity: number; selections: RestaurantComboChoice[] };
const value = (record: ModuleRecord, key: string) => String(record.data[key] ?? "");
const number = (record: ModuleRecord, key: string) => Number(record.data[key] || 0);
const restaurantMoney = (amount: number, currency: string, exchangeRate: number) => moneyInCurrency(amount, currency === "USD" ? "USD" : "PEN", exchangeRate > 0 ? exchangeRate : 1);
const orderMoney = (record: ModuleRecord, amount: number) => restaurantMoney(amount, value(record, "restaurantCurrency"), Number(record.data.restaurantExchangeRate || 1));
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const limaDay = (date: string | Date, closingHour = 0) => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(date));
  const part = (type: string) => parts.find(item => item.type === type)?.value || "00";
  const localDate = `${part("year")}-${part("month")}-${part("day")}`;
  return Number(part("hour")) < closingHour ? new Date(Date.parse(`${localDate}T12:00:00Z`) - 86400000).toISOString().slice(0, 10) : localDate;
};
const nextDay = (date: string) => new Date(Date.parse(`${date}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
const dateLabel = (date: string) => date ? new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeZone: "America/Lima" }).format(new Date(date.length === 10 ? `${date}T12:00:00Z` : date)) : "—";
const dateTimeLabel = (date: string) => date && Number.isFinite(Date.parse(date)) ? new Intl.DateTimeFormat("es-PE", { dateStyle: "short", timeStyle: "short", timeZone: "America/Lima" }).format(new Date(date)) : "—";
const limaTimeMinutes = () => { const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()); return Number(parts.find(part => part.type === "hour")?.value || 0) * 60 + Number(parts.find(part => part.type === "minute")?.value || 0); };
function hotelIsOverdue(booking: ModuleRecord, settings?: ModuleRecord) { if (booking.status === "reserved") return Boolean(booking.data.noShowOverdueAt); if (booking.status !== "occupied") return false; const checkOut = value(booking, "checkOut"); if (checkOut < today()) return true; if (checkOut > today()) return false; const configuredTime = String(settings?.data.checkOutTime || "12:00"), [hour, minute] = configuredTime.split(":").map(Number); const cutoff = (Number.isFinite(hour) ? hour : 12) * 60 + (Number.isFinite(minute) ? minute : 0) + Number(settings?.data.overdueGraceMinutes ?? 60); return limaTimeMinutes() >= cutoff; }
const round = (amount: number) => Math.round(amount * 100) / 100;
const roundQuantity = (amount: number) => Math.round(amount * 1000) / 1000;
const restaurantIcbperAmount = (product: Product | undefined, quantity: number) => product?.icbper ? round(quantity * ICBPER_UNIT_RATE_PEN) : 0;
const comboIcbperAmount = (selections: RestaurantComboChoice[], quantity: number, products: Product[]) => round(quantity * selections.flatMap(selection => selection.productIds).reduce((sum, productId) => sum + restaurantIcbperAmount(products.find(product => product.id === productId), 1), 0));
const getRecords = (state: AppState, module: string) => (state.records || []).filter(record => record.module === module && record.status !== "archived");
function restaurantQuickNotes(settings?: ModuleRecord): QuickNote[] {
  if (!Array.isArray(settings?.data.quickNotes)) return [];
  return settings.data.quickNotes.flatMap(value => value !== null && typeof value === "object" && !Array.isArray(value)
    && typeof value.id === "string" && typeof value.name === "string" && typeof value.color === "string"
    ? [{ id: value.id, name: value.name, color: value.color }] : []);
}
function restaurantDishGroups(settings?: ModuleRecord): DishOptionGroup[] {
  if (!Array.isArray(settings?.data.dishOptionGroups)) return [];
  return settings.data.dishOptionGroups.flatMap(value => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return [];
    const group = value as Record<string, JsonValue>;
    if (typeof group.id !== "string" || typeof group.name !== "string" || !Array.isArray(group.options)) return [];
    const options = group.options.flatMap(option => option !== null && typeof option === "object" && !Array.isArray(option)
      && typeof option.id === "string" && typeof option.name === "string" && typeof option.price === "number"
      ? [{ id: option.id, name: option.name, price: option.price }] : []);
    const selectionMode = group.selectionMode === "multiple" || group.selectionMode === "remove" ? group.selectionMode : "single";
    return [{ id: group.id, name: group.name, selectionMode, required: group.required === true, receiptMode: group.receiptMode === "separate" ? "separate" : "inline", categoryIds: Array.isArray(group.categoryIds) ? group.categoryIds.filter((id): id is number => typeof id === "number") : [], productIds: Array.isArray(group.productIds) ? group.productIds.filter((id): id is number => typeof id === "number") : [], options }];
  });
}
function dishGroupsForProduct(groups: DishOptionGroup[], product: Product) {
  return groups.filter(group => group.categoryIds.includes(product.categoryId || 0) || group.productIds.includes(product.id))
    .sort((left, right) => Number(right.categoryIds.includes(product.categoryId || 0)) - Number(left.categoryIds.includes(product.categoryId || 0)));
}
function dishOptionTotal(groups: DishOptionGroup[], selections: DishOptionSelection[] = []) {
  return selections.reduce((total, selection) => {
    const group = groups.find(item => item.id === selection.groupId);
    return total + (group?.options.filter(option => selection.optionIds.includes(option.id)).reduce((sum, option) => sum + option.price, 0) || 0);
  }, 0);
}
function dishOptionsComplete(groups: DishOptionGroup[], selections: DishOptionSelection[] = []) {
  return groups.every(group => {
    const selected = selections.find(item => item.groupId === group.id)?.optionIds || [];
    return (!group.required || selected.length > 0) && (group.selectionMode !== "single" || selected.length <= 1);
  });
}
const quickNoteTone = (color: string) => ({ Gris: "tone-gray", "Rojo (crítico)": "tone-red", Naranja: "tone-orange", "Ámbar": "tone-amber", Verde: "tone-green", Azul: "tone-blue", Morado: "tone-purple", Rosa: "tone-pink" }[color] || "tone-gray");
const orderNumber = (record: ModuleRecord) => Number(record.data.dailyNumber || record.id);
const labels: Record<string, string> = { overdue: "Atrasada", waiting: "En espera", preparing: "Preparando", ready: "Listo", "in-transit": "En camino", delivered: "Entregado", reserved: "Reservada", occupied: "Ocupada", finished: "Finalizada", cancelled: "Cancelada", available: "Libre", cleaning: "Limpieza", blocked: "Bloqueada", received: "Recibida", diagnosis: "En diagnóstico", approval: "Esperando aprobación", approved: "Aprobada", repair: "En reparación", active: "Activo", archived: "Archivado", prepared: "Preparada", draft: "Borrador" };
function savedWorkshopPartReturnCapacity(record: ModuleRecord, productId: number, product: Product) {
  const entries = record.data.inventoryPartAllocations;
  if (!Array.isArray(entries)) return 0;
  const allocations = entries.flatMap(entry => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return [];
    const allocation = entry as RecordData;
    return Number(allocation.productId) === productId ? [allocation] : [];
  });
  if (!allocations.length || allocations.some(allocation => product.managesBatches !== (allocation.batchId !== null))) return 0;
  return allocations.reduce((total, allocation) => {
    const quantity = Number(allocation.quantity);
    return Number.isFinite(quantity) && quantity > 0 ? total + quantity : total;
  }, 0);
}
function returnedPartsSummary(record: ModuleRecord, products: Product[]) {
  const entries = record.data.returnedInventoryParts;
  if (!Array.isArray(entries)) return "";
  return entries.flatMap(entry => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return [];
    const productId = Number(entry.productId), quantity = Number(entry.quantity);
    if (!Number.isSafeInteger(productId) || productId <= 0 || !Number.isFinite(quantity) || quantity <= 0) return [];
    const productName = products.find(product => product.id === productId)?.name || "Producto #" + productId;
    const batches = Array.isArray(entry.batches) ? entry.batches.flatMap(value => {
      if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
      const batch = value as RecordData, batchQuantity = Number(batch.quantity), batchCode = typeof batch.batchCode === "string" ? batch.batchCode : "";
      return batchCode && Number.isFinite(batchQuantity) && batchQuantity > 0 ? [String(batchQuantity) + " × " + batchCode] : [];
    }) : [];
    const lotSummary = batches.length ? " · lotes: " + batches.join(", ") : "";
    return [String(quantity) + " × " + productName + lotSummary];
  }).join(", ");
}
const orderStates = ["waiting", "preparing", "ready", "in-transit", "delivered", "cancelled"];
function orderLineStatus(line: SavedOrderLine, record: ModuleRecord) {
  if (line.prepStatus === "waiting" || line.prepStatus === "preparing" || line.prepStatus === "ready") return line.prepStatus;
  return record.status === "waiting" || record.status === "preparing" || record.status === "ready" ? record.status : "ready";
}
const workshopStates = ["received", "diagnosis", "approval", "approved", "repair", "ready", "delivered"];
function workshopColumnsFor(settings?: ModuleRecord): WorkshopColumn[] {
  const raw = settings?.data.workshopColumns;
  if (!Array.isArray(raw)) return defaultWorkshopColumns.map(column => ({ ...column }));
  const validStatuses = new Set(workshopStatusOptions.map(option => option.value));
  const columns = raw.flatMap((item): WorkshopColumn[] => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return [];
    const row = item as Record<string, JsonValue>;
    if (typeof row.id !== "string" || typeof row.name !== "string" || typeof row.status !== "string" || !validStatuses.has(row.status as WorkshopColumn["status"])) return [];
    return [{ id: row.id, name: row.name, status: row.status as WorkshopColumn["status"], color: typeof row.color === "string" ? row.color : "#64748B", active: row.active !== false }];
  });
  return columns.length >= 2 ? columns : defaultWorkshopColumns.map(column => ({ ...column }));
}
function workshopAssignedColumn(record: ModuleRecord, columns: WorkshopColumn[]) {
  return columns.find(column => column.active && column.id === record.data.workshopColumnId && column.status === record.status)
    || columns.find(column => column.active && column.status === record.status)
    || null;
}

function workshopWarrantyLines(record: ModuleRecord): WorkshopWarrantyLine[] {
  if (!Array.isArray(record.data.warrantyLines)) return [];
  return record.data.warrantyLines.flatMap(line => {
    if (typeof line !== "object" || line === null || Array.isArray(line)) return [];
    const row = line as Record<string, JsonValue>, id = typeof row.id === "string" ? row.id : "", description = typeof row.description === "string" ? row.description : "", warrantyDays = Number(row.warrantyDays || 0);
    if (!id || !description || !Number.isInteger(warrantyDays) || warrantyDays < 1) return [];
    return [{ id, description, warrantyDays,
      ...(typeof row.warrantyUntil === "string" ? { warrantyUntil: row.warrantyUntil } : {}),
      ...(typeof row.kilometerLimit === "number" ? { kilometerLimit: row.kilometerLimit } : {}),
      ...(typeof row.hourMeterLimit === "number" ? { hourMeterLimit: row.hourMeterLimit } : {}),
      ...(typeof row.warrantyStartKilometers === "number" ? { warrantyStartKilometers: row.warrantyStartKilometers } : {}),
      ...(typeof row.warrantyStartHourMeter === "number" ? { warrantyStartHourMeter: row.warrantyStartHourMeter } : {}),
    }];
  });
}

function activeWorkshopWarrantyCoverages(record: ModuleRecord, onDate: string): WorkshopWarrantyCoverage[] {
  const lines = workshopWarrantyLines(record).filter(line => line.warrantyUntil && line.warrantyUntil >= onDate)
    .map(line => ({ id: line.id, description: line.description, until: line.warrantyUntil || "", ...(line.kilometerLimit !== undefined ? { kilometerLimit: line.kilometerLimit, warrantyStartKilometers: line.warrantyStartKilometers } : {}), ...(line.hourMeterLimit !== undefined ? { hourMeterLimit: line.hourMeterLimit, warrantyStartHourMeter: line.warrantyStartHourMeter } : {}) }));
  if (lines.length || workshopWarrantyLines(record).length) return lines;
  const until = typeof record.data.warrantyUntil === "string" ? record.data.warrantyUntil : "";
  return until && until >= onDate ? [{ id: "general", description: "Garantía general", until }] : [];
}

function WorkshopWarrantyClaimDialog({ claim, onChange, onClose, onSubmit, busy, error }: { claim: WorkshopWarrantyClaim; onChange: (patch: Partial<WorkshopWarrantyClaim>) => void; onClose: () => void; onSubmit: () => void; busy: boolean; error: string }) {
  const coverage = claim.coverages.find(item => item.id === claim.lineId), needsKilometers = typeof coverage?.kilometerLimit === "number", needsHours = typeof coverage?.hourMeterLimit === "number";
  const kilometerMax = needsKilometers ? Math.min(10_000_000, Number(coverage?.warrantyStartKilometers) + Number(coverage?.kilometerLimit)) : undefined;
  const hourMax = needsHours ? Math.min(10_000_000, Number(coverage?.warrantyStartHourMeter) + Number(coverage?.hourMeterLimit)) : undefined;
  return <Dialog title={`Abrir revisión por garantía · ${value(claim.record, "number") || `OS-${String(claim.record.id).padStart(6, "0")}`}`} onClose={onClose} busy={busy}><div className="spec-dialog-body">
    <p>Orden original entregada · cobertura hasta {dateLabel(coverage?.until || "")}</p>
    <label className="field">Servicio cubierto<select value={claim.lineId} onChange={event => onChange({ lineId: event.target.value, kilometers: "", hourMeter: "" })}>{claim.coverages.map(item => <option key={item.id} value={item.id}>{item.description} · hasta {dateLabel(item.until)}</option>)}</select></label>
    {needsKilometers && <label className="field">Kilometraje actual<input type="number" min={coverage?.warrantyStartKilometers} max={kilometerMax} step="1" required value={claim.kilometers} onChange={event => onChange({ kilometers: event.target.value })}/><small>Desde {coverage?.warrantyStartKilometers} km hasta {kilometerMax} km.</small></label>}
    {needsHours && <label className="field">Horómetro actual<input type="number" min={coverage?.warrantyStartHourMeter} max={hourMax} step="0.1" required value={claim.hourMeter} onChange={event => onChange({ hourMeter: event.target.value })}/><small>Desde {coverage?.warrantyStartHourMeter} h hasta {hourMax} h.</small></label>}
    <label className="field">Falla reportada *<textarea maxLength={2000} required value={claim.problem} onChange={event => onChange({ problem: event.target.value })}/></label>
    <p className="spec-note">El servidor valida fecha y lecturas contra la cobertura guardada. La revisión no factura ni consume inventario automáticamente.</p><Feedback error={error}/>
  </div><footer><button className="btn" disabled={busy} onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy || !claim.problem.trim() || (needsKilometers && claim.kilometers === "") || (needsHours && claim.hourMeter === "")} onClick={onSubmit}>Crear orden de revisión</button></footer></Dialog>;
}

function WorkshopWarrantyDecisionDialog({ decision, onChange, onClose, onSubmit, busy, error }: { decision: WorkshopWarrantyDecision; onChange: (patch: Partial<WorkshopWarrantyDecision>) => void; onClose: () => void; onSubmit: () => void; busy: boolean; error: string }) {
  return <Dialog title={`Resolver reclamo · ${value(decision.record, "number") || `OS-${String(decision.record.id).padStart(6, "0")}`}`} onClose={onClose} busy={busy}><form onSubmit={event => { event.preventDefault(); onSubmit(); }}><div className="spec-dialog-body">
    <p>{value(decision.record, "warrantyClaimServiceName")} · recibido {dateLabel(value(decision.record, "warrantyClaimCoverageUntil"))}</p>
    <label className="field">Decisión<select value={decision.outcome} onChange={event => onChange({ outcome: event.target.value as WorkshopWarrantyDecision["outcome"] })}><option value="accepted">Aceptar cobertura</option><option value="rejected">Rechazar cobertura</option></select></label>
    <label className="field">Fundamento *<textarea required maxLength={2000} value={decision.note} onChange={event => onChange({ note: event.target.value })}/><small>Queda guardado con fecha y responsable.</small></label>
    <p className="spec-note">La decisión no registra cobros ni consume repuestos. El avance de la revisión se administra en el tablero.</p><Feedback error={error}/>
  </div><footer><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button><button type="submit" className="btn primary" disabled={busy || !decision.note.trim()}>Guardar resolución</button></footer></form></Dialog>;
}

function WorkshopTrackingLinkDialog({ tracking, onClose }: { tracking: WorkshopTrackingLink; onClose: () => void }) {
  const [copied, setCopied] = useState(false), [copyError, setCopyError] = useState("");
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(tracking.url);
      setCopied(true); setCopyError("");
    } catch {
      setCopied(false); setCopyError("No se pudo copiar. Selecciona y copia el enlace manualmente.");
    }
  }
  return <Dialog title={`Enlace de seguimiento · ${value(tracking.record, "number") || `OS-${String(tracking.record.id).padStart(6, "0")}`}`} onClose={onClose}>
    <div className="spec-dialog-body"><p>Comparte este enlace manualmente. Solo muestra el número de orden, el estado y la fecha prometida; no expone datos del cliente, diagnóstico ni presupuesto.</p><label className="field">Enlace público<input readOnly value={tracking.url} onFocus={event => event.currentTarget.select()}/></label><p className="spec-note">El enlace funciona desde los dispositivos que puedan acceder a esta aplicación. Este servidor local solo escucha en esta computadora; clientes externos necesitarán una dirección publicada y accesible.</p>{copyError && <p className="error" role="alert">{copyError}</p>}</div>
    <footer><button type="button" className="btn" onClick={onClose}>Cerrar</button><button type="button" className="btn primary" onClick={() => void copyLink()}>{copied ? "Copiado" : "Copiar enlace"}</button></footer>
  </Dialog>;
}

function parseGuideCsv(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, "");
  let delimiter = ";", quoted = false, commaCount = 0, semicolonCount = 0, tabCount = 0;
  for (const character of text.slice(0, 4096)) {
    if (character === '"') quoted = !quoted;
    else if (!quoted && character === ",") commaCount += 1;
    else if (!quoted && character === ";") semicolonCount += 1;
    else if (!quoted && character === "\t") tabCount += 1;
    else if (!quoted && (character === "\n" || character === "\r")) break;
  }
  if (commaCount > semicolonCount && commaCount >= tabCount) delimiter = ",";
  else if (tabCount > semicolonCount && tabCount > commaCount) delimiter = "\t";
  const rows: string[][] = [], row: string[] = [];
  let cell = "", insideQuotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (insideQuotes && character === '"' && text[index + 1] === '"') { cell += '"'; index += 1; }
    else if (character === '"') insideQuotes = !insideQuotes;
    else if (!insideQuotes && character === delimiter) { row.push(cell.trim()); cell = ""; }
    else if (!insideQuotes && (character === "\n" || character === "\r")) {
      row.push(cell.trim()); cell = "";
      if (row.some(value => value !== "")) rows.push([...row]);
      row.length = 0;
      if (character === "\r" && text[index + 1] === "\n") index += 1;
    } else cell += character;
  }
  if (insideQuotes) throw new Error("El CSV tiene comillas sin cerrar.");
  if (cell || row.length) { row.push(cell.trim()); if (row.some(value => value !== "")) rows.push([...row]); }
  return rows;
}
const headerKey = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

function useMutation(onAction: DispatchAction) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  async function run(action: Action, success = "Cambios guardados.") {
    setBusy(true); setError(""); setMessage("");
    try { const result = await onAction(action); setMessage(success); return result; }
    catch (error) { setError(error instanceof Error ? error.message : "No se pudo guardar. Inténtalo nuevamente."); return null; }
    finally { setBusy(false); }
  }
  return { run, busy, error, message };
}
type RestaurantStaffOption = { id: number; name: string; code: string };
type PendingRestaurantAction = { action: Action; success: string; onSuccess?: (result: ActionResult) => void };
function needsRestaurantPin(action: Action, state: AppState) {
  if (action.type !== "module") return false;
  if (action.module === "tables" && action.operation === "openTable") return true;
  if (action.module !== "orders") return false;
  if (action.operation === "cancelOrderItem") {
    const order = getRecords(state, "orders").find(record => record.id === action.id);
    const items = Array.isArray(order?.data.items) ? order.data.items as unknown as SavedOrderLine[] : [];
    const line = Number.isInteger(action.itemIndex) ? items[action.itemIndex ?? -1] : undefined;
    return Boolean(order && line && orderLineStatus(line, order) !== "waiting");
  }
  return action.operation === "save" || action.operation === "cancel" || action.operation === "addDeliveryItems" || action.operation === "transition" && action.status === "waiting" || action.operation === "transitionOrderItem" && action.status === "waiting";
}
function useRestaurantMutation(onAction: DispatchAction, currentUser: Props["currentUser"], state: AppState) {
  const mutation = useMutation(onAction);
  const [pending, setPending] = useState<PendingRestaurantAction | null>(null);
  const setting = getRecords(state, "restaurant-settings")[0];
  const requiresPin = currentUser.role !== "admin" && setting?.data.sharedTablet === "Encendido";
  async function run(action: Action, success = "Cambios guardados.", onSuccess?: (result: ActionResult) => void) {
    if (requiresPin && needsRestaurantPin(action, state)) { setPending({ action, success, onSuccess }); return null; }
    const result = await mutation.run(action, success);
    if (result) onSuccess?.(result);
    return result;
  }
  async function authorize(staffId: number, pin: string) {
    if (!pending) return;
    const result = await mutation.run({ ...pending.action, restaurantStaffId: staffId, restaurantPin: pin }, pending.success);
    if (result) { const complete = pending.onSuccess; setPending(null); complete?.(result); }
  }
  const permissionKey = pending?.action.type === "module" ? `${pending.action.module}:${pending.action.operation}` : "";
  return { ...mutation, run, pinDialog: pending ? <RestaurantPinDialog branchId={state.activeBranchId} permissionKey={permissionKey} busy={mutation.busy} error={mutation.error} onClose={() => !mutation.busy && setPending(null)} onSubmit={authorize}/> : null };
}
function RestaurantPinDialog({ branchId, permissionKey, busy, error, onClose, onSubmit }: { branchId: string; permissionKey: string; busy: boolean; error: string; onClose: () => void; onSubmit: (staffId: number, pin: string) => void }) {
  const [staff, setStaff] = useState<RestaurantStaffOption[]>([]), [staffId, setStaffId] = useState(""), [pin, setPin] = useState(""), [loading, setLoading] = useState(true), [loadError, setLoadError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/restaurant/staff?branchId=${encodeURIComponent(branchId)}&permissionKey=${encodeURIComponent(permissionKey)}`, { cache: "no-store", signal: controller.signal }).then(async response => {
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(typeof result === "object" && result !== null && "error" in result ? String(result.error) : "No se pudo cargar el personal.");
      if (!Array.isArray(result)) throw new Error("La lista de colaboradores no es válida.");
      const options = result.filter((item): item is RestaurantStaffOption => typeof item === "object" && item !== null && "id" in item && typeof item.id === "number" && "name" in item && typeof item.name === "string" && "code" in item && typeof item.code === "string");
      setStaff(options); setStaffId(current => current || String(options[0]?.id || "")); setLoadError("");
    }).catch(cause => { if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : "No se pudo cargar el personal."); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [branchId, permissionKey]);
  return <Dialog title="Identificar colaborador" onClose={onClose} busy={busy} className="rest-pin-dialog"><form onSubmit={event => { event.preventDefault(); if (staffId) onSubmit(Number(staffId), pin); }}><div className="spec-dialog-body"><p className="spec-note">Selecciona a quien realiza esta acción e ingresa su PIN.</p>{loadError && <p className="error" role="alert">{loadError}</p>}{!loading && !loadError && !staff.length && <p className="error" role="alert">No hay colaboradores habilitados para esta acción. Revisa el permiso de Restaurante y el PIN en <Link href="/sys/gestionuser">Gestión de Usuarios</Link>.</p>}{staff.length > 0 && <><label className="field">Colaborador<select required value={staffId} onChange={event => setStaffId(event.target.value)}>{staff.map(person => <option value={person.id} key={person.id}>{person.name}{person.code ? ` · ${person.code}` : ""}</option>)}</select></label><label className="field">PIN<input required type="password" inputMode="numeric" pattern="[0-9]{4,8}" minLength={4} maxLength={8} autoComplete="current-password" value={pin} onChange={event => setPin(event.target.value)} autoFocus/></label></>}{loading && <p className="muted">Cargando colaboradores…</p>}<Feedback error={error}/></div><footer><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy || loading || !staff.length || !staffId || !/^\d{4,8}$/.test(pin)}>{busy ? "Validando…" : "Confirmar PIN"}</button></footer></form></Dialog>;
}
function Feedback({ error, message }: { error: string; message?: string }) { return <>{error && <p className="error" role="alert">{error}</p>}{message && <p className="success-message" role="status">{message}</p>}</>; }
function Dialog({ title, children, onClose, busy = false, wide = false, className = "" }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean; wide?: boolean; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null), titleId = useId();
  useEffect(() => { const node = ref.current; node?.showModal(); return () => node?.close(); }, []);
  return <dialog ref={ref} className={`spec-dialog ${wide ? "wide" : ""} ${className}`} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}><header><h2 id={titleId}>{title}</h2><button className="icon-button" type="button" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={20}/></button></header>{children}</dialog>;
}
function ModuleHeader({ title, icon, children, links }: { title: string; icon: ReactNode; children?: ReactNode; links?: ReactNode }) {
  return <header className="spec-header"><div className="spec-title"><span>{icon}</span><div><h1>{title}</h1><small>Operación local · sin conexión fiscal</small></div></div><div className="spec-header-actions">{children}{links}<Link className="btn" href="/sys/dashboard" aria-label="Ir al inicio"><Home size={18}/></Link></div></header>;
}
function Empty({ icon, children }: { icon: ReactNode; children: ReactNode }) { return <div className="spec-empty">{icon}{children}</div>; }
function Status({ status }: { status: string }) { return <span className={`spec-status state-${status}`}>{labels[status] || status}</span>; }
function QuickNotesControl({ line, notes, onToggle }: { line: CartLine; notes: QuickNote[]; onToggle: (note: QuickNote) => void }) {
  const [open, setOpen] = useState(false);
  if (!notes.length) return null;
  const selectedIds = new Set((line.quickNotes || []).map(note => note.id));
  return <div className="spec-quick-notes"><div className="spec-quick-note-chips">{(line.quickNotes || []).map(note => <span className={`spec-quick-note ${quickNoteTone(note.color)}`} key={note.id}>{note.name}</span>)}<button type="button" className="spec-quick-note-add" aria-expanded={open} onClick={() => setOpen(value => !value)}>+ nota</button></div>{open && <div className="spec-quick-note-picker" role="group" aria-label="Notas rápidas">{notes.map(note => <button type="button" aria-pressed={selectedIds.has(note.id)} className={`spec-quick-note ${quickNoteTone(note.color)} ${selectedIds.has(note.id) ? "selected" : ""}`} key={note.id} onClick={() => onToggle(note)}>{note.name}</button>)}</div>}</div>;
}
function DishOptionsDialog({ groups, initial, onClose, onSave, formatMoney }: { groups: DishOptionGroup[]; initial: DishOptionSelection[]; onClose: () => void; onSave: (selections: DishOptionSelection[]) => void; formatMoney: (amount: number) => string }) {
  const [selected, setSelected] = useState(initial);
  const complete = dishOptionsComplete(groups, selected);
  function toggle(group: DishOptionGroup, optionId: string) {
    setSelected(current => {
      const previous = current.find(item => item.groupId === group.id)?.optionIds || [];
      const optionIds = previous.includes(optionId)
        ? previous.filter(id => id !== optionId)
        : group.selectionMode === "single" ? [optionId] : [...previous, optionId];
      return [...current.filter(item => item.groupId !== group.id), ...(optionIds.length ? [{ groupId: group.id, optionIds }] : [])];
    });
  }
  return <Dialog title="Personalizar plato" onClose={onClose} wide className="spec-dish-options-dialog">
    <form onSubmit={event => { event.preventDefault(); if (complete) onSave(selected); }}><div className="spec-dialog-body">
      {groups.map(group => {
        const chosen = selected.find(item => item.groupId === group.id)?.optionIds || [];
        return <fieldset className="spec-dish-option-group" key={group.id}><legend>{group.name}{group.required ? " *" : ""}<small>{group.selectionMode === "single" ? "Elige una opción" : group.selectionMode === "remove" ? "Marca qué ingredientes retirar" : "Puedes elegir varias"}</small></legend>
          {group.options.map(option => <label key={option.id}><input type={group.selectionMode === "single" ? "radio" : "checkbox"} name={`dish-option-${group.id}`} checked={chosen.includes(option.id)} onChange={() => toggle(group, option.id)}/><span>{option.name}</span><strong>{group.selectionMode === "remove" ? "Retirar" : option.price > 0 ? `+ ${formatMoney(option.price)}` : "Sin recargo"}</strong></label>)}
          {!group.required && <button type="button" className="btn small" onClick={() => setSelected(current => current.filter(item => item.groupId !== group.id))}>Sin selección</button>}
        </fieldset>;
      })}
      <p className="spec-note">El recargo elegido se suma al precio por unidad. Se conserva con el pedido y la venta.</p>
    </div><footer><button type="button" className="btn" onClick={onClose}>Volver</button><button className="btn primary" disabled={!complete}>Aplicar opciones</button></footer></form>
  </Dialog>;
}
function RestaurantComboDialog({ combo, products, formatMoney, formatProductMoney, onClose, onSave }: { combo: ModuleRecord; products: Product[]; formatMoney: (amount: number) => string; formatProductMoney?: (product: Product, amount?: number) => string; onClose: () => void; onSave: (selections: RestaurantComboChoice[]) => void }) {
  const groups = Array.isArray(combo.data.groups) ? combo.data.groups as unknown as RestaurantComboGroup[] : [];
  const [selected, setSelected] = useState<RestaurantComboChoice[]>([]);
  function toggle(group: RestaurantComboGroup, productId: number) {
    setSelected(current => {
      const previous = current.find(item => item.groupId === group.id)?.productIds || [];
      const productIds = previous.includes(productId)
        ? previous.filter(id => id !== productId)
        : group.selectionMode === "single" ? [productId] : [...previous, productId];
      return [...current.filter(item => item.groupId !== group.id), ...(productIds.length ? [{ groupId: group.id, productIds }] : [])];
    });
  }
  const complete = groups.every(group => !group.required || Boolean(selected.find(item => item.groupId === group.id)?.productIds.length))
    && groups.some(group => Boolean(selected.find(item => item.groupId === group.id)?.productIds.length));
  const icbperAmount = comboIcbperAmount(selected, 1, products);
  return <Dialog title={`Elegir ${value(combo, "name")}`} onClose={onClose} wide className="spec-dish-options-dialog">
    <div className="spec-dialog-body"><p className="spec-note">Precio fijo: <strong>{formatMoney(Number(combo.data.price || 0))}</strong> por paquete.{icbperAmount > 0 && <> ICBPER: <strong>+{formatMoney(icbperAmount)}</strong>, separado del precio fijo.</>}</p>
      {groups.map(group => {
        const chosen = selected.find(item => item.groupId === group.id)?.productIds || [];
        return <fieldset className="spec-dish-option-group" key={group.id}><legend>{group.name}{group.required ? " *" : ""}<small>{group.selectionMode === "single" ? "Elige una opción" : "Puedes elegir varias"}</small></legend>
          {group.productIds.map(productId => {
            const product = products.find(item => item.id === productId);
            if (!product || !productSupportsDirectSale(product.taxType)) return null;
            return <label key={productId}><input type={group.selectionMode === "single" ? "radio" : "checkbox"} name={`combo-group-${group.id}`} checked={chosen.includes(productId)} onChange={() => toggle(group, productId)}/><span>{product.name}</span><strong>{formatProductMoney ? formatProductMoney(product) : moneyInCurrency(product.price, product.priceCurrency || "PEN")}</strong></label>;
          })}
          {!group.required && <button type="button" className="btn small" onClick={() => setSelected(current => current.filter(item => item.groupId !== group.id))}>Sin selección</button>}
        </fieldset>;
      })}
    </div><footer><button type="button" className="btn" onClick={onClose}>Volver</button><button type="button" className="btn primary" disabled={!complete} onClick={() => onSave(selected)}>Agregar combo</button></footer>
  </Dialog>;
}
function RestaurantCartLine({ line, product, quickNotes, optionGroups, maxQuantity, onToggleNote, onDishOptions, onQuantity, onPrice, onRemove, formatMoney, formatProductMoney }: { line: CartLine; product: Product; quickNotes: QuickNote[]; optionGroups: DishOptionGroup[]; maxQuantity?: number; onToggleNote: (note: QuickNote) => void; onDishOptions: () => void; onQuantity: (value: number) => void; onPrice: (value: string) => void; onRemove: () => void; formatMoney: (amount: number) => string; formatProductMoney?: (product: Product, amount?: number) => string }) {
  const priceOptions = product.multiplePrices ? product.priceOptions || [] : [];
  const formatCatalogPrice = (amount: number) => formatProductMoney ? formatProductMoney(product, amount) : moneyInCurrency(amount, product.priceCurrency || "PEN");
  const selectedOptions = optionGroups.flatMap(group => (line.dishOptions?.find(item => item.groupId === group.id)?.optionIds || []).flatMap(id => { const option = group.options.find(item => item.id === id); return option ? [`${group.selectionMode === "remove" ? `Retirar (${group.name}): ${option.name}` : `${group.name}: ${option.name}`}${option.price ? ` (+${formatMoney(option.price)})` : ""}`] : []; }));
  const icbperAmount = restaurantIcbperAmount(product, line.quantity);
  return <div className="spec-cart-line" key={line.productId}>
    <div><strong>{product.name}</strong><small>{formatMoney(line.price)} / {product.unit}</small>{product.icbper && <small>ICBPER: +{formatMoney(icbperAmount)} · S/ 0.50 por bolsa</small>}
      {priceOptions.length > 0 && <label className="spec-price-option"><span>Precio</span><select aria-label={`Lista de precio de ${product.name}`} value={line.priceOptionId ?? ""} onChange={event => onPrice(event.target.value)}><option value="">Estándar · {formatCatalogPrice(product.price)}</option>{priceOptions.map(option => <option key={option.id} value={option.id}>{option.name} · {formatCatalogPrice(option.price)}</option>)}</select></label>}
      {optionGroups.length > 0 && <div className="spec-dish-options-summary">{selectedOptions.map(option => <small key={option}>{option}</small>)}<button type="button" className="btn small" onClick={onDishOptions}>{selectedOptions.length ? "Editar opciones" : "Elegir opciones"}{optionGroups.some(group => group.required && !(line.dishOptions || []).find(item => item.groupId === group.id)?.optionIds.length) ? " *" : ""}</button></div>}
      <QuickNotesControl line={line} notes={quickNotes} onToggle={onToggleNote}/>
    </div>
    <input aria-label={`Cantidad de ${product.name}`} type="number" min={product.icbper ? "1" : "0.001"} step={product.icbper ? "1" : "0.001"} max={Number.isFinite(maxQuantity ?? availableStock(product)) ? maxQuantity ?? availableStock(product) : undefined} value={line.quantity} required onChange={event => onQuantity(Number(event.target.value))}/>
    <strong>{formatMoney(round(line.quantity * line.price + icbperAmount))}</strong>
    <button type="button" className="icon-button" aria-label={`Quitar ${product.name}`} onClick={onRemove}><Trash2 size={16}/></button>
  </div>;
}
function SearchField({ query, setQuery, placeholder }: { query: string; setQuery: (value: string) => void; placeholder: string }) { return <label className="spec-search"><Search size={17}/><input aria-label={placeholder} placeholder={placeholder} value={query} onChange={event => setQuery(event.target.value)}/></label>; }

export function SpecializedPage(props: Props) {
  switch (props.moduleKey) {
    case "restaurant-settings": return <RestaurantConfigPage {...props}/>;
    case "restaurant": return <RestaurantPos {...props}/>;
    case "menu": return <MenuPage {...props}/>;
    case "guides": return <GuidesPage {...props} transportistaMode={props.transportistaMode} initialGuideId={props.routeQuery?.guideId}/>;
    case "orders": return <OrdersPage {...props}/>;
    case "restaurant-personalization": return <RestaurantPersonalizationPage {...props}/>;
    case "tables": return <RestaurantSalonPage {...props}/>;
    case "bookings": return <HotelPage {...props}/>;
    case "rooms": return <ResourcePage {...props} resource="rooms"/>;
    case "room-plan": return <HotelFloorPlanPage {...props}/>;
    case "equipment": return <ResourcePage {...props} resource="equipment"/>;
    case "daily-sales-plan": return <DailySalesPlanPage {...props}/>;
    case "workshop": return <WorkshopPage {...props}/>;
    default: return null;
  }
}

function RestaurantConfigPage({ state, onAction }: PageProps) {
  const settings = getRecords(state, "restaurant-settings")[0];
  const setting = (key: string) => settings?.data[key] == null ? "" : String(settings.data[key]);
  const tables = getRecords(state, "tables");
  const menus = getRecords(state, "menu");
  const activeMenu = menus.some(menu => menu.status === "active" && menu.data.kind !== "combo");
  const activeComboCount = menus.filter(menu => menu.status === "active" && menu.data.kind === "combo").length;
  const notes = restaurantQuickNotes(settings);
  const groups = restaurantDishGroups(settings);
  const mutation = useMutation(onAction);
  const [panel, setPanel] = useState<"payment" | "tax" | "currency" | "stations" | "day" | "delivery" | "ticket" | "staff" | null>(null);
  const [ticketKind, setTicketKind] = useState<"kitchen" | "prebill">("kitchen");
  const branchName = state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal";
  const payment = setting("payment") || "Al pedir";
  const currency = setting("currency") === "USD" ? "USD" : "PEN";
  const [currencyDraft, setCurrencyDraft] = useState(currency);
  const exchangeRate = setting("exchangeRate");
  const defaultService = setting("defaultService") || "Aquí";
  const taxRate = setting("taxRate") || "18";
  const closeHour = setting("dayCloseHour") || "00:00";
  const kitchenTicketPaper = setting("kitchenTicketPaper") || "A4";
  const kitchenTicketTemplate = setting("kitchenTicketTemplate") || "Clásica";
  const kitchenTicketShowPrices = setting("kitchenTicketShowPrices") || "No";
  const prebillPaper = setting("prebillPaper") || "Ticket 80 mm";
  const prebillTemplate = setting("prebillTemplate") || "Clásica";
  const prebillShowUnitPrices = setting("prebillShowUnitPrices") || "No";
  const deliveryEnabled = setting("deliveryEnabled") === "Encendido";
  const station = setting("station") || "Cocina";
  const destinations = setting("categoryStations").split(/\r?\n/).filter(Boolean);
  const closingLabel = closeHour === "00:00" ? "Medianoche" : `${Number(closeHour.split(":")[0])}:00 a. m.`;

  async function saveSettings(patch: Record<string, JsonValue>, success: string) {
    const data: Record<string, JsonValue> = {
      name: String(settings?.data.name || "Configuración del restaurante"),
      payment: "Al pedir", paymentMethod: "Efectivo", taxRate: "18", station: "Cocina", preparationStages: "Apagado",
      defaultService: "Aquí", tableOnReceipt: "Apagado", dayCloseHour: "00:00", deliveryEnabled: "Apagado", deliveryFeePayer: "El restaurante", deliveryTracking: "Apagado",
      deliveryAddMode: "Todo el delivery", deliveryChannels: "", kitchenTicketPaper: "A4", kitchenTicketTemplate: "Clásica", kitchenTicketShowPrices: "No", ticketFooter: "",
      prebillPaper: "Ticket 80 mm", prebillTemplate: "Clásica", prebillShowUnitPrices: "No", prebillFooter: "Precuenta informativa · No es comprobante de pago.", sharedTablet: "Apagado",
      ...settings?.data, ...patch,
    };
    const result = await mutation.run({ type: "module", module: "restaurant-settings", operation: "save", ...(settings ? { id: settings.id } : {}), branchId: state.activeBranchId, data }, success);
    if (result) setPanel(null);
    return result;
  }

  async function submitPanel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    let patch: Record<string, JsonValue> = {};
    if (panel === "payment") patch = { payment: String(form.get("payment")), paymentMethod: String(form.get("paymentMethod")), defaultService: String(form.get("defaultService")), tableOnReceipt: String(form.get("tableOnReceipt")) };
    if (panel === "tax") patch = { taxRate: String(form.get("taxRate")) };
    if (panel === "currency") patch = { currency: String(form.get("currency")), exchangeRate: String(form.get("exchangeRate") || "") };
    if (panel === "stations") patch = { station: String(form.get("station")), preparationStages: String(form.get("preparationStages")), categoryStations: String(form.get("categoryStations")) };
    if (panel === "day") patch = { dayCloseHour: String(form.get("dayCloseHour")) };
    if (panel === "delivery") patch = { deliveryEnabled: String(form.get("deliveryEnabled")), deliveryFeePayer: String(form.get("deliveryFeePayer")), deliveryTracking: String(form.get("deliveryTracking")), deliveryAddMode: String(form.get("deliveryAddMode")), deliveryChannels: String(form.get("deliveryChannels")) };
    if (panel === "staff") patch = { sharedTablet: String(form.get("sharedTablet")) };
    if (panel === "ticket" && ticketKind === "kitchen") patch = { kitchenTicketPaper: String(form.get("kitchenTicketPaper")), kitchenTicketTemplate: String(form.get("kitchenTicketTemplate")), kitchenTicketShowPrices: String(form.get("kitchenTicketShowPrices")), ticketFooter: String(form.get("ticketFooter")) };
    if (panel === "ticket" && ticketKind === "prebill") patch = { prebillPaper: String(form.get("prebillPaper")), prebillTemplate: String(form.get("prebillTemplate")), prebillShowUnitPrices: String(form.get("prebillShowUnitPrices")), prebillFooter: String(form.get("prebillFooter")) };
    await saveSettings(patch, "Configuración guardada al instante.");
  }

  const card = (title: string, summary: string, detail: string, onClick: () => void, extra = "") => <button type="button" className={`rest-config-card ${extra}`} key={title} onClick={onClick} disabled={extra.includes("rest-config-muted")}><span className="rest-config-kicker">{title}</span><strong>{summary}</strong><small>{detail}</small></button>;
  const linkCard = (title: string, summary: string, detail: string, href: string) => <Link className="rest-config-card" href={href} key={title}><span className="rest-config-kicker">{title}</span><strong>{summary}</strong><small>{detail}</small></Link>;
  const statusCard = (title: string, summary: string, detail: string) => <article className="rest-config-card rest-config-status" key={title}><span className="rest-config-kicker">{title}</span><strong>{summary}</strong><small>{detail}</small></article>;
  const panelTitle = panel === "payment" ? "¿Cuándo se cobra el pedido?" : panel === "tax" ? "IGV de la sucursal" : panel === "currency" ? "Moneda del restaurante" : panel === "stations" ? "Estaciones de preparación" : panel === "day" ? "Cierre de la jornada" : panel === "delivery" ? "Pedidos de delivery" : panel === "staff" ? "Tablet compartida" : "Comanda y precuenta";

  return <section className="specialized-page rest-config-page">
    <ModuleHeader title="Así trabaja tu negocio" icon={<Settings size={21}/>} links={<Link className="btn" href="/sys/restaurante?vista=pos"><Utensils size={15}/> Ir al punto de venta</Link>}>
      <span className="rest-config-branch">{branchName}</span>
    </ModuleHeader>
    <p className="rest-config-intro">Todo lo que definas aquí se aplica al instante en la caja, la cocina y el salón.</p>
    <Feedback error={mutation.error} message={mutation.message}/>
    <div className="rest-config-grid">
      {card("Cobro", payment === "Al terminar" ? "Cobras al entregar" : "Cobras al tomar el pedido", `${payment === "Al terminar" ? "La comanda va a preparación y se cobra desde Pedidos." : "Se cobra antes de preparar el pedido."} Pedido nuevo: ${defaultService === "Llevar" ? "Para llevar" : "Comer aquí"}.`, () => setPanel("payment"), "rest-config-primary")}
      {card("Impuestos", `IGV ${taxRate}%`, taxRate === "10.5" ? "Ley 31556 · MYPE de restaurante y hotel acogida." : "Régimen general del IGV.", () => setPanel("tax"))}
      {linkCard("Salón y mesas", tables.length ? `${new Set(tables.map(table => value(table, "salon"))).size} ambientes · ${tables.length} mesas` : "Mostrador", tables.length ? "Administra ambientes, mesas y capacidad." : "La caja es la pantalla de trabajo. Crea el primer ambiente.", "/sys/restaurantesalon")}
      {card("Moneda", currency === "USD" ? "Dólares (US$)" : "Soles (S/)", currency === "USD" ? `Precios del catálogo convertidos a US$ · T.C. ${exchangeRate || "sin configurar"}` : exchangeRate ? `Catálogo PEN/USD · T.C. ${exchangeRate}` : "Precios PEN; configura T.C. para productos USD.", () => { setCurrencyDraft(currency); setPanel("currency"); })}
      {card("Jornada", closingLabel, "El día de trabajo y su numeración terminan a esta hora.", () => setPanel("day"))}
      {linkCard("Personalización del plato", `${groups.length} grupos de opciones`, `${notes.length ? `${notes.length} notas rápidas` : "Sin notas todavía"} · opciones de platos y avisos de cocina.`, "/sys/restauranteconfig/personalizacion")}
      {linkCard("Menús y combos", `${activeMenu ? "Carta activa" : "Sin menús"} · ${activeComboCount} combos`, "Paquetes a precio fijo donde el cliente elige: menú del día, menú ejecutivo, combos.", "/sys/restaurantecarta")}
      {card("Estaciones", destinations.length ? `${station} + ${destinations.length} destinos` : station, "Cada categoría puede salir en su propio ticket de preparación.", () => setPanel("stations"))}
      {statusCard("Sincronización en vivo", "Activa en este servidor", "Los cambios se notifican al instante a las sesiones abiertas. Cada usuario vuelve a cargar solo sus datos autorizados.")}
      {card("Delivery", deliveryEnabled ? "Pedidos a domicilio activos" : "Sin delivery", deliveryEnabled ? "Datos del cliente, envío, canal y seguimiento." : "La caja atiende solo «Aquí» y «Llevar».", () => setPanel("delivery"))}
      {card("Tablet compartida", setting("sharedTablet") === "Encendido" ? "PIN requerido" : "PIN desactivado", "Pide identificación al abrir mesa, enviar/anular un pedido o devolverlo a espera.", () => setPanel("staff"))}
      {linkCard("Usuarios y PIN", "Gestión de usuarios", "Configura PIN de 4 a 8 dígitos en cada colaborador con acceso a Restaurante.", "/sys/gestionuser")}
      {card("Comanda y precuenta", `Comanda: ${kitchenTicketTemplate} · Precuenta: ${prebillTemplate}`, `Papel ${kitchenTicketPaper} · precuenta ${prebillPaper} · precios unitarios ${prebillShowUnitPrices === "Sí" ? "visibles" : "ocultos"}.`, () => setPanel("ticket"))}
      {card("Impresoras", "Sin impresoras de red", "En pausa hasta contar con sincronización en vivo.", () => undefined, "rest-config-muted")}
    </div>
    {panel && <Dialog key={panel} title={panelTitle} onClose={() => !mutation.busy && setPanel(null)} busy={mutation.busy} className="rest-config-dialog">
      <form onSubmit={event => void submitPanel(event)}><div className="spec-dialog-body">
        {panel === "payment" && <><p className="spec-note">Elige si cobras al tomar el pedido o cuando termina la preparación.</p><label className="field">Momento de cobro<select name="payment" defaultValue={payment}><option value="Al pedir">Al tomar el pedido</option><option value="Al terminar">Al entregar</option></select></label><label className="field">Medio predeterminado<select name="paymentMethod" defaultValue={setting("paymentMethod") || "Efectivo"}><option>Efectivo</option><option>Tarjeta</option><option>Transferencia</option><option>Yape / Plin</option></select></label><label className="field">Tipo de pedido por defecto<select name="defaultService" defaultValue={defaultService}><option value="Aquí">Comer aquí</option><option value="Llevar">Para llevar</option></select></label><label className="field">Mesa en boleta o factura<select name="tableOnReceipt" defaultValue={setting("tableOnReceipt") || "Apagado"}><option>Apagado</option><option>Encendido</option></select><small>Al cobrar una mesa, agrega su nombre a la observación del comprobante.</small></label></>}
        {panel === "currency" && <><p className="spec-note">El costo promedio y el kardex se guardan en PEN. Los precios de venta pueden estar en PEN o USD; el tipo de cambio se usa para convertirlos al pedido y comprobante. Caja y reportes internos conservan PEN.</p><label className="field">Moneda de venta<select name="currency" value={currencyDraft} onChange={event => setCurrencyDraft(event.target.value)}><option value="PEN">Soles (S/)</option><option value="USD">Dólares (US$)</option></select></label><label className="field">Tipo de cambio<input name="exchangeRate" type="number" min="0.0001" max="1000000" step="0.0001" required={currencyDraft === "USD"} defaultValue={exchangeRate} placeholder="PEN por 1 USD"/><small>Ejemplo: 3.7500 significa S/ 3.75 por cada US$ 1. Se usa para precios USD y queda guardado en nuevos pedidos.</small></label></>}
        {panel === "tax" && <><p className="spec-note">La tasa queda guardada en cada pedido y se usa en el comprobante local de esta sucursal.</p><label className="field">Tasa de IGV<select name="taxRate" defaultValue={taxRate}><option value="18">18% · Régimen general</option><option value="10.5">10.5% · Ley 31556</option></select></label></>}
        {panel === "stations" && <><p className="spec-note">Cada pedido se separa por destino; lo que no tenga regla va a la estación principal.</p><label className="field">Estación principal<input name="station" required maxLength={120} defaultValue={station}/></label><label className="field">Estado «Preparando»<select name="preparationStages" defaultValue={setting("preparationStages") || "Apagado"}><option>Apagado</option><option>Encendido</option></select></label><label className="field">Destino por categoría<textarea name="categoryStations" rows={5} maxLength={4000} defaultValue={setting("categoryStations")} placeholder="Categoría=Estación"/><small>Una línea por categoría; por ejemplo: Bebidas=Barra. El destino del producto tiene prioridad.</small></label></>}
        {panel === "day" && <><p className="spec-note">Los pedidos de madrugada siguen contando para el mismo día de trabajo hasta la hora de cierre.</p><label className="field">Hora de cierre<select name="dayCloseHour" defaultValue={closeHour}>{[0, 1, 2, 3, 4, 5, 6].map(hour => { const key = `${String(hour).padStart(2, "0")}:00`; return <option key={key} value={key}>{hour === 0 ? "Medianoche" : `${hour}:00 a. m.`}</option>; })}</select></label></>}
        {panel === "delivery" && <><label className="field">Pedidos de delivery<select name="deliveryEnabled" defaultValue={deliveryEnabled ? "Encendido" : "Apagado"}><option>Apagado</option><option>Encendido</option></select></label><label className="field">¿Quién cobra el envío?<select name="deliveryFeePayer" defaultValue={setting("deliveryFeePayer") || "El restaurante"}><option>El restaurante</option><option>El repartidor</option></select></label><label className="field">Seguimiento de entrega<select name="deliveryTracking" defaultValue={setting("deliveryTracking") || "Apagado"}><option>Apagado</option><option>Encendido</option></select></label><label className="field">Al agregar a un delivery<select name="deliveryAddMode" defaultValue={setting("deliveryAddMode") || "Todo el delivery"}><option>Todo el delivery</option><option>Solo lo nuevo</option></select></label><label className="field">Canales del pedido<textarea name="deliveryChannels" rows={4} maxLength={2000} defaultValue={setting("deliveryChannels")} placeholder="Teléfono&#10;WhatsApp"/><small>Un canal por línea, hasta 20.</small></label></>}
        {panel === "staff" && <><p className="spec-note">Activa el control en dispositivos compartidos. Admins autenticados no necesitan PIN. Para colaboradores, la acción queda ligada a la persona cuyo PIN se valida.</p><label className="field">Control de tablet<select name="sharedTablet" defaultValue={setting("sharedTablet") || "Apagado"}><option>Apagado</option><option>Encendido</option></select></label><small>Antes de activarlo, configura un PIN en Gestión de Usuarios para cada colaborador que vaya a operar.</small></>}
        {panel === "ticket" && <><nav className="spec-tabs" aria-label="Tipo de ticket"><button type="button" className={ticketKind === "kitchen" ? "selected" : ""} onClick={() => setTicketKind("kitchen")}>Comanda · cocina y barra</button><button type="button" className={ticketKind === "prebill" ? "selected" : ""} onClick={() => setTicketKind("prebill")}>Precuenta · cuenta de mesa</button></nav>{ticketKind === "kitchen" ? <><p className="spec-note">Elige diseño y papel para las comandas agrupadas por estación.</p><label className="field">Diseño de comanda<select name="kitchenTicketTemplate" defaultValue={kitchenTicketTemplate}><option>Clásica</option><option>Letra grande</option><option>Enmarcada</option><option>Ahorra papel</option></select></label><label className="field">Ancho del papel<select name="kitchenTicketPaper" defaultValue={kitchenTicketPaper}><option>A4</option><option>Ticket 80 mm</option><option>Ticket 58 mm</option></select></label><label className="field">Mostrar precios en comandas<select name="kitchenTicketShowPrices" defaultValue={kitchenTicketShowPrices}><option>No</option><option>Sí</option></select></label><label className="field">Mensaje al pie<textarea name="ticketFooter" rows={3} maxLength={500} defaultValue={setting("ticketFooter")} placeholder="Comanda interna"/></label></> : <><p className="spec-note">La precuenta informa el consumo antes de pagar; no es comprobante de pago.</p><label className="field">Diseño de precuenta<select name="prebillTemplate" defaultValue={prebillTemplate}><option>Clásica</option><option>Con tu negocio</option><option>Para factura</option><option>Ahorra papel</option></select></label><label className="field">Ancho del papel<select name="prebillPaper" defaultValue={prebillPaper}><option>Ticket 80 mm</option><option>Ticket 58 mm</option></select></label><label className="field">Mostrar precio unitario<select name="prebillShowUnitPrices" defaultValue={prebillShowUnitPrices}><option>No</option><option>Sí</option></select><small>Los importes por línea y el total siempre aparecen.</small></label><label className="field">Mensaje al cierre<textarea name="prebillFooter" rows={3} maxLength={500} defaultValue={setting("prebillFooter") || "Precuenta informativa · No es comprobante de pago."} placeholder="Solicita tu boleta o factura al pagar"/></label></>}</>}
        <Feedback error={mutation.error}/>
      </div><footer><button type="button" className="btn" disabled={mutation.busy} onClick={() => setPanel(null)}>Cancelar</button><button className="btn primary" disabled={mutation.busy}>{mutation.busy ? "Guardando…" : "Guardar cambios"}</button></footer></form>
    </Dialog>}
  </section>;
}

function availableStock(product: Product) {
  if (product.unit.toLowerCase() === "servicio") return Infinity;
  return product.managesBatches ? product.batches.filter(batch => batch.expiresAt >= today()).reduce((sum, batch) => sum + batch.stock, 0) : product.stock;
}
function RestaurantPos({ state, onAction, currentUser, initialTableId = "" }: PageProps & Pick<Props, "currentUser">) {
  const restaurantSettings = getRecords(state, "restaurant-settings")[0];
  const defaultService = restaurantSettings?.data.defaultService === "Llevar" ? "Llevar" : "Aquí";
  const [query, setQuery] = useState(""), [category, setCategory] = useState(""), [cart, setCart] = useState<CartLine[]>([]), [name, setName] = useState(""), [service, setService] = useState(initialTableId ? "Aquí" : defaultService), [tableId, setTableId] = useState(initialTableId), [guests, setGuests] = useState(0), [notes, setNotes] = useState(""), [deliveryAddress, setDeliveryAddress] = useState(""), [deliveryPhone, setDeliveryPhone] = useState(""), [deliveryChannel, setDeliveryChannel] = useState(""), [deliveryFee, setDeliveryFee] = useState(0), [savedId, setSavedId] = useState<number | null>(null), [cartOpen, setCartOpen] = useState(false), [editingOptionsProductId, setEditingOptionsProductId] = useState<number | null>(null);
  const mutation = useRestaurantMutation(onAction, currentUser, state);
  const [comboCart, setComboCart] = useState<RestaurantComboCartLine[]>([]), [selectedComboId, setSelectedComboId] = useState<number | null>(null);
  const currency = restaurantSettings?.data.currency === "USD" ? "USD" : "PEN";
  const exchangeRate = Number(restaurantSettings?.data.exchangeRate || 0);
  const formatMoney = (amount: number) => currency === "USD" && exchangeRate <= 0 ? "Configura T.C." : restaurantMoney(amount, currency, exchangeRate);
  const productAmountInPEN = (product: Product, amount: number) => {
    if (product.priceCurrency === "USD" && exchangeRate <= 0) return null;
    return Math.round(convertCurrencyAmount(amount, product.priceCurrency || "PEN", "PEN", exchangeRate || 1) * 100) / 100;
  };
  const formatProductMoney = (product: Product, amount = product.price) => {
    const amountInPEN = productAmountInPEN(product, amount);
    return amountInPEN === null ? "Configura T.C." : formatMoney(amountInPEN);
  };
  const quickNotes = restaurantQuickNotes(restaurantSettings);
  const dishGroups = restaurantDishGroups(restaurantSettings);
  const chargeAtOrder = restaurantSettings?.data.payment === "Al pedir";
  const chargeMethod = String(restaurantSettings?.data.paymentMethod || "Efectivo");
  const deliveryEnabled = restaurantSettings?.data.deliveryEnabled === "Encendido";
  const deliveryChannels = String(restaurantSettings?.data.deliveryChannels || "").split(/\r?\n/).map(item => item.trim()).filter(Boolean);
  const feePayer = String(restaurantSettings?.data.deliveryFeePayer || "El restaurante");
  const chargedDeliveryFee = service === "Delivery" && feePayer === "El restaurante" ? deliveryFee : 0;
  const activeMenu = getRecords(state, "menu").find(record => record.status === "active" && record.data.kind !== "combo");
  const activeCombos = getRecords(state, "menu").filter(record => record.status === "active" && record.data.kind === "combo");
  const menuProductIds = Array.isArray(activeMenu?.data.productIds) ? activeMenu.data.productIds.filter((id): id is number => typeof id === "number") : [];
  const menuProducts = state.products.filter(product => product.active && !product.system && !product.exchangeProduct && productSupportsDirectSale(product.taxType) && (!activeMenu || menuProductIds.includes(product.id)));
  const taxPendingProducts = state.products.filter(product => product.active && !product.system && !product.exchangeProduct && !productSupportsDirectSale(product.taxType)).length;
  const products = menuProducts.filter(product => `${product.code} ${product.name}`.toLowerCase().includes(query.toLowerCase()) && (!category || String(product.categoryId) === category));
  const total = round(cart.reduce((sum, line) => sum + line.price * line.quantity + restaurantIcbperAmount(state.products.find(product => product.id === line.productId), line.quantity), 0) + comboCart.reduce((sum, line) => {
    const combo = getRecords(state, "menu").find(item => item.id === line.comboId);
    return sum + Number(combo?.data.price || 0) * line.quantity + comboIcbperAmount(line.selections, line.quantity, state.products);
  }, 0));
  const detractionProductIds = new Set([
    ...cart.map(line => line.productId),
    ...comboCart.flatMap(line => line.selections.flatMap(selection => selection.productIds)),
  ]);
  const detractionProductCount = state.products.filter(product => detractionProductIds.has(product.id) && Boolean(product.detraccionCode)).length;
  const tables = getRecords(state, "tables");
  const saved = getRecords(state, "orders").find(record => record.id === savedId);
  const editingOptionsProduct = state.products.find(product => product.id === editingOptionsProductId);
  const editingOptionsLine = cart.find(line => line.productId === editingOptionsProductId);
  const selectedCombo = activeCombos.find(combo => combo.id === selectedComboId);
  function add(product: Product) {
    setSavedId(null);
    const basePrice = productAmountInPEN(product, product.price);
    if (basePrice === null) return;
    setCart(lines => { const previous = lines.find(line => line.productId === product.id); if (previous) return lines.map(line => line.productId === product.id ? { ...line, quantity: round(line.quantity + 1) } : line); return [...lines, { productId: product.id, quantity: 1, price: basePrice, basePrice, quickNotes: [], dishOptions: [] }]; });
    if (!cart.some(line => line.productId === product.id) && dishGroupsForProduct(dishGroups, product).some(group => group.required)) setEditingOptionsProductId(product.id);
  }
  function toggleQuickNote(productId: number, note: QuickNote) {
    setCart(lines => lines.map(line => {
      if (line.productId !== productId) return line;
      const current = line.quickNotes || [];
      return { ...line, quickNotes: current.some(item => item.id === note.id) ? current.filter(item => item.id !== note.id) : [...current, note] };
    }));
  }
  function applyDishOptions(productId: number, selections: DishOptionSelection[]) {
    const product = state.products.find(item => item.id === productId);
    if (!product) return;
    const groups = dishGroupsForProduct(dishGroups, product);
    setCart(lines => lines.map(line => line.productId === productId ? { ...line, dishOptions: selections, price: round(Number(line.basePrice ?? line.price) + dishOptionTotal(groups, selections)) } : line));
    setEditingOptionsProductId(null);
  }
  const allLinesComplete = cart.every(line => { const product = state.products.find(item => item.id === line.productId); return !product || dishOptionsComplete(dishGroupsForProduct(dishGroups, product), line.dishOptions); });
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await mutation.run({ type: "module", operation: "save", module: "orders", branchId: state.activeBranchId, data: { clientName: name.trim() || "Consumidor final", tableId: tableId ? Number(tableId) : null, guests: guests || null, service, notes, deliveryAddress, deliveryPhone, deliveryChannel: deliveryChannel || deliveryChannels[0] || "Directo", deliveryFee, items: cart, combos: comboCart } }, chargeAtOrder ? "Pedido cobrado y enviado a preparación." : "Pedido guardado. Puedes cobrarlo al entregar.", result => { if (result.record) setSavedId(result.record.id); setCart([]); setComboCart([]); setNotes(""); setName(""); setService(defaultService); setTableId(""); setGuests(0); setDeliveryAddress(""); setDeliveryPhone(""); setDeliveryFee(0); setCartOpen(false); });
  }
  return <section className="specialized-page"><ModuleHeader title="POS Restaurante" icon={<Utensils size={21}/>} links={<><Link className="btn" href="/sys/restaurantecarta">Carta</Link><Link className="btn" href="/sys/restauranteconfig/personalizacion">Personalización</Link><Link className="btn" href="/sys/restaurantesalon">Salón</Link><Link className="btn" href="/sys/restaurantepedidos">Pedidos</Link><Link className="btn" href="/sys/restauranteconfig" aria-label="Configuración del restaurante"><Settings size={17}/></Link></>}/><Feedback error={mutation.error} message={mutation.message}/>{saved && <div className="spec-saved"><Check size={20}/><span>Pedido #{orderNumber(saved)} · {orderMoney(saved, number(saved, "total"))}{saved.data.saleId ? " · Cobrado" : ""}</span><Link className="btn primary" href={`/sys/restaurantepedidos?orderId=${saved.id}`}>{saved.data.saleId ? "Ver pedido" : "Ver y cobrar pedido"}</Link></div>}{activeMenu && <p className="spec-note">Carta activa: {value(activeMenu, "name")} · administra productos en <Link href="/sys/restaurantecarta">Carta Virtual</Link>.</p>}{taxPendingProducts > 0 && <p className="spec-tax-notice" role="status">Se excluyen {taxPendingProducts} producto(s) con afectación pendiente; ICBPER se suma aparte por bolsa.</p>}{detractionProductCount > 0 && <p className="spec-tax-notice" role="status">{detractionProductCount} producto(s) del pedido tienen código de detracción. Esta copia no calcula ni retiene el depósito SPOT; revisa el comprobante antes de cobrar.</p>}<div className="spec-pos"><div className="spec-catalog"><SearchField query={query} setQuery={setQuery} placeholder="Buscar producto o código…"/><nav className="spec-tabs" aria-label="Categorías"><button className={!category ? "selected" : ""} onClick={() => setCategory("")}>Todos <small>{menuProducts.length}</small></button>{state.categories.filter(item => menuProducts.some(product => product.categoryId === item.id)).map(item => <button className={category === String(item.id) ? "selected" : ""} key={item.id} onClick={() => setCategory(String(item.id))}>{item.name}</button>)}</nav><div className="spec-products">{products.map(product => <button className="spec-product" key={product.id} onClick={() => add(product)} disabled={mutation.busy || availableStock(product) <= (cart.find(line => line.productId === product.id)?.quantity || 0) || (product.priceCurrency === "USD" && exchangeRate <= 0)}><span className="spec-product-icon"><Utensils size={26}/></span><small>{product.code}</small><strong>{product.name}</strong><span>{formatProductMoney(product)}</span>{product.icbper && <small>+ {formatMoney(ICBPER_UNIT_RATE_PEN)} ICBPER / bolsa</small>}<small>{product.unit.toLowerCase() === "servicio" ? "Servicio" : `Disponible: ${availableStock(product)}`}</small></button>)}</div>{!products.length && <Empty icon={<Package size={34}/>}><p>{activeMenu ? "La carta activa no tiene productos disponibles para esta búsqueda." : "No hay productos para mostrar."}</p><Link className="btn" href={activeMenu ? "/sys/restaurantecarta" : "/sys/inventarioproducto/index"}>{activeMenu ? "Editar carta" : "Registrar productos"}</Link></Empty>}</div>{activeCombos.length > 0 && <section className="spec-combo-catalog"><h3>Combos</h3><div className="spec-products">{activeCombos.map(combo => <button type="button" className="spec-product" key={combo.id} onClick={() => { setSelectedComboId(combo.id); setSavedId(null); }}><span className="spec-product-icon"><Utensils size={24}/></span><small>Paquete · {Array.isArray(combo.data.groups) ? combo.data.groups.length : 0} grupos</small><strong>{value(combo, "name")}</strong><span>{formatMoney(Number(combo.data.price || 0))}</span><small>Precio fijo</small></button>)}</div></section>}<form className={`spec-cart panel ${cartOpen ? "mobile-open" : ""}`} onSubmit={save}><div className="spec-cart-heading"><h2>Pedido actual</h2><button type="button" className="icon-button spec-cart-close" onClick={() => setCartOpen(false)} aria-label="Cerrar pedido"><X size={20}/></button></div><label className="field">Cliente<input value={name} onChange={event => setName(event.target.value)} placeholder="Nombre del cliente…" maxLength={250}/></label><div className="spec-tabs"><button type="button" className={service === "Aquí" ? "selected" : ""} onClick={() => setService("Aquí")}>Aquí</button><button type="button" className={service === "Llevar" ? "selected" : ""} onClick={() => { setService("Llevar"); setTableId(""); setGuests(0); }}>Llevar</button>{deliveryEnabled && <button type="button" className={service === "Delivery" ? "selected" : ""} onClick={() => { setService("Delivery"); setTableId(""); setGuests(0); }}>Delivery</button>}</div>{service === "Delivery" && <div className="form-grid"><label className="field">Dirección de entrega *<textarea required value={deliveryAddress} onChange={event => setDeliveryAddress(event.target.value)} maxLength={500} placeholder="Dirección completa"/></label><label className="field">Celular *<input required type="tel" inputMode="tel" pattern="[0-9+() .-]{7,24}" value={deliveryPhone} onChange={event => setDeliveryPhone(event.target.value)} maxLength={24} placeholder="Teléfono de contacto"/></label><label className="field">Canal del pedido<select value={deliveryChannel || deliveryChannels[0] || "Directo"} onChange={event => setDeliveryChannel(event.target.value)}>{(deliveryChannels.length ? deliveryChannels : ["Directo"]).map(channel => <option key={channel}>{channel}</option>)}</select></label><label className="field">Costo de envío<input type="number" min="0" max="100000" step="0.01" value={currency === "USD" ? round(deliveryFee / exchangeRate) : deliveryFee} onChange={event => setDeliveryFee(currency === "USD" ? round(Number(event.target.value) * exchangeRate) : Number(event.target.value))}/><small>{feePayer === "El restaurante" ? "Se agrega al comprobante y lo cobra el restaurante." : "Se muestra en el despacho; lo cobra el repartidor."}</small></label></div>}{service === "Aquí" && <><label className="field">Mesa<select value={tableId} onChange={event => { setTableId(event.target.value); setGuests(0); }}><option value="">Sin mesa / venta rápida</option>{tables.map(table => <option key={table.id} value={table.id}>{value(table, "salon")} · {value(table, "name")}</option>)}</select></label>{tableId && <label className="field">Comensales<input aria-label="Comensales" type="number" min="1" max="100" step="1" value={guests || ""} onChange={event => setGuests(Number(event.target.value))} placeholder="Cantidad de personas"/></label>}</>}<div className="spec-cart-lines">{cart.map(line => {
  const product = state.products.find(item => item.id === line.productId);
  if (!product) return null;
  return <RestaurantCartLine key={line.productId} line={line} product={product} quickNotes={quickNotes} optionGroups={dishGroupsForProduct(dishGroups, product)} formatMoney={formatMoney} formatProductMoney={formatProductMoney}
    onToggleNote={note => toggleQuickNote(line.productId, note)}
    onDishOptions={() => setEditingOptionsProductId(line.productId)}
    onQuantity={quantity => setCart(lines => lines.map(item => item.productId === line.productId ? { ...item, quantity } : item))}
    onPrice={value => { const option = product.priceOptions?.find(item => String(item.id) === value); const basePrice = productAmountInPEN(product, option?.price ?? product.price) ?? 0; const groups = dishGroupsForProduct(dishGroups, product); setCart(lines => lines.map(item => item.productId === line.productId ? { ...item, priceOptionId: option?.id, priceOptionName: option?.name, basePrice, price: round(basePrice + dishOptionTotal(groups, item.dishOptions)) } : item)); }}
    onRemove={() => setCart(lines => lines.filter(item => item.productId !== line.productId))}/>;
})}{comboCart.map((line, index) => { const combo = getRecords(state, "menu").find(item => item.id === line.comboId); const groups = Array.isArray(combo?.data.groups) ? combo.data.groups as unknown as RestaurantComboGroup[] : []; const labels = line.selections.flatMap(selection => { const group = groups.find(item => item.id === selection.groupId); return selection.productIds.map(productId => `${group?.name || "Elección"}: ${state.products.find(item => item.id === productId)?.name || `#${productId}`}`); }); return <div className="spec-cart-line" key={`${line.comboId}-${index}`}><div><strong>{String(combo?.data.name || "Combo")}</strong><small>{labels.join(" · ")}</small>{comboIcbperAmount(line.selections, line.quantity, state.products) > 0 && <small>ICBPER: +{formatMoney(comboIcbperAmount(line.selections, line.quantity, state.products))}</small>}</div><input aria-label={`Cantidad de combo ${String(combo?.data.name || "Combo")}`} type="number" min="1" step="1" value={line.quantity} onChange={event => setComboCart(lines => lines.map((item, lineIndex) => lineIndex === index ? { ...item, quantity: Math.max(1, Number(event.target.value)) } : item))}/><strong>{formatMoney(Number(combo?.data.price || 0) * line.quantity + comboIcbperAmount(line.selections, line.quantity, state.products))}</strong><button type="button" className="icon-button" aria-label={`Quitar combo ${String(combo?.data.name || "Combo")}`} onClick={() => setComboCart(lines => lines.filter((_, lineIndex) => lineIndex !== index))}><Trash2 size={16}/></button></div>; })}{!cart.length && !comboCart.length && <p className="muted">Toca productos o combos para armar el pedido.</p>}</div><label className="field">Observación<textarea value={notes} onChange={event => setNotes(event.target.value)} maxLength={2000} placeholder="Indicaciones de preparación…"/></label><div className="spec-total"><span>Total · {cart.length + comboCart.length} productos/combos{chargedDeliveryFee > 0 ? ` + envío ${formatMoney(chargedDeliveryFee)}` : ""}</span><strong>{formatMoney(round(total + chargedDeliveryFee))}</strong></div><button className="btn primary" disabled={mutation.busy || (!cart.length && !comboCart.length) || !allLinesComplete}>{mutation.busy ? "Guardando…" : chargeAtOrder ? "Cobrar y enviar a preparación" : "Enviar a preparación"}<ChefHat size={19}/></button><p className="spec-note">{chargeAtOrder ? "Se cobrará al pedir mediante " + chargeMethod + "; si falla, no se guarda el pedido." : "El cobro al entregar registra la venta y descuenta stock."}</p></form></div><button className="spec-mobile-cart" onClick={() => setCartOpen(true)}><span>{cart.length + comboCart.length} · Ver pedido</span><strong>{formatMoney(total)}</strong></button>{selectedCombo && <RestaurantComboDialog combo={selectedCombo} products={state.products} formatMoney={formatMoney} formatProductMoney={formatProductMoney} onClose={() => setSelectedComboId(null)} onSave={selections => { setComboCart(lines => [...lines, { comboId: selectedCombo.id, quantity: 1, selections }]); setSelectedComboId(null); }}/>}{editingOptionsProduct && editingOptionsLine && <DishOptionsDialog formatMoney={formatMoney} groups={dishGroupsForProduct(dishGroups, editingOptionsProduct)} initial={editingOptionsLine.dishOptions || []} onClose={() => setEditingOptionsProductId(null)} onSave={selections => applyDishOptions(editingOptionsProduct.id, selections)}/>}{mutation.pinDialog}</section>;
}

function MenuPage({ state, onAction }: PageProps) {
  const allMenus = state.records.filter(record => record.module === "menu");
  const [view, setView] = useState<"menu" | "combo">("menu");
  const supportsCurrentView = (product: Product) => productSupportsDirectSale(product.taxType);
  const products = state.products.filter(product => product.active && !product.system && !product.exchangeProduct && supportsCurrentView(product)).sort((a, b) => a.name.localeCompare(b.name, "es"));
  const taxPendingProducts = state.products.filter(product => product.active && !product.system && !product.exchangeProduct && !supportsCurrentView(product)).length;
  const [editing, setEditing] = useState<ModuleRecord | "new" | null>(null), [archived, setArchived] = useState(false), [editingKind, setEditingKind] = useState<"menu" | "combo">("menu"), [comboGroups, setComboGroups] = useState<RestaurantComboGroup[]>([]);
  const mutation = useMutation(onAction);
  const restaurantSettings = getRecords(state, "restaurant-settings")[0];
  const currency = restaurantSettings?.data.currency === "USD" ? "USD" : "PEN";
  const exchangeRate = Number(restaurantSettings?.data.exchangeRate || 1);
  const formatMoney = (amount: number) => restaurantMoney(amount, currency, exchangeRate);
  const cartaExists = allMenus.some(menu => menu.data.kind !== "combo" && menu.status !== "archived");
  const menus = allMenus.filter(menu => (menu.data.kind === "combo") === (view === "combo") && (menu.status === "archived") === archived);
  const selectedIds = editing && editing !== "new" && Array.isArray(editing.data.productIds)
    ? editing.data.productIds.filter((id): id is number => typeof id === "number") : [];
  function beginEdit(record: ModuleRecord | "new") {
    const kind = record === "new" ? view : record.data.kind === "combo" ? "combo" : "menu";
    setEditingKind(kind);
    setComboGroups(record !== "new" && Array.isArray(record.data.groups) ? record.data.groups as unknown as RestaurantComboGroup[] : []);
    setEditing(record);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const productIds = form.getAll("productIds").map(value => Number(value));
    const current = editing && editing !== "new" ? editing : null;
    const displayPrice = Number(form.get("price") || 0);
    const price = currency === "USD" ? round(displayPrice * exchangeRate) : displayPrice;
    const result = await mutation.run({
      type: "module", module: "menu", operation: "save", ...(current ? { id: current.id } : {}),
      data: { kind: editingKind, name: String(form.get("name") || ""), description: String(form.get("description") || ""), ...(editingKind === "combo" ? { price, groups: comboGroups } : { productIds }) },
    }, editingKind === "combo" ? "Combo guardado." : "Carta guardada.");
    if (result) setEditing(null);
  }
  return <section className="specialized-page">
    <ModuleHeader title="Carta Virtual" icon={<Utensils size={21}/>} links={<Link className="btn" href="/sys/restaurante">Abrir punto de venta</Link>}>
      <button className="btn primary" disabled={view === "menu" && cartaExists} title={view === "menu" && cartaExists ? "Archiva la carta de esta sucursal antes de crear otra." : undefined} onClick={() => beginEdit("new")}><Plus size={17}/> {view === "combo" ? "Nuevo combo" : "Nueva carta"}</button>
    </ModuleHeader>
    <Feedback error={mutation.error} message={mutation.message}/>
    <p className="spec-note">Cada local admite una carta; al archivarla puedes crear otra. Los combos son paquetes a precio fijo donde el cliente elige opciones: menú del día, menú ejecutivo o combos. Cada componente consume inventario al cobrar.</p>{taxPendingProducts > 0 && <p className="spec-tax-notice" role="status">{taxPendingProducts} producto(s) activos quedan fuera de cartas, combos y POS Restaurante hasta integrar su cálculo tributario.</p>}
    <div className="spec-board-toolbar"><nav className="spec-tabs" aria-label="Cartas y combos"><button className={view === "menu" ? "selected" : ""} aria-pressed={view === "menu"} onClick={() => { setView("menu"); setArchived(false); }}>Cartas <small>{allMenus.filter(menu => menu.data.kind !== "combo" && menu.status !== "archived").length}</small></button><button className={view === "combo" ? "selected" : ""} aria-pressed={view === "combo"} onClick={() => { setView("combo"); setArchived(false); }}>Combos <small>{allMenus.filter(menu => menu.data.kind === "combo" && menu.status !== "archived").length}</small></button><button className={archived ? "selected" : ""} aria-pressed={archived} onClick={() => setArchived(true)}>Archivados <small>{allMenus.filter(menu => (menu.status === "archived") === true && (view === "combo" ? menu.data.kind === "combo" : menu.data.kind !== "combo")).length}</small></button></nav></div>
    <div className="spec-resource-grid">{menus.map(menu => {
      const ids = Array.isArray(menu.data.productIds) ? menu.data.productIds.filter((id): id is number => typeof id === "number") : [];
      const names = ids.map(id => state.products.find(product => product.id === id)?.name).filter((name): name is string => Boolean(name));
      const groups = Array.isArray(menu.data.groups) ? menu.data.groups as unknown as RestaurantComboGroup[] : [];
      return <article className="panel spec-resource-card" key={menu.id}>
        <header><strong>{value(menu, "name")}</strong><Status status={menu.status}/></header>
        {archived && <small className="spec-note">Estado previo: {labels[String(menu.data.archivedFromStatus || "draft")] || String(menu.data.archivedFromStatus || "Borrador")}</small>}
        {value(menu, "description") && <p>{value(menu, "description")}</p>}
        <p><span>{view === "combo" ? "Precio fijo" : "Productos"}</span><b>{view === "combo" ? formatMoney(Number(menu.data.price || 0)) : names.length}</b></p>
        <small className="spec-menu-product-names">{view === "combo" ? groups.map(group => `${group.name}: ${group.productIds.map(id => state.products.find(product => product.id === id)?.name || `#${id}`).join(" / ")}`).join(" · ") : names.join(" · ") || "Sin productos asignados"}</small>
        <div className="spec-card-actions">
          {archived ? <button className="btn" disabled={mutation.busy} onClick={() => void mutation.run({ type: "module", module: "menu", operation: "restore", id: menu.id }, view === "combo" ? "Combo restaurado." : "Carta restaurada.")}>Restaurar</button> : <>
            <button className="btn" onClick={() => beginEdit(menu)}>Editar</button>
            {menu.status !== "active" && <button className="btn primary" disabled={mutation.busy || (view === "menu" && !names.length) || (view === "combo" && !groups.length)} onClick={() => mutation.run({ type: "module", module: "menu", operation: "transition", id: menu.id, status: "active" }, view === "combo" ? "Combo disponible en el POS." : "Carta activada en el POS.")}>Activar</button>}
            {menu.status === "active" && <button className="btn" disabled={mutation.busy} onClick={() => mutation.run({ type: "module", module: "menu", operation: "transition", id: menu.id, status: "draft" }, view === "combo" ? "Combo pausado." : "Carta desactivada.")}>Desactivar</button>}
            <button className="btn" disabled={mutation.busy} onClick={() => mutation.run({ type: "module", module: "menu", operation: "archive", id: menu.id }, view === "combo" ? "Combo archivado." : "Carta archivada.")}>Archivar</button>
          </>}
        </div>
      </article>;
    })}</div>
    {!menus.length && <Empty icon={<Utensils size={36}/>}><p>{archived ? "No hay registros archivados." : view === "combo" ? "Aún no hay combos configurados." : "Aún no hay cartas configuradas."}</p>{!archived && <button className="btn primary" onClick={() => beginEdit("new")}>{view === "combo" ? "Crear primer combo" : "Crear primera carta"}</button>}</Empty>}
    {editing && <Dialog title={editing === "new" ? view === "combo" ? "Nuevo combo" : "Nueva carta" : `Editar ${value(editing, "name")}`} onClose={() => setEditing(null)} busy={mutation.busy} wide>
      <form className="spec-menu-editor" onSubmit={save}>
        <div className="spec-dialog-body">
          <label className="field">Nombre de la carta<input name="name" required maxLength={120} defaultValue={editing === "new" ? "" : value(editing, "name")}/></label>
          <label className="field">Descripción<textarea name="description" maxLength={2000} defaultValue={editing === "new" ? "" : value(editing, "description")}/></label>
          {editingKind === "combo" ? <><label className="field">Precio fijo ({currency === "USD" ? "US$" : "S/"})<input name="price" type="number" min="0.01" step="0.01" required defaultValue={editing === "new" ? "" : currency === "USD" ? round(Number(editing.data.price || 0) / exchangeRate) : Number(editing.data.price || 0)}/><small>El valor se guarda en PEN. Cada producto elegido consume inventario; precio se distribuye según valor actual de cada producto.</small></label><div className="spec-combo-groups"><div className="spec-combo-toolbar"><h3>Grupos de elección</h3><button type="button" className="btn" onClick={() => setComboGroups(groups => [...groups, { id: `group-${Date.now()}-${groups.length}`, name: "", required: true, selectionMode: "single", productIds: [] }])}><Plus size={15}/> Agregar grupo</button></div>{comboGroups.map((group, index) => <fieldset className="spec-menu-products" key={group.id}><legend>Grupo {index + 1}</legend><div className="form-grid"><label className="field">Nombre<input required maxLength={80} value={group.name} onChange={event => setComboGroups(groups => groups.map(item => item.id === group.id ? { ...item, name: event.target.value } : item))}/></label><label className="field">Elección<select value={group.selectionMode} onChange={event => setComboGroups(groups => groups.map(item => item.id === group.id ? { ...item, selectionMode: event.target.value as "single" | "multiple" } : item))}><option value="single">Una opción</option><option value="multiple">Una o más opciones</option></select></label><label><input type="checkbox" checked={group.required} onChange={event => setComboGroups(groups => groups.map(item => item.id === group.id ? { ...item, required: event.target.checked } : item))}/> Obligatorio</label></div><div className="spec-menu-products">{products.map(product => <label key={product.id}><input type="checkbox" checked={group.productIds.includes(product.id)} onChange={event => setComboGroups(groups => groups.map(item => item.id === group.id ? { ...item, productIds: event.target.checked ? [...item.productIds, product.id] : item.productIds.filter(id => id !== product.id) } : item))}/><span><strong>{product.name}</strong><small>{product.code} · {moneyInCurrency(product.price, product.priceCurrency || "PEN")}</small></span></label>)}</div><button type="button" className="btn small" onClick={() => setComboGroups(groups => groups.filter(item => item.id !== group.id))}>Quitar grupo</button></fieldset>)}</div></> : <fieldset className="spec-menu-products"><legend>Productos disponibles en el POS</legend>
            {!products.length && <p className="muted">Registra productos en Inventario antes de configurar la carta.</p>}
            {products.map(product => <label key={product.id}><input type="checkbox" name="productIds" value={product.id} defaultChecked={selectedIds.includes(product.id)}/><span><strong>{product.name}</strong><small>{product.code} · {formatMoney(product.price)}</small></span></label>)}
          </fieldset>}
        </div>
        <footer><button type="button" className="btn" disabled={mutation.busy} onClick={() => setEditing(null)}>Cancelar</button><button className="btn primary" disabled={mutation.busy || !products.length}>{mutation.busy ? "Guardando…" : editingKind === "combo" ? "Guardar combo" : "Guardar carta"}</button></footer>
      </form>
    </Dialog>}
  </section>;
}

type GuideItem = { productId: number; code: string; name: string; unit: string; quantity: number; unitWeightKg?: number };
type GuideVehicle = { plate: string; vehicleCard: string };
type GuideDriver = { documentType: string; document: string; name: string; lastName: string; license: string };
type GuideAttachment = { id: number; name: string; mediaType: string; size: number; createdAt: string };
const guideFields = MODULES.find(module => module.key === "guides")?.fields || [];
const carrierGuideFields: FieldDef[] = [
  ...guideFields.filter(field => field.key !== "reason").map(field => field.key === "weightUnit"
    ? { ...field, options: ["KGM", "TNE"] }
    : field.key === "vehicleCard"
      ? { ...field, label: "TUC o certificado de habilitación" }
    : ["transportCompany", "transportDocument", "plate", "vehicleCard", "driverDocumentType", "driverDocument", "driverName", "driverLastName", "license"].includes(field.key)
      ? { ...field, required: true }
      : field),
  { key: "senderDocumentType", label: "Tipo de documento del remitente", type: "select", required: true, options: ["RUC", "DNI", "CE"] },
  { key: "senderDocument", label: "Documento del remitente", type: "text", required: true },
  { key: "senderName", label: "Nombre o razón social del remitente", type: "text", required: true },
  { key: "freightPayer", label: "Quién paga el flete", type: "select", required: true, options: ["El remitente", "El destinatario", "Otro"] },
  { key: "carrierMtcRegistry", label: "Registro MTC de la empresa transportista", type: "text" },
  { key: "carrierAuthorization", label: "Autorización especial de la empresa", type: "text" },
  { key: "carrierAuthorizationNumber", label: "Número de autorización especial", type: "text" },
  { key: "originLatitude", label: "Latitud del punto de partida (opcional)", type: "number", min: -90, max: 90 },
  { key: "originLongitude", label: "Longitud del punto de partida (opcional)", type: "number", min: -180, max: 180 },
  { key: "destinationLatitude", label: "Latitud del punto de llegada (opcional)", type: "number", min: -90, max: 90 },
  { key: "destinationLongitude", label: "Longitud del punto de llegada (opcional)", type: "number", min: -180, max: 180 },
  { key: "referenceDocuments", label: "Documentos relacionados", type: "textarea" },
  { key: "goodsAnnotation", label: "Anotación sobre los bienes", type: "textarea" },
];
const guideSections = [
  { title: "Opciones del documento y destinatario", fields: ["name", "reason", "date", "transferDate", "clientName", "documentType", "document", "email"] },
  { title: "Ruta del traslado", fields: ["originCode", "origin", "originDistrict", "destination", "destinationDistrict", "destinationBranchId"] },
  { title: "Transporte", fields: ["transport", "transportCompany", "transportDocument", "plate", "vehicleCard", "driverDocumentType", "driverDocument", "driverName", "driverLastName", "license"] },
  { title: "Peso y paquetes", fields: ["weight", "weightUnit", "packages", "notes"] },
];
const carrierGuideSections = [
  { title: "Datos del traslado y remitente", fields: ["name", "date", "transferDate", "senderDocumentType", "senderDocument", "senderName"] },
  { title: "Destinatario y ruta", fields: ["clientName", "documentType", "document", "email", "originCode", "origin", "originDistrict", "originLatitude", "originLongitude", "destination", "destinationDistrict", "destinationLatitude", "destinationLongitude"] },
  { title: "Transportista y vehículo principal", fields: ["transportCompany", "transportDocument", "carrierMtcRegistry", "carrierAuthorization", "carrierAuthorizationNumber", "plate", "vehicleCard", "driverDocumentType", "driverDocument", "driverName", "driverLastName", "license"] },
  { title: "Flete, peso y documentos", fields: ["freightPayer", "weight", "weightUnit", "packages", "referenceDocuments", "goodsAnnotation", "notes"] },
];
type CarrierConditions = { emptyVehicleReturn: boolean; emptyContainersReturn: boolean; transshipmentScheduled: boolean; totalGoodsTransfer: boolean; subcontracted: boolean };
const carrierConditionLabels: { key: keyof CarrierConditions; label: string }[] = [
  { key: "emptyVehicleReturn", label: "Retorno de vehículo vacío" },
  { key: "emptyContainersReturn", label: "Retorno de envases vacíos" },
  { key: "transshipmentScheduled", label: "Trasbordo programado" },
  { key: "totalGoodsTransfer", label: "Traslado total de los bienes" },
  { key: "subcontracted", label: "Transporte subcontratado" },
];
const guideItems = (record: ModuleRecord): GuideItem[] => Array.isArray(record.data.items) ? record.data.items as unknown as GuideItem[] : [];
function guideVehicles(record: ModuleRecord | null): GuideVehicle[] {
  const source = record?.data.vehicles;
  if (!Array.isArray(source)) return [];
  return source.flatMap((value: JsonValue): GuideVehicle[] => value && typeof value === "object" && !Array.isArray(value) ? [{ plate: typeof value.plate === "string" ? value.plate : "", vehicleCard: typeof value.vehicleCard === "string" ? value.vehicleCard : "" }] : []);
}
function guideDrivers(record: ModuleRecord | null): GuideDriver[] {
  const source = record?.data.drivers;
  if (!Array.isArray(source)) return [];
  return source.flatMap((value: JsonValue): GuideDriver[] => value && typeof value === "object" && !Array.isArray(value) ? [{ documentType: typeof value.documentType === "string" ? value.documentType : "DNI", document: typeof value.document === "string" ? value.document : "", name: typeof value.name === "string" ? value.name : "", lastName: typeof value.lastName === "string" ? value.lastName : "", license: typeof value.license === "string" ? value.license : "" }] : []);
}

function guidePreparationIssues(record: ModuleRecord, items: GuideItem[]) {
  const isCarrier = record.data.documentRole === "carrier";
  const fields = isCarrier ? carrierGuideFields : guideFields;
  const issues = fields.flatMap(field => {
    if (!field.required) return [];
    if (field.key === "destination" && !isCarrier) return [];
    const value = record.data[field.key];
    const missing = value === undefined || value === null || (typeof value === "string" && !value.trim());
    if (missing) return [field.label];
    if (field.type === "number" && (!Number.isFinite(Number(value)) || Number(value) < (field.min ?? 0) || (field.max !== undefined && Number(value) > field.max))) return [field.label];
    return [];
  });
  const document = String(record.data.document || "");
  const documentType = String(record.data.documentType || "RUC");
  const validIdentity = (type: string, value: string) => type === "RUC" ? /^\d{11}$/.test(value) : type === "DNI" ? /^\d{8}$/.test(value) : type === "CE" && /^[a-zA-Z0-9]{5,20}$/.test(value);
  if (!["RUC", "DNI", "CE"].includes(documentType)) issues.push("Tipo de documento del destinatario");
  if (document && !validIdentity(documentType, document)) issues.push("Documento del destinatario");
  const senderDocument = String(record.data.senderDocument || "");
  const senderDocumentType = String(record.data.senderDocumentType || "RUC");
  if (isCarrier && !["RUC", "DNI", "CE"].includes(senderDocumentType)) issues.push("Tipo de documento del remitente");
  if (isCarrier && senderDocument && !validIdentity(senderDocumentType, senderDocument)) issues.push("Documento del remitente");
  if (!items.length) issues.push("Productos a trasladar");
  if (!isCarrier && !String(record.data.destination || "").trim() && !String(record.data.destinationDistrict || "").trim() && !String(record.data.destinationDistrictUbigeo || "").trim()) issues.push("Dirección o distrito de llegada");
  if (isCarrier && (!record.data.originDistrictUbigeo || !record.data.destinationDistrictUbigeo)) issues.push("UBIGEO de partida y llegada");
  if (!isCarrier && record.data.transport === "Privado" && record.data.smallVehicle !== true && (!record.data.plate || !record.data.driverDocument || !record.data.driverName || !record.data.driverLastName || !record.data.license)) issues.push("Vehículo y conductor principal");
  if (!isCarrier && record.data.transport === "Público" && (!record.data.transportCompany || !record.data.transportDocument)) issues.push("Empresa transportista y RUC");
  if (record.data.transportDocument && !/^\d{11}$/.test(String(record.data.transportDocument))) issues.push("RUC de la empresa transportista");
  const checkPrimaryVehicle = isCarrier || record.data.smallVehicle !== true;
  const mainPlate = checkPrimaryVehicle ? String(record.data.plate || "").trim().toUpperCase() : "";
  if (mainPlate && !/^[A-Z0-9]{6,8}$/.test(mainPlate)) issues.push("Placa del vehículo principal");
  const mainCard = checkPrimaryVehicle ? String(record.data.vehicleCard || "").trim() : "";
  if (mainCard && !/^[a-zA-Z0-9]{10,15}$/.test(mainCard)) issues.push("TUC o tarjeta del vehículo principal");
  const mainDriverDocument = checkPrimaryVehicle ? String(record.data.driverDocument || "").trim() : "";
  const mainDriverDocumentType = String(record.data.driverDocumentType || "");
  if (checkPrimaryVehicle && mainDriverDocumentType && !["DNI", "RUC", "CE"].includes(mainDriverDocumentType)) issues.push("Tipo de documento del conductor principal");
  if (mainDriverDocument && !validIdentity(mainDriverDocumentType, mainDriverDocument)) issues.push("Documento del conductor principal");
  const mainLicense = checkPrimaryVehicle ? String(record.data.license || "").trim().toUpperCase() : "";
  if (mainLicense && !/^[A-Z0-9]{9,10}$/.test(mainLicense)) issues.push("Licencia del conductor principal");
  const vehicleRows = record.data.smallVehicle === true && !isCarrier ? [] : guideVehicles(record);
  const seenPlates = new Set(mainPlate ? [mainPlate] : []);
  if (vehicleRows.some(vehicle => {
    const plate = vehicle.plate.trim().toUpperCase(), card = vehicle.vehicleCard.trim();
    const duplicate = Boolean(plate && seenPlates.has(plate));
    if (plate) seenPlates.add(plate);
    return !plate || !/^[A-Z0-9]{6,8}$/.test(plate) || duplicate || Boolean(card && !/^[a-zA-Z0-9]{10,15}$/.test(card));
  })) issues.push("Vehículos secundarios (placa, TUC y duplicados)");
  const driverRows = record.data.smallVehicle === true && !isCarrier ? [] : guideDrivers(record);
  const seenDrivers = new Set(mainDriverDocument ? [mainDriverDocument] : []);
  if (driverRows.some(driver => {
    const type = driver.documentType || "DNI", identity = driver.document.trim(), license = driver.license.trim().toUpperCase();
    const duplicate = Boolean(identity && seenDrivers.has(identity));
    if (identity) seenDrivers.add(identity);
    return !identity || !validIdentity(type, identity) || duplicate || !driver.name.trim() || !driver.lastName.trim() || !/^[A-Z0-9]{9,10}$/.test(license);
  })) issues.push("Conductores secundarios (documento, licencia y duplicados)");
  if (isCarrier && items.some(item => item.unitWeightKg !== undefined) && items.some(item => item.unitWeightKg === undefined)) issues.push("Peso unitario de todos los productos");
  if (record.data.reason === "Traslado entre establecimientos" && !record.data.destinationBranchId) issues.push("Sucursal de destino");
  return [...new Set(issues)];
}

function GuidesPage({ state, onAction, transportistaMode = false, initialGuideId }: PageProps & { transportistaMode?: boolean; initialGuideId?: string }) {
  const [query, setQuery] = useState(""), [archived, setArchived] = useState(false), [editing, setEditing] = useState<ModuleRecord | "new" | null>(null);
  const [viewingId, setViewingId] = useState<number | null>(() => {
    if (!initialGuideId || !/^\d+$/.test(initialGuideId)) return null;
    const guideId = Number(initialGuideId);
    if (!Number.isSafeInteger(guideId) || guideId <= 0) return null;
    return state.records.find(record => record.module === "guides" && record.id === guideId && record.status !== "archived" && (record.data.documentRole === "carrier") === transportistaMode)?.id || null;
  });
  const viewing = viewingId === null ? null : state.records.find(record => record.module === "guides" && record.id === viewingId && record.status !== "archived" && (record.data.documentRole === "carrier") === transportistaMode) || null;
  const mutation = useMutation(onAction);
  const records = state.records.filter(record => record.module === "guides" && (record.status === "archived") === archived)
    .filter(record => (record.data.documentRole === "carrier") === transportistaMode)
    .filter(record => `${record.data.number || ""} ${Object.values(record.data).join(" ")}`.toLowerCase().includes(query.toLowerCase()));
  const fields = transportistaMode ? carrierGuideFields : guideFields;
  const otherGuideHref = transportistaMode ? "/sys/guiaderemision" : "/sys/guiatransportista";
  return <section className="specialized-page">
    <ModuleHeader title={transportistaMode ? "Guía Transportista" : "Crear Guía de Remisión"} icon={<Truck size={21}/>} links={<><Link className="btn" href={otherGuideHref}>{transportistaMode ? "Guía de Remisión" : "Guía Transportista"}</Link><Link className="btn" href="/sys/inventarioproducto/index">Inventario</Link></>}>
      {!archived && <button className="btn primary" onClick={() => setEditing("new")}><Plus size={17}/>{transportistaMode ? "Nueva guía transportista" : "Nueva guía"}</button>}
    </ModuleHeader>
    <Feedback error={mutation.error} message={mutation.message}/>
    <p className="spec-note">{transportistaMode ? "Borrador local del transportista: registra remitente, destinatario, ruta, bienes, vehículos y conductores. No se emite ni envía a SUNAT." : "Preparar una guía de traslado actualiza ambos inventarios y sus kardex. La guía sigue siendo local; no se envía a SUNAT."}</p>
    <div className="spec-board-toolbar"><SearchField query={query} setQuery={setQuery} placeholder="Buscar número, destinatario o destino…"/><button className="btn" onClick={() => setArchived(!archived)}>{archived ? "Ver vigentes" : "Ver archivadas"}</button><span>{records.length} guías</span></div>
    <div className="spec-resource-grid">{records.map(record => {
      const items = guideItems(record);
      const preparationIssues = record.status === "draft" ? guidePreparationIssues(record, items) : [];
      return <article className="panel spec-resource-card spec-guide-card" key={record.id}>
        <header><strong>{value(record, "number") || `GR local #${record.id}`}</strong><Status status={record.status}/></header>
        <p><span>Destinatario</span><b>{value(record, "clientName")}</b></p>
        <p><span>Traslado</span><b>{dateLabel(value(record, "transferDate"))}</b></p>
        <p><span>Destino</span><b>{value(record, "destination")}</b></p>
        <p><span>Transporte</span><b>{value(record, "transport")} · {guideVehicles(record).length + 1} vehículos · {guideDrivers(record).length + 1} conductores</b></p>
        {value(record, "destinationBranchId") && <p><span>Sucursal destino</span><b>{state.branches.find(branch => branch.id === value(record, "destinationBranchId"))?.name || value(record, "destinationBranchId")}</b></p>}
        <p><span>Detalle</span><b>{items.length} productos · {number(record, "packages")} bultos</b></p>
        {record.status === "draft" && preparationIssues.length > 0 && <p className="spec-note" role="status">Hay {preparationIssues.length} datos pendientes o inválidos para preparar: {preparationIssues.join(" · ")}</p>}
        <div className="spec-card-actions">
          {archived ? <button className="btn" disabled={mutation.busy} onClick={() => mutation.run({ type: "module", module: "guides", operation: "restore", id: record.id }, "Guía restaurada.")}>Restaurar</button> : <>
            <button className="btn" onClick={() => setViewingId(record.id)}>Ver detalle</button>
            {record.status === "draft" && <><button className="btn" onClick={() => setEditing(record)}>Editar</button><button className="btn primary" disabled={mutation.busy || preparationIssues.length > 0} title={preparationIssues.length ? `Completa o corrige: ${preparationIssues.join(", ")}` : "Preparar borrador local"} onClick={() => mutation.run({ type: "module", module: "guides", operation: "transition", id: record.id, status: "prepared" }, record.data.reason === "Traslado entre establecimientos" ? "Guía preparada; inventario transferido." : "Guía preparada localmente.")}>Preparar</button><button className="btn" disabled={mutation.busy} onClick={() => mutation.run({ type: "module", module: "guides", operation: "archive", id: record.id }, "Borrador archivado.")}>Archivar</button></>}
          </>}
        </div>
      </article>;
    })}</div>
    {!records.length && <Empty icon={<Truck size={36}/>}><p>{archived ? "No hay guías archivadas." : transportistaMode ? "Aún no hay guías de transportista." : "Aún no hay guías de remisión."}</p>{!archived && <button className="btn primary" onClick={() => setEditing("new")}>{transportistaMode ? "Crear primera guía" : "Crear primera guía"}</button>}</Empty>}
    {editing && <GuideEditor key={`${editing === "new" ? "new" : editing.id}-${transportistaMode ? "carrier" : "sender"}`} state={state} onAction={onAction} record={editing} onClose={() => setEditing(null)} transportistaMode={transportistaMode}/>}
    {viewing && <Dialog title={value(viewing, "number") || `Guía local #${viewing.id}`} onClose={() => setViewingId(null)} wide><div className="spec-dialog-body">
      <div className="spec-guide-details">{fields.map(field => <p key={field.key}><span>{field.label}</span><strong>{field.ref === "branches" ? state.branches.find(branch => branch.id === value(viewing, field.key))?.name || "—" : field.type === "date" ? dateLabel(value(viewing, field.key)) : value(viewing, field.key) || "—"}</strong></p>)}</div>
      {transportistaMode && <div className="spec-guide-details">{carrierConditionLabels.map(condition => <p key={condition.key}><span>{condition.label}</span><strong>{viewing.data[condition.key] === true ? "Sí" : "No"}</strong></p>)}</div>}
      {(guideVehicles(viewing).length > 0 || guideDrivers(viewing).length > 0) && <div className="spec-guide-details"><p><span>Vehículos secundarios</span><strong>{guideVehicles(viewing).map(vehicle => `${vehicle.plate}${vehicle.vehicleCard ? ` · TUC ${vehicle.vehicleCard}` : ""}`).join("; ") || "—"}</strong></p><p><span>Conductores secundarios</span><strong>{guideDrivers(viewing).map(driver => `${driver.name} ${driver.lastName} · ${driver.document} · licencia ${driver.license}`).join("; ") || "—"}</strong></p></div>}
      <h3>Productos transportados</h3><GuideLines items={guideItems(viewing)} transportistaMode={transportistaMode}/>
      <GuideAttachmentsPanel guideId={viewing.id} warehouseId={state.activeWarehouseId} editable={false}/>
      <p className="spec-note">Registro local de apoyo; no es guía electrónica autorizada. {transportistaMode ? "Las guías del transportista no cambian el inventario local." : viewing.data.stockTransferredAt ? "El traslado de inventario quedó aplicado." : "El inventario solo cambia si se prepara como traslado entre sucursales."}</p>
    </div><footer><button className="btn" onClick={() => setViewingId(null)}>Cerrar</button></footer></Dialog>}
  </section>;
}

function GuideEditor({ state, onAction, record, onClose, transportistaMode = false }: PageProps & { record: ModuleRecord | "new"; onClose: () => void; transportistaMode?: boolean }) {
  const existing = record !== "new" ? record : null;
  const formFields = transportistaMode ? carrierGuideFields : guideFields;
  const formSections = transportistaMode ? carrierGuideSections : guideSections;
  const [items, setItems] = useState<GuideItem[]>(existing ? guideItems(existing) : []), [productId, setProductId] = useState(""), [quantity, setQuantity] = useState(1);
  const [vehicles, setVehicles] = useState<GuideVehicle[]>(() => guideVehicles(existing)), [drivers, setDrivers] = useState<GuideDriver[]>(() => guideDrivers(existing));
  const [smallVehicle, setSmallVehicle] = useState(existing?.data.smallVehicle === true);
  const [notesLength, setNotesLength] = useState(() => String(existing?.data.notes || "").length);
  const [carrierWeightUnit, setCarrierWeightUnit] = useState(existing?.data.weightUnit === "TNE" ? "TNE" : "KGM");
  const [manualCarrierWeight, setManualCarrierWeight] = useState(existing ? String(existing.data.weight ?? "") : "");
  const [carrierConditions, setCarrierConditions] = useState<CarrierConditions>(() => Object.fromEntries(carrierConditionLabels.map(({ key }) => [key, existing?.data[key] === true])) as CarrierConditions);
  const [importMessage, setImportMessage] = useState(""), [importError, setImportError] = useState("");
  const [draftId, setDraftId] = useState<number | null>(existing?.id ?? null), [pendingAttachments, setPendingAttachments] = useState<File[]>([]), [attachmentError, setAttachmentError] = useState(""), [uploadingAttachments, setUploadingAttachments] = useState(false);
  const mutation = useMutation(onAction);
  const products = state.products.filter(product => product.active && !product.system && !product.exchangeProduct && product.unit.toLowerCase() !== "servicio").sort((a, b) => a.name.localeCompare(b.name, "es"));
  const selectedProduct = products.find(product => product.id === Number(productId));
  const defaults: Record<string, string> = { name: transportistaMode ? "Guía Transportista" : "Guía de remisión", reason: "Venta", documentType: "RUC", senderDocumentType: "RUC", senderDocument: state.settings.document, senderName: state.settings.name, transport: transportistaMode ? "Público" : "Privado", transportCompany: transportistaMode ? state.settings.name : "", transportDocument: transportistaMode ? state.settings.document : "", originCode: "0000", origin: state.settings.address, weightUnit: transportistaMode ? "KGM" : "Kilos (KGM)", freightPayer: "El remitente" };
  function addItem() {
    const product = products.find(item => item.id === Number(productId));
    if (!product || quantity <= 0) return;
    setItems(current => {
      const previous = current.find(item => item.productId === product.id);
      return previous ? current.map(item => item.productId === product.id ? { ...item, quantity: roundQuantity(item.quantity + quantity) } : item) : [...current, { productId: product.id, code: product.code, name: product.name, unit: product.unit, quantity: roundQuantity(quantity), ...(transportistaMode && product.weightKg ? { unitWeightKg: product.weightKg } : {}) }];
    });
    setProductId(""); setQuantity(1);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget), data: RecordData = { items };
    for (const field of formFields) {
      const raw = form.get(field.key);
      data[field.key] = field.type === "number" ? raw === null || raw === "" ? null : Number(raw) : String(raw || "");
    }
    data.originDistrictUbigeo = String(form.get("originDistrictUbigeo") || "");
    data.destinationDistrictUbigeo = String(form.get("destinationDistrictUbigeo") || "");
    data.vehicles = vehicles;
    data.drivers = drivers;
    data.smallVehicle = smallVehicle;
    data.documentRole = transportistaMode ? "carrier" : "sender";
    if (transportistaMode) {
      data.reason = "Otros";
      for (const condition of carrierConditionLabels) data[condition.key] = carrierConditions[condition.key];
    }
    const result = await mutation.run({ type: "module", module: "guides", operation: "save", allowIncompleteGuideDraft: true, ...(draftId ? { id: draftId } : {}), data }, "Borrador de guía guardado.");
    const saved = result?.record;
    if (!saved) return;
    setDraftId(saved.id);
    setAttachmentError("");
    if (pendingAttachments.length) {
      setUploadingAttachments(true);
      const failed: File[] = [];
      let firstError = "";
      for (const file of pendingAttachments) {
        const formData = new FormData(); formData.set("file", file);
        try {
          const response = await fetch(`/api/guides/${saved.id}/attachments?warehouseId=${encodeURIComponent(state.activeWarehouseId)}`, { method: "POST", body: formData });
          if (!response.ok) { const payload = await response.json() as { error?: string }; failed.push(file); firstError ||= payload.error || "No se pudo guardar un adjunto."; }
        } catch { failed.push(file); firstError ||= "No se pudo conectar para guardar los adjuntos."; }
      }
      setPendingAttachments(failed);
      setUploadingAttachments(false);
      if (failed.length) { setAttachmentError(`${firstError} El borrador quedó guardado; vuelve a intentar los archivos pendientes.`); return; }
    }
    onClose();
  }
  async function importProducts(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget, file = input.files?.[0];
    if (!file) return;
    setImportMessage(""); setImportError("");
    try {
      if (file.size > 5_000_000) throw new Error("El archivo supera el máximo de 5 MB.");
      let rows: string[][];
      if (file.name.toLowerCase().endsWith(".xlsx")) {
        const XLSX = await import("xlsx");
        const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
        const firstSheet = workbook.SheetNames[0];
        if (!firstSheet) throw new Error("El archivo Excel no contiene hojas.");
        const sheet = workbook.Sheets[firstSheet];
        rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false }).map(row => row.map(value => String(value ?? "").trim()));
      } else rows = parseGuideCsv(await file.text());
      if (rows.length < 2) throw new Error("El CSV está vacío. Usa el formato con columnas Código y Cantidad.");
      const headers = rows[0].map(headerKey);
      const codeColumn = headers.findIndex(value => ["codigo", "codigo de producto", "sku", "code"].includes(value));
      const productColumn = headers.findIndex(value => ["producto", "nombre", "nombre del producto", "product"].includes(value));
      const quantityColumn = headers.findIndex(value => ["cantidad", "qty", "quantity"].includes(value));
      if ((codeColumn < 0 && productColumn < 0) || quantityColumn < 0) throw new Error("El encabezado debe incluir Código o Producto y una columna Cantidad.");
      if (rows.length - 1 > 300) throw new Error("El archivo puede incluir hasta 300 filas de productos.");
      const imported = new Map<number, GuideItem>(), errors: string[] = [];
      for (const [index, row] of rows.slice(1).entries()) {
        const identifier = row[codeColumn >= 0 ? codeColumn : productColumn] || "";
        const product = codeColumn >= 0
          ? products.find(item => headerKey(item.code) === headerKey(identifier))
          : products.find(item => headerKey(item.name) === headerKey(identifier));
        const rawQuantity = row[quantityColumn] || "";
        const amount = Number(rawQuantity.replace(/\s/g, "").replace(",", "."));
        if (!product) { errors.push(`Fila ${index + 2}: producto no encontrado (${identifier || "sin código"}).`); continue; }
        if (!Number.isFinite(amount) || amount <= 0) { errors.push(`Fila ${index + 2}: cantidad inválida para ${product.name}.`); continue; }
        const previous = imported.get(product.id);
        imported.set(product.id, { productId: product.id, code: product.code, name: product.name, unit: product.unit, quantity: Math.round(((previous?.quantity || 0) + amount) * 1000) / 1000, ...(transportistaMode && product.weightKg ? { unitWeightKg: product.weightKg } : previous?.unitWeightKg ? { unitWeightKg: previous.unitWeightKg } : {}) });
      }
      if (errors.length) throw new Error(errors.slice(0, 5).join(" ") + (errors.length > 5 ? ` Y ${errors.length - 5} errores más.` : ""));
      if (!imported.size) throw new Error("El archivo no contiene líneas de producto válidas.");
      const combined = new Map(items.map(item => [item.productId, item]));
      for (const line of imported.values()) {
        const previous = combined.get(line.productId);
        combined.set(line.productId, { ...line, ...(previous?.unitWeightKg ? { unitWeightKg: previous.unitWeightKg } : {}), quantity: Math.round(((previous?.quantity || 0) + line.quantity) * 1000) / 1000 });
      }
      if (combined.size > 300) throw new Error("La guía puede incluir hasta 300 productos distintos.");
      setItems([...combined.values()]);
      setImportMessage(`${imported.size} productos agregados desde ${file.name}.`);
    } catch (error) { setImportError(error instanceof Error ? error.message : "No se pudo leer el archivo."); }
    finally { input.value = ""; }
  }
  async function downloadGuideTemplate() {
    const XLSX = await import("xlsx");
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Código", "Cantidad"]]), "Productos");
    XLSX.writeFile(workbook, "formato-productos-guia.xlsx");
  }
  return <Dialog title={existing ? `Editar guía ${value(existing, "number")}` : transportistaMode ? "Nueva Guía Transportista" : "Nueva guía de remisión"} onClose={onClose} busy={mutation.busy} wide>
    <form onSubmit={save} className="spec-guide-form"><div className="spec-dialog-body">
      {formSections.map(section => <section className="spec-guide-section" key={section.title}><h3>{section.title}</h3>{!transportistaMode && section.title === "Transporte" && <label className="spec-guide-small-vehicle"><input type="checkbox" checked={smallVehicle} onChange={event => { const enabled = event.target.checked; setSmallVehicle(enabled); if (enabled) { setVehicles([]); setDrivers([]); } }}/>Reparto en vehículo menor (moto o mototaxi) · no requiere placa ni conductor</label>}{transportistaMode && section.title === "Flete, peso y documentos" && <p className="muted">Transportista: {state.settings.name || "Empresa local"}{state.settings.document ? ` · ${state.settings.document}` : ""}</p>}<div className="form-grid">{formFields.filter(field => section.fields.includes(field.key) && !(smallVehicle && ["plate", "vehicleCard", "driverDocumentType", "driverDocument", "driverName", "driverLastName", "license"].includes(field.key))).map(field => {
        const initial = existing ? existing.data[field.key] === undefined || existing.data[field.key] === null ? defaults[field.key] || "" : String(existing.data[field.key]) : field.type === "date" ? today() : field.type === "number" ? field.key === "weight" || field.key === "packages" ? "" : String(field.min ?? 0) : defaults[field.key] || "";
        if (transportistaMode && field.key === "weightUnit") return <label className="field" key={field.key}>{field.label} *<select name={field.key} value={carrierWeightUnit} onChange={event => setCarrierWeightUnit(event.target.value)}><option value="KGM">KGM · kilogramos</option><option value="TNE">TNE · toneladas</option></select></label>;
        if (transportistaMode && field.key === "weight") {
          const hasLineWeights = items.length > 0 && items.every(item => Number(item.unitWeightKg) > 0);
          const totalKg = items.reduce((sum, item) => sum + Number(item.unitWeightKg || 0) * item.quantity, 0);
          const calculatedWeight = carrierWeightUnit === "TNE" ? totalKg / 1000 : totalKg;
          return <label className="field" key={field.key}>{field.label} *<input name={field.key} type="number" min="0.001" max="1000000" step="0.001" readOnly={hasLineWeights} value={hasLineWeights ? calculatedWeight.toFixed(3) : manualCarrierWeight} onChange={event => setManualCarrierWeight(event.target.value)}/><small>{hasLineWeights ? "Calculado con los pesos unitarios de los bienes." : "Completa el peso bruto o registra el peso unitario de todos los bienes para calcularlo."}</small></label>;
        }
        if (field.key === "originDistrict" || field.key === "destinationDistrict") {
          const savedCode = existing ? String(existing.data[`${field.key}Ubigeo`] || "") : "";
          return <UbigeoSelector key={field.key} label={field.label} fieldName={field.key} codeName={`${field.key}Ubigeo`} initialValue={initial} initialCode={savedCode}/>;
        }
        const required = field.required && !(field.key === "destination" && !transportistaMode);
        return <label className="field" key={field.key}>{field.label}{required ? " *" : ""}{field.type === "textarea" ? <><textarea name={field.key} maxLength={field.key === "notes" && !transportistaMode ? 250 : field.key === "goodsAnnotation" ? 500 : 2000} defaultValue={initial} onChange={field.key === "notes" && !transportistaMode ? event => setNotesLength(event.currentTarget.value.length) : undefined}/>{field.key === "notes" && !transportistaMode && <small>{notesLength}/250</small>}</> : field.type === "select" ? <select name={field.key} defaultValue={initial}><option value="">Selecciona…</option>{(field.options || []).map(option => <option key={option}>{option}</option>)}{field.ref === "branches" && state.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select> : <input name={field.key} type={field.type} min={field.min} max={field.max} step={field.type === "number" ? "0.001" : undefined} maxLength={field.type === "number" || field.type === "date" ? undefined : 500} defaultValue={initial}/>}{field.key === "destination" && !transportistaMode && <small>Ingresa la dirección o selecciona/escribe un distrito de llegada.</small>}</label>;
      })}</div></section>)}
      {transportistaMode && <fieldset className="spec-guide-items"><legend>Condiciones del traslado</legend>{carrierConditionLabels.map(condition => <label className="spec-guide-small-vehicle" key={condition.key}><input type="checkbox" checked={carrierConditions[condition.key]} onChange={event => setCarrierConditions(current => ({ ...current, [condition.key]: event.target.checked, ...(condition.key === "emptyVehicleReturn" && event.target.checked ? { emptyContainersReturn: false } : {}), ...(condition.key === "emptyContainersReturn" && event.target.checked ? { emptyVehicleReturn: false } : {}) }))}/>{condition.label}</label>)}<small className="muted">Retorno de vehículo vacío y de envases vacíos se excluyen entre sí.</small></fieldset>}
      {!smallVehicle && <><fieldset className="spec-guide-items"><legend>Vehículos · {vehicles.length + 1} de 3</legend><p className="spec-note">El formulario principal corresponde al vehículo principal. Agrega hasta dos vehículos secundarios.</p>{vehicles.map((vehicle, index) => <div className="spec-guide-secondary-row" key={index}><label className="field">Placa secundaria<input value={vehicle.plate} maxLength={8} onChange={event => setVehicles(current => current.map((item, row) => row === index ? { ...item, plate: event.target.value.toUpperCase() } : item))}/></label><label className="field">TUC / certificado<input value={vehicle.vehicleCard} maxLength={15} onChange={event => setVehicles(current => current.map((item, row) => row === index ? { ...item, vehicleCard: event.target.value } : item))}/></label><button type="button" className="icon-button" aria-label={`Quitar vehículo ${index + 2}`} onClick={() => setVehicles(current => current.filter((_, row) => row !== index))}><Trash2 size={16}/></button></div>)}<button type="button" className="btn" disabled={vehicles.length >= 2} onClick={() => setVehicles(current => [...current, { plate: "", vehicleCard: "" }])}><Plus size={15}/>Agregar vehículo secundario</button></fieldset>
      <fieldset className="spec-guide-items"><legend>Conductores · {drivers.length + 1} de 3</legend><p className="spec-note">El formulario principal corresponde al conductor principal. Agrega hasta dos conductores secundarios.</p>{drivers.map((driver, index) => <div className="spec-guide-driver-row" key={index}><label className="field">Tipo de documento<select value={driver.documentType} onChange={event => setDrivers(current => current.map((item, row) => row === index ? { ...item, documentType: event.target.value } : item))}><option>DNI</option><option>RUC</option><option>CE</option></select></label><label className="field">Número<input value={driver.document} maxLength={20} onChange={event => setDrivers(current => current.map((item, row) => row === index ? { ...item, document: event.target.value } : item))}/></label><label className="field">Licencia<input value={driver.license} maxLength={10} onChange={event => setDrivers(current => current.map((item, row) => row === index ? { ...item, license: event.target.value.toUpperCase() } : item))}/></label><label className="field">Nombres<input value={driver.name} maxLength={120} onChange={event => setDrivers(current => current.map((item, row) => row === index ? { ...item, name: event.target.value } : item))}/></label><label className="field">Apellidos<input value={driver.lastName} maxLength={120} onChange={event => setDrivers(current => current.map((item, row) => row === index ? { ...item, lastName: event.target.value } : item))}/></label><button type="button" className="icon-button" aria-label={`Quitar conductor ${index + 2}`} onClick={() => setDrivers(current => current.filter((_, row) => row !== index))}><Trash2 size={16}/></button></div>)}<button type="button" className="btn" disabled={drivers.length >= 2} onClick={() => setDrivers(current => [...current, { documentType: "DNI", document: "", license: "", name: "", lastName: "" }])}><Plus size={15}/>Agregar conductor secundario</button></fieldset></>}
      <fieldset className="spec-guide-items"><legend>Productos y cantidades</legend>
        <div className="spec-guide-import-actions"><label className="btn spec-guide-import"><FileSpreadsheet size={16}/>Importar desde Excel<input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="Importar productos desde Excel o CSV" onChange={event => void importProducts(event)}/></label><button type="button" className="btn" onClick={() => void downloadGuideTemplate()}>Descargar formato Excel</button><button type="button" className="btn" onClick={() => { const url = URL.createObjectURL(new Blob(["\uFEFFCódigo;Cantidad\r\n"], { type: "text/csv;charset=utf-8" })); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "formato-productos-guia.csv"; anchor.click(); URL.revokeObjectURL(url); }}>Formato CSV</button></div>
        {importMessage && <p className="success-message" role="status">{importMessage}</p>}{importError && <p className="error" role="alert">{importError}</p>}
        <div className="spec-guide-add-line"><label className="field">Producto<select aria-label="Producto de guía" value={productId} onChange={event => setProductId(event.target.value)}><option value="">Selecciona producto</option>{products.map(product => <option key={product.id} value={product.id}>{product.code} · {product.name} · {availableStock(product)} {product.unit}</option>)}</select>{selectedProduct && <small>Disponible en esta sucursal: {availableStock(selectedProduct)} {selectedProduct.unit}</small>}</label><label className="field">Cantidad<input type="number" min="0.001" step="0.001" value={quantity} onChange={event => setQuantity(Number(event.target.value))}/></label><button type="button" className="btn" onClick={addItem} disabled={!productId || quantity <= 0}>Agregar</button></div>
        <GuideLines items={items} transportistaMode={transportistaMode} onChange={next => setItems(next)} onRemove={productId => setItems(current => current.filter(item => item.productId !== productId))}/>
        {!items.length && <p className="muted">Agrega al menos un producto al manifiesto local.</p>}
      </fieldset>
      <GuideAttachmentsPanel guideId={draftId} warehouseId={state.activeWarehouseId} editable={existing ? existing.status === "draft" : true} pending={pendingAttachments} onPendingChange={setPendingAttachments} />
      {attachmentError && <p className="error" role="alert">{attachmentError}</p>}
      <p className="spec-note">El borrador puede guardarse incompleto. Antes de preparar, la ficha muestra los datos pendientes y el servidor vuelve a validarlos. {transportistaMode ? "El manifiesto local no crea un comprobante ni se envía a SUNAT." : "Solo el motivo «Traslado entre establecimientos» mueve stock al preparar; los demás motivos conservan el documento local."}</p>
      <Feedback error={mutation.error}/>
    </div><footer><button type="button" className="btn" onClick={onClose} disabled={mutation.busy || uploadingAttachments}>Cancelar</button><button className="btn primary" disabled={mutation.busy || uploadingAttachments}>{uploadingAttachments ? "Guardando adjuntos…" : mutation.busy ? "Guardando…" : "Guardar borrador"}</button></footer></form>
  </Dialog>;
}

function GuideAttachmentsPanel({ guideId, warehouseId, editable, pending = [], onPendingChange }: { guideId: number | null; warehouseId: string; editable: boolean; pending?: File[]; onPendingChange?: (files: File[]) => void }) {
  const [attachments, setAttachments] = useState<GuideAttachment[]>([]), [loadedScope, setLoadedScope] = useState(""), [busyId, setBusyId] = useState<number | null>(null), [loadError, setLoadError] = useState<{ scope: string; message: string } | null>(null), [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const scope = `${guideId}:${warehouseId}`;
  const loading = guideId !== null && loadedScope !== scope;
  const visibleAttachments = loadedScope === scope ? attachments : [];
  useEffect(() => {
    if (!guideId) return;
    let active = true;
    void fetch(`/api/guides/${guideId}/attachments?warehouseId=${encodeURIComponent(warehouseId)}`, { cache: "no-store" }).then(async response => {
      const payload = await response.json() as { attachments?: GuideAttachment[]; error?: string };
      if (!response.ok) throw new Error(payload.error || "No se pudieron cargar los adjuntos.");
      if (active) { setAttachments(Array.isArray(payload.attachments) ? payload.attachments : []); setLoadedScope(scope); setLoadError(null); }
    }).catch(reason => { if (active) setLoadError({ scope, message: reason instanceof Error ? reason.message : "No se pudieron cargar los adjuntos." }); });
    return () => { active = false; };
  }, [guideId, warehouseId, reload, scope]);
  const visibleError = loadError?.scope === scope ? loadError.message : error;
  function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget, selected = Array.from(input.files || []);
    setError("");
    const allowedExtension = (file: File) => /\.(pdf|png|jpe?g)$/i.test(file.name);
    const available = Math.max(0, 10 - visibleAttachments.length - pending.length);
    if (selected.length > available) setError(`Esta guía admite 10 documentos; quedan ${available} espacios.`);
    const next = selected.slice(0, available).filter(file => {
      if (!allowedExtension(file)) { setError("Usa archivos PDF, JPG o PNG."); return false; }
      if (!file.size || file.size > 8_000_000) { setError("Cada adjunto debe pesar como máximo 8 MB."); return false; }
      return true;
    });
    const room = Math.max(0, 25_000_000 - visibleAttachments.reduce((sum, file) => sum + file.size, 0) - pending.reduce((sum, file) => sum + file.size, 0));
    let used = 0;
    const withinTotal = next.filter(file => { used += file.size; if (used > room) { setError("El total de adjuntos no puede superar 25 MB."); return false; } return true; });
    onPendingChange?.([...pending, ...withinTotal]); input.value = "";
  }
  async function removeAttachment(attachment: GuideAttachment) {
    if (!guideId || !window.confirm(`¿Quitar «${attachment.name}» del borrador?`)) return;
    setBusyId(attachment.id); setError("");
    try {
      const response = await fetch(`/api/guides/${guideId}/attachments/${attachment.id}?warehouseId=${encodeURIComponent(warehouseId)}`, { method: "DELETE" });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error || "No se pudo quitar el adjunto.");
      setReload(value => value + 1);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo quitar el adjunto."); }
    finally { setBusyId(null); }
  }
  return <fieldset className="spec-guide-items spec-guide-attachments"><legend><Paperclip size={14}/> Documentos sustentatorios</legend>
    <p className="spec-note">Adjunta PDF, JPG o PNG. Máximo 8 MB por archivo, 10 archivos y 25 MB por guía. Se conservan localmente y no se envían a SUNAT.</p>
    {editable && <label className="btn spec-guide-import"><Paperclip size={15}/>Seleccionar documentos<input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" multiple aria-label="Adjuntar documentos sustentatorios" onChange={chooseFiles} disabled={attachments.length + pending.length >= 10}/></label>}
    {loading && <p className="muted">Cargando adjuntos…</p>}
    {visibleAttachments.map(attachment => <div className="spec-guide-attachment" key={attachment.id}><a href={`/api/guides/${guideId}/attachments/${attachment.id}?warehouseId=${encodeURIComponent(warehouseId)}`}><Download size={15}/><span>{attachment.name}<small>{formatFileSize(attachment.size)} · {dateLabel(attachment.createdAt)}</small></span></a>{editable && <button type="button" className="btn small" disabled={busyId === attachment.id} onClick={() => void removeAttachment(attachment)}>Quitar</button>}</div>)}
    {pending.map((file, index) => <div className="spec-guide-attachment pending" key={`${file.name}-${file.lastModified}-${index}`}><span><Paperclip size={15}/>{file.name}<small>Pendiente de guardar · {formatFileSize(file.size)}</small></span>{editable && <button type="button" className="btn small" onClick={() => onPendingChange?.(pending.filter((_, fileIndex) => fileIndex !== index))}>Quitar</button>}</div>)}
    {!visibleAttachments.length && !pending.length && !loading && !visibleError && <p className="muted">Sin documentos sustentatorios.</p>}
    {visibleError && <p className="error" role="alert">{visibleError}</p>}
  </fieldset>;
}

function formatFileSize(size: number) { return size < 1_000_000 ? `${Math.max(1, Math.round(size / 1000))} KB` : `${(size / 1_000_000).toFixed(1)} MB`; }

function GuideLines({ items, onRemove, onChange, transportistaMode = false }: { items: GuideItem[]; onRemove?: (id: number) => void; onChange?: (items: GuideItem[]) => void; transportistaMode?: boolean }) {
  const calculatedKg = items.reduce((sum, item) => sum + Number(item.unitWeightKg || 0) * item.quantity, 0);
  return <div className="table-wrap"><table className="spec-guide-lines"><thead><tr><th>Código</th><th>Producto</th><th>Cantidad</th>{transportistaMode && <><th>Peso unit. (kg)</th><th>Peso total (kg)</th></>}{onRemove && <th>Acción</th>}</tr></thead><tbody>{items.map(item => <tr key={item.productId}><td>{item.code}</td><td>{item.name}<small>{item.unit}</small></td><td>{item.quantity}</td>{transportistaMode && <><td>{onChange ? <input aria-label={`Peso unitario en kg de ${item.name}`} type="number" min="0.001" step="0.001" value={item.unitWeightKg ?? ""} onChange={event => onChange(items.map(line => line.productId === item.productId ? { ...line, unitWeightKg: event.target.value === "" ? undefined : Number(event.target.value) } : line))}/> : item.unitWeightKg?.toFixed(3) || "—"}</td><td>{item.unitWeightKg ? (item.unitWeightKg * item.quantity).toFixed(3) : "—"}</td></>}{onRemove && <td><button type="button" className="btn small" onClick={() => onRemove(item.productId)}>Quitar</button></td>}</tr>)}{!items.length && <tr><td colSpan={onRemove ? (transportistaMode ? 6 : 4) : (transportistaMode ? 5 : 3)} className="module-empty">Sin productos.</td></tr>}{transportistaMode && items.length > 0 && <tr className="spec-guide-weight-total"><td colSpan={4}>Peso calculado de los bienes</td><td>{calculatedKg.toFixed(3)} kg</td>{onRemove && <td/>}</tr>}</tbody></table></div>;
}

const kitchenTemplateClass = (template: string) => template === "Letra grande" ? "spec-ticket-template-large" : template === "Enmarcada" ? "spec-ticket-template-framed" : template === "Ahorra papel" ? "spec-ticket-template-compact" : "";
const prebillTemplateClass = (template: string) => template === "Ahorra papel" ? "spec-ticket-template-compact" : template === "Para factura" ? "spec-prebill-template-invoice" : template === "Con tu negocio" ? "spec-prebill-template-business" : "";
const ticketPaperClassFor = (paper: string) => paper === "Ticket 80 mm" ? "spec-order-print-paper-80" : paper === "Ticket 58 mm" ? "spec-order-print-paper-58" : "";

function OrdersPage({ state, onAction, currentUser, routeQuery = {} }: PageProps & Pick<Props, "currentUser" | "routeQuery">) {
  const records = getRecords(state, "orders");
  const initialOrder = linkedModuleRecord(routeQuery.orderId, records);
  const restaurantSettings = getRecords(state, "restaurant-settings")[0];
  const kitchenTicketPaper = String(restaurantSettings?.data.kitchenTicketPaper || "A4");
  const kitchenTicketTemplate = String(restaurantSettings?.data.kitchenTicketTemplate || "Clásica");
  const showKitchenTicketPrices = restaurantSettings?.data.kitchenTicketShowPrices === "Sí";
  const prebillPaper = String(restaurantSettings?.data.prebillPaper || "Ticket 80 mm");
  const prebillTemplate = String(restaurantSettings?.data.prebillTemplate || "Clásica");
  const showPrebillUnitPrices = restaurantSettings?.data.prebillShowUnitPrices === "Sí";
  const kitchenPaperClass = ticketPaperClassFor(kitchenTicketPaper), prebillPaperClass = ticketPaperClassFor(prebillPaper);
  const [status, setStatus] = useState(restaurantSettings?.data.preparationStages === "Encendido" ? "waiting" : "preparing"), [selectedId, setSelectedId] = useState<number | null>(initialOrder?.id ?? null), [addingDeliveryId, setAddingDeliveryId] = useState<number | null>(null);
  const [printMode, setPrintMode] = useState<"order" | "stations" | "prebill" | null>(null);
  const printingStations = printMode === "stations", printingPrebill = printMode === "prebill";
  const selected = records.find(record => record.id === selectedId), addingDelivery = records.find(record => record.id === addingDeliveryId);
  const closingHour = Number(String(restaurantSettings?.data.dayCloseHour || "00:00").slice(0, 2)) || 0;
  const currentBusinessDay = limaDay(new Date(), closingHour);
  const currentOrders = records.filter(record => record.status !== "delivered" || limaDay(record.createdAt, closingHour) === currentBusinessDay);
  const showWaitingTab = restaurantSettings?.data.preparationStages === "Encendido" || currentOrders.some(record => record.status === "waiting");
  const visibleStates = showWaitingTab ? orderStates : orderStates.filter(key => key !== "waiting");
  const activeStatus = status === "waiting" && !showWaitingTab ? "preparing" : status;
  const [soundEnabled, setSoundEnabled] = useState(false), audioContext = useRef<AudioContext | null>(null), lastReadyCount = useRef<number | null>(null);
  const readyCount = records.filter(record => record.status === "ready").length;
  const chargeAtOrder = restaurantSettings?.data.payment === "Al pedir";
  const chargeMethod = String(restaurantSettings?.data.paymentMethod || "Efectivo");
  const mutation = useRestaurantMutation(onAction, currentUser, state);
  useEffect(() => {
    if (lastReadyCount.current !== null && readyCount > lastReadyCount.current && soundEnabled && audioContext.current?.state === "running") {
      const context = audioContext.current, oscillator = context.createOscillator(), gain = context.createGain(), now = context.currentTime;
      oscillator.type = "sine"; oscillator.frequency.setValueAtTime(880, now); oscillator.frequency.setValueAtTime(660, now + 0.16);
      gain.gain.setValueAtTime(0.0001, now); gain.gain.exponentialRampToValueAtTime(0.12, now + 0.02); gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      oscillator.connect(gain); gain.connect(context.destination); oscillator.start(now); oscillator.stop(now + 0.43);
    }
    lastReadyCount.current = readyCount;
  }, [readyCount, soundEnabled]);
  useEffect(() => () => { if (audioContext.current) void audioContext.current.close(); }, []);
  function toggleSound() {
    if (soundEnabled) { setSoundEnabled(false); return; }
    const AudioContextType = window.AudioContext;
    if (!AudioContextType) return;
    const context = audioContext.current || new AudioContextType();
    audioContext.current = context;
    void context.resume().then(() => setSoundEnabled(true)).catch(() => setSoundEnabled(false));
  }
  const visibleOrders = currentOrders.filter(record => record.status === activeStatus);
  async function cancelOrder() {
    if (!selected || selected.status === "cancelled") return;
    const extraSales = Array.isArray(selected.data.deliverySupplementSaleIds) ? selected.data.deliverySupplementSaleIds.length : 0;
    const impact = selected.data.saleId
      ? `Se anularán el comprobante local y ${extraSales} comprobante(s) de adición; se restaurará inventario y se registrarán devoluciones en Caja Chica.`
      : "El pedido se cancelará; todavía no tiene un comprobante ni movimientos de pago o inventario.";
    if (!window.confirm(`¿Anular el pedido #${orderNumber(selected)}? ${impact}`)) return;
    await mutation.run({ type: "module", module: "orders", operation: "cancel", id: selected.id, branchId: state.activeBranchId }, "Pedido anulado; comprobante, caja e inventario quedaron coordinados.");
  }
  return <section className="specialized-page">
    <ModuleHeader title="Pedidos del día" icon={<ChefHat size={21}/>} links={<><Link className="btn" href="/sys/restaurante">Venta rápida</Link><Link className="btn" href="/sys/restaurantesalon">Salón</Link></>}>
      <button className={`btn ${soundEnabled ? "primary" : ""}`} type="button" aria-label={`Timbre de pedido listo: ${soundEnabled ? "activado" : "desactivado"}`} aria-pressed={soundEnabled} onClick={toggleSound}><Bell size={16}/> Timbre {soundEnabled ? "activo" : "apagado"}</button>
    </ModuleHeader>
    <Feedback error={mutation.error} message={mutation.message}/>{mutation.pinDialog}
    <nav className="spec-tabs" aria-label="Estado de pedidos">{visibleStates.map(key => <button className={key === activeStatus ? "selected" : ""} onClick={() => setStatus(key)} key={key}>{key === "waiting" ? "En espera" : key === "preparing" ? "Preparando" : key === "ready" ? "Para entregar" : key === "in-transit" ? "En camino" : key === "delivered" ? "Hoy" : "Anulados"} <small>{currentOrders.filter(record => record.status === key).length}</small></button>)}</nav>
    <div className="spec-order-grid">{visibleOrders.map(record => <article className="spec-order-card panel" key={record.id}>
      <header><strong>Pedido #{orderNumber(record)}</strong><Status status={record.status}/></header>
      <h2>{value(record, "clientName")}</h2>
      <p className="muted">{value(record, "service")} {number(record, "tableId") ? `· ${getRecords(state, "tables").find(table => table.id === number(record, "tableId"))?.data.name || "Mesa"}` : ""}</p>{record.data.restaurantStaffName && <p className="spec-note">Responsable: {String(record.data.restaurantStaffName)}</p>}
      {record.data.service === "Delivery" && <p className="spec-note"><b>{value(record, "deliveryPhone")}</b> · {value(record, "deliveryAddress")} · Canal: {value(record, "deliveryChannel")}{number(record, "deliveryFee") > 0 ? ` · Envío ${orderMoney(record, number(record, "deliveryFee"))} (${value(record, "deliveryFeePayer")})` : ""}</p>}
      <OrderLines record={record} state={state}/>
      <footer><strong>{orderMoney(record, number(record, "total"))}</strong><span className={`badge ${record.status === "cancelled" ? "red" : record.data.saleId ? "green" : "amber"}`}>{record.status === "cancelled" ? "Anulado" : record.data.saleId ? "Cobrado" : "Por cobrar"}</span></footer>
      <div className="spec-card-actions"><button className="btn" onClick={() => setSelectedId(record.id)}>{record.data.saleId ? "Ver pedido" : chargeAtOrder || activeStatus === "delivered" ? "Ver / cobrar" : "Ver pedido"}</button>{["waiting", "preparing"].includes(record.status) && record.data.service === "Delivery" && <button className="btn" onClick={() => { setSelectedId(null); setAddingDeliveryId(record.id); }}>Agregar al Delivery</button>}
        {["ready", "in-transit"].includes(record.status) && <button className="btn primary" disabled={mutation.busy} onClick={() => { const next = record.status === "ready" && record.data.service === "Delivery" && record.data.deliveryTracking === "Encendido" ? "in-transit" : "delivered"; setStatus(next); void mutation.run({ type: "module", module: "orders", operation: "transition", id: record.id, status: next, branchId: state.activeBranchId }); }}>{record.status === "ready" && record.data.service === "Delivery" && record.data.deliveryTracking === "Encendido" ? "Enviar con repartidor" : record.status === "in-transit" ? "Cerrar entrega" : "Entregar"}</button>}
      </div>
    </article>)}</div>
    {!visibleOrders.length && <Empty icon={<ChefHat size={38}/>}><p>{activeStatus === "waiting" ? "No hay pedidos en espera." : activeStatus === "preparing" ? "Sin pedidos en preparación." : activeStatus === "ready" ? "Sin pedidos para entregar." : activeStatus === "in-transit" ? "Sin entregas en camino." : activeStatus === "delivered" ? "Sin pedidos entregados hoy." : "No hay pedidos anulados."}</p></Empty>}
    {selected && <Dialog className={`spec-order-print${printMode ? " spec-order-print-active" : ""}${printingStations ? " spec-order-print-by-station" : printingPrebill ? " spec-order-print-prebill" : ""}${printingStations && kitchenPaperClass ? ` ${kitchenPaperClass}` : printingPrebill && prebillPaperClass ? ` ${prebillPaperClass}` : ""}${printingStations ? ` ${kitchenTemplateClass(kitchenTicketTemplate)}` : printingPrebill ? ` ${prebillTemplateClass(prebillTemplate)}` : ""}`} title={`Pedido #${orderNumber(selected)}`} onClose={() => { setPrintMode(null); setSelectedId(null); }} busy={mutation.busy}>
      <div className="spec-dialog-body"><p><strong>{value(selected, "clientName")}</strong> · {dateLabel(selected.createdAt)} · <Status status={selected.status}/></p>
        <OrderLines record={selected} state={state} busy={mutation.busy} onTransition={(itemIndex, line, next) => void mutation.run({ type: "module", module: "orders", operation: "transitionOrderItem", id: selected.id, itemIndex, productId: line.productId, status: next, branchId: state.activeBranchId }, next === "waiting" ? "Plato devuelto a espera." : next === "ready" ? "Plato marcado listo." : "Preparación del plato iniciada.")} onCancel={(itemIndex, line) => { const name = state.products.find(product => product.id === line.productId)?.name || "plato"; if (!window.confirm("¿Anular " + line.quantity + " × " + name + "?")) return; void mutation.run({ type: "module", module: "orders", operation: "cancelOrderItem", id: selected.id, itemIndex, productId: line.productId, branchId: state.activeBranchId }, "Plato anulado; el pedido todavía no tenía cobro."); }}/>{selected.data.saleId && ["waiting", "preparing", "ready"].includes(selected.status) && <p className="spec-note">Pedido cobrado: anúlalo completo desde Pedidos para coordinar la devolución y el inventario.</p>}<RestaurantOrderAudit record={selected}/><CancelledOrderItems record={selected}/>{selected.data.service === "Delivery" && <p className="spec-note"><b>Delivery:</b> {value(selected, "deliveryPhone")} · {value(selected, "deliveryAddress")} · {value(selected, "deliveryChannel")}{number(selected, "deliveryFee") > 0 ? ` · Envío ${orderMoney(selected, number(selected, "deliveryFee"))} (${value(selected, "deliveryFeePayer")})` : ""}</p>}{value(selected, "prepStation") && <p className="spec-order-station"><b>Estación:</b> {value(selected, "prepStation")}</p>}
        {value(selected, "notes") && <p className="spec-note">{value(selected, "notes")}</p>}{value(selected, "ticketFooter") && <p className="spec-order-footer">{value(selected, "ticketFooter")}</p>}
        <div className="spec-total"><span>Total</span><strong>{orderMoney(selected, number(selected, "total"))}</strong></div><Feedback error={mutation.error}/>
        {selected.status === "cancelled" ? <p className="spec-note">Pedido anulado{selected.data.saleId ? " · comprobantes principal y adicionales anulados, inventario restaurado y devoluciones enlazadas en Caja Chica" : " · sin comprobante ni pagos enlazados"}.</p> : selected.data.saleId ? <p className="success-message">Cobrado · comprobante local #{number(selected, "saleId")}{Array.isArray(selected.data.deliverySupplementSaleNumbers) && selected.data.deliverySupplementSaleNumbers.length > 0 ? ` · adiciones: ${(selected.data.deliverySupplementSaleNumbers as string[]).join(", ")}` : ""}</p> : <p className="muted">{chargeAtOrder ? `El cobro se registra al pedir mediante ${chargeMethod}.` : selected.status === "delivered" ? `Se cobrará mediante ${chargeMethod}; al confirmar, se actualiza el inventario.` : "El cobro se habilita al marcar el pedido como entregado."}</p>}
        {printMode && <section className="spec-print-preview" aria-label="Vista previa de impresión">
          <h3>Vista previa · {printMode === "order" ? "Pedido" : printingStations ? "Comandas por estación" : "Precuenta"}</h3>
          {printMode === "order" && <RestaurantOrderSheet record={selected} state={state}/>}
          {printingStations && <OrderStationTickets record={selected} state={state} showPrices={showKitchenTicketPrices}/>}
          {printingPrebill && <RestaurantPrebill record={selected} state={state} template={prebillTemplate} showUnitPrices={showPrebillUnitPrices}/>}
          <div className="spec-print-preview-actions"><button type="button" className="btn" onClick={() => setPrintMode(null)}>Cerrar vista previa</button><button type="button" className="btn primary" onClick={() => window.print()}>Imprimir / guardar PDF</button></div>
        </section>}
      </div>
      <footer>{selected.data.saleId && <Link className="btn" href={saleReceiptHref(number(selected, "saleId"), state, value(selected, "branchId") || state.activeBranchId, value(selected, "warehouseId"))}>Ver comprobante</Link>}<button className="btn" onClick={() => setPrintMode("order")}>Imprimir pedido</button><button className="btn" onClick={() => setPrintMode("stations")}>Imprimir comandas por estación</button><button className="btn" disabled={selected.status === "cancelled"} onClick={() => setPrintMode("prebill")}>Imprimir precuenta</button>
        {["waiting", "preparing"].includes(selected.status) && selected.data.service === "Delivery" && <button className="btn" onClick={() => { setPrintMode(null); setSelectedId(null); setAddingDeliveryId(selected.id); }}>Agregar productos</button>}
        {selected.status !== "cancelled" && !selected.data.saleId && (chargeAtOrder || selected.status === "delivered") && <button className="btn primary" disabled={mutation.busy} onClick={() => mutation.run({ type: "module", module: "orders", operation: "checkout", id: selected.id, branchId: state.activeBranchId }, "Pedido cobrado. Venta e inventario actualizados.")}>Confirmar cobro {orderMoney(selected, number(selected, "total"))}</button>}
        {["waiting", "preparing", "ready", "in-transit", "delivered"].includes(selected.status) && <button className="btn" disabled={mutation.busy} onClick={() => void cancelOrder()}>Anular pedido</button>}
      </footer>
    </Dialog>}
    {addingDelivery && <DeliveryAdditionDialog state={state} onAction={onAction} currentUser={currentUser} record={addingDelivery} onClose={() => { setAddingDeliveryId(null); setSelectedId(addingDelivery.id); }} />}
  </section>;
}

function DeliveryAdditionDialog({ state, onAction, currentUser, record, onClose }: PageProps & Pick<Props, "currentUser"> & { record: ModuleRecord; onClose: () => void }) {
  const [query, setQuery] = useState(""), [cart, setCart] = useState<CartLine[]>([]), [editingOptionsProductId, setEditingOptionsProductId] = useState<number | null>(null);
  const [comboCart, setComboCart] = useState<RestaurantComboCartLine[]>([]), [selectedComboId, setSelectedComboId] = useState<number | null>(null);
  const settings = getRecords(state, "restaurant-settings")[0];
  const restaurantCurrency = record.data.restaurantCurrency === "USD" ? "USD" : "PEN";
  const exchangeRate = Number(record.data.restaurantPriceExchangeRate ?? settings?.data.exchangeRate ?? (restaurantCurrency === "USD" ? record.data.restaurantExchangeRate : 0) ?? 0);
  const formatMoney = (amount: number) => restaurantCurrency === "USD" && exchangeRate <= 0 ? "Configura T.C." : orderMoney(record, amount);
  const productAmountInPEN = (product: Product, amount: number) => product.priceCurrency === "USD" && exchangeRate <= 0 ? null : Math.round(convertCurrencyAmount(amount, product.priceCurrency || "PEN", "PEN", exchangeRate || 1) * 100) / 100;
  const formatProductMoney = (product: Product, amount = product.price) => { const amountInPEN = productAmountInPEN(product, amount); return amountInPEN === null ? "Configura T.C." : formatMoney(amountInPEN); };
  const quickNotes = restaurantQuickNotes(settings);
  const dishGroups = restaurantDishGroups(settings);
  const activeMenu = getRecords(state, "menu").find(item => item.status === "active" && item.data.kind !== "combo");
  const activeCombos = getRecords(state, "menu").filter(item => item.status === "active" && item.data.kind === "combo");
  const selectedCombo = activeCombos.find(item => item.id === selectedComboId);
  const menuIds = Array.isArray(activeMenu?.data.productIds) ? activeMenu.data.productIds.filter((id): id is number => typeof id === "number") : null;
  const products = state.products.filter(product => product.active && !product.system && !product.exchangeProduct && productSupportsDirectSale(product.taxType) && (!menuIds || menuIds.includes(product.id)) && `${product.code} ${product.name}`.toLocaleLowerCase("es").includes(query.toLocaleLowerCase("es")));
  const oldItems = Array.isArray(record.data.items) ? record.data.items as unknown as SavedOrderLine[] : [];
  const mode = settings?.data.deliveryAddMode === "Solo lo nuevo" ? "Solo lo nuevo" : "Todo el delivery";
  const newTotal = round(cart.reduce((sum, line) => sum + round(line.quantity * line.price) + restaurantIcbperAmount(state.products.find(product => product.id === line.productId), line.quantity), 0) + comboCart.reduce((sum, line) => {
    const combo = activeCombos.find(item => item.id === line.comboId);
    return sum + Number(combo?.data.price || 0) * line.quantity + comboIcbperAmount(line.selections, line.quantity, state.products);
  }, 0));
  const deliveryTotal = round(number(record, "total") + newTotal);
  const mutation = useRestaurantMutation(onAction, currentUser, state);
  function add(product: Product) {
    const oldLine = oldItems.find(line => line.productId === product.id);
    const previousOption = oldLine?.priceOptionId ? product.priceOptions?.find(option => option.id === oldLine.priceOptionId) : undefined;
    setCart(lines => {
      const previous = lines.find(line => line.productId === product.id);
      const savedBase = oldLine?.basePrice ?? oldLine?.price;
      const basePrice = (oldLine && (!previousOption || oldLine.priceOptionId === previousOption.id) ? savedBase : productAmountInPEN(product, previousOption?.price ?? product.price)) ?? 0;
      return previous ? lines.map(line => line.productId === product.id ? { ...line, quantity: round(line.quantity + 1) } : line) : [...lines, { productId: product.id, quantity: 1, basePrice, price: basePrice, quickNotes: [], dishOptions: [], ...(previousOption ? { priceOptionId: previousOption.id, priceOptionName: previousOption.name } : oldLine?.priceOptionId ? { priceOptionId: oldLine.priceOptionId, priceOptionName: oldLine.priceOptionName } : {}) }];
    });
    if (!cart.some(line => line.productId === product.id) && dishGroupsForProduct(dishGroups, product).some(group => group.required)) setEditingOptionsProductId(product.id);
  }
  function toggleQuickNote(productId: number, note: QuickNote) {
    setCart(lines => lines.map(line => {
      if (line.productId !== productId) return line;
      const current = line.quickNotes || [];
      return { ...line, quickNotes: current.some(item => item.id === note.id) ? current.filter(item => item.id !== note.id) : [...current, note] };
    }));
  }
  function applyDishOptions(productId: number, selections: DishOptionSelection[]) {
    const product = state.products.find(item => item.id === productId);
    if (!product) return;
    const groups = dishGroupsForProduct(dishGroups, product);
    setCart(lines => lines.map(line => line.productId === productId ? { ...line, dishOptions: selections, price: round(Number(line.basePrice ?? line.price) + dishOptionTotal(groups, selections)) } : line));
    setEditingOptionsProductId(null);
  }
  const allLinesComplete = cart.every(line => { const product = state.products.find(item => item.id === line.productId); return !product || dishOptionsComplete(dishGroupsForProduct(dishGroups, product), line.dishOptions); });
  const editingOptionsProduct = state.products.find(product => product.id === editingOptionsProductId);
  const editingOptionsLine = cart.find(line => line.productId === editingOptionsProductId);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await mutation.run({ type: "module", module: "orders", operation: "addDeliveryItems", id: record.id, branchId: state.activeBranchId, warehouseId: String(record.data.warehouseId || state.activeWarehouseId), items: cart, combos: comboCart }, "Productos y combos agregados al Delivery.", () => onClose());
  }
  const previousQuantity = (productId: number) => record.data.saleId ? 0 : oldItems.filter(line => line.productId === productId).reduce((sum, line) => sum + Number(line.quantity), 0);
  return <><Dialog title={`Agregar productos al Delivery #${orderNumber(record)}`} onClose={onClose} busy={mutation.busy} wide>
    <form onSubmit={save}><div className="spec-dialog-body">
      <p><strong>{value(record, "clientName")}</strong> · {value(record, "deliveryPhone")} · {value(record, "deliveryAddress")}</p>
      <section className="spec-payment-history"><h3>Pedido anterior · solo lectura</h3>{mode === "Todo el delivery" ? <ul>{oldItems.map((line, index) => <li key={`${line.productId}-${index}`}><span>{line.quantity} × {state.products.find(product => product.id === line.productId)?.name || `Producto #${line.productId}`}{line.priceOptionName ? ` · ${line.priceOptionName}` : ""}</span><strong>{formatMoney(round(line.quantity * line.price + Number(line.icbperAmount || 0)))}</strong></li>)}</ul> : <p>{oldItems.length} producto(s) · {formatMoney(number(record, "total"))}</p>}</section>
      <label className="field">Buscar producto<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Nombre o código"/></label>
      <div className="spec-products">{products.map(product => {
        const inCart = cart.find(line => line.productId === product.id)?.quantity || 0;
        const reserved = previousQuantity(product.id);
        return <button type="button" className="spec-product" key={product.id} onClick={() => add(product)} disabled={mutation.busy || availableStock(product) <= inCart + reserved || (product.priceCurrency === "USD" && exchangeRate <= 0)}>
          <span className="spec-product-icon"><Utensils size={23}/></span><small>{product.code}</small><strong>{product.name}</strong><span>{formatProductMoney(product)}</span>{product.icbper && <small>+ {formatMoney(ICBPER_UNIT_RATE_PEN)} ICBPER / bolsa</small>}<small>{product.unit.toLowerCase() === "servicio" ? "Servicio" : `Disponible: ${Math.max(0, availableStock(product) - reserved - inCart)}`}</small>
        </button>;
      })}</div>
      {!products.length && !activeCombos.length && <p className="muted">No hay productos ni combos disponibles.</p>}
      {activeCombos.length > 0 && <section className="spec-combo-catalog"><h3>Combos</h3><div className="spec-products">{activeCombos.map(combo => <button type="button" className="spec-product" key={combo.id} onClick={() => setSelectedComboId(combo.id)} disabled={mutation.busy}><span className="spec-product-icon"><Utensils size={23}/></span><small>Paquete</small><strong>{value(combo, "name")}</strong><span>{formatMoney(Number(combo.data.price || 0))}</span><small>Precio fijo</small></button>)}</div></section>}
      <div className="spec-cart-lines">{cart.map(line => {
        const product = state.products.find(item => item.id === line.productId);
        if (!product) return null;
        return <RestaurantCartLine key={line.productId} line={line} product={product} quickNotes={quickNotes} optionGroups={dishGroupsForProduct(dishGroups, product)} formatMoney={formatMoney} formatProductMoney={formatProductMoney} maxQuantity={Number.isFinite(availableStock(product)) ? Math.max(0.001, availableStock(product) - previousQuantity(product.id)) : undefined}
          onToggleNote={note => toggleQuickNote(line.productId, note)}
          onDishOptions={() => setEditingOptionsProductId(line.productId)}
          onQuantity={quantity => setCart(lines => lines.map(item => item.productId === line.productId ? { ...item, quantity } : item))}
          onPrice={value => { const option = product.priceOptions?.find(item => String(item.id) === value); const basePrice = productAmountInPEN(product, option?.price ?? product.price) ?? 0; const groups = dishGroupsForProduct(dishGroups, product); setCart(lines => lines.map(item => item.productId === line.productId ? { ...item, priceOptionId: option?.id, priceOptionName: option?.name, basePrice, price: round(basePrice + dishOptionTotal(groups, item.dishOptions)) } : item)); }}
          onRemove={() => setCart(lines => lines.filter(item => item.productId !== line.productId))}/>;
      })}{comboCart.map((line, index) => { const combo = activeCombos.find(item => item.id === line.comboId); if (!combo) return null; const groups = Array.isArray(combo.data.groups) ? combo.data.groups as unknown as RestaurantComboGroup[] : []; const chosen = line.selections.flatMap(selection => { const group = groups.find(item => item.id === selection.groupId); return selection.productIds.map(productId => `${group?.name || "Opción"}: ${state.products.find(product => product.id === productId)?.name || `#${productId}`}`); }); return <div className="spec-cart-line" key={`${line.comboId}-${index}`}><div><strong>Combo · {value(combo, "name")}</strong><small>{chosen.join(" · ")}</small>{comboIcbperAmount(line.selections, line.quantity, state.products) > 0 && <small>ICBPER: +{formatMoney(comboIcbperAmount(line.selections, line.quantity, state.products))}</small>}</div><input aria-label={`Cantidad de combo ${value(combo, "name")}`} type="number" min="1" step="1" value={line.quantity} onChange={event => setComboCart(lines => lines.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: Math.max(1, Math.floor(Number(event.target.value) || 1)) } : item))}/><strong>{formatMoney(Number(combo.data.price || 0) * line.quantity + comboIcbperAmount(line.selections, line.quantity, state.products))}</strong><button type="button" className="icon-button" aria-label={`Quitar combo ${value(combo, "name")}`} onClick={() => setComboCart(lines => lines.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={16}/></button></div>; })}{!cart.length && !comboCart.length && <p className="muted">Elige productos o combos para esta adición.</p>}</div>
      <div className="spec-total"><span>Total acumulado del Delivery</span><strong>{formatMoney(deliveryTotal)}</strong></div>
      <p className="spec-note">{record.data.saleId ? `El pedido original ya está cobrado. Se cobrará solo esta adición (${formatMoney(newTotal)}); envío no se cobra de nuevo.` : settings?.data.payment === "Al pedir" ? "Al guardar, se cobrará el total acumulado una sola vez." : "La adición se suma al pedido; el total acumulado se cobra al entregar."}</p>
      <Feedback error={mutation.error}/>
    </div><footer><button type="button" className="btn" onClick={onClose} disabled={mutation.busy}>Volver</button><button className="btn primary" disabled={mutation.busy || (!cart.length && !comboCart.length) || !allLinesComplete}>{mutation.busy ? "Guardando…" : "Agregar productos"}</button></footer></form>
  </Dialog>{mutation.pinDialog}{selectedCombo && <RestaurantComboDialog combo={selectedCombo} products={state.products} formatMoney={formatMoney} formatProductMoney={formatProductMoney} onClose={() => setSelectedComboId(null)} onSave={selections => { setComboCart(lines => [...lines, { comboId: selectedCombo.id, quantity: 1, selections }]); setSelectedComboId(null); }}/ >}{editingOptionsProduct && editingOptionsLine && <DishOptionsDialog formatMoney={formatMoney} groups={dishGroupsForProduct(dishGroups, editingOptionsProduct)} initial={editingOptionsLine.dishOptions || []} onClose={() => setEditingOptionsProductId(null)} onSave={selections => applyDishOptions(editingOptionsProduct.id, selections)}/>}</>;
}

function RestaurantPersonalizationPage({ state, onAction }: PageProps) {
  const settings = getRecords(state, "restaurant-settings")[0];
  const notes = restaurantQuickNotes(settings);
  const groups = restaurantDishGroups(settings);
  const products = state.products.filter(product => product.active && !product.system && !product.exchangeProduct && productSupportsDirectSale(product.taxType)).sort((left, right) => left.name.localeCompare(right.name, "es"));
  const [view, setView] = useState<"options" | "notes">("options"), [name, setName] = useState(""), [color, setColor] = useState("Gris");
  const [groupId, setGroupId] = useState(""), [groupName, setGroupName] = useState(""), [selectionMode, setSelectionMode] = useState<"single" | "multiple" | "remove">("single"), [groupRequired, setGroupRequired] = useState(false), [receiptMode, setReceiptMode] = useState<"inline" | "separate">("inline");
  const [categoryIds, setCategoryIds] = useState<number[]>([]), [productIds, setProductIds] = useState<number[]>([]), [optionDrafts, setOptionDrafts] = useState<DishOption[]>([{ id: "", name: "", price: 0 }]);
  const mutation = useMutation(onAction);
  const colorOptions = ["Gris", "Rojo (crítico)", "Naranja", "Ámbar", "Verde", "Azul", "Morado", "Rosa"];
  async function saveNotes(next: QuickNote[], success: string) {
    if (!settings) return null;
    return mutation.run({ type: "module", module: "restaurant-settings", operation: "save", id: settings.id, branchId: state.activeBranchId, data: { ...settings.data, quickNotes: next } }, success);
  }
  async function saveDishGroups(next: DishOptionGroup[], success: string) {
    if (!settings) return null;
    return mutation.run({ type: "module", module: "restaurant-settings", operation: "save", id: settings.id, branchId: state.activeBranchId, data: { ...settings.data, dishOptionGroups: next } }, success);
  }
  function startEditGroup(group: DishOptionGroup) {
    setGroupId(group.id); setGroupName(group.name); setSelectionMode(group.selectionMode); setGroupRequired(group.required); setReceiptMode(group.receiptMode);
    setCategoryIds(group.categoryIds); setProductIds(group.productIds); setOptionDrafts(group.options);
  }
  function resetGroupForm() {
    setGroupId(""); setGroupName(""); setSelectionMode("single"); setGroupRequired(false); setReceiptMode("inline");
    setCategoryIds([]); setProductIds([]); setOptionDrafts([{ id: "", name: "", price: 0 }]);
  }
  async function saveDishGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || (!categoryIds.length && !productIds.length)) return;
    const options = optionDrafts.filter(option => option.name.trim()).map(option => ({ ...option, id: option.id || crypto.randomUUID(), name: option.name.trim(), price: selectionMode === "remove" ? 0 : Math.max(0, Number(option.price) || 0) }));
    const nextGroup: DishOptionGroup = { id: groupId || crypto.randomUUID(), name: groupName.trim(), selectionMode, required: groupRequired, receiptMode, categoryIds, productIds, options };
    const next = groupId ? groups.map(group => group.id === groupId ? nextGroup : group) : [...groups, nextGroup];
    const result = await saveDishGroups(next, groupId ? "Grupo de opciones actualizado." : "Grupo de opciones guardado.");
    if (result) resetGroupForm();
  }
  async function removeDishGroup(group: DishOptionGroup) {
    if (await saveDishGroups(groups.filter(item => item.id !== group.id), `Grupo «${group.name}» eliminado de la configuración.`)) resetGroupForm();
  }
  async function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName || notes.some(note => note.name.toLocaleLowerCase("es") === cleanName.toLocaleLowerCase("es"))) return;
    const id = crypto.randomUUID();
    const result = await saveNotes([...notes, { id, name: cleanName, color }], "Nota rápida agregada al punto de venta.");
    if (result) setName("");
  }
  async function removeNote(note: QuickNote) {
    await saveNotes(notes.filter(item => item.id !== note.id), `Nota «${note.name}» eliminada.`);
  }
  return <section className="specialized-page">
    <ModuleHeader title="Personalización del plato" icon={<Utensils size={21}/>} links={<><Link className="btn" href="/sys/restauranteconfig"><Settings size={15}/> Configuración</Link><Link className="btn" href="/sys/restaurante">Punto de venta</Link></>}>
      <span className="spec-note">Sucursal: {state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Principal"}</span>
    </ModuleHeader>
    <p className="spec-note">Lo que acompaña a un plato cuando el mozo lo anota: opciones que el punto de venta pregunta y avisos sueltos para cocina.</p>
    <Feedback error={mutation.error} message={mutation.message}/>
    <nav className="spec-tabs" aria-label="Personalización del plato"><button type="button" className={view === "options" ? "selected" : ""} aria-pressed={view === "options"} onClick={() => setView("options")}>Opciones de platos <small>{groups.length}</small></button><button type="button" className={view === "notes" ? "selected" : ""} aria-pressed={view === "notes"} onClick={() => setView("notes")}>Notas rápidas <small>{notes.length}</small></button></nav>
    {view === "options" ? <section className="panel spec-personalization-panel">
      <header><div><h2>Grupos de opciones</h2><p>Se heredan desde la categoría y puedes añadir grupos propios a cada plato. El precio adicional se suma por unidad.</p></div><strong>{groups.length} / 80</strong></header>
      {!settings && <p className="error">Crea primero la configuración de esta sucursal desde Configuración del restaurante.</p>}
      {groups.map(group => <article className="spec-dish-group-row" key={group.id}><div><strong>{group.name}</strong><small>{group.selectionMode === "single" ? "Una opción" : group.selectionMode === "remove" ? "Retirar ingredientes" : "Varias opciones"} · {group.required ? "obligatorio" : "opcional"} · {group.receiptMode === "separate" ? "opciones separadas" : "dentro del precio del plato"}</small><small>Categorías: {group.categoryIds.map(id => state.categories.find(item => item.id === id)?.name || `#${id}`).join(", ") || "ninguna"} · Platos: {group.productIds.map(id => products.find(item => item.id === id)?.name || `#${id}`).join(", ") || "ninguno"}</small><small>Opciones: {group.options.map(option => `${option.name}${option.price > 0 ? ` (+${money(option.price)})` : ""}`).join(" · ")}</small></div><div><button type="button" className="btn small" disabled={mutation.busy} onClick={() => startEditGroup(group)}>Editar</button><button type="button" className="btn small" disabled={mutation.busy} onClick={() => void removeDishGroup(group)}>Eliminar</button></div></article>)}
      {settings && <form className="spec-dish-group-form" onSubmit={event => void saveDishGroup(event)}>
        <h3>{groupId ? "Editar grupo" : "Nuevo grupo"}</h3>
        <div className="form-grid">
          <label className="field">Nombre del grupo<input required maxLength={80} value={groupName} onChange={event => setGroupName(event.target.value)} placeholder="Ej.: Punto de cocción"/></label>
          <label className="field">Selección<select value={selectionMode} onChange={event => setSelectionMode(event.target.value as "single" | "multiple" | "remove")}><option value="single">Una opción</option><option value="multiple">Varias opciones</option><option value="remove">Retirar ingredientes</option></select></label>
          <label className="field">Cómo aparece en el comprobante<select value={receiptMode} onChange={event => setReceiptMode(event.target.value as "inline" | "separate")}><option value="inline">Dentro del plato</option><option value="separate">En línea separada</option></select></label>
          <label className="spec-dish-required"><input type="checkbox" checked={groupRequired} onChange={event => setGroupRequired(event.target.checked)}/> {selectionMode === "remove" ? "Debe marcar al menos un ingrediente para retirar" : "El cliente debe elegir una opción"}</label>
          <label className="field">Aplicar a categorías<select multiple size={Math.min(5, Math.max(2, state.categories.length))} value={categoryIds.map(String)} onChange={event => setCategoryIds(Array.from(event.target.selectedOptions, option => Number(option.value)))}>{state.categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><small>Mantén ⌘ o Ctrl para elegir varias.</small></label>
          <label className="field">Aplicar a platos<select multiple size={5} value={productIds.map(String)} onChange={event => setProductIds(Array.from(event.target.selectedOptions, option => Number(option.value)))}>{products.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><small>Los grupos del plato se agregan a los de su categoría.</small></label>
        </div>
        <div className="spec-dish-draft-options"><strong>{selectionMode === "remove" ? "Ingredientes que se pueden retirar" : "Opciones y recargos"}</strong>{optionDrafts.map((option, index) => <div className="spec-dish-option-draft" key={option.id || index}><input aria-label={`Nombre de opción ${index + 1}`} required maxLength={80} value={option.name} onChange={event => setOptionDrafts(current => current.map((item, position) => position === index ? { ...item, name: event.target.value } : item))} placeholder="Ej.: Bien cocido"/>{selectionMode !== "remove" && <label className="field">Recargo<input aria-label={`Recargo de opción ${index + 1}`} type="number" min="0" max="100000" step="0.01" value={option.price} onChange={event => setOptionDrafts(current => current.map((item, position) => position === index ? { ...item, price: Number(event.target.value) } : item))}/></label>}<button type="button" className="btn small" disabled={optionDrafts.length <= 1} onClick={() => setOptionDrafts(current => current.filter((_, position) => position !== index))}>Quitar</button></div>)}<button type="button" className="btn small" disabled={optionDrafts.length >= 20} onClick={() => setOptionDrafts(current => [...current, { id: "", name: "", price: 0 }])}><Plus size={15}/> Añadir opción</button></div>
        <div className="spec-dish-group-actions"><button type="button" className="btn" onClick={resetGroupForm}>{groupId ? "Cancelar edición" : "Limpiar"}</button><button className="btn primary" disabled={mutation.busy || groups.length >= 80 && !groupId || (!categoryIds.length && !productIds.length)}>{mutation.busy ? "Guardando…" : groupId ? "Guardar cambios" : "Crear grupo"}</button></div>
      </form>}
      <p className="spec-note">Las opciones ya se validan en el servidor, se guardan como instantánea en el pedido y aumentan el precio por unidad. Para pedidos anteriores se conserva la selección y el precio originales.</p>
    </section> : <section className="panel spec-personalization-panel">
      <header><div><h2>Tus notas rápidas</h2><p>Chips de un toque que el mozo pega sobre un plato ya anotado. Viajan a cocina y nunca se cobran.</p></div><strong>{notes.length} / 50</strong></header>
      {!settings && <p className="error">Crea primero la configuración de esta sucursal desde Configuración del restaurante.</p>}
      {settings && <form className="spec-quick-note-form" onSubmit={event => void addNote(event)}><label className="field">Nueva nota<input value={name} onChange={event => setName(event.target.value)} maxLength={80} placeholder="Ej.: Sin cebolla" required/></label><label className="field">Color<select value={color} onChange={event => setColor(event.target.value)}>{colorOptions.map(option => <option key={option}>{option}</option>)}</select></label><button className="btn primary" disabled={mutation.busy || notes.length >= 50 || !name.trim()}>Agregar</button></form>}
      <div className="spec-quick-note-list">{notes.map(note => <div className="spec-quick-note-row" key={note.id}><span className={`spec-quick-note ${quickNoteTone(note.color)}`}>{note.name}</span><small>{note.color}</small><button type="button" className="btn small" disabled={mutation.busy} onClick={() => void removeNote(note)}>Eliminar</button></div>)}{settings && !notes.length && <p className="muted">Aún no tienes notas rápidas. Agrega las más usadas (por ejemplo, «Sin ají» o «Para llevar»).</p>}</div>
      {notes.length > 0 && <p className="spec-note">Los cambios se guardan en la sucursal activa y aparecen al instante en el punto de venta.</p>}
    </section>}
  </section>;
}

function RestaurantSalonPage({ state, onAction, currentUser }: PageProps & Pick<Props, "currentUser">) {
  const router = useRouter();
  const mutation = useRestaurantMutation(onAction, currentUser, state);
  const [managing, setManaging] = useState(false);
  const restaurantSettings = getRecords(state, "restaurant-settings")[0];
  const currency = restaurantSettings?.data.currency === "USD" ? "USD" : "PEN";
  const exchangeRate = Number(restaurantSettings?.data.exchangeRate || 1);
  const formatMoney = (amount: number) => restaurantMoney(amount, currency, exchangeRate);
  const tables = getRecords(state, "tables").sort((a, b) => value(a, "salon").localeCompare(value(b, "salon"), "es") || value(a, "name").localeCompare(value(b, "name"), "es"));
  const orders = getRecords(state, "orders");
  const openOrders = orders.filter(order => !["delivered", "cancelled"].includes(order.status));
  const occupiedTableIds = new Set(openOrders.filter(order => order.data.service !== "Llevar" && number(order, "tableId") > 0).map(order => number(order, "tableId")));
  const occupied = tables.filter(table => occupiedTableIds.has(table.id)).length;
  const tableOrders = openOrders.filter(order => order.data.service !== "Llevar" && number(order, "tableId") > 0);
  const openBalance = round(tableOrders.filter(order => !order.data.saleId).reduce((sum, order) => sum + number(order, "total"), 0));
  const diners = tableOrders.reduce((sum, order) => sum + number(order, "guests"), 0);
  const ready = openOrders.filter(order => order.status === "ready").length;
  const sections = [...new Set(tables.map(table => value(table, "salon") || "Salón principal"))];

  if (managing) return <><div className="spec-return"><button className="btn" onClick={() => setManaging(false)}>← Volver al salón</button></div><ResourcePage state={state} onAction={onAction} resource="tables"/></>;

  return <section className="specialized-page">
    <ModuleHeader title="Salón" icon={<Utensils size={21}/>} links={<><Link className="btn" href="/sys/restaurante">Venta rápida</Link><Link className="btn" href="/sys/restaurantepedidos">Pedidos</Link><Link className="btn" href="/sys/restauranteconfig">Configuración</Link></>}>
      <button className="btn primary" onClick={() => setManaging(true)}><Plus size={17}/> {tables.length ? "Administrar mesas" : "Registrar mesa"}</button>
    </ModuleHeader>
    <Feedback error={mutation.error} message={mutation.message}/>{mutation.pinDialog}
    <div className="spec-counters spec-salon-counters" aria-label="Resumen del salón">
      <span><Utensils size={17}/><b>{occupied}/{tables.length}</b> Mesas ocupadas</span>
      <span><ClipboardList size={17}/><b>{formatMoney(openBalance)}</b> Cuentas abiertas</span>
      <span><Package size={17}/><b>{diners}</b> Comensales</span>
      <span><ChefHat size={17}/><b>{ready}</b> Por servir</span>
    </div>
    {tables.length === 0 ? <div className="spec-salon-empty"><div><Utensils size={31}/><strong>Aún no configuras tu salón.</strong><p>Crea tus ambientes y mesas desde Configuración del restaurante → Salón y mesas.</p><button className="btn" onClick={() => setManaging(true)}>Registrar una mesa</button></div></div> : <div className="spec-salon-sections">{sections.map(section => <section key={section} className="spec-salon-section"><header><h2>{section}</h2><span>{tables.filter(table => (value(table, "salon") || "Salón principal") === section).length} mesas</span></header><div className="spec-room-grid">{tables.filter(table => (value(table, "salon") || "Salón principal") === section).map(table => {
      const tableOrders = openOrders.filter(order => number(order, "tableId") === table.id);
      const unpaid = tableOrders.filter(order => !order.data.saleId).reduce((sum, order) => sum + number(order, "total"), 0);
      const status = tableOrders.length ? "occupied" : table.status === "blocked" ? "blocked" : "available";
      return <article className={`spec-room panel state-${status}`} key={table.id}><header><span>MESA</span><Status status={status}/></header><h2>{value(table, "name")}</h2><p>{value(table, "seats")} comensales</p><RestaurantOrderAudit record={table}/>{table.data.restaurantStaffName && <small className="spec-note">Última apertura: {String(table.data.restaurantStaffName)}</small>}{tableOrders.length ? <><strong>{tableOrders.length} pedido{tableOrders.length === 1 ? "" : "s"} activo{tableOrders.length === 1 ? "" : "s"}</strong><div className="spec-room-balance"><span>Por cobrar</span><b>{formatMoney(unpaid)}</b></div></> : <p className="spec-salon-free">Disponible para atender</p>}<div className="spec-card-actions"><button type="button" className="btn small" disabled={mutation.busy || table.status === "blocked"} onClick={() => void mutation.run({ type: "module", module: "tables", operation: "openTable", id: table.id, branchId: state.activeBranchId }, "Mesa abierta en el POS.", () => router.push(`/sys/restaurante?mesa=${table.id}`))}>Abrir POS</button>{tableOrders.length > 0 && <Link className="btn small" href="/sys/restaurantepedidos">Ver pedidos</Link>}</div></article>;
    })}</div></section>)}</div>}
  </section>;
}
function OrderLines({ record, state, onTransition, onCancel, busy = false }: { record: ModuleRecord; state: AppState; onTransition?: (itemIndex: number, line: SavedOrderLine, status: "waiting" | "preparing" | "ready") => void; onCancel?: (itemIndex: number, line: SavedOrderLine) => void; busy?: boolean }) {
  const items = Array.isArray(record.data.items) ? record.data.items as unknown as SavedOrderLine[] : [];
  return <ul className="spec-order-lines">{items.map((line, index) => {
    const status = orderLineStatus(line, record), productName = state.products.find(product => product.id === line.productId)?.name || "Producto #" + line.productId;
    return <li key={line.productId + "-" + index}><div className="spec-order-line-main"><b>{line.quantity} ×</b><span>{productName}{line.icbperAmount ? <small>ICBPER · {orderMoney(record, line.icbperAmount)}</small> : null}{line.comboName && <small>Combo: {line.comboName}</small>}{line.comboSelections?.map((selection, selectionIndex) => <small key={(line.comboId || line.productId) + "-" + selectionIndex}>{selection}</small>)}{line.priceOptionName && <small>Precio {line.priceOptionName}</small>}{line.dishOptions?.map(option => <small className="spec-order-dish-option" key={option.groupId + "-" + option.optionId}>{restaurantDishOptionLabel(option)}{option.price > 0 ? " (+" + orderMoney(record, option.price) + ")" : ""}</small>)}{line.quickNotes?.map(note => <small className={"spec-order-quick-note " + quickNoteTone(note.color)} key={note.id}>Nota cocina: {note.name}</small>)}{line.prepStation && <small>{line.prepStation}</small>}</span><span>{orderMoney(record, round(line.quantity * line.price + Number(line.icbperAmount || 0)))}</span></div>
      <div className="spec-order-line-actions"><Status status={status}/>{(onTransition || onCancel) && ["waiting", "preparing", "ready"].includes(record.status) && <div>{onTransition && status === "waiting" && <button className="btn small" disabled={busy} onClick={() => onTransition(index, line, "preparing")}>Iniciar plato</button>}{onTransition && status === "preparing" && <button className="btn small primary" disabled={busy} onClick={() => onTransition(index, line, "ready")}>Marcar listo</button>}{onTransition && status !== "waiting" && <button className="btn small" disabled={busy} onClick={() => onTransition(index, line, "waiting")}>Volver a espera</button>}{onCancel && !record.data.saleId && !line.comboId && <button className="btn small" disabled={busy} onClick={() => onCancel(index, line)}>Anular plato</button>}</div>}</div>{onCancel && !record.data.saleId && line.comboId && <small>No se anula un componente de combo por separado.</small>}
    </li>;
  })}</ul>;
}

function CancelledOrderItems({ record }: { record: ModuleRecord }) {
  const entries = Array.isArray(record.data.cancelledItems)
    ? record.data.cancelledItems.filter((entry): entry is Record<string, JsonValue> => typeof entry === "object" && entry !== null && !Array.isArray(entry))
    : [];
  if (!entries.length) return null;
  return <details className="spec-note"><summary>Platos anulados ({entries.length})</summary><ul>{entries.map((entry, index) => <li key={String(entry.cancelledAt || index) + "-" + index}>{String(entry.quantity || "")} × {String(entry.productName || "Plato")}{Number(entry.icbperAmount || 0) > 0 ? ` · ICBPER ${money(Number(entry.icbperAmount))}` : ""} · {String(entry.actorName || "Administrador")} · {dateTimeLabel(String(entry.cancelledAt || ""))}</li>)}</ul></details>;
}

function RestaurantOrderAudit({ record }: { record: ModuleRecord }) {
  const entries = Array.isArray(record.data.restaurantAudit) ? record.data.restaurantAudit.filter((entry): entry is Record<string, JsonValue> => typeof entry === "object" && entry !== null && !Array.isArray(entry)) : [];
  if (!entries.length) return null;
  return <details className="spec-note"><summary>Historial de responsables ({entries.length})</summary><ul>{entries.map((entry, index) => <li key={`${String(entry.createdAt || index)}-${index}`}>{String(entry.action || "Acción")} · {String(entry.staffName || "Colaborador")}{entry.staffCode ? ` (${String(entry.staffCode)})` : ""} · {dateTimeLabel(String(entry.createdAt || ""))}</li>)}</ul></details>;
}

function RestaurantOrderSheet({ record, state }: { record: ModuleRecord; state: AppState }) {
  const items = Array.isArray(record.data.items) ? record.data.items as unknown as SavedOrderLine[] : [];
  return <article className="spec-restaurant-order-sheet">
    <header><h2>PEDIDO #{orderNumber(record)}</h2><strong>{labels[record.status] || record.status}</strong></header>
    <p>{dateTimeLabel(record.createdAt)} · {value(record, "service")}</p>
    <p>{value(record, "clientName") || "Cliente"}</p>
    {record.data.service === "Delivery" && <p>Delivery: {value(record, "deliveryPhone")} · {value(record, "deliveryAddress")} · {value(record, "deliveryChannel")}</p>}
    <ul>{items.map((line, index) => <li key={`${line.productId}-${index}`}>
      <span>{line.quantity} × {state.products.find(product => product.id === line.productId)?.name || `Producto #${line.productId}`}
        {line.comboName ? ` · ${line.comboName}` : ""}{line.comboSelections?.length ? ` · ${line.comboSelections.join(", ")}` : ""}
        {line.dishOptions?.length ? ` · ${line.dishOptions.map(option => restaurantDishOptionLabel(option)).join(", ")}` : ""}
        {line.quickNotes?.length ? ` · ${line.quickNotes.map(note => note.name).join(", ")}` : ""}</span>
      <strong>{orderMoney(record, round(line.quantity * line.price + Number(line.icbperAmount || 0)))}</strong>
    </li>)}</ul>
    {record.data.deliveryFeePayer === "El restaurante" && number(record, "deliveryFee") > 0 && <p>Envío: {orderMoney(record, number(record, "deliveryFee"))}</p>}
    <p><strong>Total: {orderMoney(record, number(record, "total"))}</strong></p>
    {value(record, "notes") && <p>Observaciones: {value(record, "notes")}</p>}
  </article>;
}

function OrderStationTickets({ record, state, showPrices }: { record: ModuleRecord; state: AppState; showPrices: boolean }) {
  const items = Array.isArray(record.data.items) ? record.data.items as unknown as SavedOrderLine[] : [];
  const tickets = new Map<string, SavedOrderLine[]>();
  for (const item of items) {
    const station = item.prepStation || value(record, "prepStation") || "Sin estación";
    tickets.set(station, [...(tickets.get(station) || []), item]);
  }
  return <div className="spec-station-tickets">{[...tickets.entries()].map(([station, lines]) => <article className="spec-station-ticket" key={station}>
    <header><strong>COMANDA · {station.toLocaleUpperCase("es")}</strong><b>Pedido #{orderNumber(record)}</b></header>
    <p>{dateLabel(record.createdAt)} · {value(record, "service")}{number(record, "tableId") ? ` · Mesa ${getRecords(state, "tables").find(table => table.id === number(record, "tableId"))?.data.name || number(record, "tableId")}` : ""}</p>
    {record.data.service === "Delivery" && <p>{value(record, "clientName")} · {value(record, "deliveryPhone")} · {value(record, "deliveryAddress")}</p>}
    <ul>{lines.map((line, index) => <li key={`${line.productId}-${index}`}><span><b>{line.quantity} ×</b> {state.products.find(product => product.id === line.productId)?.name || `Producto #${line.productId}`}{line.comboName ? ` · Combo ${line.comboName}` : ""}{line.comboSelections?.length ? ` · ${line.comboSelections.join(", ")}` : ""}{line.priceOptionName ? ` · ${line.priceOptionName}` : ""}{line.dishOptions?.length ? ` · ${line.dishOptions.map(option => restaurantDishOptionLabel(option)).join(", ")}` : ""}{line.quickNotes?.length ? ` · ${line.quickNotes.map(note => note.name).join(", ")}` : ""}</span>{showPrices && <span className="spec-station-ticket-price">{orderMoney(record, round(line.quantity * line.price + Number(line.icbperAmount || 0)))}</span>}</li>)}</ul>
    {value(record, "notes") && <p><b>Observaciones:</b> {value(record, "notes")}</p>}
    {value(record, "ticketFooter") && <footer>{value(record, "ticketFooter")}</footer>}
  </article>)}</div>;
}

function RestaurantPrebill({ record, state, template, showUnitPrices }: { record: ModuleRecord; state: AppState; template: string; showUnitPrices: boolean }) {
  const items = Array.isArray(record.data.items) ? record.data.items as unknown as SavedOrderLine[] : [];
  const saleIds = [Number(record.data.saleId || 0), ...(Array.isArray(record.data.deliverySupplementSaleIds) ? record.data.deliverySupplementSaleIds.map(Number) : [])].filter(id => Number.isSafeInteger(id) && id > 0);
  const linkedSales = state.sales.filter(sale => saleIds.includes(sale.id));
  const total = number(record, "total");
  const paid = linkedSales.reduce((sum, sale) => sum + sale.paid, 0), balance = Math.max(0, round(total - paid));
  const branchId = String(record.data.branchId || state.activeBranchId);
  const branch = state.records.find(item => item.module === "branches" && String(item.id) === branchId);
  const branchName = String(branch?.data.name || state.branches.find(item => item.id === branchId)?.name || "Sucursal");
  const businessName = String(state.settings.name || branchName);
  const address = String(branch?.data.address || state.settings.address || "");
  const phone = String(branch?.data.phone || state.settings.phone || "");
  const restaurantSettings = getRecords(state, "restaurant-settings")[0];
  const footer = String(restaurantSettings?.data.prebillFooter || "Precuenta informativa · No es comprobante de pago. Solicita tu boleta o factura al pagar.");
  const table = getRecords(state, "tables").find(item => item.id === number(record, "tableId"));
  return <article className="spec-restaurant-prebill">
    {template === "Con tu negocio" && <section className="spec-prebill-business"><h2>{businessName}</h2>{address && <p>{address}</p>}{phone && <p>{phone}</p>}</section>}
    <header><h1>PRE-CUENTA</h1><strong>Pedido #{orderNumber(record)}</strong></header>
    {template === "Para factura" && <section className="spec-prebill-invoice"><p>Razón social: __________________________________</p><p>RUC: __________________________________________</p></section>}
    <p>{dateTimeLabel(record.createdAt)} · {value(record, "service")}{table ? ` · Mesa ${value(table, "name")}` : ""}</p>
    <p><b>{value(record, "clientName") || "Cliente"}</b>{record.data.service === "Delivery" && value(record, "deliveryPhone") ? ` · ${value(record, "deliveryPhone")}` : ""}</p>
    <ul>{items.map((line, index) => {
      const name = state.products.find(product => product.id === line.productId)?.name || `Producto #${line.productId}`;
      const details = [line.comboName ? `Combo ${line.comboName}` : "", line.comboSelections?.join(", ") || "", line.priceOptionName || "", ...(line.dishOptions || []).map(option => restaurantDishOptionLabel(option)), ...(line.quickNotes || []).map(note => note.name)].filter(Boolean).join(" · ");
      const lineTotal = round(line.quantity * line.price + Number(line.icbperAmount || 0));
      return <li key={`${line.productId}-${index}`}><div><span><b>{line.quantity} ×</b> {name}</span>{details && <small>{details}</small>}{showUnitPrices && <small>Precio unitario: {orderMoney(record, line.price)}</small>}</div><strong>{orderMoney(record, lineTotal)}</strong></li>;
    })}{record.data.service === "Delivery" && record.data.deliveryFeePayer === "El restaurante" && number(record, "deliveryFee") > 0 && <li><div><span><b>1 ×</b> Envío</span></div><strong>{orderMoney(record, number(record, "deliveryFee"))}</strong></li>}</ul>
    <dl className="spec-prebill-totals"><div><dt>Total de la cuenta</dt><dd>{orderMoney(record, total)}</dd></div>{paid > 0 && <><div><dt>Abonado</dt><dd>{orderMoney(record, paid)}</dd></div><div className="spec-prebill-balance"><dt>Saldo pendiente</dt><dd>{orderMoney(record, balance)}</dd></div></>}</dl>
    <footer>{footer}</footer>
    {template === "Con tu negocio" && <small className="spec-prebill-branch">{branchName}</small>}
  </article>;
}

const resources = {
  tables: { title: "Salones y Mesas", singular: "mesa", fields: [["name", "Nombre / número", "text", true], ["salon", "Salón", "text", true], ["seats", "Comensales", "number", true]] },
  rooms: { title: "Habitaciones", singular: "habitación", fields: [["name", "Número / nombre", "text", true], ["floor", "Piso", "text", true], ["type", "Tipo de habitación", "text", true], ["capacity", "Personas", "number", true], ["rate", "Tarifa por noche", "number", true]] },
  equipment: { title: "Equipos", singular: "equipo", fields: [["type", "Tipo de equipo", "text", true], ["identifier", "Placa, IMEI o número de serie", "text", true], ["brand", "Marca", "text", false], ["model", "Modelo", "text", false], ["clientName", "Nombre del propietario", "text", true], ["document", "Documento del propietario", "text", false], ["notes", "Observaciones", "textarea", false]] },
} as const;
type ResourceKind = keyof typeof resources;
function ResourcePage({ state, onAction, resource }: PageProps & { resource: ResourceKind }) {
  const config = resources[resource];
  const allRecords = state.records.filter(record => record.module === resource);
  const [query, setQuery] = useState(""), [editing, setEditing] = useState<ModuleRecord | "new" | null>(null), [confirm, setConfirm] = useState<ModuleRecord | null>(null), [showArchived, setShowArchived] = useState(false);
  const [roomTypeId, setRoomTypeId] = useState(""), [roomCapacity, setRoomCapacity] = useState("2"), [roomRate, setRoomRate] = useState("0");
  const roomTypes = resource === "rooms" ? getRecords(state, "room-types") : [];
  const editingRoomType = editing === "new" ? undefined : editing && resource === "rooms" ? roomTypes.find(item => item.id === Number(editing.data.roomTypeId)) || roomTypes.find(item => value(item, "name") === value(editing, "type")) : undefined;
  const useRoomTypes = resource === "rooms" && roomTypes.length > 0 && (editing === "new" || Boolean(editingRoomType));
  const mutation = useMutation(onAction);
  const records = allRecords.filter(record => (record.status === "archived") === showArchived);
  const filtered = records.filter(record => Object.values(record.data).join(" ").toLowerCase().includes(query.toLowerCase()));
  function beginEdit(record: ModuleRecord | "new") {
    const roomType = record === "new" ? undefined : roomTypes.find(item => item.id === Number(record.data.roomTypeId)) || roomTypes.find(item => value(item, "name") === value(record, "type"));
    setRoomTypeId(roomType ? String(roomType.id) : "");
    setRoomCapacity(record === "new" ? "2" : value(record, "capacity"));
    setRoomRate(record === "new" ? "0" : value(record, "rate"));
    setEditing(record);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget), data: RecordData = {};
    config.fields.forEach(([key, , type]) => { data[key] = type === "number" ? Number(form.get(key)) : String(form.get(key) || ""); });
    if (resource === "rooms" && useRoomTypes) {
      const selectedType = roomTypes.find(item => item.id === Number(form.get("roomTypeId")));
      if (!selectedType) { await mutation.run({ type: "module", module: resource, operation: "save", data }); return; }
      data.type = String(selectedType.data.name);
      data.roomTypeId = selectedType.id;
      data.capacity = Number(form.get("capacity"));
      data.rate = Number(form.get("rate"));
    }
    const result = await mutation.run({ type: "module", module: resource, operation: "save", ...(editing && editing !== "new" ? { id: editing.id } : {}), data });
    if (result) setEditing(null);
  }

  return <section className="specialized-page">
    <ModuleHeader title={config.title} icon={resource === "rooms" ? <BedDouble size={21}/> : resource === "equipment" ? <Wrench size={21}/> : <Utensils size={21}/>} links={<>{resource === "rooms" && <><Link className="btn" href="/sys/hotelconfig/tipos">Tipos de habitación</Link><Link className="btn" href="/sys/hotelconfig/plano">Plano</Link></>}<Link className="btn" href={resource === "rooms" ? "/sys/hotel" : resource === "equipment" ? "/sys/taller" : "/sys/restaurante"}>Abrir {resource === "rooms" ? "recepción" : resource === "equipment" ? "taller" : "POS"}</Link></>}>
      {!showArchived && <button className="btn primary" onClick={() => beginEdit("new")}><Plus size={17}/> Registrar {config.singular}</button>}
    </ModuleHeader>
    <Feedback error={mutation.error} message={mutation.message}/>
    <div className="spec-board-toolbar"><SearchField query={query} setQuery={setQuery} placeholder={`Buscar ${config.title.toLowerCase()}…`}/><nav className="spec-tabs" aria-label={`Vista de ${config.title}`}><button className={!showArchived ? "selected" : ""} aria-pressed={!showArchived} onClick={() => setShowArchived(false)}>Activos <small>{allRecords.filter(record => record.status !== "archived").length}</small></button><button className={showArchived ? "selected" : ""} aria-pressed={showArchived} onClick={() => setShowArchived(true)}>Archivados <small>{allRecords.filter(record => record.status === "archived").length}</small></button></nav></div>
    <div className="spec-resource-grid">{filtered.map(record => {
      const activeOrder = !showArchived && resource === "tables" && getRecords(state, "orders").some(order => number(order, "tableId") === record.id && !["delivered", "cancelled", "archived"].includes(order.status));
      return <article className="panel spec-resource-card" key={record.id}>
        <header><strong>{value(record, resource === "equipment" ? "identifier" : "name")}</strong><Status status={activeOrder ? "occupied" : record.status}/></header>
        {showArchived && <small className="spec-note">Estado anterior: {labels[String(record.data.archivedFromStatus || "")] || String(record.data.archivedFromStatus || "Sin dato")}</small>}
        {config.fields.slice(1).map(([key, label]) => <p key={key}><span>{label}</span><b>{key === "rate" ? money(number(record, key)) : value(record, key) || "—"}</b></p>)}
        <div className="spec-card-actions">
          {showArchived ? <button className="btn" disabled={mutation.busy} onClick={() => void mutation.run({ type: "module", module: resource, operation: "restore", id: record.id }, `${config.singular} restaurado.`)}>Restaurar</button> : <>
            <button className="btn" onClick={() => beginEdit(record)}>Editar</button>
            {resource === "rooms" && record.status !== "available" && <button className="btn" disabled={mutation.busy} onClick={() => void mutation.run({ type: "module", module: resource, operation: "transition", id: record.id, status: "available" })}>Marcar libre</button>}
            {resource === "rooms" && record.status === "available" && <button className="btn" disabled={mutation.busy} onClick={() => void mutation.run({ type: "module", module: resource, operation: "transition", id: record.id, status: "blocked" })}>Bloquear</button>}
            <button className="icon-button" aria-label={`Archivar ${value(record, resource === "equipment" ? "identifier" : "name")}`} onClick={() => setConfirm(record)}><Trash2 size={16}/></button>
          </>}
        </div>
      </article>;
    })}</div>
    {!filtered.length && <Empty icon={<Package size={36}/>}><p>{showArchived ? `No hay ${config.title.toLowerCase()} archivados.` : `Aún no registras ${config.title.toLowerCase()}.`}</p>{!showArchived && <button className="btn primary" onClick={() => beginEdit("new")}>Registrar {config.singular}</button>}</Empty>}
    {editing && <Dialog title={`${editing === "new" ? "Registrar" : "Editar"} ${config.singular}`} onClose={() => setEditing(null)} busy={mutation.busy}><form onSubmit={save}><div className="spec-dialog-body"><div className="form-grid">{config.fields.map(([key, label, type, required]) => <label className="field" key={key}>{label}{required ? " *" : ""}{type === "textarea" ? <textarea name={key} defaultValue={editing === "new" ? "" : value(editing, key)} maxLength={2000}/> : useRoomTypes && key === "type" ? <><select name="roomTypeId" required value={roomTypeId} onChange={event => { const selected = roomTypes.find(item => String(item.id) === event.target.value); setRoomTypeId(event.target.value); if (selected) { setRoomCapacity(String(selected.data.capacity)); setRoomRate(String(selected.data.rate)); } }}><option value="">Selecciona un tipo</option>{roomTypes.map(item => <option key={item.id} value={item.id}>{value(item, "name")} · {money(number(item, "rate"))} / noche</option>)}</select><small>Personas y tarifa se copian como valores iniciales; puedes ajustarlos por habitación.</small></> : resource === "rooms" && key === "capacity" && useRoomTypes ? <input name={key} type="number" min="1" max="100" step="1" required={required} value={roomCapacity} onChange={event => setRoomCapacity(event.target.value)}/> : resource === "rooms" && key === "rate" && useRoomTypes ? <input name={key} type="number" min="0" step=".01" required={required} value={roomRate} onChange={event => setRoomRate(event.target.value)}/> : <input name={key} type={type} min={key === "rate" ? 0 : 1} step={key === "rate" ? ".01" : "1"} required={required} defaultValue={editing === "new" ? type === "number" ? key === "rate" ? "0" : "2" : "" : value(editing, key)} maxLength={250}/>}</label>)}</div><Feedback error={mutation.error}/></div><footer><button className="btn" type="button" onClick={() => setEditing(null)} disabled={mutation.busy}>Cancelar</button><button className="btn primary" disabled={mutation.busy}>Guardar</button></footer></form></Dialog>}
    {confirm && <Dialog title={`Archivar ${config.singular}`} onClose={() => setConfirm(null)} busy={mutation.busy}><div className="spec-dialog-body"><p>Se ocultará de los registros activos. El historial permanecerá guardado.</p><Feedback error={mutation.error}/></div><footer><button className="btn" onClick={() => setConfirm(null)}>Volver</button><button className="btn primary" disabled={mutation.busy} onClick={async () => { if (await mutation.run({ type: "module", module: resource, operation: "archive", id: confirm.id })) setConfirm(null); }}>Archivar</button></footer></Dialog>}
  </section>;
}
function HotelFloorPlanPage({ state, onAction }: PageProps) {
  const rooms = getRecords(state, "rooms");
  const references = state.records.filter(record => record.module === "room-plan");
  const floors = [...new Set(rooms.map(room => value(room, "floor").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
  const [selectedFloor, setSelectedFloor] = useState("");
  const [showArchivedReferences, setShowArchivedReferences] = useState(false);
  const floor = floors.includes(selectedFloor) ? selectedFloor : floors[0] || "";
  const [addingReference, setAddingReference] = useState(false);
  const canvas = useRef<HTMLDivElement>(null);
  const mutation = useMutation(onAction);
  const floorRooms = rooms.filter(room => value(room, "floor").trim() === floor);
  const floorReferences = references.filter(item => item.status !== "archived" && value(item, "floor").trim() === floor);
  const archivedReferences = references.filter(item => item.status === "archived" && value(item, "floor").trim() === floor);
  const point = (event: { clientX: number; clientY: number }) => {
    const bounds = canvas.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return null;
    return {
      x: Math.max(0, Math.min(86, Math.round((event.clientX - bounds.left) / bounds.width * 100))),
      y: Math.max(0, Math.min(82, Math.round((event.clientY - bounds.top) / bounds.height * 100))),
    };
  };
  async function moveItem(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const [kind, rawId] = event.dataTransfer.getData("text/plain").split(":");
    const id = Number(rawId), position = point(event);
    if (!position || !Number.isSafeInteger(id) || id <= 0) return;
    if (kind === "room") {
      await mutation.run({ type: "module", module: "rooms", operation: "updatePlanPosition", id, data: { x: position.x, y: position.y } }, "Habitación acomodada.");
    } else if (kind === "reference") {
      const reference = floorReferences.find(item => item.id === id);
      if (reference) await mutation.run({ type: "module", module: "room-plan", operation: "save", id, data: { ...reference.data, floor, x: position.x, y: position.y } }, "Referencia acomodada.");
    }
  }
  async function addReference(event: MouseEvent<HTMLDivElement>) {
    if (!addingReference) return;
    const position = point(event), name = window.prompt("Texto de la referencia (por ejemplo, escalera o recepción):")?.trim();
    setAddingReference(false);
    if (!position || !name) return;
    await mutation.run({ type: "module", module: "room-plan", operation: "save", data: { floor, name, x: position.x, y: position.y } }, "Referencia agregada al plano.");
  }
  const coordinates = (record: ModuleRecord, index: number) => ({
    x: typeof record.data.planX === "number" ? record.data.planX : typeof record.data.x === "number" ? record.data.x : 8 + index % 4 * 21,
    y: typeof record.data.planY === "number" ? record.data.planY : typeof record.data.y === "number" ? record.data.y : 12 + Math.floor(index / 4) * 22,
  });
  return <section className="specialized-page">
    <ModuleHeader title="El plano de tu hotel" icon={<BedDouble size={22}/>} links={<><Link className="btn" href="/sys/hotelconfig/habitaciones">Habitaciones</Link><Link className="btn" href="/sys/hotel">Abrir recepción</Link></>}>
      <Link className="btn" href="/sys/hotelconfig/tipos">Tipos de habitación</Link>
    </ModuleHeader>
    <div className="panel spec-hotel-plan-tools">
      <div><strong>Acomoda las piezas por piso</strong><p className="spec-note">Arrastra una habitación o referencia. La posición se guarda en la sucursal activa.</p></div>
      <div className="spec-hotel-plan-actions">
        {floors.length > 0 && <label className="field">Piso<select value={floor} onChange={event => setSelectedFloor(event.target.value)}>{floors.map(item => <option key={item}>{item}</option>)}</select></label>}
        <Link className="btn" href="/sys/hotelconfig/habitaciones"><Plus size={16}/> Habitación</Link>
        <button type="button" className={`btn ${addingReference ? "primary" : ""}`} disabled={!floor || mutation.busy} onClick={() => setAddingReference(value => !value)}><Plus size={16}/> Referencia</button>
      </div>
    </div>
    <Feedback error={mutation.error} message={mutation.message}/>
    {!floor ? <div className="panel spec-hotel-plan-empty"><BedDouble size={32}/><h2>Aún no hay pisos ni habitaciones</h2><p>Registra una habitación con su piso para empezar el plano.</p><Link className="btn primary" href="/sys/hotelconfig/habitaciones"><Plus size={16}/> Registrar habitación</Link></div> : <div ref={canvas} className={`spec-hotel-plan-canvas ${addingReference ? "adding" : ""}`} onDragOver={event => event.preventDefault()} onDrop={event => void moveItem(event)} onClick={event => void addReference(event)}>
      {floorRooms.map((room, index) => { const position = coordinates(room, index); return <article key={`room-${room.id}`} className="spec-hotel-plan-item room" draggable onDragStart={event => event.dataTransfer.setData("text/plain", `room:${room.id}`)} style={{ left: `${position.x}%`, top: `${position.y}%` }}><strong>{value(room, "name")}</strong><small>{value(room, "type")} · {value(room, "capacity")} personas</small><span className={`badge ${room.status === "available" ? "green" : room.status === "cleaning" ? "amber" : "red"}`}>{labels[room.status] || room.status}</span></article>; })}
      {floorReferences.map((reference, index) => { const position = coordinates(reference, index); return <article key={`reference-${reference.id}`} className="spec-hotel-plan-item reference" draggable onDragStart={event => event.dataTransfer.setData("text/plain", `reference:${reference.id}`)} style={{ left: `${position.x}%`, top: `${position.y}%` }}><span>◆</span><strong>{value(reference, "name")}</strong><button type="button" className="icon-button" aria-label={`Quitar referencia ${value(reference, "name")}`} onClick={event => { event.stopPropagation(); void mutation.run({ type: "module", module: "room-plan", operation: "archive", id: reference.id }, "Referencia quitada del plano."); }}>×</button></article>; })}
      {!floorRooms.length && <p className="spec-hotel-plan-hint">Este piso aún no tiene habitaciones.</p>}
      {addingReference && <p className="spec-hotel-plan-hint">Haz clic en el plano para colocar una referencia.</p>}
    </div>}
    {archivedReferences.length > 0 && <div className="panel spec-hotel-plan-archived"><button type="button" className="btn" aria-expanded={showArchivedReferences} onClick={() => setShowArchivedReferences(value => !value)}>Referencias archivadas · {archivedReferences.length}</button>{showArchivedReferences && archivedReferences.map(reference => <div key={reference.id}><span>{value(reference, "name")}</span><button type="button" className="btn small" disabled={mutation.busy} onClick={() => void mutation.run({ type: "module", module: "room-plan", operation: "restore", id: reference.id }, "Referencia restaurada.")}>Restaurar</button></div>)}</div>}
  </section>;
}

function HotelPage({ state, onAction, currentUser, routeQuery = {} }: PageProps & Pick<Props, "routeQuery">) {
  const allBookings = state.records.filter(record => record.module === "bookings"), bookings = allBookings.filter(record => record.status !== "archived");
  const initialPaymentBooking = linkedModuleRecord(routeQuery.paymentBookingId, bookings);
  const initialBookingDetails = initialPaymentBooking ? undefined : linkedModuleRecord(routeQuery.bookingId, allBookings);
  const [view, setView] = useState("board"), [query, setQuery] = useState(""), [floorFilter, setFloorFilter] = useState("all"), [editingId, setEditingId] = useState<number | "new" | null>(initialPaymentBooking?.id ?? null), [initialRoom, setInitialRoom] = useState<number | null>(null), [transition, setTransition] = useState<{ record: ModuleRecord; status: string; noShow?: boolean; reason?: string } | null>(null);
  const [linkedDetails, setLinkedDetails] = useState<ModuleRecord | null>(initialBookingDetails ?? null);
  const rooms = getRecords(state, "rooms"), archivedBookings = allBookings.filter(record => record.status === "archived"), hotelSettings = getRecords(state, "hotel-settings")[0], payAtCheckIn = hotelSettings?.data.paymentTiming === "Al ingresar", open = bookings.filter(booking => ["reserved", "occupied"].includes(booking.status));
  const canCancelWithAdvance = currentUser ? canPerformAction(currentUser, { type: "module", module: "bookings", operation: "cancelWithAdvance" }) : false;
  const floors = [...new Set(rooms.map(room => value(room, "floor").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
  const selectedFloor = floorFilter === "all" || floors.includes(floorFilter) ? floorFilter : "all";
  const visibleBookings = view === "archived" ? archivedBookings : bookings;
  const mutation = useMutation(onAction), editing = editingId === "new" ? "new" : bookings.find(record => record.id === editingId);
  function start(roomId?: number) { setInitialRoom(roomId || null); setEditingId("new"); }
  async function cancelClosedStay(booking: ModuleRecord) {
    const number = String(booking.data.documentNumber || `#${booking.id}`);
    const message = `Se anulará el comprobante local ${number} y se registrará en Caja Chica la devolución de los pagos enlazados. La habitación permanecerá en limpieza.`;
    if (!window.confirm(`¿Anular el comprobante de esta estadía? ${message}`)) return;
    await mutation.run({ type: "module", module: "bookings", operation: "cancel", id: booking.id }, "Comprobante anulado; la devolución quedó enlazada en Caja Chica.");
  }
  if (view === "rooms") return <><div className="spec-return"><button className="btn" onClick={() => setView("board")}>← Recepción</button></div><ResourcePage state={state} onAction={onAction} resource="rooms"/></>;
  return <section className="specialized-page">
    <ModuleHeader title="Recepción" icon={<BedDouble size={22}/>} links={<><Link className="btn" href="/sys/hotelconfig"><Settings size={17}/> Configuración</Link><Link className="btn" href="/sys/hotelconfig/tipos">Tipos de habitación</Link><Link className="btn" href="/sys/hotelconfig/plano">Plano</Link><Link className="btn" href="/sys/client?campos=1">Campos de huéspedes</Link><button className="btn" onClick={() => setView("rooms")}><BedDouble size={17}/> Habitaciones</button></>}>
      <button className="btn primary" onClick={() => start()} disabled={!rooms.length}><Plus size={17}/> Nueva estadía</button>
    </ModuleHeader>
    <Feedback error={mutation.error} message={mutation.message}/>
    <div className="spec-board-toolbar"><nav className="spec-tabs" aria-label="Vista de hotel">
      <button className={view === "board" ? "selected" : ""} onClick={() => setView("board")}>Tablero</button>
      <button className={view === "stays" ? "selected" : ""} onClick={() => setView("stays")}>Estadías abiertas <small>{open.length}</small></button>
      <button className={view === "history" ? "selected" : ""} onClick={() => setView("history")}>Historial</button>
      <button className={view === "archived" ? "selected" : ""} onClick={() => setView("archived")}>Archivadas <small>{archivedBookings.length}</small></button>
    </nav><SearchField query={query} setQuery={setQuery} placeholder="Habitación, huésped o tipo…"/></div>
    <div className="spec-legend">{["available", "occupied", "overdue", "reserved", "cleaning", "blocked"].map(status => <Status key={status} status={status}/>)}</div>
    {view === "board" && floors.length > 1 && <nav className="spec-tabs" aria-label="Filtrar habitaciones por piso"><button className={selectedFloor === "all" ? "selected" : ""} onClick={() => setFloorFilter("all")}>Todos los pisos <small>{rooms.length}</small></button>{floors.map(floor => <button className={selectedFloor === floor ? "selected" : ""} key={floor} onClick={() => setFloorFilter(floor)}>Piso {floor}<small>{rooms.filter(room => value(room, "floor").trim() === floor).length}</small></button>)}</nav>}
    {view === "board" ? <div className="spec-room-grid">{rooms.filter(room => (selectedFloor === "all" || value(room, "floor").trim() === selectedFloor) && `${value(room, "name")} ${value(room, "type")} ${open.filter(booking => number(booking, "roomId") === room.id).map(booking => value(booking, "clientName")).join(" ")}`.toLowerCase().includes(query.toLowerCase())).map(room => {
      const roomBookings = open.filter(booking => !booking.data.noShowRoomReleasedAt);
      const occupant = roomBookings.find(booking => number(booking, "roomId") === room.id && booking.status === "occupied"), reservation = roomBookings.find(booking => number(booking, "roomId") === room.id && booking.status === "reserved");
      const status = occupant ? hotelIsOverdue(occupant, hotelSettings) ? "overdue" : "occupied" : reservation ? hotelIsOverdue(reservation, hotelSettings) ? "overdue" : "reserved" : room.status;
      return <article className={`spec-room panel state-${status}`} key={room.id}>
        <header><span>HABITACIÓN</span><Status status={status}/></header><h2>{value(room, "name")}</h2><p>{value(room, "type")} · Piso {value(room, "floor")}</p>
        {occupant ? <><strong>{value(occupant, "clientName")}</strong><p><Clock3 size={14}/> Sale: {dateLabel(value(occupant, "checkOut"))}</p>{status === "overdue" && <p className="spec-overdue-note">Salida vencida; recepción decide si cobra o amplía la estadía.</p>}<div className="spec-room-balance">Por cobrar <b>{money(round(number(occupant, "total") - number(occupant, "paid")))}</b></div><button className="btn" onClick={() => setEditingId(occupant.id)}>Ver estadía / abonar</button><button className="btn primary" onClick={() => setTransition({ record: occupant, status: "finished" })}>Check-out</button></> : <><strong>{money(number(room, "rate"))}<small> / noche</small></strong>{reservation && <p className="spec-note">Reserva: {value(reservation, "clientName")} · {dateLabel(value(reservation, "checkIn"))}</p>}{status === "cleaning" ? <button className="btn" disabled={mutation.busy} onClick={() => mutation.run({ type: "module", module: "rooms", operation: "transition", id: room.id, status: "available" })}>Limpieza terminada</button> : reservation ? <><button className="btn primary" onClick={() => setTransition({ record: reservation, status: "occupied" })}>Check-in</button>{hotelIsOverdue(reservation, hotelSettings) && <button className="btn" onClick={() => setTransition({ record: reservation, status: "cancelled", noShow: true })}>No se presentó</button>}</> : <button className="btn primary" disabled={status === "blocked"} onClick={() => start(room.id)}>Nueva estadía</button>}</>}
      </article>;
    })}</div> : <div className="panel table-wrap"><table><thead><tr><th>Habitación</th><th>Huésped</th><th>Entrada / salida</th><th>Estado</th><th>Comprobante</th><th>Total</th><th>Saldo</th><th>Acciones</th></tr></thead><tbody>
      {visibleBookings.filter(booking => (view === "stays" ? ["reserved", "occupied"].includes(booking.status) : true) && `${value(booking, "clientName")} ${rooms.find(room => room.id === number(booking, "roomId"))?.data.name || ""}`.toLowerCase().includes(query.toLowerCase())).map(booking => <tr key={booking.id}>
        <td>{rooms.find(room => room.id === number(booking, "roomId"))?.data.name as string || "—"}</td><td>{value(booking, "clientName")}</td>
        <td>{dateLabel(value(booking, "checkIn"))}<br/>{dateLabel(value(booking, "checkOut"))}</td>
        <td><Status status={hotelIsOverdue(booking, hotelSettings) ? "overdue" : booking.status}/>{booking.status === "archived" && <small>Estado anterior: {labels[String(booking.data.archivedFromStatus || "")] || String(booking.data.archivedFromStatus || "Sin dato")}</small>}{booking.status === "reserved" && number(booking, "paid") > 0 && !canCancelWithAdvance && <small>Para cancelar con adelanto, pide el permiso correspondiente.</small>}{value(booking, "noShowReason") && <small>{value(booking, "noShowReason")}</small>}{booking.data.advanceCancellationHandling === "retained-pending-policy" && <small>Adelanto conservado; tratamiento por definir</small>}{value(booking, "cancellationReason") && <small>Motivo: {value(booking, "cancellationReason")}</small>}{value(booking, "autoExtendedAt") && <small>Se añadieron {value(booking, "autoExtendedNights")} noche(s) automáticamente.</small>}</td>
        <td>{value(booking, "documentNumber") || "—"}{number(booking, "documentSaleId") > 0 && state.sales.some(sale => sale.id === number(booking, "documentSaleId")) && <> · <Link href={saleReceiptHref(number(booking, "documentSaleId"), state, String(booking.data.branchId || state.activeBranchId), String(booking.data.warehouseId || ""))}>Ver recibo</Link></>}</td><td>{money(number(booking, "total"))}</td><td>{money(round(number(booking, "total") - number(booking, "paid")))}</td>
        <td><div className="spec-card-actions">
          {view === "archived" && <button className="btn small" disabled={mutation.busy} onClick={() => void mutation.run({ type: "module", module: "bookings", operation: "restore", id: booking.id }, "Estadía restaurada.")}>Restaurar</button>}
          {["reserved", "occupied"].includes(booking.status) && <button className="btn small" onClick={() => setEditingId(booking.id)}>Ver / abonar</button>}
          {booking.status === "reserved" && <><button className="btn small primary" onClick={() => setTransition({ record: booking, status: "occupied" })}>Check-in</button>{hotelIsOverdue(booking, hotelSettings) && <button className="btn small" onClick={() => setTransition({ record: booking, status: "cancelled", noShow: true })}>No se presentó</button>}<button className="btn small" disabled={number(booking, "paid") > 0 && !canCancelWithAdvance} title={number(booking, "paid") > 0 && !canCancelWithAdvance ? "Requiere permiso: Cancelar reserva con adelanto" : "Cancelar reserva"} onClick={() => setTransition({ record: booking, status: "cancelled", reason: "" })}>Cancelar</button></>}
          {booking.status === "occupied" && <button className="btn small primary" onClick={() => setTransition({ record: booking, status: "finished" })}>Check-out</button>}
          {booking.status === "finished" && number(booking, "documentSaleId") > 0 && <button className="btn small" disabled={mutation.busy} onClick={() => void cancelClosedStay(booking)}>Anular comprobante</button>}
          {view !== "archived" && ["finished", "cancelled"].includes(booking.status) && <button className="btn small" disabled={mutation.busy} onClick={() => void mutation.run({ type: "module", module: "bookings", operation: "archive", id: booking.id }, "Estadía archivada.")}>Archivar</button>}
        </div></td>
      </tr>)}
    </tbody></table>{!visibleBookings.length && <Empty icon={<BedDouble size={32}/>}><p>{view === "archived" ? "No hay estadías archivadas." : "Sin estadías registradas."}</p></Empty>}</div>}
    {!rooms.length && <Empty icon={<BedDouble size={38}/>}><p>Configura tus habitaciones para comenzar.</p><button className="btn primary" onClick={() => setView("rooms")}>Agregar habitaciones</button></Empty>}
    {editing && <BookingDialog state={state} onAction={onAction} booking={editing} roomId={initialRoom} onClose={() => setEditingId(null)}/>}
    {linkedDetails && <LinkedModuleRecordDialog record={linkedDetails} state={state} onClose={() => setLinkedDetails(null)}/>}
    {transition && <Dialog title={transition.noShow ? "Marcar no presentado" : transition.status === "occupied" ? "Confirmar check-in" : transition.status === "finished" ? "Confirmar check-out" : "Cancelar reserva"} onClose={() => setTransition(null)} busy={mutation.busy}>
      <div className="spec-dialog-body"><p><strong>{value(transition.record, "clientName")}</strong></p><p>{transition.status === "finished" ? `Se cerrará la estadía, generará ${String(hotelSettings?.data.defaultReceipt || "Boleta")} local y la habitación pasará a limpieza. El saldo debe estar cancelado.` : transition.status === "occupied" ? payAtCheckIn ? "El hotel cobra al ingresar: cancela el saldo completo antes de confirmar el check-in." : "Se marcará la habitación como ocupada para esta estadía." : transition.noShow ? "La reserva quedará como no presentada y la habitación se liberará. Los adelantos se conservarán; no se registrará una devolución." : Number(transition.record.data.paid || 0) > 0 ? "Esta reserva tiene adelanto. Se conservarán el historial de pagos y los movimientos de Caja Chica; no se generará una devolución automática. La acción requiere permiso para cancelar reservas con adelanto." : "La habitación volverá a estar disponible para estas fechas."}</p>
        {transition.status === "cancelled" && !transition.noShow && Number(transition.record.data.paid || 0) > 0 && <label className="field">Motivo de anulación<input required maxLength={300} value={transition.reason || ""} onChange={event => setTransition(current => current ? { ...current, reason: event.target.value } : current)}/></label>}
        {transition.status === "occupied" && <GuestFieldsSummary record={transition.record} state={state}/>}<Feedback error={mutation.error}/></div>
      <footer><button className="btn" onClick={() => setTransition(null)}>Volver</button><button className="btn primary" disabled={mutation.busy || (transition.status === "cancelled" && !transition.noShow && Number(transition.record.data.paid || 0) > 0 && !transition.reason?.trim())} onClick={async () => { const withAdvance = transition.status === "cancelled" && !transition.noShow && Number(transition.record.data.paid || 0) > 0; if (await mutation.run({ type: "module", module: "bookings", operation: withAdvance ? "cancelWithAdvance" : "transition", id: transition.record.id, status: transition.status, ...(transition.noShow ? { noShow: true } : {}), ...(withAdvance ? { reason: transition.reason } : {}) }, withAdvance ? "Reserva cancelada; adelanto y movimientos conservados." : undefined)) setTransition(null); }}>Confirmar</button></footer>
    </Dialog>}
  </section>;
}
function linkedRecordEntries(value: JsonValue | undefined): RecordData[] {
  return Array.isArray(value) ? value.filter((item): item is RecordData => typeof item === "object" && item !== null && !Array.isArray(item)) : [];
}

function LinkedModuleRecordDialog({ record, state, onClose }: { record: ModuleRecord; state: AppState; onClose: () => void }) {
  const isStay = record.module === "bookings";
  const room = state.records.find(item => item.module === "rooms" && item.id === number(record, "roomId"));
  const roomType = state.records.find(item => item.module === "room-types" && item.id === number(record, "roomTypeId"));
  const equipment = state.records.find(item => item.module === "equipment" && item.id === number(record, "equipmentId"));
  const sourceAppointmentId = number(record, "sourceAppointmentId");
  const sourceAppointment = sourceAppointmentId > 0 ? state.records.find(item => item.module === "workshop-appointments" && item.id === sourceAppointmentId && String(item.data.branchId || state.activeBranchId) === String(record.data.branchId || state.activeBranchId)) : undefined;
  const payments = linkedRecordEntries(record.data.payments);
  const extraServices = linkedRecordEntries(record.data.extraServices);
  const inventoryParts = linkedRecordEntries(record.data.inventoryParts);
  const documentSaleId = number(record, "documentSaleId"), hasDocumentSale = documentSaleId > 0 && state.sales.some(sale => sale.id === documentSaleId);
  const inventoryTotal = inventoryParts.reduce((total, part) => total + Number(part.quantity || 0) * Number(part.price || 0) + (part.icbperApplies === true ? Number(part.quantity || 0) * Number(part.icbperRate || ICBPER_UNIT_RATE_PEN) : 0), 0);
  const total = isStay ? number(record, "total") : Math.round((number(record, "laborCost") + number(record, "partsCost") + inventoryTotal) * 100) / 100;
  const paid = number(record, "paid"), balance = Math.max(0, Math.round((total - paid) * 100) / 100);
  const title = isStay ? `Estadía ${value(record, "documentNumber") || `#${record.id}`}` : `Orden ${value(record, "number") || `OS-${String(record.id).padStart(6, "0")}`}`;
  return <Dialog title={title} onClose={onClose} wide={!isStay} className="linked-record-dialog">
    <div className="spec-dialog-body">
      <div className="spec-linked-record-grid">
        <p><small>Estado</small><strong>{labels[record.status] || record.status}</strong></p>
        <p><small>Cliente</small><strong>{value(record, "clientName") || "—"}</strong></p>
        {isStay ? <>
          <p><small>Habitación</small><strong>{room ? `${value(room, "name")} · ${value(room, "type")}` : roomType ? value(roomType, "name") : "Sin asignar"}</strong></p>
          <p><small>Entrada / salida</small><strong>{value(record, "checkIn") ? dateLabel(value(record, "checkIn")) : "—"} / {value(record, "checkOut") ? dateLabel(value(record, "checkOut")) : "—"}</strong></p>
          <p><small>Comprobante local</small><strong>{value(record, "documentNumber") || "Pendiente"}{hasDocumentSale && <> · <Link href={saleReceiptHref(documentSaleId, state, String(record.data.branchId || state.activeBranchId), String(record.data.warehouseId || ""))}>Ver recibo</Link></>}</strong></p>
          <p><small>Tarifa por noche</small><strong>{money(number(record, "rate"))}</strong></p>
        </> : <>
          <p><small>Equipo</small><strong>{equipment ? `${value(equipment, "identifier")} · ${value(equipment, "brand")} ${value(equipment, "model")}` : "Sin equipo vinculado"}</strong></p>
          <p><small>Técnico</small><strong>{value(record, "technician") || "Sin asignar"}</strong></p>
          <p><small>Fecha prometida</small><strong>{value(record, "promisedAt") ? dateLabel(value(record, "promisedAt")) : "—"}</strong></p>
          <p><small>Comprobante local</small><strong>{value(record, "documentNumber") || "Pendiente"}{hasDocumentSale && <> · <Link href={saleReceiptHref(documentSaleId, state, String(record.data.branchId || state.activeBranchId), String(record.data.warehouseId || ""))}>Ver recibo</Link></>}</strong></p>
          <p><small>Mano de obra</small><strong>{money(number(record, "laborCost"))}</strong></p>
          <p><small>Otros cargos / repuestos</small><strong>{money(number(record, "partsCost"))}</strong></p>
        </>}
        <p><small>Total</small><strong>{money(total)}</strong></p>
        <p><small>Pagado</small><strong>{money(paid)}</strong></p>
        <p><small>Saldo</small><strong>{money(balance)}</strong></p>
      </div>
      {!isStay && value(record, "problem") && <section className="spec-note"><strong>Problema informado</strong><p>{value(record, "problem")}</p>{value(record, "diagnosis") && <p><strong>Diagnóstico:</strong> {value(record, "diagnosis")}</p>}</section>}
      {!isStay && sourceAppointment && <section className="spec-note"><strong>Cita de origen</strong><p>{value(sourceAppointment, "date") ? dateLabel(value(sourceAppointment, "date")) : "Fecha no guardada"} · {value(sourceAppointment, "time") || "Hora no guardada"} · {value(sourceAppointment, "durationMinutes") || "—"} min</p><p>{value(sourceAppointment, "problem")}</p><Link href={`/sys/tallercitas?appointmentId=${sourceAppointment.id}&branchId=${encodeURIComponent(String(sourceAppointment.data.branchId || state.activeBranchId))}${value(record, "warehouseId") ? `&warehouseId=${encodeURIComponent(value(record, "warehouseId"))}` : ""}`}>Abrir cita</Link></section>}
      {isStay && extraServices.length > 0 && <section className="spec-payment-history"><h3>Servicios adicionales</h3><ul>{extraServices.map((item, index) => {
        const product = state.products.find(candidate => candidate.id === Number(item.productId || 0));
        return <li key={`${String(item.productId)}-${index}`}><span>{product?.name || `Servicio #${String(item.productId || "")}`} · {Number(item.quantity || 0)}</span><strong>{money(Number(item.quantity || 0) * Number(item.price || 0))}</strong></li>;
      })}</ul></section>}
      {!isStay && inventoryParts.length > 0 && <section className="spec-payment-history"><h3>Repuestos del inventario</h3><ul>{inventoryParts.map((item, index) => {
        const product = state.products.find(candidate => candidate.id === Number(item.productId || 0));
        const lineTotal = Number(item.quantity || 0) * Number(item.price || 0) + (item.icbperApplies === true ? Number(item.quantity || 0) * Number(item.icbperRate || ICBPER_UNIT_RATE_PEN) : 0);
        return <li key={`${String(item.productId)}-${index}`}><span>{product?.name || `Producto #${String(item.productId || "")}`} · {Number(item.quantity || 0)}</span><strong>{money(lineTotal)}</strong></li>;
      })}</ul></section>}
      {payments.length > 0 && <section className="spec-payment-history"><h3>Historial de pagos</h3><ul>{payments.map((payment, index) => {
        const cashMovementId = Number(payment.cashRecordId || 0);
        const cashRecord = Number.isSafeInteger(cashMovementId) && cashMovementId > 0 ? state.records.find(item => item.module === "cash" && item.id === cashMovementId && item.status !== "archived" && item.status !== "cancelled" && item.data.recordType !== "shift") : undefined;
        return <li key={`${String(payment.date || "")}-${index}`}><span>{payment.date ? dateLabel(String(payment.date)) : "Sin fecha"} · {String(payment.method || "Efectivo")}{payment.reference ? ` · ${String(payment.reference)}` : ""}{cashRecord && <> · <Link href={cashMovementHref(cashMovementId, String(payment.date || ""), String(cashRecord.data.branchId || record.data.branchId || state.activeBranchId), String(cashRecord.data.warehouseId || record.data.warehouseId || ""))}>Ver en Caja</Link></>}</span><strong>{money(Number(payment.amount || 0))}</strong></li>;
      })}</ul></section>}
    </div>
    <footer><button className="btn" type="button" onClick={onClose}>Cerrar</button></footer>
  </Dialog>;
}

function GuestCustomFieldInput({ field, value: fieldValue, onChange }: { field: ClientCustomFieldDefinition; value: string | number | boolean | undefined; onChange: (value: string | number | boolean | undefined) => void }) {
  if (field.type === "longText") return <textarea required={field.required} rows={3} maxLength={2000} value={typeof fieldValue === "string" ? fieldValue : ""} onChange={event => onChange(event.target.value || undefined)}/>;
  if (field.type === "number") return <input required={field.required} type="number" min="0" step="any" value={typeof fieldValue === "number" ? fieldValue : ""} onChange={event => onChange(event.target.value === "" ? undefined : Number(event.target.value))}/>;
  if (field.type === "date") return <input required={field.required} type="date" value={typeof fieldValue === "string" ? fieldValue : ""} onChange={event => onChange(event.target.value || undefined)}/>;
  if (field.type === "select") return <select required={field.required} value={typeof fieldValue === "string" ? fieldValue : ""} onChange={event => onChange(event.target.value || undefined)}><option value="">Selecciona una opción</option>{field.options.map(option => <option key={option}>{option}</option>)}</select>;
  if (field.type === "boolean") return <select required={field.required} value={typeof fieldValue === "boolean" ? String(fieldValue) : ""} onChange={event => onChange(event.target.value === "" ? undefined : event.target.value === "true")}><option value="">Sin respuesta</option><option value="true">Sí</option><option value="false">No</option></select>;
  return <input required={field.required} maxLength={250} value={typeof fieldValue === "string" ? fieldValue : ""} onChange={event => onChange(event.target.value || undefined)}/>;
}

function GuestFieldsSummary({ record, state }: { record: ModuleRecord; state: AppState }) {
  const fields = state.settings.clientCustomFields || [];
  const values = record.data.guestCustomValues && typeof record.data.guestCustomValues === "object" && !Array.isArray(record.data.guestCustomValues) ? record.data.guestCustomValues as Record<string, string | number | boolean> : {};
  const client = state.clients.find(item => item.id === Number(record.data.clientId || 0));
  if (!fields.length && !record.data.nationality && !record.data.birthDate && !record.data.sex && !record.data.countryOfResidence && !client?.email && !client?.phone) return null;
  return <div className="spec-note"><strong>Datos del huésped</strong><p>{String(record.data.documentType || "Documento")}: {String(record.data.document || "—")} · Nacionalidad: {String(record.data.nationality || "—")}</p>{record.data.birthDate && <p>Fecha de nacimiento: {dateLabel(String(record.data.birthDate))}</p>}{record.data.sex && <p>Sexo: {String(record.data.sex)}</p>}{record.data.countryOfResidence && <p>País de residencia: {String(record.data.countryOfResidence)}</p>}{(client?.email || client?.phone) && <p>Contacto: {client.phone || "—"} · {client.email || "—"}</p>}{fields.map(field => <p key={field.id}>{field.name}: {typeof values[field.id] === "boolean" ? values[field.id] ? "Sí" : "No" : values[field.id] ?? "—"}</p>)}</div>;
}

function BookingDialog({ state, onAction, booking, roomId, onClose }: PageProps & { booking: ModuleRecord | "new"; roomId: number | null; onClose: () => void }) {
  const rooms = getRecords(state, "rooms"), roomTypes = getRecords(state, "room-types"), settings = getRecords(state, "hotel-settings")[0], existing = booking !== "new" ? booking : null, reservationsByType = !existing && !roomId && settings?.data.reservationsByType === "Sí" && roomTypes.length > 0;
  const customFields = state.settings.clientCustomFields || [];
  const existingClientId = existing && Number(existing.data.clientId || 0) > 0 ? String(existing.data.clientId) : "";
  const existingClient = state.clients.find(client => client.id === Number(existingClientId));
  const existingDocumentType = existing && typeof existing.data.documentType === "string" ? existing.data.documentType : existingClient?.documentType && existingClient.documentType !== "Sin documento" ? existingClient.documentType : "DNI";
  const existingCustomValues = existing?.data.guestCustomValues && typeof existing.data.guestCustomValues === "object" && !Array.isArray(existing.data.guestCustomValues) ? existing.data.guestCustomValues as Record<string, string | number | boolean> : existingClient?.customValues || {};
  const paymentHistory = existing && Array.isArray(existing.data.payments) ? existing.data.payments.filter((item): item is Record<string, JsonValue> => typeof item === "object" && item !== null && !Array.isArray(item)) : [];
  const initialHotelCharges: CartLine[] = existing && Array.isArray(existing.data.extraServices) ? existing.data.extraServices.filter((item): item is Record<string, JsonValue> => typeof item === "object" && item !== null && !Array.isArray(item)).map(item => ({ productId: Number(item.productId), quantity: Number(item.quantity), price: Number(item.price), icbperApplies: item.icbperApplies === true, ...(typeof item.icbperUnits === "number" ? { icbperUnits: item.icbperUnits } : {}), ...(typeof item.icbperRate === "number" ? { icbperRate: item.icbperRate } : {}), ...(typeof item.icbperAmount === "number" ? { icbperAmount: item.icbperAmount } : {}), ...(item.catalogPriceCurrency === "USD" ? { catalogPriceCurrency: "USD" as const } : item.catalogPriceCurrency === "PEN" ? { catalogPriceCurrency: "PEN" as const } : {}), ...(typeof item.catalogPriceExchangeRate === "number" ? { catalogPriceExchangeRate: item.catalogPriceExchangeRate } : {}), ...(typeof item.catalogPriceAmount === "number" ? { catalogPriceAmount: item.catalogPriceAmount } : {}) })) : [];
  const allHotelServices = state.products.filter(product => product.active && !product.exchangeProduct && !product.system && product.unit.trim().toLowerCase() === "servicio");
  const hotelPriceExchangeRate = Number(existing?.data.priceExchangeRate || settings?.data.exchangeRate || 0), hotelServicePrice = (product: Product) => Math.round(convertCurrencyAmount(product.price, product.priceCurrency || "PEN", "PEN", hotelPriceExchangeRate || 1) * 100) / 100;
  const hotelServices = allHotelServices.filter(product => (product.priceCurrency !== "USD" || hotelPriceExchangeRate > 0) && productSupportsDirectSale(product.taxType));
  const usdHotelServices = allHotelServices.filter(product => product.priceCurrency === "USD");
  const [hotelCharges, setHotelCharges] = useState<CartLine[]>(initialHotelCharges), [hotelServiceQuery, setHotelServiceQuery] = useState("");
  const unsupportedHotelCharges = hotelCharges.filter(line => { const product = state.products.find(item => item.id === line.productId); return !product || !productSupportsDirectSale(product.taxType) || line.catalogPriceCurrency === "USD" && Number(line.catalogPriceExchangeRate || hotelPriceExchangeRate) <= 0 || line.icbperApplies === true && !Number.isInteger(line.quantity); }).length;
  const detractionHotelCharges = hotelCharges.filter(line => Boolean(state.products.find(product => product.id === line.productId)?.detraccionCode)).length;
  const quickHotelServices = hotelServices.filter(product => !hotelCharges.some(line => line.productId === product.id)).slice(0, 4);
  const matchingHotelServices = hotelServiceQuery.trim() ? hotelServices.filter(product => !hotelCharges.some(line => line.productId === product.id) && product.name.toLowerCase().includes(hotelServiceQuery.trim().toLowerCase())).slice(0, 8) : [];
  const [expectedArrivalTime, setExpectedArrivalTime] = useState(existing ? value(existing, "expectedArrivalTime") : "");
  const [bookingMode, setBookingMode] = useState(reservationsByType ? "type" : "room"), [selectedTypeId, setSelectedTypeId] = useState(reservationsByType ? String(roomTypes[0]?.id || "") : ""), [selected, setSelected] = useState(existing ? String(number(existing, "roomId")) : roomId ? String(roomId) : ""), [checkIn, setCheckIn] = useState(existing ? value(existing, "checkIn") : today()), [checkOut, setCheckOut] = useState(existing ? value(existing, "checkOut") : nextDay(today())), [rate, setRate] = useState(existing ? number(existing, "rate") : rooms.find(room => room.id === roomId) ? number(rooms.find(room => room.id === roomId)!, "rate") : reservationsByType ? Number(roomTypes[0]?.data.rate || 0) : 0);
  const [guestClientId, setGuestClientId] = useState(existingClientId), [guestName, setGuestName] = useState(existing ? value(existing, "clientName") : ""), [guestDocumentType, setGuestDocumentType] = useState(existingDocumentType), [guestDocument, setGuestDocument] = useState(existing ? value(existing, "document") : "");
  const [guestNationality, setGuestNationality] = useState(existing ? value(existing, "nationality") || existingClient?.nationality || "" : ""), [guestBirthDate, setGuestBirthDate] = useState(existing ? value(existing, "birthDate") || existingClient?.birthDate || "" : ""), [guestSex, setGuestSex] = useState(existing ? value(existing, "sex") || existingClient?.sex || "" : ""), [guestCountryOfResidence, setGuestCountryOfResidence] = useState(existing ? value(existing, "countryOfResidence") || existingClient?.countryOfResidence || "" : "");
  const [guestCustomValues, setGuestCustomValues] = useState<Record<string, string | number | boolean>>(existingCustomValues);
  const [collectAmount, setCollectAmount] = useState(0), [collectMethod, setCollectMethod] = useState("Efectivo"), [collectReference, setCollectReference] = useState("");
  const [initialPaid, setInitialPaid] = useState(0), [initialMethod, setInitialMethod] = useState("Efectivo"), [initialReference, setInitialReference] = useState("");
  const mutation = useMutation(onAction);
  const nights = Math.max(0, Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000)) || 0, serviceTotal = round(hotelCharges.reduce((sum, line) => sum + round(line.quantity * line.price) + (line.icbperApplies ? round(line.icbperAmount ?? line.quantity * (line.icbperRate ?? ICBPER_UNIT_RATE_PEN)) : 0), 0)), total = round(nights * rate + serviceTotal);
  const minimumAdvance = Number(settings?.data.minimumAdvance || 0), advanceRequired = !existing && checkIn > today() && settings?.data.advancePolicy === "Obligatorio";
  function addHotelService(productId: number) { const product = hotelServices.find(item => item.id === productId); if (!product || hotelCharges.some(line => line.productId === productId)) return; const catalogPriceCurrency = product.priceCurrency === "USD" ? "USD" : "PEN", catalogPriceAmount = product.price, catalogPriceExchangeRate = catalogPriceCurrency === "USD" ? hotelPriceExchangeRate : 1; setHotelCharges(lines => [...lines, { productId: product.id, quantity: 1, price: hotelServicePrice(product), catalogPriceCurrency, catalogPriceAmount, ...(catalogPriceCurrency === "USD" ? { catalogPriceExchangeRate } : {}), icbperApplies: product.icbper === true, ...(product.icbper ? { icbperUnits: 1, icbperRate: ICBPER_UNIT_RATE_PEN, icbperAmount: ICBPER_UNIT_RATE_PEN } : {}) }]); setHotelServiceQuery(""); }
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const form = new FormData(event.currentTarget); const result = await mutation.run({ type: "module", module: "bookings", operation: "save", ...(existing ? { id: existing.id } : {}), data: { roomId: bookingMode === "type" && reservationsByType ? null : Number(selected), ...(bookingMode === "type" && reservationsByType ? { roomTypeId: Number(selectedTypeId) } : {}), clientId: guestClientId ? Number(guestClientId) : null, clientName: guestName, documentType: guestDocumentType, document: guestDocument, nationality: guestNationality, birthDate: guestBirthDate, sex: guestSex, countryOfResidence: guestCountryOfResidence, guestCustomValues, checkIn, checkOut, expectedArrivalTime, rate, extraServices: hotelCharges, paid: Number(form.get("paid")), initialPaymentMethod: String(form.get("initialPaymentMethod") || "Efectivo"), initialPaymentReference: String(form.get("initialPaymentReference") || ""), notes: String(form.get("notes")) } }); if (result) onClose(); }
  return <Dialog title={existing ? `Estadía #${existing.id}` : "Nueva estadía"} onClose={onClose} busy={mutation.busy}><form onSubmit={submit}><div className="spec-dialog-body"><div className="form-grid"><>{reservationsByType && <label className="field">Asignar habitación<select value={bookingMode} onChange={event => { const nextMode = event.target.value; setBookingMode(nextMode); if (nextMode === "type") { const roomType = roomTypes.find(item => item.id === Number(selectedTypeId)); if (roomType) setRate(number(roomType, "rate")); } else { const room = rooms.find(item => item.id === Number(selected)); if (room) setRate(number(room, "rate")); } }}><option value="type">Por tipo de habitación</option><option value="room">Elegir habitación</option></select></label>}{bookingMode === "type" && reservationsByType ? <label className="field">Tipo de habitación *<select value={selectedTypeId} required onChange={event => { setSelectedTypeId(event.target.value); const roomType = roomTypes.find(item => item.id === Number(event.target.value)); if (roomType) setRate(number(roomType, "rate")); }}><option value="">Selecciona un tipo</option>{roomTypes.map(roomType => <option key={roomType.id} value={roomType.id}>{value(roomType, "name")} · {number(roomType, "capacity")} personas · {money(number(roomType, "rate"))} / noche</option>)}</select><small>Se asignará la primera habitación libre de este tipo. El servidor bloquea la sobreventa.</small></label> : <label className="field">Habitación *<select value={selected} required onChange={event => { setSelected(event.target.value); const room = rooms.find(room => room.id === Number(event.target.value)); if (room) setRate(number(room, "rate")); }}><option value="">Selecciona una habitación</option>{rooms.filter(room => room.status !== "blocked" || room.id === Number(selected)).map(room => <option key={room.id} value={room.id}>{value(room, "name")} · {value(room, "type")}</option>)}</select></label>}</><label className="field">Cliente registrado<select value={guestClientId} onChange={event => { const client = state.clients.find(item => item.id === Number(event.target.value)); setGuestClientId(event.target.value); setGuestName(client?.name || ""); setGuestDocumentType(client && client.documentType !== "Sin documento" ? client.documentType : "DNI"); setGuestDocument(client?.document || ""); setGuestNationality(client?.nationality || ""); setGuestBirthDate(client?.birthDate || ""); setGuestSex(client?.sex || ""); setGuestCountryOfResidence(client?.countryOfResidence || ""); setGuestCustomValues(client?.customValues || {}); }}><option value="">Ingreso manual</option>{state.clients.filter(client => client.active || client.id === Number(guestClientId)).map(client => <option key={client.id} value={client.id}>{client.name}{client.document ? ` · ${client.document}` : ""}</option>)}</select></label><label className="field">Huésped *<input name="clientName" required maxLength={250} readOnly={!!guestClientId} value={guestName} onChange={event => setGuestName(event.target.value)}/></label><label className="field">Tipo de documento *<select required disabled={!!guestClientId && state.clients.find(client => client.id === Number(guestClientId))?.documentType !== "Sin documento"} value={guestDocumentType} onChange={event => setGuestDocumentType(event.target.value)}><option>DNI</option><option>RUC</option><option>CE</option><option>Pasaporte</option></select></label><label className="field">Número de documento *<input name="document" required maxLength={20} readOnly={!!guestClientId} value={guestDocument} onChange={event => setGuestDocument(event.target.value)}/></label><label className="field">Nacionalidad *<input required maxLength={100} value={guestNationality} onChange={event => setGuestNationality(event.target.value)}/></label><label className="field">Fecha de nacimiento<input type="date" value={guestBirthDate} onChange={event => setGuestBirthDate(event.target.value)}/></label><label className="field">Sexo<input maxLength={40} value={guestSex} onChange={event => setGuestSex(event.target.value)}/></label><label className="field">País de residencia<input maxLength={100} value={guestCountryOfResidence} onChange={event => setGuestCountryOfResidence(event.target.value)}/></label>{customFields.map(field => <label className="field" key={field.id}>{field.name}{field.required ? " *" : ""}<GuestCustomFieldInput field={field} value={guestCustomValues[field.id]} onChange={value => setGuestCustomValues(current => { const next = { ...current }; if (value === undefined || value === "") delete next[field.id]; else next[field.id] = value; return next; })}/></label>)}<label className="field">Tarifa por noche *<input type="number" min="0" step="0.01" required value={rate} onChange={event => setRate(Number(event.target.value))}/></label><label className="field">Entrada *<input type="date" required value={checkIn} onChange={event => setCheckIn(event.target.value)}/></label><label className="field">Salida *<input type="date" required min={checkIn ? nextDay(checkIn) : undefined} value={checkOut} onChange={event => setCheckOut(event.target.value)}/></label>{(!existing || existing.status === "reserved") && <label className="field">Hora de llegada informada<input type="time" value={expectedArrivalTime} onChange={event => setExpectedArrivalTime(event.target.value)}/><small>La alerta de atraso espera una hora después de esta hora, si el huésped la informó.</small></label>}<label className="field">{existing ? "Total abonado" : advanceRequired ? "Adelanto para confirmar" : "Adelanto inicial"}<input name="paid" type="number" required min={advanceRequired ? Math.max(minimumAdvance, 0.01) : 0} max={total} step="0.01" value={existing ? number(existing, "paid") : initialPaid} readOnly={!!existing} onChange={event => setInitialPaid(Number(event.target.value))}/><small>{existing ? "Registra cada abono debajo." : advanceRequired ? `Mínimo requerido: ${money(Math.max(minimumAdvance, 0.01))}` : "Opcional; queda registrado en Caja Chica."}</small></label>{!existing && initialPaid > 0 && <><label className="field">Medio del adelanto<select name="initialPaymentMethod" value={initialMethod} onChange={event => setInitialMethod(event.target.value)}><option>Efectivo</option><option>Tarjeta</option><option>Transferencia</option><option>Yape / Plin</option></select></label><label className="field">Referencia del adelanto<input name="initialPaymentReference" maxLength={200} value={initialReference} onChange={event => setInitialReference(event.target.value)}/></label></>}<label className="field">Observaciones<textarea name="notes" maxLength={2000} defaultValue={existing ? value(existing, "notes") : ""}/></label></div><section className="spec-used-parts"><h3>Servicios adicionales</h3>{hotelServices.length === 0 ? <p className="spec-note">Agrega al catálogo productos activos con unidad «Servicio» para ofrecerlos durante la estadía.</p> : <><div className="spec-service-quick">{quickHotelServices.map(product => <button type="button" className="btn" key={product.id} onClick={() => addHotelService(product.id)}>{product.name} · {money(hotelServicePrice(product))}{product.priceCurrency === "USD" ? ` (${moneyInCurrency(product.price, "USD", 1)})` : ""}</button>)}</div><label className="field">Buscar otro servicio<input type="search" value={hotelServiceQuery} onChange={event => setHotelServiceQuery(event.target.value)} placeholder="Nombre del servicio"/></label>{matchingHotelServices.length > 0 && <div className="spec-service-quick">{matchingHotelServices.map(product => <button type="button" className="btn" key={product.id} onClick={() => addHotelService(product.id)}>{product.name} · {money(hotelServicePrice(product))}{product.priceCurrency === "USD" ? ` (${moneyInCurrency(product.price, "USD", 1)})` : ""}</button>)}</div>}{hotelServiceQuery.trim() && matchingHotelServices.length === 0 && <p className="spec-note">No hay servicios disponibles que coincidan.</p>}</>}{usdHotelServices.length > 0 && <p className="spec-note">{hotelPriceExchangeRate > 0 ? `Los servicios USD se convierten a PEN con T.C. ${hotelPriceExchangeRate.toFixed(4)}; la tasa usada queda guardada en la estadía. Las tarifas por noche siguen en PEN.` : "Configura el tipo de cambio PEN/USD en Hotel para añadir servicios con precio en dólares. Las tarifas por noche se mantienen en PEN."}</p>}{hotelCharges.map(line => { const product = state.products.find(item => item.id === line.productId); return <div className="spec-used-part" key={line.productId}><span><b>{product?.name || `Servicio #${line.productId}`}</b><small>{money(line.price)} / servicio{line.catalogPriceCurrency === "USD" ? ` · Catálogo ${moneyInCurrency(line.catalogPriceAmount ?? (line.price / (line.catalogPriceExchangeRate || hotelPriceExchangeRate || 1)), "USD", 1)} × T.C. ${(line.catalogPriceExchangeRate || hotelPriceExchangeRate).toFixed(4)}` : ""}{line.icbperApplies ? ` · ICBPER +${money(line.icbperAmount ?? line.quantity * (line.icbperRate ?? ICBPER_UNIT_RATE_PEN))}` : ""}</small></span><input aria-label={`Cantidad de ${product?.name || "servicio"}`} type="number" min={line.icbperApplies ? "1" : "0.001"} step={line.icbperApplies ? "1" : "0.001"} value={line.quantity} onChange={event => setHotelCharges(lines => lines.map(item => { if (item.productId !== line.productId) return item; const quantity = Number(event.target.value), rate = item.icbperRate ?? ICBPER_UNIT_RATE_PEN; return { ...item, quantity, ...(item.icbperApplies ? { icbperUnits: quantity, icbperAmount: round(quantity * rate) } : {}) }; }))}/> <strong>{money(round(line.quantity * line.price + (line.icbperApplies ? line.icbperAmount ?? line.quantity * (line.icbperRate ?? ICBPER_UNIT_RATE_PEN) : 0)))}</strong><button type="button" className="icon-button" aria-label={`Quitar ${product?.name || "servicio"}`} onClick={() => setHotelCharges(lines => lines.filter(item => item.productId !== line.productId))}><Trash2 size={16}/></button></div>; })}<p className="spec-note">Se cobran junto con el hospedaje al hacer check-out. Los productos tipo servicio no descuentan inventario. ICBPER se suma por bolsa separada del IGV.</p>{allHotelServices.length > hotelServices.length && <p className="spec-tax-notice">{allHotelServices.length - hotelServices.length} servicio(s) quedan fuera de los cargos por moneda o afectación tributaria pendiente.</p>}{unsupportedHotelCharges > 0 && <p className="error" role="alert">Hay {unsupportedHotelCharges} cargo(s) existentes sin cálculo tributario local. Quítalos o reemplázalos antes de emitir el comprobante.</p>}{detractionHotelCharges > 0 && <p className="spec-tax-notice" role="status">{detractionHotelCharges} cargo(s) tienen código de detracción. Esta copia no calcula ni retiene SPOT; revisa el comprobante antes de cobrar.</p>}</section>{existing && !["finished", "cancelled"].includes(existing.status) && round(total - number(existing, "paid")) > 0 && <section className="spec-payment-panel"><h3>Registrar un abono</h3><p>Saldo pendiente: <strong>{money(round(total - number(existing, "paid")))}</strong></p><div className="form-grid"><label className="field">Importe<input type="number" min="0.01" max={round(total - number(existing, "paid"))} step="0.01" value={collectAmount || ""} onChange={event => setCollectAmount(Number(event.target.value))}/></label><label className="field">Medio de pago<select value={collectMethod} onChange={event => setCollectMethod(event.target.value)}><option>Efectivo</option><option>Tarjeta</option><option>Transferencia</option><option>Yape / Plin</option></select></label><label className="field">Referencia<input value={collectReference} maxLength={200} onChange={event => setCollectReference(event.target.value)}/></label></div><button type="button" className="btn primary" disabled={mutation.busy || collectAmount <= 0 || collectAmount > round(total - number(existing, "paid"))} onClick={async () => { const result = await mutation.run({ type: "module", module: "bookings", operation: "collectBookingPayment", id: existing.id, amount: collectAmount, data: { method: collectMethod, reference: collectReference } }, "Abono registrado."); if (result) { setCollectAmount(0); setCollectReference(""); } }}>Registrar abono</button></section>}{paymentHistory.length > 0 && <section className="spec-payment-history"><h3>Historial de pagos</h3><ul>{paymentHistory.map((payment, index) => <li key={`${String(payment.date)}-${index}`}><span>{String(payment.kind ?? "Abono")} · {dateLabel(String(payment.date ?? ""))} · {String(payment.method ?? "Efectivo")}{payment.reference ? ` · ${String(payment.reference)}` : ""}</span><strong>{money(Number(payment.amount ?? 0))}</strong></li>)}</ul></section>}<p className="spec-total"><span>{nights} noches × {money(rate)}{serviceTotal > 0 ? ` + servicios ${money(serviceTotal)}` : ""}</span><strong>{money(total)}</strong></p><p className="spec-note">Los abonos se guardan en la estadía y en Caja Chica. {settings?.data.paymentTiming === "Al ingresar" ? "Cancela el saldo antes del check-in." : "Cancela el saldo antes del check-out."}{settings?.data.checkOutTime ? ` La hora de salida del hotel es ${String(settings.data.checkOutTime)}.` : ""} La emisión fiscal sigue pendiente.</p><Feedback error={mutation.error} message={mutation.message}/></div><footer><button type="button" className="btn" onClick={onClose} disabled={mutation.busy}>Cancelar</button><button className="btn primary" disabled={mutation.busy || !nights}>Guardar estadía</button></footer></form></Dialog>;
}

function dailyPlanProductNames(record: ModuleRecord) {
  const products = record.data.selectedProductSnapshot;
  if (!Array.isArray(products)) return "Sin productos seleccionados";
  const names = products.flatMap(item => {
    if (typeof item !== "object" || item === null || Array.isArray(item) || typeof item.name !== "string") return [];
    const amount = Number(item.price);
    const price = Number.isFinite(amount) ? ` · ${moneyInCurrency(amount, item.priceCurrency === "USD" ? "USD" : "PEN", 1)}` : "";
    return [`${item.name}${price}`];
  });
  return names.length ? names.join(", ") : "Sin productos seleccionados";
}

function dailySalesAuditEvents(record: ModuleRecord) {
  if (!Array.isArray(record.data.dailySalesAudit)) return [];
  return record.data.dailySalesAudit.flatMap(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const event = item as Record<string, JsonValue>;
    if (typeof event.at !== "string" || typeof event.actorName !== "string" || typeof event.action !== "string") return [];
    return [{ at: event.at, actorName: event.actorName, action: event.action }];
  });
}

function dailySalesAuditTime(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" }).format(parsed);
}

function dailyCatalogPrice(product: Product) {
  return moneyInCurrency(product.price, product.priceCurrency === "USD" ? "USD" : "PEN", 1);
}

const dailySalesPeriods = [
  { id: "morning", label: "Mañana" },
  { id: "midday", label: "Mediodía" },
  { id: "afternoon", label: "Tarde" },
  { id: "all-day", label: "Todo el día" },
] as const;

function dailySalesPeriodLabel(record: ModuleRecord) {
  const period = dailySalesPeriods.find(item => item.id === record.data.dayPeriod);
  if (period) return period.label;
  if (record.data.startTime && record.data.endTime) return `Horario ${String(record.data.startTime)}–${String(record.data.endTime)}`;
  return "Todo el día";
}

function DailySalesPlanPage({ state, onAction, currentUser }: PageProps) {
  const allRecords = (state.records || []).filter(record => record.module === "daily-sales-plan");
  const activeRecords = allRecords.filter(record => record.status !== "archived").sort((a, b) => b.id - a.id);
  const archivedRecords = allRecords.filter(record => record.status === "archived").sort((a, b) => b.id - a.id);
  const canSave = currentUser ? canPerformAction(currentUser, { type: "module", module: "daily-sales-plan", operation: "save" }) : false;
  const canReview = currentUser ? canPerformAction(currentUser, { type: "module", module: "daily-sales-plan", operation: "transition" }) : false;
  const canArchive = currentUser ? canPerformAction(currentUser, { type: "module", module: "daily-sales-plan", operation: "archive" }) : false;
  const canRestore = currentUser ? canPerformAction(currentUser, { type: "module", module: "daily-sales-plan", operation: "restore" }) : false;
  const mutation = useMutation(onAction);
  const [editing, setEditing] = useState<ModuleRecord | "new" | null>(null), [reviewing, setReviewing] = useState<ModuleRecord | null>(null), [archiving, setArchiving] = useState<ModuleRecord | null>(null), [showArchived, setShowArchived] = useState(false);
  const records = showArchived ? archivedRecords : activeRecords;
  return <section className="specialized-page">
    <ModuleHeader title="Registro Rápido de Ventas Diarias" icon={<Clock3 size={21}/>}>
      {canSave && <button className="btn primary" onClick={() => setEditing("new")}><Plus size={17}/> Crear borrador</button>}
    </ModuleHeader>
    <div className="spec-board-toolbar"><nav className="spec-tabs" aria-label="Registros de ventas diarias"><button className={!showArchived ? "selected" : ""} aria-pressed={!showArchived} onClick={() => setShowArchived(false)}>Activos <small>{activeRecords.length}</small></button><button className={showArchived ? "selected" : ""} aria-pressed={showArchived} onClick={() => setShowArchived(true)}>Archivados <small>{archivedRecords.length}</small></button></nav></div>
    <div className="spec-saved"><FileSpreadsheet size={20}/><span>La simulación orientativa calcula cantidad e importes estimados por boleta. El borrador no distribuye productos, no crea boletas, no mueve inventario y no envía datos a SUNAT ni WhatsApp.</span></div>
    <Feedback error={mutation.error} message={mutation.message}/>
    <div className="spec-work-list">
      {records.map(record => <article className="spec-work-card" key={record.id}>
        <header><strong>{dateLabel(String(record.data.saleDate || ""))}</strong><Status status={record.status}/></header>
        <p>Total declarado</p><strong>{money(Number(record.data.declaredTotal || 0))}</strong>
        <small>{dailySalesPeriodLabel(record)}</small>
        <small>{dailyPlanProductNames(record)}</small>
        <small>Preparó: {String(record.data.createdByName || "Registro anterior")}{record.data.reviewedByName ? ` · revisó: ${String(record.data.reviewedByName)}` : ""}</small>
        <div className="spec-card-actions">
          <button className="btn small" onClick={() => setEditing(record)}>{record.status === "draft" && !showArchived && canSave ? "Editar borrador" : "Ver parámetros"}</button>
          {showArchived ? canRestore && <button className="btn small" disabled={mutation.busy} onClick={() => void mutation.run({ type: "module", module: "daily-sales-plan", operation: "restore", id: record.id }, "Registro restaurado.")}>Restaurar</button> : canArchive && <button className="btn small" disabled={mutation.busy} onClick={() => setArchiving(record)}>Archivar</button>}
          {!showArchived && record.status === "draft" && canReview && <button className="btn small primary" disabled={mutation.busy} onClick={() => setReviewing(record)}>Marcar parámetros revisados</button>}
        </div>
      </article>)}
      {!records.length && <Empty icon={<Clock3 size={36}/>}><p>{showArchived ? "No hay registros archivados." : "Aún no hay borradores de ventas diarias."}</p>{!showArchived && <p>Guarda una captura de parámetros para empezar.</p>}</Empty>}
    </div>
    {editing !== null && <DailySalesDraftDialog key={editing === "new" ? "new" : editing.id} state={state} onAction={onAction} currentUser={currentUser} record={editing} onClose={() => setEditing(null)}/>}
    {reviewing && <Dialog title="Revisar parámetros" onClose={() => setReviewing(null)} busy={mutation.busy}><div className="spec-dialog-body"><p>¿Confirmas que revisaste este borrador local?</p><p><strong>{dateLabel(String(reviewing.data.saleDate || ""))}</strong> · {money(Number(reviewing.data.declaredTotal || 0))}</p><p className="spec-note">Cambiará a «Parámetros revisados». No genera comprobantes ni afecta caja o inventario.</p><Feedback error={mutation.error}/></div><footer><button className="btn" disabled={mutation.busy} onClick={() => setReviewing(null)}>Volver</button><button className="btn primary" disabled={mutation.busy} onClick={async () => { if (await mutation.run({ type: "module", module: "daily-sales-plan", operation: "transition", id: reviewing.id, status: "prepared" }, "Parámetros revisados. No se generaron comprobantes.")) setReviewing(null); }}>Confirmar revisión</button></footer></Dialog>}
    {archiving && <Dialog title="Archivar parámetros de ventas" onClose={() => !mutation.busy && setArchiving(null)} busy={mutation.busy}><div className="spec-dialog-body"><p>El registro saldrá de la vista activa. Se conserva y podrás restaurarlo después.</p><p><strong>{dateLabel(String(archiving.data.saleDate || ""))}</strong> · {money(Number(archiving.data.declaredTotal || 0))}</p><Feedback error={mutation.error}/></div><footer><button className="btn" disabled={mutation.busy} onClick={() => setArchiving(null)}>Volver</button><button className="btn primary" disabled={mutation.busy} onClick={async () => { if (await mutation.run({ type: "module", module: "daily-sales-plan", operation: "archive", id: archiving.id }, "Registro archivado.")) setArchiving(null); }}>Archivar</button></footer></Dialog>}
  </section>;
}

function DailySalesDraftDialog({ state, onAction, currentUser, record, onClose }: PageProps & { record: ModuleRecord | "new"; onClose: () => void }) {
  const existing = record !== "new" ? record : null, canSave = currentUser ? canPerformAction(currentUser, { type: "module", module: "daily-sales-plan", operation: "save" }) : false, readOnly = existing !== null && (existing.status !== "draft" || !canSave), mutation = useMutation(onAction);
  const auditEvents = existing ? dailySalesAuditEvents(existing).slice().reverse() : [];
  const selectedInitial = existing && Array.isArray(existing.data.productIds) ? existing.data.productIds.filter((item): item is number => typeof item === "number" && Number.isSafeInteger(item) && item > 0) : [];
  const [saleDate, setSaleDate] = useState(existing ? String(existing.data.saleDate || today()) : today());
  const [declaredTotal, setDeclaredTotal] = useState(existing ? String(existing.data.declaredTotal || "") : "");
  const [maxReceiptAmount, setMaxReceiptAmount] = useState(existing ? String(existing.data.maxReceiptAmount || 0) : "0");
  const existingPeriod = existing?.data.dayPeriod;
  const hasLegacyHours = Boolean(existing?.data.startTime && existing?.data.endTime && !dailySalesPeriods.some(item => item.id === existingPeriod));
  const [dayPeriod, setDayPeriod] = useState<string>(typeof existingPeriod === "string" && dailySalesPeriods.some(item => item.id === existingPeriod) ? existingPeriod : hasLegacyHours ? "custom" : "all-day");
  const [startTime, setStartTime] = useState(existing ? String(existing.data.startTime || "") : ""), [endTime, setEndTime] = useState(existing ? String(existing.data.endTime || "") : "");
  const [productIds, setProductIds] = useState<number[]>(selectedInitial), [productQuery, setProductQuery] = useState("");
  const declaredCents = Math.round(Number(declaredTotal) * 100), capCents = Math.round(Number(maxReceiptAmount || 0) * 100);
  const simulationValid = Number.isSafeInteger(declaredCents) && declaredCents > 0 && declaredCents <= 10_000_000_000 && Number.isSafeInteger(capCents) && capCents >= 0 && capCents <= 10_000_000_000 && (capCents === 0 || capCents <= declaredCents);
  const receiptCount = simulationValid ? capCents > 0 ? Math.ceil(declaredCents / capCents) : 1 : 0;
  const baseReceiptCents = receiptCount ? Math.floor(declaredCents / receiptCount) : 0;
  const receiptsWithExtraCent = receiptCount ? declaredCents % receiptCount : 0;
  const products = state.products.filter(product => (product.active && !product.system && !product.exchangeProduct) || productIds.includes(product.id)).sort((a, b) => a.name.localeCompare(b.name, "es"));
  const visibleProducts = products.filter(product => `${product.code} ${product.name}`.toLocaleLowerCase().includes(productQuery.toLocaleLowerCase()));
  const yesterday = new Date(Date.parse(`${today()}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = await mutation.run({ type: "module", module: "daily-sales-plan", operation: "save", ...(existing ? { id: existing.id } : {}), data: {
      saleDate, declaredTotal: Number(declaredTotal), maxReceiptAmount: Number(maxReceiptAmount || 0), dayPeriod, startTime: dayPeriod === "custom" ? startTime : "", endTime: dayPeriod === "custom" ? endTime : "", productIds,
      notes: String(form.get("notes") || ""),
    } }, "Borrador local guardado.");
    if (result) onClose();
  }
  return <Dialog title={existing ? `Borrador de ventas · ${dateLabel(saleDate)}` : "Nuevo borrador de ventas"} onClose={onClose} busy={mutation.busy} wide>
    <form onSubmit={submit}>
      <div className="spec-dialog-body">
        <p className="spec-note">Se guarda solo la captura de parámetros. La simulación es aritmética: no distribuye productos ni genera boletas.</p>
        {existing && <section className="spec-work-audit"><h3>Historial local</h3>{auditEvents.length ? <ol>{auditEvents.map((event, index) => <li key={`${event.at}:${index}`}><strong>{event.action}</strong><span>{event.actorName} · {dailySalesAuditTime(event.at)}</span></li>)}</ol> : <p className="muted">Registro anterior sin historial de actividad.</p>}</section>}
        <fieldset className="form-grid" disabled={readOnly || mutation.busy}>
          <div className="field"><span>Fecha de ventas *</span><nav className="spec-tabs" aria-label="Fecha rápida de ventas"><button type="button" className={saleDate === today() ? "selected" : ""} aria-pressed={saleDate === today()} onClick={() => setSaleDate(today())}>Hoy</button><button type="button" className={saleDate === yesterday ? "selected" : ""} aria-pressed={saleDate === yesterday} onClick={() => setSaleDate(yesterday)}>Ayer</button></nav><input name="saleDate" aria-label="Fecha de ventas" type="date" min={yesterday} max={today()} required value={saleDate} onChange={event => setSaleDate(event.target.value)}/></div>
          <label className="field">Total declarado del día *<input name="declaredTotal" type="number" min="0.01" max="100000000" step="0.01" required value={declaredTotal} onChange={event => setDeclaredTotal(event.target.value)}/></label>
          <label className="field">Ventas en efectivo · monto máximo por boleta (opcional)<input name="maxReceiptAmount" type="number" min="0" max="100000000" step="0.01" value={maxReceiptAmount} onChange={event => setMaxReceiptAmount(event.target.value)}/><small>0 significa sin tope declarado.</small></label>
          <div className="field"><span>Momento de venta</span><nav className="spec-tabs" aria-label="Momento de venta">{dailySalesPeriods.map(period => <button key={period.id} type="button" className={dayPeriod === period.id ? "selected" : ""} aria-pressed={dayPeriod === period.id} onClick={() => { setDayPeriod(period.id); setStartTime(""); setEndTime(""); }}>{period.label}</button>)}{hasLegacyHours && <button type="button" className={dayPeriod === "custom" ? "selected" : ""} aria-pressed={dayPeriod === "custom"} onClick={() => setDayPeriod("custom")}>Horario anterior</button>}</nav>{dayPeriod === "custom" && <small>Se conserva el horario guardado: {startTime}–{endTime}.</small>}</div>
          <label className="field">Observaciones<textarea name="notes" maxLength={2000} defaultValue={existing ? String(existing.data.notes || "") : ""}/></label>
        </fieldset>
        <section className="spec-daily-preview" aria-live="polite" aria-label="Simulación de importes por boleta">
          <header><h3>Simulación orientativa</h3><span>No crea comprobantes</span></header>
          {simulationValid ? <><div className="spec-daily-preview-summary"><span>Boletas estimadas<strong>{receiptCount.toLocaleString("es-PE")}</strong></span><span>Importe por boleta<strong>{money(baseReceiptCents / 100)}</strong></span>{receiptsWithExtraCent > 0 && <span>Con ajuste de S/ 0.01<strong>{receiptsWithExtraCent.toLocaleString("es-PE")}</strong></span>}</div><p>{receiptsWithExtraCent > 0 ? `${receiptsWithExtraCent.toLocaleString("es-PE")} boletas de ${money((baseReceiptCents + 1) / 100)} y ${(receiptCount - receiptsWithExtraCent).toLocaleString("es-PE")} de ${money(baseReceiptCents / 100)}.` : `${receiptCount.toLocaleString("es-PE")} boletas de ${money(baseReceiptCents / 100)}.`}</p><small>El reparto se basa en el total y el tope opcional; no asigna productos seleccionados a cada boleta.</small></> : <p role="alert">{Number(declaredTotal) > 0 ? "Revisa los valores: el total y el tope deben estar dentro del rango, y el tope no puede superar el total." : "Ingresa un total positivo para calcular la cantidad e importes estimados."}</p>}
        </section>
        <section className="spec-used-parts">
          <h3>Productos del borrador · {productIds.length}/30</h3>
          <label className="spec-search"><Search size={17}/><input aria-label="Buscar productos del borrador" placeholder="Buscar por nombre o código…" value={productQuery} onChange={event => setProductQuery(event.target.value)}/></label>
          <div className="spec-checklist">
            {visibleProducts.map(product => <label key={product.id}><input type="checkbox" checked={productIds.includes(product.id)} disabled={readOnly || mutation.busy || (!product.active && !productIds.includes(product.id)) || (!productIds.includes(product.id) && productIds.length >= 30)} onChange={event => setProductIds(current => event.target.checked ? current.length < 30 ? [...current, product.id] : current : current.filter(id => id !== product.id))}/><span>{product.name}<small>{product.code || "Sin código"} · Precio actual: {dailyCatalogPrice(product)}{product.active ? "" : " · Inactivo"}</small></span></label>)}
            {!visibleProducts.length && <p className="muted">{products.length ? "No hay productos que coincidan." : "No hay productos activos en esta sucursal."}</p>}
          </div>
        </section>
        <Feedback error={mutation.error} message={mutation.message}/>
      </div>
      <footer><button className="btn" type="button" disabled={mutation.busy} onClick={onClose}>Cerrar</button>{!readOnly && <button className="btn primary" disabled={mutation.busy}>Guardar borrador local</button>}</footer>
    </form>
  </Dialog>;
}

type WorkshopStaffOption = { id: number; name: string; code: string };
type PendingWorkshopAction = { action: Action; success?: string; onSuccess?: (result: ActionResult) => void };
function isWorkshopTabletAccount(state: AppState, currentUser: Props["currentUser"]) {
  const settings = state.records.find(record => record.module === "workshop-settings" && record.status !== "archived" && String(record.data.branchId || "main") === state.activeBranchId);
  return currentUser.role !== "admin" && settings?.data.sharedTabletEnabled === "Encendido" && Number(settings.data.sharedTabletUserId) === currentUser.id;
}
function workshopActionNeedsPin(action: Action, state: AppState, currentUser: Props["currentUser"]) {
  if (!isWorkshopTabletAccount(state, currentUser) || action.type !== "module" || action.module !== "workshop") return false;
  if (action.operation === "transition" || action.operation === "resolveWarrantyClaim") return true;
  if (action.operation !== "save") return false;
  const current = typeof action.id === "number" ? getRecords(state, "workshop").find(record => record.id === action.id) : undefined;
  const next = action.data || {};
  const amount = (value: unknown) => Math.round(Number(value || 0) * 100);
  const partsKey = (value: unknown) => Array.isArray(value) ? JSON.stringify(value.map(entry => {
    const part = typeof entry === "object" && entry !== null && !Array.isArray(entry) ? entry as Record<string, unknown> : {};
    return [Number(part.productId || 0), Number(part.quantity || 0), Number(part.price || 0), part.icbperApplies === true, Number(part.icbperUnits || 0), Number(part.icbperRate || 0), Number(part.icbperAmount || 0), part.catalogPriceCurrency === "USD" ? "USD" : "PEN", Number(part.catalogPriceExchangeRate || 0), Number(part.catalogPriceAmount || 0)];
  }).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)))) : "[]";
  if (!current) return amount(next.laborCost) !== 0 || amount(next.partsCost) !== 0 || partsKey(next.inventoryParts) !== "[]";
  return amount(next.laborCost ?? current.data.laborCost) !== amount(current.data.laborCost)
    || amount(next.partsCost ?? current.data.partsCost) !== amount(current.data.partsCost)
    || partsKey(next.inventoryParts ?? current.data.inventoryParts) !== partsKey(current.data.inventoryParts);
}
function useWorkshopMutation(onAction: DispatchAction, currentUser: Props["currentUser"], state: AppState) {
  const mutation = useMutation(onAction);
  const [pending, setPending] = useState<PendingWorkshopAction | null>(null);
  async function run(action: Action, success?: string, onSuccess?: (result: ActionResult) => void) {
    if (workshopActionNeedsPin(action, state, currentUser)) { setPending({ action, success, onSuccess }); return null; }
    const result = await mutation.run(action, success);
    if (result) onSuccess?.(result);
    return result;
  }
  async function authorize(staffId: number, pin: string) {
    if (!pending) return;
    const result = await mutation.run({ ...pending.action, workshopStaffId: staffId, workshopPin: pin }, pending.success);
    if (result) { const callback = pending.onSuccess; setPending(null); callback?.(result); }
  }
  const permissionKey = pending?.action.type === "module" && pending.action.operation === "transition" ? "workshop:transition" : pending?.action.type === "module" && pending.action.operation === "resolveWarrantyClaim" ? "workshop:resolveWarrantyClaim" : "workshop:save";
  const pinDialog = pending ? <WorkshopPinDialog branchId={state.activeBranchId} permissionKey={permissionKey} busy={mutation.busy} error={mutation.error} onClose={() => !mutation.busy && setPending(null)} onSubmit={authorize}/> : null;
  return { ...mutation, run, pinDialog };
}
function WorkshopPinDialog({ branchId, permissionKey, busy, error, onClose, onSubmit }: { branchId: string; permissionKey: string; busy: boolean; error: string; onClose: () => void; onSubmit: (staffId: number, pin: string) => void }) {
  const [staff, setStaff] = useState<WorkshopStaffOption[]>([]), [staffId, setStaffId] = useState(""), [pin, setPin] = useState(""), [loading, setLoading] = useState(true), [loadError, setLoadError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/workshop/staff?branchId=${encodeURIComponent(branchId)}&permissionKey=${encodeURIComponent(permissionKey)}`, { cache: "no-store", signal: controller.signal }).then(async response => {
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(typeof result === "object" && result !== null && "error" in result ? String(result.error) : "No se pudieron cargar los técnicos.");
      if (!Array.isArray(result)) throw new Error("La lista de técnicos no es válida.");
      const options = result.filter((item): item is WorkshopStaffOption => typeof item === "object" && item !== null && "id" in item && typeof item.id === "number" && "name" in item && typeof item.name === "string" && "code" in item && typeof item.code === "string");
      setStaff(options); setStaffId(current => current || String(options[0]?.id || "")); setLoadError("");
    }).catch(cause => { if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : "No se pudieron cargar los técnicos."); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [branchId, permissionKey]);
  return <Dialog title="Identificar técnico" onClose={onClose} busy={busy} className="workshop-pin-dialog"><form onSubmit={event => { event.preventDefault(); if (staffId) onSubmit(Number(staffId), pin); }}><div className="spec-dialog-body"><p className="spec-note">Selecciona al técnico responsable e ingresa su PIN de 4 a 6 dígitos. Se pedirá en cada acción; cinco errores bloquean el PIN por cinco minutos.</p>{loadError && <p className="error" role="alert">{loadError}</p>}{!loading && !loadError && !staff.length && <p className="error" role="alert">No hay técnicos con PIN configurado. Revisa Técnicos y PIN en Configuración del Taller y Gestión de Usuarios.</p>}{staff.length > 0 && <><label className="field">Técnico<select required value={staffId} onChange={event => setStaffId(event.target.value)}>{staff.map(person => <option value={person.id} key={person.id}>{person.name}{person.code ? ` · ${person.code}` : ""}</option>)}</select></label><label className="field">PIN<input required type="password" inputMode="numeric" pattern="[0-9]{4,6}" minLength={4} maxLength={6} autoComplete="current-password" value={pin} onChange={event => setPin(event.target.value)} autoFocus/></label></>}{loading && <p className="muted">Cargando técnicos…</p>}<Feedback error={error}/></div><footer><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy || loading || !staff.length || !staffId || !/^\d{4,6}$/.test(pin)}>{busy ? "Validando…" : "Confirmar PIN"}</button></footer></form></Dialog>;
}

function WorkshopPage({ state, onAction, currentUser, routeQuery = {} }: PageProps & Pick<Props, "currentUser" | "routeQuery">) {
  const allRecords = state.records.filter(record => record.module === "workshop"), records = allRecords.filter(record => record.status !== "archived");
  const initialPaymentOrder = linkedModuleRecord(routeQuery.paymentWorkshopId, records);
  const initialWorkshopDetails = initialPaymentOrder ? undefined : linkedModuleRecord(routeQuery.workshopId, allRecords);
  const [query, setQuery] = useState(""), [view, setView] = useState("board"), [counterFilter, setCounterFilter] = useState<"open" | "overdue" | "today" | "approval" | "deliveredToday" | null>(null), [promisedAscending, setPromisedAscending] = useState(true), [editingId, setEditingId] = useState<number | "new" | null>(initialPaymentOrder?.id ?? null), [transition, setTransition] = useState<{ record: ModuleRecord; status: string; targetColumnId: string; columnName: string; kilometers: string; hourMeter: string } | null>(null), [cancelling, setCancelling] = useState<{ record: ModuleRecord; reason: string; returns: Record<number, string>; historicalBatchReturns: Record<number, Record<string, string>>; confirmHistoricalConsumption: boolean } | null>(null);
  const [warrantyClaim, setWarrantyClaim] = useState<WorkshopWarrantyClaim | null>(null), [warrantyDecision, setWarrantyDecision] = useState<WorkshopWarrantyDecision | null>(null), [trackingLink, setTrackingLink] = useState<WorkshopTrackingLink | null>(null), [movingOrder, setMovingOrder] = useState<{ column: WorkshopColumn; orderId: string } | null>(null);
  const [linkedDetails, setLinkedDetails] = useState<ModuleRecord | null>(initialWorkshopDetails ?? null);
  const [draggingOrderId, setDraggingOrderId] = useState<number | null>(null);
  const archivedRecords = allRecords.filter(record => record.status === "archived");
  const equipment = getRecords(state, "equipment"), mutation = useWorkshopMutation(onAction, currentUser, state);
  const workshopSettings = state.records.find(record => record.module === "workshop-settings" && record.status !== "archived" && String(record.data.branchId || "main") === state.activeBranchId);
  const configuredColumns = workshopColumnsFor(workshopSettings), activeColumns = configuredColumns.filter(column => column.active);
  const filtered = (view === "archived" ? archivedRecords : records).filter(record => `${value(record, "clientName")} ${value(record, "technician")} ${equipment.find(item => item.id === number(record, "equipmentId"))?.data.identifier || ""} ${record.id}`.toLowerCase().includes(query.toLowerCase()));
  const active = records.filter(record => !["delivered", "cancelled"].includes(record.status)), editing = editingId === "new" ? "new" : allRecords.find(record => record.id === editingId);
  const unassignedBoardRecords = filtered.filter(record => record.status !== "cancelled" && !workshopAssignedColumn(record, activeColumns));
  const sortedFiltered = [...filtered].sort((left, right) => {
    const leftDate = value(left, "promisedAt"), rightDate = value(right, "promisedAt");
    if (!leftDate || !rightDate) return leftDate ? -1 : rightDate ? 1 : left.id - right.id;
    if (leftDate === rightDate) return left.id - right.id;
    return leftDate < rightDate ? (promisedAscending ? -1 : 1) : (promisedAscending ? 1 : -1);
  });
  const listRows = view === "history" ? sortedFiltered.filter(record => ["delivered", "cancelled"].includes(record.status)) : view === "archived" ? sortedFiltered : sortedFiltered.filter(record => !["delivered", "cancelled"].includes(record.status));
  const visibleRows = counterFilter ? listRows.filter(record => {
    if (counterFilter === "open") return !["delivered", "cancelled"].includes(record.status);
    if (counterFilter === "overdue") return !["delivered", "cancelled"].includes(record.status) && value(record, "promisedAt") !== "" && value(record, "promisedAt") < today();
    if (counterFilter === "today") return !["delivered", "cancelled"].includes(record.status) && value(record, "promisedAt") === today();
    if (counterFilter === "approval") return record.status === "approval";
    return record.status === "delivered" && value(record, "deliveredAt") === today();
  }) : listRows;
  const overdueCount = active.filter(record => value(record, "promisedAt") && value(record, "promisedAt") < today()).length;
  const dueTodayCount = active.filter(record => value(record, "promisedAt") === today()).length;
  const approvalCount = active.filter(record => record.status === "approval").length;
  const deliveredTodayCount = records.filter(record => record.status === "delivered" && value(record, "deliveredAt") === today()).length;
  const cancellationParts: RecordData[] = cancelling && Array.isArray(cancelling.record.data.inventoryParts) ? cancelling.record.data.inventoryParts.filter((item): item is RecordData => typeof item === "object" && item !== null && !Array.isArray(item)) : [];
  const hasPartAllocations = Boolean(Array.isArray(cancelling?.record.data.inventoryPartAllocations) && cancelling.record.data.inventoryPartAllocations.length);
  const returnQuantitiesValid = !cancelling || cancellationParts.every(part => {
    const productId = Number(part.productId), product = state.products.find(item => item.id === productId);
    if (!product?.active) return true;
    if (hasPartAllocations) {
      const amount = Number(cancelling.returns[productId] || 0), capacity = savedWorkshopPartReturnCapacity(cancelling.record, productId, product);
      return Number.isFinite(amount) && amount >= 0 && amount <= Number(part.quantity || 0) && amount <= capacity;
    }
    if (product.managesBatches) {
      const amounts = Object.values(cancelling.historicalBatchReturns[productId] || {}).map(Number);
      const total = amounts.reduce((sum, amount) => sum + amount, 0);
      return amounts.every(amount => Number.isFinite(amount) && amount >= 0)
        && total <= Number(part.quantity || 0);
    }
    const amount = Number(cancelling.returns[productId] || 0);
    return Number.isFinite(amount) && amount >= 0 && amount <= Number(part.quantity || 0);
  });
  const hasRequestedReturns = Boolean(cancelling && cancellationParts.some(part => {
    const productId = Number(part.productId), product = state.products.find(item => item.id === productId);
    if (!product?.active) return false;
    if (hasPartAllocations && savedWorkshopPartReturnCapacity(cancelling.record, productId, product) <= 0) return false;
    const amount = !hasPartAllocations && product.managesBatches
      ? Object.values(cancelling.historicalBatchReturns[productId] || {}).reduce((sum, value) => sum + Number(value || 0), 0)
      : Number(cancelling.returns[productId] || 0);
    return amount > 0;
  }));
  const returnConfirmationValid = !cancelling || hasPartAllocations || !hasRequestedReturns || cancelling.confirmHistoricalConsumption;
  function showCounter(filter: "open" | "overdue" | "today" | "approval" | "deliveredToday") {
    setCounterFilter(current => current === filter ? null : filter);
    setView(filter === "deliveredToday" ? "history" : "list");
  }
  function changeView(nextView: string) { setView(nextView); setCounterFilter(null); }
  function startTransition(record: ModuleRecord, status: string, targetColumn: WorkshopColumn) {
    const lines = workshopWarrantyLines(record);
    setTransition({ record, status, targetColumnId: targetColumn.id, columnName: targetColumn.name, kilometers: status === "delivered" && lines.some(line => line.kilometerLimit !== undefined) ? "" : typeof record.data.kilometers === "number" ? String(record.data.kilometers) : "", hourMeter: status === "delivered" && lines.some(line => line.hourMeterLimit !== undefined) ? "" : typeof record.data.hourMeter === "number" ? String(record.data.hourMeter) : "" });
  }
  function nextWorkshopStatus(record: ModuleRecord) {
    const index = workshopStates.indexOf(record.status);
    if (index < 0 || index >= workshopStates.length - 1) return null;
    return record.status === "diagnosis" && record.data.approvalRequired === "No" ? "repair" : workshopStates[index + 1];
  }
  const isTabletUser = isWorkshopTabletAccount(state, currentUser);
  function canDropToColumn(record: ModuleRecord, column: WorkshopColumn) {
    if (["delivered", "cancelled", "archived"].includes(record.status)) return false;
    if (record.status === column.status) return workshopAssignedColumn(record, activeColumns)?.id !== column.id;
    return nextWorkshopStatus(record) === column.status;
  }
  function dropToColumn(orderId: number, column: WorkshopColumn) {
    const record = filtered.find(item => item.id === orderId);
    if (record && canDropToColumn(record, column)) startTransition(record, column.status, column);
    setDraggingOrderId(null);
  }
  async function confirmTransition() {
    if (!transition) return;
    const readings = transition.status === "delivered" ? { ...(transition.kilometers !== "" ? { kilometers: Number(transition.kilometers) } : {}), ...(transition.hourMeter !== "" ? { hourMeter: Number(transition.hourMeter) } : {}) } : undefined;
    await mutation.run({ type: "module", module: "workshop", operation: "transition", id: transition.record.id, branchId: state.activeBranchId, status: transition.status, targetColumnId: transition.targetColumnId, ...(readings ? { data: readings } : {}) }, "", () => setTransition(null));
  }
  async function submitWarrantyClaim() {
    if (!warrantyClaim || !warrantyClaim.problem.trim()) return;
    const coverage = warrantyClaim.coverages.find(item => item.id === warrantyClaim.lineId);
    const data = { warrantyLineId: warrantyClaim.lineId, problem: warrantyClaim.problem.trim(), ...(typeof coverage?.kilometerLimit === "number" ? { kilometers: Number(warrantyClaim.kilometers) } : {}), ...(typeof coverage?.hourMeterLimit === "number" ? { hourMeter: Number(warrantyClaim.hourMeter) } : {}) };
    if (await mutation.run({ type: "module", module: "workshop", operation: "openWarrantyClaim", id: warrantyClaim.record.id, branchId: state.activeBranchId, data }, "Revisión de garantía abierta y vinculada a la orden original.")) setWarrantyClaim(null);
  }
  async function submitWarrantyDecision() {
    if (!warrantyDecision || !warrantyDecision.note.trim()) return;
    await mutation.run({ type: "module", module: "workshop", operation: "resolveWarrantyClaim", id: warrantyDecision.record.id, branchId: state.activeBranchId, data: { outcome: warrantyDecision.outcome, note: warrantyDecision.note.trim() } }, "Resolución de garantía guardada.", () => setWarrantyDecision(null));
  }
  async function createTrackingLink(record: ModuleRecord) {
    const result = await mutation.run({ type: "module", module: "workshop", operation: "createWorkshopTrackingLink", id: record.id, branchId: state.activeBranchId }, "Enlace de seguimiento creado.");
    if (result?.trackingToken) setTrackingLink({ record, url: `${window.location.origin}/taller/seguimiento/${result.trackingToken}` });
  }
  async function revokeTrackingLink(record: ModuleRecord) {
    const result = await mutation.run({ type: "module", module: "workshop", operation: "revokeWorkshopTrackingLink", id: record.id, branchId: state.activeBranchId }, "Enlace de seguimiento revocado.");
    if (result) setTrackingLink(null);
  }
  function card(record: ModuleRecord) {
    const asset = equipment.find(item => item.id === number(record, "equipmentId"));
    const originalStatus = record.status === "archived" ? String(record.data.archivedFromStatus || "") : record.status;
    const index = workshopStates.indexOf(record.status), nextStatus = nextWorkshopStatus(record);
    const assignedColumn = workshopAssignedColumn(record, activeColumns), nextColumn = nextStatus ? activeColumns.find(column => column.status === nextStatus) : undefined;
    const alternateColumns = view === "board" ? activeColumns.filter(column => column.status === record.status && column.id !== assignedColumn?.id) : [];
    const warrantyLines = workshopWarrantyLines(record), activeCoverages = record.status === "delivered" ? activeWorkshopWarrantyCoverages(record, today()) : [];
    const rawNoticePhone = value(record, "clientPhone").replace(/\D/g, "");
    const noticePhone = rawNoticePhone.length === 9 ? `51${rawNoticePhone}` : rawNoticePhone;
    const canPrepareWhatsAppNotice = workshopSettings?.data.whatsappOnMove !== "Apagado" && value(record, "customerNoticeStatus") === record.status && /^\d{8,15}$/.test(noticePhone);
    const noticeStatus = workshopStatusOptions.find(option => option.value === record.status)?.label || record.status;
    const noticeOrderNumber = value(record, "number") || `OS-${String(record.id).padStart(6, "0")}`;
    const noticeMessage = `Hola ${value(record, "clientName") || ""}, te contamos que la orden ${noticeOrderNumber} pasó a ${noticeStatus}.${value(record, "promisedAt") ? ` Fecha prometida: ${dateLabel(value(record, "promisedAt"))}.` : ""}`;
    const whatsappNoticeUrl = `https://wa.me/${noticePhone}?text=${encodeURIComponent(noticeMessage)}`;
    return <article className={`spec-work-card${draggingOrderId === record.id ? " is-dragging" : ""}`} key={record.id} draggable={view === "board" && !["delivered", "cancelled", "archived"].includes(record.status)} onDragStart={event => { event.dataTransfer.setData("text/plain", String(record.id)); event.dataTransfer.effectAllowed = "move"; setDraggingOrderId(record.id); }} onDragEnd={() => setDraggingOrderId(null)}>
      <header><strong>{value(record, "number") || `OS-${String(record.id).padStart(6, "0")}`}</strong>{record.status === "archived" && <small>Estado anterior: {labels[originalStatus] || originalStatus || "Sin dato"}</small>}<span>{dateLabel(value(record, "promisedAt"))}</span></header>
      <h3>{asset ? value(asset, "identifier") : "Equipo"}</h3><p>{asset ? `${value(asset, "brand")} ${value(asset, "model")}` : ""}</p>
      <strong>{value(record, "clientName")}</strong><p className="spec-problem">{value(record, "problem")}</p><small>Técnico: {value(record, "technician") || "Sin asignar"}</small>
      {originalStatus === "delivered" && value(record, "documentNumber") && <small>Nota de venta local: {value(record, "documentNumber")}</small>}
      {originalStatus === "delivered" && value(record, "warrantyUntil") && <small>Garantía hasta {dateLabel(value(record, "warrantyUntil"))}</small>}
      {originalStatus === "delivered" && warrantyLines.length > 0 && <small>Garantías por servicio: {warrantyLines.map(line => `${line.description} · ${dateLabel(line.warrantyUntil || "")}${line.kilometerLimit !== undefined ? " · " + line.kilometerLimit + " km" : ""}${line.hourMeterLimit !== undefined ? " · " + line.hourMeterLimit + " h" : ""}`).join("; ")}</small>}
      {number(record, "warrantyClaimFor") > 0 && <><small>Reclamo vinculado a OS-{String(number(record, "warrantyClaimFor")).padStart(6, "0")} · {value(record, "warrantyClaimServiceName")}</small>{value(record, "warrantyClaimResolution") && <small>Resolución: {value(record, "warrantyClaimResolution") === "accepted" ? "Aceptada" : "Rechazada"} · {value(record, "warrantyClaimResolvedBy")} · {dateTimeLabel(value(record, "warrantyClaimResolvedAt"))} · {value(record, "warrantyClaimResolutionNote")}</small>}</>}
      {record.data.workshopTrackingAvailable === true && <small>Seguimiento público activo</small>}
      {value(record, "customerNoticeStatus") === record.status && workshopSettings?.data.whatsappOnMove !== "Apagado" && !canPrepareWhatsAppNotice && <small>Agrega un celular válido para preparar el aviso.</small>}
      {originalStatus === "cancelled" && value(record, "cancellationReason") && <small>Motivo de anulación: {value(record, "cancellationReason")}</small>}
      {originalStatus === "cancelled" && returnedPartsSummary(record, state.products) && <small>Repuestos devueltos e inspeccionados: {returnedPartsSummary(record, state.products)}</small>}
      <div className="spec-card-actions">
        <button className="btn small" onClick={() => setEditingId(record.id)}>{["delivered", "cancelled", "archived"].includes(record.status) ? "Ver orden" : "Ver / editar"}</button>
        {record.status === "archived" ? <button className="btn small" disabled={mutation.busy} onClick={() => void mutation.run({ type: "module", module: "workshop", operation: "restore", id: record.id, branchId: state.activeBranchId }, "Orden restaurada.")}>Restaurar</button> : <>
          {record.status !== "cancelled" && <button className="btn small" disabled={mutation.busy} onClick={() => void createTrackingLink(record)}>{record.data.workshopTrackingAvailable === true ? "Renovar enlace" : "Crear enlace de seguimiento"}</button>}
          {record.status !== "cancelled" && record.data.workshopTrackingAvailable === true && <button className="btn small" disabled={mutation.busy} onClick={() => void revokeTrackingLink(record)}>Revocar enlace</button>}
          {canPrepareWhatsAppNotice && <a className="btn small" href={whatsappNoticeUrl} target="_blank" rel="noreferrer">Preparar aviso por WhatsApp</a>}
          {number(record, "warrantyClaimFor") > 0 && !value(record, "warrantyClaimResolution") && !["delivered", "cancelled"].includes(record.status) && <button className="btn small" disabled={mutation.busy} onClick={() => setWarrantyDecision({ record, outcome: "accepted", note: "" })}>Resolver reclamo</button>}
          {record.status === "delivered" && number(record, "documentSaleId") > 0 && !isTabletUser && <button className="btn small" disabled={mutation.busy} onClick={() => setCancelling({ record, reason: "", returns: {}, historicalBatchReturns: {}, confirmHistoricalConsumption: false })}>Anular orden</button>}
          {record.status === "delivered" && number(record, "documentSaleId") > 0 && <Link className="btn small" href={saleReceiptHref(number(record, "documentSaleId"), state, String(record.data.branchId || state.activeBranchId), String(record.data.warehouseId || ""))}>Abrir comprobante</Link>}
          {record.status === "delivered" && activeCoverages.length > 0 && <button className="btn small" disabled={mutation.busy} onClick={() => setWarrantyClaim({ record, coverages: activeCoverages, lineId: activeCoverages[0].id, problem: "", kilometers: "", hourMeter: "" })}>Abrir reclamo de garantía</button>}
          {index >= 0 && index < workshopStates.length - 1 && nextStatus && nextColumn && <button className="btn small primary" disabled={mutation.busy} onClick={() => startTransition(record, nextStatus, nextColumn)}>{record.status === "diagnosis" && nextStatus === "repair" ? "Iniciar reparación" : "Avanzar"} · {nextColumn.name}</button>}
          {index >= 0 && index < workshopStates.length - 1 && nextStatus && !nextColumn && <small className="spec-note">Activa una columna para «{workshopStatusOptions.find(option => option.value === nextStatus)?.label || nextStatus}» en la configuración.</small>}
          {alternateColumns.map(column => <button className="btn small" key={column.id} disabled={mutation.busy} onClick={() => startTransition(record, record.status, column)}>Mover a {column.name}</button>)}
          {view === "history" && ["delivered", "cancelled"].includes(record.status) && <button className="btn small" disabled={mutation.busy} onClick={() => void mutation.run({ type: "module", module: "workshop", operation: "archive", id: record.id, branchId: state.activeBranchId }, "Orden archivada.")}>Archivar</button>}
        </>}
      </div>
    </article>;
  }
  return <section className="specialized-page"><ModuleHeader title="Taller" icon={<Wrench size={21}/>} links={<><Link className="btn" href="/sys/tallerequipo">Equipos</Link><Link className="btn" href="/sys/tallerconfig" aria-label="Configuración del taller"><Settings size={17}/></Link></>}><button className="btn primary" onClick={() => setEditingId("new")} disabled={!equipment.length || !workshopSettings?.data.series} title={!workshopSettings?.data.series ? "Configura primero la serie de órdenes de esta sucursal." : undefined}><Plus size={17}/> Recibir equipo</button></ModuleHeader><Feedback error={mutation.error} message={mutation.message}/><SearchField query={query} setQuery={setQuery} placeholder="Placa, IMEI, número de serie, orden o cliente…"/><div className="spec-board-toolbar"><nav className="spec-tabs" aria-label="Vista del taller"><button className={view === "board" ? "selected" : ""} onClick={() => changeView("board")}>Tablero <small>{active.length}</small></button><button className={view === "list" ? "selected" : ""} onClick={() => changeView("list")}>Lista</button><button className={view === "history" ? "selected" : ""} onClick={() => changeView("history")}>Historial</button><button className={view === "archived" ? "selected" : ""} onClick={() => changeView("archived")}>Archivadas <small>{archivedRecords.length}</small></button></nav><button className="btn small" type="button" onClick={() => setPromisedAscending(current => !current)} aria-label="Cambiar orden por fecha prometida">Por fecha prometida · {promisedAscending ? "próxima primero ↑" : "última primero ↓"}</button></div><div className="spec-counters"><button type="button" className={counterFilter === "open" ? "selected" : ""} aria-pressed={counterFilter === "open"} onClick={() => showCounter("open")}><b>{active.length}</b> Abiertas</button><button type="button" className={counterFilter === "overdue" ? "selected" : ""} aria-pressed={counterFilter === "overdue"} onClick={() => showCounter("overdue")}><b>{overdueCount}</b> Vencidas</button><button type="button" className={counterFilter === "today" ? "selected" : ""} aria-pressed={counterFilter === "today"} onClick={() => showCounter("today")}><b>{dueTodayCount}</b> Vencen hoy</button><button type="button" className={counterFilter === "approval" ? "selected" : ""} aria-pressed={counterFilter === "approval"} onClick={() => showCounter("approval")}><b>{approvalCount}</b> Por aprobar</button><button type="button" className={counterFilter === "deliveredToday" ? "selected" : ""} aria-pressed={counterFilter === "deliveredToday"} onClick={() => showCounter("deliveredToday")}><b>{deliveredTodayCount}</b> Entregadas hoy</button></div>{!workshopSettings?.data.series && <div className="spec-saved"><Wrench size={21}/><span>Configura la serie y el número inicial de las órdenes de esta sucursal antes de recibir equipos.</span><Link className="btn" href="/sys/tallerconfig">Configurar taller</Link></div>}{workshopSettings?.data.series && !equipment.length && <div className="spec-saved"><Wrench size={21}/><span>Registra el equipo y su propietario antes de recibirlo.</span><Link className="btn" href="/sys/tallerequipo">Registrar equipo</Link></div>}{view === "board" ? <><div className="spec-kanban" role="region" aria-label="Tablero de órdenes">{activeColumns.map((column, index) => { const columnRecords = sortedFiltered.filter(record => workshopAssignedColumn(record, activeColumns)?.id === column.id); return <section className={`spec-column column-${index}`} key={column.id} aria-label={`Columna ${column.name}`} style={{ borderTopColor: column.color }} onDragOver={event => { const dragged = filtered.find(record => record.id === draggingOrderId); if (dragged && canDropToColumn(dragged, column)) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } }} onDrop={event => { event.preventDefault(); const orderId = Number(event.dataTransfer.getData("text/plain")) || draggingOrderId; if (orderId !== null) dropToColumn(orderId, column); }}><header><h2>{column.name}</h2><span>{workshopStatusOptions.find(option => option.value === column.status)?.label || column.status}</span><b>{columnRecords.length}</b></header>{columnRecords.map(card)}{!columnRecords.length && <div className="spec-column-empty"><ClipboardList size={23}/><strong>Sin órdenes</strong><small>{column.status === "received" ? "Cuando llegue un equipo, regístralo aquí." : "Las órdenes de esta etapa aparecerán aquí."}</small>{column.status !== "received" && <button type="button" className="btn small" onClick={() => setMovingOrder({ column, orderId: "" })}>Mover una orden aquí</button>}</div>}</section>; })}</div>{unassignedBoardRecords.length > 0 && <section className="spec-workshop-unassigned" aria-label="Órdenes sin columna activa"><h2>Órdenes sin columna activa</h2><p>Activa una columna para cada etapa pendiente o mueve estas órdenes a una etapa disponible.</p><div className="spec-work-list">{unassignedBoardRecords.map(card)}</div></section>}</> : <div className="spec-work-list">{visibleRows.map(card)}{!visibleRows.length && <Empty icon={<Wrench size={34}/>}><p>{counterFilter ? "No hay órdenes para este indicador." : view === "archived" ? "No hay órdenes archivadas." : "Sin órdenes en esta vista."}</p></Empty>}</div>}{editing && <WorkshopDialog state={state} onAction={onAction} currentUser={currentUser} record={editing} onClose={() => setEditingId(null)}/>} {linkedDetails && <LinkedModuleRecordDialog record={linkedDetails} state={state} onClose={() => setLinkedDetails(null)}/>} {trackingLink && <WorkshopTrackingLinkDialog tracking={trackingLink} onClose={() => setTrackingLink(null)}/>} {warrantyDecision && <WorkshopWarrantyDecisionDialog decision={warrantyDecision} onChange={patch => setWarrantyDecision(current => current ? { ...current, ...patch } : null)} onClose={() => setWarrantyDecision(null)} onSubmit={() => void submitWarrantyDecision()} busy={mutation.busy} error={mutation.error}/>} {movingOrder && <Dialog title={`Mover una orden a ${movingOrder.column.name}`} onClose={() => setMovingOrder(null)} busy={mutation.busy}><form onSubmit={event => { event.preventDefault(); const record = filtered.find(item => item.id === Number(movingOrder.orderId)); if (record && canDropToColumn(record, movingOrder.column)) { const { column } = movingOrder; setMovingOrder(null); startTransition(record, column.status, column); } }}><div className="spec-dialog-body"><label className="field">Orden *<select required value={movingOrder.orderId} onChange={event => setMovingOrder(current => current ? { ...current, orderId: event.target.value } : null)}><option value="">Selecciona una orden</option>{filtered.filter(record => canDropToColumn(record, movingOrder.column)).map(record => { const asset = equipment.find(item => item.id === number(record, "equipmentId")); return <option key={record.id} value={record.id}>{value(record, "number") || `OS-${String(record.id).padStart(6, "0")}`} · {value(record, "clientName")} · {asset ? value(asset, "identifier") : "Equipo"}</option>; })}</select><small>Solo aparecen órdenes que pueden moverse a esta etapa según el flujo actual.</small></label>{!filtered.some(record => canDropToColumn(record, movingOrder.column)) && <p className="spec-note">No hay órdenes disponibles para mover a esta columna.</p>}<Feedback error={mutation.error}/></div><footer><button type="button" className="btn" disabled={mutation.busy} onClick={() => setMovingOrder(null)}>Cancelar</button><button type="submit" className="btn primary" disabled={mutation.busy || !movingOrder.orderId}>Continuar</button></footer></form></Dialog>} {transition && <Dialog title={"Mover a " + transition.columnName} onClose={() => setTransition(null)} busy={mutation.busy}><div className="spec-dialog-body"><p>Orden {value(transition.record, "number") || "OS-" + String(transition.record.id).padStart(6, "0")} · {value(transition.record, "clientName")}</p>{transition.status === "delivered" && <><p>{isTabletUser ? "La orden debe estar completamente pagada por un administrador antes de entregar el equipo." : "Antes de entregar, registra el cobro total. El saldo pendiente debe ser cero."}</p><div className="form-grid"><label className="field">Kilometraje al entregar<input type="number" min="0" max="10000000" step="1" required={workshopWarrantyLines(transition.record).some(line => line.kilometerLimit !== undefined)} value={transition.kilometers} onChange={event => setTransition(current => current ? { ...current, kilometers: event.target.value } : null)}/><small>{workshopWarrantyLines(transition.record).some(line => line.kilometerLimit !== undefined) ? "Obligatorio por garantía." : "Opcional."}</small></label><label className="field">Horómetro al entregar<input type="number" min="0" max="10000000" step="0.1" required={workshopWarrantyLines(transition.record).some(line => line.hourMeterLimit !== undefined)} value={transition.hourMeter} onChange={event => setTransition(current => current ? { ...current, hourMeter: event.target.value } : null)}/><small>{workshopWarrantyLines(transition.record).some(line => line.hourMeterLimit !== undefined) ? "Obligatorio por garantía." : "Opcional."}</small></label></div></>}<Feedback error={mutation.error}/></div><footer><button className="btn" onClick={() => setTransition(null)}>Volver</button><button className="btn primary" disabled={mutation.busy || (transition.status === "delivered" && ((workshopWarrantyLines(transition.record).some(line => line.kilometerLimit !== undefined) && transition.kilometers === "") || (workshopWarrantyLines(transition.record).some(line => line.hourMeterLimit !== undefined) && transition.hourMeter === "")))} onClick={() => void confirmTransition()}>Confirmar</button></footer></Dialog>} {warrantyClaim && <WorkshopWarrantyClaimDialog claim={warrantyClaim} onChange={patch => setWarrantyClaim(current => current ? { ...current, ...patch } : null)} onClose={() => setWarrantyClaim(null)} onSubmit={() => void submitWarrantyClaim()} busy={mutation.busy} error={mutation.error}/> }{cancelling && <Dialog title={`Anular orden ${value(cancelling.record, "number") || `OS-${String(cancelling.record.id).padStart(6, "0")}`}`} onClose={() => setCancelling(null)} busy={mutation.busy}><div className="spec-dialog-body"><p>Se anulará la nota de venta local y se registrará en Caja Chica la devolución de los abonos. Ingresa solo repuestos que regresaron físicamente al almacén y fueron inspeccionados; los demás conservarán su salida de stock.</p>{cancellationParts.length > 0 && (hasPartAllocations
        ? <section className="spec-used-parts"><h3>Repuestos devueltos al almacén</h3>{cancellationParts.map(part => {
          const productId = Number(part.productId), product = state.products.find(item => item.id === productId), label = String(part.name || product?.name || ("Producto #" + productId));
          if (!product || !product.active) return <p className="spec-note" key={productId}>{label}: producto archivado o no disponible; la anulación continuará sin reponerlo.</p>;
          const capacity = savedWorkshopPartReturnCapacity(cancelling.record, productId, product);
          if (capacity <= 0) return <p className="spec-note" key={productId}>{label}: asignación de lotes incompleta o incompatible con la configuración actual; no se repondrá automáticamente.</p>;
          return <label className="field" key={productId}>Unidades de {label} que regresan<input type="number" min="0" max={Math.min(Number(part.quantity), capacity)} step="0.001" value={cancelling.returns[productId] ?? "0"} onChange={event => setCancelling(current => current ? { ...current, returns: { ...current.returns, [productId]: event.target.value } } : null)}/><small>Usadas en la orden: {Number(part.quantity)} {String(part.unit || "unidades")}</small></label>;
        })}</section>
        : <section className="spec-used-parts"><h3>Devolución revisada de orden histórica</h3><p>Registra solo repuestos que regresaron físicamente y fueron inspeccionados. Para productos con lotes, asigna las unidades a lotes existentes del almacén de la orden.</p><fieldset className="spec-checklist" disabled={mutation.busy}><legend>Confirmación de consumo histórico</legend><label><input type="checkbox" checked={cancelling.confirmHistoricalConsumption} onChange={event => setCancelling(current => current ? { ...current, confirmHistoricalConsumption: event.target.checked } : null)}/>Confirmo que estos repuestos ya se descontaron del stock.</label></fieldset>{cancellationParts.map(part => {
          const productId = Number(part.productId), product = state.products.find(item => item.id === productId), label = String(part.name || product?.name || ("Producto #" + productId));
          if (!product || !product.active) return <p className="spec-note" key={productId}>{label}: producto archivado o no disponible; la anulación continuará sin reponerlo.</p>;
          if (!product.managesBatches) return <label className="field" key={productId}>Unidades de {label} que regresan<input type="number" min="0" max={Number(part.quantity)} step="0.001" value={cancelling.returns[productId] ?? "0"} onChange={event => setCancelling(current => current ? { ...current, returns: { ...current.returns, [productId]: event.target.value } } : null)}/><small>Usadas en la orden: {Number(part.quantity)} {String(part.unit || product.unit || "unidades")}</small></label>;
          return <div key={productId}><strong>{label}</strong><p className="spec-note">Unidades usadas: {Number(part.quantity)} · elige lote(s) para la devolución.</p>{product.batches.length ? product.batches.map(batch => <label className="field" key={batch.code}>Lote {batch.code} · vence {batch.expiresAt || "sin vencimiento"} · stock actual {batch.stock}<input aria-label={"Unidades de " + label + " para lote " + batch.code} type="number" min="0" max={Number(part.quantity)} step="0.001" disabled={!cancelling.confirmHistoricalConsumption || mutation.busy} value={cancelling.historicalBatchReturns[productId]?.[batch.code] ?? "0"} onChange={event => setCancelling(current => current ? { ...current, historicalBatchReturns: { ...current.historicalBatchReturns, [productId]: { ...(current.historicalBatchReturns[productId] || {}), [batch.code]: event.target.value } } } : null)}/></label>) : <p className="spec-note">No hay lotes disponibles en este almacén. No se registrará devolución automática para este repuesto.</p>}</div>;
        })}</section>)}<label className="field">Motivo de anulación *<textarea maxLength={300} required value={cancelling.reason} onChange={event => setCancelling(current => current ? { ...current, reason: event.target.value } : null)}/></label><Feedback error={mutation.error}/></div><footer><button className="btn" disabled={mutation.busy} onClick={() => setCancelling(null)}>Volver</button><button className="btn primary" disabled={mutation.busy || !cancelling.reason.trim() || !returnQuantitiesValid || !returnConfirmationValid} onClick={async () => { const returnedParts = cancellationParts.flatMap(part => {
              const productId = Number(part.productId), product = state.products.find(item => item.id === productId);
              if (!product?.active) return [];
              if (hasPartAllocations && savedWorkshopPartReturnCapacity(cancelling.record, productId, product) <= 0) return [];
              if (!hasPartAllocations && product.managesBatches) {
                const batches = Object.entries(cancelling.historicalBatchReturns[productId] || {}).flatMap(([batchCode, quantity]) => Number(quantity) > 0 ? [{ batchCode, quantity: Number(quantity) }] : []);
                const quantity = batches.reduce((sum, batch) => sum + batch.quantity, 0);
                return quantity > 0 ? [{ productId, quantity, batches }] : [];
              }
              const quantity = Number(cancelling.returns[productId] || 0);
              return quantity > 0 ? [{ productId, quantity }] : [];
            }); if (await mutation.run({ type: "module", module: "workshop", operation: "cancel", id: cancelling.record.id, branchId: state.activeBranchId, reason: cancelling.reason.trim(), data: { returnedParts, confirmHistoricalConsumption: cancelling.confirmHistoricalConsumption } })) setCancelling(null); }}>Confirmar anulación</button></footer></Dialog>}{mutation.pinDialog}</section>;
}
function WorkshopDialog({ state, onAction, currentUser, record, onClose }: PageProps & Pick<Props, "currentUser"> & { record: ModuleRecord | "new"; onClose: () => void }) {
  const existing = record !== "new" ? record : null, equipment = getRecords(state, "equipment"), settings = getRecords(state, "workshop-settings").find(item => String(item.data.branchId || "main") === state.activeBranchId), consumptionTiming = String(existing?.data.partsConsumption ?? settings?.data.partsConsumption ?? "Al recibir el equipo"), technicians = typeof settings?.data.technicians === "string" ? settings.data.technicians.split(/\r?\n/).map(item => item.trim()).filter(Boolean) : [], assignedTechnician = existing ? value(existing, "technician") : "", mutation = useWorkshopMutation(onAction, currentUser, state), isTabletUser = isWorkshopTabletAccount(state, currentUser);
  const partExchangeRate = Number(existing?.data.priceExchangeRate || settings?.data.exchangeRate || 0), workshopPartPrice = (product: Product) => Math.round(convertCurrencyAmount(product.price, product.priceCurrency || "PEN", "PEN", partExchangeRate || 1) * 100) / 100;
  const checklistItems = typeof settings?.data.checklist === "string" ? settings.data.checklist.split(/\r?\n/).map(item => item.trim()).filter(Boolean).slice(0, 50) : [];
  const initialChecks = existing && Array.isArray(existing.data.completedChecks) ? existing.data.completedChecks.filter((item): item is string => typeof item === "string") : [];
  const initialWarrantyLines = existing ? workshopWarrantyLines(existing) : [];
  const initialInventoryParts: WorkshopPartLine[] = existing && Array.isArray(existing.data.inventoryParts) ? existing.data.inventoryParts.filter((item): item is Record<string, JsonValue> => typeof item === "object" && item !== null && !Array.isArray(item)).map(item => ({ productId: Number(item.productId), quantity: Number(item.quantity), price: Number(item.price), icbperApplies: item.icbperApplies === true, ...(typeof item.icbperUnits === "number" ? { icbperUnits: item.icbperUnits } : {}), ...(typeof item.icbperRate === "number" ? { icbperRate: item.icbperRate } : {}), ...(typeof item.icbperAmount === "number" ? { icbperAmount: item.icbperAmount } : {}), ...(item.catalogPriceCurrency === "USD" ? { catalogPriceCurrency: "USD" as const } : item.catalogPriceCurrency === "PEN" ? { catalogPriceCurrency: "PEN" as const } : {}), ...(typeof item.catalogPriceExchangeRate === "number" ? { catalogPriceExchangeRate: item.catalogPriceExchangeRate } : {}), ...(typeof item.catalogPriceAmount === "number" ? { catalogPriceAmount: item.catalogPriceAmount } : {}) })) : [];
  const inventoryProducts = state.products.filter(product => product.active && !product.exchangeProduct && (product.priceCurrency !== "USD" || partExchangeRate > 0) && product.unit.toLowerCase() !== "servicio");
  const usdInventoryProducts = state.products.filter(product => product.active && !product.exchangeProduct && product.priceCurrency === "USD" && product.unit.toLowerCase() !== "servicio");
  const paymentHistory = existing && Array.isArray(existing.data.payments) ? existing.data.payments.filter((item): item is Record<string, JsonValue> => typeof item === "object" && item !== null && !Array.isArray(item)) : [];
  const [equipmentId, setEquipmentId] = useState(existing ? String(number(existing, "equipmentId")) : ""), [clientName, setClientName] = useState(existing ? value(existing, "clientName") : ""), [labor, setLabor] = useState(existing ? number(existing, "laborCost") : 0), [parts, setParts] = useState(existing ? number(existing, "partsCost") : 0);
  const [completedChecks, setCompletedChecks] = useState<string[]>(initialChecks);
  const [collectAmount, setCollectAmount] = useState(0), [collectMethod, setCollectMethod] = useState("Efectivo"), [collectReference, setCollectReference] = useState("");
  const [usedParts, setUsedParts] = useState<WorkshopPartLine[]>(initialInventoryParts), [selectedPart, setSelectedPart] = useState("");
  const detractionPartCount = usedParts.filter(line => Boolean(state.products.find(product => product.id === line.productId)?.detraccionCode)).length;
  const partsLocked = !!existing?.data.partsConsumedAt;
  const inventoryPartsTotal = round(usedParts.reduce((sum, line) => sum + line.quantity * line.price, 0));
  const inventoryPartsIcbperTotal = round(usedParts.reduce((sum, line) => sum + (line.icbperApplies ? round(line.quantity * (line.icbperRate ?? ICBPER_UNIT_RATE_PEN)) : 0), 0));
  const closed = !!existing && ["delivered", "cancelled", "archived"].includes(existing.status), total = round(labor + parts + inventoryPartsTotal + inventoryPartsIcbperTotal);
  const warrantyEnabled = existing ? existing.data.warrantyEnabled === "Encendido" : settings?.data.warrantyEnabled === "Encendido", warrantyDaysDefault = Number(settings?.data.warrantyDays || 30), canEditWarrantyLines = !closed && warrantyEnabled;
  const [warrantyLines, setWarrantyLines] = useState<WorkshopWarrantyLine[]>(initialWarrantyLines);
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const form = new FormData(event.currentTarget); await mutation.run({ type: "module", module: "workshop", operation: "save", ...(existing ? { id: existing.id } : {}), branchId: state.activeBranchId, data: { equipmentId: Number(equipmentId), clientName, technician: String(form.get("technician")), promisedAt: String(form.get("promisedAt")), kilometers: form.get("kilometers") === "" ? null : Number(form.get("kilometers")), hourMeter: form.get("hourMeter") === "" ? null : Number(form.get("hourMeter")), problem: String(form.get("problem")), diagnosis: String(form.get("diagnosis")), laborCost: labor, partsCost: parts, inventoryParts: usedParts, warrantyLines, paid: Number(form.get("paid")), notes: String(form.get("notes")), completedChecks } }, "Orden guardada.", () => onClose()); }
  return <Dialog title={existing ? `Orden ${value(existing, "number") || `OS-${String(existing.id).padStart(6, "0")}`}` : "Recibir equipo"} onClose={onClose} busy={mutation.busy} wide><form onSubmit={submit}><div className="spec-dialog-body"><fieldset disabled={closed || mutation.busy}><div className="form-grid"><label className="field">Equipo *<select value={equipmentId} onChange={event => { setEquipmentId(event.target.value); const asset = equipment.find(asset => asset.id === Number(event.target.value)); if (asset) setClientName(value(asset, "clientName")); }} required><option value="">Selecciona equipo</option>{equipment.map(asset => <option key={asset.id} value={asset.id}>{value(asset, "identifier")} · {value(asset, "brand")} {value(asset, "model")}</option>)}</select></label><label className="field">Cliente *<input value={clientName} onChange={event => setClientName(event.target.value)} required maxLength={250}/></label><label className="field">Técnico{technicians.length ? <select name="technician" defaultValue={assignedTechnician}><option value="">Sin asignar</option>{technicians.map(technician => <option key={technician}>{technician}</option>)}{assignedTechnician && !technicians.some(technician => technician.toLocaleLowerCase("es") === assignedTechnician.toLocaleLowerCase("es")) && <option value={assignedTechnician}>{assignedTechnician} · asignado previamente</option>}</select> : <input name="technician" defaultValue={assignedTechnician} maxLength={250}/>}</label><label className="field">Fecha prometida<input name="promisedAt" type="date" defaultValue={existing ? value(existing, "promisedAt") : today()}/></label><label className="field">Kilometraje al ingreso<input name="kilometers" type="number" min="0" max="10000000" step="1" defaultValue={existing && typeof existing.data.kilometers === "number" ? String(existing.data.kilometers) : ""}/><small>Opcional. Lectura del odómetro.</small></label><label className="field">Horómetro al ingreso<input name="hourMeter" type="number" min="0" max="10000000" step="0.1" defaultValue={existing && typeof existing.data.hourMeter === "number" ? String(existing.data.hourMeter) : ""}/><small>Opcional. Lectura en horas.</small></label><label className="field">Problema informado *<textarea name="problem" required maxLength={2000} defaultValue={existing ? value(existing, "problem") : ""}/></label><label className="field">Diagnóstico<textarea name="diagnosis" maxLength={2000} defaultValue={existing ? value(existing, "diagnosis") : ""}/></label><label className="field">Mano de obra<input type="number" min="0" step="0.01" required value={labor} onChange={event => setLabor(Number(event.target.value))}/></label><label className="field">Otros cargos/repuestos (manual)<input type="number" min="0" step="0.01" required value={parts} onChange={event => setParts(Number(event.target.value))}/></label><label className="field">Total abonado<input name="paid" type="number" min="0" max={total} step="0.01" defaultValue={existing ? number(existing, "paid") : 0} readOnly required/><small>Los pagos se registran en el panel de la orden.</small></label><label className="field">Observaciones<textarea name="notes" maxLength={2000} defaultValue={existing ? value(existing, "notes") : ""}/></label></div><section className="spec-used-parts"><h3>Repuestos del inventario</h3><div className="spec-used-parts-add"><select aria-label="Seleccionar repuesto" value={selectedPart} disabled={partsLocked} onChange={event => setSelectedPart(event.target.value)}><option value="">Selecciona un producto</option>{inventoryProducts.filter(product => !usedParts.some(line => line.productId === product.id)).map(product => <option key={product.id} value={product.id}>{product.name} · {product.stock} disponibles · {product.priceCurrency === "USD" ? `${moneyInCurrency(product.price, "USD", 1)} × T.C. ${partExchangeRate.toFixed(4)}` : money(product.price)}{product.priceCurrency === "USD" ? ` → ${money(workshopPartPrice(product))} PEN` : ""}</option>)}</select><button type="button" className="btn" disabled={partsLocked || !selectedPart} onClick={() => { const product = inventoryProducts.find(item => item.id === Number(selectedPart)); if (product) { const catalogPriceCurrency = product.priceCurrency === "USD" ? "USD" : "PEN", catalogPriceAmount = product.price, catalogPriceExchangeRate = catalogPriceCurrency === "USD" ? partExchangeRate : 1; setUsedParts(lines => [...lines, { productId: product.id, quantity: 1, price: workshopPartPrice(product), catalogPriceCurrency, catalogPriceAmount, ...(catalogPriceCurrency === "USD" ? { catalogPriceExchangeRate } : {}), icbperApplies: product.icbper === true, ...(product.icbper ? { icbperUnits: 1, icbperRate: ICBPER_UNIT_RATE_PEN, icbperAmount: ICBPER_UNIT_RATE_PEN } : {}) }]); } setSelectedPart(""); }}>Agregar</button></div>{usdInventoryProducts.length > 0 && <p className="spec-note">{partExchangeRate > 0 ? `Los precios USD se convierten a PEN con T.C. ${partExchangeRate.toFixed(4)}; la tasa usada queda guardada en la orden.` : "Configura el tipo de cambio PEN/USD en Taller para usar repuestos con precio en dólares."}</p>}{usedParts.map(line => { const product = state.products.find(item => item.id === line.productId); return <div className="spec-used-part" key={line.productId}><span><b>{product?.name || `Producto #${line.productId}`}</b><small>{money(line.price)} / {product?.unit || "unidad"} · disponible {product?.stock ?? 0}{line.catalogPriceCurrency === "USD" ? ` · Catálogo ${moneyInCurrency(line.catalogPriceAmount ?? (line.price / (line.catalogPriceExchangeRate || partExchangeRate || 1)), "USD", 1)} × T.C. ${(line.catalogPriceExchangeRate || partExchangeRate).toFixed(4)}` : ""}{line.icbperApplies ? ` · ICBPER ${line.quantity} × ${money(line.icbperRate ?? ICBPER_UNIT_RATE_PEN)} = +${money(round(line.quantity * (line.icbperRate ?? ICBPER_UNIT_RATE_PEN)))}` : ""}</small></span><input aria-label={`Cantidad de ${product?.name || "repuesto"}`} type="number" min={line.icbperApplies ? "1" : "0.001"} step={line.icbperApplies ? "1" : "0.001"} value={line.quantity} disabled={partsLocked} onChange={event => setUsedParts(lines => lines.map(item => { if (item.productId !== line.productId) return item; const quantity = Number(event.target.value), rate = item.icbperRate ?? ICBPER_UNIT_RATE_PEN; return { ...item, quantity, ...(item.icbperApplies ? { icbperUnits: quantity, icbperAmount: round(quantity * rate) } : {}) }; }))}/><strong>{money(round(line.quantity * line.price + (line.icbperApplies ? line.quantity * (line.icbperRate ?? ICBPER_UNIT_RATE_PEN) : 0)))}</strong><button type="button" className="icon-button" aria-label={`Quitar ${product?.name || "repuesto"}`} disabled={partsLocked} onClick={() => setUsedParts(lines => lines.filter(item => item.productId !== line.productId))}><Trash2 size={16}/></button></div>; })}<p className="spec-note">{consumptionTiming === "Al recibir el equipo" ? "El importe y el ICBPER de las bolsas marcadas se suman al presupuesto. El stock se descuenta al guardar la orden de recepción y conserva sus lotes. Costos e inventario quedan en PEN." : "El importe y el ICBPER de las bolsas marcadas se suman al presupuesto. El stock se descuenta al iniciar la reparación; repuestos añadidos durante esa etapa se descuentan al guardar. Costos e inventario quedan en PEN."}</p></section>{warrantyEnabled && <section className="spec-used-parts spec-warranty-lines"><div className="spec-warranty-heading"><h3>Garantía por servicio</h3>{canEditWarrantyLines && <button type="button" className="btn small" disabled={mutation.busy || warrantyLines.length >= 50} onClick={() => setWarrantyLines(lines => [...lines, { id: crypto.randomUUID(), description: "", warrantyDays: warrantyDaysDefault }])}><Plus size={15}/> Agregar servicio</button>}</div>{warrantyLines.map((line, index) => <div className="spec-warranty-line" key={line.id}><label className="field">Servicio o reparación<input required maxLength={250} value={line.description} disabled={!canEditWarrantyLines || mutation.busy} onChange={event => setWarrantyLines(lines => lines.map((item, row) => row === index ? { ...item, description: event.target.value } : item))}/></label><label className="field">Días de cobertura<input required type="number" min="1" max="3650" step="1" value={line.warrantyDays} disabled={!canEditWarrantyLines || mutation.busy} onChange={event => setWarrantyLines(lines => lines.map((item, row) => row === index ? { ...item, warrantyDays: Number(event.target.value) } : item))}/></label><label className="field">Límite adicional (km)<input type="number" min="1" max="10000000" step="1" value={line.kilometerLimit ?? ""} disabled={!canEditWarrantyLines || mutation.busy} onChange={event => setWarrantyLines(lines => lines.map((item, row) => row === index ? { ...item, kilometerLimit: event.target.value === "" ? undefined : Number(event.target.value) } : item))}/><small>Vacío: sin límite por kilómetros.</small></label><label className="field">Límite adicional (horas)<input type="number" min="0.1" max="10000000" step="0.1" value={line.hourMeterLimit ?? ""} disabled={!canEditWarrantyLines || mutation.busy} onChange={event => setWarrantyLines(lines => lines.map((item, row) => row === index ? { ...item, hourMeterLimit: event.target.value === "" ? undefined : Number(event.target.value) } : item))}/><small>Vacío: sin límite por horómetro.</small></label>{canEditWarrantyLines && <button type="button" className="icon-button" aria-label={"Quitar cobertura " + (line.description || "sin nombre")} disabled={mutation.busy} onClick={() => setWarrantyLines(lines => lines.filter((_, row) => row !== index))}><Trash2 size={16}/></button>}{line.warrantyUntil && <small>Vigente hasta {dateLabel(line.warrantyUntil)}</small>}</div>)}{warrantyLines.length === 0 && <p className="spec-note">Agrega cada servicio cubierto y sus días antes de entregar el equipo.</p>}<p className="spec-note">Los límites por uso se cuentan desde la lectura confirmada al entregar. Requieren cotejo con la referencia.</p></section>}</fieldset>{checklistItems.length > 0 && <fieldset className="spec-checklist" disabled={closed || mutation.busy}><legend>Control de calidad</legend>{checklistItems.map(item => <label key={item}><input type="checkbox" checked={completedChecks.includes(item)} onChange={event => setCompletedChecks(current => event.target.checked ? [...current, item] : current.filter(check => check !== item))}/>{item}</label>)}</fieldset>}{existing && !closed && !isTabletUser && <section className="spec-payment-panel"><h3>Registrar un abono</h3><p>Saldo pendiente: <strong>{money(round(total - number(existing, "paid")))}</strong></p><div className="form-grid"><label className="field">Importe<input type="number" min="0.01" max={round(total - number(existing, "paid"))} step="0.01" value={collectAmount || ""} onChange={event => setCollectAmount(Number(event.target.value))}/></label><label className="field">Medio de pago<select value={collectMethod} onChange={event => setCollectMethod(event.target.value)}><option>Efectivo</option><option>Tarjeta</option><option>Transferencia</option><option>Yape / Plin</option></select></label><label className="field">Referencia<input value={collectReference} maxLength={200} onChange={event => setCollectReference(event.target.value)}/></label></div><button type="button" className="btn primary" disabled={mutation.busy || collectAmount <= 0 || collectAmount > round(total - number(existing, "paid"))} onClick={async () => { const result = await mutation.run({ type: "module", module: "workshop", operation: "collectWorkshopPayment", id: existing.id, branchId: state.activeBranchId, amount: collectAmount, data: { method: collectMethod, reference: collectReference } }, "Abono registrado."); if (result) { setCollectAmount(0); setCollectReference(""); } }}>Registrar abono</button></section>}{Array.isArray(existing?.data.workshopAudit) && existing.data.workshopAudit.length > 0 && <section className="spec-payment-history"><h3>Actividad de la orden</h3><ul>{existing.data.workshopAudit.map((entry, index) => { const item = typeof entry === "object" && entry !== null && !Array.isArray(entry) ? entry : {}; return <li key={`${String(item.createdAt)}-${index}`}><span>{dateTimeLabel(String(item.createdAt || ""))} · {String(item.staffName || item.actorName || "Técnico")} · {String(item.action || "Acción")}{typeof item.previousTechnician === "string" && typeof item.assignedTechnician === "string" ? ` · ${String(item.previousTechnician)} → ${String(item.assignedTechnician)}` : ""}</span></li>; })}</ul></section>}{paymentHistory.length > 0 && <section className="spec-payment-history"><h3>Historial de pagos</h3><ul>{paymentHistory.map((payment, index) => <li key={`${String(payment.date)}-${index}`}><span>{dateLabel(String(payment.date ?? ""))} · {String(payment.method ?? "Efectivo")}{payment.reference ? ` · ${String(payment.reference)}` : ""}</span><strong>{money(Number(payment.amount ?? 0))}</strong></li>)}</ul></section>}<div className="spec-total"><span>Presupuesto total</span><strong>{money(total)}</strong></div>{inventoryPartsIcbperTotal > 0 && <p className="spec-note">ICBPER de repuestos: {money(inventoryPartsIcbperTotal)} · se cobra separado del IGV.</p>}{detractionPartCount > 0 && <p className="spec-tax-notice" role="status">{detractionPartCount} repuesto(s) tienen código de detracción. Esta copia no calcula ni retiene SPOT; revisa aplicabilidad y comprobante.</p>}<p className="spec-note">El importe de repuestos es un cargo manual. Los productos utilizados se registran mediante movimientos de inventario.</p>{existing && value(existing, "warrantyUntil") && <p className="spec-note">Garantía hasta {dateLabel(value(existing, "warrantyUntil"))} · {number(existing, "warrantyDays")} días</p>}{mutation.pinDialog}<Feedback error={mutation.error} message={mutation.message}/></div><footer><button className="btn" type="button" onClick={() => window.print()}>Imprimir orden</button><button className="btn" type="button" disabled={mutation.busy} onClick={onClose}>Cerrar</button>{!closed && <button className="btn primary" disabled={mutation.busy}>Guardar orden</button>}</footer></form></Dialog>;
}
