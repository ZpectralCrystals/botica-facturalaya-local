"use client";
import { useEffect, useMemo, useState, type ChangeEvent, type CSSProperties, type FormEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import { Archive, ArrowDown, ArrowDownToLine, ArrowUp, ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Plus, Printer, Search, RotateCcw, Save, X } from "lucide-react";
import type { AppState, DispatchAction, JsonValue, ModuleRecord, ProductInput } from "@/lib/domain";
import { limaBusinessDate } from "@/lib/business-date";
import type { FieldDef, ModuleDef } from "@/lib/module-config";
import { documentLabels, money, productSupportsLocalSale, purchaseAmountEffect, purchaseNetAdjustment, purchaseOpenBalances, restaurantDishOptionLabel, saleAmount } from "@/lib/domain";
import { statusLabels } from "@/lib/module-config";
import { UbigeoSelector } from "./ubigeo-selector";
import { WorkshopColumnsEditor } from "./workshop-columns-editor";
import "./module-workspace.css";

type Props = { module: ModuleDef; state: AppState; onAction: DispatchAction; isAdmin?: boolean; canConvertProspects?: boolean; canCreateLocalSummary?: boolean; canViewSales?: boolean; canViewPurchases?: boolean; canViewGuides?: boolean; canEditProducts?: boolean; routeQuery?: Record<string, string> };
type ReportRow = Record<string, string | number>;
type InventoryReportFormat = "12.1" | "13.1" | "both";
type BookFilters = { branchId: string; documentType: string; purchaseDateBasis: "document" | "registration"; saleStatus: "all" | "registered" | "cancelled" };
type GuideLineDraft = { productId: string; quantity: string };
type SupplierSortKey = "createdAt" | "documentType" | "document" | "code" | "name" | "status";
const inventoryQuantityFields = ["N° Movimiento", "Fecha", "Sucursal", "Almacén", "Código", "Producto", "Movimiento", "Entrada (unid.)", "Salida (unid.)", "Saldo después", "Lote", "Motivo"];
const inventoryValueFields = [...inventoryQuantityFields, "Costo unitario", "Valor entrada", "Valor salida", "Saldo valorizado"];
const inventoryMonths = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"];
type BookColumn = { key: string; group: string };
const salesBookColumns: BookColumn[] = [
  ...["PERIODO", "COD.UNIC.", "REGIMEN"].map(key => ({ key, group: "Registro" })),
  ...["F.EMISIÓN", "F.VENCIMIENTO", "TIPO DOC", "SERIE", "NUMERO", "NUM.MAQ.REG."].map(key => ({ key, group: "Datos del comprobante" })),
  ...["T.DOC. CLIENTE", "NUMERO CLIENTE", "RAZÓN SOCIAL"].map(key => ({ key, group: "Información cliente" })),
  ...["OP.EXPORT.", "OP.GRAVADA", "DESCUENT.", "IGV", "DESC.IGV", "OP.EXONERADA", "OP.INAFECTA", "ISC", "OP.ARROZ.P.", "IMP.ARROZ.P.", "ICBPER", "OTRO.TRIBUTOS.", "TOTAL", "MONEDA", "T.C."].map(key => ({ key, group: "Importes de la operación" })),
  ...["FEC.COMP.MODIF.", "TIPO.DOC.MODIF.", "SERIE.DOC.MODIF.", "NUM.DOC.MODIF."].map(key => ({ key, group: "Documento modificado" })),
  ...["ID.CONTR.", "ERR.T.C.", "COMP.M.P", "ESTADO", "CAMP.LIB."].map(key => ({ key, group: "Otros" })),
  ...["RESPONSABLE LOCAL", "MEDIO LOCAL", "ESTADO LOCAL", "NOTA LOCAL"].map(key => ({ key, group: "Datos locales" })),
];
const purchasesBookColumns: BookColumn[] = [
  ...["PERIODO", "COD.UNIC.", "REGIMEN"].map(key => ({ key, group: "Registro" })),
  ...["F.EMISIÓN", "F.VENCIMIENTO", "TIPO DOC", "SERIE", "DUA/DSI", "NUMERO DOC", "O.D.N.C.F"].map(key => ({ key, group: "Datos del comprobante" })),
  ...["T.DOC. PROVEEDOR", "NUMERO PROVEEDOR", "RAZÓN SOCIAL"].map(key => ({ key, group: "Información proveedor" })),
  ...["OP.GRAVADA", "IGV", "SALD.EXPORT.", "IMP.PROM.MUN.", "OP.GRAV.NO.CF.", "MONT.IMP.PROM.MUN.", "OP.NO.GRAVADA", "ISC", "ICBPER", "OTRO.TRIBUTOS.", "TOTAL", "MONEDA", "T.C."].map(key => ({ key, group: "Importes de la operación" })),
  ...["FEC.COMP.MODIF.", "TIPO.DOC.MODIF.", "SERIE.DOC.MODIF.", "DUA.DOC.MODIF.", "NUM.DOC.MODIF."].map(key => ({ key, group: "Documento modificado" })),
  ...["FEC.DETRAC.", "NUM.DETRAC.", "MARC.COMP.RETENC.", "CLASIF.BIENES.SERV."].map(key => ({ key, group: "Detracción y retención" })),
  ...["ID.CONTR.", "ERR.T.C.", "ERR.PROV.N.H", "ERR.PROV.EX.", "ERROR.DNI", "COMP.M.P", "ESTADO", "CAMP.LIB."].map(key => ({ key, group: "Otros" })),
  ...["RESPONSABLE LOCAL", "MEDIO LOCAL", "ESTADO LOCAL", "NOTA LOCAL"].map(key => ({ key, group: "Datos locales" })),
];
const isoToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function sortMovementsChronologically<T extends { id: number; date: string }>(movements: T[]) {
  const days = new Map(movements.map(movement => [movement.id, limaBusinessDate(movement.date)]));
  return [...movements].sort((left, right) => (days.get(left.id) || "").localeCompare(days.get(right.id) || "") || left.id - right.id);
}
const displayDate = (raw: string) => {
  if (!raw || raw === "—") return "—";
  const value = new Date(raw.length === 10 ? `${raw}T12:00:00-05:00` : raw);
  return Number.isNaN(value.getTime()) ? raw : new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeZone: "America/Lima" }).format(value);
};
const stringify = (value: JsonValue | undefined) => value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
function workshopAppointmentOrderHref(appointment: ModuleRecord, activeBranchId: string) {
  const branchId = stringify(appointment.data.branchId) || activeBranchId;
  const warehouseId = stringify(appointment.data.workshopWarehouseId);
  return `/sys/taller?workshopId=${Number(appointment.data.workshopOrderId || 0)}&branchId=${encodeURIComponent(branchId)}${warehouseId ? `&warehouseId=${encodeURIComponent(warehouseId)}` : ""}`;
}
const reportMoney = (value: number, currency: string) => new Intl.NumberFormat("es-PE", { style: "currency", currency: currency === "USD" ? "USD" : "PEN" }).format(value);
function savedGuideLines(item: ModuleRecord): GuideLineDraft[] {
  if (!Array.isArray(item.data.items)) return [];
  return item.data.items.flatMap(value => {
    if (value === null || Array.isArray(value) || typeof value !== "object") return [];
    return [{ productId: typeof value.productId === "number" ? String(value.productId) : "", quantity: typeof value.quantity === "number" ? String(value.quantity) : "1" }];
  });
}

function exportCsv(filename: string, rows: ReportRow[]) {
  if (!rows.length) return;
  const keys = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const csv = "\uFEFF" + [keys, ...rows.map(row => keys.map(key => row[key] ?? ""))].map(row => row.map(value => {
    let cell = String(value);
    if (/^[\s]*[=+@-]/.test(cell)) cell = `'${cell}`;
    return `"${cell.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
}

function includeInventoryBalances(state: AppState, rows: ReportRow[], from: string, to: string): ReportRow[] {
  const periodEnd = to || isoToday();
  const duringPeriod = new Set(state.movements.filter(movement => {
    const day = limaBusinessDate(movement.date);
    return (!from || day >= from) && day <= periodEnd;
  }).map(movement => movement.productId));
  const anyMovement = new Set(state.movements.map(movement => movement.productId));
  const latestAtEnd = new Map<number, AppState["movements"][number]>();
  for (const movement of sortMovementsChronologically(state.movements)) {
    if (limaBusinessDate(movement.date) <= periodEnd) latestAtEnd.set(movement.productId, movement);
  }
  const branchName = state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal";
  const warehouseName = state.warehouses.find(warehouse => warehouse.id === state.activeWarehouseId)?.name || "Almacén principal";
  const withoutMovement = state.products.flatMap(product => {
    if (!product.active || product.system || product.exchangeProduct || duringPeriod.has(product.id)) return [];
    const last = latestAtEnd.get(product.id);
    const balance = last ? last.balance : !anyMovement.has(product.id) && periodEnd >= isoToday() ? product.stock : 0;
    if (balance <= 0.0005) return [];
    return [{
      "N° Movimiento": "—", Fecha: periodEnd, Sucursal: branchName, Almacén: warehouseName,
      Código: product.code, Producto: product.name, Movimiento: "Saldo sin movimiento",
      "Entrada (unid.)": 0, "Salida (unid.)": 0, "Saldo después": balance,
      Lote: "—", Motivo: "Saldo al cierre del período", "Costo unitario": "No guardado",
      "Valor entrada": 0, "Valor salida": 0, "Saldo valorizado": "No guardado",
    }];
  });
  return [...rows, ...withoutMovement].sort((a, b) => String(b.Fecha).localeCompare(String(a.Fecha)) || (Number(b["N° Movimiento"]) || 0) - (Number(a["N° Movimiento"]) || 0));
}

async function exportXlsx(filename: string, rows: ReportRow[], sheetName: string) {
  if (!rows.length) return;
  const XLSX = await import("xlsx"), workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), sheetName.slice(0, 31));
  XLSX.writeFile(workbook, filename);
}

async function exportBookWorkbook(filename: string, rows: ReportRow[], columns: BookColumn[], sheetName: string, scope: string[]) {
  if (!rows.length) return;
  const XLSX = await import("xlsx"), workbook = XLSX.utils.book_new();
  const groups = columns.map(column => column.group);
  const sheet = XLSX.utils.aoa_to_sheet([groups, columns.map(column => column.key), ...rows.map(row => columns.map(column => row[column.key] ?? "—"))]);
  const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];
  for (let start = 0; start < groups.length;) {
    let end = start;
    while (end + 1 < groups.length && groups[end + 1] === groups[start]) end += 1;
    if (end > start) merges.push({ s: { r: 0, c: start }, e: { r: 0, c: end } });
    start = end + 1;
  }
  sheet["!merges"] = merges;
  sheet["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 1, c: 0 }, e: { r: rows.length + 1, c: columns.length - 1 } }) };
  sheet["!cols"] = columns.map(column => ({ wch: Math.min(28, Math.max(12, column.key.length + 2)) }));
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName.slice(0, 31));
  const readme = XLSX.utils.aoa_to_sheet([
    ["Alcance del archivo", "Detalle"],
    ["Libro", sheetName],
    ["Generado", new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" }).format(new Date())],
    ["Filtros", scope.join(" · ") || "Todos"],
    ["Origen", "Datos guardados en esta instalación local"],
    ["Uso", "Hoja de trabajo; no equivale a una presentación fiscal oficial."],
    ["SUNAT", "No consulta ni envía datos; no genera PLE, propuesta SIRE, ticket ni CDR."],
    ["Campos ausentes", "«No guardado» indica que el dato no consta en la base local."],
    ["Moneda", "Revisa MONEDA y T.C.; no sumes directamente PEN y USD."],
  ]);
  readme["!cols"] = [{ wch: 24 }, { wch: 100 }];
  XLSX.utils.book_append_sheet(workbook, readme, "Alcance local");
  XLSX.writeFile(workbook, filename);
}

async function exportPermanentInventoryWorkbook(filename: string, rows: ReportRow[], format: InventoryReportFormat) {
  if (!rows.length) return;
  const XLSX = await import("xlsx"), workbook = XLSX.utils.book_new();
  const sheets: [string, string[]][] = format === "12.1" ? [["12.1 Unidades (local)", inventoryQuantityFields]]
    : format === "13.1" ? [["13.1 Valorizado (local)", inventoryValueFields]]
      : [["12.1 Unidades (local)", inventoryQuantityFields], ["13.1 Valorizado (local)", inventoryValueFields]];
  for (const [name, fields] of sheets) {
    const sheet = XLSX.utils.aoa_to_sheet([fields, ...rows.map(row => fields.map(field => row[field] ?? ""))]);
    XLSX.utils.book_append_sheet(workbook, sheet, name.slice(0, 31));
  }
  XLSX.writeFile(workbook, filename);
}

type RankFilters = { seller: string; branch: string; documentType: string; status: string; client: string; search: string; limit: number };
const rankModuleKeys = ["top-clients", "top-sellers", "top-products", "consolidated-products"];
const operationalReportKeys = new Set(["restaurant-report", "hotel-report", "workshop-report"]);
const branchFilterReportKeys = new Set(["yape-received", "exchange-report", "permanent-inventory", "guide-list"]);
const warehouseScopedReportKeys = new Set(["sales-detail", "purchases-detail", ...rankModuleKeys, "sales-book", "purchases-book", "sire-sales", "sire-purchases", "exchange-report", "permanent-inventory", "guide-list", "restaurant-report", "workshop-report"]);
const consolidatedReportKeys = new Set(["yape-received", "sales-detail", "purchases-detail", ...rankModuleKeys, "sales-book", "purchases-book", "sire-sales", "sire-purchases", "exchange-report", "permanent-inventory", "guide-list", ...operationalReportKeys]);
const appointmentTransitions: Record<string, string[]> = { scheduled: ["scheduled", "confirmed", "arrived", "cancelled", "no-show"], confirmed: ["confirmed", "arrived", "cancelled", "no-show"], arrived: ["arrived", "cancelled"] };

type WorkshopPayment = { date: string; amount: number; method: string; reference: string };
type WorkshopOrder = { id: number; number: string; client: string; technician: string; branchId: string; warehouseId: string; receivedAt: string; deliveredAt: string; promisedAt: string; status: string; labor: number; parts: number; icbper: number; total: number; paid: number; warrantyUntil: string; warrantyClaim: boolean; warrantyOrigin: string; warrantyResolution: string; warrantyResolutionNote: string; warrantyResolvedAt: string; warrantyResolvedBy: string; warrantyCoverages: { description: string; until: string }[]; payments: WorkshopPayment[] };
const dateInRange = (date: string, from: string, to: string) => Boolean(date) && (!from || date >= from) && (!to || date <= to);
function jsonObject(value: JsonValue | undefined): Record<string, JsonValue> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function workshopOrders(records: ModuleRecord[]): WorkshopOrder[] {
  return records.filter(record => record.module === "workshop" && !["archived", "cancelled"].includes(record.status)).map(record => {
    const data = record.data, rawPayments = Array.isArray(data.payments) ? data.payments : [];
    const payments = rawPayments.flatMap(value => {
      const payment = jsonObject(value), date = typeof payment.date === "string" ? limaBusinessDate(payment.date) : "";
      const amount = typeof payment.amount === "number" ? payment.amount : 0;
      return date && amount > 0 ? [{ date, amount, method: typeof payment.method === "string" ? payment.method : "Efectivo", reference: typeof payment.reference === "string" ? payment.reference : "" }] : [];
    });
    const warrantyCoverages = Array.isArray(data.warrantyLines) ? data.warrantyLines.flatMap(value => {
      const line = jsonObject(value);
      return typeof line.description === "string" && typeof line.warrantyUntil === "string"
        ? [{ description: line.description, until: line.warrantyUntil.slice(0, 10) }]
        : [];
    }) : [];
    const receivedAt = limaBusinessDate(record.createdAt), deliveredAt = typeof data.deliveredAt === "string" ? data.deliveredAt.slice(0, 10) : "";
    return {
      id: record.id, number: typeof data.number === "string" ? data.number : `OS-${String(record.id).padStart(6, "0")}`,
      client: typeof data.clientName === "string" ? data.clientName : "Cliente sin nombre",
      technician: typeof data.technician === "string" && data.technician.trim() ? data.technician : "Sin técnico asignado",
      branchId: typeof data.branchId === "string" ? data.branchId : "main",
      warehouseId: typeof data.warehouseId === "string" ? data.warehouseId : "",
      receivedAt, deliveredAt, promisedAt: typeof data.promisedAt === "string" ? data.promisedAt.slice(0, 10) : "",
      status: record.status, labor: Number(data.laborCost || 0), parts: Number(data.partsCost || 0) + Number(data.inventoryPartsTotal || 0), icbper: Number(data.inventoryPartsIcbperTotal || 0),
      total: Number(data.total || 0), paid: Number(data.paid || 0), warrantyUntil: typeof data.warrantyUntil === "string" ? data.warrantyUntil.slice(0, 10) : "",
      warrantyClaim: Number(data.warrantyClaimFor || 0) > 0, warrantyOrigin: typeof data.warrantyClaimServiceName === "string" ? data.warrantyClaimServiceName : "",
      warrantyResolution: data.warrantyClaimResolution === "accepted" ? "Aceptada" : data.warrantyClaimResolution === "rejected" ? "Rechazada" : "Pendiente",
      warrantyResolutionNote: typeof data.warrantyClaimResolutionNote === "string" ? data.warrantyClaimResolutionNote : "",
      warrantyResolvedAt: typeof data.warrantyClaimResolvedAt === "string" ? data.warrantyClaimResolvedAt : "",
      warrantyResolvedBy: typeof data.warrantyClaimResolvedBy === "string" ? data.warrantyClaimResolvedBy : "",
      warrantyCoverages, payments,
    };
  });
}
function shiftDay(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`); value.setUTCDate(value.getUTCDate() + days); return value.toISOString().slice(0, 10);
}
function previousMonthRange(date: string) {
  const start = new Date(`${date.slice(0, 7)}-01T12:00:00Z`); start.setUTCMonth(start.getUTCMonth() - 1);
  const from = start.toISOString().slice(0, 10); start.setUTCMonth(start.getUTCMonth() + 1); start.setUTCDate(0);
  return [from, start.toISOString().slice(0, 10)] as const;
}
function reportScopeName(state: AppState, branchId: string, warehouseId: string) {
  if (warehouseId !== "all") {
    const warehouse = state.warehouses.find(item => item.id === warehouseId);
    const branch = state.branches.find(item => item.id === warehouse?.branchId);
    return `${branch?.name || "Sucursal"} · ${warehouse?.name || "Almacén"}`;
  }
  if (branchId === "all") return "Todas las sucursales";
  const branch = state.branches.find(item => item.id === branchId);
  return branch?.name || "Sucursal";
}
function reportOperationalScopeName(state: AppState, branchId: string, warehouseId: string) {
  const scope = reportScopeName(state, branchId, warehouseId);
  if (warehouseId !== "all") return scope;
  return `${scope} · todos los almacenes`;
}
function WorkshopReport({ state, branchScope, warehouseScope }: { state: AppState; branchScope: string; warehouseScope: string }) {
  const today = isoToday();
  const [from, setFrom] = useState(() => `${isoToday().slice(0, 7)}-01`), [to, setTo] = useState(today);
  const [tab, setTab] = useState("general"), [query, setQuery] = useState(""), [technician, setTechnician] = useState(""), [status, setStatus] = useState("");
  const orders = useMemo(() => workshopOrders(state.records), [state.records]);
  const branchName = (branchId: string) => state.branches.find(branch => branch.id === branchId)?.name || "Sucursal";
  const warehouseName = (warehouseId: string) => state.warehouses.find(warehouse => warehouse.id === warehouseId)?.name || "—";
  const technicianOptions = [...new Map(orders.map(order => {
    const value = branchScope === "all" ? `${order.branchId}:${order.technician}` : order.technician;
    const label = branchScope === "all" ? `${branchName(order.branchId)} [${order.branchId}] · ${order.technician}` : order.technician;
    return [value, { value, label }] as const;
  })).values()].sort((a, b) => a.label.localeCompare(b.label, "es"));
  const technicianValue = (order: WorkshopOrder) => branchScope === "all" ? `${order.branchId}:${order.technician}` : order.technician;
  const visible = orders.filter(order => {
    const matchesText = `${order.number} ${order.client} ${order.technician} ${branchName(order.branchId)} ${order.id} ${order.warrantyOrigin} ${order.warrantyResolution} ${order.warrantyResolutionNote}`.toLocaleLowerCase().includes(query.toLocaleLowerCase());
    const matchesPeriod = dateInRange(order.receivedAt, from, to) || dateInRange(order.deliveredAt, from, to);
    return matchesText && matchesPeriod && (!technician || technicianValue(order) === technician) && (!status || order.status === status);
  }).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt) || b.id - a.id);
  const received = visible.filter(order => dateInRange(order.receivedAt, from, to));
  const delivered = visible.filter(order => dateInRange(order.deliveredAt, from, to));
  const billedDelivered = delivered.filter(order => !order.warrantyClaim);
  const deliveredWithDuration = delivered.filter(order => order.deliveredAt && order.receivedAt);
  const averageDays = deliveredWithDuration.length ? deliveredWithDuration.reduce((sum, order) => sum + Math.max(0, (Date.parse(`${order.deliveredAt}T12:00:00Z`) - Date.parse(`${order.receivedAt}T12:00:00Z`)) / 86_400_000), 0) / deliveredWithDuration.length : 0;
  const averageTicket = billedDelivered.length ? billedDelivered.reduce((sum, order) => sum + order.total, 0) / billedDelivered.length : 0;
  const coveredAtEnd = orders.filter(order => Boolean(to && order.deliveredAt && order.deliveredAt <= to && (order.warrantyCoverages.length
    ? order.warrantyCoverages.some(coverage => coverage.until >= to)
    : Boolean(order.warrantyUntil && order.warrantyUntil >= to)) && (!technician || technicianValue(order) === technician))).length;
  const paymentRows = visible.flatMap(order => order.payments.filter(payment => dateInRange(payment.date, from, to)).map(payment => ({ ...payment, number: order.number, client: order.client, technician: order.technician })));
  const collected = paymentRows.reduce((sum, payment) => sum + payment.amount, 0);
  const statusCounts = received.reduce<Record<string, number>>((counts, order) => { counts[order.status] = (counts[order.status] || 0) + 1; return counts; }, {});
  const clientCounts = new Map<string, { orders: number; total: number }>();
  for (const order of received) { const value = clientCounts.get(order.client) || { orders: 0, total: 0 }; value.orders += 1; value.total += order.total; clientCounts.set(order.client, value); }
  const daily = new Map<string, number>();
  for (const payment of paymentRows) daily.set(payment.date, (daily.get(payment.date) || 0) + payment.amount);
  const dates: string[] = [];
  if (from && to && from <= to) { const length = Math.min(366, Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1); for (let i = 0; i < length; i++) dates.push(shiftDay(from, i)); }
  const maxDaily = Math.max(...dates.map(date => daily.get(date) || 0), 1);
  const techniciansSummary = new Map<string, { received: number; delivered: number; billed: number; collected: number }>();
  for (const order of visible) {
    const technicianLabel = branchScope === "all" ? `${branchName(order.branchId)} [${order.branchId}] · ${order.technician}` : order.technician;
    const value = techniciansSummary.get(technicianLabel) || { received: 0, delivered: 0, billed: 0, collected: 0 };
    if (dateInRange(order.receivedAt, from, to)) value.received += 1;
    if (dateInRange(order.deliveredAt, from, to)) { value.delivered += 1; value.billed += order.total; }
    value.collected += order.payments.filter(payment => dateInRange(payment.date, from, to)).reduce((sum, payment) => sum + payment.amount, 0);
    techniciansSummary.set(technicianLabel, value);
  }
  const reportRows: ReportRow[] = visible.map(order => ({
    Sucursal: branchName(order.branchId), Almacén: warehouseName(order.warehouseId), Orden: order.number, Tipo: order.warrantyClaim ? `Revisión de garantía · ${order.warrantyOrigin}` : "Servicio", Cliente: order.client, Técnico: order.technician, Recibida: order.receivedAt,
    Entregada: order.deliveredAt || "—", Estado: statusLabels[order.status] || order.status,
    "Mano de obra S/": order.labor, "Repuestos S/": order.parts, "ICBPER S/": order.icbper, "Presupuesto S/": order.total,
    "Pagado S/": order.paid, "Saldo S/": Math.max(0, order.total - order.paid), "Garantía hasta": order.warrantyUntil || "—",
    "Cobertura por servicio": order.warrantyCoverages.map(coverage => `${coverage.description}: ${coverage.until || "sin fecha"}`).join("; ") || "—",
    "Resolución de garantía": order.warrantyClaim ? order.warrantyResolution : "—",
    "Resuelto el": order.warrantyResolvedAt || "—", "Resuelto por": order.warrantyResolvedBy || "—",
    "Fundamento de resolución": order.warrantyResolutionNote || "—",
  }));
  const exportRows: ReportRow[] = tab === "technicians"
    ? [...techniciansSummary].map(([name, value]) => ({ Técnico: name, Recibidas: value.received, Entregadas: value.delivered, "Presupuesto entregado S/": value.billed, "Cobrado en el periodo S/": value.collected }))
    : tab === "budgets" ? received.map(order => ({ Sucursal: branchName(order.branchId), Almacén: warehouseName(order.warehouseId), Orden: order.number, Cliente: order.client, Técnico: order.technician, Estado: statusLabels[order.status] || order.status, Recibida: order.receivedAt, "Mano de obra S/": order.labor, "Repuestos S/": order.parts, "ICBPER S/": order.icbper, "Presupuesto S/": order.total, "Pagado S/": order.paid, "Saldo S/": Math.max(0, order.total - order.paid) })) : reportRows;
  async function downloadReport() {
    const XLSX = await import("xlsx"), workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(exportRows), tab === "technicians" ? "Por técnico" : tab === "budgets" ? "Presupuestos" : "Órdenes");
    XLSX.writeFile(workbook, `taller-reporte-${isoToday()}.xlsx`);
  }
  const preset = (label: string) => {
    const end = isoToday();
    if (label === "Hoy") { setFrom(end); setTo(end); }
    else if (label === "7 días") { setFrom(shiftDay(end, -6)); setTo(end); }
    else if (label === "Este mes") { setFrom(`${end.slice(0, 7)}-01`); setTo(end); }
    else if (label === "Mes pasado") { const [start, close] = previousMonthRange(end); setFrom(start); setTo(close); }
  };
  const metrics = [
    ["Cobrado en el periodo", money(collected), "Solo abonos con fecha en el rango"],
    ["Órdenes entregadas", String(delivered.length), "Por fecha de entrega"],
    ["Órdenes recibidas", String(received.length), "Por fecha de recepción"],
    ["Tiempo promedio de entrega", `${averageDays.toFixed(1)} días`, "Desde recepción hasta entrega"],
    ["Ticket promedio", money(averageTicket), "Órdenes de servicio entregadas; excluye revisiones de garantía"],
    ["Órdenes con garantía activa", String(coveredAtEnd), `Cobertura vigente al ${displayDate(to)}`],
    ["Revisiones de garantía pendientes", String(visible.filter(order => order.warrantyClaim && order.warrantyResolution === "Pendiente").length), "Sin decisión registrada"],
  ];
  return <div className="workshop-report">
    <div className="workshop-period panel" aria-label="Periodo del reporte">
      <div className="workshop-presets" role="group" aria-label="Elegir el periodo">{["Hoy", "7 días", "Este mes", "Mes pasado"].map(label => <button type="button" key={label} className="btn small" onClick={() => preset(label)}>{label}</button>)}</div>
      <label>Desde<input aria-label="Fecha desde" type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)}/></label>
      <label>Hasta<input aria-label="Fecha hasta" type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)}/></label>
      <span>{displayDate(from)} – {displayDate(to)}</span>
    </div>
    <nav className="module-report-tabs" role="tablist" aria-label="Vistas del reporte del taller">{[["general", "General"], ["technicians", "Por técnico"], ["budgets", "Presupuestos"]].map(([key, label]) => <button type="button" role="tab" aria-selected={tab === key} className={tab === key ? "selected" : ""} key={key} onClick={() => setTab(key)}>{label}</button>)}</nav>
    <div className="panel workshop-filters">
      <label>Buscar<input aria-label="Buscar órdenes" placeholder="Orden, cliente o técnico…" value={query} onChange={event => setQuery(event.target.value)}/></label>
      <label>Técnico<select aria-label="Filtrar por técnico" value={technician} onChange={event => setTechnician(event.target.value)}><option value="">Todos</option>{technicianOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      <label>Estado<select aria-label="Filtrar por estado" value={status} onChange={event => setStatus(event.target.value)}><option value="">Todos</option>{[...new Set(orders.map(order => order.status))].sort().map(value => <option key={value} value={value}>{statusLabels[value] || value}</option>)}</select></label>
      <button className="btn" type="button" onClick={() => void downloadReport()} disabled={!exportRows.length}><FileSpreadsheet size={16}/> Descargar Excel</button>
      <span>{visible.length} órdenes · {reportOperationalScopeName(state, branchScope, warehouseScope)}</span>
    </div>
    {tab === "general" && <>
      <section className="workshop-metrics" aria-label="Cifras clave">{metrics.map(([label, value, hint]) => <article className="panel" key={label}><small>{label}</small><strong>{value}</strong><span>{hint}</span></article>)}</section>
      <section className="workshop-report-grid">
        <article className="panel workshop-chart"><h2>Cobrado por día</h2><div className="workshop-bars">{paymentRows.length ? dates.map(date => <div className="workshop-bar-column" key={date} title={`${displayDate(date)} · ${money(daily.get(date) || 0)}`}><div><i style={{ height: `${Math.max(2, (daily.get(date) || 0) / maxDaily * 100)}%` }}/></div><small>{date.slice(8, 10)}</small></div>) : <p>{dates.length ? "No hay abonos en este periodo." : "Selecciona un rango de fechas válido."}</p>}</div></article>
        <article className="panel workshop-chart"><h2>Mano de obra frente a repuestos</h2><div className="workshop-costs"><div><span>Mano de obra</span><strong>{money(billedDelivered.reduce((sum, order) => sum + order.labor, 0))}</strong><i style={{ width: `${billedDelivered.reduce((sum, order) => sum + order.labor, 0) + billedDelivered.reduce((sum, order) => sum + order.parts, 0) ? billedDelivered.reduce((sum, order) => sum + order.labor, 0) / Math.max(1, billedDelivered.reduce((sum, order) => sum + order.labor + order.parts, 0)) * 100 : 0}%` }}/></div><div><span>Repuestos</span><strong>{money(billedDelivered.reduce((sum, order) => sum + order.parts, 0))}</strong><i className="parts" style={{ width: `${billedDelivered.reduce((sum, order) => sum + order.labor + order.parts, 0) ? billedDelivered.reduce((sum, order) => sum + order.parts, 0) / billedDelivered.reduce((sum, order) => sum + order.labor + order.parts, 0) * 100 : 0}%` }}/></div></div><p className="workshop-report-note">Repuestos incluye cargos manuales y productos del inventario.</p></article>
        <article className="panel workshop-chart"><h2>Dónde están las órdenes recibidas</h2><div className="workshop-breakdown">{Object.entries(statusCounts).sort((a, b) => b[1] - a[1]).map(([key, count]) => <div key={key}><span>{statusLabels[key] || key}</span><strong>{count}</strong><i style={{ width: `${received.length ? count / received.length * 100 : 0}%` }}/></div>)}{!received.length && <p>No hay órdenes recibidas en este periodo.</p>}</div></article>
        <article className="panel workshop-chart"><h2>Clientes con más trabajo</h2><div className="workshop-clients">{[...clientCounts].sort((a, b) => b[1].orders - a[1].orders || b[1].total - a[1].total).slice(0, 5).map(([name, value]) => <div key={name}><span><strong>{name}</strong><small>{value.orders} órdenes</small></span><b>{money(value.total)}</b></div>)}{!clientCounts.size && <p>No hay clientes en este periodo.</p>}</div></article>
      </section>
      <section className="panel workshop-orders"><header><h2>Órdenes del periodo</h2><span>{visible.length} registros</span></header><ReportTable rows={reportRows} empty="No hay órdenes para el periodo y filtros seleccionados."/></section>
    </>}
    {tab === "technicians" && <section className="panel workshop-orders"><header><h2>Actividad por técnico</h2><span>La asignación actual de cada orden</span></header><ReportTable rows={[...techniciansSummary].map(([name, value]) => ({ Técnico: name, Recibidas: value.received, Entregadas: value.delivered, "Presupuesto entregado S/": value.billed, "Cobrado en el periodo S/": value.collected })).sort((a, b) => Number(b.Entregadas) - Number(a.Entregadas))} empty="Sin órdenes asignadas en el periodo."/></section>}
    {tab === "budgets" && <section className="panel workshop-orders"><header><h2>Presupuestos de órdenes recibidas</h2><span>{money(received.reduce((sum, order) => sum + order.total, 0))} acumulado</span></header><ReportTable rows={received.map(order => ({ Orden: order.number, Cliente: order.client, Técnico: order.technician, Estado: statusLabels[order.status] || order.status, Recibida: order.receivedAt, "Mano de obra S/": order.labor, "Repuestos S/": order.parts, "Presupuesto S/": order.total, "Pagado S/": order.paid, "Saldo S/": Math.max(0, order.total - order.paid) }))} empty="No hay presupuestos recibidos para el periodo."/></section>}
    <p className="module-footnote">Reporte local · {reportOperationalScopeName(state, branchScope, warehouseScope)}. No existe historial de cambios de técnico ni registro de reclamos de garantía; la cifra de garantía indica órdenes cubiertas al cierre del periodo.</p>
  </div>;
}

type HotelStayReport = { record: ModuleRecord; room: ModuleRecord | undefined; checkIn: string; checkOut: string; guest: string; documentType: string; document: string; nationality: string; total: number; paid: number; roomType: string };
function nightsInRange(checkIn: string, checkOut: string, from: string, to: string) {
  if (!checkIn || !checkOut || !from || !to || from > to) return 0;
  const start = checkIn > from ? checkIn : from, end = checkOut < shiftDay(to, 1) ? checkOut : shiftDay(to, 1);
  return Math.max(0, Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86_400_000));
}
function HotelReport({ state, branchScope }: { state: AppState; branchScope: string }) {
  const today = isoToday();
  const [from, setFrom] = useState(() => `${isoToday().slice(0, 7)}-01`), [to, setTo] = useState(today);
  const [tab, setTab] = useState("summary"), [query, setQuery] = useState(""), [roomSort, setRoomSort] = useState("name"), [ascending, setAscending] = useState(true);
  const branchName = (branchId: string) => state.branches.find(branch => branch.id === branchId)?.name || "Sucursal";
  const recordBranchName = (record: ModuleRecord) => branchName(typeof record.data.branchId === "string" ? record.data.branchId : "main");
  const rooms = state.records.filter(record => record.module === "rooms" && record.status !== "archived");
  const stays: HotelStayReport[] = state.records.filter(record => record.module === "bookings" && record.status !== "cancelled" && record.status !== "archived").map(record => {
    const room = rooms.find(item => item.id === Number(record.data.roomId));
    return {
      record, room, checkIn: typeof record.data.checkIn === "string" ? record.data.checkIn.slice(0, 10) : "",
      checkOut: typeof record.data.checkOut === "string" ? record.data.checkOut.slice(0, 10) : "",
      guest: typeof record.data.clientName === "string" ? record.data.clientName : "Huésped sin nombre",
      documentType: typeof record.data.documentType === "string" ? record.data.documentType : "Documento",
      document: typeof record.data.document === "string" ? record.data.document : "",
      nationality: typeof record.data.nationality === "string" ? record.data.nationality : "",
      total: Number(record.data.total || 0), paid: Number(record.data.paid || 0),
      roomType: room && typeof room.data.type === "string" ? room.data.type : "Tipo sin registrar",
    };
  });
  const cancelledWithPayments = state.records.filter(record => record.module === "bookings" && record.status === "cancelled" && Number(record.data.paid || 0) > 0 && !Number(record.data.cancelledSaleId || 0)).map(record => {
    const cancelledAt = typeof record.data.cancelledAt === "string" ? record.data.cancelledAt : typeof record.data.noShowAt === "string" ? record.data.noShowAt : record.updatedAt;
    const cancellationDate = limaBusinessDate(cancelledAt);
    const treatment = typeof record.data.noShowReason === "string" && record.data.noShowReason
      ? "No presentado · adelanto conservado según regla local"
      : record.data.advanceCancellationHandling === "retained-pending-policy"
        ? "Cancelación manual · tratamiento del pago por confirmar"
        : "Cancelación histórica · sin tratamiento guardado";
    const room = rooms.find(item => item.id === Number(record.data.roomId));
    return {
      record, cancellationDate, cancelledAt,
      guest: typeof record.data.clientName === "string" ? record.data.clientName : "Huésped sin nombre",
      roomName: room && typeof room.data.name === "string" ? room.data.name : "Habitación sin asignar",
      paid: Number(record.data.paid || 0), treatment,
      reason: typeof record.data.cancellationReason === "string" ? record.data.cancellationReason : typeof record.data.noShowReason === "string" ? record.data.noShowReason : "Sin motivo guardado",
    };
  });
  const periodCancelledWithPayments = cancelledWithPayments.filter(item => dateInRange(item.cancellationDate, from, to));
  const visibleCancelledWithPayments = periodCancelledWithPayments.filter(item => `${item.guest} ${item.roomName} ${item.reason} ${item.record.id}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const periodStays = stays.filter(stay => stay.checkIn && stay.checkOut && stay.checkIn <= to && stay.checkOut > from);
  const visibleStays = periodStays.filter(stay => `${stay.guest} ${stay.document} ${stay.room?.data.name || ""} ${stay.roomType}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const rangeDays = from && to && from <= to ? Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1 : 0;
  const chartDays = Math.min(366, rangeDays), chartStart = rangeDays > chartDays ? shiftDay(to, -(chartDays - 1)) : from;
  const dates = Array.from({ length: chartDays }, (_, index) => shiftDay(chartStart, index));
  const bookedNights = periodStays.reduce((sum, stay) => sum + nightsInRange(stay.checkIn, stay.checkOut, from, to), 0);
  const occupancy = rooms.length && rangeDays ? bookedNights / (rooms.length * rangeDays) * 100 : 0;
  const nightsByDate = new Map(dates.map(date => [date, periodStays.filter(stay => stay.checkIn <= date && stay.checkOut > date).length]));
  const maxOccupied = Math.max(...nightsByDate.values(), 1);
  const checkIns = periodStays.filter(stay => dateInRange(stay.checkIn, from, to));
  const guests = new Set(checkIns.map(stay => stay.document || stay.guest.toLocaleLowerCase()));
  const paymentEvents = periodStays.flatMap(stay => (Array.isArray(stay.record.data.payments) ? stay.record.data.payments : []).flatMap(value => {
    const payment = jsonObject(value), date = typeof payment.date === "string" ? limaBusinessDate(payment.date) : "";
    const amount = typeof payment.amount === "number" ? payment.amount : 0;
    return dateInRange(date, from, to) && amount > 0 ? [{ date, amount }] : [];
  }));
  const collected = paymentEvents.reduce((sum, payment) => sum + payment.amount, 0);
  const receiptsByType = new Map<string, number>();
  for (const stay of stays.filter(item => dateInRange(typeof item.record.data.receiptIssuedAt === "string" ? limaBusinessDate(item.record.data.receiptIssuedAt) : "", from, to))) {
    const saleId = Number(stay.record.data.documentSaleId || 0), sale = state.sales.find(item => item.id === saleId);
    receiptsByType.set(stay.roomType, (receiptsByType.get(stay.roomType) || 0) + (sale ? saleAmount(sale) : stay.total));
  }
  const receiptTotal = [...receiptsByType.values()].reduce((sum, amount) => sum + amount, 0);
  const maxReceipts = Math.max(...receiptsByType.values(), 1);
  const roomRows = rooms.map(room => {
    const roomStays = periodStays.filter(stay => stay.room?.id === room.id);
    const nights = roomStays.reduce((sum, stay) => sum + nightsInRange(stay.checkIn, stay.checkOut, from, to), 0);
    return { Sucursal: typeof room.data.branchId === "string" ? branchName(room.data.branchId) : "Sucursal principal", Habitación: stringify(room.data.name) || `#${room.id}`, Tipo: stringify(room.data.type) || "—", Piso: stringify(room.data.floor) || "—", Noches: nights, "Ocupación %": rangeDays ? Math.round(nights / rangeDays * 1000) / 10 : 0 };
  }).sort((a, b) => {
    const av = roomSort === "nights" ? a.Noches : roomSort === "occupancy" ? a["Ocupación %"] : String(roomSort === "type" ? a.Tipo : a.Habitación).toLocaleLowerCase();
    const bv = roomSort === "nights" ? b.Noches : roomSort === "occupancy" ? b["Ocupación %"] : String(roomSort === "type" ? b.Tipo : b.Habitación).toLocaleLowerCase();
    return (typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv), "es")) * (ascending ? 1 : -1);
  });
  const customFields = state.settings.clientCustomFields || [];
  const stayRows: ReportRow[] = visibleStays.map(stay => {
    const custom = stay.record.data.guestCustomValues && typeof stay.record.data.guestCustomValues === "object" && !Array.isArray(stay.record.data.guestCustomValues)
      ? stay.record.data.guestCustomValues as Record<string, JsonValue>
      : state.clients.find(client => client.id === Number(stay.record.data.clientId || 0))?.customValues || {};
    const row: ReportRow = {
      Sucursal: recordBranchName(stay.record), Huésped: stay.guest, "Tipo documento": stay.documentType, Documento: stay.document || "—", Nacionalidad: stay.nationality || "—",
      Habitación: stringify(stay.room?.data.name) || "—", "Tipo habitación": stay.roomType, Ingreso: stay.checkIn, Salida: stay.checkOut,
      Noches: nightsInRange(stay.checkIn, stay.checkOut, from, to), "Tarifa por noche S/": Number(stay.record.data.rate || 0),
      Total: stay.total, Pagado: stay.paid, Estado: statusLabels[stay.record.status] || stay.record.status,
    };
    for (const field of customFields) { const value = custom[field.id]; if (value !== undefined && value !== null && value !== "") row[field.name] = typeof value === "boolean" ? value ? "Sí" : "No" : typeof value === "object" ? JSON.stringify(value) : value; }
    return row;
  });
  const preset = (label: string) => {
    const end = isoToday();
    if (label === "Hoy") { setFrom(end); setTo(end); }
    else if (label === "7 días") { setFrom(shiftDay(end, -6)); setTo(end); }
    else if (label === "Este mes") { setFrom(`${end.slice(0, 7)}-01`); setTo(end); }
    else if (label === "Mes pasado") { const [start, close] = previousMonthRange(end); setFrom(start); setTo(close); }
  };
  const cancelledPaymentRows: ReportRow[] = visibleCancelledWithPayments.map(item => ({
    Sucursal: recordBranchName(item.record), "Fecha de cancelación / última actualización": displayDate(item.cancelledAt), Reserva: `#${item.record.id}`, Huésped: item.guest,
    Habitación: item.roomName, "Pagos asociados": item.paid, Tratamiento: item.treatment, Motivo: item.reason,
  }));
  const cancelledPaymentsTotal = periodCancelledWithPayments.reduce((sum, item) => sum + item.paid, 0);
  const hasExportRows = tab === "guests" ? Boolean(stayRows.length) : tab === "cancelled-payments" ? Boolean(cancelledPaymentRows.length) : Boolean(roomRows.length || stayRows.length || cancelledPaymentRows.length);
  async function downloadReport() {
    const XLSX = await import("xlsx"), workbook = XLSX.utils.book_new();
    if (tab === "guests") XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(stayRows), "Registro de huéspedes");
    else if (tab === "cancelled-payments") XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(cancelledPaymentRows), "Pagos en canceladas");
    else {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([...metrics.map(([indicador, valor, detalle]) => ({ Indicador: indicador, Valor: valor, Detalle: detalle })), { Indicador: "Alcance del reporte", Valor: branchScope === "all" ? "Todas las sucursales" : branchName(branchScope), Detalle: "Reservas y habitaciones se agrupan por sucursal." }]), "Resumen");
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(roomRows), "Habitaciones");
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(stayRows), "Estadías");
      if (cancelledPaymentRows.length) XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(cancelledPaymentRows), "Pagos en canceladas");
    }
    XLSX.writeFile(workbook, `hotel-reporte-${isoToday()}.xlsx`);
  }
  function setSort(key: string) { if (roomSort === key) setAscending(value => !value); else { setRoomSort(key); setAscending(true); } }
  const metrics = [
    ["Ocupación", `${occupancy.toFixed(1)}%`, `${bookedNights} de ${rooms.length * rangeDays} noches disponibles`],
    ["Noches vendidas", String(bookedNights), "Noches que coinciden con el período"],
    ["Ingresos cobrados", money(collected), "Abonos registrados en las fechas elegidas"],
    ["Promedio por noche", money(bookedNights ? collected / bookedNights : 0), "Cobros del período ÷ noches vendidas"],
    ["Estadías", String(checkIns.length), "Ingresos con fecha en el período"],
    ["Huéspedes", String(guests.size), "Identidad única por documento o nombre"],
    ["Pagos en estadías canceladas", money(cancelledPaymentsTotal), "Siguen asociados en Caja Chica; no se suman como ingreso"],
  ];
  return <div className="workshop-report hotel-report">
    <nav className="module-report-tabs" role="tablist" aria-label="Qué quieres ver">{[["summary", "Resumen del período"], ["guests", "Registro de huéspedes"], ["cancelled-payments", "Pagos en estadías canceladas"]].map(([key, label]) => <button type="button" role="tab" aria-selected={tab === key} className={tab === key ? "selected" : ""} key={key} onClick={() => setTab(key)}>{label}</button>)}</nav>
    <div className="workshop-period panel" role="group" aria-label="Período">
      <div className="workshop-presets">{["Hoy", "7 días", "Este mes", "Mes pasado"].map(label => <button type="button" key={label} className="btn small" onClick={() => preset(label)}>{label}</button>)}</div>
      <label>Desde<input aria-label="Fecha desde" type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)}/></label>
      <label>Hasta<input aria-label="Fecha hasta" type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)}/></label>
      <span>{displayDate(from)} – {displayDate(to)} · {branchScope === "all" ? "todas las sucursales" : branchName(branchScope)}</span>
    </div>
    <div className="panel workshop-filters"><label>Buscar huésped<input aria-label="Buscar huésped" placeholder="Nombre, documento o habitación…" value={query} onChange={event => setQuery(event.target.value)}/></label><button className="btn" type="button" onClick={() => void downloadReport()} disabled={!hasExportRows}><FileSpreadsheet size={16}/> Exportar a Excel</button><span>{tab === "cancelled-payments" ? `${visibleCancelledWithPayments.length} registros · ${branchScope === "all" ? "todas las sucursales" : branchName(branchScope)}` : `${visibleStays.length} estadías · ${branchScope === "all" ? "todas las sucursales" : branchName(branchScope)}`}</span></div>
    {tab === "summary" && <>
      <section className="workshop-metrics" aria-label="Resumen del período">{metrics.map(([label, value, hint]) => <article className="panel" key={label}><small>{label}</small><strong>{value}</strong><span>{hint}</span></article>)}</section>
      <section className="panel workshop-chart"><header className="workshop-report-header"><h2>Ocupación por noche</h2><small>Habitaciones ocupadas a medianoche{rangeDays > chartDays ? ` · últimos ${chartDays} días` : " de cada día"}</small></header><div className="workshop-bars">{dates.length ? dates.map(date => { const occupied = nightsByDate.get(date) || 0; return <div className="workshop-bar-column" key={date} title={`${displayDate(date)} · ${occupied} habitaciones`}><div><i style={{ height: `${Math.max(occupied ? 5 : 0, occupied / maxOccupied * 100)}%` }}/></div><small>{date.slice(8, 10)}</small></div>; }) : <p>Selecciona un rango de fechas válido.</p>}</div></section>
      <section className="panel workshop-chart"><header className="workshop-report-header"><h2>Ingresos por tipo de habitación</h2><small>Comprobantes emitidos en el período · {money(receiptTotal)}</small></header><div className="workshop-breakdown">{[...receiptsByType].sort((a, b) => b[1] - a[1]).map(([type, amount]) => <div key={type}><span>{type}</span><strong>{money(amount)}</strong><i style={{ width: `${amount / maxReceipts * 100}%` }}/></div>)}{!receiptsByType.size && <p>No se emitieron comprobantes de estadía en este periodo.</p>}</div></section>
      <section className="panel workshop-orders"><header><h2>Habitaciones</h2><span>Selecciona una columna para ordenar</span></header><div className="panel table-wrap module-table-wrap"><table className="data-table"><thead><tr>{[["name", "Habitación"], ["type", "Tipo"], ["floor", "Piso"], ["nights", "Noches"], ["occupancy", "Ocupación %"]].map(([key, label]) => <th key={key}><button type="button" className="hotel-sort" onClick={() => setSort(key)}>{label}{roomSort === key ? ascending ? " ↑" : " ↓" : ""}</button></th>)}</tr></thead><tbody>{roomRows.map((row, index) => <tr key={`${row.Habitación}-${index}`}><td>{row.Habitación}</td><td>{row.Tipo}</td><td>{row.Piso}</td><td>{row.Noches}</td><td>{row["Ocupación %"]}%</td></tr>)}{!roomRows.length && <tr><td colSpan={5} className="module-empty">No hay habitaciones registradas.</td></tr>}</tbody></table></div></section>
      <section className="panel workshop-orders"><header><h2>Estadías del período</h2><button className="btn small" type="button" onClick={() => void downloadReport()} disabled={!hasExportRows}><FileSpreadsheet size={15}/> Exportar a Excel</button></header><ReportTable rows={stayRows} empty="No hay estadías para el periodo seleccionado."/></section>
    </>}
    {tab === "guests" && <section className="panel workshop-orders"><header><h2>Registro de huéspedes</h2><span>Documento, nacionalidad, estadía y datos de huésped guardados localmente.</span></header><ReportTable rows={stayRows} empty="No hay huéspedes para el periodo seleccionado."/></section>}
    {tab === "cancelled-payments" && <section className="panel workshop-orders"><header><h2>Pagos asociados a estadías canceladas</h2><span>{money(cancelledPaymentsTotal)} en el período · requiere revisar el tratamiento de cada cancelación.</span></header><ReportTable rows={cancelledPaymentRows} empty="No hay pagos asociados a cancelaciones en el período."/></section>}
    <p className="module-footnote">Este reporte usa reservas y abonos locales del rango seleccionado. Los pagos en cancelaciones se muestran aparte y no se agregan a ingresos ni devoluciones; revisa su tratamiento. El archivo es una exportación de trabajo; verifica los campos y el formato que requiere MINCETUR antes de presentarlo.</p>
  </div>;
}

function RestaurantReport({ state, branchScope, warehouseScope }: { state: AppState; branchScope: string; warehouseScope: string }) {
  const today = isoToday();
  const [from, setFrom] = useState(() => shiftDay(isoToday(), -29)), [to, setTo] = useState(today), [tab, setTab] = useState("pulse"), [query, setQuery] = useState("");
  const branchName = (branchId: string) => state.branches.find(branch => branch.id === branchId)?.name || "Sucursal";
  const orders = state.records.filter(record => record.module === "orders" && !["archived", "cancelled"].includes(record.status)).map(record => {
    const saleId = Number(record.data.saleId || 0), sale = state.sales.find(item => item.id === saleId && item.status !== "cancelled");
    const items = sale?.items || [], itemText = items.map(item => item.name).join(" ");
    const searchable = `${record.id} ${record.data.clientName || ""} ${record.data.service || ""} ${itemText}`.toLocaleLowerCase();
    return { record, sale, items, searchable };
  });
  const matchingOrders = orders.filter(order => !query || order.searchable.includes(query.toLocaleLowerCase()));
  const receivedOrders = matchingOrders.filter(order => dateInRange(limaBusinessDate(order.record.createdAt), from, to));
  const paidOrders = matchingOrders.filter(order => order.sale && dateInRange(limaBusinessDate(order.sale.date), from, to));
  const totalCollected = paidOrders.reduce((sum, order) => sum + saleAmount(order.sale!), 0);
  const unitsSold = paidOrders.reduce((sum, order) => sum + order.items.reduce((subtotal, item) => subtotal + item.quantity, 0), 0);
  const productTotals = new Map<number, { name: string; category: string; units: number; revenue: number; orders: number }>();
  const categoryTotals = new Map<string, number>(), dailyTotals = new Map<string, number>();
  for (const order of paidOrders) {
    if (!order.sale) continue;
    const day = limaBusinessDate(order.sale.date); dailyTotals.set(day, (dailyTotals.get(day) || 0) + saleAmount(order.sale));
    const seenInOrder = new Set<number>();
    for (const item of order.items) {
      const product = state.products.find(entry => entry.id === item.productId), category = state.categories.find(entry => entry.id === product?.categoryId)?.name || "Sin categoría";
      const value = productTotals.get(item.productId) || { name: item.name, category, units: 0, revenue: 0, orders: 0 };
      value.units += item.quantity; value.revenue += item.total;
      if (!seenInOrder.has(item.productId)) { value.orders += 1; seenInOrder.add(item.productId); }
      productTotals.set(item.productId, value); categoryTotals.set(category, (categoryTotals.get(category) || 0) + item.total);
    }
  }
  const days = from && to && from <= to ? Math.min(366, Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1) : 0;
  const chartStart = from && days ? (dateInRange(shiftDay(to, -(days - 1)), from, to) ? shiftDay(to, -(days - 1)) : from) : from;
  const dates = Array.from({ length: days }, (_, index) => shiftDay(chartStart, index));
  const maxDaily = Math.max(...dailyTotals.values(), 1), maxCategory = Math.max(...categoryTotals.values(), 1);
  const topProducts = [...productTotals.values()].sort((a, b) => b.units - a.units || b.revenue - a.revenue).slice(0, 10);
  const salesRows: ReportRow[] = paidOrders.flatMap(order => order.sale ? [{
    Sucursal: branchName(typeof order.sale.branchId === "string" ? order.sale.branchId : "main"), Almacén: state.warehouses.find(warehouse => warehouse.id === order.sale?.warehouseId)?.name || "—", Fecha: limaBusinessDate(order.sale.date), Pedido: order.record.id, Comprobante: order.sale.number,
    Cliente: String(order.record.data.clientName || order.sale.clientName), Servicio: String(order.record.data.service || "Aquí"),
    Productos: order.items.map(item => `${item.name} × ${item.quantity}`).join("; "),
    Unidades: order.items.reduce((sum, item) => sum + item.quantity, 0), Total: saleAmount(order.sale), Pagado: order.sale.paid,
  }] : []);
  const menuRows: ReportRow[] = topProducts.map(item => ({ Alcance: reportOperationalScopeName(state, branchScope, warehouseScope), Producto: item.name, Categoría: item.category, Unidades: Math.round(item.units * 1000) / 1000, Pedidos: item.orders, "Venta S/": Math.round(item.revenue * 100) / 100 }));
  const exportRows = tab === "menu" ? menuRows : salesRows;
  async function downloadReport() {
    const XLSX = await import("xlsx"), workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(exportRows), tab === "menu" ? "Menú" : "Pulso del restaurante");
    XLSX.writeFile(workbook, `restaurante-reporte-${isoToday()}.xlsx`);
  }
  function preset(label: string) {
    const end = isoToday(); setTo(end);
    if (label === "7 días") setFrom(shiftDay(end, -6));
    else if (label === "30 días") setFrom(shiftDay(end, -29));
    else setFrom(`${end.slice(0, 7)}-01`);
  }
  const metrics = [
    ["Ventas cobradas", money(totalCollected), "Comprobantes locales vinculados a pedidos"],
    ["Pedidos cobrados", String(paidOrders.length), "Fecha del comprobante"],
    ["Ticket promedio", money(paidOrders.length ? totalCollected / paidOrders.length : 0), "Venta cobrada ÷ pedidos"],
    ["Unidades vendidas", String(Math.round(unitsSold * 1000) / 1000), "Líneas guardadas en comprobantes"],
    ["Pedidos recibidos", String(receivedOrders.length), "Fecha de creación del pedido"],
    ["Productos en menú", String(productTotals.size), "Con venta cobrada en el periodo"],
  ];
  return <div className="workshop-report restaurant-report">
    <nav className="module-report-tabs" role="tablist" aria-label="Reporte del restaurante">{[["menu", "Menú Inteligente"], ["pulse", "Pulso del Restaurante"]].map(([key, label]) => <button type="button" role="tab" aria-selected={tab === key} className={tab === key ? "selected" : ""} key={key} onClick={() => setTab(key)}>{label}</button>)}</nav>
    <div className="workshop-period panel" role="group" aria-label="Período del reporte">
      <div className="workshop-presets">{["7 días", "30 días", "Este mes"].map(label => <button type="button" key={label} className="btn small" onClick={() => preset(label)}>{label}</button>)}</div>
      <label>Desde<input aria-label="Fecha desde" type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)}/></label>
      <label>Hasta<input aria-label="Fecha hasta" type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)}/></label>
      <span>{displayDate(from)} – {displayDate(to)} · {reportOperationalScopeName(state, branchScope, warehouseScope)}</span>
    </div>
    <div className="panel workshop-filters"><label>Buscar<input aria-label="Buscar pedido o producto" placeholder="Cliente, pedido o producto…" value={query} onChange={event => setQuery(event.target.value)}/></label><button className="btn" type="button" onClick={() => void downloadReport()} disabled={!exportRows.length}><FileSpreadsheet size={16}/> Descargar Excel</button><span>{paidOrders.length} ventas · {reportOperationalScopeName(state, branchScope, warehouseScope)}</span></div>
    {tab === "pulse" && <>
      <section className="workshop-metrics" aria-label="Pulso del restaurante">{metrics.map(([label, value, hint]) => <article className="panel" key={label}><small>{label}</small><strong>{value}</strong><span>{hint}</span></article>)}</section>
      <section className="panel workshop-chart"><header className="workshop-report-header"><h2>Ventas cobradas por día</h2><small>{money(totalCollected)} en el rango</small></header><div className="workshop-bars">{paidOrders.length ? dates.map(date => <div className="workshop-bar-column" key={date} title={`${displayDate(date)} · ${money(dailyTotals.get(date) || 0)}`}><div><i style={{ height: `${Math.max(2, (dailyTotals.get(date) || 0) / maxDaily * 100)}%` }}/></div><small>{date.slice(8, 10)}</small></div>) : <p>No hay pedidos cobrados en el periodo.</p>}</div></section>
      <section className="panel workshop-orders"><header><h2>Ventas del restaurante</h2><span>{paidOrders.length} pedidos</span></header><ReportTable rows={salesRows} empty="No hay ventas cobradas para el rango seleccionado."/></section>
    </>}
    {tab === "menu" && <>
      <section className="workshop-metrics" aria-label="Indicadores del menú">{metrics.slice(0, 4).map(([label, value, hint]) => <article className="panel" key={label}><small>{label}</small><strong>{value}</strong><span>{hint}</span></article>)}</section>
      <section className="workshop-report-grid">
        <article className="panel workshop-chart"><h2>Productos más vendidos</h2><ReportTable rows={menuRows} empty="El menú aparecerá cuando se cobren pedidos del restaurante."/></article>
        <article className="panel workshop-chart"><h2>Ventas por categoría</h2><div className="workshop-breakdown">{[...categoryTotals].sort((a, b) => b[1] - a[1]).map(([category, amount]) => <div key={category}><span>{category}</span><strong>{money(amount)}</strong><i style={{ width: `${amount / maxCategory * 100}%` }}/></div>)}{!categoryTotals.size && <p>No hay categorías con ventas cobradas en el periodo.</p>}</div></article>
      </section>
    </>}
    <p className="module-footnote">Los datos se derivan de comprobantes locales vinculados a pedidos. El menú se ordena por unidades y categorías actuales del catálogo; no usa IA ni análisis de datos externos. La captura original mostró el análisis cargando, sin métricas disponibles para comparación.</p>
  </div>;
}

function localReport(moduleKey: string, state: AppState, from: string, to: string, salesDetailMode = "documents", purchaseDetailMode = "documents", rankFilters?: RankFilters, bookFilters?: BookFilters): ReportRow[] {
  const inRange = (value: string) => (!from || value >= from) && (!to || value <= to);
  const selectedBookBranch = bookFilters?.branchId || state.activeBranchId;
  const bookBranchMatches = (branchId: string) => selectedBookBranch === "all" || branchId === selectedBookBranch;
  const bookTypeMatches = (documentType: string) => !bookFilters?.documentType || bookFilters.documentType === documentType;
  const bookSaleStatusMatches = (status: string) => !bookFilters || bookFilters.saleStatus === "all" || bookFilters.saleStatus === status;
  const bookRound = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100;
  const bookParts = (value: string) => {
    const separator = value.indexOf("-");
    return separator > 0 ? [value.slice(0, separator), value.slice(separator + 1)] : ["No guardado", value || "No guardado"];
  };
  const purchaseBalances = purchaseOpenBalances(state.records);
  if (moduleKey === "yape-received") return state.records.filter(record => record.module === "cash" && record.data.kind === "Ingreso" && record.data.method === "Yape / Plin" && inRange(limaBusinessDate(stringify(record.data.date || record.createdAt)))).map(record => {
    const sourceId = Number(record.data.sourceRecordId || 0);
    const sourceSale = record.data.sourceModule === "sales" ? state.sales.find(sale => sale.id === sourceId) : undefined;
    return { Fecha: limaBusinessDate(stringify(record.data.date || record.createdAt)), Concepto: stringify(record.data.reason) || "Ingreso en caja", Referencia: stringify(record.data.reference) || "—", "Importe S/": Number(record.data.amount || 0), Estado: sourceSale?.status === "cancelled" ? "Anulado / devuelto" : "Registrado localmente" };
  }).sort((a, b) => String(b.Fecha).localeCompare(String(a.Fecha)));
  if (moduleKey === "sales-detail") return state.sales.filter(sale => sale.type !== "88").flatMap<ReportRow>(sale => {
    const total = saleAmount(sale), payments = sale.payments || [], currency = sale.currency || "PEN";
    const documentAmount = (amount: number) => currency === "USD" ? Math.round((amount / (sale.exchangeRate || 1) + Number.EPSILON) * 100) / 100 : amount;
    const base: ReportRow = {
      Fecha: limaBusinessDate(sale.date), "Fecha documento": limaBusinessDate(sale.date),
      Sucursal: state.branches.find(branch => branch.id === sale.branchId)?.name || "Sin sucursal registrada",
      Almacén: state.warehouses.find(warehouse => warehouse.id === sale.warehouseId)?.name || "Sin almacén registrado",
      Vendedor: sale.sellerName || "Sin colaborador asignado", "Vendedor ID": sale.sellerId || "—",
      "Tipo_documento": documentLabels[sale.type], "Cotización origen": sale.quoteId ? state.sales.find(quote => quote.id === sale.quoteId)?.number || `#${sale.quoteId}` : "—", Moneda: currency, "Tipo de cambio": sale.exchangeRate ?? "—", "Fecha cotización": sale.exchangeRateDate || "—", "Origen cotización": sale.exchangeRateSource || (currency === "USD" ? "No guardado" : "—"),
      "Cond.Pago Tipo": sale.paymentMethod, "Cond.Pago Nombre": sale.paymentTerm || sale.paymentMethod,
      "Cond.Pago NumOperación": payments.map(payment => payment.reference).filter(Boolean).join("; ") || "—",
      "Cond.Pago FechaDepósito": payments.map(payment => limaBusinessDate(payment.date)).filter(Boolean).join("; ") || "—",
      "Serie-Núm.": sale.number, "Estado Doc.": sale.status === "cancelled" ? "Anulado" : "Activo",
      "TipoDoc.Cliente": "No guardado",
      "Num.Doc.Cliente": sale.clientDocument || "—", "Nombre Cliente": sale.clientName,
      Dirección: sale.clientAddress || "—", "Descuento (%)": sale.discountPercent,
      "Sub Total": documentAmount(sale.subtotal), "Total IGV": documentAmount(sale.tax), ICBPER: documentAmount(sale.icbperTotal || 0), Total: documentAmount(total),
      Pagado: documentAmount(sale.paid), Saldo: documentAmount(Math.max(0, total - sale.paid)),
      "Total PEN": total, "Pagado PEN": sale.paid, "Saldo PEN": Math.max(0, total - sale.paid),
      ...(sale.cashReceived !== undefined ? { "Importe recibido": documentAmount(sale.cashReceived), Vuelto: documentAmount(sale.cashChange || 0) } : {}),
      Vencimiento: sale.dueDate || "—", Observación: sale.notes || "—",
    };
    if (salesDetailMode === "items") return sale.items.map((item, index) => ({
      ...base, "N° Item": index + 1, IdProducto: item.productId, "Cod.Producto": item.code,
      "Nombre Prod. BD": item.name, "Producto/Servicio": item.name,
      Opciones: item.dishOptions?.map(option => restaurantDishOptionLabel(option)).join("; ") || "—",
      Cantidad: item.quantity, "Unid.Medida": item.unit,
      Precio_sin_igv: item.quantity > 0 ? documentAmount(item.subtotal / item.quantity) : 0,
      Precio_con_igv: item.quantity > 0 ? documentAmount((item.total - (item.icbperAmount || 0)) / item.quantity) : 0,
      IGV: documentAmount(item.tax), ICBPER: documentAmount(item.icbperAmount || 0), Importe: documentAmount(item.total),
      "Afectación IGV": ({ "10": "Gravado", "20": "Exonerado", "30": "Inafecto" } as Record<string, string>)[item.taxType] || item.taxType,
    }));
    const items = sale.items.map(item => `${item.code} ${item.name} × ${item.quantity} ${item.unit}${item.dishOptions?.length ? ` (${item.dishOptions.map(option => restaurantDishOptionLabel(option)).join(", ")})` : ""}`).join("; ");
    return [{
      ...base, Líneas: sale.items.length,
      Unidades: Math.round(sale.items.reduce((sum, item) => sum + (item.baseQuantity ?? item.quantity), 0) * 1000) / 1000,
      Productos: items || "—", "Total Exportación": "No registrado", "Total Gravado": documentAmount(sale.items.filter(item => item.taxType === "10").reduce((sum, item) => sum + item.subtotal, 0)),
      "Total Exonerado": documentAmount(sale.items.filter(item => item.taxType === "20").reduce((sum, item) => sum + item.total - (item.icbperAmount || 0), 0)),
      "Total Inafecto": documentAmount(sale.items.filter(item => item.taxType === "30").reduce((sum, item) => sum + item.total - (item.icbperAmount || 0), 0)),
      "Total Gratuito": "No registrado", ISC: "No registrado", ICBPER: documentAmount(sale.icbperTotal || 0),
    }];
  });
  if (moduleKey === "purchases-detail") return state.records.filter(record => record.module === "purchases").flatMap(record => {
    const supplier = state.records.find(item => item.module === "suppliers" && item.id === Number(record.data.supplierId));
    const currency = record.data.currency === "USD" ? "USD" : "PEN";
    const exchangeRate = currency === "USD" ? Math.max(0.0001, Number(record.data.exchangeRate || 1)) : 1;
    const documentAmount = (key: string, penAmount: number) => typeof record.data[`document${key[0].toUpperCase()}${key.slice(1)}`] === "number" ? Number(record.data[`document${key[0].toUpperCase()}${key.slice(1)}`]) : penAmount / exchangeRate;
    const itemLines = Array.isArray(record.data.items) ? record.data.items : [];
    const products = itemLines.flatMap(value => {
      if (value === null || Array.isArray(value) || typeof value !== "object") return [];
      const item = value as Record<string, JsonValue>;
      const product = state.products.find(entry => entry.id === Number(item.productId));
      const name = stringify(item.name) || product?.name || `Producto #${String(item.productId || "?")}`;
      const cost = typeof item.documentCost === "number" ? item.documentCost : Number(item.cost || 0) / exchangeRate;
      return [`${name} × ${Number(item.quantity || 0)} @ ${reportMoney(cost, currency)}`];
    }).join("; ");
    const payments = Array.isArray(record.data.paymentHistory) ? record.data.paymentHistory.flatMap(value => {
      if (value === null || Array.isArray(value) || typeof value !== "object") return [];
      const payment = value as Record<string, JsonValue>;
      const amount = typeof payment.documentAmount === "number" ? payment.documentAmount : Number(payment.amount || 0) / exchangeRate;
      return [`${stringify(payment.paidAt)} ${reportMoney(amount, currency)} ${stringify(payment.method)}`.trim()];
    }).join("; ") : "";
    const total = Number(record.data.total || 0), paid = Number(record.data.paid || 0), docNumber = stringify(record.data.number);
    const [series, ...correlativoParts] = docNumber.split("-");
    const base: ReportRow = {
      Fecha: stringify(record.data.date), "Fecha documento": stringify(record.data.date),
      "Fecha registro": limaBusinessDate(record.createdAt), "Fecha de vencimiento": stringify(record.data.dueDate) || "—",
      "C.Documento": stringify(record.data.documentType) || "Compra", Documento: docNumber,
      Serie: correlativoParts.length ? series : "—", Correlativo: correlativoParts.join("-") || docNumber,
      "ID Proveedor": Number(record.data.supplierId || 0), "Usuario creador": stringify(record.data.createdByName) || "No guardado",
      Proveedor: stringify(record.data.supplierName) || stringify(supplier?.data.name) || "Proveedor",
      RUC: stringify(record.data.supplierDocument) || stringify(supplier?.data.document) || "—", Correo: stringify(record.data.supplierEmail) || stringify(supplier?.data.email) || "—",
      Teléfono: stringify(record.data.supplierPhone) || stringify(supplier?.data.phone) || "—", Dirección: stringify(record.data.supplierAddress) || stringify(supplier?.data.address) || "—",
      Condición: stringify(record.data.paymentCondition) || (record.data.dueDate ? "Crédito" : "Contado"),
      "Medio de pago": stringify(record.data.paymentMethod) || "—", Moneda: currency, "Tipo de cambio PEN por unidad": exchangeRate, "Fecha cotización": stringify(record.data.exchangeRateDate) || "—", "Origen cotización": stringify(record.data.exchangeRateSource) || (currency === "USD" ? "No guardado" : "—"),
      Sucursal: state.branches.find(branch => branch.id === String(record.data.branchId || "main"))?.name || "Sucursal principal",
      Almacén: state.warehouses.find(warehouse => warehouse.id === String(record.data.warehouseId || ""))?.name || "Sin almacén registrado",
      "Líneas": itemLines.length, Productos: products || "—",
      "Sub Total": documentAmount("subtotal", Number(record.data.subtotal || 0)),
      IGV: documentAmount("tax", Number(record.data.tax || 0)),
      "Modo descuento": stringify(record.data.discountMode) || "No guardado",
      "Valor descuento": stringify(record.data.discountMode) === "percent" ? Number(record.data.documentDiscountValue ?? record.data.discountValue ?? 0) : documentAmount("discountValue", Number(record.data.discountValue || 0)),
      Descuento: documentAmount("discountAmount", Number(record.data.discountAmount || 0)), "Otros cargos": documentAmount("otherCharges", Number(record.data.otherCharges || 0)), Total: documentAmount("total", total), "Total PEN": total,
      "Pagado documento": documentAmount("paid", paid), "Pagado PEN": paid, "Efecto en saldo": purchaseAmountEffect(record), "Efecto pendiente": purchaseNetAdjustment(record), "Saldo PEN": purchaseBalances.get(record.id) || 0,
      "Motivo de nota": stringify(record.data.noteReason) || "—",
      "Documento modificado": record.data.modifiedSeries ? `${stringify(record.data.modifiedDocumentType)} ${stringify(record.data.modifiedSeries)}-${stringify(record.data.modifiedNumber)}` : "—",
      "Compra local afectada": state.records.find(item => item.module === "purchases" && item.id === Number(record.data.adjustsPurchaseId || 0))?.data.number?.toString() || "Sin enlace",
      "Referencia de pago": stringify(record.data.paymentReference) || "—", "Historial de pagos": payments || "Sin detalle de abonos",
      Estado: statusLabels[record.status] || record.status, Observaciones: stringify(record.data.notes) || "—",
    };
    if (purchaseDetailMode === "items") return itemLines.flatMap(value => {
      if (value === null || Array.isArray(value) || typeof value !== "object") return [];
      const item = value as Record<string, JsonValue>, product = state.products.find(entry => entry.id === Number(item.productId));
      const quantity = Number(item.quantity || 0), cost = typeof item.documentCost === "number" ? item.documentCost : Number(item.cost || 0) / exchangeRate;
      const subtotal = typeof item.documentSubtotal === "number" ? item.documentSubtotal : Number(item.subtotal || 0) / exchangeRate;
      const tax = typeof item.documentTax === "number" ? item.documentTax : Number(item.tax || 0) / exchangeRate;
      const lineTotal = typeof item.documentTotal === "number" ? item.documentTotal : Number(item.total || 0) / exchangeRate;
      return [{
        ...base, IdProducto: Number(item.productId || 0), "Codigo Producto": stringify(item.code) || product?.code || "—",
        Descripción: stringify(item.name) || product?.name || `Producto #${String(item.productId || "?")}`,
        IdCategoria: product?.categoryId ?? "—", Categoría: state.categories.find(category => category.id === product?.categoryId)?.name || "—",
        Marca: product?.brand || "—", Cantidad: quantity, Unidad: stringify(item.unit) || product?.unit || "—",
        Precio: cost,
        "Precio sin IGV": quantity > 0 ? subtotal / quantity : "No guardado",
        "Sub Total": subtotal, IGV: tax,
        "Importe línea": lineTotal,
        Lote: stringify(item.batchCode) || "—", Vencimiento: stringify(item.expiresAt) || "—",
      }];
    });
    return [base];
  });
  const moduleRows = (key: string) => state.records.filter(record => record.module === key && record.status !== "archived" && inRange(limaBusinessDate(stringify(record.data.date || record.data.checkIn || record.data.promisedAt || record.createdAt))));
  if (rankModuleKeys.includes(moduleKey)) {
    const options = rankFilters || { seller: "", branch: "", documentType: "", status: "registered", client: "", search: "", limit: 100 };
    const rankSales = state.sales.filter(sale => {
      if (sale.type === "88" || !inRange(limaBusinessDate(sale.date))) return false;
      if (options.status && options.status !== "all" && sale.status !== options.status) return false;
      if (options.seller && (sale.sellerId ? String(sale.sellerId) : `name:${sale.sellerName || ""}`) !== options.seller) return false;
      if (options.branch && (sale.branchId || "") !== options.branch) return false;
      if (options.documentType && sale.type !== options.documentType) return false;
      if (options.client && String(sale.clientId || "") !== options.client) return false;
      return true;
    });
    const periodStart = from || rankSales.map(sale => limaBusinessDate(sale.date)).sort()[0] || isoToday();
    const periodEnd = to || rankSales.map(sale => limaBusinessDate(sale.date)).sort().at(-1) || periodStart;
    const days = Math.max(1, Math.floor((Date.parse(`${periodEnd}T12:00:00Z`) - Date.parse(`${periodStart}T12:00:00Z`)) / 86_400_000) + 1);
    const limit = Math.max(1, Math.min(100, options.limit || 100));
    const cents = (amount: number) => Math.round(amount * 100) / 100;
    if (["top-clients", "top-sellers"].includes(moduleKey)) {
      const isClient = moduleKey === "top-clients";
      const totals = new Map<string, { name: string; document: string; count: number; cancelled: number; total: number; cancelledTotal: number; clients: Set<string>; types: Record<string, number> }>();
      for (const sale of rankSales) {
        const name = isClient ? sale.clientName || "Cliente sin nombre" : sale.sellerName || "Sin colaborador asignado";
        const key = isClient ? sale.clientId ? `client:${sale.clientId}` : `client-name:${name}` : sale.sellerId ? `seller:${sale.sellerId}` : `seller-name:${name}`;
        const row = totals.get(key) || { name, document: sale.clientDocument || "—", count: 0, cancelled: 0, total: 0, cancelledTotal: 0, clients: new Set<string>(), types: { "01": 0, "03": 0, "77": 0 } };
        row.count += 1;
        if (sale.status === "cancelled") row.cancelled += 1;
        if (sale.status === "cancelled") row.cancelledTotal += saleAmount(sale);
        else row.total += saleAmount(sale);
        row.clients.add(String(sale.clientId || sale.clientName));
        if (sale.type in row.types) row.types[sale.type] += 1;
        totals.set(key, row);
      }
      return [...totals.values()].filter(value => !options.search || `${value.name} ${value.document}`.toLocaleLowerCase().includes(options.search.toLocaleLowerCase()))
        .sort((a, b) => options.status === "cancelled" ? b.cancelledTotal - a.cancelledTotal : (b.total - b.cancelledTotal) - (a.total - a.cancelledTotal)).slice(0, limit).map((value, index) => ({
          Puesto: index + 1, [isClient ? "Cliente" : "Vendedor"]: value.name, ...(isClient ? { "Documento cliente": value.document } : { Clientes: value.clients.size }),
          Documentos: value.count, "Documentos anulados": value.cancelled, "Facturas (F)": value.types["01"], "Boletas (B)": value.types["03"], "Notas de venta (NV)": value.types["77"],
          "Total vigente S/": cents(value.total), "Anulado S/": cents(value.cancelledTotal), "Neto S/": cents(value.total - value.cancelledTotal),
          "Promedio doc. vigente S/": cents(value.total / Math.max(1, value.count - value.cancelled)), "Promedio diario neto S/": cents((value.total - value.cancelledTotal) / days),
        }));
    }
    const totals = new Map<number | string, { productId: number; code: string; name: string; brand: string; category: string; unit: string; stock: number | string; quantity: number; cancelledQuantity: number; documents: Set<number>; cancelledDocuments: Set<number>; sales: number; cancelledSales: number; cost: number; cancelledCost: number; hasCosts: boolean }>();
    for (const sale of rankSales) for (const item of sale.items) {
      const product = state.products.find(entry => entry.id === item.productId), key = item.productId || item.code || item.name;
      const branchStocks = product?.branchInventory ? Object.values(product.branchInventory).map(inventory => inventory.stock) : [];
      const stock: number | string = product ? options.branch ? product.branchInventory?.[options.branch]?.stock ?? (options.branch === state.activeBranchId ? product.stock : "No guardado") : branchStocks.length ? branchStocks.reduce((sum, value) => sum + value, 0) : product.stock : "No guardado";
      const row = totals.get(key) || { productId: item.productId, code: item.code || product?.code || "—", name: item.name || product?.name || "Producto sin nombre", brand: product?.brand || "—", category: state.categories.find(category => category.id === product?.categoryId)?.name || "—", unit: product?.unit || item.unit, stock, quantity: 0, cancelledQuantity: 0, documents: new Set<number>(), cancelledDocuments: new Set<number>(), sales: 0, cancelledSales: 0, cost: 0, cancelledCost: 0, hasCosts: true };
      if (sale.status === "cancelled") { row.cancelledQuantity += item.baseQuantity ?? item.quantity; row.cancelledDocuments.add(sale.id); row.cancelledSales += item.total; }
      else { row.quantity += item.baseQuantity ?? item.quantity; row.documents.add(sale.id); row.sales += item.total; }
      if (typeof item.unitCost === "number" && Number.isFinite(item.unitCost)) {
        if (sale.status === "cancelled") row.cancelledCost += (item.baseQuantity ?? item.quantity) * item.unitCost;
        else row.cost += (item.baseQuantity ?? item.quantity) * item.unitCost;
      }
      else row.hasCosts = false;
      totals.set(key, row);
    }
    return [...totals.values()].filter(value => !options.search || `${value.code} ${value.name} ${value.brand} ${value.category}`.toLocaleLowerCase().includes(options.search.toLocaleLowerCase()))
      .sort((a, b) => (b.sales - b.cancelledSales) - (a.sales - a.cancelledSales)).slice(0, limit).map((value, index) => ({
        Puesto: index + 1, "ID producto": value.productId || "—", Código: value.code, Producto: value.name, Marca: value.brand, Categoría: value.category,
        Unidad: value.unit, "Stock actual": value.stock, "Cantidad base vendida": Math.round(value.quantity * 1000) / 1000, "Cantidad base anulada": Math.round(value.cancelledQuantity * 1000) / 1000,
        "Documentos vigentes": value.documents.size, "Documentos anulados": value.cancelledDocuments.size,
        "Precio promedio S/": cents(value.sales / Math.max(value.quantity, 1)), "Ventas vigentes S/": cents(value.sales), "Ventas anuladas S/": cents(value.cancelledSales), "Neto S/": cents(value.sales - value.cancelledSales),
        "Costo neto S/": value.hasCosts ? cents(value.cost - value.cancelledCost) : "No guardado", "Utilidad neta S/": value.hasCosts ? cents(value.sales - value.cost - value.cancelledSales + value.cancelledCost) : "No guardado", "Costo Kardex S/": "No guardado",
      }));
  }
  if (["sales-book", "sire-sales"].includes(moduleKey)) {
    const currencyAmount = (amount: number, currency: string, rate: number): number | string => currency === "USD" ? rate > 0 ? bookRound(amount / rate) : "No guardado" : bookRound(amount);
    const branchCodeFor = (branchId: string, snapshotCode?: string) => snapshotCode || state.branches.find(branch => branch.id === branchId)?.code || "No guardado";
    const salesRows: ReportRow[] = state.sales.filter(sale => sale.type !== "88" && inRange(limaBusinessDate(sale.date)) && bookBranchMatches(sale.branchId || "main") && bookTypeMatches(sale.type) && bookSaleStatusMatches(sale.status)).map(sale => {
      const currency = sale.currency || "PEN", rate = sale.exchangeRate || 0, [series, number] = bookParts(sale.number);
      const localPaymentSummary = (sale.payments || []).filter(payment => payment.amount > 0).map(payment => `${payment.method} ${currency} ${currencyAmount(payment.amount, currency, rate)} · ${limaBusinessDate(payment.date)}${payment.reference ? ` · ${payment.reference}` : ""}`).join("; ") || sale.paymentMethod || "No guardado";
      const taxable = sale.items.filter(item => item.taxType === "10").reduce((sum, item) => sum + item.subtotal, 0);
      const exempt = sale.items.filter(item => item.taxType === "20").reduce((sum, item) => sum + item.subtotal + item.tax, 0);
      const unaffected = sale.items.filter(item => item.taxType === "30").reduce((sum, item) => sum + item.subtotal + item.tax, 0);
      const grossBeforeDiscount = sale.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const discount = Math.max(0, grossBeforeDiscount - sale.subtotal - sale.tax);
      const branchId = sale.branchId || "main", date = limaBusinessDate(sale.date);
      return {
        PERIODO: date.replaceAll("-", "").slice(0, 6), "COD.UNIC.": branchCodeFor(branchId, sale.businessSnapshot?.branchCode), REGIMEN: "No guardado",
        "F.EMISIÓN": date, "F.VENCIMIENTO": sale.dueDate || "—", "TIPO DOC": sale.type, SERIE: series, NUMERO: number, "NUM.MAQ.REG.": "No guardado",
        "T.DOC. CLIENTE": sale.clientDocumentTypeSourceCode || "No guardado", "NUMERO CLIENTE": sale.clientDocument || "—", "RAZÓN SOCIAL": sale.clientName,
        "OP.EXPORT.": "No guardado", "OP.GRAVADA": currencyAmount(taxable, currency, rate), "DESCUENT.": currencyAmount(discount, currency, rate), IGV: currencyAmount(sale.tax, currency, rate), "DESC.IGV": "No guardado",
        "OP.EXONERADA": currencyAmount(exempt, currency, rate), "OP.INAFECTA": currencyAmount(unaffected, currency, rate), ISC: "No guardado", "OP.ARROZ.P.": "No guardado", "IMP.ARROZ.P.": "No guardado",
        ICBPER: currencyAmount(sale.icbperTotal || 0, currency, rate), "OTRO.TRIBUTOS.": "No guardado", TOTAL: currencyAmount(sale.total, currency, rate), MONEDA: currency, "T.C.": currency === "USD" ? rate || "No guardado" : "—",
        "FEC.COMP.MODIF.": "—", "TIPO.DOC.MODIF.": "—", "SERIE.DOC.MODIF.": "—", "NUM.DOC.MODIF.": "—",
        "ID.CONTR.": "No guardado", "ERR.T.C.": "No guardado", "COMP.M.P": "No guardado", ESTADO: "No guardado", "CAMP.LIB.": "No guardado",
        "RESPONSABLE LOCAL": sale.sellerName || "No guardado", "MEDIO LOCAL": localPaymentSummary, "ESTADO LOCAL": sale.status === "cancelled" ? "Anulado" : "Registrado", "NOTA LOCAL": sale.notes || "—",
      };
    });
    const saleById = new Map(state.sales.map(sale => [sale.id, sale]));
    const adjustmentRows = state.records.filter(record => ["credit-notes", "debit-notes"].includes(record.module) && record.status === "registered" && inRange(limaBusinessDate(stringify(record.data.date))) && bookBranchMatches(String(record.data.branchId || "main")) && bookSaleStatusMatches("registered")).filter(record => bookTypeMatches(record.module === "credit-notes" ? "07" : "08")).map(record => {
      const sale = saleById.get(Number(record.data.saleId || 0)), currency = sale?.currency || "PEN", rate = sale?.exchangeRate || 0;
      const date = limaBusinessDate(stringify(record.data.date)), docNumber = stringify(record.data.number), [series, number] = bookParts(docNumber);
      const [modifiedSeries, modifiedNumber] = sale ? bookParts(sale.number) : ["No guardado", "No guardado"];
      return {
        PERIODO: date.replaceAll("-", "").slice(0, 6), "COD.UNIC.": branchCodeFor(String(record.data.branchId || sale?.branchId || "main"), sale?.businessSnapshot?.branchCode), REGIMEN: "No guardado",
        "F.EMISIÓN": date, "F.VENCIMIENTO": "—", "TIPO DOC": record.module === "credit-notes" ? "07" : "08", SERIE: series, NUMERO: number, "NUM.MAQ.REG.": "No guardado",
        "T.DOC. CLIENTE": sale?.clientDocumentTypeSourceCode || "No guardado", "NUMERO CLIENTE": sale?.clientDocument || "—", "RAZÓN SOCIAL": sale?.clientName || "No guardado",
        "OP.EXPORT.": "No guardado", "OP.GRAVADA": "No guardado", "DESCUENT.": "No guardado", IGV: "No guardado", "DESC.IGV": "No guardado", "OP.EXONERADA": "No guardado", "OP.INAFECTA": "No guardado",
        ISC: "No guardado", "OP.ARROZ.P.": "No guardado", "IMP.ARROZ.P.": "No guardado", ICBPER: "No guardado", "OTRO.TRIBUTOS.": "No guardado",
        TOTAL: currencyAmount(Number(record.data.amount || 0), currency, rate), MONEDA: currency, "T.C.": currency === "USD" ? rate || "No guardado" : "—",
        "FEC.COMP.MODIF.": sale ? limaBusinessDate(sale.date) : "No guardado", "TIPO.DOC.MODIF.": sale?.type || "No guardado", "SERIE.DOC.MODIF.": modifiedSeries, "NUM.DOC.MODIF.": modifiedNumber,
        "ID.CONTR.": "No guardado", "ERR.T.C.": "No guardado", "COMP.M.P": "No guardado", ESTADO: "No guardado", "CAMP.LIB.": "No guardado",
        "RESPONSABLE LOCAL": sale?.sellerName || "No guardado", "MEDIO LOCAL": "No guardado", "ESTADO LOCAL": "Ajuste registrado localmente · sin desglose tributario", "NOTA LOCAL": stringify(record.data.reason) || "—",
      };
    });
    return [...salesRows, ...adjustmentRows].sort((a, b) => String(b["F.EMISIÓN"]).localeCompare(String(a["F.EMISIÓN"])) || String(a["SERIE"]).localeCompare(String(b["SERIE"])) || String(a.NUMERO).localeCompare(String(b.NUMERO)));
  }
  if (["purchases-book", "sire-purchases"].includes(moduleKey)) return state.records.filter(record => record.module === "purchases" && record.status === "received"
    && inRange(bookFilters?.purchaseDateBasis === "registration" ? limaBusinessDate(record.createdAt) : limaBusinessDate(stringify(record.data.date)))
    && bookBranchMatches(String(record.data.branchId || "main")) && bookTypeMatches(String(record.data.documentType || "Compra"))).map(record => {
    const currency = record.data.currency === "USD" ? "USD" : "PEN", rate = currency === "USD" && Number(record.data.exchangeRate || 0) > 0 ? Number(record.data.exchangeRate) : currency === "USD" ? 0 : 1;
    const items = Array.isArray(record.data.items) ? record.data.items.map(jsonObject) : [];
    const readDocumentAmount = (documentKey: string, localKey: string): number | string => typeof record.data[documentKey] === "number" ? Number(record.data[documentKey]) : rate > 0 ? Number(record.data[localKey] || 0) / rate : "No guardado";
    const basisByType = (taxType: string): number | string => {
      if (!items.length || items.some(item => !["10", "20", "30"].includes(String(item.taxType || "")))) return "No guardado";
      const matching = items.filter(item => String(item.taxType || "") === taxType);
      if (!matching.length) return 0;
      if (matching.some(item => typeof item.documentSubtotal !== "number" && rate <= 0)) return "No guardado";
      return matching.reduce((sum, item) => sum + (typeof item.documentSubtotal === "number" ? item.documentSubtotal : Number(item.subtotal || 0) / rate), 0);
    };
    const taxableBasis = basisByType("10"), exemptBasis = basisByType("20"), unaffectedBasis = basisByType("30");
    const documentTax = readDocumentAmount("documentTax", "tax"), documentTotal = readDocumentAmount("documentTotal", "total");
    const [series, number] = bookParts(stringify(record.data.number));
    const [modifiedSeries, modifiedNumber] = [stringify(record.data.modifiedSeries) || "—", stringify(record.data.modifiedNumber) || "—"];
    const supplier = state.records.find(item => item.module === "suppliers" && item.id === Number(record.data.supplierId));
    const supplierType = String(record.data.supplierDocumentType || supplier?.data.documentType || "");
    const supplierTypeCode = ({ RUC: "6", "R.U.C.": "6", DNI: "1", "D.N.I.": "1", CE: "4", Pasaporte: "7", "Otro documento": "0", Otro: "0" } as Record<string, string>)[supplierType] || (/^(?:0|1|4|6|7|A|B|C|D)$/.test(supplierType) ? supplierType : "No guardado");
    const localDocumentType = String(record.data.documentType || "Compra");
    const documentTypeCode = ({ Factura: "01", Boleta: "03", "Nota de Crédito": "07", "Nota de Débito": "08" } as Record<string, string>)[localDocumentType] || "No guardado";
    const modifiedDocumentType = String(record.data.modifiedDocumentType || "");
    const modifiedDocumentTypeCode = ({ Factura: "01", Boleta: "03" } as Record<string, string>)[modifiedDocumentType] || "No guardado";
    const branchId = String(record.data.branchId || "main"), branchCode = String(record.data.branchCode || state.branches.find(branch => branch.id === branchId)?.code || "No guardado");
    const localDiscount = Number(record.data.documentDiscountAmount ?? record.data.discountAmount ?? 0), localCharges = Number(record.data.documentOtherCharges ?? record.data.otherCharges ?? 0);
    const notes = [stringify(record.data.notes), localDiscount ? `Descuento local ${localDiscount} ${currency}; no distribuido entre bases` : "", localCharges ? `Otros cargos locales ${localCharges} ${currency}; no distribuidos entre bases` : ""].filter(Boolean).join(" · ") || "—";
    return {
      PERIODO: stringify(record.data.date).replaceAll("-", "").slice(0, 6), "COD.UNIC.": branchCode, REGIMEN: "No guardado",
      "F.EMISIÓN": stringify(record.data.date) || "—", "F.VENCIMIENTO": stringify(record.data.dueDate) || "—", "TIPO DOC": documentTypeCode, SERIE: series, "DUA/DSI": "No guardado", "NUMERO DOC": number, "O.D.N.C.F": "No guardado",
      "T.DOC. PROVEEDOR": supplierTypeCode, "NUMERO PROVEEDOR": String(record.data.supplierDocument || supplier?.data.document || "No guardado"), "RAZÓN SOCIAL": stringify(record.data.supplierName) || stringify(supplier?.data.name) || "No guardado",
      "OP.GRAVADA": typeof taxableBasis === "number" ? bookRound(taxableBasis) : taxableBasis, IGV: typeof documentTax === "number" ? bookRound(documentTax) : documentTax, "SALD.EXPORT.": "No guardado", "IMP.PROM.MUN.": "No guardado", "OP.GRAV.NO.CF.": "No guardado",
      "MONT.IMP.PROM.MUN.": "No guardado", "OP.NO.GRAVADA": typeof exemptBasis === "number" && typeof unaffectedBasis === "number" ? bookRound(exemptBasis + unaffectedBasis) : "No guardado", ISC: "No guardado", ICBPER: "No guardado", "OTRO.TRIBUTOS.": "No guardado",
      TOTAL: typeof documentTotal === "number" ? bookRound(documentTotal) : documentTotal, MONEDA: currency, "T.C.": currency === "USD" ? rate || "No guardado" : "—",
      "FEC.COMP.MODIF.": stringify(record.data.modifiedDate) || "—", "TIPO.DOC.MODIF.": modifiedDocumentTypeCode, "SERIE.DOC.MODIF.": modifiedSeries, "DUA.DOC.MODIF.": "No guardado", "NUM.DOC.MODIF.": modifiedNumber,
      "FEC.DETRAC.": "No guardado", "NUM.DETRAC.": "No guardado", "MARC.COMP.RETENC.": "No guardado", "CLASIF.BIENES.SERV.": "No guardado", "ID.CONTR.": stringify(record.data.createdById) || "No guardado",
      "ERR.T.C.": "No guardado", "ERR.PROV.N.H": "No guardado", "ERR.PROV.EX.": "No guardado", "ERROR.DNI": "No guardado", "COMP.M.P": "No guardado", ESTADO: "No guardado", "CAMP.LIB.": "No guardado",
      "RESPONSABLE LOCAL": stringify(record.data.createdByName) || "No guardado", "MEDIO LOCAL": stringify(record.data.paymentMethod) || "No guardado", "ESTADO LOCAL": statusLabels[record.status] || record.status, "NOTA LOCAL": documentTypeCode === "No guardado" ? `Tipo local: ${localDocumentType} · ${notes}` : notes,
    };
  });
  if (moduleKey === "exchange-report") {
    const balances = new Map<string, { quantity: number; averageCost: number }>(), rows: ReportRow[] = [];
    const operations = state.records.filter(record => record.module === "exchange" && !["archived", "cancelled"].includes(record.status)).sort((a, b) => a.id - b.id);
    for (const record of operations) {
      const currency = stringify(record.data.currency), kind = stringify(record.data.kind), quantity = Number(record.data.amount || 0), rate = Number(record.data.rate || 0);
      const branchId = stringify(record.data.branchId) || state.activeBranchId;
      const warehouseId = stringify(record.data.warehouseId) || state.warehouses.find(item => item.branchId === branchId && item.isDefault)?.id || state.activeWarehouseId;
      const balanceKey = `${branchId}:${warehouseId}:${currency}`;
      const balance = balances.get(balanceKey) || { quantity: 0, averageCost: 0 };
      const averageCostUsed = balance.averageCost;
      let profit = 0;
      if (kind === "Compra") {
        const nextQuantity = balance.quantity + quantity;
        balance.averageCost = nextQuantity > 0 ? (balance.quantity * balance.averageCost + quantity * rate) / nextQuantity : 0;
        balance.quantity = nextQuantity;
      } else {
        profit = (rate - balance.averageCost) * quantity;
        balance.quantity = Math.max(0, balance.quantity - quantity);
        if (balance.quantity < 0.0005) { balance.quantity = 0; balance.averageCost = 0; }
      }
      balances.set(balanceKey, balance);
      const date = limaBusinessDate(stringify(record.data.date || record.createdAt));
      if (inRange(date)) rows.push({ Sucursal: state.branches.find(item => item.id === branchId)?.name || branchId, Almacén: state.warehouses.find(item => item.id === warehouseId)?.name || warehouseId, Fecha: date, Operación: kind, Divisa: currency, Cantidad: quantity, "T.C. venta/compra": rate, "Costo promedio PEN": Math.round((kind === "Compra" ? balance.averageCost : averageCostUsed) * 10000) / 10000, "Utilidad PEN": Math.round(profit * 100) / 100, "Saldo divisa": Math.round(balance.quantity * 100) / 100 });
    }
    return rows;
  }
  if (moduleKey === "permanent-inventory") {
    const valueBalances = new Map<string, number | null>();
    return sortMovementsChronologically(state.movements).flatMap(movement => {
      const branchId = movement.branchId || state.activeBranchId;
      const warehouseId = movement.warehouseId || state.warehouses.find(warehouse => warehouse.branchId === branchId && warehouse.isDefault)?.id || state.activeWarehouseId;
      const key = `${branchId}:${warehouseId}:${movement.productId}`;
      const openingQuantity = movement.kind === "in" ? movement.balance - movement.quantity : movement.balance + movement.quantity;
      const previousValue = valueBalances.has(key) ? valueBalances.get(key) ?? null : openingQuantity > 0.0005 ? null : 0;
      const unitCost = typeof movement.unitCost === "number" ? movement.unitCost : null;
      const movementValue = unitCost === null ? null : Math.round(movement.quantity * unitCost * 100) / 100;
      const signedValue = movementValue === null ? null : movement.kind === "in" ? movementValue : -movementValue;
      const valueBalance = previousValue === null || signedValue === null ? null : Math.round((previousValue + signedValue) * 100) / 100;
      valueBalances.set(key, valueBalance);
      if (!inRange(limaBusinessDate(movement.date))) return [];
      return [{
        "N° Movimiento": movement.id, Fecha: movement.date,
        Sucursal: state.branches.find(branch => branch.id === branchId)?.name || "Sucursal principal",
        Almacén: state.warehouses.find(warehouse => warehouse.id === warehouseId)?.name || "Almacén principal",
        Código: movement.productCode, Producto: movement.productName, Movimiento: movement.kind === "in" ? "Ingreso" : "Salida",
        "Entrada (unid.)": movement.kind === "in" ? movement.quantity : 0,
        "Salida (unid.)": movement.kind === "out" ? movement.quantity : 0,
        "Saldo después": movement.balance, Lote: movement.batchCode || "—", Motivo: movement.reason,
        "Costo unitario": unitCost ?? "No guardado",
        "Valor entrada": movement.kind === "in" ? movementValue ?? "No guardado" : 0,
        "Valor salida": movement.kind === "out" ? movementValue ?? "No guardado" : 0,
        "Saldo valorizado": valueBalance ?? "No guardado",
      }];
    }).reverse();
  }
  const recordSource: Record<string, string> = { "guide-list": "guides" };
  const key = recordSource[moduleKey];
  if (key) return moduleRows(key).map(record => ({ Fecha: limaBusinessDate(stringify(record.data.date || record.data.checkIn || record.data.promisedAt || record.createdAt)), Registro: record.id, Estado: statusLabels[record.status] || record.status, ...Object.fromEntries(Object.entries(record.data).filter(([, value]) => typeof value === "string" || typeof value === "number").slice(0, 8).map(([field, value]) => [field, value as string | number])) }));
  if (moduleKey === "summaries") {
    const branch = state.branches.find(item => item.id === state.activeBranchId)?.name || "Sucursal principal";
    return state.records.filter(item => item.module === "summaries" && item.status !== "archived" && String(item.data.branchId || "main") === state.activeBranchId)
      .map(item => ({ Fecha: stringify(item.data.date), Creado: item.createdAt, Sucursal: branch, Boletas: Number(item.data.documentCount || 0), Total: Number(item.data.total || 0), IGV: Number(item.data.tax || 0), Estado: "Borrador local" }));
  }
  return state.sales.map(sale => ({ Fecha: limaBusinessDate(sale.date), Documento: sale.number, Cliente: sale.clientName, Total: saleAmount(sale), Pagado: sale.paid, Saldo: Math.max(0, saleAmount(sale) - sale.paid) }));
}

function referenceOptions(ref: string | undefined, state: AppState) {
  if (ref === "sales") return state.sales.filter(item => item.status === "registered" && item.type !== "88").map(item => ({ value: item.id, label: `${item.number} · ${item.clientName}` }));
  if (ref === "branches") return state.branches.map(item => ({ value: item.id, label: item.name }));
  const labels: Record<string, string> = { tables: "name", rooms: "name", equipment: "identifier", suppliers: "name" };
  return state.records.filter(item => item.module === ref && item.status !== "archived").map(item => ({ value: item.id, label: `${stringify(item.data[labels[ref || ""] || "name"])} · #${item.id}` }));
}

function moduleFieldOptions(module: ModuleDef, field: FieldDef, state: AppState, existingValue: JsonValue | undefined) {
  if (module.key !== "equipment" || field.key !== "type") return field.options || [];
  const settings = state.records.find(item => item.module === "workshop-settings" && item.status !== "archived" && String(item.data.branchId || "main") === state.activeBranchId);
  const configured = typeof settings?.data.equipmentTypes === "string" ? settings.data.equipmentTypes.split(/\r?\n/).map(item => item.trim()).filter(Boolean) : [];
  const options = configured.length ? configured : field.options || [];
  const current = stringify(existingValue);
  return current && !options.includes(current) ? [...options, current] : options;
}

function CashShiftSetting({ state, onAction, isAdmin }: Pick<Props, "state" | "onAction" | "isAdmin">) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function change(event: ChangeEvent<HTMLInputElement>) {
    setBusy(true); setError("");
    try { await onAction({ type: "saveSettings", settings: { ...state.settings, cashShiftEnabled: event.currentTarget.checked } }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar la opción."); }
    finally { setBusy(false); }
  }
  return <section className="panel module-cash-shift-setting"><div><strong>Apertura y cierre de caja</strong><p className="muted">Opción global compartida con Administración del negocio. Los cobros en efectivo PEN requieren turno abierto cuando se activa.</p>{!isAdmin && <small>Solo un administrador puede cambiar esta opción.</small>}{error && <p className="error" role="alert">{error}</p>}</div>{isAdmin && <label><input type="checkbox" checked={state.settings.cashShiftEnabled === true} disabled={busy} onChange={change}/> {busy ? "Guardando…" : state.settings.cashShiftEnabled ? "Encendido" : "Apagado"}</label>}</section>;
}

function HotelQuickServices({ state, onAction, isAdmin }: Pick<Props, "state" | "onAction" | "isAdmin">) {
  const [query, setQuery] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const branchId = state.activeBranchId;
  const setting = state.records.find(record => record.module === "hotel-settings" && record.status !== "archived" && String(record.data.branchId || "main") === branchId);
  const allServices = state.products.filter(product => product.active && !product.exchangeProduct && !product.system && product.unit.trim().toLowerCase() === "servicio");
  const services = allServices.filter(product => productSupportsLocalSale(product.taxType, product.icbper));
  const ids = Array.isArray(setting?.data.quickServiceIds) ? setting.data.quickServiceIds.filter((value): value is number => typeof value === "number") : [];
  const available = services.filter(product => !ids.includes(product.id) && product.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8);
  async function save(nextIds: number[]) {
    setBusy(true); setError("");
    try {
      const data: Record<string, JsonValue> = setting ? { ...setting.data, quickServiceIds: nextIds } : { name: "Configuración de hotel", paymentTiming: "Al salir", reservations: "Sí", reservationsByType: "No", quickServiceIds: nextIds };
      await onAction({ type: "module", module: "hotel-settings", operation: "save", ...(setting ? { id: setting.id } : {}), branchId, data });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudieron guardar los servicios rápidos."); }
    finally { setBusy(false); }
  }
  function move(index: number, offset: -1 | 1) {
    const target = index + offset;
    if (target < 0 || target >= ids.length) return;
    const next = [...ids]; [next[index], next[target]] = [next[target], next[index]]; void save(next);
  }
  return <section className="panel hotel-quick-services"><header><div><strong>Servicios rápidos de recepción</strong><p className="muted">Elige y ordena hasta 8 servicios del catálogo para mostrarlos al crear una estadía. Se guardan por sucursal.</p></div>{!isAdmin && <small>Solo un administrador puede cambiarlos.</small>}</header>
    {error && <p className="error" role="alert">{error}</p>}
    {isAdmin && <><ol className="hotel-quick-service-list">{ids.map((id, index) => { const product = allServices.find(item => item.id === id); return <li key={id}><span><b>{product?.name || `Servicio #${id}`}</b><small>{!product ? "Ya no está activo en el catálogo" : productSupportsLocalSale(product.taxType, product.icbper) ? money(product.price) : "Cálculo tributario pendiente · quítalo"}</small></span><div><button type="button" className="icon-button" aria-label={`Subir ${product?.name || "servicio"}`} title="Subir" disabled={busy || index === 0} onClick={() => move(index, -1)}><ArrowUp size={16}/></button><button type="button" className="icon-button" aria-label={`Bajar ${product?.name || "servicio"}`} title="Bajar" disabled={busy || index === ids.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16}/></button><button type="button" className="btn small" disabled={busy} onClick={() => void save(ids.filter((_, row) => row !== index))}>Quitar</button></div></li>; })}</ol>
      {!ids.length && <p className="muted">{Array.isArray(setting?.data.quickServiceIds) ? "No hay accesos rápidos seleccionados." : "Recepción usa los primeros 4 servicios activos hasta que configures esta lista."}</p>}
      <label className="hotel-quick-service-search">Agregar desde el catálogo<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar servicio" disabled={busy || ids.length >= 8}/></label>
      {available.length > 0 && <div className="hotel-quick-service-options">{available.map(product => <button type="button" className="btn small" key={product.id} disabled={busy || ids.length >= 8} onClick={() => void save([...ids, product.id])}><Plus size={14}/>{product.name} · {money(product.price)}</button>)}</div>}
      {!services.length && <p className="muted">Agrega productos activos con unidad «Servicio» y afectación admitida en Catálogo.</p>}
      {allServices.length > services.length && <p className="business-info">{allServices.length - services.length} servicio(s) quedan fuera de accesos rápidos hasta completar su cálculo tributario.</p>}
      {ids.length >= 8 && <small>Alcanzaste el máximo de 8 accesos.</small>}
    </>}
  </section>;
}

function HotelTaxSetting({ state, onAction, isAdmin }: Pick<Props, "state" | "onAction" | "isAdmin">) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const branch = state.activeBranchId === "main" ? undefined : state.records.find(record => record.module === "branches" && String(record.id) === state.activeBranchId);
  const taxRate = String(branch?.data.taxRate ?? state.settings.taxRate);
  const amazonGlosa = branch ? branch.data.amazonTaxGlosa === "Sí" : state.settings.amazonTaxGlosa === true;
  async function saveTaxRate(value: string) {
    setBusy(true); setError("");
    try {
      if (branch) await onAction({ type: "module", module: "branches", operation: "save", id: branch.id, data: { ...branch.data, taxRate: value, amazonTaxGlosa: amazonGlosa ? "Sí" : "No" } });
      else await onAction({ type: "saveSettings", settings: { ...state.settings, taxRate: Number(value) } });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar el IGV local."); }
    finally { setBusy(false); }
  }
  async function saveAmazonGlosa(enabled: boolean) {
    setBusy(true); setError("");
    try {
      if (branch) await onAction({ type: "module", module: "branches", operation: "save", id: branch.id, data: { ...branch.data, taxRate, amazonTaxGlosa: enabled ? "Sí" : "No" } });
      else await onAction({ type: "saveSettings", settings: { ...state.settings, amazonTaxGlosa: enabled } });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar la glosa."); }
    finally { setBusy(false); }
  }
  return <section className="panel module-cash-shift-setting"><div><strong>Impuestos del local</strong><p className="muted">IGV y glosa se guardan por sucursal y se copian a los comprobantes locales nuevos.</p>{!isAdmin && <small>Solo un administrador puede cambiar esta opción.</small>}{error && <p className="error" role="alert">{error}</p>}</div>{isAdmin && <div className="hotel-tax-controls"><label>IGV<select value={taxRate} disabled={busy} onChange={event => void saveTaxRate(event.target.value)}>{!(["18", "10.5"].includes(taxRate)) && <option value={taxRate}>{taxRate}% actual</option>}<option value="18">18 %</option><option value="10.5">10,5 %</option></select></label><label><input type="checkbox" checked={amazonGlosa} disabled={busy} onChange={event => void saveAmazonGlosa(event.currentTarget.checked)}/> Glosa de Amazonía</label></div>}</section>;
}

function HotelOperationsSetting({ state, onAction, isAdmin }: Pick<Props, "state" | "onAction" | "isAdmin">) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [draft, setDraft] = useState("");
  const branchId = state.activeBranchId;
  const setting = state.records.find(record => record.module === "hotel-settings" && record.status !== "archived" && String(record.data.branchId || "main") === branchId);
  const storedReasons = setting?.data.roomBlockReasons;
  const reasons = Array.isArray(storedReasons) ? storedReasons.filter((value): value is string => typeof value === "string") : ["Reparación", "Pintura", "Fumigación"];
  const allServices = state.products.filter(product => product.active && !product.system && !product.exchangeProduct && product.unit.trim().toLowerCase() === "servicio");
  const services = allServices.filter(product => productSupportsLocalSale(product.taxType, product.icbper));
  const lateServiceId = Number(setting?.data.lateCheckoutProductId || 0), lateService = services.find(product => product.id === lateServiceId), configuredLateService = allServices.find(product => product.id === lateServiceId);
  async function save(patch: Record<string, JsonValue>) {
    setBusy(true); setError("");
    try {
      const data: Record<string, JsonValue> = setting ? { ...setting.data, ...patch } : { name: "Configuración de hotel", paymentTiming: "Al salir", reservations: "Sí", reservationsByType: "No", ...patch };
      await onAction({ type: "module", module: "hotel-settings", operation: "save", ...(setting ? { id: setting.id } : {}), branchId, data });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar la operación del hotel."); }
    finally { setBusy(false); }
  }
  function addReason() {
    const next = draft.trim();
    if (!next || reasons.length >= 20 || reasons.some(reason => reason.toLocaleLowerCase("es") === next.toLocaleLowerCase("es"))) return;
    void save({ roomBlockReasons: [...reasons, next] }); setDraft("");
  }
  return <section className="panel hotel-room-operations"><header><div><strong>Limpieza y bloqueos</strong><p className="muted">Define si la habitación vuelve a estar libre al cerrar y los motivos permitidos para bloquearla.</p></div>{!isAdmin && <small>Solo un administrador puede cambiar esta configuración.</small>}</header>
    {error && <p className="error" role="alert">{error}</p>}
    {isAdmin && <><label className="hotel-cleaning-toggle">Después del check-out<select value={setting?.data.cleaningAfterCheckout === "Apagado" ? "Apagado" : "Encendido"} disabled={busy} onChange={event => void save({ cleaningAfterCheckout: event.target.value })}><option value="Encendido">Pasar a limpieza</option><option value="Apagado">Dejar disponible de inmediato</option></select></label>
      <label className="hotel-cleaning-toggle">Cargo por salida tardía<select value={lateService ? String(lateService.id) : lateServiceId ? String(lateServiceId) : ""} disabled={busy} onChange={event => void save({ lateCheckoutProductId: event.target.value ? Number(event.target.value) : null })}><option value="">Sin cargo configurado</option>{lateServiceId > 0 && !lateService && <option value={lateServiceId}>{configuredLateService ? "Cálculo tributario pendiente" : "Servicio inactivo"} · selecciona otro</option>}{services.map(product => <option key={product.id} value={product.id}>{product.name} · {money(product.price)}</option>)}</select></label><small>Recepción puede agregarlo una vez por día cuando la estadía supera la hora de salida y su tolerancia. Se suma a la cuenta; no registra el pago.</small>{allServices.length > services.length && <p className="business-info">{allServices.length - services.length} servicio(s) no se pueden cobrar desde el Hotel hasta completar su cálculo tributario.</p>}
      <div className="hotel-block-reasons"><strong>Motivos para bloquear una habitación</strong><ul>{reasons.map((reason, index) => <li key={`${reason}-${index}`}><span>{reason}</span><button type="button" className="btn small" disabled={busy || reasons.length <= 1} title={reasons.length <= 1 ? "Mantén al menos un motivo configurado" : "Quitar motivo"} onClick={() => void save({ roomBlockReasons: reasons.filter((_, row) => row !== index) })}>Quitar</button></li>)}</ul><div><input aria-label="Nuevo motivo de bloqueo" maxLength={80} value={draft} onChange={event => setDraft(event.target.value)} placeholder="Ej.: Pintura" disabled={busy || reasons.length >= 20}/><button type="button" className="btn small" disabled={busy || !draft.trim() || reasons.length >= 20} onClick={addReason}><Plus size={14}/>Agregar</button></div><small>{reasons.length} de 20 motivos</small></div>
    </>}
  </section>;
}

function AdjustmentPrintDialog({ state, record, onClose }: { state: AppState; record: ModuleRecord; onClose: () => void }) {
  const docCode = record.module === "credit-notes" ? "07" : "08";
  const docName = record.module === "credit-notes" ? "Nota de crédito" : "Nota de débito";
  const branchId = String(record.data.branchId || state.activeBranchId || "main");
  const designs = state.records.filter(item => item.module === "print-settings" && item.status !== "archived"
    && String(item.data.branchId || "main") === branchId && String(item.data.documentType || "03") === docCode);
  const papers = [...new Set(designs.map(item => item.data.paper === "Ticket 78 mm" ? "Ticket 78 mm" : "A4"))];
  const [paperChoice, setPaperChoice] = useState("");
  const selectedPaper = papers.includes(paperChoice as "A4" | "Ticket 78 mm") ? paperChoice : papers.includes("A4") ? "A4" : papers[0] || "";
  const config = designs.find(item => (item.data.paper === "Ticket 78 mm" ? "Ticket 78 mm" : "A4") === selectedPaper)
    || (!designs.length ? state.records.find(item => item.module === "print-settings" && item.status !== "archived" && String(item.data.branchId || "main") === branchId && item.data.documentType === undefined) : undefined);
  const paper = (selectedPaper || config?.data.paper) === "Ticket 78 mm" ? "ticket" : "a4";
  const template = typeof config?.data.templateKey === "string" ? config.data.templateKey : "classic";
  const fontSize = typeof config?.data.fontSize === "string" ? config.data.fontSize : "normal";
  const color = typeof config?.data.color === "string" && /^#[\da-f]{6}$/i.test(config.data.color) ? config.data.color : null;
  const style = color ? { "--receipt-accent": color } as CSSProperties : undefined;
  const value = (key: string) => typeof record.data[key] === "string" || typeof record.data[key] === "number" ? String(record.data[key]) : "";
  const amount = typeof record.data.amount === "number" ? record.data.amount : 0;
  const linkedSale = state.sales.find(sale => sale.id === Number(record.data.saleId));
  const issuer = linkedSale?.businessSnapshot || { ...state.settings, branchName: "Sucursal principal", branchCode: "PRINCIPAL" };
  const ids = (entry: unknown) => Array.isArray(entry) ? entry.filter((id): id is number => typeof id === "number") : [];
  const bankIds = ids(config?.data.bankAccountIds);
  const accounts = config?.data.showBankAccounts === false ? [] : (linkedSale?.paymentAccounts || []).filter(item => !bankIds.length || !item.id || bankIds.includes(item.id));
  const walletIds = ids(config?.data.walletMethodIds).slice(0, 3);
  const wallets = config?.data.showWalletQrs === true ? state.records.filter(item => item.module === "payment-terms" && item.status === "active" && item.data.qrAvailable === true && walletIds.includes(item.id)) : [];
  const images = Array.isArray(config?.data.images) ? config.data.images.filter((image): image is string => typeof image === "string" && image.startsWith("data:image/")) : [];
  const footer = typeof config?.data.footer === "string" && config.data.footer.trim() ? config.data.footer : `Gracias por tu preferencia · ${issuer.name}`;
  return <div className="module-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section className="module-editor module-adjustment-dialog panel" role="dialog" aria-modal="true" aria-labelledby="adjustment-print-title">
    <header><div><p className="module-eyebrow">Comprobante local</p><h2 id="adjustment-print-title">{docName} · {value("number") || `#${record.id}`}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={20}/></button></header>
    {papers.length > 1 && <div className="adjustment-paper-choice"><label className="field">Papel<select value={selectedPaper} onChange={event => setPaperChoice(event.target.value)}>{papers.map(option => <option key={option}>{option}</option>)}</select></label></div>}
    <div className="module-adjustment-body"><article className={`sales-receipt panel paper-${paper} template-${template} font-${fontSize}`} style={style}>
      <div className="sales-receipt-top"><div><h2>{issuer.name}</h2>{issuer.document && <p>RUC: {issuer.document}</p>}{issuer.address && <p>{issuer.address}</p>}{issuer.phone && <p>Tel. {issuer.phone}</p>}{linkedSale?.businessSnapshot && linkedSale.branchId !== "main" && <p>{issuer.branchName} · {issuer.branchCode}</p>}</div><div className="sales-receipt-number"><strong>{docName.toUpperCase()}</strong><b>{value("number") || `#${record.id}`}</b><span className="badge sales-registered">REGISTRADO LOCAL</span></div></div>
      {typeof config?.data.topMessage === "string" && config.data.topMessage.trim() && <p className="sales-receipt-custom-message">{config.data.topMessage}</p>}
      {images.length > 0 && <div className="sales-receipt-custom-images">{images.map((image, index) => <Image key={index} src={image} alt={`Imagen del diseño ${index + 1}`} width={220} height={120} unoptimized/>)}</div>}
      <p className="sales-local-notice">DOCUMENTO LOCAL — SIN ENVÍO A SUNAT</p>
      <dl className="sales-receipt-client"><div><dt>Documento afectado</dt><dd>{value("saleNumber") || linkedSale?.number || "—"}</dd></div><div><dt>Motivo</dt><dd>{value("reason") || "—"}</dd></div><div><dt>Fecha</dt><dd>{value("date") ? displayDate(value("date")) : displayDate(record.createdAt)}</dd></div><div><dt>Cliente</dt><dd>{linkedSale?.clientName || "—"} · {linkedSale?.clientDocument || "Sin documento"}</dd></div></dl>
      <div className="sales-receipt-bottom"><div><p><strong>Documento de referencia:</strong> {value("saleNumber") || linkedSale?.number || "—"}</p><p><strong>Motivo del ajuste:</strong> {value("reason") || "—"}</p></div><dl><div><dt>Importe de ajuste</dt><dd>{money(amount)}</dd></div>{typeof record.data.previousTotal === "number" && <div><dt>Total previo</dt><dd>{money(record.data.previousTotal)}</dd></div>}<div className="sales-grand-total"><dt>{docCode === "07" ? "Nuevo total" : "Total ajustado"}</dt><dd>{typeof record.data.adjustedTotal === "number" ? money(record.data.adjustedTotal) : money(linkedSale?.total || amount)}</dd></div></dl></div>
      {accounts.length > 0 && <section className="sales-receipt-bank-accounts"><h3>Cuentas para pago</h3><div>{accounts.map((account, index) => <article key={`${account.bank}-${account.currency}-${index}`}><strong>{account.bank} · {account.currency}</strong><span>Titular: {account.holder}</span><span>N.º de cuenta: {account.account}</span>{account.cci && <span>CCI: {account.cci}</span>}</article>)}</div></section>}
      {wallets.length > 0 && <section className="sales-receipt-wallet-qrs"><h3>Medios de pago</h3><div>{wallets.map(wallet => <article key={wallet.id}><Image src={`/api/payment-methods/${wallet.id}/qr`} alt={`QR de ${String(wallet.data.name || "billetera")}`} width={120} height={120} unoptimized/><strong>{String(wallet.data.name || wallet.data.walletBrand || "Billetera")}</strong></article>)}</div></section>}
      {typeof config?.data.detailMessage === "string" && config.data.detailMessage.trim() && <p className="sales-receipt-custom-message">{config.data.detailMessage}</p>}
      {typeof config?.data.freeText === "string" && config.data.freeText.trim() && <p className="sales-receipt-custom-message">{config.data.freeText}</p>}
      {typeof config?.data.businessLegend === "string" && config.data.businessLegend.trim() && <p className="sales-receipt-business-legend">{config.data.businessLegend}</p>}
      <p className="sales-receipt-footer">{footer}</p>
    </article></div>
    <footer className="module-adjustment-footer"><button type="button" className="btn" onClick={onClose}>Cerrar</button><button type="button" className="btn primary" onClick={() => window.print()}><Printer size={16}/> Imprimir</button></footer>
  </section></div>;
}

export function ModuleWorkspace({ module, state, onAction, isAdmin = false, canConvertProspects = false, canCreateLocalSummary = false, canViewSales = false, canViewPurchases = false, canViewGuides = false, canEditProducts = false, routeQuery = {} }: Props) {
  const [query, setQuery] = useState(() => module.key === "workshop-appointments" ? routeQuery.appointmentId || "" : ""), [archived, setArchived] = useState(false), [editing, setEditing] = useState<ModuleRecord | null>(null), [adding, setAdding] = useState(false), [printing, setPrinting] = useState<ModuleRecord | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [supplierCode, setSupplierCode] = useState("");
  const [guideLines, setGuideLines] = useState<GuideLineDraft[]>([]);
  const [supplierPage, setSupplierPage] = useState(1), [supplierPageSize, setSupplierPageSize] = useState(10);
  const [supplierSort, setSupplierSort] = useState<{ key: SupplierSortKey; direction: "asc" | "desc" }>({ key: "createdAt", direction: "desc" });
  const [includeInventoryBalancesEnabled, setIncludeInventoryBalancesEnabled] = useState(false);
  const [inventoryPeriodMode, setInventoryPeriodMode] = useState<"month" | "year">("month");
  const [inventoryYear, setInventoryYear] = useState(() => Number(isoToday().slice(0, 4)));
  const [inventoryMonth, setInventoryMonth] = useState(() => Number(isoToday().slice(5, 7)));
  const [inventoryReportFormat, setInventoryReportFormat] = useState<InventoryReportFormat>("both");
  const [summaryDate, setSummaryDate] = useState(isoToday);
  const [from, setFrom] = useState(() => module.key === "permanent-inventory" || ["sales-book", "purchases-book", "sire-sales", "sire-purchases"].includes(module.key) ? `${isoToday().slice(0, 7)}-01` : module.key === "summaries" ? shiftDay(isoToday(), -6) : ["sales-detail", "purchases-detail", ...rankModuleKeys].includes(module.key) ? isoToday() : ""), [to, setTo] = useState(isoToday);
  const [detailQuery, setDetailQuery] = useState(""), [detailType, setDetailType] = useState(""), [detailStatus, setDetailStatus] = useState(""), [detailSeller, setDetailSeller] = useState(""), [detailBranch, setDetailBranch] = useState(""), [detailSupplier, setDetailSupplier] = useState(""), [detailCondition, setDetailCondition] = useState(""), [detailCurrency, setDetailCurrency] = useState(""), [purchaseDateBasis, setPurchaseDateBasis] = useState("document"), [salesDetailMode, setSalesDetailMode] = useState("documents"), [purchaseDetailMode, setPurchaseDetailMode] = useState("documents");
  const [rankFilters, setRankFilters] = useState<RankFilters>({ seller: "", branch: "", documentType: "", status: "registered", client: "", search: "", limit: 100 });
  const [bookBranch, setBookBranch] = useState(isAdmin ? "all" : state.activeBranchId), [bookDocumentType, setBookDocumentType] = useState("");
  const [reportWarehouseId, setReportWarehouseId] = useState("all");
  const [remoteReportData, setRemoteReportData] = useState<Pick<AppState, "sales" | "records" | "movements" | "products"> | null>(null);
  const [remoteReportKey, setRemoteReportKey] = useState("");
  const [remoteReportErrorState, setRemoteReportErrorState] = useState<{ key: string; message: string } | null>(null);
  const [bookSaleStatus, setBookSaleStatus] = useState<BookFilters["saleStatus"]>("all"), [bookCurrency, setBookCurrency] = useState("");
  const [bookPurchaseDateBasis, setBookPurchaseDateBasis] = useState<BookFilters["purchaseDateBasis"]>("document");
  const [sireYear, setSireYear] = useState(Number(isoToday().slice(0, 4))), [sireMonth, setSireMonth] = useState(Number(isoToday().slice(5, 7)));
  const adminReportKey = isAdmin && consolidatedReportKeys.has(module.key) ? module.key : "";
  const remoteBranchId = rankModuleKeys.includes(module.key) ? rankFilters.branch || "all" : bookBranch;
  const remoteWarehouseId = warehouseScopedReportKeys.has(module.key) ? reportWarehouseId : "all";
  const reportRequestKey = adminReportKey ? `${adminReportKey}:${remoteBranchId}:${remoteWarehouseId}` : "";
  const remoteReportError = remoteReportErrorState?.key === reportRequestKey ? remoteReportErrorState.message : "";
  useEffect(() => {
    if (!adminReportKey) return;
    let active = true;
    void fetch(`/api/module-report-data?module=${encodeURIComponent(adminReportKey)}&branchId=${encodeURIComponent(remoteBranchId)}&warehouseId=${encodeURIComponent(remoteWarehouseId)}`, { cache: "no-store" })
      .then(async response => {
        const payload = await response.json() as Pick<AppState, "sales" | "records" | "movements" | "products"> | { error?: string };
        if (!response.ok) throw new Error("error" in payload && payload.error ? payload.error : "No se pudo cargar el reporte de sucursales.");
        if (active) { setRemoteReportData(payload as Pick<AppState, "sales" | "records" | "movements" | "products">); setRemoteReportKey(reportRequestKey); setRemoteReportErrorState(null); }
      })
      .catch(cause => { if (active) { setRemoteReportData(null); setRemoteReportKey(reportRequestKey); setRemoteReportErrorState({ key: reportRequestKey, message: cause instanceof Error ? cause.message : "No se pudo cargar el reporte de sucursales." }); } });
    return () => { active = false; };
  }, [adminReportKey, remoteBranchId, remoteWarehouseId, reportRequestKey]);
  const currentYear = Number(isoToday().slice(0, 4));
  const reportReady = !adminReportKey || remoteReportKey === reportRequestKey && remoteReportData !== null;
  const reportState = useMemo(() => adminReportKey && reportReady && remoteReportData ? { ...state, ...remoteReportData } : state, [adminReportKey, reportReady, remoteReportData, state]);
  const movementYears = reportState.movements.map(movement => Number(movement.date.slice(0, 4))).filter(year => Number.isSafeInteger(year) && year > 0);
  const firstInventoryYear = movementYears.reduce((first, year) => Math.min(first, year), currentYear);
  const inventoryYears = Array.from({ length: currentYear - firstInventoryYear + 1 }, (_, index) => currentYear - index);
  const setInventoryPeriod = (mode: "month" | "year", year = inventoryYear, month = inventoryMonth) => {
    setInventoryPeriodMode(mode);
    if (mode === "year") { setFrom(`${year}-01-01`); setTo(`${year}-12-31`); }
    else {
      const monthText = String(month).padStart(2, "0"), lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      setFrom(`${year}-${monthText}-01`); setTo(`${year}-${monthText}-${String(lastDay).padStart(2, "0")}`);
    }
  };
  const setSirePeriod = (year: number, month: number) => {
    const monthText = String(month).padStart(2, "0"), lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    setSireYear(year); setSireMonth(month); setFrom(`${year}-${monthText}-01`); setTo(`${year}-${monthText}-${String(lastDay).padStart(2, "0")}`);
  };
  const records = useMemo(() => state.records.filter(item => item.module === module.key && (item.status === "archived") === archived).filter(item => `${item.id} ${item.status} ${Object.values(item.data).map(stringify).join(" ")}`.toLowerCase().includes(query.toLowerCase())), [state.records, module.key, archived, query]);
  const supplierRecords = useMemo(() => module.key !== "suppliers" ? records : [...records].sort((left, right) => {
    const value = (item: ModuleRecord) => supplierSort.key === "createdAt" ? item.createdAt : supplierSort.key === "status" ? statusLabels[item.status] || item.status : stringify(item.data[supplierSort.key]);
    const compared = value(left).localeCompare(value(right), "es", { numeric: true, sensitivity: "base" });
    return supplierSort.direction === "asc" ? compared : -compared;
  }), [module.key, records, supplierSort]);
  const supplierPageCount = Math.max(1, Math.ceil(supplierRecords.length / supplierPageSize));
  const supplierCurrentPage = Math.min(supplierPage, supplierPageCount);
  const supplierPageRows = supplierRecords.slice((supplierCurrentPage - 1) * supplierPageSize, supplierCurrentPage * supplierPageSize);
  const visibleRecords = module.key === "suppliers" ? supplierPageRows : records;
  const toggleSupplierSort = (key: SupplierSortKey) => {
    setSupplierSort(current => ({ key, direction: current.key === key && current.direction === "asc" ? "desc" : "asc" }));
    setSupplierPage(1);
  };
  const supplierHeading = (key: SupplierSortKey, label: string) => <th key={key} aria-sort={supplierSort.key === key ? supplierSort.direction === "asc" ? "ascending" : "descending" : "none"}><button type="button" className="supplier-sort-button" onClick={() => toggleSupplierSort(key)}>{label}{supplierSort.key === key && (supplierSort.direction === "asc" ? <ArrowUp size={13}/> : <ArrowDown size={13}/>)}</button></th>;
  const supplierRangeStart = supplierRecords.length ? (supplierCurrentPage - 1) * supplierPageSize + 1 : 0;
  const supplierRangeEnd = Math.min(supplierCurrentPage * supplierPageSize, supplierRecords.length);
  const singletonSetting = ["print-settings", "restaurant-settings", "hotel-settings", "workshop-settings"].includes(module.key);
  const hasActiveSingletonSetting = singletonSetting && state.records.some(item => item.module === module.key && item.status !== "archived");
  const rows = useMemo(() => {
    if (!reportReady) return [];
    const report = localReport(module.key, reportState, from, to, salesDetailMode, purchaseDetailMode, rankFilters, { branchId: isAdmin ? bookBranch : state.activeBranchId, documentType: bookDocumentType, purchaseDateBasis: bookPurchaseDateBasis, saleStatus: bookSaleStatus });
    return module.key === "permanent-inventory" && includeInventoryBalancesEnabled ? includeInventoryBalances(reportState, report, from, to) : report;
  }, [module.key, state, reportState, reportReady, from, to, salesDetailMode, purchaseDetailMode, rankFilters, includeInventoryBalancesEnabled, isAdmin, bookBranch, bookDocumentType, bookPurchaseDateBasis, bookSaleStatus]);
  const salesDetail = module.key === "sales-detail", purchasesDetail = module.key === "purchases-detail", detailedReport = salesDetail || purchasesDetail;
  const bookReport = ["sales-book", "purchases-book", "sire-sales", "sire-purchases"].includes(module.key);
  const sireReport = module.key === "sire-sales" || module.key === "sire-purchases";
  const operationalReport = operationalReportKeys.has(module.key);
  const reportWarehouseOptions = state.warehouses.filter(warehouse => remoteBranchId === "all" || warehouse.branchId === remoteBranchId);
  const activeReportScope = warehouseScopedReportKeys.has(module.key)
    ? reportOperationalScopeName(state, remoteBranchId, remoteWarehouseId)
    : `${reportScopeName(state, remoteBranchId, "all")} · operación por sucursal`;
  const adminReportScope = warehouseScopedReportKeys.has(module.key)
    ? reportOperationalScopeName(state, remoteBranchId, remoteWarehouseId)
    : reportScopeName(state, remoteBranchId, "all");
  const bookExportScope = [
    `Desde: ${from || "inicio"}`, `Hasta: ${to || isoToday()}`,
    `Sucursal: ${(isAdmin ? bookBranch : state.activeBranchId) === "all" ? "todas" : state.branches.find(branch => branch.id === (isAdmin ? bookBranch : state.activeBranchId))?.name || "activa"}`,
    `Alcance de almacén: ${isAdmin && warehouseScopedReportKeys.has(module.key) ? reportOperationalScopeName(state, remoteBranchId, remoteWarehouseId) : state.warehouses.find(warehouse => warehouse.id === state.activeWarehouseId)?.name || "activo"}`,
    `Documento: ${bookDocumentType || "todos"}`, `Moneda: ${bookCurrency || "todas"}`,
    ...(module.key === "sales-book" || module.key === "sire-sales" ? [`Estado local: ${{ all: "todos", registered: "registrados", cancelled: "anulados" }[bookSaleStatus]}`] : [`Fecha de compra: ${bookPurchaseDateBasis === "document" ? "emisión" : "registro"}`]),
  ];
  const sireYears = [...new Set([currentYear, ...reportState.sales.map(sale => Number(sale.date.slice(0, 4))), ...reportState.records.filter(record => record.module === "purchases").map(record => Number(stringify(record.data.date).slice(0, 4)))])].filter(year => Number.isInteger(year) && year > 0).sort((a, b) => b - a);
  const rankReport = rankModuleKeys.includes(module.key), topClientsReport = module.key === "top-clients";
  const rankSellers = [...new Map(reportState.sales.map(sale => {
    const name = sale.sellerName || "Sin colaborador asignado", value = sale.sellerId ? String(sale.sellerId) : `name:${sale.sellerName || ""}`;
    return [value, { value, name }];
  })).values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
  const detailTypeValue = (row: ReportRow) => String(row.Tipo_documento || row["C.Documento"] || "");
  const detailStatusValue = (row: ReportRow) => String(row["Estado Doc."] || row.Estado || "");
  const detailTypes = [...new Set(rows.map(detailTypeValue).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  const detailSuppliers = [...new Set(rows.map(row => String(row.Proveedor || "")).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  const detailStatuses = [...new Set(rows.map(detailStatusValue).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  const detailSellers = [...new Set(rows.map(row => String(row.Vendedor || "")).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  const detailBranches = [...new Set(rows.map(row => String(row.Sucursal || "")).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  const filteredReport = rows.filter(row => {
    const dateKey = purchasesDetail && purchaseDateBasis === "registration" ? "Fecha registro" : "Fecha";
    const rawDateValue = String(row[dateKey] || "");
    const dateValue = /^\d{4}-\d{2}-\d{2}/.test(rawDateValue) ? limaBusinessDate(rawDateValue) : rawDateValue;
    if (dateValue !== "—" && ((from && dateValue < from) || (to && dateValue > to))) return false;
    if (dateValue === "—" && (from || to) && purchasesDetail && purchaseDateBasis === "registration") return false;
    if (detailQuery && !Object.values(row).some(value => String(value).toLocaleLowerCase().includes(detailQuery.toLocaleLowerCase()))) return false;
    if (detailType && detailTypeValue(row) !== detailType) return false;
    if (detailStatus && detailStatusValue(row) !== detailStatus) return false;
    if (detailSeller && row.Vendedor !== detailSeller) return false;
    if (detailBranch && row.Sucursal !== detailBranch) return false;
    if (detailSupplier && row.Proveedor !== detailSupplier) return false;
    if (detailCondition && row.Condición !== detailCondition) return false;
    if (detailCurrency && row.Moneda !== detailCurrency) return false;
    if (bookReport && bookCurrency && row.MONEDA !== bookCurrency) return false;
    return true;
  });
  const visibleReport: ReportRow[] = module.key === "permanent-inventory" && inventoryReportFormat !== "both"
    ? filteredReport.map(row => Object.fromEntries((inventoryReportFormat === "12.1" ? inventoryQuantityFields : inventoryValueFields).map(field => [field, row[field] ?? ""])))
    : filteredReport;
  const rankProductMetrics = rankReport && ["top-products", "consolidated-products"].includes(module.key) ? {
    sales: filteredReport.reduce((sum, row) => sum + (typeof row["Neto S/"] === "number" ? row["Neto S/"] : 0), 0),
    costsAvailable: filteredReport.length > 0 && filteredReport.every(row => typeof row["Costo neto S/"] === "number"),
    cost: filteredReport.reduce((sum, row) => sum + (typeof row["Costo neto S/"] === "number" ? row["Costo neto S/"] : 0), 0),
    profit: filteredReport.reduce((sum, row) => sum + (typeof row["Utilidad neta S/"] === "number" ? row["Utilidad neta S/"] : 0), 0),
  } : null;
  const reportCellHref = (row: ReportRow, column: string): string | undefined => {
    if (module.key === "guide-list" && column === "Registro" && canViewGuides) {
      const guideId = Number(row.Registro);
      if (!Number.isSafeInteger(guideId) || guideId <= 0) return undefined;
      const matches = reportState.records.filter(record => record.module === "guides" && record.id === guideId && record.status !== "archived");
      if (matches.length !== 1) return undefined;
      const guide = matches[0], branchId = String(guide.data.branchId || reportState.activeBranchId || "main");
      const warehouseId = String(guide.data.warehouseId || reportState.warehouses.find(item => item.branchId === branchId && item.isDefault)?.id || reportState.activeWarehouseId || "");
      const path = guide.data.documentRole === "carrier" ? "guiatransportista" : "guiaderemision";
      return `/sys/${path}?guideId=${guide.id}&branchId=${encodeURIComponent(branchId)}${warehouseId ? `&warehouseId=${encodeURIComponent(warehouseId)}` : ""}`;
    }
    if (module.key === "permanent-inventory" && column === "Código" && canEditProducts) {
      const movement = reportState.movements.find(item => item.id === Number(row["N° Movimiento"]));
      const product = movement ? reportState.products.find(item => item.id === movement.productId) : undefined;
      if (!movement || !product || product.code !== String(row.Código || "")) return undefined;
      const branchId = movement.branchId || reportState.activeBranchId || "main";
      const warehouseId = movement.warehouseId || reportState.warehouses.find(item => item.branchId === branchId && item.isDefault)?.id || reportState.activeWarehouseId || "";
      return `/sys/inventarioproducto/index?productId=${product.id}&branchId=${encodeURIComponent(branchId)}${warehouseId ? `&warehouseId=${encodeURIComponent(warehouseId)}` : ""}`;
    }
    if (module.key === "sales-detail" && column === "Serie-Núm." && canViewSales) {
      const number = String(row[column] || "");
      if (!number || number === "—") return undefined;
      const matches = reportState.sales.filter(sale => {
        const branchName = reportState.branches.find(branch => branch.id === (sale.branchId || "main"))?.name || "Sin sucursal registrada";
        const warehouseName = reportState.warehouses.find(warehouse => warehouse.id === sale.warehouseId)?.name || "Sin almacén registrado";
        return sale.type !== "88" && sale.number === number && limaBusinessDate(sale.date) === String(row.Fecha || "").slice(0, 10)
          && documentLabels[sale.type] === String(row.Tipo_documento || "") && sale.clientName === String(row["Nombre Cliente"] || "")
          && branchName === String(row.Sucursal || "") && warehouseName === String(row.Almacén || "");
      });
      if (matches.length !== 1) return undefined;
      const sale = matches[0], branchId = sale.branchId || reportState.activeBranchId || "main";
      const context = `&branchId=${encodeURIComponent(branchId)}${sale.warehouseId ? `&warehouseId=${encodeURIComponent(sale.warehouseId)}` : ""}`;
      return `/sys/reportedocumentos?saleId=${sale.id}${context}`;
    }
    if (module.key === "purchases-detail" && column === "Documento" && canViewPurchases) {
      const number = String(row[column] || "");
      if (!number || number === "—") return undefined;
      const matches = reportState.records.filter(record => {
        if (record.module !== "purchases") return false;
        const branchId = String(record.data.branchId || "main"), warehouseId = String(record.data.warehouseId || "");
        const branchName = reportState.branches.find(branch => branch.id === branchId)?.name || "Sucursal principal";
        const warehouseName = reportState.warehouses.find(warehouse => warehouse.id === warehouseId)?.name || "Sin almacén registrado";
        const supplier = reportState.records.find(item => item.module === "suppliers" && item.id === Number(record.data.supplierId));
        const supplierName = String(record.data.supplierName || supplier?.data.name || "Proveedor");
        return String(record.data.number || "") === number && limaBusinessDate(String(record.data.date || "")) === String(row.Fecha || "").slice(0, 10)
          && String(record.data.documentType || "Compra") === String(row["C.Documento"] || "") && supplierName === String(row.Proveedor || "")
          && branchName === String(row.Sucursal || "") && warehouseName === String(row.Almacén || "");
      });
      if (matches.length !== 1) return undefined;
      const record = matches[0], branchId = String(record.data.branchId || "main"), warehouseId = String(record.data.warehouseId || "");
      const context = `&branchId=${encodeURIComponent(branchId)}${warehouseId ? `&warehouseId=${encodeURIComponent(warehouseId)}` : ""}`;
      return `/sys/${isAdmin ? "cuentasporpagar" : "gestiondecomprasdashboard"}?purchaseId=${record.id}${context}`;
    }
    return undefined;
  };
  const action = async (operation: "archive" | "restore", item: ModuleRecord) => {
    setBusy(true); setError(""); setNotice("");
    try { await onAction({ type: "module", module: module.key, operation, id: item.id, branchId: state.activeBranchId }); setNotice(operation === "archive" ? "Registro archivado." : "Registro restaurado."); if (module.key === "suppliers") setSupplierPage(1); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo completar la operación."); }
    finally { setBusy(false); }
  };
  const changeStatus = async (item: ModuleRecord, status: string) => {
    setBusy(true); setError(""); setNotice("");
    try { await onAction({ type: "module", module: module.key, operation: "transition", id: item.id, status, branchId: state.activeBranchId }); setNotice("Estado actualizado."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo cambiar el estado."); }
    finally { setBusy(false); }
  };
  const convertAppointment = async (item: ModuleRecord) => {
    setBusy(true); setError(""); setNotice("");
    try { await onAction({ type: "module", module: module.key, operation: "convertAppointment", id: item.id, branchId: state.activeBranchId }); setNotice("Cita convertida en una orden local del taller."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo convertir la cita."); }
    finally { setBusy(false); }
  };
  const convertProspect = async (item: ModuleRecord) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await onAction({ type: "module", module: "crm", operation: "convertProspect", id: item.id, branchId: state.activeBranchId });
      setNotice(`Cliente #${result.record?.data.convertedClientId} creado sin documento. Completa su ficha antes de emitir una factura.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo convertir el prospecto."); }
    finally { setBusy(false); }
  };
  const generateSupplierCode = () => {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const existingCodes = new Set(state.records.filter(item => item.module === "suppliers" && item.id !== editing?.id).map(item => String(item.data.code || "").trim().toUpperCase()));
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const bytes = crypto.getRandomValues(new Uint8Array(8));
      const code = [...bytes].map(byte => alphabet[byte % alphabet.length]).join("");
      if (!existingCodes.has(code)) {
        setSupplierCode(code);
        setError("");
        return;
      }
    }
    setError("No se pudo generar un código disponible. Inténtalo de nuevo.");
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const values = new FormData(event.currentTarget); const data: Record<string, JsonValue> = {};
    for (const field of module.fields) { const raw = values.get(field.key); data[field.key] = raw === null || raw === "" ? null : field.type === "number" || (field.ref && field.ref !== "branches") ? Number(raw) : String(raw); }
    if (["branches", "suppliers"].includes(module.key)) data.districtUbigeo = String(values.get("districtUbigeo") || "");
    if (module.key === "guides") {
      if (!guideLines.length || guideLines.some(line => !line.productId || !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0)) { setError("Agrega al menos un producto e indica una cantidad válida en cada línea."); return; }
      data.items = guideLines.map(line => ({ productId: Number(line.productId), quantity: Number(line.quantity) }));
    }
    setBusy(true); setError(""); setNotice("");
    try { await onAction({ type: "module", module: module.key, operation: "save", ...(editing ? { id: editing.id } : {}), branchId: state.activeBranchId, data }); setNotice(editing ? "Cambios guardados." : module.key === "workshop-appointments" ? "Cita agendada." : "Registro creado."); setEditing(null); setAdding(false); setSupplierCode(""); if (module.key === "suppliers") setSupplierPage(1); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar el registro."); }
    finally { setBusy(false); }
  };
  const report = module.kind === "report";
  const exchangeReportEnabled = module.key !== "exchange-report" || Boolean(state.settings.exchangeProfitReports?.[state.activeBranchId]);
  const integration = module.kind === "integration";
  const immutable = ["credit-notes", "debit-notes"].includes(module.key);
  return <section className="module-page">
    <header className="module-heading"><div className="module-heading-icon"><FileText size={22}/></div><div><p className="module-eyebrow">{module.group} · OPERACIÓN LOCAL</p><h1>{module.title}</h1><p>{module.description || (report ? "Consulta información disponible en esta instalación." : "Administra registros guardados en la base de datos local.")}</p></div><div className="module-heading-actions">{module.key === "yape" && <Link className="btn" href="/sys/avisospago/hoy">Yapes recibidos</Link>}{module.key === "yape-received" && <Link className="btn" href="/sys/avisospago">Celulares con Yape</Link>}{!report && !integration && module.fields.length > 0 && !archived && (!singletonSetting || !hasActiveSingletonSetting) && <button className="btn primary" onClick={() => { setEditing(null); setSupplierCode(""); setSupplierPage(1); setError(""); setGuideLines(module.key === "guides" ? [{ productId: "", quantity: "1" }] : []); setAdding(true); }}><Plus size={17}/>{module.key === "yape" ? "Registrar celular" : module.key === "guides" ? "Crear guía" : module.key === "workshop-appointments" ? "Agendar cita" : "Nuevo registro"}</button>}</div></header>
    {singletonSetting && hasActiveSingletonSetting && !archived && <p className="module-notice">Solo debe haber una configuración activa. Edita el registro existente o archívalo antes de crear otra.</p>}
    {module.key === "hotel-settings" && !archived && <><HotelQuickServices state={state} onAction={onAction} isAdmin={isAdmin}/><HotelOperationsSetting state={state} onAction={onAction} isAdmin={isAdmin}/><HotelTaxSetting state={state} onAction={onAction} isAdmin={isAdmin}/><CashShiftSetting state={state} onAction={onAction} isAdmin={isAdmin}/></>}
    {module.integration && !sireReport && <p className={`module-notice ${integration ? "integration" : ""}`}>{module.integration}</p>}
    {module.key === "summaries" && <DailyReceiptSummaryPreview key={`${state.activeBranchId}:${state.activeWarehouseId}:${summaryDate}`} state={state} date={summaryDate} onDateChange={setSummaryDate} onAction={onAction} canCreate={canCreateLocalSummary} canViewSales={canViewSales}/>}
    {module.key === "workshop-settings" && !archived && <WorkshopColumnsEditor key={state.activeBranchId} state={state} onAction={onAction} isAdmin={isAdmin}/>}
    {module.key === "workshop-appointments" && !archived && <section className="panel workshop-appointment-queue"><header><h2>Atención de citas</h2><span>{records.filter(item => item.status === "arrived").length} clientes presentes</span></header>{records.filter(item => item.status === "arrived").map(item => <article key={item.id}><div><strong>{stringify(item.data.clientName)} · {stringify(item.data.date)} {stringify(item.data.time)}</strong><small>{stringify(item.data.equipmentIdentifier) || "Equipo por registrar"} · {stringify(item.data.problem)}</small></div><button type="button" className="btn primary" disabled={busy || !Number(item.data.equipmentId || 0)} title={!Number(item.data.equipmentId || 0) ? "Registra el equipo antes de crear la orden." : "Convertir cita en una orden del taller"} onClick={() => void convertAppointment(item)}>Crear orden de taller</button></article>)}{records.filter(item => item.status === "converted").map(item => <article key={item.id}><div><strong>{stringify(item.data.clientName)} · cita convertida</strong><small>{stringify(item.data.problem)}</small></div>{Number(item.data.workshopOrderId || 0) > 0 ? <Link className="btn" href={workshopAppointmentOrderHref(item, state.activeBranchId)}>Abrir orden</Link> : <Link className="btn" href="/sys/taller">Abrir taller</Link>}</article>)}{!records.some(item => item.status === "arrived" || item.status === "converted") && <p className="muted">Cuando el cliente llegue, cambia el estado de la cita a «Llegó». Luego podrás crear la orden del taller desde aquí.</p>}</section>}
    {module.key === "print-settings" && <p className="module-notice">La configuración guardada se aplica al recibo local al imprimir. El color se escribe como código hexadecimal, por ejemplo #4F46E5.</p>}
    {notice && <p className="success-message" role="status">{notice}</p>}{error && <p className="error" role="alert">{error}</p>}
    {integration && module.key === "menu-import" && <MenuSpreadsheetImporter state={state} onAction={onAction}/>}
    {integration && module.key !== "menu-import" && <div className="panel module-integration"><span className="module-integration-mark">i</span><div><h2>Conexión externa no configurada</h2><p>Este módulo requiere credenciales y autorización propias del proveedor. Esta copia no reutiliza la sesión ni envía mensajes o documentos al sistema original.</p></div><Link className="btn" href="/sys/configuracion">Ver configuración</Link></div>}
    {report && isAdmin && operationalReport && <div className="panel module-report-toolbar">
      <label>Sucursal<select aria-label="Sucursal del reporte operativo" value={bookBranch} onChange={event => { setBookBranch(event.target.value); setReportWarehouseId("all"); }}><option value="all">Todas</option>{state.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
      {warehouseScopedReportKeys.has(module.key) && <label>Almacén<select aria-label="Almacén del reporte operativo" value={reportWarehouseId} onChange={event => setReportWarehouseId(event.target.value)}><option value="all">Todos los almacenes</option>{reportWarehouseOptions.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{state.branches.find(branch => branch.id === warehouse.branchId)?.name || "Sucursal"} · {warehouse.name}</option>)}</select></label>}
      <span>{activeReportScope}</span>
    </div>}
    {report && operationalReport && adminReportKey && !reportReady && !remoteReportError && <p className="module-notice" role="status">Cargando datos del alcance seleccionado…</p>}
    {report && operationalReport && adminReportKey && remoteReportError && <p className="error" role="alert">{remoteReportError}</p>}
    {report && operationalReport && (!adminReportKey || (reportReady && !remoteReportError)) && module.key === "workshop-report" && <WorkshopReport key={`${isAdmin ? remoteBranchId : state.activeBranchId}:${isAdmin ? remoteWarehouseId : state.activeWarehouseId}`} state={reportState} branchScope={isAdmin ? remoteBranchId : state.activeBranchId} warehouseScope={isAdmin ? remoteWarehouseId : state.activeWarehouseId}/>}
    {report && operationalReport && (!adminReportKey || (reportReady && !remoteReportError)) && module.key === "hotel-report" && <HotelReport state={reportState} branchScope={isAdmin ? remoteBranchId : state.activeBranchId}/>}
    {report && operationalReport && (!adminReportKey || (reportReady && !remoteReportError)) && module.key === "restaurant-report" && <RestaurantReport state={reportState} branchScope={isAdmin ? remoteBranchId : state.activeBranchId} warehouseScope={isAdmin ? remoteWarehouseId : state.activeWarehouseId}/>}
    {report && !["workshop-report", "hotel-report", "restaurant-report"].includes(module.key) && (exchangeReportEnabled ? <>
      {sireReport && <section className="module-sire-flow panel" aria-label="Flujo local de SIRE"><header><div><p className="module-eyebrow">Vista local</p><h2>Previsualización de registros locales</h2></div><span className="module-sire-status">Sin conector</span></header><ol><li aria-current="step"><span>01</span><div><strong>Selecciona ejercicio y periodo</strong><small>Revisa registros guardados en esta instalación.</small></div></li><li data-disabled="true"><span>02</span><div><strong>Solicitar número de ticket</strong><small>Deshabilitado hasta configurar una integración autorizada.</small></div></li><li data-disabled="true"><span>03</span><div><strong>Consultar propuesta</strong><small>No se consulta SUNAT ni se simula un ticket.</small></div></li></ol><p>Esta vista previa usa documentos locales. No ingresa credenciales SOL, no genera tickets y no equivale a la propuesta SIRE.</p></section>}
      {salesDetail && <div className="module-report-tabs" role="group" aria-label="Vista del reporte de ventas"><button className={salesDetailMode === "documents" ? "selected" : ""} aria-pressed={salesDetailMode === "documents"} onClick={() => setSalesDetailMode("documents")}>Documentos de Venta</button><button className={salesDetailMode === "items" ? "selected" : ""} aria-pressed={salesDetailMode === "items"} onClick={() => setSalesDetailMode("items")}>Detalle de Doc. Ventas</button></div>}
      {purchasesDetail && <div className="module-report-tabs" role="group" aria-label="Vista del reporte de compras"><button className={purchaseDetailMode === "documents" ? "selected" : ""} aria-pressed={purchaseDetailMode === "documents"} onClick={() => setPurchaseDetailMode("documents")}>Documentos de Compra</button><button className={purchaseDetailMode === "items" ? "selected" : ""} aria-pressed={purchaseDetailMode === "items"} onClick={() => setPurchaseDetailMode("items")}>Detalle de Doc. Compras</button></div>}
      <div className="panel module-report-toolbar">
        {module.key === "summaries" ? <span>Últimos siete días · Sucursal y almacén activos</span> : sireReport ? <>
          <label>Ejercicio<select aria-label="Ejercicio tributario local" value={sireYear} onChange={event => setSirePeriod(Number(event.target.value), sireMonth)}>{sireYears.map(year => <option key={year} value={year}>{year}</option>)}</select></label>
          <label>Periodo tributario<select aria-label="Periodo tributario local" value={sireMonth} onChange={event => setSirePeriod(sireYear, Number(event.target.value))}>{inventoryMonths.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}</select></label>
        </> : module.key === "permanent-inventory" ? <>
          <div className="module-report-tabs" role="group" aria-label="Período del inventario"><button className={inventoryPeriodMode === "month" ? "selected" : ""} aria-pressed={inventoryPeriodMode === "month"} onClick={() => setInventoryPeriod("month")}>Mes</button><button className={inventoryPeriodMode === "year" ? "selected" : ""} aria-pressed={inventoryPeriodMode === "year"} onClick={() => setInventoryPeriod("year")}>Año</button></div>
          <label>Elegir año<select aria-label="Elegir el año del inventario" value={inventoryYear} onChange={event => { const year = Number(event.target.value); setInventoryYear(year); setInventoryPeriod(inventoryPeriodMode, year); }}>{inventoryYears.map(year => <option key={year} value={year}>{year}</option>)}</select></label>
          {inventoryPeriodMode === "month" && <div className="module-report-months" role="group" aria-label="Mes del período">{inventoryMonths.map((month, index) => <button type="button" key={month} aria-pressed={inventoryMonth === index + 1} className={inventoryMonth === index + 1 ? "selected" : ""} onClick={() => { const selectedMonth = index + 1; setInventoryMonth(selectedMonth); setInventoryPeriod("month", inventoryYear, selectedMonth); }}>{month.slice(0, 3)}</button>)}</div>}
        </> : <>
          <label>Desde<input aria-label="Fecha desde" type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)}/></label>
          <label>Hasta<input aria-label="Fecha hasta" type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)}/></label>
        </>}
        {isAdmin && branchFilterReportKeys.has(module.key) && <label>Sucursal<select aria-label="Sucursal del reporte" value={bookBranch} onChange={event => { setBookBranch(event.target.value); setReportWarehouseId("all"); setDetailBranch(""); }}><option value="all">Todas</option>{state.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
        {isAdmin && warehouseScopedReportKeys.has(module.key) && <label>Almacén<select aria-label="Almacén del reporte" value={reportWarehouseId} onChange={event => { setReportWarehouseId(event.target.value); setDetailBranch(""); }}><option value="all">Todos los almacenes</option>{reportWarehouseOptions.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{state.branches.find(branch => branch.id === warehouse.branchId)?.name || "Sucursal"} · {warehouse.name}</option>)}</select></label>}
        {bookReport && <>
          {isAdmin && <label>Sucursal<select aria-label="Sucursal del libro" value={bookBranch} onChange={event => { setBookBranch(event.target.value); setReportWarehouseId("all"); }}><option value="all">Todas</option>{state.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
          {["sales-book", "sire-sales"].includes(module.key) ? <>
            <label>Tipo de comprobante<select aria-label="Tipo de comprobante del libro" value={bookDocumentType} onChange={event => setBookDocumentType(event.target.value)}><option value="">Todos</option><option value="01">Factura</option><option value="03">Boleta</option><option value="07">Nota de crédito</option><option value="08">Nota de débito</option><option value="77">Nota de venta</option></select></label>
            <label>Estado local<select aria-label="Estado local del libro de ventas" value={bookSaleStatus} onChange={event => setBookSaleStatus(event.target.value as BookFilters["saleStatus"])}><option value="all">Todos</option><option value="registered">Registrados</option><option value="cancelled">Anulados</option></select></label>
          </> : <>
            {module.key === "purchases-book" && <label>Buscar por fecha<select aria-label="Fecha para filtrar el libro de compras" value={bookPurchaseDateBasis} onChange={event => setBookPurchaseDateBasis(event.target.value as BookFilters["purchaseDateBasis"])}><option value="document">Fecha de emisión</option><option value="registration">Fecha de registro</option></select></label>}
            <label>Tipo de comprobante<select aria-label="Tipo de documento del libro de compras" value={bookDocumentType} onChange={event => setBookDocumentType(event.target.value)}><option value="">Todos</option>{[...new Set(reportState.records.filter(record => record.module === "purchases" && record.status === "received").map(record => String(record.data.documentType || "Compra")))].sort((a, b) => a.localeCompare(b, "es")).map(type => <option key={type} value={type}>{type}</option>)}</select></label>
          </>}
          <label>Moneda<select aria-label="Moneda del libro" value={bookCurrency} onChange={event => setBookCurrency(event.target.value)}><option value="">Todas</option><option value="PEN">PEN</option><option value="USD">USD</option></select></label>
        </>}
        {module.key === "permanent-inventory" && <label className="module-report-include-balances"><input type="checkbox" checked={includeInventoryBalancesEnabled} onChange={event => setIncludeInventoryBalancesEnabled(event.target.checked)}/> Incluir productos con saldo sin movimiento</label>}
        {module.key === "permanent-inventory" && <div className="module-report-tabs" role="group" aria-label="Registro del inventario"><button className={inventoryReportFormat === "12.1" ? "selected" : ""} aria-pressed={inventoryReportFormat === "12.1"} onClick={() => setInventoryReportFormat("12.1")}>12.1 Unidades</button><button className={inventoryReportFormat === "13.1" ? "selected" : ""} aria-pressed={inventoryReportFormat === "13.1"} onClick={() => setInventoryReportFormat("13.1")}>13.1 Valorizado</button><button className={inventoryReportFormat === "both" ? "selected" : ""} aria-pressed={inventoryReportFormat === "both"} onClick={() => setInventoryReportFormat("both")}>Los dos</button></div>}
        {rankReport && <>
          <label>Vendedor<select aria-label="Filtrar vendedor del ranking" value={rankFilters.seller} onChange={event => setRankFilters(current => ({ ...current, seller: event.target.value }))}><option value="">Todos</option>{rankSellers.map(item => <option key={item.value} value={item.value}>{item.name}</option>)}</select></label>
          <label>Sucursal<select aria-label="Filtrar sucursal del ranking" value={rankFilters.branch} onChange={event => { setRankFilters(current => ({ ...current, branch: event.target.value })); setReportWarehouseId("all"); }}><option value="">Todas</option>{state.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
          <label>Tipo comprobante<select aria-label="Filtrar tipo de comprobante del ranking" value={rankFilters.documentType} onChange={event => setRankFilters(current => ({ ...current, documentType: event.target.value }))}><option value="">Todos</option>{Object.entries(documentLabels).filter(([key]) => key !== "88").map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label>Estado local<select aria-label="Filtrar estado local" value={rankFilters.status} onChange={event => setRankFilters(current => ({ ...current, status: event.target.value }))}><option value="registered">Vigentes</option><option value="cancelled">Anulados</option><option value="all">Todos</option></select></label>
          <label>Top<select aria-label="Cantidad máxima del ranking" value={rankFilters.limit} onChange={event => setRankFilters(current => ({ ...current, limit: Number(event.target.value) }))}>{[10, 25, 50, 100].map(value => <option key={value} value={value}>Top {value}</option>)}</select></label>
          <label>Moneda<select aria-label="Moneda del reporte" value="PEN" disabled><option value="PEN">Soles (PEN)</option></select></label>
          {topClientsReport && <label>Cliente<select aria-label="Filtrar cliente del ranking" value={rankFilters.client} onChange={event => setRankFilters(current => ({ ...current, client: event.target.value }))}><option value="">Todos</option>{state.clients.map(client => <option key={client.id} value={client.id}>{client.name} · {client.document || "Sin documento"}</option>)}</select></label>}
          <label className="module-report-search"><Search size={16}/><input aria-label="Buscar en ranking" placeholder={topClientsReport ? "Buscar cliente…" : module.key === "top-sellers" ? "Buscar vendedor…" : "Buscar producto, código o marca…"} value={rankFilters.search} onChange={event => setRankFilters(current => ({ ...current, search: event.target.value }))}/></label>
        </>}
        {purchasesDetail && <label>Mostrar por<select aria-label="Mostrar compras por fecha" value={purchaseDateBasis} onChange={event => setPurchaseDateBasis(event.target.value)}><option value="document">Fecha del Documento</option><option value="registration">Fecha de Registro</option></select></label>}
        {detailedReport && <label className="module-report-search"><Search size={16}/><input aria-label="Buscar en reporte detallado" placeholder="Buscar documento, cliente, producto…" value={detailQuery} onChange={event => setDetailQuery(event.target.value)}/></label>}
        {detailedReport && <label>Tipo de comprobante<select aria-label="Filtrar tipo de documento" value={detailType} onChange={event => setDetailType(event.target.value)}><option value="">Todos</option>{detailTypes.map(value => <option key={value}>{value}</option>)}</select></label>}
        {salesDetail && <>
          <label>Vendedor<select aria-label="Filtrar vendedor" value={detailSeller} onChange={event => setDetailSeller(event.target.value)}><option value="">Todos</option>{detailSellers.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>Sucursal<select aria-label="Filtrar sucursal" value={detailBranch} onChange={event => setDetailBranch(event.target.value)}><option value="">Todas</option>{detailBranches.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>Estado<select aria-label="Filtrar estado de venta" value={detailStatus} onChange={event => setDetailStatus(event.target.value)}><option value="">Todos</option>{detailStatuses.map(value => <option key={value}>{value}</option>)}</select></label>
        </>}
        {purchasesDetail && <>
          <label>Sucursal<select aria-label="Filtrar sucursal de compra" value={detailBranch} onChange={event => setDetailBranch(event.target.value)}><option value="">Todas</option>{detailBranches.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>Proveedor<select aria-label="Filtrar proveedor" value={detailSupplier} onChange={event => setDetailSupplier(event.target.value)}><option value="">Todos</option>{detailSuppliers.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>Condición<select aria-label="Filtrar condición de pago" value={detailCondition} onChange={event => setDetailCondition(event.target.value)}><option value="">Todas</option>{[...new Set(rows.map(row => String(row.Condición || "")).filter(Boolean))].sort().map(value => <option key={value}>{value}</option>)}</select></label>
          <label>Estado<select aria-label="Filtrar estado de compra" value={detailStatus} onChange={event => setDetailStatus(event.target.value)}><option value="">Todos</option>{detailStatuses.map(value => <option key={value}>{value}</option>)}</select></label>
        </>}
        {detailedReport && <label>Moneda<select aria-label="Filtrar moneda" value={detailCurrency} onChange={event => setDetailCurrency(event.target.value)}><option value="">Todas</option>{[...new Set(rows.map(row => String(row.Moneda || "")).filter(Boolean))].map(value => <option key={value} value={value}>{value}</option>)}</select></label>}
        {module.key === "permanent-inventory" ? <button className="btn" onClick={() => void exportPermanentInventoryWorkbook(`inventario-permanente-local-${isoToday()}.xlsx`, filteredReport, inventoryReportFormat).catch(cause => setError(cause instanceof Error ? cause.message : "No se pudo exportar el libro de trabajo."))} disabled={!filteredReport.length}><FileSpreadsheet size={16}/> Exportar Excel de trabajo</button> : rankReport ? <button className="btn" onClick={() => void exportXlsx(`${module.key}-${isoToday()}.xlsx`, filteredReport, topClientsReport ? "Top clientes" : module.key === "top-sellers" ? "Top vendedores" : "Productos").catch(cause => setError(cause instanceof Error ? cause.message : "No se pudo exportar el Excel."))} disabled={!filteredReport.length}><FileSpreadsheet size={16}/> Exportar Excel</button> : bookReport ? <button className="btn" onClick={() => void exportBookWorkbook(`${module.key}-local-${from || "inicio"}-${to || isoToday()}.xlsx`, filteredReport, ["sales-book", "sire-sales"].includes(module.key) ? salesBookColumns : purchasesBookColumns, ["sales-book", "sire-sales"].includes(module.key) ? "Libro local ventas" : "Libro local compras", bookExportScope).catch(cause => setError(cause instanceof Error ? cause.message : "No se pudo exportar el libro local."))} disabled={!filteredReport.length}><FileSpreadsheet size={16}/> Exportar Excel local</button> : <button className="btn" onClick={() => exportCsv(`${module.key}-${isoToday()}.csv`, filteredReport)} disabled={!filteredReport.length}><ArrowDownToLine size={16}/> Exportar CSV</button>}
        <span role={adminReportKey && (!reportReady || remoteReportError) ? "status" : undefined}>{adminReportKey && remoteReportError ? remoteReportError : adminReportKey && !reportReady ? "Cargando alcance…" : `${filteredReport.length} filas · ${adminReportKey ? adminReportScope : "datos locales"}`}</span>
      </div>
      {rankProductMetrics && <section className="module-ranking-summary" aria-label="Resumen de productos"><article className="panel"><small>Ventas netas</small><strong>{money(rankProductMetrics.sales)}</strong></article><article className="panel"><small>Costo neto</small><strong>{rankProductMetrics.costsAvailable ? money(rankProductMetrics.cost) : "No guardado"}</strong></article><article className="panel"><small>Utilidad neta</small><strong>{rankProductMetrics.costsAvailable ? money(rankProductMetrics.profit) : "No guardado"}</strong></article></section>}
      <ReportTable rows={visibleReport} empty="No hay datos para los filtros seleccionados." getCellHref={reportCellHref}/>
      <p className="module-footnote">{rankReport ? "Ranking calculado con comprobantes locales en PEN. Si incluyes anulados, sus importes se muestran aparte y no se suman a ventas vigentes; el neto los resta. Los estados locales no equivalen a aceptado, pendiente o ticket SUNAT. Costos y utilidad solo aparecen si el costo quedó guardado en la venta; Kardex de costos aún no está enlazado a este reporte." : module.key === "yape-received" ? "Solo refleja ingresos Yape / Plin guardados en Caja Chica. No confirma transferencias recibidas fuera de la aplicación." : module.key === "permanent-inventory" ? "El Excel es una hoja de trabajo local con columnas 12.1/13.1; no genera ni valida el formato PLE oficial de SUNAT." : module.key === "summaries" ? "El resumen y su historial muestran boletas y borradores locales de la sucursal activa. Estados y totales locales no representan envío, ticket, CDR ni aceptación de SUNAT." : module.key === "sales-book" ? "Libro local de comprobantes y ajustes. Incluye anulaciones y notas enlazadas; los datos ausentes indican No guardado. No genera ni valida el Registro de Ventas oficial ni se envía a SUNAT." : module.key === "purchases-book" ? "Libro local de compras recibidas y notas. Descuentos/cargos globales no se distribuyen en bases fiscales. No genera ni valida el Registro de Compras oficial ni se envía a SUNAT." : sireReport ? "La previsualización resume registros locales del periodo. Los pasos de ticket y propuesta no están conectados; esta vista no consulta ni representa una propuesta oficial SIRE." : "Vista de consulta local. Los libros fiscales y SIRE requieren revisión y validación externa antes de usarse para declarar."}</p>
    </> : <div className="panel module-integration"><span className="module-integration-mark">i</span><div><h2>Reporte de utilidades sin activar</h2><p>El reporte es opcional por sucursal. Un administrador puede activarlo desde POS Divisas; la activación es permanente.</p></div><Link className="btn" href="/sys/posdivisas">Abrir POS Divisas</Link></div>)}
    {!report && !integration && <>
      <div className="panel module-toolbar">
        <label className="module-search"><Search size={17}/><input value={query} onChange={event => { setQuery(event.target.value); setSupplierPage(1); }} placeholder={"Buscar en " + module.title.toLowerCase() + "…"}/></label>
        <button className={"btn " + (archived ? "selected" : "")} onClick={() => { setArchived(!archived); setSupplierPage(1); setNotice(""); }}>{archived ? <RotateCcw size={16}/> : <Archive size={16}/>} {archived ? "Archivados" : "Ver archivados"}</button>
        {module.key === "suppliers" && <label className="supplier-page-size">Mostrar <select aria-label="Filas por página" value={supplierPageSize} onChange={event => { setSupplierPageSize(Number(event.target.value)); setSupplierPage(1); }}>{[10, 25, 50, 100].map(size => <option key={size} value={size}>{size}</option>)}</select></label>}
        <span>{records.length} registros</span>
      </div>
      <div className="panel table-wrap module-table-wrap"><table className="data-table">
        <thead><tr>
          {module.key === "suppliers" ? <>{supplierHeading("createdAt", "Fecha")}{supplierHeading("documentType", "Tipo de documento")}{supplierHeading("document", "N° documento")}{supplierHeading("code", "Código")}{supplierHeading("name", "Razón social / nombre completo")}{supplierHeading("status", "Estado")}<th>Acción</th></> : <>{module.fields.slice(0, 5).map(field => <th key={field.key}>{field.label}</th>)}{module.key === "guides" && <th>Productos</th>}{!module.fields.length && <th>Registro</th>}{immutable && <th>Nota local</th>}<th>Estado</th><th>Actualizado</th><th>Acciones</th></>}
        </tr></thead>
        <tbody>
          {visibleRecords.map(item => <tr key={item.id}>
            {module.key === "suppliers" ? <><td>{displayDate(item.createdAt)}</td><td>{stringify(item.data.documentType) || "—"}</td><td>{stringify(item.data.document) || "—"}</td><td>{stringify(item.data.code) || "—"}</td><td>{stringify(item.data.name) || "—"}</td></> : module.fields.slice(0, 5).map(field => <td key={field.key}>{field.ref ? referenceOptions(field.ref, state).find(option => option.value === item.data[field.key])?.label || stringify(item.data[field.key]) : field.key.toLowerCase().includes("amount") || field.key.toLowerCase().includes("cost") || field.key === "rate" ? money(Number(item.data[field.key] || 0)) : field.type === "date" ? displayDate(stringify(item.data[field.key])) : stringify(item.data[field.key]) || "—"}</td>)}
            {module.key === "guides" && <td>{Array.isArray(item.data.items) ? <><strong>{item.data.items.length} líneas</strong><small className="cell-subtext">{item.data.items.slice(0, 3).map(value => value && typeof value === "object" && !Array.isArray(value) ? String(value.name || "Producto") : "Producto").join(", ")}</small></> : "—"}</td>}
            {!module.fields.length && <td>#{item.id}</td>}
            {immutable && <td>{stringify(item.data.number) || "#" + item.id}</td>}
            {module.key === "suppliers" && <td><span className={"badge " + (item.status === "archived" ? "red" : ["active", "received", "ready", "available", "arrived", "converted"].includes(item.status) ? "green" : "amber")}>{statusLabels[item.status] || item.status}</span></td>}
            {module.key !== "suppliers" && <><td><span className={"badge " + (item.status === "archived" ? "red" : ["active", "received", "ready", "available", "arrived", "converted"].includes(item.status) ? "green" : "amber")}>{statusLabels[item.status] || item.status}</span></td><td>{displayDate(item.updatedAt)}</td></>}
            <td><div className="module-actions">
              {!immutable && !archived && module.fields.length > 0 && !["converted", "cancelled", "no-show"].includes(item.status) && !Number(item.data.convertedClientId || 0) && <button type="button" className="btn small" onClick={() => { setEditing(item); setSupplierCode(module.key === "suppliers" ? String(item.data.code || "") : ""); setSupplierPage(1); setError(""); setGuideLines(module.key === "guides" ? savedGuideLines(item) : []); setAdding(true); }}>Editar</button>}
              {module.key === "crm" && Number(item.data.convertedClientId || 0) > 0 && <span className="muted">Cliente #{Number(item.data.convertedClientId)} {state.clients.some(client => client.id === Number(item.data.convertedClientId)) && <Link href={`/sys/client?clientId=${Number(item.data.convertedClientId)}`}>Abrir ficha</Link>}</span>}
              {module.key === "crm" && item.status === "won" && !Number(item.data.convertedClientId || 0) && canConvertProspects && <button type="button" className="btn small" disabled={busy} onClick={() => void convertProspect(item)}>Crear cliente</button>}
              {!archived && module.statuses && module.statuses.length > 1 && <select className="module-status-select" aria-label={"Cambiar estado de " + module.title + " #" + item.id} value={item.status} disabled={busy || (module.key === "crm" && Number(item.data.convertedClientId || 0) > 0) || (module.key === "workshop-appointments" && ["converted", "cancelled", "no-show"].includes(item.status))} onChange={event => { if (event.target.value !== item.status) void changeStatus(item, event.target.value); }}>{(module.key === "workshop-appointments" ? appointmentTransitions[item.status] || [item.status] : module.statuses).map(status => <option key={status} value={status}>{statusLabels[status] || status}</option>)}</select>}
              {immutable ? <><button type="button" className="btn small" onClick={() => setPrinting(item)}><Printer size={14}/> Ver / imprimir</button><span className="muted">Inmutable</span></> : archived ? <button className="btn small" disabled={busy || (singletonSetting && hasActiveSingletonSetting)} title={singletonSetting && hasActiveSingletonSetting ? "Archiva la configuración activa antes de restaurar esta." : "Restaurar"} onClick={() => action("restore", item)}><RotateCcw size={14}/> Restaurar</button> : <button className="btn small" disabled={busy} onClick={() => action("archive", item)}><Archive size={14}/> Archivar</button>}
            </div></td>
          </tr>)}
          {!records.length && <tr><td colSpan={module.key === "suppliers" ? 7 : module.fields.slice(0, 5).length + (module.fields.length ? 3 : 4) + (immutable ? 1 : 0) + (module.key === "guides" ? 1 : 0)} className="module-empty">{archived ? "No hay registros archivados." : hasActiveSingletonSetting ? "No hay una configuración que coincida con esta búsqueda." : "Todavía no hay registros. Usa «Nuevo registro» para comenzar."}</td></tr>}
        </tbody>
      </table></div>
      {module.key === "suppliers" && <div className="supplier-pagination"><span>Mostrando {supplierRangeStart}–{supplierRangeEnd} de {supplierRecords.length} registros</span><div><button className="btn" type="button" disabled={supplierCurrentPage <= 1} onClick={() => setSupplierPage(page => Math.max(1, page - 1))}>Anterior</button><span>Página {supplierCurrentPage} de {supplierPageCount}</span><button className="btn" type="button" disabled={supplierCurrentPage >= supplierPageCount} onClick={() => setSupplierPage(page => Math.min(supplierPageCount, page + 1))}>Siguiente</button></div></div>}
    </>}
    {(adding || editing) && <div className="module-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) { setAdding(false); setEditing(null); } }}><section className="module-editor panel" role="dialog" aria-modal="true" aria-labelledby="module-editor-title"><header><div><p className="module-eyebrow">{module.title}</p><h2 id="module-editor-title">{editing ? "Editar registro" : module.key === "workshop-appointments" ? "Agendar cita" : "Nuevo registro"}</h2></div><button className="icon-button" type="button" disabled={busy} onClick={() => { setAdding(false); setEditing(null); }} aria-label="Cerrar"><X size={20}/></button></header><form onSubmit={save}><div className="module-form-grid">{module.fields.map(field => { const value = editing?.data[field.key]; const refs = referenceOptions(field.ref, state); const options = moduleFieldOptions(module, field, state, value); const fallback = module.key === "guides" ? ({ date: isoToday(), transferDate: isoToday(), reason: "Venta", documentType: "RUC", transport: "Privado", weightUnit: "Kilos (KGM)" } as Record<string, string>)[field.key] || "" : module.key === "workshop-appointments" ? ({ date: isoToday(), time: "09:00", durationMinutes: "30" } as Record<string, string>)[field.key] || "" : module.key === "workshop-settings" && field.key === "equipmentTypes" ? "Vehículo\nCelular\nComputadora\nElectrodoméstico\nOtro" : module.key === "workshop-settings" && field.key === "whatsappOnMove" ? "Encendido" : module.key === "workshop-settings" && field.key === "warrantyEnabled" ? "Apagado" : module.key === "workshop-settings" && field.key === "appointmentsEnabled" ? "Apagado" : module.key === "workshop-settings" && field.key === "warrantyDays" ? "30" : ""; if (field.key === "district" && ["branches", "suppliers"].includes(module.key)) return <UbigeoSelector key={field.key} label={field.label} fieldName="district" codeName="districtUbigeo" initialValue={stringify(value)} initialCode={stringify(editing?.data.districtUbigeo)}/>; return <label className={"field " + (field.type === "textarea" ? "module-span" : "")} key={field.key}>{field.label}{field.required ? " *" : ""}{field.type === "textarea" ? <textarea name={field.key} required={field.required} defaultValue={value === undefined ? fallback : stringify(value)} maxLength={2000}/> : field.type === "select" ? <select name={field.key} required={field.required} defaultValue={value === undefined ? fallback : stringify(value)}><option value="">Selecciona…</option>{options.map(option => <option key={option}>{option}</option>)}{field.ref && refs.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select> : module.key === "suppliers" && field.key === "code" ? <div className="supplier-code-control"><input name={field.key} value={supplierCode} onChange={event => setSupplierCode(event.target.value)} required maxLength={40}/><button className="btn" type="button" onClick={generateSupplierCode}><RotateCcw size={14}/>Generar</button></div> : <input name={field.key} type={field.type} required={field.required} min={field.min} max={field.max} step={module.key === "workshop-appointments" && field.key === "durationMinutes" ? 1 : field.type === "number" ? "0.01" : undefined} defaultValue={value === undefined ? fallback : stringify(value)} maxLength={field.type === "email" ? 250 : 500}/>}</label>; })}{module.key === "guides" && <GuideItemsEditor state={state} lines={guideLines} onChange={setGuideLines}/>}</div><footer><button type="button" className="btn" disabled={busy} onClick={() => { setAdding(false); setEditing(null); }}>Cancelar</button><button className="btn primary" disabled={busy}><Save size={16}/>{busy ? "Guardando…" : "Guardar borrador"}</button></footer></form></section></div>}
    {printing && <AdjustmentPrintDialog state={state} record={printing} onClose={() => setPrinting(null)}/>}
  </section>;
}

function normalizeMenuImportHeader(value: unknown) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").replace(/[^a-z0-9]+/g, " ").trim();
}

function MenuSpreadsheetImporter({ state, onAction }: { state: AppState; onAction: DispatchAction }) {
  const [rows, setRows] = useState<ProductInput[]>([]), [filename, setFilename] = useState(""), [menuName, setMenuName] = useState(""), [error, setError] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
  const branchName = state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal";
  const existingMenu = state.records.find(record => record.module === "menu" && record.data.kind !== "combo" && record.status !== "archived" && String(record.data.branchId || "main") === state.activeBranchId);
  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget, file = input.files?.[0];
    if (!file) return;
    setError(""); setNotice(""); setRows([]); setFilename("");
    try {
      if (!/\.(xlsx|csv)$/i.test(file.name)) throw new Error("Selecciona un archivo .xlsx o .csv.");
      if (file.size > 5_000_000) throw new Error("El archivo supera el máximo de 5 MB.");
      const isCsv = file.name.toLocaleLowerCase().endsWith(".csv"), XLSX = await import("xlsx");
      const workbook = XLSX.read(isCsv ? await file.text() : await file.arrayBuffer(), { type: isCsv ? "string" : "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error("El archivo no contiene hojas con productos.");
      const sourceRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true });
      if (sourceRows.length < 2) throw new Error("Agrega encabezados y al menos un producto.");
      const headers = sourceRows[0].map(normalizeMenuImportHeader);
      const column = (names: string[]) => headers.findIndex(header => names.includes(header));
      const columns = {
        code: column(["codigo", "code", "sku"]), name: column(["nombre", "producto", "name"]),
        category: column(["categoria", "category"]), unit: column(["unidad", "unidad de medida", "unit"]),
        price: column(["precio venta", "precio", "price"]), cost: column(["costo", "precio compra", "cost"]),
        stock: column(["stock inicial", "stock", "cantidad inicial"]),
      };
      if ([columns.code, columns.name, columns.price].some(index => index < 0)) throw new Error("Incluye las columnas Código, Nombre y Precio venta.");
      const categoryIds = new Map(state.categories.map(category => [normalizeMenuImportHeader(category.name), category.id]));
      const existingCodes = new Set(state.products.map(product => product.code.trim().toLocaleUpperCase("es")));
      const seenCodes = new Set<string>();
      const dataRows = sourceRows.slice(1).filter(row => row.some(value => String(value ?? "").trim()));
      if (!dataRows.length || dataRows.length > 200) throw new Error("El archivo debe incluir entre 1 y 200 filas con productos.");
      const imported = dataRows.map((row, index): ProductInput => {
        const rowNumber = index + 2;
        const read = (index: number) => index >= 0 ? String(row[index] ?? "").trim() : "";
        const code = read(columns.code), name = read(columns.name), normalizedCode = code.toLocaleUpperCase("es");
        if (!code || !name) throw new Error(`Fila ${rowNumber}: Código y Nombre son obligatorios.`);
        if (seenCodes.has(normalizedCode) || existingCodes.has(normalizedCode)) throw new Error(`Fila ${rowNumber}: el código ${code} ya está repetido o existe en el inventario.`);
        seenCodes.add(normalizedCode);
        const categoryName = read(columns.category), categoryId = categoryName ? categoryIds.get(normalizeMenuImportHeader(categoryName)) : null;
        if (categoryName && categoryId === undefined) throw new Error(`Fila ${rowNumber}: la categoría «${categoryName}» no existe en esta sucursal.`);
        const parseNumber = (value: string, label: string, required = false) => {
          if (!value) {
            if (required) throw new Error(`Fila ${rowNumber}: ${label} es obligatorio.`);
            return 0;
          }
          const parsed = Number(value.replace(/\s/g, "").replace(",", "."));
          if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`Fila ${rowNumber}: ${label} debe ser un número igual o mayor que cero.`);
          return parsed;
        };
        return {
          code, name, unit: read(columns.unit) || "Unidades", brand: "", categoryId: categoryId ?? null,
          price: parseNumber(read(columns.price), "Precio venta", true), minPrice: 0, cost: parseNumber(read(columns.cost), "Costo"),
          stock: parseNumber(read(columns.stock), "Stock inicial"), minStock: 0, taxType: "10", notes: "",
          managesBatches: false, batchCode: "", expiresAt: "", presentations: [], multiplePrices: false, priceOptions: [], customValues: {},
        };
      });
      setRows(imported); setFilename(file.name);
      setMenuName(current => String(existingMenu?.data.name || current.trim() || file.name.replace(/\.(xlsx|csv)$/i, "").replace(/[-_]+/g, " ").slice(0, 120)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo leer el archivo.");
    } finally { input.value = ""; }
  }
  async function importRows() {
    if (!rows.length || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await onAction({ type: "importRestaurantMenu", products: rows, menuName: menuName.trim() });
      const savedMenu = result.state.records.find(record => record.module === "menu" && record.data.kind !== "combo" && record.status !== "archived" && String(record.data.branchId || "main") === state.activeBranchId);
      const status = savedMenu?.status === "active" ? "activa en el POS" : "guardada como borrador; actívala en Carta Virtual";
      setNotice(`${rows.length} productos se agregaron a «${String(savedMenu?.data.name || menuName)}» en ${branchName}; la carta quedó ${status}.`);
      setRows([]); setFilename("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudieron importar los productos."); }
    finally { setBusy(false); }
  }
  async function downloadTemplate(format: "xlsx" | "csv") {
    const headers = [["Código", "Nombre", "Categoría", "Unidad", "Precio venta", "Costo", "Stock inicial"]];
    if (format === "xlsx") {
      const XLSX = await import("xlsx"), workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(headers), "Carta");
      XLSX.writeFile(workbook, "plantilla-importar-carta.xlsx");
      return;
    }
    const blob = new Blob(["\uFEFF" + headers[0].join(",") + "\r\n"], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob), anchor = document.createElement("a");
    anchor.href = url; anchor.download = "plantilla-importar-carta.csv"; anchor.click(); URL.revokeObjectURL(url);
  }
  return <section className="panel menu-import-panel">
    <div className="module-integration"><span className="module-integration-mark"><FileSpreadsheet size={18}/></span><div><h2>Importa productos directamente a la carta</h2><p>Excel/CSV crea productos en inventario y los agrega a la carta de esta sucursal en una sola operación. Una carta existente conserva su estado; si aún no hay, se crea como borrador. La extracción de foto o PDF con IA sigue requiriendo su proveedor.</p></div><Link className="btn" href="/sys/restaurantecarta">Abrir Carta Virtual</Link></div>
    {!existingMenu && <div className="module-toolbar"><label className="field">Nombre de la carta<input required maxLength={120} value={menuName} onChange={event => setMenuName(event.target.value)} placeholder="Por ejemplo, Carta principal"/></label></div>}
    <div className="module-toolbar"><label className="btn"><FileSpreadsheet size={16}/> Elegir Excel o CSV<input hidden type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" aria-label="Elegir Excel o CSV para importar la carta" onChange={event => void selectFile(event)}/></label><button type="button" className="btn" onClick={() => void downloadTemplate("xlsx")}><ArrowDownToLine size={16}/> Plantilla Excel</button><button type="button" className="btn" onClick={() => void downloadTemplate("csv")}><ArrowDownToLine size={16}/> Plantilla CSV</button><span>Máximo 200 filas · {branchName}</span></div>
    {error && <p className="error" role="alert">{error}</p>}{notice && <p className="success-message" role="status">{notice}</p>}
    {rows.length > 0 && <><p className="module-footnote">Archivo: <strong>{filename}</strong>. Se crearán productos con el stock indicado; si se omite, comienzan en cero. Carta destino: <strong>{String(existingMenu?.data.name || menuName)}</strong>. Vista previa de {Math.min(rows.length, 8)} de {rows.length}.</p><div className="panel table-wrap module-table-wrap"><table className="data-table"><thead><tr><th>Código</th><th>Producto</th><th>Categoría</th><th>Unidad</th><th>Precio</th><th>Stock inicial</th></tr></thead><tbody>{rows.slice(0, 8).map((product, index) => <tr key={`${product.code}-${index}`}><td>{product.code}</td><td>{product.name}</td><td>{state.categories.find(category => category.id === product.categoryId)?.name || "—"}</td><td>{product.unit}</td><td>{money(product.price)}</td><td>{product.stock}</td></tr>)}</tbody></table></div><button type="button" className="btn primary" disabled={busy || !String(existingMenu?.data.name || menuName).trim()} onClick={() => void importRows()}>{busy ? "Importando…" : `Importar ${rows.length} productos y agregarlos a la carta`}</button></>}
    <p className="module-footnote">Requiere permisos de edición de Inventario y «Crear o editar» en Restaurante. La operación guarda productos y carta localmente; no envía datos al proveedor original.</p>
  </section>;
}

function GuideItemsEditor({ state, lines, onChange }: { state: AppState; lines: GuideLineDraft[]; onChange: (lines: GuideLineDraft[]) => void }) {
  const products = state.products.filter(product => product.active && !product.system && !product.exchangeProduct && product.unit.toLowerCase() !== "servicio");
  const stockAtActiveBranch = (productId: number) => state.products.find(product => product.id === productId)?.branchInventory?.[state.activeBranchId]?.stock ?? state.products.find(product => product.id === productId)?.stock ?? 0;
  return <section className="guide-items-editor">
    <header><div><h3>Productos a trasladar</h3><p>El traslado entre sucursales moverá la cantidad indicada y conservará los lotes.</p></div><button type="button" className="btn" disabled={lines.length >= 300} onClick={() => onChange([...lines, { productId: "", quantity: "1" }])}><Plus size={16}/>Agregar producto</button></header>
    {!products.length && <p className="guide-items-empty">No hay productos activos disponibles en el inventario de esta sucursal.</p>}
    {lines.map((line, index) => {
      const product = products.find(item => String(item.id) === line.productId);
      return <div className="guide-item-row" key={index}>
        <label className="field">Producto<select required value={line.productId} onChange={event => onChange(lines.map((item, row) => row === index ? { ...item, productId: event.target.value } : item))}><option value="">Selecciona un producto</option>{products.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select>{product && <small>Disponible en esta sucursal: {stockAtActiveBranch(product.id)} {product.unit}</small>}</label>
        <label className="field">Cantidad<input type="number" required min="0.001" step="0.001" value={line.quantity} onChange={event => onChange(lines.map((item, row) => row === index ? { ...item, quantity: event.target.value } : item))}/></label>
        <button type="button" className="icon-button" aria-label={`Quitar producto ${index + 1}`} onClick={() => onChange(lines.filter((_, row) => row !== index))}><X size={18}/></button>
      </div>;
    })}
  </section>;
}

function DailyReceiptSummaryPreview({ state, date, onDateChange, onAction, canCreate, canViewSales }: { state: AppState; date: string; onDateChange: (date: string) => void; onAction: DispatchAction; canCreate: boolean; canViewSales: boolean }) {
  const sales = state.sales.filter(sale => sale.type === "03" && limaBusinessDate(sale.date) === date && String(sale.branchId || "main") === state.activeBranchId)
    .sort((a, b) => a.number.localeCompare(b.number, "es"));
  const activeSales = sales.filter(sale => sale.status !== "cancelled");
  const [selectedIds, setSelectedIds] = useState<number[]>(() => activeSales.map(sale => sale.id));
  const [query, setQuery] = useState("");
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(0);
  const [sortKey, setSortKey] = useState("Número");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [openDraftId, setOpenDraftId] = useState<number | null>(null);
  const today = isoToday(), startDate = shiftDay(today, -6);
  const branchName = state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal";
  const selectedSales = activeSales.filter(sale => selectedIds.includes(sale.id));
  const total = Math.round(activeSales.reduce((sum, sale) => sum + saleAmount(sale), 0) * 100) / 100;
  const tax = Math.round(activeSales.reduce((sum, sale) => sum + sale.tax, 0) * 100) / 100;
  const rows: ReportRow[] = sales.map(sale => {
    const [series, ...numberParts] = sale.number.split("-");
    return {
      Fecha: limaBusinessDate(sale.date), Tipo: "Boleta", Serie: series || "—",
      Número: numberParts.join("-") || sale.number, Cliente: sale.clientName,
      "Total PEN": saleAmount(sale), "IGV PEN": sale.tax,
      "Estado local": sale.status === "cancelled" ? "Anulada localmente" : "Vigente local",
    };
  });
  const filteredRows = rows.filter(row => Object.values(row).join(" ").toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const sortedRows = filteredRows.slice().sort((left, right) => {
    const leftValue = left[sortKey] ?? "", rightValue = right[sortKey] ?? "";
    const comparison = typeof leftValue === "number" && typeof rightValue === "number"
      ? leftValue - rightValue
      : String(leftValue).localeCompare(String(rightValue), "es", { numeric: true, sensitivity: "base" });
    return comparison * (sortDirection === "asc" ? 1 : -1);
  });
  const pageCount = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visibleRows = sortedRows.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const firstRow = sortedRows.length ? currentPage * pageSize + 1 : 0;
  const lastRow = Math.min((currentPage + 1) * pageSize, sortedRows.length);
  const sortByColumn = (column: string) => {
    if (sortKey === column) setSortDirection(direction => direction === "asc" ? "desc" : "asc");
    else { setSortKey(column); setSortDirection("asc"); }
    setPage(0);
  };
  const saveDraft = async () => {
    if (!selectedSales.length || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await onAction({ type: "module", module: "summaries", operation: "createLocalSummary", branchId: state.activeBranchId, warehouseId: state.activeWarehouseId, data: { date, saleIds: selectedSales.map(sale => sale.id) } });
      setNotice(`Borrador local #${result.record?.id} guardado.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar el borrador local."); }
    finally { setBusy(false); }
  };
  const localDrafts = state.records.filter(item => item.module === "summaries" && String(item.data.branchId || "main") === state.activeBranchId)
    .sort((a, b) => b.id - a.id);
  const openDraft = localDrafts.find(item => item.id === openDraftId);
  const draftRows: ReportRow[] = openDraft && Array.isArray(openDraft.data.receipts) ? openDraft.data.receipts.flatMap(receipt => {
    if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) return [];
    const data = receipt as Record<string, JsonValue>;
    return [{
      "ID local": typeof data.id === "number" ? data.id : "—",
      Boleta: typeof data.number === "string" ? data.number : "—",
      Fecha: typeof data.date === "string" ? limaBusinessDate(data.date) : "—",
      Cliente: typeof data.clientName === "string" ? data.clientName : "—",
      "Total PEN": typeof data.total === "number" ? data.total : 0,
      "IGV PEN": typeof data.tax === "number" ? data.tax : 0,
    }];
  }) : [];
  return <section className="panel module-summary-preview">
    <header><div><h2>Revisión local del resumen</h2><p>{branchName} · {displayDate(date)}</p></div><button type="button" className="btn" disabled={!filteredRows.length} onClick={() => exportCsv(`boletas-locales-${date}.csv`, filteredRows)}><ArrowDownToLine size={16}/> Exportar detalle local</button></header>
    <label className="module-summary-date">Fecha del día<input aria-label="Fecha para revisar boletas locales" type="date" min={startDate} max={today} value={date} onChange={event => { setPage(0); onDateChange(event.target.value); }}/></label>
    <div className="module-summary-metrics" aria-label="Totales locales de boletas">
      <article><small>Boletas vigentes locales</small><strong>{activeSales.length}</strong></article>
      <article><small>Total vigente</small><strong>{money(total)}</strong></article>
      <article><small>IGV registrado</small><strong>{money(tax)}</strong></article>
      <article><small>Anuladas localmente</small><strong>{sales.length - activeSales.length}</strong></article>
    </div>
    <p className="module-notice integration">Previsualización local de boletas emitidas en esta instalación. No crea un resumen fiscal, no asigna estados SUNAT y no envía información.</p>
    <div className="module-summary-table-toolbar"><label className="module-summary-search"><Search size={15}/><input aria-label="Buscar boletas locales" placeholder="Buscar fecha, serie, número o cliente…" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }}/></label><label className="module-summary-page-size">Mostrar <select aria-label="Filas de boletas por página" value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(0); }}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select> filas</label></div>
    <ReportTable columns={["Fecha", "Tipo", "Serie", "Número", "Cliente", "Total PEN", "IGV PEN", "Estado local"]} rows={visibleRows} empty="No hay boletas locales para esta sucursal y fecha." sortKey={sortKey} sortDirection={sortDirection} onSort={sortByColumn}/>
    <div className="module-summary-pagination" aria-live="polite"><span>Mostrando {firstRow}–{lastRow} de {filteredRows.length} comprobantes locales</span><div><button type="button" aria-label="Página anterior" disabled={currentPage === 0} onClick={() => setPage(value => Math.max(0, value - 1))}><ChevronLeft size={15}/></button><span>Página {currentPage + 1} de {pageCount}</span><button type="button" aria-label="Página siguiente" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))}><ChevronRight size={15}/></button></div></div>
    {canCreate && <section className="panel module-summary-draft">
      <header><div><h3>Preparar borrador local</h3><p>{selectedSales.length} de {activeSales.length} boletas vigentes seleccionadas</p></div><button type="button" className="btn primary" disabled={busy || !selectedSales.length} onClick={() => void saveDraft()}><Save size={16}/>{busy ? "Guardando…" : "Guardar borrador local"}</button></header>
      <p className="module-notice integration">Guarda una selección local e inmutable como base de trabajo. No genera XML, ticket ni CDR; tampoco envía datos a SUNAT ni cambia las boletas.</p>
      <div className="panel table-wrap module-table-wrap"><table className="data-table"><thead><tr><th><input type="checkbox" aria-label="Seleccionar todas las boletas vigentes" checked={activeSales.length > 0 && selectedSales.length === activeSales.length} onChange={() => setSelectedIds(selectedSales.length === activeSales.length ? [] : activeSales.map(sale => sale.id))}/></th><th>Boleta</th><th>Cliente</th><th>Total PEN</th></tr></thead><tbody>{activeSales.map(sale => <tr key={sale.id}><td><input type="checkbox" aria-label={`Seleccionar boleta ${sale.number}`} checked={selectedIds.includes(sale.id)} onChange={() => setSelectedIds(current => current.includes(sale.id) ? current.filter(id => id !== sale.id) : [...current, sale.id])}/></td><td>{sale.number}</td><td>{sale.clientName}</td><td>{reportMoney(saleAmount(sale), "PEN")}</td></tr>)}{!activeSales.length && <tr><td colSpan={4} className="module-empty">No hay boletas vigentes locales para preparar.</td></tr>}</tbody></table></div>
      {notice && <p className="success-message" role="status">{notice}</p>}{error && <p className="error" role="alert">{error}</p>}
    </section>}
    <section className="panel module-summary-draft">
      <h3>Borradores locales guardados</h3>
      <div className="panel table-wrap module-table-wrap"><table className="data-table"><thead><tr><th>Creado</th><th>Preparó</th><th>Fecha boletas</th><th>Sucursal</th><th>Boletas</th><th>Total PEN</th><th>IGV PEN</th><th>Estado</th><th>Detalle</th></tr></thead><tbody>{localDrafts.map(item => <tr key={item.id}><td>{displayDate(item.createdAt)}</td><td>{stringify(item.data.createdByName) || "—"}</td><td>{stringify(item.data.date)}</td><td>{branchName}</td><td>{Number(item.data.documentCount || 0)}</td><td>{reportMoney(Number(item.data.total || 0), "PEN")}</td><td>{reportMoney(Number(item.data.tax || 0), "PEN")}</td><td>Borrador local</td><td><button type="button" className="btn" aria-expanded={openDraftId === item.id} onClick={() => setOpenDraftId(current => current === item.id ? null : item.id)}>{openDraftId === item.id ? "Cerrar" : "Ver boletas"}</button></td></tr>)}{!localDrafts.length && <tr><td colSpan={9} className="module-empty">Todavía no hay borradores locales en esta sucursal.</td></tr>}</tbody></table></div>
      {openDraft && <section className="panel module-summary-snapshot"><header><div><h3>Borrador local #{openDraft.id}</h3><p>{stringify(openDraft.data.documentCount)} boletas · {displayDate(stringify(openDraft.data.date))}</p></div><button type="button" className="btn" disabled={!draftRows.length} onClick={() => exportCsv(`borrador-boletas-${openDraft.id}.csv`, draftRows)}><ArrowDownToLine size={16}/>Exportar detalle</button></header><div className="panel table-wrap module-table-wrap"><table className="data-table"><thead><tr><th>ID local</th><th>Boleta</th><th>Fecha</th><th>Cliente</th><th>Total PEN</th><th>IGV PEN</th></tr></thead><tbody>{draftRows.map(row => { const saleId = Number(row["ID local"]), saleNumber = String(row.Boleta || "—"), branchId = String(openDraft.data.branchId || state.activeBranchId), warehouseId = String(openDraft.data.warehouseId || state.activeWarehouseId); return <tr key={saleId}><td>{saleId}</td><td>{canViewSales && saleId > 0 ? <Link className="text-link" aria-label={`Abrir boleta ${saleNumber}`} href={`/sys/reportedocumentos?saleId=${saleId}&branchId=${encodeURIComponent(branchId)}&warehouseId=${encodeURIComponent(warehouseId)}`}>{saleNumber}</Link> : saleNumber}</td><td>{displayDate(String(row.Fecha || ""))}</td><td>{row.Cliente}</td><td>{reportMoney(Number(row["Total PEN"] || 0), "PEN")}</td><td>{reportMoney(Number(row["IGV PEN"] || 0), "PEN")}</td></tr>; })}{!draftRows.length && <tr><td colSpan={6} className="module-empty">El borrador no conserva detalle de boletas.</td></tr>}</tbody></table></div></section>}
    </section>
  </section>;
}

function ReportTable({ rows, empty, columns: fixedColumns, sortKey, sortDirection, onSort, getCellHref }: { rows: ReportRow[]; empty: string; columns?: string[]; sortKey?: string; sortDirection?: "asc" | "desc"; onSort?: (column: string) => void; getCellHref?: (row: ReportRow, column: string) => string | undefined }) {
  const columns = fixedColumns || [...new Set(rows.flatMap(row => Object.keys(row)))];
  return <div className="panel table-wrap module-table-wrap"><table className="data-table"><thead><tr>{columns.map(key => onSort ? <th key={key} aria-sort={sortKey === key ? sortDirection === "desc" ? "descending" : "ascending" : "none"}><button type="button" className="module-table-sort" onClick={() => onSort(key)}>{key}{sortKey === key ? <ArrowUp size={13} className={sortDirection === "desc" ? "rotated" : ""}/> : <span aria-hidden="true">↕</span>}</button></th> : <th key={key}>{key}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{columns.map(key => { const normalized = key.toLocaleLowerCase(); const monetary = key.includes("PEN") || normalized.includes("total") || normalized.includes("subtotal") || normalized.includes("sub total") || normalized === "igv" || normalized.includes(" igv") || normalized.startsWith("importe") || normalized.startsWith("precio") || normalized.startsWith("pagado") || normalized.startsWith("saldo") || normalized.includes("vuelto") || normalized.includes("efecto") || normalized.includes("valor") || normalized.includes("costo"); const date = normalized.includes("fecha") || normalized === "vencimiento"; const value = monetary ? typeof row[key] === "number" ? reportMoney(row[key], key.includes("PEN") ? "PEN" : String(row.Moneda || "PEN")) : row[key] ?? "—" : date ? displayDate(String(row[key] || "")) : row[key] ?? "—"; const href = getCellHref?.(row, key); return <td key={key}>{href ? <Link className="text-link" href={href}>{value}</Link> : value}</td>; })}</tr>)}{!rows.length && <tr><td colSpan={Math.max(columns.length, 1)} className="module-empty">{empty}</td></tr>}</tbody></table></div>;
}
