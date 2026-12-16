"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowDownLeft, ArrowLeft, ArrowRightLeft, ArrowUp, ArrowUpDown, ArrowUpRight, Banknote, Check, Download, FileSpreadsheet, FileText, History, PackageCheck, Plus, Printer, ReceiptText, Save, Search, Trash2, Truck, Wallet, X } from "lucide-react";
import { documentLabels, money, productTaxTypeOptions, purchaseAmountEffect, purchaseNetAdjustment, purchaseOpenBalance, purchaseOpenBalances, purchasePaymentMaxAmount, saleAmount, type Action, type AppState, type CashDashboardAdjustment, type CashDashboardData, type CashDashboardSale, type DispatchAction, type JsonValue, type ModuleRecord, type PayablesDashboardData, type PurchaseAuditData, type Sale, type SessionUser, type TaxType } from "@/lib/domain";
import { canPerformAction } from "@/lib/access-control";
import { limaBusinessDate } from "@/lib/business-date";
import "./business.css";

type PageProps = { state: AppState; onAction: DispatchAction };
type RouteQuery = Record<string, string>;
type PurchaseLine = { productId: number; quantity: number; cost: number; batchCode: string; expiresAt: string; code?: string; name?: string; unit?: string; subtotal?: number; tax?: number; total?: number; taxType?: TaxType; taxRate?: number; supplierCode?: string; supplierName?: string; supplierAliasConfirmed?: boolean };
type PurchaseImportUnmatched = { rowNumber: number; code: string; name: string; quantity: number; cost: number | null; batchCode: string; expiresAt: string };
type PurchaseImportPreview = { fileName: string; lines: PurchaseLine[]; unmatched: PurchaseImportUnmatched[]; savedAliases: { rowNumber: number; productId: number; code: string; name: string }[]; errors: string[]; notes: string[]; sourceRows: number };
type PurchaseImportColumns = { code: string; name: string; quantity: string; cost: string; batch: string; expires: string; taxType: string; taxRate: string };
type PurchaseImportSource = { fileName: string; sheets: { name: string; rows: string[][] }[]; sheetName: string; rows: string[][] };
type PurchaseXmlLine = { code: string; name: string; quantity: number; cost: number; taxType: TaxType; taxRate?: number };
type PurchaseXmlImport = { documentType: string; documentNumber: string; issueDate: string; currency: "PEN" | "USD"; supplierDocument: string; supplierName: string; lines: PurchaseXmlLine[]; taxRate?: number; modifiedDocumentType?: string; modifiedSeries?: string; modifiedNumber?: string; modifiedDate?: string; noteReasonCode: string; warnings: string[] };
type ModuleData = Record<string, JsonValue>;
type PurchasePaymentEntry = { paidAt: string; amount: number; documentAmount?: number; method: string; reference: string; kind: string; cashRecordId?: number };
type SupplierRucData = { ruc: string; razonSocial: string; direccion: string; ubigeo: string; distrito: string; provincia: string; departamento: string; estado: string; condicion: string; source: string };

async function lookupSupplierRuc(ruc: string): Promise<SupplierRucData> {
  const response = await fetch("/api/supplier-ruc", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ruc }), cache: "no-store" });
  let payload: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = await response.json();
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) payload = parsed as Record<string, unknown>;
  } catch { /* Error responses below use a safe fallback message. */ }
  if (!response.ok) throw new Error(typeof payload?.error === "string" ? payload.error : "No se pudo consultar el RUC.");
  const field = (key: keyof SupplierRucData) => typeof payload?.[key] === "string" ? payload[key] as string : "";
  const result: SupplierRucData = { ruc: field("ruc"), razonSocial: field("razonSocial"), direccion: field("direccion"), ubigeo: field("ubigeo"), distrito: field("distrito"), provincia: field("provincia"), departamento: field("departamento"), estado: field("estado"), condicion: field("condicion"), source: field("source") };
  if (result.ruc !== ruc || !result.razonSocial) throw new Error("El proveedor devolvió datos incompletos para este RUC.");
  return result;
}

const supplierRucLocation = (data: SupplierRucData) => [data.distrito, data.provincia, data.departamento].filter(Boolean).join(", ");
const supplierRucStatus = (data: SupplierRucData) => [data.estado && `Estado: ${data.estado}`, data.condicion && `condición: ${data.condicion}`].filter(Boolean).join(" · ");
const methods = ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"];
const purchaseDocumentTypes = ["Factura", "Boleta", "Orden de compra", "Otro documento", "Nota de Crédito", "Nota de Débito"];
const purchaseCreditReasons = ["Anulación de la operación", "Anulación por error en el RUC", "Corrección por error en la descripción", "Descuento global", "Descuento por ítem", "Devolución total", "Devolución por ítem", "Bonificación", "Disminución en el valor", "Otros Conceptos", "Modificación Fecha Crédito"];
const purchaseDebitReasons = ["Intereses por mora", "Aumento en el valor", "Penalidades/ otros conceptos"];
const supplierDocumentTypes = [
  { code: "0", label: "0. Otr.Doc." }, { code: "1", label: "1. D.N.I." }, { code: "4", label: "4. Carnet Extranjería" },
  { code: "6", label: "R.U.C." }, { code: "7", label: "7. Pasaporte" }, { code: "A", label: "A. Ced. Diplomática" },
  { code: "B", label: "B. OC.IDENT.PAIS.RESIDENCIA-NO.D" }, { code: "C", label: "C. TIN" }, { code: "D", label: "D. IN" },
];
const generateCatalogCode = () => Array.from({ length: 7 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
const supplierDocumentTypeCode = (value: string) => {
  const legacy: Record<string, string> = { "Otro documento": "0", Otro: "0", DNI: "1", "D.N.I.": "1", CE: "4", "Carnet Extranjería": "4", RUC: "6", "R.U.C.": "6", Pasaporte: "7" };
  const normalized = value.trim();
  return legacy[normalized] || (supplierDocumentTypes.some(type => type.code === normalized.toUpperCase()) ? normalized.toUpperCase() : "0");
};
const supplierDocumentTypeLabel = (value: string) => supplierDocumentTypes.find(type => type.code === supplierDocumentTypeCode(value))?.label.replace(/^[0-9A-D]+\.\s*/, "") || value;
const purchaseCreditStockReasons = new Set(["Anulación de la operación", "Devolución total", "Devolución por ítem"]);
type PurchaseTaxType = Extract<TaxType, "10" | "20" | "30">;
const purchaseTaxType = (value: TaxType | undefined): PurchaseTaxType => value === "20" || value === "30" ? value : "10";
const purchaseCurrency = (record: ModuleRecord): "PEN" | "USD" => stringOf(record, "currency") === "USD" ? "USD" : "PEN";
const purchaseRate = (record: ModuleRecord) => purchaseCurrency(record) === "USD" ? Math.max(0.0001, numberOf(record, "exchangeRate") || 1) : 1;
function purchaseDocumentAmount(record: ModuleRecord, key: string) {
  const documentKey = `document${key[0].toUpperCase()}${key.slice(1)}`;
  const saved = record.data[documentKey];
  if (typeof saved === "number") return saved;
  return numberOf(record, key) / purchaseRate(record);
}
const purchaseDocumentMoney = (record: ModuleRecord, key: string, penAmount?: number) => currencyMoney(penAmount === undefined ? purchaseDocumentAmount(record, key) : penAmount / purchaseRate(record), purchaseCurrency(record));
type PurchaseView = "cpe" | "orders" | "no-document";
type PurchaseSortKey = "date" | "number" | "supplier" | "status" | "currency" | "total" | "paid" | "balance" | "dueDate";
const isSupplierNote = (record: ModuleRecord) => ["Nota de Crédito", "Nota de Débito"].includes(stringOf(record, "documentType"));
const isPurchaseViewRecord = (record: ModuleRecord, view: PurchaseView) => {
  const type = stringOf(record, "documentType");
  if (view === "orders") return type === "Orden de compra";
  if (view === "no-document") return !type || type === "Otro documento";
  return ["Factura", "Boleta", "Nota de Crédito", "Nota de Débito"].includes(type);
};
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const monthStart = () => `${today().slice(0, 7)}-01`;
const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const numberOf = (record: ModuleRecord, key: string) => typeof record.data[key] === "number" ? record.data[key] as number : 0;
const stringOf = (record: ModuleRecord, key: string) => typeof record.data[key] === "string" ? record.data[key] as string : "";
const normalizeSearch = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("es");
const normalizeDocumentSearch = (value: string) => value.replace(/\D/g, "");
const dateOf = (record: ModuleRecord) => limaBusinessDate(stringOf(record, "date") || record.createdAt);
const dateLabel = (value: string) => value ? new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", dateStyle: "short" }).format(new Date(value.includes("T") ? value : `${value}T12:00:00-05:00`)) : "—";
const localDate = limaBusinessDate;
const isDateKey = (value: string | undefined) => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`)) && new Date(Date.parse(`${value}T12:00:00Z`)).toISOString().slice(0, 10) === value);
const inPeriod = (value: string, from: string, to: string) => (!from || value >= from) && (!to || value <= to);
const statusLabels: Record<string, string> = { draft: "Borrador", received: "Recibida", registered: "Registrado", archived: "Archivado", cancelled: "Anulado" };
const currencyMoney = (value: number, currency: string) => new Intl.NumberFormat("es-PE", { style: "currency", currency }).format(value);
const purchaseTaxLabel = (type: TaxType | undefined, rate: number) => purchaseTaxType(type) === "10" ? `Gravado · IGV ${rate}%` : purchaseTaxType(type) === "20" ? "Exonerado" : "Inafecto";

function parsePurchaseCsv(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, "");
  let delimiter = ";", quoted = false, commas = 0, semicolons = 0, tabs = 0;
  for (const character of text.slice(0, 4096)) {
    if (character === '"') quoted = !quoted;
    else if (!quoted && character === ",") commas += 1;
    else if (!quoted && character === ";") semicolons += 1;
    else if (!quoted && character === "\t") tabs += 1;
    else if (!quoted && (character === "\n" || character === "\r")) break;
  }
  if (commas > semicolons && commas >= tabs) delimiter = ",";
  else if (tabs > semicolons && tabs > commas) delimiter = "\t";
  const rows: string[][] = [], row: string[] = [];
  let cell = "", insideQuotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (insideQuotes && character === '"' && text[index + 1] === '"') { cell += '"'; index += 1; }
    else if (character === '"') insideQuotes = !insideQuotes;
    else if (!insideQuotes && character === delimiter) { row.push(cell.trim()); cell = ""; }
    else if (!insideQuotes && (character === "\n" || character === "\r")) {
      row.push(cell.trim()); cell = "";
      rows.push([...row]);
      row.length = 0;
      if (character === "\r" && text[index + 1] === "\n") index += 1;
    } else cell += character;
  }
  if (insideQuotes) throw new Error("El CSV contiene comillas sin cerrar.");
  row.push(cell.trim());
  if (row.some(value => value !== "")) rows.push([...row]);
  return rows;
}

function importHeader(value: string) { return normalizeSearch(value).replace(/[^a-z0-9]+/g, " ").trim(); }
function importTaxType(value: string): TaxType | null {
  const normalized = importHeader(value);
  if (["10", "1", "gravado", "afecto"].includes(normalized)) return "10";
  if (["20", "2", "exonerado"].includes(normalized)) return "20";
  if (["30", "3", "inafecto"].includes(normalized)) return "30";
  return null;
}

function importNumber(value: string): number | null {
  let text = value.replace(/[\sS\/$€£]/g, "");
  if (!text) return null;
  const comma = text.lastIndexOf(","), dot = text.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) text = comma > dot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  else if (comma >= 0) text = /,\d{1,3}$/.test(text) ? text.replace(",", ".") : text.replace(/,/g, "");
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function importDate(value: string): string {
  const text = value.trim();
  if (!text) return "";
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    const [, year, month, day] = iso;
    const date = new Date(Number(year), Number(month) - 1, Number(day));
    return date.getFullYear() === Number(year) && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day) ? text : "!";
  }
  const match = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (!match) return "!";
  const [, day, month, year] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  return date.getFullYear() === Number(year) && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day)
    ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : "!";
}

function xmlDescendants(parent: Element, name: string) { return Array.from(parent.getElementsByTagName("*")).filter(element => element.localName === name); }
function xmlDirectChild(parent: Element, name: string) { return Array.from(parent.children).find(element => element.localName === name); }
function xmlDirectText(parent: Element, name: string) { return xmlDirectChild(parent, name)?.textContent?.trim() || ""; }
function xmlText(parent: Element, name: string) { return xmlDescendants(parent, name)[0]?.textContent?.trim() || ""; }

function parsePurchaseUblXml(source: string): PurchaseXmlImport {
  if (/<!DOCTYPE/i.test(source)) throw new Error("El XML con declaración DOCTYPE no se puede importar.");
  const document = new DOMParser().parseFromString(source, "application/xml");
  if (Array.from(document.getElementsByTagName("*")).some(element => element.localName === "parsererror")) throw new Error("El archivo no contiene XML válido.");
  const root = document.documentElement, rootName = root.localName;
  const ublVersion = xmlDirectText(root, "UBLVersionID");
  if (ublVersion && !["2.0", "2.1"].includes(ublVersion)) throw new Error(`UBL ${ublVersion} no está soportado. Usa UBL 2.0 o 2.1.`);
  let documentType = "", lineElement = "", quantityElement = "";
  if (rootName === "Invoice") {
    const typeCode = xmlDirectText(root, "InvoiceTypeCode");
    if (typeCode === "01") documentType = "Factura";
    else if (typeCode === "03") documentType = "Boleta";
    else throw new Error(`El tipo de factura XML ${typeCode || "vacío"} no es compatible con compras.`);
    lineElement = "InvoiceLine"; quantityElement = "InvoicedQuantity";
  } else if (rootName === "CreditNote") { documentType = "Nota de Crédito"; lineElement = "CreditNoteLine"; quantityElement = "CreditedQuantity"; }
  else if (rootName === "DebitNote") { documentType = "Nota de Débito"; lineElement = "DebitNoteLine"; quantityElement = "DebitedQuantity"; }
  else throw new Error("El XML debe ser una factura, boleta, nota de crédito o nota de débito UBL.");

  const documentNumber = xmlDirectText(root, "ID"), issueDate = xmlDirectText(root, "IssueDate");
  if (!documentNumber) throw new Error("El XML no indica el número del documento.");
  if (importDate(issueDate) === "!") throw new Error("La fecha de emisión del XML no es válida.");
  const currency = xmlDirectText(root, "DocumentCurrencyCode") || "PEN";
  if (currency !== "PEN" && currency !== "USD") throw new Error(`La compra local no admite documentos en ${currency}. Usa PEN o USD.`);
  const supplierParty = xmlDescendants(root, "AccountingSupplierParty")[0];
  if (!supplierParty) throw new Error("El XML no contiene datos del proveedor.");
  const supplierDocument = xmlText(supplierParty, "CompanyID").replace(/\D/g, "");
  const supplierName = xmlText(supplierParty, "RegistrationName") || xmlText(supplierParty, "Name");
  if (supplierDocument.length !== 11) throw new Error("El RUC del proveedor no tiene 11 dígitos.");
  if (!supplierName) throw new Error("El XML no contiene la razón social del proveedor.");
  if (xmlDirectChild(root, "AllowanceCharge")) throw new Error("El XML contiene descuentos o cargos globales; registra ese documento manualmente para conservar sus importes.");
  const legalTotal = xmlDescendants(root, "LegalMonetaryTotal")[0];
  const documentCharge = legalTotal ? importNumber(xmlDirectText(legalTotal, "ChargeTotalAmount")) || 0 : 0;
  if (documentCharge > 0) throw new Error("El XML contiene otros cargos globales que este registro no puede distribuir entre productos.");

  const lineNodes = Array.from(root.children).filter(element => element.localName === lineElement);
  if (!lineNodes.length || lineNodes.length > 200) throw new Error("El XML debe tener entre 1 y 200 líneas de producto.");
  const lines: PurchaseXmlLine[] = [], taxRates = new Set<number>();
  for (const [index, line] of lineNodes.entries()) {
    const rowNumber = index + 1;
    const quantity = importNumber(xmlDirectText(line, quantityElement));
    const normalizedQuantity = quantity === null ? 0 : Math.round(quantity * 1000) / 1000;
    if (quantity === null || normalizedQuantity <= 0 || quantity > 1_000_000) throw new Error(`Línea ${rowNumber}: cantidad inválida en el XML.`);
    const item = xmlDescendants(line, "Item")[0];
    if (!item) throw new Error(`Línea ${rowNumber}: falta el detalle del producto.`);
    const sellerIdentification = xmlDescendants(item, "SellersItemIdentification")[0];
    const standardIdentification = xmlDescendants(item, "StandardItemIdentification")[0];
    const code = (sellerIdentification ? xmlDirectText(sellerIdentification, "ID") : "") || (standardIdentification ? xmlDirectText(standardIdentification, "ID") : "");
    const name = xmlText(item, "Description") || xmlText(item, "Name");
    if (!code && !name) throw new Error(`Línea ${rowNumber}: falta código y descripción del producto.`);
    const pricing = xmlDescendants(line, "AlternativeConditionPrice").find(price => xmlText(price, "PriceTypeCode") === "01");
    if (!pricing) throw new Error(`Línea ${rowNumber}: no contiene precio unitario con impuestos (tipo 01).`);
    if (xmlDirectChild(line, "AllowanceCharge")) throw new Error(`Línea ${rowNumber}: contiene descuento o cargo; registra el documento manualmente para conservar sus importes.`);
    const priceNode = xmlDescendants(pricing, "PriceAmount")[0];
    const cost = priceNode ? importNumber(priceNode.textContent || "") : null;
    if (cost === null || cost < 0 || cost > 1_000_000) throw new Error(`Línea ${rowNumber}: precio unitario inválido.`);
    const priceCurrency = priceNode?.getAttribute("currencyID");
    if (priceCurrency && priceCurrency !== currency) throw new Error(`Línea ${rowNumber}: la moneda del precio no coincide con el documento.`);
    const taxSubtotals = xmlDescendants(line, "TaxSubtotal");
    const igvSubtotals = taxSubtotals.filter(subtotal => {
      const scheme = xmlDescendants(subtotal, "TaxScheme")[0];
      return scheme && xmlDirectText(scheme, "ID") === "1000";
    });
    if (igvSubtotals.length !== 1) throw new Error(`Línea ${rowNumber}: no se pudo identificar una única afectación al IGV.`);
    const igvSubtotal = igvSubtotals[0];
    for (const subtotal of taxSubtotals) {
      const scheme = xmlDescendants(subtotal, "TaxScheme")[0], schemeId = scheme ? xmlDirectText(scheme, "ID") : "";
      const amount = importNumber(xmlDirectText(subtotal, "TaxAmount")) || 0;
      if (schemeId && schemeId !== "1000" && amount > 0) throw new Error(`Línea ${rowNumber}: contiene otro tributo además del IGV; revisa el documento manualmente.`);
    }
    const igvAmount = importNumber(xmlDirectText(igvSubtotal, "TaxAmount")) || 0;
    const taxCategory = xmlDescendants(igvSubtotal, "TaxCategory")[0];
    const exemptionCode = taxCategory ? xmlDirectText(taxCategory, "TaxExemptionReasonCode") : "";
    const categoryCode = taxCategory ? xmlDirectText(taxCategory, "ID") : "";
    const classification = exemptionCode[0] || ({ S: "1", E: "2", O: "3" } as Record<string, string>)[categoryCode] || "";
    const taxType = igvAmount > 0 || classification === "1" ? "10" : classification === "2" ? "20" : classification === "3" ? "30" : "";
    if (!taxType) throw new Error(`Línea ${rowNumber}: la categoría de IGV no es compatible con el inventario local.`);
    const taxableAmount = importNumber(xmlDirectText(igvSubtotal, "TaxableAmount")) || 0;
    const lineExtensionAmount = importNumber(xmlDirectText(line, "LineExtensionAmount"));
    if (lineExtensionAmount === null || lineExtensionAmount < 0 || Math.abs(round(cost * normalizedQuantity) - round(lineExtensionAmount + igvAmount)) > 0.05) throw new Error(`Línea ${rowNumber}: el precio con impuestos no coincide con la base e IGV del XML.`);
    const percentText = taxCategory ? xmlDirectText(taxCategory, "Percent") : "";
    const explicitRate = percentText ? importNumber(percentText) : null;
    const taxRate = taxType === "10" ? explicitRate ?? (taxableAmount > 0 && igvAmount > 0 ? round(igvAmount / taxableAmount * 100) : undefined) : undefined;
    if (taxType === "10" && taxRate === undefined) throw new Error(`Línea ${rowNumber}: falta la tasa IGV para calcular el costo gravado.`);
    if (taxRate !== undefined && taxRate !== 18 && taxRate !== 10.5) throw new Error(`Línea ${rowNumber}: la tasa de IGV ${taxRate}% no está soportada por la configuración local.`);
    if (taxRate !== undefined) taxRates.add(taxRate);
    lines.push({ code, name, quantity: normalizedQuantity, cost: round(cost), taxType: taxType as TaxType, ...(taxRate !== undefined ? { taxRate } : {}) });
  }
  const payable = legalTotal ? importNumber(xmlDirectText(legalTotal, "PayableAmount")) : null;
  const itemsTotal = lines.reduce((sum, line) => sum + Math.round(Math.round(line.cost * 100) * line.quantity), 0) / 100;
  if (payable !== null && Math.abs(round(itemsTotal) - round(payable)) > 0.05) throw new Error("La suma de líneas no coincide con el total por pagar del XML; puede haber cargos o descuentos no compatibles.");
  let reference: { modifiedDocumentType?: string; modifiedSeries?: string; modifiedNumber?: string; modifiedDate?: string } = {};
  if (documentType === "Nota de Crédito" || documentType === "Nota de Débito") {
    const billing = xmlDescendants(root, "BillingReference")[0], invoiceReference = billing ? xmlDescendants(billing, "InvoiceDocumentReference")[0] : undefined;
    if (invoiceReference) {
      const refNumber = xmlDirectText(invoiceReference, "ID"), parts = refNumber.split("-");
      const typeCode = xmlDirectText(invoiceReference, "DocumentTypeCode");
      reference = { modifiedDocumentType: typeCode === "03" ? "Boleta" : "Factura", modifiedSeries: parts.length > 1 ? parts.slice(0, -1).join("-") : "", modifiedNumber: parts.length > 1 ? parts.at(-1) || "" : refNumber, modifiedDate: xmlDirectText(invoiceReference, "IssueDate") };
    }
  }
  return { documentType, documentNumber, issueDate, currency: currency as "PEN" | "USD", supplierDocument, supplierName, lines, ...(taxRates.size === 1 ? { taxRate: [...taxRates][0] } : {}), ...reference, noteReasonCode: xmlText(root, "ResponseCode"), warnings: ["Lectura local: no se verifica la firma digital ni el estado de aceptación del comprobante.", "Revisa moneda, tipo de cambio, contado/crédito, abono y motivo de nota antes de guardar el borrador."] };
}

function detectPurchaseImportColumns(rawHeaders: string[]): PurchaseImportColumns {
  const headers = rawHeaders.map(importHeader);
  const findColumn = (names: string[]) => String(headers.findIndex(header => names.includes(header)));
  return {
    code: findColumn(["codigo", "codigo de producto", "sku", "code"]),
    name: findColumn(["producto", "nombre", "nombre del producto", "product"]),
    quantity: findColumn(["cantidad", "qty", "quantity"]),
    cost: findColumn(["costo", "costo unitario", "costo unitario con igv", "precio", "precio unitario", "precio unitario con igv", "unit cost", "unit price"]),
    batch: findColumn(["lote", "batch", "codigo de lote"]),
    expires: findColumn(["vencimiento", "fecha de vencimiento", "vence", "expiry", "expiration"]),
    taxType: findColumn(["afectacion igv", "tipo igv", "tipo de igv", "tax type"]),
    taxRate: findColumn(["tasa igv", "porcentaje igv", "igv rate", "tax rate"]),
  };
}

function preparePurchaseImport(rows: string[][], fileName: string, products: AppState["products"], columns: PurchaseImportColumns, requireBatch: boolean, requireExpiry: boolean, productMappings: Record<number, number> = {}, supplierAliases: ReadonlyMap<string, number | null> = new Map(), currency: "PEN" | "USD" = "PEN", exchangeRate = 1): PurchaseImportPreview {
  if (rows.length < 2) throw new Error("El archivo necesita encabezados y al menos una línea de producto.");
  const codeColumn = Number(columns.code), nameColumn = Number(columns.name), quantityColumn = Number(columns.quantity), costColumn = Number(columns.cost), batchColumn = Number(columns.batch), expiresColumn = Number(columns.expires), taxTypeColumn = Number(columns.taxType), taxRateColumn = Number(columns.taxRate);
  if (codeColumn < 0 && nameColumn < 0) throw new Error("Incluye una columna Código o Producto para enlazar con el inventario.");
  if (quantityColumn < 0) throw new Error("Falta la columna Cantidad.");
  if (rows.slice(1).filter(row => row.some(value => value.trim() !== "")).length > 200) throw new Error("El archivo puede incluir hasta 200 filas de productos.");
  const errors: string[] = [], notes: string[] = [], imported = new Map<string, PurchaseLine>(), unmatched: PurchaseImportUnmatched[] = [], savedAliases: PurchaseImportPreview["savedAliases"] = [];
  let sourceRows = 0;
  for (const [index, row] of rows.slice(1).entries()) {
    if (!row.some(value => value.trim())) continue;
    sourceRows += 1;
    const rowNumber = index + 2;
    const code = codeColumn >= 0 ? (row[codeColumn] || "").trim() : "";
    const name = nameColumn >= 0 ? (row[nameColumn] || "").trim() : "";
    const quantity = importNumber(row[quantityColumn] || "");
    const cost = costColumn >= 0 && (row[costColumn] || "").trim() ? importNumber(row[costColumn]) : null;
    const batchCode = batchColumn >= 0 ? (row[batchColumn] || "").trim() : "";
    const expiresAt = expiresColumn >= 0 ? importDate(row[expiresColumn] || "") : "";
    const rawTaxType = taxTypeColumn >= 0 ? (row[taxTypeColumn] || "").trim() : "";
    const importedTaxType = rawTaxType ? importTaxType(rawTaxType) : null;
    const rawTaxRate = taxRateColumn >= 0 ? (row[taxRateColumn] || "").trim() : "";
    const importedTaxRate = rawTaxRate ? importNumber(rawTaxRate) : null;
    if (quantity === null || quantity <= 0 || quantity > 1_000_000) { errors.push(`Fila ${rowNumber}: cantidad inválida para ${name || code || "producto"}.`); continue; }
    if (cost === null && costColumn >= 0 && (row[costColumn] || "").trim() || cost !== null && (cost < 0 || cost > 1_000_000)) { errors.push(`Fila ${rowNumber}: costo inválido para ${name || code || "producto"}.`); continue; }
    if (expiresAt === "!") { errors.push(`Fila ${rowNumber}: vencimiento inválido; usa AAAA-MM-DD o DD/MM/AAAA.`); continue; }
    if (rawTaxType && !importedTaxType) { errors.push(`Fila ${rowNumber}: afectación IGV inválida; usa 10, 20 o 30.`); continue; }
    if (rawTaxRate && (importedTaxRate === null || (importedTaxRate !== 18 && importedTaxRate !== 10.5))) { errors.push(`Fila ${rowNumber}: tasa IGV inválida; usa 18 o 10.5.`); continue; }
    const mappedId = productMappings[rowNumber];
    const aliasCodeId = code ? supplierAliases.get(`code:${importHeader(code)}`) : undefined;
    const aliasNameId = name ? supplierAliases.get(`name:${importHeader(name)}`) : undefined;
    const conflictingAliases = aliasCodeId !== undefined && aliasCodeId !== null && aliasNameId !== undefined && aliasNameId !== null && aliasCodeId !== aliasNameId;
    const aliasId = conflictingAliases ? null : aliasCodeId ?? aliasNameId;
    const aliasProduct = aliasId ? products.find(item => item.id === aliasId && item.active && !item.exchangeProduct) : undefined;
    const product = (mappedId ? products.find(item => item.id === mappedId && item.active && !item.exchangeProduct) : undefined)
      || aliasProduct
      || (code ? products.find(item => item.active && !item.exchangeProduct && importHeader(item.code) === importHeader(code)) : undefined)
      || (name ? products.find(item => item.active && !item.exchangeProduct && importHeader(item.name) === importHeader(name)) : undefined);
    if (!product) { unmatched.push({ rowNumber, code, name, quantity, cost, batchCode, expiresAt }); continue; }
    const unitCost = cost ?? (currency === "USD" ? product.cost / Math.max(exchangeRate, 0.0001) : product.cost);
    const effectiveTaxType = importedTaxType || purchaseTaxType(product.taxType);
    const effectiveTaxRate = importedTaxRate ?? undefined;
    if (product.managesBatches && requireBatch && !batchCode) { errors.push(`Fila ${rowNumber}: ${product.name} requiere lote.`); continue; }
    if (product.managesBatches && requireExpiry && !expiresAt) { errors.push(`Fila ${rowNumber}: ${product.name} requiere fecha de vencimiento.`); continue; }
    if (cost === null) notes.push(`Fila ${rowNumber}: se usó el costo actual del inventario (${currencyMoney(unitCost, currency)}).`);
    if (!mappedId && aliasProduct && product.id === aliasProduct.id) {
      savedAliases.push({ rowNumber, productId: product.id, code, name });
      notes.push(`Fila ${rowNumber}: se sugirió la asociación previa guardada para este proveedor.`);
    }
    const confirmsAlias = Boolean((mappedId || aliasProduct) && (code || name));
    if (confirmsAlias) notes.push(`Fila ${rowNumber}: la asociación elegida quedará guardada al recibir la compra.`);
    const line: PurchaseLine = { productId: product.id, quantity: Math.round(quantity * 1000) / 1000, cost: round(unitCost), batchCode, expiresAt, code: product.code, name: product.name, unit: product.unit, taxType: effectiveTaxType, ...(code ? { supplierCode: code } : {}), ...(name ? { supplierName: name } : {}), ...(confirmsAlias ? { supplierAliasConfirmed: true } : {}), ...(effectiveTaxRate !== undefined ? { taxRate: effectiveTaxRate } : {}) };
    const key = JSON.stringify([product.id, line.cost, batchCode, expiresAt, line.taxType, line.taxRate, line.supplierCode, line.supplierName, line.supplierAliasConfirmed]);
    const previous = imported.get(key);
    imported.set(key, previous ? { ...previous, quantity: Math.round((previous.quantity + line.quantity) * 1000) / 1000 } : line);
  }
  if (!sourceRows) throw new Error("El archivo no contiene filas de productos.");
  if (!imported.size && !errors.length) throw new Error("El archivo no contiene líneas válidas.");
  return { fileName, lines: [...imported.values()], unmatched, savedAliases, errors, notes: [...new Set(notes)], sourceRows };
}

function cashOrigin(state: AppState, record: ModuleRecord, isAdmin = false, canViewPurchases = isAdmin): { href?: string; label: string } {
  const sourceModule = stringOf(record, "sourceModule"), sourceId = numberOf(record, "sourceRecordId") || numberOf(record, "sourceId");
  const originLabel = stringOf(record, "originLabel");
  if (!sourceModule || !sourceId) return { label: "Manual" };
  const routes: Record<string, { route: string; label: string }> = {
    sales: { route: "reportedocumentos", label: "Venta" }, "sales-refund": { route: "reportedocumentos", label: "Anulación" },
    purchases: { route: "gestiondecomprasdashboard", label: "Compra" }, bookings: { route: "hotel", label: "Estadía" },
    workshop: { route: "taller", label: "Taller" }, orders: { route: "restaurantepedidos", label: "Pedido" },
    exchange: { route: "posdivisas", label: "Divisas" },
  };
  const source = routes[sourceModule];
  if (!source) return { label: `${sourceModule} #${sourceId}` };
  const canOpenPurchase = sourceModule !== "purchases" || canViewPurchases;
  const sourceBranchId = stringOf(record, "branchId"), sourceWarehouseId = stringOf(record, "sourceWarehouseId");
  const routeContext = isAdmin && sourceBranchId ? `&branchId=${encodeURIComponent(sourceBranchId)}${sourceWarehouseId ? `&warehouseId=${encodeURIComponent(sourceWarehouseId)}` : ""}` : "";
  const sale = ["sales", "sales-refund"].includes(sourceModule) ? state.sales.find(item => item.id === sourceId) : undefined;
  const sourceRecord = sale ? undefined : state.records.find(item => item.module === sourceModule && item.id === sourceId);
  const sourceHref = ["sales", "sales-refund"].includes(sourceModule) ? `/sys/${source.route}?saleId=${sourceId}${routeContext}`
    : sourceModule === "purchases" ? `${isAdmin ? "/sys/cuentasporpagar" : `/sys/${source.route}`}?purchaseId=${sourceId}${routeContext}`
      : sourceModule === "exchange" ? `/sys/${source.route}?exchangeId=${sourceId}${routeContext}`
        : sourceModule === "orders" ? `/sys/${source.route}?orderId=${sourceId}${routeContext}`
          : sourceModule === "bookings" ? `/sys/${source.route}?bookingId=${sourceId}${routeContext}`
            : sourceModule === "workshop" ? `/sys/${source.route}?workshopId=${sourceId}${routeContext}`
              : `/sys/${source.route}${routeContext ? `?${routeContext.slice(1)}` : ""}`;
  const remoteAdminSourceAvailable = isAdmin && record.data.sourceAvailable === true && Boolean(sourceBranchId);
  if (originLabel) {
    const branchMatches = !sourceBranchId || sourceBranchId === state.activeBranchId;
    const warehouseMatches = !sourceWarehouseId || sourceWarehouseId === state.activeWarehouseId;
    return { label: originLabel, ...(canOpenPurchase && ((branchMatches && warehouseMatches && (sale || sourceRecord)) || remoteAdminSourceAvailable) ? { href: sourceHref } : {}) };
  }
  const reference = sale?.number || (sourceRecord && typeof sourceRecord.data.number === "string" ? sourceRecord.data.number : `#${sourceId}`);
  // Use only receipts already authorized in this state; cash-only users may not
  // receive the Hotel/Taller record, but their payment links identify the receipt.
  const linkedReceipt = ["bookings", "workshop"].includes(sourceModule) ? state.sales.find(item =>
    String(item.branchId || "main") === (sourceBranchId || state.activeBranchId)
    && (item.id === Number(sourceRecord?.data.documentSaleId || 0) || item.payments?.some(payment => payment.cashRecordId === record.id))) : undefined;
  const receiptReference = linkedReceipt ? ` · ${linkedReceipt.number}` : "";
  const sourceLabel = sourceModule === "sales-refund" && stringOf(record, "reason").toLocaleLowerCase("es").startsWith("devolución por nota de crédito") ? "Devolución" : source.label;
  return { label: `${sourceLabel} ${reference}${receiptReference}`, ...(canOpenPurchase && (sale || sourceRecord) ? { href: sourceHref } : {}) };
}

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = "\uFEFF" + rows.map(row => row.map(value => {
    let cell = String(value);
    if (/^[\s]*[=+@-]/.test(cell) && typeof value === "string") cell = `'${cell}`;
    return `"${cell.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
}

function useOperation(onAction: DispatchAction) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const clear = useCallback(() => { setError(""); setSuccess(""); }, []);
  async function run(action: Action, message: string) {
    setBusy(true); setError(""); setSuccess("");
    try { const result = await onAction(action); setSuccess(message); return result; }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo completar la operación."); return null; }
    finally { setBusy(false); }
  }
  return { busy, error, success, run, setError, clear };
}

function ExchangeReceipt({ state, record }: { state: AppState; record: ModuleRecord }) {
  const branchId = String(record.data.branchId || state.activeBranchId || "main");
  const snapshot = record.data.businessSnapshot;
  const issuer = typeof snapshot === "object" && snapshot !== null && !Array.isArray(snapshot) ? {
    name: typeof snapshot.name === "string" ? snapshot.name : state.settings.name,
    document: typeof snapshot.document === "string" ? snapshot.document : state.settings.document,
    address: typeof snapshot.address === "string" ? snapshot.address : state.settings.address,
    phone: typeof snapshot.phone === "string" ? snapshot.phone : state.settings.phone,
    branchName: typeof snapshot.branchName === "string" ? snapshot.branchName : "",
    branchCode: typeof snapshot.branchCode === "string" ? snapshot.branchCode : "",
  } : state.settings;
  const receiptType = stringOf(record, "receiptType");
  const normalizedReceiptType = receiptType.toLocaleLowerCase("es");
  const documentType = normalizedReceiptType.includes("factura") ? "01" : normalizedReceiptType.includes("nota") ? "77" : "03";
  const designs = state.records.filter(item => item.module === "print-settings" && item.status !== "archived" && String(item.data.branchId || "main") === branchId && String(item.data.documentType || "03") === documentType);
  const papers = [...new Set(designs.map(item => item.data.paper === "Ticket 78 mm" ? "Ticket 78 mm" : "A4"))];
  const [paperChoice, setPaperChoice] = useState("");
  const selectedPaper = papers.includes(paperChoice as "A4" | "Ticket 78 mm") ? paperChoice : papers.includes("A4") ? "A4" : papers[0] || "";
  const printConfig = designs.find(item => (item.data.paper === "Ticket 78 mm" ? "Ticket 78 mm" : "A4") === selectedPaper)
    || (!designs.length ? state.records.find(item => item.module === "print-settings" && item.status !== "archived" && String(item.data.branchId || "main") === branchId && item.data.documentType === undefined) : undefined);
  const paper = (selectedPaper || printConfig?.data.paper) === "Ticket 78 mm" ? "ticket" : "a4";
  const templateKey = typeof printConfig?.data.templateKey === "string" ? printConfig.data.templateKey : "classic";
  const fontSize = typeof printConfig?.data.fontSize === "string" ? printConfig.data.fontSize : "normal";
  const configuredColor = typeof printConfig?.data.color === "string" && /^#[\da-f]{6}$/i.test(printConfig.data.color) ? printConfig.data.color : null;
  const receiptStyle = configuredColor ? { "--receipt-accent": configuredColor } as CSSProperties : undefined;
  const footer = typeof printConfig?.data.footer === "string" && printConfig.data.footer.trim() ? printConfig.data.footer.trim() : `Gracias por tu preferencia · ${issuer.name}`;
  const selectedIds = (value: unknown) => Array.isArray(value) ? value.filter((entry): entry is number => typeof entry === "number") : [];
  const bankIds = selectedIds(printConfig?.data.bankAccountIds);
  const banks = printConfig?.data.showBankAccounts === false ? [] : state.records.filter(item => item.module === "banks" && item.status !== "archived" && (!bankIds.length || bankIds.includes(item.id)));
  const walletIds = selectedIds(printConfig?.data.walletMethodIds).slice(0, 3);
  const qrs = printConfig?.data.showWalletQrs === true ? state.records.filter(item => item.module === "payment-terms" && item.status === "active" && item.data.qrAvailable === true && walletIds.includes(item.id)) : [];
  const images = Array.isArray(printConfig?.data.images) ? printConfig.data.images.filter((image): image is string => typeof image === "string" && image.startsWith("data:image/")) : [];
  const currency = stringOf(record, "currency") === "USD" ? "USD" : "EUR";
  const isPurchase = stringOf(record, "kind") === "Compra";
  const totalPen = round(numberOf(record, "amount") * numberOf(record, "rate"));
  return <>
    {papers.length > 1 && <div className="exchange-receipt-print-tools"><label className="field">Papel para imprimir<select value={selectedPaper} onChange={event => setPaperChoice(event.target.value)}>{papers.map(value => <option key={value}>{value}</option>)}</select></label></div>}
    <div className={`business-modal-body business-receipt exchange-receipt paper-${paper} template-${templateKey} font-${fontSize}`} style={receiptStyle}>
    <header className="exchange-receipt-heading"><div><h2>{issuer.name}</h2>{issuer.document && <p>RUC: {issuer.document}</p>}{issuer.address && <p>{issuer.address}</p>}{issuer.phone && <p>Teléfono: {issuer.phone}</p>}{"branchName" in issuer && branchId !== "main" && issuer.branchName && <p>{issuer.branchName} · {issuer.branchCode}</p>}</div><strong>{stringOf(record, "receiptType") || "Constancia local"}<b>{stringOf(record, "receiptNumber") || `Serie ${stringOf(record, "series") || "—"}`}</b></strong></header>
    {typeof printConfig?.data.topMessage === "string" && printConfig.data.topMessage.trim() && <p className="exchange-receipt-custom-message">{printConfig.data.topMessage}</p>}
    {images.length > 0 && <div className="exchange-receipt-images">{images.map((image, index) => <Image key={index} src={image} alt={`Imagen del diseño ${index + 1}`} width={220} height={120} unoptimized/>)}</div>}
    <p className="exchange-receipt-meta">Operación #{record.id} · {dateLabel(dateOf(record))}</p>
    {stringOf(record, "exchangeRateMode") === "Cotización externa" && <p className="exchange-receipt-meta">Cotización {stringOf(record, "exchangeRateSide")} · {stringOf(record, "exchangeRateSource")} · {stringOf(record, "exchangeRateProvider")} · {dateLabel(stringOf(record, "exchangeRateDate"))}</p>}
    {stringOf(record, "exchangeRateMode") === "Ingreso manual" && <p className="exchange-receipt-meta">Tipo de cambio ingresado manualmente.</p>}
    <dl className="business-detail-grid"><div><dt>Operación</dt><dd>{stringOf(record, "kind")}</dd></div><div><dt>Cliente</dt><dd>{stringOf(record, "clientName")}</dd></div><div><dt>Documento</dt><dd>{stringOf(record, "document") || "—"}</dd></div><div><dt>Divisa {isPurchase ? "recibida" : "entregada"}</dt><dd>{currencyMoney(numberOf(record, "amount"), currency)}</dd></div><div><dt>Tipo de cambio</dt><dd>{numberOf(record, "rate").toFixed(4)} PEN / {currency}</dd></div><div><dt>Equivalente</dt><dd>{money(totalPen)}</dd></div><div><dt>Condición</dt><dd>{stringOf(record, "paymentCondition") || "Contado"}</dd></div><div><dt>Medio de pago</dt><dd>{stringOf(record, "paymentMethod") || "Efectivo"}</dd></div><div><dt>{isPurchase ? "Soles entregados" : "Importe recibido"}</dt><dd>{money(numberOf(record, "receivedPen"))}</dd></div>{!isPurchase && <div><dt>Vuelto</dt><dd>{money(numberOf(record, "changePen"))}</dd></div>}</dl>
    {typeof printConfig?.data.detailMessage === "string" && printConfig.data.detailMessage.trim() && <p className="exchange-receipt-custom-message">{printConfig.data.detailMessage}</p>}
    {banks.length > 0 && <section className="exchange-receipt-payments"><h3>Cuentas para pago</h3>{banks.map(bank => <p key={bank.id}><strong>{String(bank.data.bank || "Banco")} · {String(bank.data.currency || "PEN")}</strong> · {String(bank.data.holder || "")} · {String(bank.data.account || "")}{bank.data.cci && ` · CCI ${String(bank.data.cci)}`}</p>)}</section>}
    {qrs.length > 0 && <section className="exchange-receipt-qrs"><h3>QR de pago</h3>{qrs.map(wallet => <article key={wallet.id}><Image src={`/api/payment-methods/${wallet.id}/qr`} alt={`QR de ${String(wallet.data.name || "billetera")}`} width={120} height={120} unoptimized/><strong>{String(wallet.data.name || wallet.data.walletBrand || "Billetera")}</strong></article>)}</section>}
    {typeof printConfig?.data.freeText === "string" && printConfig.data.freeText.trim() && <p className="exchange-receipt-custom-message">{printConfig.data.freeText}</p>}
    {typeof printConfig?.data.businessLegend === "string" && printConfig.data.businessLegend.trim() && <p className="exchange-receipt-legend">{printConfig.data.businessLegend}</p>}
    <p className="exchange-receipt-warning">Constancia interna local. No es un comprobante electrónico ni una transferencia de fondos.</p>
    <p className="exchange-receipt-footer">{footer}</p>
    </div>
  </>;
}

function Notice({ error, success }: { error: string; success?: string }) {
  return <>{error && <p role="alert" className="error">{error}</p>}{success && <p role="status" className="success-message">{success}</p>}</>;
}

function BusinessDialog({ title, children, onClose, busy = false, wide = false }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  return <dialog ref={dialog} className={`business-modal ${wide ? "business-modal-wide" : ""}`} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="business-modal-heading"><h2 id={titleId}>{title}</h2><button type="button" className="icon-button" aria-label="Cerrar diálogo" disabled={busy} onClick={onClose}><X size={20}/></button></header>{children}
  </dialog>;
}

function Stats({ items }: { items: { label: string; value: string; note?: string }[] }) {
  return <div className="business-stats">{items.map(item => <div className="panel" key={item.label}><small>{item.label}</small><strong>{item.value}</strong>{item.note && <span>{item.note}</span>}</div>)}</div>;
}

function Period({ from, to, setFrom, setTo }: { from: string; to: string; setFrom: (date: string) => void; setTo: (date: string) => void }) {
  return <><label className="field">Desde<input aria-label="Desde" type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)}/></label><label className="field">Hasta<input aria-label="Hasta" type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)}/></label></>;
}

function linesOf(record: ModuleRecord): PurchaseLine[] {
  if (!Array.isArray(record.data.items)) return [];
  const rate = purchaseRate(record);
  return record.data.items.filter((value): value is { [key: string]: JsonValue } => !!value && typeof value === "object" && !Array.isArray(value)).map(value => ({
    productId: Number(value.productId), quantity: Number(value.quantity), cost: typeof value.documentCost === "number" ? value.documentCost : Number(value.cost) / rate,
    batchCode: String(value.batchCode || ""), expiresAt: String(value.expiresAt || ""),
    code: typeof value.code === "string" ? value.code : undefined,
    name: typeof value.name === "string" ? value.name : undefined,
    unit: typeof value.unit === "string" ? value.unit : undefined,
    subtotal: typeof value.documentSubtotal === "number" ? value.documentSubtotal : typeof value.subtotal === "number" ? value.subtotal / rate : undefined,
    tax: typeof value.documentTax === "number" ? value.documentTax : typeof value.tax === "number" ? value.tax / rate : undefined,
    total: typeof value.documentTotal === "number" ? value.documentTotal : typeof value.total === "number" ? value.total / rate : undefined,
    taxType: value.taxType === "10" || value.taxType === "20" || value.taxType === "30" ? value.taxType : undefined,
    taxRate: typeof value.taxRate === "number" ? value.taxRate : undefined,
    supplierCode: typeof value.supplierCode === "string" ? value.supplierCode : undefined,
    supplierName: typeof value.supplierName === "string" ? value.supplierName : undefined,
    supplierAliasConfirmed: value.supplierAliasConfirmed === true,
  }));
}

function supplierProductAliases(records: ModuleRecord[], supplierId: number) {
  const aliases = new Map<string, { productId: number | null; confirmed: boolean }>();
  const add = (kind: "code" | "name", value: string | undefined, productId: number, confirmed: boolean) => {
    const normalized = value ? importHeader(value) : "";
    if (!normalized) return;
    const key = `${kind}:${normalized}`;
    const previous = aliases.get(key);
    if (confirmed) aliases.set(key, { productId, confirmed: true });
    else if (!previous) aliases.set(key, { productId, confirmed: false });
    else if (!previous.confirmed && previous.productId !== productId) aliases.set(key, { productId: null, confirmed: false });
  };
  const purchases = records.filter(purchase => purchase.module === "purchases" && purchase.status === "received" && numberOf(purchase, "supplierId") === supplierId && !isSupplierNote(purchase))
    .sort((left, right) => stringOf(left, "receivedAt").localeCompare(stringOf(right, "receivedAt")) || left.id - right.id);
  for (const purchase of purchases) {
    for (const line of linesOf(purchase)) {
      add("code", line.supplierCode, line.productId, line.supplierAliasConfirmed === true);
      add("name", line.supplierName, line.productId, line.supplierAliasConfirmed === true);
    }
  }
  return new Map([...aliases].map(([key, alias]) => [key, alias.productId]));
}

function paymentsOf(record: ModuleRecord): PurchasePaymentEntry[] {
  const rate = purchaseRate(record);
  if (!Array.isArray(record.data.paymentHistory) || record.data.paymentHistory.length === 0) {
    const priorPaid = numberOf(record, "paid");
    return record.status !== "draft" && priorPaid > 0 ? [{ paidAt: stringOf(record, "date"), amount: priorPaid, documentAmount: numberOf(record, "documentPaid") || priorPaid / rate, method: stringOf(record, "paymentMethod") || "No registrado", reference: "", kind: "Saldo previo sin detalle" }] : [];
  }
  return record.data.paymentHistory.filter((value): value is { [key: string]: JsonValue } => !!value && typeof value === "object" && !Array.isArray(value)).map(value => ({
    paidAt: typeof value.paidAt === "string" ? value.paidAt : "",
    amount: typeof value.amount === "number" ? value.amount : 0,
    documentAmount: typeof value.documentAmount === "number" ? value.documentAmount : (typeof value.amount === "number" ? value.amount / rate : 0),
    method: typeof value.method === "string" ? value.method : "",
    reference: typeof value.reference === "string" ? value.reference : "",
    kind: typeof value.kind === "string" ? value.kind : "Abono",
    cashRecordId: typeof value.cashRecordId === "number" ? value.cashRecordId : undefined,
  }));
}

function supplierName(state: AppState, purchase: ModuleRecord) {
  return stringOf(purchase, "supplierName") || state.records.find(record => record.module === "suppliers" && record.id === numberOf(purchase, "supplierId"))?.data.name?.toString() || "Proveedor";
}

function purchaseCondition(purchase: ModuleRecord) {
  return stringOf(purchase, "paymentCondition") || (stringOf(purchase, "dueDate") ? "Crédito" : "Contado");
}

function linkedRecordId(rawId: string | undefined, records: ModuleRecord[]) {
  const id = numericRecordId(rawId);
  return id !== null && records.some(record => record.id === id) ? id : null;
}

function numericRecordId(rawId: string | undefined) {
  if (!rawId || !/^\d+$/.test(rawId)) return null;
  const id = Number(rawId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function cashMovementHref(movementId: number, date: string, branchId: string, warehouseId = "") {
  return `/sys/cajachica?movementId=${movementId}${date ? `&date=${encodeURIComponent(date)}` : ""}&branch=${encodeURIComponent(branchId)}&branchId=${encodeURIComponent(branchId)}${warehouseId ? `&warehouseId=${encodeURIComponent(warehouseId)}` : ""}`;
}

function purchaseRecordHref(record: ModuleRecord, isAdmin: boolean, fallbackBranchId: string) {
  const branchId = String(record.data.branchId || fallbackBranchId || "main"), warehouseId = String(record.data.warehouseId || "");
  return `/sys/${isAdmin ? "cuentasporpagar" : "gestiondecomprasdashboard"}?purchaseId=${record.id}&branchId=${encodeURIComponent(branchId)}${warehouseId ? `&warehouseId=${encodeURIComponent(warehouseId)}` : ""}`;
}

export function BusinessPage({ moduleKey, state, onAction, currentUser, isAdmin = false, canViewReports = false, routeQuery = {} }: PageProps & { moduleKey: string; currentUser: SessionUser; isAdmin?: boolean; canViewReports?: boolean; routeQuery?: RouteQuery }) {
  const pathname = usePathname();
  const canEditProducts = canPerformAction(currentUser, { type: "saveProduct" });
  if (moduleKey === "purchases" && pathname.endsWith("/gestiondecompras/historial")) return <PurchaseAuditPage isAdmin={isAdmin}/>;
  if (moduleKey === "purchases") return <PurchasesPage key={`${moduleKey}:${routeQuery.purchaseId || ""}`} state={state} onAction={onAction} initialPurchaseId={routeQuery.purchaseId} isAdmin={isAdmin} canViewCash={isAdmin || currentUser.permissions.includes("cash")} canEditProducts={canEditProducts}/>;
  if (moduleKey === "payables") return <PurchasesPage key={`${moduleKey}:${routeQuery.purchaseId || ""}`} state={state} onAction={onAction} initialPurchaseId={routeQuery.purchaseId} payables isAdmin={isAdmin} canViewCash={isAdmin || currentUser.permissions.includes("cash")} canEditProducts={canEditProducts}/>;
  if (moduleKey === "cash") return <CashPage state={state} onAction={onAction} currentUser={currentUser} isAdmin={isAdmin} initialMovementId={routeQuery.movementId} initialMovementDate={routeQuery.date} initialMovementBranchId={routeQuery.branch}/>;
  if (moduleKey === "exchange") return <ExchangePage key={`${state.activeBranchId}-${state.activeWarehouseId}:${routeQuery.exchangeId || ""}`} state={state} onAction={onAction} initialExchangeId={routeQuery.exchangeId} isAdmin={isAdmin} canViewReports={canViewReports}/>;
  return null;
}

function PurchasesPage({ state, onAction, initialPurchaseId, payables = false, isAdmin = false, canViewCash, canEditProducts }: PageProps & { initialPurchaseId?: string; payables?: boolean; isAdmin?: boolean; canViewCash: boolean; canEditProducts: boolean }) {
  const pathname = usePathname();
  const [editing, setEditing] = useState<ModuleRecord | "new" | null>(() => pathname.includes("registrarcompra") ? "new" : null);
  const [selectedId, setSelectedId] = useState<number | null>(() => payables ? numericRecordId(initialPurchaseId) : linkedRecordId(initialPurchaseId, state.records.filter(record => record.module === "purchases")));
  const [confirmation, setConfirmation] = useState<{ record: ModuleRecord; operation: "receivePurchase" | "archive" } | null>(null);
  const [payment, setPayment] = useState<ModuleRecord | null>(null);
  const [query, setQuery] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("");
  const [documentFilter, setDocumentFilter] = useState("");
  const [creatorFilter, setCreatorFilter] = useState("");
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<PurchaseSortKey>(payables ? "dueDate" : "date");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">(payables ? "asc" : "desc");
  const [branchFilter, setBranchFilter] = useState(isAdmin && payables ? "all" : state.activeBranchId);
  const [warehouseFilter, setWarehouseFilter] = useState("all");
  const [consolidatedPayables, setConsolidatedPayables] = useState<PayablesDashboardData | null>(null);
  const [payablesLoading, setPayablesLoading] = useState(isAdmin && payables);
  const [payablesLoadError, setPayablesLoadError] = useState("");
  const [purchaseView, setPurchaseView] = useState<PurchaseView>("cpe");
  const [purchaseDateBasis, setPurchaseDateBasis] = useState<"document" | "registration">("document");
  const [from, setFrom] = useState(payables ? "" : monthStart);
  const [to, setTo] = useState(today);
  const [status, setStatus] = useState(payables ? "pending" : "all");
  const operation = useOperation(onAction);
  const loadConsolidatedPayables = useCallback(async () => {
    const response = await fetch("/api/payables-dashboard", { cache: "no-store" });
    const result = await response.json() as PayablesDashboardData & { error?: string };
    if (!response.ok) throw new Error(result.error || "No se pudo cargar el consolidado de Cuentas por Pagar.");
    return result;
  }, []);
  const refreshConsolidatedPayables = useCallback(async () => {
    setPayablesLoading(true); setPayablesLoadError("");
    try {
      setConsolidatedPayables(await loadConsolidatedPayables());
    } catch (error) {
      setConsolidatedPayables(null);
      setPayablesLoadError(error instanceof Error ? error.message : "No se pudo cargar el consolidado de Cuentas por Pagar.");
    } finally { setPayablesLoading(false); }
  }, [loadConsolidatedPayables]);
  useEffect(() => {
    if (!payables || !isAdmin) return;
    let active = true;
    void loadConsolidatedPayables().then(result => {
      if (!active) return;
      setConsolidatedPayables(result);
      setPayablesLoadError("");
      setPayablesLoading(false);
    }).catch(error => {
      if (!active) return;
      setConsolidatedPayables(null);
      setPayablesLoadError(error instanceof Error ? error.message : "No se pudo cargar el consolidado de Cuentas por Pagar.");
      setPayablesLoading(false);
    });
    return () => { active = false; };
  }, [isAdmin, loadConsolidatedPayables, payables, state]);
  const localPurchases = state.records.filter(record => record.module === "purchases");
  const allConsolidatedPurchases = consolidatedPayables?.records || [];
  const payableBranches = consolidatedPayables?.branches || state.branches;
  const payableWarehouses = isAdmin && payables ? consolidatedPayables?.warehouses || [] : state.warehouses;
  const availablePayableWarehouses = payableWarehouses.filter(warehouse => branchFilter === "all" || warehouse.branchId === branchFilter);
  const branchNames = new Map(payableBranches.map(branch => [branch.id, branch.name]));
  const purchases = payables && isAdmin
    ? allConsolidatedPurchases.filter(record => (branchFilter === "all" || String(record.data.branchId || "main") === branchFilter)
      && (warehouseFilter === "all" || String(record.data.warehouseId || "") === warehouseFilter))
    : localPurchases;
  const purchaseBalanceRecords = payables && isAdmin ? purchases : state.records;
  const purchaseBalances = useMemo(() => purchaseOpenBalances(purchaseBalanceRecords), [purchaseBalanceRecords]);
  const balanceOf = (record: ModuleRecord) => typeof record.data.openBalance === "number" ? record.data.openBalance : purchaseBalances.get(record.id) || 0;
  const payableAction: DispatchAction = async action => {
    const result = await onAction(action);
    if (payables && isAdmin) await refreshConsolidatedPayables();
    return result;
  };
  const supplierOptions = [...new Map(purchases.map(record => [numberOf(record, "supplierId"), supplierName(state, record)])).entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  const creatorOptions = [...new Set(purchases.map(record => stringOf(record, "createdByName") || "No registrado"))].sort((a, b) => a.localeCompare(b, "es"));
  const documentTypes = [...new Set([...purchaseDocumentTypes, ...purchases.map(record => stringOf(record, "documentType")).filter(Boolean)])];
  const current = purchases.find(record => record.id === selectedId);
  const purchaseHref = (record: ModuleRecord) => {
    const branchId = String(record.data.branchId || state.activeBranchId || "main");
    const warehouseId = String(record.data.warehouseId || "");
    return `/sys/cuentasporpagar?purchaseId=${record.id}&branchId=${encodeURIComponent(branchId)}${warehouseId ? `&warehouseId=${encodeURIComponent(warehouseId)}` : ""}`;
  };
  const paymentBranchId = payment ? String(payment.data.branchId || state.activeBranchId) : "";
  const paymentWarehouseId = payment ? String(payment.data.warehouseId || "") : "";
  const paymentBranchName = payment ? stringOf(payment, "branchName") || state.branches.find(branch => branch.id === paymentBranchId)?.name || "Sucursal" : "";
  const paymentWarehouseName = payment ? stringOf(payment, "warehouseName") || state.warehouses.find(warehouse => warehouse.id === paymentWarehouseId)?.name || "Almacén principal" : "";
  const detailState: AppState = consolidatedPayables ? { ...state, records: [...state.records.filter(record => record.module !== "purchases"), ...consolidatedPayables.records] } : state;
  const matchingRecords = purchases.filter(record => {
    if (payables && record.status !== "received") return false;
    if (supplierFilter && numberOf(record, "supplierId") !== Number(supplierFilter)) return false;
    if (creatorFilter && (stringOf(record, "createdByName") || "No registrado") !== creatorFilter) return false;
    if (documentFilter && stringOf(record, "documentType") !== documentFilter) return false;
    const balance = balanceOf(record);
    if (status === "pending" && (record.status !== "received" || balance <= 0)) return false;
    if (status === "paid" && (record.status !== "received" || balance !== 0 || (isSupplierNote(record) && numberOf(record, "adjustsPurchaseId") > 0))) return false;
    if (status === "credit" && (record.status !== "received" || balance >= 0)) return false;
    if (!["all", "paid", "pending", "credit"].includes(status) && record.status !== status) return false;
    const reportDate = purchaseDateBasis === "registration" ? localDate(record.createdAt) : dateOf(record);
    return inPeriod(reportDate, from, to) && `${stringOf(record, "number")} ${supplierName(state, record)}`.toLocaleLowerCase().includes(query.toLocaleLowerCase());
  });
  const purchaseViewCounts: Record<PurchaseView, number> = {
    cpe: matchingRecords.filter(record => isPurchaseViewRecord(record, "cpe")).length,
    orders: matchingRecords.filter(record => isPurchaseViewRecord(record, "orders")).length,
    "no-document": matchingRecords.filter(record => isPurchaseViewRecord(record, "no-document")).length,
  };
  const allRecords = payables ? matchingRecords : matchingRecords.filter(record => isPurchaseViewRecord(record, purchaseView));
  const sortedRecords = allRecords.toSorted((left, right) => {
    let comparison = 0;
    if (sortKey === "date") comparison = dateOf(left).localeCompare(dateOf(right));
    else if (sortKey === "number") comparison = stringOf(left, "number").localeCompare(stringOf(right, "number"), "es", { numeric: true, sensitivity: "base" });
    else if (sortKey === "supplier") comparison = supplierName(state, left).localeCompare(supplierName(state, right), "es", { numeric: true, sensitivity: "base" });
    else if (sortKey === "status") comparison = (statusLabels[left.status] || left.status).localeCompare(statusLabels[right.status] || right.status, "es", { sensitivity: "base" });
    else if (sortKey === "currency") comparison = purchaseCurrency(left).localeCompare(purchaseCurrency(right));
    else if (sortKey === "total") comparison = purchaseDocumentAmount(left, "total") - purchaseDocumentAmount(right, "total");
    else if (sortKey === "paid") comparison = purchaseDocumentAmount(left, "paid") - purchaseDocumentAmount(right, "paid");
    else if (sortKey === "balance") comparison = balanceOf(left) - balanceOf(right);
    else comparison = stringOf(left, "dueDate").localeCompare(stringOf(right, "dueDate"));
    return (sortDirection === "asc" ? comparison : -comparison) || right.id - left.id;
  });
  const pageCount = Math.max(1, Math.ceil(sortedRecords.length / pageSize));
  const activePage = Math.min(page, pageCount);
  const records = sortedRecords.slice((activePage - 1) * pageSize, activePage * pageSize);
  const showPayableBranch = payables && isAdmin && branchFilter === "all";
  const showPayableWarehouse = payables && isAdmin;
  const received = matchingRecords.filter(record => record.status === "received");
  const total = received.reduce((sum, record) => sum + Math.round(purchaseAmountEffect(record) * 100), 0) / 100;
  const debt = received.reduce((sum, record) => sum + Math.max(0, balanceOf(record)), 0);
  const supplierCredit = received.reduce((sum, record) => sum + Math.max(0, -balanceOf(record)), 0);
  const supplierTotals = new Map<number, { name: string; total: number }>();
  for (const record of received) {
    const id = numberOf(record, "supplierId"), previous = supplierTotals.get(id);
    supplierTotals.set(id, { name: supplierName(state, record), total: round((previous?.total || 0) + purchaseAmountEffect(record)) });
  }
  const topSupplier = [...supplierTotals.values()].sort((left, right) => right.total - left.total)[0];
  const activeWarehouseName = state.warehouses.find(warehouse => warehouse.id === state.activeWarehouseId)?.name || "Almacén principal";
  const incomingProductRows = matchingRecords.filter(record => record.status === "received" && !isSupplierNote(record)).flatMap(record => linesOf(record).flatMap(line => {
    const product = state.products.find(item => item.id === line.productId);
    if (!product || product.unit.toLocaleLowerCase("es") === "servicio" || line.quantity <= 0) return [];
    return [{
      "Fecha de ingreso": localDate(stringOf(record, "receivedAt")) || dateOf(record),
      Documento: `${stringOf(record, "documentType")} ${stringOf(record, "number")}`.trim(),
      Código: product.code,
      Producto: product.name,
      Unidad: product.unit,
      "Cantidad ingresada": line.quantity,
      "Precio de venta vigente": product.price,
      "Stock actual": product.stock,
      Almacén: activeWarehouseName,
    }];
  }));
  function exportRows() {
    const headers = ["Fecha", "Documento", "Proveedor", "Moneda", "T.C. PEN por unidad", "Fecha cotización", "Origen T.C.", "Condición de pago", "Estado", "Subtotal documento", "IGV documento", "Modo descuento", "Valor descuento documento", "Descuento documento", "Otros cargos documento", "Total documento", "Total PEN", "Efecto en saldo PEN", "Efecto pendiente PEN", "Pagado documento", "Pagado PEN", "Saldo pendiente PEN", "Vencimiento"];
    if (showPayableWarehouse) headers.unshift("Almacén");
    if (showPayableBranch) headers.unshift("Sucursal");
    const rows = sortedRecords.map(record => {
      const row = [dateOf(record), stringOf(record, "number"), supplierName(state, record), purchaseCurrency(record), purchaseRate(record), stringOf(record, "exchangeRateDate"), stringOf(record, "exchangeRateSource"), purchaseCondition(record), statusLabels[record.status] || record.status, purchaseDocumentAmount(record, "subtotal"), purchaseDocumentAmount(record, "tax"), stringOf(record, "discountMode") || "No guardado", numberOf(record, "documentDiscountValue") || numberOf(record, "discountValue"), numberOf(record, "documentDiscountAmount") || numberOf(record, "discountAmount"), numberOf(record, "documentOtherCharges") || numberOf(record, "otherCharges"), purchaseDocumentAmount(record, "total"), numberOf(record, "total"), purchaseAmountEffect(record), purchaseNetAdjustment(record), purchaseDocumentAmount(record, "paid"), numberOf(record, "paid"), balanceOf(record), stringOf(record, "dueDate")];
      const scope = [
        ...(showPayableBranch ? [String(record.data.branchName || branchNames.get(String(record.data.branchId || "main")) || "Sucursal")] : []),
        ...(showPayableWarehouse ? [String(record.data.warehouseName || "Almacén principal")] : []),
      ];
      return [...scope, ...row];
    });
    downloadCsv(`${payables ? "cuentas-por-pagar" : "compras"}-${today()}.csv`, [headers, ...rows]);
  }
  function chooseSort(key: PurchaseSortKey) { if (key === sortKey) setSortDirection(value => value === "asc" ? "desc" : "asc"); else { setSortKey(key); setSortDirection("asc"); } setPage(1); }
  function sortHeader(key: PurchaseSortKey, label: string) { const icon = sortKey !== key ? <ArrowUpDown size={12}/> : sortDirection === "asc" ? <ArrowUp size={12}/> : <ArrowDown size={12}/>; return <th aria-sort={sortKey === key ? sortDirection === "asc" ? "ascending" : "descending" : "none"}><button type="button" className="business-sort-button" onClick={() => chooseSort(key)}>{label}{icon}</button></th>; }
  async function exportIncomingProducts() {
    if (!incomingProductRows.length) return;
    const XLSX = await import("xlsx"), workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(incomingProductRows), "Nuevos ingresos");
    XLSX.writeFile(workbook, `nuevo-ingreso-productos-${today()}.xlsx`);
  }
  if (editing) return <PurchaseEditor key={editing === "new" ? "new" : editing.id} state={state} onAction={onAction} existing={editing === "new" ? undefined : editing} onClose={() => setEditing(null)}/>;
  return <section className="business-screen">
    <div className="page-heading"><div><h1>{payables ? "Cuentas por Pagar" : "Gestión de compras"}</h1><p className="muted">{payables ? "Abonos, saldos y vencimientos de tus compras recibidas." : "Registra compras, recibe mercadería y controla tus proveedores."}</p></div>{!payables && <div className="toolbar"><Link className="btn" href="/sys/gestiondecompras/historial"><History size={16}/> Historial</Link><Link className="btn" href="/sys/gestiondeproveedores"><Truck size={16}/> Proveedores</Link><button className="btn primary" onClick={() => setEditing("new")}><Plus size={17}/> Registrar compra</button></div>}</div>
    {!payables && <Stats items={[{ label: "Total comprado · PEN", value: money(total), note: "Equivalente normalizado de compras recibidas" }, { label: "Documentos", value: String(matchingRecords.length) }, { label: "Crédito por pagar · PEN", value: money(debt), note: `${money(supplierCredit)} a favor · consulta el filtro Saldo a favor` }, { label: "Top proveedor · PEN", value: topSupplier?.name || "—", note: topSupplier ? money(topSupplier.total) + " recibido" : "Sin compras en el período" }]}/>}
    <Notice error={operation.error} success={operation.success}/>
    {payables && isAdmin && payablesLoading && <p role="status" className="business-info">Actualizando cuentas de todas las sucursales…</p>}
    {payables && isAdmin && payablesLoadError && <Notice error={payablesLoadError}/>}
    <div className="panel business-filters">{payables && isAdmin && <><label className="field">Sucursal<select aria-label="Filtrar sucursal" value={branchFilter} onChange={event => { setBranchFilter(event.target.value); setWarehouseFilter("all"); setPage(1); }}><option value="all">Todas las sucursales</option>{payableBranches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label><label className="field">Almacén<select aria-label="Filtrar almacén" value={warehouseFilter} disabled={payablesLoading || !consolidatedPayables} onChange={event => { setWarehouseFilter(event.target.value); setPage(1); }}><option value="all">Todos los almacenes</option>{availablePayableWarehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{branchFilter === "all" ? `${payableBranches.find(branch => branch.id === warehouse.branchId)?.name || "Sucursal"} · ` : ""}{warehouse.name}</option>)}</select></label></>}<label className="field">Proveedor<select aria-label="Filtrar proveedor" value={supplierFilter} onChange={event => { setSupplierFilter(event.target.value); setPage(1); }}><option value="">Todos los proveedores</option>{supplierOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>{!payables && <label className="field">Usuario<select aria-label="Filtrar usuario" value={creatorFilter} onChange={event => { setCreatorFilter(event.target.value); setPage(1); }}><option value="">Todos</option>{creatorOptions.map(name => <option key={name} value={name}>{name}</option>)}</select></label>}{payables && <label className="field">Tipo Venta<select aria-label="Tipo Venta" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}><option value="pending">Pendientes de Pago</option><option value="credit">Saldo a favor</option><option value="paid">Saldadas</option><option value="all">Todas</option></select></label>}<label className="field">Tipo de documento<select aria-label="Filtrar tipo de documento" value={documentFilter} onChange={event => { setDocumentFilter(event.target.value); setPage(1); }}><option value="">Todos los documentos</option>{documentTypes.map(type => <option key={type} value={type}>{type}</option>)}</select></label></div>
    <div className="panel business-filters"><label className="business-search"><Search size={17}/><input placeholder="Busca por proveedor o serie-número…" aria-label="Buscar compras" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }}/></label><Period from={from} to={to} setFrom={value => { setFrom(value); setPage(1); }} setTo={value => { setTo(value); setPage(1); }}/>{!payables && <label className="field">Mostrar por<select aria-label="Mostrar compras por fecha" value={purchaseDateBasis} onChange={event => { setPurchaseDateBasis(event.target.value as "document" | "registration"); setPage(1); }}><option value="document">Fecha del documento</option><option value="registration">Fecha de registro</option></select></label>}{!payables && <label className="field">Estado<select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}><option value="all">Todos</option><option value="draft">Borradores</option><option value="received">Recibidas</option><option value="archived">Archivadas</option><option value="pending">Pendientes de pago</option><option value="credit">Saldo a favor</option><option value="paid">Saldadas</option></select></label>}<button className="btn" onClick={exportRows}><Download size={16}/> Exportar CSV</button>{!payables && <button className="btn" title="Excel sin costos: muestra precios de venta y stock actual" disabled={!incomingProductRows.length} onClick={() => void exportIncomingProducts()}><FileSpreadsheet size={16}/> Nuevo ingreso · Excel</button>}</div>
    {!payables && <div className="business-tabs" role="group" aria-label="Tipo de documento de compra"><button className={purchaseView === "cpe" ? "selected" : ""} aria-pressed={purchaseView === "cpe"} onClick={() => { setPurchaseView("cpe"); setPage(1); }}><FileText size={15}/> CPE de compra <span>{purchaseViewCounts.cpe}</span></button><button className={purchaseView === "orders" ? "selected" : ""} aria-pressed={purchaseView === "orders"} onClick={() => { setPurchaseView("orders"); setPage(1); }}><FileSpreadsheet size={15}/> Órdenes <span>{purchaseViewCounts.orders}</span></button><button className={purchaseView === "no-document" ? "selected" : ""} aria-pressed={purchaseView === "no-document"} onClick={() => { setPurchaseView("no-document"); setPage(1); }}><ReceiptText size={15}/> Sin documento <span>{purchaseViewCounts["no-document"]}</span></button></div>}
    <div className="panel table-wrap"><table className="data-table business-table"><thead><tr>{showPayableBranch && <th>Sucursal</th>}{showPayableWarehouse && <th>Almacén</th>}{sortHeader("date", "Fecha")}{sortHeader("number", "Documento")}{sortHeader("supplier", "Proveedor")}{sortHeader("status", "Estado")}{sortHeader("currency", "Moneda / T.C.")}{sortHeader("total", "Total del documento")}{sortHeader("paid", "Pagado · divisa del documento")}{sortHeader("balance", "Saldo / crédito PEN")}{sortHeader("dueDate", "Vencimiento")}<th>Acciones</th></tr></thead><tbody>{!records.length && <tr><td colSpan={showPayableBranch ? 12 : showPayableWarehouse ? 11 : 10} className="empty-cell">{payablesLoading && isAdmin ? "Cargando cuentas por pagar…" : "No hay compras para estos filtros."}{!payables && <div><button className="btn" onClick={() => setEditing("new")}><Plus size={15}/> Registrar primera compra</button></div>}</td></tr>}{records.map(record => { const balance = balanceOf(record); const adjustedId = Number(record.data.adjustsPurchaseId || 0); const adjustedPurchase = adjustedId ? purchases.find(item => item.id === adjustedId) : undefined; return <tr key={record.id}>{showPayableBranch && <td>{String(record.data.branchName || branchNames.get(String(record.data.branchId || "main")) || "Sucursal")}</td>}{showPayableWarehouse && <td>{String(record.data.warehouseName || "Almacén principal")}</td>}<td>{dateLabel(dateOf(record))}</td><td>{payables ? <Link className="business-text-button" href={purchaseHref(record)} aria-label={`Abrir compra ${stringOf(record, "number")}`}>{stringOf(record, "number")}</Link> : <button className="business-text-button" onClick={() => setSelectedId(record.id)}>{stringOf(record, "number")}</button>}<span className="cell-subtext">{stringOf(record, "documentType") || "Compra"}{adjustedPurchase && ` · Afecta ${stringOf(adjustedPurchase, "number")}`}</span></td><td>{supplierName(state, record)}</td><td><span className={`badge ${record.status === "received" ? "green" : record.status === "archived" ? "red" : "amber"}`}>{statusLabels[record.status] || record.status}</span></td><td>{purchaseCurrency(record)}{purchaseCurrency(record) === "USD" ? <small className="cell-subtext">T.C. {purchaseRate(record).toFixed(4)}</small> : null}</td><td>{purchaseDocumentMoney(record, "total")}</td><td>{purchaseDocumentMoney(record, "paid")}</td><td>{money(balance)}</td><td>{dateLabel(stringOf(record, "dueDate"))}</td><td><div className="business-row-actions"><button className="btn" onClick={() => setSelectedId(record.id)}>Ver</button>{record.status === "draft" && <><button className="btn" onClick={() => setEditing(record)}>Editar</button><button className="btn primary" disabled={operation.busy} onClick={() => setConfirmation({ record, operation: "receivePurchase" })}><PackageCheck size={15}/>{isSupplierNote(record) ? "Aplicar nota" : "Recibir"}</button><button className="icon-button" aria-label={`Archivar ${stringOf(record, "number")}`} onClick={() => setConfirmation({ record, operation: "archive" })}><Trash2 size={16}/></button></>}{record.status === "received" && balance > 0 && stringOf(record, "documentType") !== "Nota de Crédito" && <button className="btn primary" onClick={() => setPayment(record)}><Banknote size={15}/> Abonar</button>}{record.status === "archived" && <button className="btn" disabled={operation.busy} onClick={() => operation.run({ type: "module", module: "purchases", operation: "restore", id: record.id }, "Borrador restaurado.")}>Restaurar</button>}</div></td></tr>; })}</tbody></table></div>
    <div className="panel business-table-footer"><label>Mostrar<select aria-label="Registros por página" value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label><span>{allRecords.length ? `${(activePage - 1) * pageSize + 1}–${Math.min(activePage * pageSize, allRecords.length)} de ${allRecords.length}` : "0 registros"}</span><div><button type="button" className="btn" aria-label="Página anterior" disabled={activePage <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>Anterior</button><span>Página {activePage} de {pageCount}</span><button type="button" className="btn" aria-label="Página siguiente" disabled={activePage >= pageCount} onClick={() => setPage(value => Math.min(pageCount, value + 1))}>Siguiente</button></div></div>
    <p className="business-footnote">El borrador no modifica el inventario. Recibir la compra registra el ingreso y sus lotes una sola vez.</p>
    {current && <PurchaseDetail record={current} state={detailState} isAdmin={isAdmin} canViewCash={canViewCash} canEditProducts={canEditProducts} onClose={() => setSelectedId(null)}/>}
    {confirmation && <BusinessDialog title={confirmation.operation === "receivePurchase" ? (isSupplierNote(confirmation.record) ? "Aplicar nota de proveedor" : "Recibir compra") : "Archivar borrador"} busy={operation.busy} onClose={() => setConfirmation(null)}><div className="business-modal-body"><p>{confirmation.operation === "receivePurchase" ? isSupplierNote(confirmation.record) ? `La nota ${stringOf(confirmation.record, "number")} ajustará el saldo ${Number(confirmation.record.data.adjustsPurchaseId || 0) ? `de la compra ${stringOf(purchases.find(item => item.id === Number(confirmation.record.data.adjustsPurchaseId)) || confirmation.record, "number")}` : "del proveedor"}. ${stringOf(confirmation.record, "documentType") === "Nota de Crédito" && purchaseCreditReasons.slice(0, 1).concat(purchaseCreditReasons.slice(5, 7)).includes(stringOf(confirmation.record, "noteReason")) ? "El motivo descuenta sus productos del inventario." : "El inventario no cambiará."}` : `Se ingresarán ${linesOf(confirmation.record).length} líneas de ${stringOf(confirmation.record, "number")} al inventario. La compra quedará cerrada para edición.` : "El borrador se ocultará de la operación. Puedes restaurarlo desde el filtro Archivadas."}</p><Notice error={operation.error}/></div><footer className="business-modal-footer"><button className="btn" disabled={operation.busy} onClick={() => setConfirmation(null)}>Cancelar</button><button className="btn primary" disabled={operation.busy} onClick={async () => { const result = await operation.run({ type: "module", module: "purchases", operation: confirmation.operation, id: confirmation.record.id }, confirmation.operation === "receivePurchase" ? isSupplierNote(confirmation.record) ? "Nota de proveedor aplicada." : "Compra recibida. Inventario actualizado." : "Borrador archivado."); if (result) setConfirmation(null); }}>{operation.busy ? "Guardando…" : "Confirmar"}</button></footer></BusinessDialog>}
    {payment && <PurchasePayment record={purchases.find(record => record.id === payment.id) || payment} records={purchases} onAction={payableAction} onClose={() => setPayment(null)} branchId={paymentBranchId} warehouseId={paymentWarehouseId} branchName={paymentBranchName} warehouseName={paymentWarehouseName} balanceOverride={balanceOf(payment)}/>}
  </section>;
}

function PurchaseAuditPage({ isAdmin }: { isAdmin: boolean }) {
  const [data, setData] = useState<PurchaseAuditData | null>(null);
  const [loading, setLoading] = useState(isAdmin);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [branchId, setBranchId] = useState("all");
  const [warehouseId, setWarehouseId] = useState("all");
  const [page, setPage] = useState(1);
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    const params = new URLSearchParams({ branchId, warehouseId });
    void fetch(`/api/purchases-audit?${params.toString()}`, { cache: "no-store" }).then(async response => {
      const result = await response.json() as PurchaseAuditData & { error?: string };
      if (!response.ok) throw new Error(result.error || "No se pudo cargar el historial de compras.");
      if (active) { setData(result); setError(""); }
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : "No se pudo cargar el historial de compras.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isAdmin, branchId, warehouseId]);
  const events = (data?.events || []).filter(event => {
    if (branchId !== "all" && event.branchId !== branchId) return false;
    if (warehouseId !== "all" && event.warehouseId !== warehouseId) return false;
    const haystack = `${event.recordNumber} ${event.recordModule} ${event.actorName} ${event.action} ${event.details} ${event.branchName} ${event.warehouseName}`.toLocaleLowerCase("es");
    return haystack.includes(query.trim().toLocaleLowerCase("es"));
  });
  const pageSize = 25;
  const pageCount = Math.max(1, Math.ceil(events.length / pageSize));
  const activePage = Math.min(page, pageCount);
  const visible = events.slice((activePage - 1) * pageSize, activePage * pageSize);
  const auditDate = (value: string) => value ? new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", dateStyle: "short", timeStyle: "short" }).format(new Date(value)) : "—";
  return <section className="business-screen">
    <div className="page-heading"><div className="business-heading-inline"><Link className="btn" href="/sys/gestiondecomprasdashboard" aria-label="Volver a compras"><ArrowLeft size={18}/></Link><div><h1>Historial de compras</h1><p className="muted">Auditoría de compras, órdenes y altas de productos o categorías desde el formulario.</p></div></div></div>
    {!isAdmin ? <div className="panel business-empty"><p>Solo administradores pueden consultar la auditoría de compras.</p></div> : <>
      {error && <Notice error={error}/>}
      {data && <div className="panel business-filters"><label className="field">Sucursal<select aria-label="Filtrar sucursal del historial" value={branchId} disabled={loading} onChange={event => { setBranchId(event.target.value); setWarehouseId("all"); setPage(1); }}><option value="all">Todas las sucursales</option>{data.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label><label className="field">Almacén<select aria-label="Filtrar almacén del historial" value={warehouseId} disabled={loading} onChange={event => { setWarehouseId(event.target.value); setPage(1); }}><option value="all">Todos los almacenes</option>{data.warehouses.filter(warehouse => branchId === "all" || warehouse.branchId === branchId).map(warehouse => <option key={warehouse.id} value={warehouse.id}>{branchId === "all" ? `${data.branches.find(branch => branch.id === warehouse.branchId)?.name || "Sucursal"} · ` : ""}{warehouse.name}</option>)}</select></label><label className="field">Buscar<input type="search" aria-label="Buscar en historial de compras" placeholder="Documento, responsable o acción…" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }}/></label></div>}
      {loading ? <p role="status" className="business-info">Cargando historial…</p> : data && !events.length ? <div className="panel business-empty"><History size={34}/><h2>Aún no hay movimientos</h2><p>Las compras, pagos y altas de catálogo iniciadas desde compras aparecerán aquí.</p></div> : !loading && data && <>
        <div className="panel table-wrap"><table className="data-table business-table"><thead><tr><th>Fecha</th><th>Documento</th><th>Acción</th><th>Responsable</th><th>Sucursal / almacén</th><th>Detalle</th></tr></thead><tbody>{visible.map(event => <tr key={event.id}><td>{auditDate(event.createdAt)}</td><td>{event.recordModule === "purchases" && event.recordId > 0 ? <Link href={`/sys/gestiondecomprasdashboard?purchaseId=${event.recordId}&branchId=${encodeURIComponent(event.branchId)}${event.warehouseId ? `&warehouseId=${encodeURIComponent(event.warehouseId)}` : ""}`}>{event.recordNumber}</Link> : <strong>{event.recordNumber}</strong>}<small className="cell-subtext">{event.recordModule === "purchases" ? event.recordId > 0 ? "Compra / orden · abrir detalle" : "Alta de catálogo desde compra" : event.recordModule}</small></td><td>{event.action}</td><td>{event.actorName}</td><td>{event.branchName}<small className="cell-subtext">{event.warehouseName}</small></td><td>{event.details || "—"}</td></tr>)}</tbody></table></div>
        <div className="panel business-table-footer"><span>{events.length ? `${(activePage - 1) * pageSize + 1}–${Math.min(activePage * pageSize, events.length)} de ${events.length}` : "0 registros"}</span><div><button type="button" className="btn" aria-label="Página anterior del historial" disabled={activePage <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>Anterior</button><span>Página {activePage} de {pageCount}</span><button type="button" className="btn" aria-label="Página siguiente del historial" disabled={activePage >= pageCount} onClick={() => setPage(value => Math.min(pageCount, value + 1))}>Siguiente</button></div></div>
      </>}
      <p className="business-footnote">La auditoría local registra nuevas acciones a partir de la activación de esta función; no reconstruye operaciones anteriores.</p>
    </>}
  </section>;
}

function PurchaseEditor({ state, onAction, existing, onClose }: PageProps & { existing?: ModuleRecord; onClose: () => void }) {
  const purchaseBranchId = existing ? String(existing.data.branchId || "main") : state.activeBranchId;
  const branchTaxRate = state.branches.find(branch => branch.id === purchaseBranchId)?.taxRate ?? (purchaseBranchId === "main" ? state.settings.taxRate : 18);
  const initialSupplier = existing ? state.records.find(record => record.module === "suppliers" && record.id === numberOf(existing, "supplierId")) : undefined;
  const supplierDefault = (masterKey: string, purchaseKey: string) => existing ? stringOf(existing, purchaseKey) || (initialSupplier ? stringOf(initialSupplier, masterKey) : "") : "";
  const [lines, setLines] = useState<PurchaseLine[]>(existing ? linesOf(existing) : []);
  const [supplierId, setSupplierId] = useState(existing ? numberOf(existing, "supplierId") : 0);
  const [supplierDocumentType, setSupplierDocumentType] = useState(supplierDocumentTypeCode(supplierDefault("documentType", "supplierDocumentType") || "RUC"));
  const [supplierDocument, setSupplierDocument] = useState(supplierDefault("document", "supplierDocument"));
  const [supplierName, setSupplierName] = useState(supplierDefault("name", "supplierName"));
  const [supplierAddress, setSupplierAddress] = useState(supplierDefault("address", "supplierAddress"));
  const [supplierDistrict, setSupplierDistrict] = useState(supplierDefault("district", "supplierDistrict"));
  const [supplierEmail, setSupplierEmail] = useState(supplierDefault("email", "supplierEmail"));
  const [supplierPhone, setSupplierPhone] = useState(supplierDefault("phone", "supplierPhone"));
  const [supplierQuery, setSupplierQuery] = useState(() => {
    if (!existing) return "";
    const supplier = state.records.find(record => record.module === "suppliers" && record.id === numberOf(existing, "supplierId"));
    return supplier ? `${stringOf(supplier, "document")} — ${stringOf(supplier, "name")}` : "";
  });
  const [supplierCreateOpen, setSupplierCreateOpen] = useState(false);
  const [taxRate, setTaxRate] = useState(String(typeof existing?.data.taxRate === "number" ? existing.data.taxRate : branchTaxRate));
  const [currency, setCurrency] = useState<"PEN" | "USD">(existing ? purchaseCurrency(existing) : "PEN");
  const [exchangeRate, setExchangeRate] = useState(String(existing && purchaseCurrency(existing) === "USD" ? numberOf(existing, "exchangeRate") || 3.75 : 3.75));
  const [rateConfirmed, setRateConfirmed] = useState(Boolean(existing && purchaseCurrency(existing) === "USD" && numberOf(existing, "exchangeRate") > 0));
  const [rateLoading, setRateLoading] = useState(false);
  const [rateDate, setRateDate] = useState(existing ? stringOf(existing, "exchangeRateDate") : "");
  const [rateSource, setRateSource] = useState(existing ? stringOf(existing, "exchangeRateSource") : "");
  const [rateError, setRateError] = useState("");
  const [supplierLookupLoading, setSupplierLookupLoading] = useState(false);
  const [supplierLookupError, setSupplierLookupError] = useState("");
  const [supplierLookupMessage, setSupplierLookupMessage] = useState("");
  const [kind, setKind] = useState(existing ? stringOf(existing, "documentType") || "Factura" : "Factura");
  const [documentNumber, setDocumentNumber] = useState(existing ? stringOf(existing, "number") : "");
  const [documentIssueDate, setDocumentIssueDate] = useState(existing ? dateOf(existing) : today());
  const [adjustsPurchaseId, setAdjustsPurchaseId] = useState(existing ? numberOf(existing, "adjustsPurchaseId") : 0);
  const [modifiedDocumentType, setModifiedDocumentType] = useState(existing ? stringOf(existing, "modifiedDocumentType") || "Factura" : "Factura");
  const [modifiedSeries, setModifiedSeries] = useState(existing ? stringOf(existing, "modifiedSeries") : "");
  const [modifiedNumber, setModifiedNumber] = useState(existing ? stringOf(existing, "modifiedNumber") : "");
  const [modifiedDate, setModifiedDate] = useState(existing ? stringOf(existing, "modifiedDate") : "");
  const [noteReason, setNoteReason] = useState(existing ? stringOf(existing, "noteReason") : "");
  const [credit, setCredit] = useState(existing ? purchaseCondition(existing) === "Crédito" : false);
  const [paid, setPaid] = useState(existing ? typeof existing.data.documentPaid === "number" ? numberOf(existing, "documentPaid") : numberOf(existing, "paid") / purchaseRate(existing) : 0);
  const [discountMode, setDiscountMode] = useState<"percent" | "fixed">(existing && stringOf(existing, "discountMode") === "fixed" ? "fixed" : "percent");
  const [discountValue, setDiscountValue] = useState(String(existing ? typeof existing.data.documentDiscountValue === "number" ? numberOf(existing, "documentDiscountValue") : numberOf(existing, "discountValue") / purchaseRate(existing) : 0));
  const [otherCharges, setOtherCharges] = useState(String(existing ? typeof existing.data.documentOtherCharges === "number" ? numberOf(existing, "documentOtherCharges") : numberOf(existing, "otherCharges") / purchaseRate(existing) : 0));
  const [picker, setPicker] = useState(false);
  const [search, setSearch] = useState("");
  const [productCreateOpen, setProductCreateOpen] = useState(false);
  const [categoryCreateOpen, setCategoryCreateOpen] = useState(false);
  const [newProductCode, setNewProductCode] = useState(generateCatalogCode);
  const [newProductName, setNewProductName] = useState("");
  const [newProductUnit, setNewProductUnit] = useState("Unidades");
  const [newProductTaxType, setNewProductTaxType] = useState<TaxType>("10");
  const [newProductCategoryId, setNewProductCategoryId] = useState("");
  const [newProductPriceCurrency, setNewProductPriceCurrency] = useState<"PEN" | "USD">("PEN");
  const [newProductSalePrice, setNewProductSalePrice] = useState("0");
  const [newProductCost, setNewProductCost] = useState("0");
  const [newProductMinimumStock, setNewProductMinimumStock] = useState("0");
  const [newProductInitialStock, setNewProductInitialStock] = useState("0");
  const [newProductIcbper, setNewProductIcbper] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryCode, setNewCategoryCode] = useState(generateCatalogCode);
  const [newCategoryDescription, setNewCategoryDescription] = useState("");
  const xmlImportInput = useRef<HTMLInputElement>(null);
  const [xmlImportMeta, setXmlImportMeta] = useState<PurchaseXmlImport | null>(null);
  const [importPreview, setImportPreview] = useState<PurchaseImportPreview | null>(null);
  const [importSource, setImportSource] = useState<PurchaseImportSource | null>(null);
  const [importColumns, setImportColumns] = useState<PurchaseImportColumns>({ code: "-1", name: "-1", quantity: "-1", cost: "-1", batch: "-1", expires: "-1", taxType: "-1", taxRate: "-1" });
  const [importProductMappings, setImportProductMappings] = useState<Record<number, number>>({});
  const [importError, setImportError] = useState("");
  const [importMessage, setImportMessage] = useState("");
  const operation = useOperation(onAction);
  const suppliers = state.records.filter(record => record.module === "suppliers" && (record.status !== "archived" || record.id === supplierId));
  const supplier = suppliers.find(record => record.id === supplierId);
  const supplierAliases = useMemo(() => supplierProductAliases(state.records, supplierId), [state.records, supplierId]);
  const normalizedSupplierQuery = normalizeSearch(supplierQuery);
  const documentQuery = /^[\d\s.-]+$/.test(supplierQuery.trim()) ? normalizeDocumentSearch(supplierQuery) : "";
  const visibleSuppliers = suppliers.filter(record => record.id === supplierId || normalizeSearch(`${stringOf(record, "document")} ${stringOf(record, "name")}`).includes(normalizedSupplierQuery) || Boolean(documentQuery && normalizeDocumentSearch(stringOf(record, "document")).includes(documentQuery)));
  const isCreditNote = kind === "Nota de Crédito", isDebitNote = kind === "Nota de Débito", isAdjustment = isCreditNote || isDebitNote;
  const localPurchases = state.records.filter(record => record.module === "purchases" && record.status === "received" && ["Factura", "Boleta"].includes(stringOf(record, "documentType")) && numberOf(record, "supplierId") === supplierId && String(record.data.branchId || "main") === state.activeBranchId);
  const amounts = lines.reduce((result, line) => {
    const lineTotal = Math.round(Math.round(line.cost * 100) * line.quantity);
    const product = state.products.find(item => item.id === line.productId);
    const lineTaxType = purchaseTaxType(line.taxType || product?.taxType);
    const lineTaxRate = line.taxRate ?? Number(taxRate);
    const base = lineTaxType === "10" ? Math.round(lineTotal / (1 + lineTaxRate / 100)) : lineTotal;
    return { total: result.total + lineTotal, subtotal: result.subtotal + base, tax: result.tax + lineTotal - base };
  }, { total: 0, subtotal: 0, tax: 0 });
  const discountInput = Number(discountValue), otherChargesInput = Number(otherCharges);
  const discountInputValid = Number.isFinite(discountInput) && discountInput >= 0 && discountInput <= 1_000_000 && (discountMode !== "percent" || discountInput <= 100) && (discountMode !== "fixed" || Math.round(discountInput * 100) <= amounts.total);
  const otherChargesValid = Number.isFinite(otherChargesInput) && otherChargesInput >= 0 && otherChargesInput <= 1_000_000;
  const discountCents = discountInputValid ? discountMode === "percent" ? Math.round(amounts.total * Math.round(discountInput * 100) / 10_000) : Math.round(discountInput * 100) : 0;
  const otherChargesCents = otherChargesValid ? Math.round(otherChargesInput * 100) : 0;
  const adjustmentsValid = discountInputValid && otherChargesValid;
  const total = (amounts.total - discountCents + otherChargesCents) / 100;
  const paidTotal = isCreditNote ? 0 : credit ? paid : total;
  function updateLine(index: number, patch: Partial<PurchaseLine>) { setLines(current => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line)); }
  async function createQuickPurchaseProduct() {
    if (!newProductName.trim()) { operation.setError("Escribe el nombre del producto."); return; }
    if (currency === "USD" && !rateConfirmed) { operation.setError("Confirma el tipo de cambio antes de agregar el producto."); return; }
    const productCost = Number(newProductCost);
    if (!Number.isFinite(productCost) || productCost < 0) { operation.setError("Ingresa un costo de compra válido en soles."); return; }
    const result = await operation.run({
      type: "module", module: "purchases", operation: "createProductFromPurchase", branchId: purchaseBranchId,
      warehouseId: existing ? String(existing.data.warehouseId || state.activeWarehouseId) : state.activeWarehouseId,
      data: {
        code: newProductCode, name: newProductName, unit: newProductUnit, brand: "",
        categoryId: newProductCategoryId ? Number(newProductCategoryId) : null,
        price: Number(newProductSalePrice), minPrice: 0, priceCurrency: newProductPriceCurrency, cost: productCost,
        stock: Number(newProductInitialStock), minStock: Number(newProductMinimumStock), taxType: newProductTaxType,
        notes: "", managesBatches: false, icbper: newProductIcbper,
      },
    }, "Producto creado y agregado a la compra.");
    if (!result?.createdProduct) return;
    const rate = currency === "USD" ? Math.max(Number(exchangeRate) || 3.75, 0.0001) : 1;
    setLines(current => [...current, { productId: result.createdProduct!.id, quantity: 1, cost: round(productCost / rate), batchCode: "", expiresAt: "", taxType: purchaseTaxType(result.createdProduct!.taxType) }]);
    setPicker(false); setProductCreateOpen(false); setSearch("");
  }
  async function createQuickPurchaseCategory() {
    if (!newCategoryName.trim()) { operation.setError("Escribe el nombre de la categoría."); return; }
    const result = await operation.run({
      type: "module", module: "purchases", operation: "createCategoryFromPurchase", branchId: purchaseBranchId,
      warehouseId: existing ? String(existing.data.warehouseId || state.activeWarehouseId) : state.activeWarehouseId,
      data: { name: newCategoryName, code: newCategoryCode, description: newCategoryDescription },
    }, "Categoría creada.");
    if (!result?.createdCategory) return;
    setNewProductCategoryId(String(result.createdCategory.id)); setCategoryCreateOpen(false); setNewCategoryName(""); setNewCategoryDescription("");
  }
  function changeCurrency(nextCurrency: "PEN" | "USD", nextExchangeRate = Number(exchangeRate) || 3.75) {
    setRateSource(""); setRateDate(""); setRateError("");
    if (nextCurrency === currency) {
      if (nextCurrency === "USD") setExchangeRate(String(nextExchangeRate));
      return;
    }
    const oldRate = currency === "USD" ? Math.max(0.0001, Number(exchangeRate) || 3.75) : 1;
    const nextRate = nextCurrency === "USD" ? Math.max(0.0001, nextExchangeRate) : 1;
    const factor = oldRate / nextRate;
    setLines(current => current.map(line => ({ ...line, cost: round(line.cost * factor) })));
    if (discountMode === "fixed") setDiscountValue(String(round(Number(discountValue) * factor)));
    setOtherCharges(String(round(Number(otherCharges) * factor)));
    setPaid(round(paid * factor));
    if (nextCurrency === "USD") setExchangeRate(String(nextExchangeRate));
    setCurrency(nextCurrency);
  }
  async function queryPurchaseExchangeRate() {
    if (!documentIssueDate) { setRateError("Selecciona la fecha del documento antes de consultar el tipo de cambio."); return; }
    setRateLoading(true); setRateError("");
    try {
      const response = await fetch("/api/exchange-rate?date=" + encodeURIComponent(documentIssueDate), { cache: "no-store" });
      const payload = await response.json() as { error?: unknown; date?: unknown; sellRate?: unknown; source?: unknown };
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "No se pudo consultar el tipo de cambio.");
      if (typeof payload.date !== "string" || typeof payload.sellRate !== "number" || typeof payload.source !== "string") throw new Error("La respuesta del tipo de cambio no es válida.");
      setExchangeRate(payload.sellRate.toFixed(4)); setRateConfirmed(true); setRateDate(payload.date); setRateSource(payload.source);
    } catch (error) { setRateError(error instanceof Error ? error.message : "No se pudo consultar el tipo de cambio."); }
    finally { setRateLoading(false); }
  }
  function chooseSupplier(id: number) {
    const selected = suppliers.find(record => record.id === id);
    setSupplierLookupError(""); setSupplierLookupMessage("");
    setSupplierId(id);
    setSupplierQuery(selected ? `${stringOf(selected, "document")} — ${stringOf(selected, "name")}` : "");
    setSupplierDocumentType(supplierDocumentTypeCode(selected ? stringOf(selected, "documentType") || "RUC" : "RUC"));
    setSupplierDocument(selected ? stringOf(selected, "document") : "");
    setSupplierName(selected ? stringOf(selected, "name") : "");
    setSupplierAddress(selected ? stringOf(selected, "address") : "");
    setSupplierDistrict(selected ? stringOf(selected, "district") : "");
    setSupplierEmail(selected ? stringOf(selected, "email") : "");
    setSupplierPhone(selected ? stringOf(selected, "phone") : "");
    setAdjustsPurchaseId(0); setModifiedDocumentType("Factura"); setModifiedSeries(""); setModifiedNumber(""); setModifiedDate("");
  }
  function searchSupplier(value: string) {
    setSupplierQuery(value);
    const normalized = normalizeSearch(value);
    const documentQuery = /^[\d\s.-]+$/.test(value.trim()) ? normalizeDocumentSearch(value) : "";
    const exactDocumentMatch = documentQuery ? suppliers.find(record => normalizeDocumentSearch(stringOf(record, "document")) === documentQuery) : undefined;
    const exactNameMatches = normalized ? suppliers.filter(record => normalizeSearch(stringOf(record, "name")) === normalized) : [];
    const exactMatch = exactDocumentMatch || (exactNameMatches.length === 1 ? exactNameMatches[0] : undefined);
    if (exactMatch) chooseSupplier(exactMatch.id);
    else { setSupplierLookupError(""); setSupplierLookupMessage(""); setSupplierId(0); setSupplierDocumentType("RUC"); setSupplierDocument(""); setSupplierName(""); setSupplierAddress(""); setSupplierDistrict(""); setSupplierEmail(""); setSupplierPhone(""); setAdjustsPurchaseId(0); setModifiedDocumentType("Factura"); setModifiedSeries(""); setModifiedNumber(""); setModifiedDate(""); }
  }
  async function importPurchaseFile(event: { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget, file = input.files?.[0];
    if (!file) return;
    setImportError(""); setImportMessage(""); setImportPreview(null); setImportSource(null); setImportProductMappings({});
    try {
      if (file.size > 5_000_000) throw new Error("El archivo supera el máximo de 5 MB.");
      let sheets: PurchaseImportSource["sheets"];
      if (/\.xlsx?$/i.test(file.name)) {
        const XLSX = await import("xlsx");
        const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
        if (!workbook.SheetNames.length) throw new Error("El archivo Excel no contiene hojas.");
        sheets = workbook.SheetNames.map(name => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, defval: "", raw: false }).map(row => row.map(value => String(value ?? "").trim())) }));
      } else sheets = [{ name: "CSV", rows: parsePurchaseCsv(await file.text()) }];
      const selectedSheet = sheets.find(sheet => sheet.rows.length >= 2);
      if (!selectedSheet) throw new Error("El archivo necesita una hoja con encabezados y al menos una línea de producto.");
      const rows = selectedSheet.rows;
      setImportSource({ fileName: file.name, sheets, sheetName: selectedSheet.name, rows });
      setImportColumns(detectPurchaseImportColumns(rows[0]));
    } catch (error) { setImportError(error instanceof Error ? error.message : "No se pudo leer el archivo."); }
    finally { input.value = ""; }
  }
  async function importPurchaseXml(event: { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget, file = input.files?.[0];
    if (!file) return;
    setImportError(""); setImportMessage(""); setImportPreview(null); setImportSource(null); setImportProductMappings({}); setXmlImportMeta(null);
    try {
      if (file.size > 5_000_000) throw new Error("El archivo XML supera el máximo local de 5 MB.");
      const parsed = parsePurchaseUblXml(await file.text());
      const matchingSupplier = suppliers.find(record => record.status !== "archived" && normalizeDocumentSearch(stringOf(record, "document")) === parsed.supplierDocument);
      setXmlImportMeta(parsed);
      setKind(parsed.documentType);
      setDocumentNumber(parsed.documentNumber);
      setDocumentIssueDate(parsed.issueDate);
      changeCurrency(parsed.currency);
      if (parsed.taxRate !== undefined) setTaxRate(String(parsed.taxRate));
      setNoteReason("");
      setAdjustsPurchaseId(0);
      setModifiedDocumentType(parsed.modifiedDocumentType || "Factura");
      setModifiedSeries(parsed.modifiedSeries || "");
      setModifiedNumber(parsed.modifiedNumber || "");
      setModifiedDate(parsed.modifiedDate && importDate(parsed.modifiedDate) !== "!" ? parsed.modifiedDate : "");
      if (!matchingSupplier) {
        setSupplierId(0);
        setSupplierQuery(parsed.supplierDocument);
        setImportError(`El RUC ${parsed.supplierDocument} (${parsed.supplierName}) no existe en proveedores locales activos. Regístralo y vuelve a seleccionar este XML.`);
        return;
      }
      setSupplierId(matchingSupplier.id);
      setSupplierQuery(`${stringOf(matchingSupplier, "document")} — ${stringOf(matchingSupplier, "name")}`);
      setSupplierDocumentType(supplierDocumentTypeCode(stringOf(matchingSupplier, "documentType") || "RUC"));
      setSupplierDocument(stringOf(matchingSupplier, "document"));
      setSupplierName(stringOf(matchingSupplier, "name"));
      setSupplierAddress(stringOf(matchingSupplier, "address"));
      setSupplierDistrict(stringOf(matchingSupplier, "district"));
      setSupplierEmail(stringOf(matchingSupplier, "email"));
      setSupplierPhone(stringOf(matchingSupplier, "phone"));
      if (parsed.modifiedSeries || parsed.modifiedNumber) {
        const targetNumber = `${parsed.modifiedSeries || ""}-${parsed.modifiedNumber || ""}`.replace(/^-|-$/g, "");
        const linked = state.records.find(record => record.module === "purchases" && record.status === "received" && numberOf(record, "supplierId") === matchingSupplier.id && String(record.data.branchId || "main") === state.activeBranchId && stringOf(record, "documentType") === (parsed.modifiedDocumentType || "Factura") && stringOf(record, "number").replace(/[^a-z0-9]/gi, "").toUpperCase() === targetNumber.replace(/[^a-z0-9]/gi, "").toUpperCase());
        if (linked) setAdjustsPurchaseId(linked.id);
      }
      const rows = [
        ["Código", "Producto", "Cantidad", "Costo unitario con IGV", "Afectación IGV", "Tasa IGV"],
        ...parsed.lines.map(line => [line.code, line.name, String(line.quantity), String(line.cost), line.taxType, line.taxRate === undefined ? "" : String(line.taxRate)]),
      ];
      setImportSource({ fileName: file.name, sheets: [{ name: "Líneas XML", rows }], sheetName: "Líneas XML", rows });
      setImportColumns(detectPurchaseImportColumns(rows[0]));
      setImportMessage(`XML leído localmente. ${parsed.warnings.join(" ")}${parsed.noteReasonCode ? ` Código de motivo XML: ${parsed.noteReasonCode}; selecciona el motivo local.` : ""}`);
    } catch (error) { setImportError(error instanceof Error ? error.message : "No se pudo leer el XML."); }
    finally { input.value = ""; }
  }
  function previewPurchaseFile() {
    if (!importSource) return;
    const requireStockBatch = !isAdjustment || (isCreditNote && purchaseCreditStockReasons.has(noteReason));
    try { setImportPreview(preparePurchaseImport(importSource.rows, importSource.fileName, state.products, importColumns, requireStockBatch, !isAdjustment, importProductMappings, supplierAliases, currency, Number(exchangeRate) || 1)); setImportError(""); }
    catch (error) { setImportError(error instanceof Error ? error.message : "No se pudo preparar la vista previa."); }
  }
  function purchaseImportMappingControl(rowNumber: number, selectedId: number) {
    if (!importSource) return null;
    const row = importSource.rows[rowNumber - 1] || [];
    const code = Number(importColumns.code) >= 0 ? row[Number(importColumns.code)] || "" : "";
    const name = Number(importColumns.name) >= 0 ? row[Number(importColumns.name)] || "" : "";
    return <label className="purchase-import-map-row" key={rowNumber}><span><strong>Fila {rowNumber}</strong><small>{name || code || "Sin código ni nombre"}{name && code ? ` · ${code}` : ""}</small></span><select aria-label={`Producto de inventario para la fila ${rowNumber}`} value={selectedId || ""} onChange={event => mapPurchaseImportProduct(rowNumber, Number(event.target.value))}><option value="">Selecciona un producto activo…</option>{state.products.filter(product => product.active && !product.exchangeProduct).map(product => <option key={product.id} value={product.id}>{product.name} · {product.code}</option>)}</select></label>;
  }
  function mapPurchaseImportProduct(rowNumber: number, productId: number) {
    const next = { ...importProductMappings };
    if (productId) next[rowNumber] = productId;
    else delete next[rowNumber];
    setImportProductMappings(next);
    if (!importSource) return;
    const requireStockBatch = !isAdjustment || (isCreditNote && purchaseCreditStockReasons.has(noteReason));
    try { setImportPreview(preparePurchaseImport(importSource.rows, importSource.fileName, state.products, importColumns, requireStockBatch, !isAdjustment, next, supplierAliases, currency, Number(exchangeRate) || 1)); setImportError(""); }
    catch (error) { setImportError(error instanceof Error ? error.message : "No se pudo actualizar la vista previa."); }
  }
  function applyPurchaseImport() {
    if (!importPreview || importPreview.errors.length || importPreview.unmatched.length) return;
    const combined = new Map<string, PurchaseLine>();
    for (const line of lines) combined.set(JSON.stringify([line.productId, round(line.cost), line.batchCode, line.expiresAt, line.taxType, line.taxRate, line.supplierCode, line.supplierName, line.supplierAliasConfirmed]), { ...line });
    for (const line of importPreview.lines) {
      const key = JSON.stringify([line.productId, round(line.cost), line.batchCode, line.expiresAt, line.taxType, line.taxRate, line.supplierCode, line.supplierName, line.supplierAliasConfirmed]);
      const previous = combined.get(key);
      combined.set(key, previous ? { ...previous, quantity: Math.round((previous.quantity + line.quantity) * 1000) / 1000 } : { ...line });
    }
    if (combined.size > 300) { setImportError("La compra puede tener hasta 300 líneas distintas."); return; }
    setLines([...combined.values()]);
    setImportMessage(`${importPreview.lines.length} líneas agregadas desde ${importPreview.fileName}.`);
    setImportPreview(null); setImportSource(null); setImportProductMappings({}); setImportError("");
  }
  async function downloadPurchaseTemplate() {
    const XLSX = await import("xlsx"), workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Código", "Producto", "Cantidad", "Costo unitario con IGV", "Lote", "Vencimiento", "Afectación IGV", "Tasa IGV"]]), "Productos");
    XLSX.writeFile(workbook, "formato-productos-compra.xlsx");
  }
  function downloadPurchaseCsvTemplate() {
    const url = URL.createObjectURL(new Blob(["\uFEFFCódigo;Producto;Cantidad;Costo unitario con IGV;Lote;Vencimiento;Afectación IGV;Tasa IGV\r\n"], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "formato-productos-compra.csv"; anchor.click(); URL.revokeObjectURL(url);
  }
  async function lookupPurchaseSupplier() {
    const ruc = normalizeDocumentSearch(supplierDocument);
    if (supplierDocumentType !== "6" || !/^\d{11}$/.test(ruc)) { setSupplierLookupError("La consulta requiere un RUC de 11 dígitos."); return; }
    setSupplierLookupLoading(true); setSupplierLookupError(""); setSupplierLookupMessage("");
    try {
      const data = await lookupSupplierRuc(ruc);
      setSupplierName(data.razonSocial);
      if (data.direccion) setSupplierAddress(data.direccion);
      const locationName = supplierRucLocation(data);
      const location = locationName ? `${locationName}${data.ubigeo ? ` · Ubigeo ${data.ubigeo}` : ""}` : data.ubigeo;
      if (location) setSupplierDistrict(location);
      const status = supplierRucStatus(data);
      setSupplierLookupMessage(`${data.source} · datos precargados solo en esta compra.${status ? ` ${status}.` : ""} Verifica estado y condición en SUNAT.`);
    } catch (error) { setSupplierLookupError(error instanceof Error ? error.message : "No se pudo consultar el RUC."); }
    finally { setSupplierLookupLoading(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const fields = new FormData(event.currentTarget);
    if (!supplierId) { operation.setError("Selecciona un proveedor."); return; }
    if (xmlImportMeta && (normalizeDocumentSearch(supplier ? stringOf(supplier, "document") : "") !== xmlImportMeta.supplierDocument || normalizeDocumentSearch(supplierDocument) !== xmlImportMeta.supplierDocument)) { operation.setError(`El proveedor seleccionado y el documento capturado deben coincidir con el RUC ${xmlImportMeta.supplierDocument} del XML.`); return; }
    if (!lines.length) { operation.setError("Agrega al menos un producto."); return; }
    if (!adjustmentsValid) { operation.setError("Revisa el descuento y los otros cargos."); return; }
    if (currency === "USD" && (!Number.isFinite(Number(exchangeRate)) || Number(exchangeRate) < 0.0001 || Number(exchangeRate) > 1_000_000)) { operation.setError("Indica un tipo de cambio válido en PEN por USD."); return; }
    if (currency === "USD" && !rateConfirmed) { operation.setError("Confirma el tipo de cambio USD: edítalo o consulta una cotización antes de guardar."); return; }
    if (paidTotal > total) { operation.setError("El pago inicial no puede superar el total."); return; }
    const data: ModuleData = {
      supplierId, supplierDocumentType, supplierDocument, supplierName, supplierAddress, supplierDistrict, supplierEmail, supplierPhone,
      number: String(fields.get("number")), documentType: kind, date: String(fields.get("date")), paymentCondition: credit && !isCreditNote ? "Crédito" : "Contado", dueDate: credit && !isCreditNote ? String(fields.get("dueDate")) : "",
      paymentMethod: String(fields.get("paymentMethod") || (existing ? stringOf(existing, "paymentMethod") : "") || "Efectivo"), paymentReference: String(fields.get("paymentReference") || (existing ? stringOf(existing, "paymentReference") : "")),
      currency, exchangeRate: currency === "USD" ? Number(exchangeRate) : 1, exchangeRateDate: currency === "USD" ? rateDate : "", exchangeRateSource: currency === "USD" ? rateSource : "", taxRate: Number(taxRate),
      discountMode, discountValue: Math.round(discountInput * 100) / 100, otherCharges: Math.round(otherChargesInput * 100) / 100, notes: String(fields.get("notes")), paid: paidTotal,
      items: lines.map(line => ({ ...line, taxType: purchaseTaxType(line.taxType || state.products.find(product => product.id === line.productId)?.taxType) })),
    };
    if (isAdjustment) Object.assign(data, { modifiedDocumentType, modifiedSeries, modifiedNumber, modifiedDate, noteReason, adjustsPurchaseId: adjustsPurchaseId || null });
    const result = await operation.run({ type: "module", operation: "save", module: "purchases", ...(existing ? { id: existing.id } : {}), data }, "Compra guardada como borrador.");
    if (result) onClose();
  }
  return <section className="business-screen"><div className="page-heading"><div className="business-heading-inline"><button className="btn" onClick={onClose} aria-label="Volver a compras"><ArrowLeft size={18}/></button><div><h1>{existing ? "Editar documento" : "Registrar compra"}</h1><p className="muted">{isAdjustment ? "Registra una nota del proveedor y su efecto local." : "Registra el comprobante de tu proveedor y recibe sus productos."}</p></div></div><Link className="btn" href="/sys/gestiondecompras/historial"><History size={16}/> Historial</Link></div>
    <form onSubmit={save} className="purchase-layout"><input ref={xmlImportInput} className="purchase-xml-input" type="file" accept=".xml,text/xml,application/xml" aria-label="Importar comprobante de compra XML UBL" onChange={event => void importPurchaseXml(event)}/><div className="purchase-main"><div className="panel business-section"><span className="business-branch"><Truck size={18}/> {state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal"}</span><div className="business-tabs" aria-label="Tipo de compra">{purchaseDocumentTypes.map(value => <button type="button" className={kind === value ? "selected" : ""} onClick={() => { if (kind !== value) setNoteReason(""); setKind(value); }} key={value}>{value}</button>)}</div></div>
      <div className="panel business-section"><h2><FileText size={18}/> ¿Cómo quieres traer la factura?</h2><div className="purchase-source-options"><button type="button" disabled title="Necesita conexión propia a SUNAT"><Search size={20}/><span><b>Buscar en SUNAT</b><small>Conexión pendiente</small></span></button><button type="button" onClick={() => xmlImportInput.current?.click()} title="Lectura UBL local; no consulta SUNAT"><FileText size={20}/><span><b>Subir XML</b><small>UBL local · 5 MB máx.</small></span></button><button type="button" disabled title="Lectura por IA requiere proveedor configurado"><ReceiptText size={20}/><span><b>Foto o PDF · IA</b><small>Proveedor pendiente</small></span></button><div className="selected"><Check size={20}/><span><b>Llenar manual</b><small>Escribir los datos</small></span></div></div><p className="business-info">El XML se lee en este navegador. La copia no verifica firma digital, aceptación SUNAT ni estado tributario.</p></div>
      <div className="panel business-section"><h2><Truck size={18}/> Proveedor</h2><div className="form-grid"><label className="field business-span">Buscar por RUC o razón social<input type="search" value={supplierQuery} onChange={event => searchSupplier(event.target.value)} placeholder="Escribe RUC o nombre del proveedor" autoComplete="off"/><small className="muted">Busca en proveedores locales guardados; escribir el RUC completo selecciona coincidencia exacta.</small></label><label className="field business-span">Proveedor registrado *<select required value={supplierId || ""} onChange={event => chooseSupplier(Number(event.target.value))}><option value="">Selecciona un proveedor</option>{visibleSuppliers.map(record => <option value={record.id} key={record.id}>{stringOf(record, "document")} — {stringOf(record, "name")}</option>)}</select></label><label className="field">Tipo de documento<select value={supplierDocumentType} disabled={!supplier} onChange={event => { setSupplierDocumentType(event.target.value); setSupplierLookupError(""); setSupplierLookupMessage(""); }}>{supplierDocumentTypes.map(type => <option value={type.code} key={type.code}>{type.label}</option>)}</select></label><label className="field">Núm. documento<input maxLength={20} disabled={!supplier} value={supplierDocument} onChange={event => { setSupplierDocument(event.target.value); setSupplierLookupError(""); setSupplierLookupMessage(""); }}/></label>{supplierDocumentType === "6" && <div className="field business-span purchase-ruc-lookup"><button type="button" className="btn" disabled={!supplier || supplierLookupLoading || !/^\d{11}$/.test(normalizeDocumentSearch(supplierDocument))} onClick={() => void lookupPurchaseSupplier()}><Search size={15}/>{supplierLookupLoading ? "Consultando RUC…" : "Consultar datos del RUC"}</button><small>Envía el RUC a APIS.NET.PE solo al pulsar. La consulta no valida oficialmente con SUNAT.</small></div>}{supplierLookupError && <p className="error business-span" role="alert">{supplierLookupError}</p>}{supplierLookupMessage && <p className="business-info business-span" role="status">{supplierLookupMessage}</p>}<label className="field">Razón social<input required maxLength={250} disabled={!supplier} value={supplierName} onChange={event => setSupplierName(event.target.value)}/></label><label className="field">Dirección<input maxLength={250} disabled={!supplier} value={supplierAddress} onChange={event => setSupplierAddress(event.target.value)}/></label><label className="field">Distrito / ubigeo<input maxLength={250} disabled={!supplier} value={supplierDistrict} onChange={event => setSupplierDistrict(event.target.value)}/></label><label className="field">Correo<input type="email" maxLength={250} disabled={!supplier} value={supplierEmail} onChange={event => setSupplierEmail(event.target.value)}/></label><label className="field">Celular<input type="tel" maxLength={30} disabled={!supplier} value={supplierPhone} onChange={event => setSupplierPhone(event.target.value)}/></label></div>{supplierQuery && visibleSuppliers.length === 0 && <div className="business-info"><span>Sin coincidencias en el directorio local.</span> <button type="button" className="text-link" onClick={() => setSupplierCreateOpen(true)}>Crear proveedor para esta compra</button> <Link className="text-link" href="/sys/gestiondeproveedores" target="_blank" rel="noreferrer">Gestionar en otra pestaña <ArrowUpRight size={14}/></Link></div>}{xmlImportMeta && <p className="business-info" role="status">Proveedor del XML: {xmlImportMeta.supplierName} · RUC {xmlImportMeta.supplierDocument}. {supplier && normalizeDocumentSearch(stringOf(supplier, "document")) === xmlImportMeta.supplierDocument && normalizeDocumentSearch(supplierDocument) === xmlImportMeta.supplierDocument ? "RUC coincidente." : "Selecciona el proveedor correcto y verifica el RUC capturado antes de guardar."} <button type="button" className="text-link" onClick={() => { setXmlImportMeta(null); setImportError(""); }}>Quitar validación XML</button></p>}<Link className="text-link business-inline-link" href="/sys/gestiondeproveedores">Gestionar proveedores <ArrowUpRight size={15}/></Link></div>
      {supplierCreateOpen && <QuickSupplierCreate state={state} onAction={onAction} initialDocument={xmlImportMeta?.supplierDocument || documentQuery} initialName={xmlImportMeta?.supplierName || (documentQuery ? "" : supplierQuery)} onClose={() => setSupplierCreateOpen(false)} onCreated={record => { setSupplierId(record.id); setSupplierQuery(`${stringOf(record, "document")} — ${stringOf(record, "name")}`); setSupplierDocumentType(supplierDocumentTypeCode(stringOf(record, "documentType") || "RUC")); setSupplierDocument(stringOf(record, "document")); setSupplierName(stringOf(record, "name")); setSupplierAddress(stringOf(record, "address")); setSupplierDistrict(stringOf(record, "district")); setSupplierEmail(stringOf(record, "email")); setSupplierPhone(stringOf(record, "phone")); setSupplierCreateOpen(false); if (xmlImportMeta) { setImportError(""); setImportMessage("Proveedor creado y seleccionado. Vuelve a cargar el XML para incorporar sus líneas."); } }} />}
      <div className="panel business-section"><h2><FileText size={18}/> Datos de {kind.toLowerCase()}</h2><div className="form-grid"><label className="field">Serie y número *<input required name="number" placeholder="F001-000001" maxLength={80} value={documentNumber} onChange={event => setDocumentNumber(event.target.value)}/></label><label className="field">Fecha de emisión *<input required type="date" name="date" disabled={rateLoading} value={documentIssueDate} onChange={event => { setDocumentIssueDate(event.target.value); if (rateSource) setRateConfirmed(false); setRateDate(""); setRateSource(""); setRateError(""); }}/></label><label className="field">Fecha Kardex<input type="date" aria-label="Fecha Kardex derivada de la fecha de emisión" disabled value={documentIssueDate}/><small>Se toma de la fecha de emisión y ubica el movimiento en el Kardex.</small></label><label className="field">Moneda<select aria-label="Moneda del documento de compra" disabled={rateLoading} value={currency} onChange={event => changeCurrency(event.target.value as "PEN" | "USD")}><option value="PEN">Soles (PEN)</option><option value="USD">Dólares (USD)</option></select></label>{currency === "USD" && <div className="purchase-rate-control"><label className="field">Tipo de cambio · PEN por USD *<input type="number" min="0.0001" max="1000000" step="0.0001" required disabled={rateLoading} value={exchangeRate} onChange={event => { setExchangeRate(event.target.value); setRateConfirmed(true); setRateDate(""); setRateSource(""); setRateError(""); }}/><small>Se guarda con el documento. Kardex, caja y saldos internos quedan en soles.</small></label><button className="btn" type="button" disabled={rateLoading} onClick={() => void queryPurchaseExchangeRate()}>{rateLoading ? "Consultando…" : "Recargar tipo de cambio"}</button>{!rateConfirmed && <p className="business-info purchase-rate-source" role="status">3.75 es solo una referencia inicial: edita la tasa o consulta una cotización antes de guardar. Si ya agregaste líneas, revisa sus importes.</p>}{rateSource && <small className="purchase-rate-source">Cotización reportada como {rateSource} · {dateLabel(rateDate)}. Verifica la tasa del documento.</small>}{rateError && <p className="error purchase-rate-source" role="alert">{rateError}</p>}</div>}<label className="field">IGV<select value={taxRate} onChange={event => setTaxRate(event.target.value)}><option value="18">18%</option><option value="10.5">10.5%</option></select><small>Valor por defecto; tasas importadas por línea prevalecen.</small></label></div></div>
      <div className="panel business-section">
        <div className="business-section-heading purchase-lines-heading">
          <h2><PackageCheck size={18}/> Productos</h2>
          <div className="purchase-import-tools">
            <label className="btn purchase-import-button"><FileSpreadsheet size={16}/> Importar Excel o CSV<input type="file" accept=".csv,.xls,.xlsx,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="Importar productos de compra desde Excel o CSV" onChange={event => void importPurchaseFile(event)}/></label>
            <button className="btn" type="button" onClick={() => void downloadPurchaseTemplate()}>Formato Excel</button>
            <button className="btn" type="button" onClick={downloadPurchaseCsvTemplate}>Formato CSV</button>
            <button className="btn primary" type="button" disabled={currency === "USD" && !rateConfirmed} onClick={() => setPicker(true)} title={currency === "USD" && !rateConfirmed ? "Confirma el tipo de cambio antes de cargar costos sugeridos." : undefined}><Plus size={16}/> Agregar producto</button>
          </div>
        </div>
        <p className="purchase-import-guide">Hasta 200 filas. Los costos del archivo se interpretan en {currency}. Usa código o nombre del inventario; para productos con lote, incluye lote y vencimiento en formato AAAA-MM-DD o DD/MM/AAAA. El IGV de compra se elige por línea y no se deduce del código de venta.</p>
        <Notice error={importError} success={importMessage}/>
        {!lines.length ? <div className="business-empty"><PackageCheck size={30}/><p>Aún no hay productos. Agrega productos del inventario o impórtalos desde archivo.</p><Link className="text-link" href="/sys/inventarioproducto/index">Gestionar catálogo</Link></div> : <div className="purchase-lines">{lines.map((line, index) => {
          const product = state.products.find(item => item.id === line.productId);
          const lineTaxType = purchaseTaxType(line.taxType || product?.taxType);
          return <div className="purchase-line" key={`${line.productId}-${index}`}>
            <div className="purchase-line-title"><span><strong>{product?.name || line.name || "Producto"}</strong><small>{product?.code || line.code || ""} · {product?.unit || line.unit || "UNIDAD"}</small></span><button className="icon-button" type="button" aria-label={`Quitar ${product?.name || line.name || "producto"}`} onClick={() => setLines(current => current.filter((_, lineIndex) => lineIndex !== index))}><Trash2 size={17}/></button></div>
            <div className="purchase-line-values"><label className="field">Cantidad *<input aria-label={`Cantidad de ${product?.name || line.name || "producto"}`} required type="number" min="0.001" max="1000000" step="0.001" value={line.quantity} onChange={event => updateLine(index, { quantity: Number(event.target.value) })}/></label><label className="field">Costo unitario con IGV · {currency} *<input aria-label={`Costo de ${product?.name || line.name || "producto"}`} required type="number" min="0" max="1000000" step="0.01" value={line.cost} onChange={event => updateLine(index, { cost: Number(event.target.value) })}/></label><div className="purchase-line-total"><small>Importe · {currency}</small><strong>{currencyMoney(round(line.cost * line.quantity), currency)}</strong></div></div>
            <div className="form-grid purchase-tax-fields"><label className="field">Afectación IGV<select aria-label={`Afectación IGV de ${product?.name || line.name || "producto"}`} value={lineTaxType} onChange={event => { const nextTaxType = event.target.value as PurchaseTaxType; updateLine(index, { taxType: nextTaxType, taxRate: nextTaxType === "10" ? line.taxRate ?? Number(taxRate) : undefined }); }}><option value="10">Gravado</option><option value="20">Exonerado</option><option value="30">Inafecto</option></select></label>{lineTaxType === "10" && <label className="field">Tasa IGV<select aria-label={`Tasa IGV de ${product?.name || line.name || "producto"}`} value={line.taxRate ?? Number(taxRate)} onChange={event => updateLine(index, { taxType: lineTaxType, taxRate: Number(event.target.value) })}><option value="18">18%</option><option value="10.5">10.5%</option></select></label>}</div>
            {product?.managesBatches && (!isAdjustment || (isCreditNote && purchaseCreditStockReasons.has(noteReason))) && <div className="form-grid purchase-batch"><label className="field">Lote *<input required maxLength={80} value={line.batchCode} onChange={event => updateLine(index, { batchCode: event.target.value })}/></label><label className="field">Vencimiento del lote{!isAdjustment && " *"}<input required={!isAdjustment} type="date" value={line.expiresAt} onChange={event => updateLine(index, { expiresAt: event.target.value })}/></label></div>}
          </div>;
        })}</div>}
      </div>
      {isAdjustment && <div className="panel business-section"><h2><FileText size={18}/> Documento que modifica</h2><div className="form-grid"><label className="field">Tipo del documento original *<select value={modifiedDocumentType} onChange={event => setModifiedDocumentType(event.target.value)}><option>Factura</option><option>Boleta</option></select></label><label className="field">Serie original *<input required maxLength={8} value={modifiedSeries} onChange={event => setModifiedSeries(event.target.value.toUpperCase())} placeholder="F001"/></label><label className="field">Número original *<input required maxLength={20} value={modifiedNumber} onChange={event => setModifiedNumber(event.target.value)} placeholder="000001"/></label><label className="field">Fecha del documento original *<input required type="date" value={modifiedDate} onChange={event => setModifiedDate(event.target.value)}/></label><label className="field business-span">Compra local relacionada <select value={adjustsPurchaseId || ""} onChange={event => { const selectedId = Number(event.target.value); setAdjustsPurchaseId(selectedId); const target = localPurchases.find(record => record.id === selectedId); if (target) { changeCurrency(purchaseCurrency(target), purchaseRate(target)); const [series, ...numberParts] = stringOf(target, "number").split("-"); setModifiedDocumentType(stringOf(target, "documentType")); setModifiedSeries(series || ""); setModifiedNumber(numberParts.join("-") || stringOf(target, "number")); setModifiedDate(dateOf(target)); } }}><option value="">Sin enlazar · documento externo</option>{localPurchases.map(record => <option key={record.id} value={record.id}>{stringOf(record, "documentType")} {stringOf(record, "number")} · {dateLabel(dateOf(record))}</option>)}</select></label>{adjustsPurchaseId > 0 && <button type="button" className="btn" onClick={() => { const target = localPurchases.find(record => record.id === adjustsPurchaseId); if (target) setLines(linesOf(target)); }}>Copiar líneas y lotes de la factura</button>}<label className="field business-span">Motivo *<select required value={noteReason} onChange={event => setNoteReason(event.target.value)}><option value="">Selecciona el motivo</option>{(isCreditNote ? purchaseCreditReasons : purchaseDebitReasons).map(reason => <option key={reason}>{reason}</option>)}</select></label></div><p className="business-footnote">Enlace opcional a una compra local recibida del mismo proveedor. Puedes copiar sus líneas y lotes y ajustar cantidades para devolver solo lo indicado en la nota. Sin enlace, el efecto queda como saldo a favor o deuda independiente. Las notas solo se guardan localmente; no se envían a SUNAT.</p>{isCreditNote && <p className="business-info">Las anulaciones y devoluciones indicadas como motivo reducen inventario al aplicar la nota. Descuentos y correcciones solo ajustan saldo.</p>}</div>}
      {!isCreditNote && <div className="panel business-section"><div className="business-section-heading"><h2><Wallet size={18}/> Pago</h2><label className="business-check"><input type="checkbox" checked={credit} onChange={event => setCredit(event.target.checked)}/> ¿Compra al crédito?</label></div><div className="form-grid"><label className="field">Forma de pago<select name="paymentMethod" defaultValue={existing ? stringOf(existing, "paymentMethod") || "Efectivo" : "Efectivo"}>{methods.map(method => <option key={method}>{method}</option>)}</select></label>{credit && <><label className="field">Pago inicial<input type="number" min="0" max={total} step="0.01" value={paid} onChange={event => setPaid(Number(event.target.value))}/></label><label className="field">Fecha de vencimiento *<input required type="date" name="dueDate" defaultValue={existing ? stringOf(existing, "dueDate") : ""}/></label></>}<label className="field">Referencia del pago<input name="paymentReference" maxLength={200} defaultValue={existing ? stringOf(existing, "paymentReference") : ""}/></label><label className="field business-span">Observación<textarea name="notes" rows={3} maxLength={2000} defaultValue={existing ? stringOf(existing, "notes") : ""}/></label></div></div>}{isCreditNote && <div className="panel business-section"><h2><Wallet size={18}/> Observación</h2><label className="field">Observación<textarea name="notes" rows={3} maxLength={2000} defaultValue={existing ? stringOf(existing, "notes") : ""}/></label></div>}</div>
      <aside className="panel purchase-summary"><h2><ReceiptText size={19}/> Resumen · {currency}</h2><dl><div><dt>Base</dt><dd>{currencyMoney(amounts.subtotal / 100, currency)}</dd></div><div><dt>IGV</dt><dd>{currencyMoney(amounts.tax / 100, currency)}</dd></div><div className="purchase-summary-adjustment"><div className="purchase-summary-adjustment-head"><dt>Descuento</dt><dd>− {currencyMoney(discountCents / 100, currency)}</dd></div><div className="purchase-adjustment-control"><div className="purchase-adjustment-toggle" role="group" aria-label="Modo de descuento"><button type="button" aria-pressed={discountMode === "percent"} className={discountMode === "percent" ? "active" : ""} onClick={() => setDiscountMode("percent")}>%</button><button type="button" aria-pressed={discountMode === "fixed"} className={discountMode === "fixed" ? "active" : ""} onClick={() => setDiscountMode("fixed")}>{currency === "USD" ? "$" : "S/"}</button></div><input aria-label="Descuento" type="number" min="0" max={discountMode === "percent" ? 100 : Math.min(1_000_000, amounts.total / 100)} step="0.01" value={discountValue} onChange={event => setDiscountValue(event.target.value)}/></div></div><div className="purchase-summary-adjustment"><div className="purchase-summary-adjustment-head"><dt>Otros cargos</dt><dd>+ {currencyMoney(otherChargesCents / 100, currency)}</dd></div><input aria-label="Otros cargos" type="number" min="0" max="1000000" step="0.01" value={otherCharges} onChange={event => setOtherCharges(event.target.value)}/></div><div className="purchase-total"><dt>{isAdjustment ? "Importe de la nota" : "Total a pagar"}</dt><dd>{currencyMoney(total, currency)}</dd></div>{!isCreditNote && <div><dt>Pago inicial</dt><dd>{currencyMoney(paidTotal, currency)}</dd></div>}{!isCreditNote && <div><dt>Saldo del documento</dt><dd>{currencyMoney(round(total - paidTotal), currency)}</dd></div>}</dl>{!adjustmentsValid && <p className="purchase-adjustment-error" role="alert">El descuento no puede exceder las líneas. Descuento y cargos deben estar entre 0 y 1 000 000.</p>}<Notice error={operation.error}/><button className="btn primary" type="submit" disabled={operation.busy || !lines.length || !adjustmentsValid}><Save size={17}/>{operation.busy ? "Guardando…" : "Guardar borrador"}</button><button className="btn" type="button" disabled={operation.busy} onClick={onClose}>Cancelar</button><p className="muted">{isAdjustment ? "Luego pulsa Aplicar nota para ajustar el saldo local." : "El borrador no mueve inventario. Recibir la compra actualiza existencias."}</p></aside>
    </form>{importSource && !importPreview && <BusinessDialog title="Asignar columnas · paso 2 de 3" onClose={() => { setImportSource(null); setImportProductMappings({}); setImportError(""); }} wide><div className="business-modal-body"><p>Archivo: <strong>{importSource.fileName}</strong>. Selecciona la hoja y las columnas que representan cada dato. El paso siguiente mostrará productos y errores antes de agregarlos.</p>{importSource.sheets.length > 1 && <label className="field purchase-import-sheet">Hoja del archivo<select value={importSource.sheetName} onChange={event => { const selected = importSource.sheets.find(sheet => sheet.name === event.target.value); if (selected) { setImportSource(current => current ? { ...current, sheetName: selected.name, rows: selected.rows } : current); setImportColumns(detectPurchaseImportColumns(selected.rows[0] || [])); setImportProductMappings({}); setImportError(""); } }}>{importSource.sheets.map(sheet => <option key={sheet.name} value={sheet.name} disabled={sheet.rows.length < 2}>{sheet.name}{sheet.rows.length < 2 ? " · vacía" : ""}</option>)}</select></label>}<div className="purchase-import-columns">{([ ["Código", "code"], ["Producto", "name"], ["Cantidad *", "quantity"], ["Costo unitario con IGV", "cost"], ["Lote", "batch"], ["Vencimiento", "expires"], ["Afectación IGV", "taxType"], ["Tasa IGV", "taxRate"] ] as const).map(([label, key]) => <label className="field" key={key}>{label}<select value={importColumns[key]} onChange={event => { setImportColumns(current => ({ ...current, [key]: event.target.value })); setImportProductMappings({}); }}><option value="-1">No importar</option>{importSource.rows[0].map((header, index) => <option value={index} key={`${index}-${header}`}>{header || `Columna ${index + 1}`}</option>)}</select></label>)}</div><Notice error={importError}/></div><footer className="business-modal-footer"><button className="btn" type="button" onClick={() => { setImportSource(null); setImportProductMappings({}); setImportError(""); }}>Cancelar</button><button className="btn primary" type="button" disabled={(importColumns.code === "-1" && importColumns.name === "-1") || importColumns.quantity === "-1"} onClick={previewPurchaseFile}>Vista previa <ArrowRightLeft size={16}/></button></footer></BusinessDialog>}{importPreview && <BusinessDialog title="Revisar importación de compra · paso 3 de 3" onClose={() => setImportPreview(null)} wide><div className="business-modal-body"><p>Se encontraron {importPreview.sourceRows} filas; {importPreview.lines.length} líneas distintas enlazadas a productos activos{importPreview.unmatched.length ? `; ${importPreview.unmatched.length} requieren asociación` : ""}. El archivo no crea productos ni guarda la compra.</p>{importPreview.notes.length > 0 && <div className="purchase-import-notes"><strong>Valores aplicados</strong>{importPreview.notes.slice(0, 5).map(note => <small key={note}>{note}</small>)}</div>}{importPreview.errors.length > 0 && <div className="purchase-import-errors" role="alert"><strong>{importPreview.errors.length} filas necesitan corrección</strong>{importPreview.errors.slice(0, 8).map(error => <small key={error}>{error}</small>)}{importPreview.errors.length > 8 && <small>Y {importPreview.errors.length - 8} errores más.</small>}</div>}{(importPreview.unmatched.length > 0 || importPreview.savedAliases.length > 0 || Object.keys(importProductMappings).length > 0) && <div className="purchase-import-mappings"><strong>{importPreview.savedAliases.length ? "Asocia productos sin coincidencia y revisa asociaciones previas" : "Asocia las filas a productos del inventario"}</strong>{importPreview.unmatched.map(row => purchaseImportMappingControl(row.rowNumber, importProductMappings[row.rowNumber] || 0))}{importPreview.savedAliases.map(alias => purchaseImportMappingControl(alias.rowNumber, importProductMappings[alias.rowNumber] || alias.productId))}{Object.entries(importProductMappings).map(([rowNumber, productId]) => importPreview.unmatched.some(row => row.rowNumber === Number(rowNumber)) || importPreview.savedAliases.some(alias => alias.rowNumber === Number(rowNumber)) ? null : purchaseImportMappingControl(Number(rowNumber), productId))}</div>}<div className="table-wrap purchase-import-preview"><table className="data-table"><thead><tr><th>Producto</th><th>Código</th><th>Cantidad</th><th>Costo unitario</th><th>Afectación IGV</th><th>Lote</th><th>Vencimiento</th></tr></thead><tbody>{importPreview.lines.slice(0, 12).map((line, index) => <tr key={`${line.productId}-${index}`}><td>{line.name}</td><td>{line.code}</td><td>{line.quantity} {line.unit}</td><td>{money(line.cost)}</td><td>{purchaseTaxLabel(line.taxType || state.products.find(product => product.id === line.productId)?.taxType, line.taxRate ?? Number(taxRate))}</td><td>{line.batchCode || "—"}</td><td>{line.expiresAt || "—"}</td></tr>)}</tbody></table>{importPreview.lines.length > 12 && <p className="muted">Vista de 12 de {importPreview.lines.length} líneas. Todas se revisarán al agregarlas.</p>}</div><Notice error={importError}/></div><footer className="business-modal-footer"><button className="btn" type="button" onClick={() => { setImportPreview(null); setImportError(""); }}>Columnas</button><button className="btn" type="button" onClick={() => { setImportPreview(null); setImportSource(null); setImportProductMappings({}); setImportError(""); }}>Descartar</button><button className="btn primary" type="button" disabled={Boolean(importPreview.errors.length) || !importPreview.lines.length || Boolean(importPreview.unmatched.length)} onClick={applyPurchaseImport}><FileSpreadsheet size={16}/> Agregar líneas</button></footer></BusinessDialog>}{picker && <BusinessDialog title={categoryCreateOpen ? "Registrar categoría" : productCreateOpen ? "Registrar producto nuevo" : "Agregar producto"} onClose={() => { if (categoryCreateOpen) { setCategoryCreateOpen(false); setProductCreateOpen(true); } else if (productCreateOpen) setProductCreateOpen(false); else setPicker(false); }} wide={productCreateOpen || categoryCreateOpen}>
      {categoryCreateOpen ? <>
        <div className="business-modal-body"><div className="form-grid">
          <label className="field">Nombre *<input autoFocus value={newCategoryName} onChange={event => setNewCategoryName(event.target.value)} maxLength={100}/></label>
          <label className="field">Código *<input value={newCategoryCode} onChange={event => setNewCategoryCode(event.target.value.toUpperCase())} maxLength={20}/></label>
          <label className="field form-grid-wide">Descripción<input value={newCategoryDescription} onChange={event => setNewCategoryDescription(event.target.value)} maxLength={500}/></label>
        </div><Notice error={operation.error}/></div>
        <footer className="business-modal-footer"><button className="btn" type="button" disabled={operation.busy} onClick={() => { setCategoryCreateOpen(false); operation.clear(); }}>Volver al producto</button><button className="btn primary" type="button" disabled={operation.busy || !newCategoryName.trim() || !newCategoryCode.trim()} onClick={() => void createQuickPurchaseCategory()}>{operation.busy ? "Guardando…" : "Guardar categoría"}</button></footer>
      </> : productCreateOpen ? <>
        <div className="business-modal-body"><div className="form-grid">
          <label className="field">Código *<input autoFocus value={newProductCode} onChange={event => setNewProductCode(event.target.value.toUpperCase())} maxLength={80}/></label>
          <label className="field">Nombre del producto *<input value={newProductName} onChange={event => setNewProductName(event.target.value)} maxLength={250}/></label>
          <label className="field">Unidad *<select value={newProductUnit} onChange={event => setNewProductUnit(event.target.value)}><option>Unidades</option><option>Blister</option><option>Cajas</option><option>Cápsula</option><option>Frasco</option><option>Tableta</option><option>Sobre</option><option>Tubo</option><option>Paquete</option><option>Bolsa</option><option>Botella</option><option>Kilogramos</option><option>Gramos</option><option>Litros</option><option>Metro</option><option>Servicio</option></select></label>
          <label className="field">Afectación IGV *<select value={newProductTaxType} onChange={event => setNewProductTaxType(event.target.value as TaxType)}>{productTaxTypeOptions.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
          <label className="field">Categoría<select value={newProductCategoryId} onChange={event => setNewProductCategoryId(event.target.value)}><option value="">Sin categoría</option>{state.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
          <div className="field"><span>Categoría nueva</span><button className="btn" type="button" onClick={() => { operation.clear(); setNewCategoryCode(generateCatalogCode()); setNewCategoryName(""); setNewCategoryDescription(""); setCategoryCreateOpen(true); }}><Plus size={15}/> Registrar categoría</button></div>
          <label className="field">Moneda de venta<select value={newProductPriceCurrency} onChange={event => setNewProductPriceCurrency(event.target.value as "PEN" | "USD")}><option value="PEN">Soles (PEN)</option><option value="USD">Dólares (USD)</option></select></label>
          <label className="field">Precio de venta<input type="number" min="0" step="0.01" value={newProductSalePrice} onChange={event => setNewProductSalePrice(event.target.value)}/></label>
          <label className="field">Costo de compra (PEN) *<input type="number" min="0" step="0.01" value={newProductCost} onChange={event => setNewProductCost(event.target.value)}/></label>
          <label className="field">Stock mínimo<input type="number" min="0" step="0.001" value={newProductMinimumStock} onChange={event => setNewProductMinimumStock(event.target.value)}/></label>
          <label className="field">Stock inicial<input type="number" min="0" step="0.001" value={newProductInitialStock} onChange={event => setNewProductInitialStock(event.target.value)}/></label>
          <label className="business-check"><input type="checkbox" checked={newProductIcbper} onChange={event => setNewProductIcbper(event.target.checked)}/> Aplicar ICBPER</label>
        </div><p className="business-footnote">El costo se guarda en soles. El producto se agregará a esta compra con cantidad 1 y su costo convertido a {currency}.</p><Notice error={operation.error}/></div>
        <footer className="business-modal-footer"><button className="btn" type="button" disabled={operation.busy} onClick={() => { setProductCreateOpen(false); operation.clear(); }}>Volver al selector</button><button className="btn primary" type="button" disabled={operation.busy || !newProductName.trim() || !newProductCode.trim() || currency === "USD" && !rateConfirmed} onClick={() => void createQuickPurchaseProduct()}>{operation.busy ? "Guardando…" : "Registrar y agregar"}</button></footer>
      </> : <>
        <div className="business-modal-body"><label className="business-search"><Search size={17}/><input autoFocus placeholder="Busca por nombre o código…" aria-label="Buscar producto para compra" value={search} onChange={event => setSearch(event.target.value)}/></label><div className="purchase-picker">{state.products.filter(product => product.active && !product.exchangeProduct && `${product.name} ${product.code}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map(product => <button type="button" key={product.id} disabled={lines.some(line => line.productId === product.id)} onClick={() => { setLines(current => [...current, { productId: product.id, quantity: 1, cost: round(product.cost / (currency === "USD" ? Math.max(Number(exchangeRate) || 3.75, 0.0001) : 1)), batchCode: "", expiresAt: "", taxType: purchaseTaxType(product.taxType) }]); setPicker(false); setSearch(""); }}><span><strong>{product.name}</strong><small>{product.code} · Stock {product.stock}</small></span><span>{lines.some(line => line.productId === product.id) ? "Agregado" : currencyMoney(product.cost / (currency === "USD" ? Math.max(Number(exchangeRate) || 3.75, 0.0001) : 1), currency)}</span><Plus size={17}/></button>)}{!state.products.some(product => product.active && !product.exchangeProduct && `${product.name} ${product.code}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())) && <div className="business-empty"><p>{search ? "No se encontraron productos." : "Registra productos para completar la compra."}</p></div>}</div><button className="btn" type="button" onClick={() => { operation.clear(); setNewProductCode(generateCatalogCode()); setNewProductName(""); setNewProductUnit("Unidades"); setNewProductTaxType("10"); setNewProductCategoryId(""); setNewProductPriceCurrency("PEN"); setNewProductSalePrice("0"); setNewProductCost("0"); setNewProductMinimumStock("0"); setNewProductInitialStock("0"); setNewProductIcbper(false); setProductCreateOpen(true); }}><Plus size={15}/> ¿No lo encuentras? Registrar producto nuevo</button></div>
        <footer className="business-modal-footer"><button className="btn" type="button" onClick={() => setPicker(false)}>Cerrar</button></footer>
      </>}
    </BusinessDialog>}</section>;
}

function generateSupplierCode(records: ModuleRecord[]) {
  const existing = new Set(records.filter(record => record.module === "suppliers").map(record => String(record.data.code || "").trim().toUpperCase()));
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
    const code = [...bytes].map(byte => alphabet[byte % alphabet.length]).join("");
    if (!existing.has(code)) return code;
  }
  return "";
}

function QuickSupplierCreate({ state, onAction, initialDocument, initialName, onClose, onCreated }: {
  state: AppState; onAction: DispatchAction; initialDocument: string; initialName: string;
  onClose: () => void; onCreated: (record: ModuleRecord) => void;
}) {
  const operation = useOperation(onAction);
  const [code, setCode] = useState(() => generateSupplierCode(state.records));
  const [documentType, setDocumentType] = useState<"RUC" | "DNI" | "CE">(initialDocument.length === 8 ? "DNI" : "RUC");
  const [document, setDocument] = useState(initialDocument);
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [district, setDistrict] = useState("");
  const [districtUbigeo, setDistrictUbigeo] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [lookupMessage, setLookupMessage] = useState("");

  async function lookupRuc() {
    const normalizedDocument = normalizeDocumentSearch(document);
    if (documentType !== "RUC" || !/^\d{11}$/.test(normalizedDocument)) { setLookupError("La consulta requiere un RUC de 11 dígitos."); return; }
    setLookupLoading(true); setLookupError(""); setLookupMessage("");
    try {
      const data = await lookupSupplierRuc(normalizedDocument);
      setName(data.razonSocial);
      if (data.direccion) setAddress(data.direccion);
      setDistrict(supplierRucLocation(data));
      setDistrictUbigeo(/^\d{6}$/.test(data.ubigeo) ? data.ubigeo : "");
      const status = supplierRucStatus(data);
      setLookupMessage(`${data.source} · revisa los datos antes de guardar.${status ? ` ${status}.` : ""} Verifica en SUNAT.`);
    } catch (error) { setLookupError(error instanceof Error ? error.message : "No se pudo consultar el RUC."); }
    finally { setLookupLoading(false); }
  }

  async function createSupplier() {
    const normalizedDocument = normalizeDocumentSearch(document);
    if (!code) { operation.setError("No se pudo generar un código disponible. Inténtalo de nuevo."); return; }
    if (!name.trim()) { operation.setError("Escribe la razón social o nombre del proveedor."); return; }
    if (documentType === "RUC" && normalizedDocument && !/^\d{11}$/.test(normalizedDocument)) { operation.setError("El RUC debe tener 11 dígitos."); return; }
    if (documentType === "DNI" && normalizedDocument && !/^\d{8}$/.test(normalizedDocument)) { operation.setError("El DNI debe tener 8 dígitos."); return; }
    if (documentType === "CE" && normalizedDocument && !/^[a-zA-Z0-9]{5,20}$/.test(normalizedDocument)) { operation.setError("El documento CE debe tener entre 5 y 20 caracteres alfanuméricos."); return; }
    const result = await operation.run({
      type: "module", module: "suppliers", operation: "save",
      data: { code, documentType, document: normalizedDocument, name: name.trim(), email: email.trim(), phone: phone.trim(), address: address.trim(), district: district.trim(), districtUbigeo },
    }, "Proveedor creado y enlazado.");
    if (result?.record) onCreated(result.record);
  }

  return <BusinessDialog title="Crear proveedor para esta compra" onClose={onClose} busy={operation.busy}><div className="business-modal-body" onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}><p className="muted">Se guardará en Gestión de Proveedores y quedará seleccionado en esta compra. Al pulsar consultar, solo se envía el RUC al proveedor APIS.NET.PE; confirma estado y condición en SUNAT.</p><div className="form-grid"><label className="field">Código interno<input readOnly value={code}/></label><button type="button" className="btn" disabled={operation.busy} onClick={() => { setCode(generateSupplierCode(state.records)); operation.setError(""); }}>Generar otro código</button><label className="field">Tipo de documento<select value={documentType} onChange={event => { setDocumentType(event.target.value as typeof documentType); setLookupError(""); setLookupMessage(""); }}>{["RUC", "DNI", "CE"].map(type => <option key={type}>{type}</option>)}</select></label><label className="field">Número de documento<input autoFocus maxLength={20} value={document} onChange={event => { setDocument(event.target.value); setLookupError(""); setLookupMessage(""); }}/></label>{documentType === "RUC" && <div className="field business-span purchase-ruc-lookup"><button type="button" className="btn" disabled={operation.busy || lookupLoading || !/^\d{11}$/.test(normalizeDocumentSearch(document))} onClick={() => void lookupRuc()}><Search size={15}/>{lookupLoading ? "Consultando RUC…" : "Consultar datos del RUC"}</button><small>La información es referencial y no reemplaza la consulta oficial en SUNAT.</small></div>}<label className="field business-span">Razón social / nombre *<input required maxLength={250} value={name} onChange={event => setName(event.target.value)}/></label><label className="field">Correo<input type="email" maxLength={250} value={email} onChange={event => setEmail(event.target.value)}/></label><label className="field">Celular<input type="tel" maxLength={30} value={phone} onChange={event => setPhone(event.target.value)}/></label><label className="field business-span">Dirección<input maxLength={250} value={address} onChange={event => setAddress(event.target.value)}/></label><label className="field business-span">Distrito / provincia / departamento<input maxLength={250} value={district} onChange={event => setDistrict(event.target.value)}/></label></div>{lookupError && <p role="alert" className="error">{lookupError}</p>}{lookupMessage && <p role="status" className="business-info">{lookupMessage}</p>}{operation.error && <p role="alert" className="error">{operation.error}</p>}</div><footer className="business-modal-footer"><button type="button" className="btn" disabled={operation.busy} onClick={onClose}>Cancelar</button><button type="button" className="btn primary" disabled={operation.busy || !name.trim()} onClick={() => void createSupplier()}><Save size={16}/>{operation.busy ? "Guardando…" : "Guardar y seleccionar"}</button></footer></BusinessDialog>;
}

function PurchaseProductLink({ line, record, state, canEditProducts }: { line: PurchaseLine; record: ModuleRecord; state: AppState; canEditProducts: boolean }) {
  const product = state.products.find(item => item.id === line.productId);
  const name = line.name || product?.name || `Producto ${line.productId}`;
  if (!canEditProducts || !Number.isSafeInteger(line.productId) || line.productId <= 0) return <>{name}</>;
  const branchId = String(record.data.branchId || state.activeBranchId || "main");
  const warehouseId = String(record.data.warehouseId || state.activeWarehouseId || "");
  return <Link className="text-link" href={`/sys/inventarioproducto/index?productId=${line.productId}&branchId=${encodeURIComponent(branchId)}${warehouseId ? `&warehouseId=${encodeURIComponent(warehouseId)}` : ""}`}>{name}</Link>;
}

function PurchaseDetail({ record, state, isAdmin, canViewCash, canEditProducts, onClose }: { record: ModuleRecord; state: AppState; isAdmin: boolean; canViewCash: boolean; canEditProducts: boolean; onClose: () => void }) {
  const payments = paymentsOf(record);
  const relatedNotes = state.records
    .filter(item => item.module === "purchases" && item.status === "received" && numberOf(item, "adjustsPurchaseId") === record.id)
    .toSorted((left, right) => dateOf(right).localeCompare(dateOf(left)) || right.id - left.id);
  const linkedPurchase = state.records.find(item => item.module === "purchases" && item.id === numberOf(record, "adjustsPurchaseId"));
  const supplierBalance = purchaseOpenBalance(record, state.records.filter(item => item.module === "purchases"));
  return <BusinessDialog title={`${isSupplierNote(record) ? "Documento" : "Compra"} ${stringOf(record, "number")}`} onClose={onClose} wide><div className="business-modal-body business-receipt"><h2>{state.settings.name}</h2><p>Registro local de compra · {statusLabels[record.status] || record.status}</p><dl className="business-detail-grid"><div><dt>Proveedor</dt><dd>{supplierName(state, record)}<small>{stringOf(record, "supplierDocumentType") ? supplierDocumentTypeLabel(stringOf(record, "supplierDocumentType")) : "Documento"} {stringOf(record, "supplierDocument") || "—"}</small>{stringOf(record, "supplierAddress") && <small>{stringOf(record, "supplierAddress")}</small>}{stringOf(record, "supplierDistrict") && <small>{stringOf(record, "supplierDistrict")}</small>}{stringOf(record, "supplierEmail") && <small>{stringOf(record, "supplierEmail")}</small>}</dd></div><div><dt>Documento</dt><dd>{stringOf(record, "documentType")} {stringOf(record, "number")}</dd></div><div><dt>Moneda</dt><dd>{purchaseCurrency(record)}{purchaseCurrency(record) === "USD" ? ` · T.C. ${purchaseRate(record).toFixed(4)} PEN/USD` : ""}</dd></div><div><dt>Fecha</dt><dd>{dateLabel(dateOf(record))}</dd></div><div><dt>Vencimiento</dt><dd>{dateLabel(stringOf(record, "dueDate"))}</dd></div>{isSupplierNote(record) && <><div><dt>Motivo</dt><dd>{stringOf(record, "noteReason") || "—"}</dd></div><div><dt>Documento modificado</dt><dd>{stringOf(record, "modifiedDocumentType")} {stringOf(record, "modifiedSeries")}-{stringOf(record, "modifiedNumber")} · {dateLabel(stringOf(record, "modifiedDate"))}</dd></div><div><dt>Compra local afectada</dt><dd>{linkedPurchase ? <Link href={purchaseRecordHref(linkedPurchase, isAdmin, state.activeBranchId)}>{stringOf(linkedPurchase, "number")}</Link> : "Sin enlace · referencia externa"}</dd></div></>}</dl><div className="table-wrap"><table className="data-table"><thead><tr><th>Producto</th><th>Cantidad</th><th>Costo · {purchaseCurrency(record)}</th><th>Afectación IGV</th><th>Lote</th><th>Total</th></tr></thead><tbody>{linesOf(record).map((line, index) => <tr key={index}><td><PurchaseProductLink line={line} record={record} state={state} canEditProducts={canEditProducts}/><small className="cell-subtext">{line.code || state.products.find(product => product.id === line.productId)?.code || ""}</small></td><td>{line.quantity}</td><td>{currencyMoney(line.cost, purchaseCurrency(record))}</td><td>{purchaseTaxLabel(line.taxType, line.taxRate ?? (numberOf(record, "taxRate") || 18))}</td><td>{line.batchCode || "—"}{line.expiresAt && <small className="cell-subtext">Vence {dateLabel(line.expiresAt)}</small>}</td><td>{currencyMoney(typeof line.total === "number" ? line.total : round(line.quantity * line.cost), purchaseCurrency(record))}</td></tr>)}</tbody></table></div><dl className="business-receipt-totals"><div><dt>Base</dt><dd>{purchaseDocumentMoney(record, "subtotal")}</dd></div><div><dt>IGV</dt><dd>{purchaseDocumentMoney(record, "tax")}</dd></div>{numberOf(record, "discountAmount") > 0 && <div><dt>Descuento {stringOf(record, "discountMode") === "percent" ? "(" + purchaseDocumentAmount(record, "discountValue") + "%)" : "(fijo)"}</dt><dd>− {purchaseDocumentMoney(record, "discountAmount")}</dd></div>}{numberOf(record, "otherCharges") > 0 && <div><dt>Otros cargos</dt><dd>+ {purchaseDocumentMoney(record, "otherCharges")}</dd></div>}<div><dt>Total del documento</dt><dd>{purchaseDocumentMoney(record, "total")}</dd></div><div><dt>Pagado · {purchaseCurrency(record)}</dt><dd>{purchaseDocumentMoney(record, "paid")}</dd></div><div><dt>Total PEN</dt><dd>{money(numberOf(record, "total"))}</dd></div>{isSupplierNote(record) && <div><dt>Efecto pendiente PEN</dt><dd>{money(purchaseNetAdjustment(record))}</dd></div>}<div><dt>{supplierBalance < 0 ? "Saldo a favor" : "Saldo proveedor"}</dt><dd>{money(Math.abs(supplierBalance))}</dd></div></dl>{relatedNotes.length > 0 && <><h3>Notas de proveedor asociadas</h3><div className="table-wrap"><table className="data-table"><thead><tr><th>Documento</th><th>Fecha</th><th>Motivo</th><th>Efecto PEN</th><th>Acción</th></tr></thead><tbody>{relatedNotes.map(note => { const effect = purchaseNetAdjustment(note); return <tr key={note.id}><td>{stringOf(note, "documentType")} {stringOf(note, "number")}</td><td>{dateLabel(dateOf(note))}</td><td>{stringOf(note, "noteReason") || "—"}</td><td>{effect < 0 ? "− " : "+ "}{money(Math.abs(effect))}</td><td><Link href={purchaseRecordHref(note, isAdmin, state.activeBranchId)}>Abrir nota</Link></td></tr>; })}</tbody></table></div></>}{payments.length > 0 && <><h3>Historial de pagos</h3><div className="table-wrap"><table className="data-table"><thead><tr><th>Tipo</th><th>Fecha</th><th>Importe · documento / caja</th><th>Medio</th><th>Referencia</th><th>Caja</th></tr></thead><tbody>{payments.map((payment, index) => { const purchaseBranchId = String(record.data.branchId || state.activeBranchId || "main"); const cashRecord = state.records.find(item => item.module === "cash" && item.id === payment.cashRecordId && String(item.data.branchId || state.activeBranchId || "main") === purchaseBranchId); return <tr key={`${payment.paidAt}-${index}`}><td>{payment.kind}</td><td>{dateLabel(payment.paidAt)}</td><td>{currencyMoney(payment.documentAmount ?? payment.amount / purchaseRate(record), purchaseCurrency(record))}<small className="cell-subtext">{money(payment.amount)} PEN en Caja</small></td><td>{payment.method}</td><td>{payment.reference || "—"}</td><td>{payment.cashRecordId && !canViewCash ? "Caja sin acceso" : cashRecord ? <Link href={cashMovementHref(cashRecord.id, dateOf(cashRecord), purchaseBranchId, String(cashRecord.data.warehouseId || record.data.warehouseId || ""))}>Ver movimiento</Link> : isAdmin && payment.cashRecordId ? <Link href={cashMovementHref(payment.cashRecordId, localDate(payment.paidAt), purchaseBranchId, String(record.data.warehouseId || ""))}>Ver movimiento</Link> : payment.cashRecordId ? "No disponible en este contexto" : "Sin enlace histórico"}</td></tr>; })}</tbody></table></div></>}{stringOf(record, "notes") && <p>{stringOf(record, "notes")}</p>}<p className="muted">Comprobante interno del registro. No reemplaza el documento del proveedor.</p></div><footer className="business-modal-footer"><button className="btn" onClick={() => window.print()}><Printer size={16}/> Imprimir</button><button className="btn primary" onClick={onClose}>Cerrar</button></footer></BusinessDialog>;
}

function PurchasePayment({ record, records, onAction, onClose, branchId, warehouseId, branchName, warehouseName, balanceOverride }: { record: ModuleRecord; records: ModuleRecord[]; onAction: DispatchAction; onClose: () => void; branchId: string; warehouseId: string; branchName: string; warehouseName: string; balanceOverride: number }) {
  const operation = useOperation(onAction);
  const balance = balanceOverride ?? purchaseOpenBalance(record, records);
  const documentCurrency = purchaseCurrency(record);
  const documentBalance = balance / purchaseRate(record);
  const maxDocumentAmount = purchasePaymentMaxAmount(record, balance);
  const paymentAllowed = balance > 0 && maxDocumentAmount >= 0.01;
  const initialAmount = maxDocumentAmount;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    const result = await operation.run({ type: "module", module: "purchases", operation: "payPurchase", id: record.id, branchId, warehouseId, amount: Number(values.get("amount")), data: { method: String(values.get("method")), reference: String(values.get("reference")) } }, "Abono registrado.");
    if (result) onClose();
  }
  return <BusinessDialog title="Registrar abono a proveedor" onClose={onClose} busy={operation.busy}><form onSubmit={submit}><div className="business-modal-body"><p><strong>{branchName}</strong> · {warehouseName}</p><p>{stringOf(record, "number")} · Saldo en documento: <strong>{currencyMoney(documentBalance, documentCurrency)}</strong> · Equivalente para caja: {money(balance)} PEN</p>{paymentAllowed ? <div className="form-grid"><label className="field">Importe del abono · {documentCurrency} *<input name="amount" type="number" required min="0.01" max={maxDocumentAmount} step="0.01" defaultValue={initialAmount}/></label><label className="field">Forma de pago<select name="method">{methods.map(method => <option key={method}>{method}</option>)}</select></label><label className="field business-span">Referencia / operación<input name="reference" maxLength={200}/></label></div> : <p className="business-footnote" role="status">El saldo no alcanza para un abono mínimo de 0.01 {documentCurrency}. Este flujo solo registra pagos en la moneda del documento y no aplica diferencias de cambio automáticamente.</p>}<Notice error={operation.error}/><p className="business-footnote">Registra un pago efectuado. Este formulario no transfiere dinero. El saldo y Caja Chica se expresan en PEN usando el tipo de cambio guardado.</p></div><footer className="business-modal-footer"><button type="button" className="btn" disabled={operation.busy} onClick={onClose}>Cancelar</button><button type="submit" className="btn primary" disabled={operation.busy || !paymentAllowed}>{operation.busy ? "Guardando…" : "Registrar abono"}</button></footer></form></BusinessDialog>;
}

function CashPage({ state, onAction, currentUser, isAdmin, initialMovementId, initialMovementDate, initialMovementBranchId }: PageProps & { currentUser: SessionUser; isAdmin: boolean; initialMovementId?: string; initialMovementDate?: string; initialMovementBranchId?: string }) {
  const [view, setView] = useState<"cash" | "premium">("cash");
  return <><div className="panel business-tabs cash-ledger-tabs cash-view-tabs" role="tablist" aria-label="Vistas de caja"><button type="button" role="tab" aria-selected={view === "cash"} className={view === "cash" ? "active" : ""} onClick={() => setView("cash")}>Caja Chica</button><button type="button" role="tab" aria-selected={view === "premium"} className={view === "premium" ? "active" : ""} onClick={() => setView("premium")}>Caja Chica Premium</button></div>{view === "cash" ? <><CashShiftPanel state={state} onAction={onAction} currentUser={currentUser}/><CashLedgerPage key={`${initialMovementId || "default"}:${initialMovementDate || ""}:${initialMovementBranchId || ""}`} state={state} onAction={onAction} currentUser={currentUser} isAdmin={isAdmin} initialMovementId={initialMovementId} initialMovementDate={initialMovementDate} initialMovementBranchId={initialMovementBranchId}/></> : <CashPremiumReportPage state={state} isAdmin={isAdmin} currentUser={currentUser}/>}</>;
}

type CashPremiumPayment = { sale: Sale | CashDashboardSale; amount: number; method: string; date: string; kind: string; cashRecordId?: number };

function CashPremiumReportPage({ state, isAdmin, currentUser }: { state: AppState; isAdmin: boolean; currentUser: SessionUser }) {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [branchFilter, setBranchFilter] = useState(isAdmin ? "all" : state.activeBranchId);
  const [sellerFilter, setSellerFilter] = useState("all");
  const [reportCurrency, setReportCurrency] = useState<"PEN" | "USD">("PEN");
  const [report, setReport] = useState<CashDashboardData | null>(null);
  const [reportRange, setReportRange] = useState("");
  const [reportError, setReportError] = useState<{ range: string; message: string } | null>(null);
  const [showPayments, setShowPayments] = useState(false);
  const [printFormat, setPrintFormat] = useState<"a4" | "ticket">("a4");
  useEffect(() => {
    const resetPrintFormat = () => setPrintFormat("a4");
    window.addEventListener("afterprint", resetPrintFormat);
    return () => window.removeEventListener("afterprint", resetPrintFormat);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    void fetch(`/api/cash-dashboard?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { cache: "no-store" })
      .then(async response => {
        const payload = await response.json() as CashDashboardData | { error?: string };
        if (!response.ok) throw new Error("error" in payload && payload.error ? payload.error : "No se pudo cargar el reporte consolidado.");
        if (active) { setReport(payload as CashDashboardData); setReportRange(`${from}:${to}`); setReportError(null); }
      })
      .catch(error => { if (active) { setReport(null); setReportRange(""); setReportError({ range: `${from}:${to}`, message: error instanceof Error ? error.message : "No se pudo cargar el reporte." }); } });
    return () => { active = false; };
  }, [isAdmin, from, to, state.activeBranchId, state.records]);

  const range = `${from}:${to}`;
  const reportReady = !isAdmin || reportRange === range;
  const selectedBranchId = isAdmin ? branchFilter : state.activeBranchId;
  const branches = isAdmin ? report?.branches || state.branches : state.branches;
  const branchLabel = selectedBranchId === "all" ? "Todas las sucursales" : branches.find(branch => branch.id === selectedBranchId)?.name || "Sucursal";
  const canUseCurrentBranch = !isAdmin || selectedBranchId === state.activeBranchId;
  const hasData = reportReady || canUseCurrentBranch;
  const sourceSales = isAdmin && reportReady && report ? report.sales : canUseCurrentBranch ? state.sales : [];
  const sourceRecords = isAdmin && reportReady && report ? report.records : canUseCurrentBranch ? state.records : [];
  const sourceAdjustments: CashDashboardAdjustment[] = isAdmin && reportReady && report
    ? report.adjustments
    : canUseCurrentBranch
      ? state.records.flatMap(record => {
        if (!(record.module === "credit-notes" || record.module === "debit-notes") || record.status !== "registered") return [];
        const saleId = numberOf(record, "saleId");
        const sale = state.sales.find(item => item.id === saleId);
        return [{ id: record.id, module: record.module, date: dateOf(record), amount: numberOf(record, "amount"), saleId, saleNumber: stringOf(record, "saleNumber"), branchId: stringOf(record, "branchId") || state.activeBranchId, branchName: branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal", ...(stringOf(record, "warehouseId") ? { warehouseId: stringOf(record, "warehouseId") } : {}), ...(sale?.sellerName ? { sellerName: sale.sellerName } : {}), ...(sale?.currency ? { currency: sale.currency } : {}), ...(sale?.exchangeRate ? { exchangeRate: sale.exchangeRate } : {}) }];
      })
      : [];

  const reportMoney = (amount: number) => currencyMoney(amount, reportCurrency);
  const saleAmountInReport = (sale: Sale | CashDashboardSale, amount: number) => reportCurrency === "PEN"
    ? amount
    : sale.currency === "USD" && Number(sale.exchangeRate) > 0 ? amount / Number(sale.exchangeRate) : 0;
  const adjustmentAmountInReport = (record: CashDashboardAdjustment) => reportCurrency === "PEN"
    ? record.amount
    : record.currency === "USD" && Number(record.exchangeRate) > 0 ? record.amount / Number(record.exchangeRate) : 0;
  const convertCurrencyAmount = (amount: number, sourceLedgerCurrency: string, sourceMoneyCurrency: string, exchangeRateValue: number) => {
    const ledgerCurrency = sourceLedgerCurrency === "USD" ? "USD" : "PEN";
    if (ledgerCurrency === reportCurrency) return amount;
    if (sourceMoneyCurrency !== "USD") return 0;
    if (!(exchangeRateValue > 0)) return 0;
    return reportCurrency === "USD" ? amount / exchangeRateValue : amount * exchangeRateValue;
  };
  const matchesBranch = (id: string) => !isAdmin || selectedBranchId === "all" || id === selectedBranchId;
  const matchesSeller = (name: string | undefined) => sellerFilter === "all" || name === sellerFilter;
  const hasSaleCurrency = (sale: Sale | CashDashboardSale) => reportCurrency === "PEN" || (sale.currency === "USD" && Number(sale.exchangeRate) > 0);
  const sales = sourceSales.filter(sale => sale.status !== "cancelled" && ["01", "03", "77"].includes(sale.type) && hasSaleCurrency(sale) && matchesBranch(String(sale.branchId || "main")) && matchesSeller(sale.sellerName));
  const periodSales = sales.filter(sale => inPeriod(localDate(sale.date), from, to));
  const quotes = sourceSales.filter(sale => sale.type === "88" && sale.status !== "cancelled" && hasSaleCurrency(sale) && matchesBranch(String(sale.branchId || "main")) && matchesSeller(sale.sellerName) && inPeriod(localDate(sale.date), from, to));
  const adjustments = sourceAdjustments.filter(record => (reportCurrency === "PEN" || (record.currency === "USD" && Number(record.exchangeRate) > 0)) && matchesBranch(record.branchId) && matchesSeller(record.sellerName) && inPeriod(record.date, from, to));
  const allCashRecords = hasData ? sourceRecords.filter(record => record.module === "cash" && record.data.recordType !== "shift" && !["archived", "cancelled"].includes(record.status) && matchesBranch(String(record.data.branchId || "main")) && inPeriod(dateOf(record), from, to)) : [];
  const cashRecordSeller = (record: ModuleRecord) => stringOf(record, "sellerName") || (["sales", "sales-refund"].includes(stringOf(record, "sourceModule")) ? sourceSales.find(sale => sale.id === (numberOf(record, "sourceRecordId") || numberOf(record, "sourceId")))?.sellerName || "" : "") || stringOf(record, "createdByName") || stringOf(record, "cashierName");
  const convertedCashRecords = allCashRecords.map(record => {
    const sourceModule = stringOf(record, "sourceModule");
    const sourceId = numberOf(record, "sourceRecordId") || numberOf(record, "sourceId");
    const sourceSale = ["sales", "sales-refund"].includes(sourceModule) ? sourceSales.find(sale => sale.id === sourceId) : undefined;
    const sourceRecord = sourceId > 0 ? sourceRecords.find(item => item.module === sourceModule && item.id === sourceId) : undefined;
    const sourceMoneyCurrency = stringOf(record, "sourceCurrency") || sourceSale?.currency || (sourceRecord ? stringOf(sourceRecord, "currency") : "");
    const sourceExchangeRate = numberOf(record, "sourceExchangeRate") || Number(sourceSale?.exchangeRate) || numberOf(sourceRecord || record, "exchangeRate");
    const amount = convertCurrencyAmount(numberOf(record, "amount"), stringOf(record, "currency") || "PEN", sourceMoneyCurrency, sourceExchangeRate);
    return { ...record, data: { ...record.data, amount, currency: reportCurrency } };
  });
  const cashRecords = convertedCashRecords.filter(record => sellerFilter === "all" || cashRecordSeller(record) === sellerFilter);
  const salesByType = (["01", "03", "77"] as const).map(type => {
    const matching = periodSales.filter(sale => sale.type === type);
    return { type, count: matching.length, total: round(matching.reduce((sum, sale) => sum + saleAmountInReport(sale, saleAmount(sale)), 0)) };
  });
  const paymentRows: CashPremiumPayment[] = [];
  for (const sale of sales) {
    const payments = sale.payments || [];
    if (payments.length) {
      for (const payment of payments) {
        const paymentDate = payment.date || sale.date;
        if (inPeriod(localDate(paymentDate), from, to)) paymentRows.push({ sale, amount: saleAmountInReport(sale, payment.amount), method: payment.method || sale.paymentMethod, date: paymentDate, kind: payment.kind || "Pago inicial", ...(typeof payment.cashRecordId === "number" ? { cashRecordId: payment.cashRecordId } : {}) });
      }
    } else if (inPeriod(localDate(sale.date), from, to) && sale.paid > 0) {
      paymentRows.push({ sale, amount: saleAmountInReport(sale, sale.paid), method: sale.paymentMethod, date: sale.date, kind: "Pago inicial" });
    }
  }
  const salePayments = paymentRows.filter(payment => !payment.kind.toLocaleLowerCase("es").includes("abono") && inPeriod(localDate(payment.sale.date), from, to));
  const creditPayments = paymentRows.filter(payment => payment.kind.toLocaleLowerCase("es").includes("abono"));
  const paymentTotal = (rows: CashPremiumPayment[], method: (value: string) => boolean) => round(rows.filter(payment => method(payment.method)).reduce((sum, payment) => sum + payment.amount, 0));
  const electronicMethods = ["Tarjeta", "Transferencia", "Yape / Plin"];
  const classifiedMethods = ["Efectivo", ...electronicMethods];
  const byMethod = [
    { name: "Efectivo", total: paymentTotal(paymentRows, method => method === "Efectivo") },
    { name: "Tarjeta", total: paymentTotal(paymentRows, method => method === "Tarjeta") },
    { name: "Transferencia / Yape", total: paymentTotal(paymentRows, method => ["Transferencia", "Yape / Plin"].includes(method)) },
    { name: "Otros / crédito", total: paymentTotal(paymentRows, method => !["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin"].includes(method)) },
  ];
  const incoming = round(cashRecords.filter(record => stringOf(record, "kind") === "Ingreso").reduce((sum, record) => sum + numberOf(record, "amount"), 0));
  const outgoing = round(cashRecords.filter(record => stringOf(record, "kind") === "Egreso").reduce((sum, record) => sum + numberOf(record, "amount"), 0));
  const manualAndOtherIncome = round(cashRecords.filter(record => stringOf(record, "kind") === "Ingreso" && !["sales", "sales-refund"].includes(stringOf(record, "sourceModule"))).reduce((sum, record) => sum + numberOf(record, "amount"), 0));
  const debitTotal = round(adjustments.filter(record => record.module === "debit-notes").reduce((sum, record) => sum + adjustmentAmountInReport(record), 0));
  const creditTotal = round(adjustments.filter(record => record.module === "credit-notes").reduce((sum, record) => sum + adjustmentAmountInReport(record), 0));
  const documentsTotal = round(salesByType.reduce((sum, row) => sum + row.total, 0));
  const netSales = round(documentsTotal + debitTotal - creditTotal);
  const creditSales = periodSales.filter(sale => Math.max(0, saleAmountInReport(sale, saleAmount(sale)) - saleAmountInReport(sale, sale.paid)) > 0);
  const creditPending = round(creditSales.reduce((sum, sale) => sum + Math.max(0, saleAmountInReport(sale, saleAmount(sale)) - saleAmountInReport(sale, sale.paid)), 0));
  const digital = paymentTotal(paymentRows, method => electronicMethods.includes(method));
  const cashPaid = paymentTotal(paymentRows, method => method === "Efectivo");
  const classifiedPaymentsTotal = round(digital + cashPaid);
  const multiPaySales = periodSales.filter(sale => new Set((sale.payments || []).filter(payment => payment.amount > 0 && inPeriod(localDate(payment.date), from, to) && classifiedMethods.includes(payment.method)).map(payment => payment.method)).size > 1).length;
  const sellerOptions = [...new Set([...sourceSales.map(sale => sale.sellerName || ""), ...allCashRecords.map(cashRecordSeller)].filter(Boolean))].sort((left, right) => left.localeCompare(right, "es"));
  const dashboardError = reportError?.range === range ? reportError.message : "";
  const canViewCash = isAdmin || currentUser.permissions.includes("cash");
  const premiumSaleHref = (sale: Sale | CashDashboardSale) => `/sys/reportedocumentos?saleId=${sale.id}&branchId=${encodeURIComponent(sale.branchId || state.activeBranchId)}${sale.warehouseId ? `&warehouseId=${encodeURIComponent(sale.warehouseId)}` : ""}`;
  const printReport = (format: "a4" | "ticket") => { setPrintFormat(format); window.setTimeout(() => window.print(), 100); };

  return <section className={`business-screen cash-premium-report ${printFormat === "ticket" ? "cash-premium-ticket-print" : ""}`}>
    <div className="page-heading"><div><h1>Caja Chica Premium</h1><p className="muted">Resumen analítico local · {branchLabel.toLocaleLowerCase("es")} · {dateLabel(from)} a {dateLabel(to)}</p></div><div className="toolbar"><button className="btn" onClick={() => printReport("a4")}><Printer size={16}/> PDF A4</button><button className="btn" onClick={() => printReport("ticket")}><Printer size={16}/> PDF Ticket</button></div></div>
    <div className="panel business-filters"><Period from={from} to={to} setFrom={setFrom} setTo={setTo}/><label className="field">Sucursal<select value={selectedBranchId} onChange={event => setBranchFilter(event.target.value)} disabled={!isAdmin}>{isAdmin && <option value="all">Todas</option>}{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label><label className="field">Vendedor<select value={sellerFilter} onChange={event => setSellerFilter(event.target.value)}><option value="all">Todos</option>{sellerOptions.map(name => <option key={name}>{name}</option>)}</select></label><label className="field">Moneda<select value={reportCurrency} onChange={event => setReportCurrency(event.target.value as "PEN" | "USD")}><option value="PEN">Soles (PEN)</option><option value="USD">Dólares (USD)</option></select></label></div>
    {isAdmin && !reportReady && !dashboardError && <p className="business-footnote" role="status">Cargando sucursales y almacenes…</p>}{dashboardError && <p className="business-footnote" role="alert">{dashboardError} {canUseCurrentBranch ? "Se muestran los datos locales de la sucursal activa." : "Selecciona la sucursal activa para continuar."}</p>}
    <div className="cash-premium-banner"><div><h2>Resumen del período</h2><p>{dateLabel(from)} – {dateLabel(to)} · {reportCurrency} · {branchLabel} · {sellerFilter === "all" ? "Todos los vendedores" : sellerFilter}</p></div><strong>{reportMoney(round(incoming - outgoing))}<small>Saldo del período en Caja</small></strong></div>
    <section className="panel cash-premium-section"><h2>Resumen de movimientos del período</h2><div className="cash-premium-columns"><div><h3>Ingresos</h3><dl><div><dt>Ventas del período · cobros registrados</dt><dd>{reportMoney(salePayments.reduce((sum, payment) => sum + payment.amount, 0))}</dd></div><div><dt>Abonos de créditos cobrados</dt><dd>{reportMoney(creditPayments.reduce((sum, payment) => sum + payment.amount, 0))}</dd></div><div><dt>Otros ingresos de caja</dt><dd>{reportMoney(manualAndOtherIncome)}</dd></div><div><dt>Notas de débito emitidas · ajuste sin efectivo</dt><dd>{reportMoney(debitTotal)}</dd></div><div><dt>Notas de crédito aplicadas · ajuste sin efectivo</dt><dd>{reportMoney(creditTotal)}</dd></div><div className="cash-premium-total"><dt>Ingresos de caja registrados</dt><dd>{reportMoney(incoming)}</dd></div></dl></div><div><h3>Egresos y saldo</h3><dl><div><dt>Egresos de caja registrados</dt><dd>{reportMoney(outgoing)}</dd></div><div className="cash-premium-total"><dt>Saldo neto de caja</dt><dd>{reportMoney(round(incoming - outgoing))}</dd></div><div><dt>Crédito pendiente de ventas del período</dt><dd>{reportMoney(creditPending)} <small>{creditSales.length} documentos</small></dd></div></dl></div></div></section>
    <section className="panel cash-premium-section"><div className="business-section-heading"><div><h2>Desglose por métodos de pago</h2><p className="muted">Pagos de ventas y abonos cuyo movimiento cae dentro del período seleccionado.</p></div><button className="btn" onClick={() => setShowPayments(true)}>Ver comprobantes y sus pagos</button></div><div className="cash-premium-methods">{byMethod.map(row => <div key={row.name}><span>{row.name}</span><strong>{reportMoney(row.total)}</strong></div>)}<div><span>Efectivo y equivalentes · total</span><strong>{reportMoney(cashPaid)}</strong></div></div></section>
    <section className="panel cash-premium-section"><h2>Ventas y documentos por tipo</h2><div className="table-wrap"><table className="data-table"><thead><tr><th>Tipo de documento</th><th>Monto total</th><th>Cantidad</th><th>Impacto</th></tr></thead><tbody>{salesByType.map(row => <tr key={row.type}><td>{documentLabels[row.type]}</td><td>{reportMoney(row.total)}</td><td>{row.count}</td><td>Suma a ventas</td></tr>)}<tr><td>Notas de crédito</td><td>{reportMoney(creditTotal)}</td><td>{adjustments.filter(record => record.module === "credit-notes").length}</td><td>Resta de ventas</td></tr><tr><td>Notas de débito</td><td>{reportMoney(debitTotal)}</td><td>{adjustments.filter(record => record.module === "debit-notes").length}</td><td>Suma a ventas</td></tr><tr><td>Cotizaciones</td><td>{reportMoney(round(quotes.reduce((sum, sale) => sum + saleAmountInReport(sale, saleAmount(sale)), 0)))}</td><td>{quotes.length}</td><td>No cuenta en caja</td></tr><tr className="cash-premium-total"><th>Total neto de ventas</th><td>{reportMoney(netSales)}</td><td colSpan={2}>Las cuotas cobradas no se suman otra vez</td></tr></tbody></table></div></section>
    <section className="panel cash-premium-section"><h2>Indicadores y métricas</h2><div className="cash-premium-metrics"><div><span>Ticket promedio</span><strong>{reportMoney(periodSales.length ? round(documentsTotal / periodSales.length) : 0)}</strong><small>{documentsTotal.toFixed(2)} / {periodSales.length} documentos</small></div><div><span>Documentos multipago</span><strong>{periodSales.length ? `${((multiPaySales / periodSales.length) * 100).toFixed(1)}%` : "0.0%"}</strong><small>{multiPaySales} de {periodSales.length} documentos</small></div><div><span>Digitalización de pagos</span><strong>{classifiedPaymentsTotal ? `${((digital / classifiedPaymentsTotal) * 100).toFixed(1)}%` : "0.0%"}</strong><small>Digital {reportMoney(digital)} · Efectivo {reportMoney(cashPaid)} · excluye crédito/sin medio</small></div></div></section>
    <section className="panel cash-premium-section"><h2>Alcance del reporte</h2><p>Datos locales · {dateLabel(from)} a {dateLabel(to)} · {reportCurrency === "PEN" ? "Soles peruanos (PEN)" : "Dólares estadounidenses (USD)"} · {branchLabel} · {sellerFilter === "all" ? "Todos los vendedores" : sellerFilter}.</p><p className="muted">Los importes usan la moneda del filtro y el tipo de cambio guardado en cada documento. En USD se incluyen documentos USD y movimientos enlazados a una fuente USD con tasa válida; otros movimientos PEN sin tasa de origen no entran al total. Las notas de ajuste son cambios de valor, no entradas o salidas de dinero. Este reporte local no concilia bancos ni reemplaza una liquidación fiscal.</p></section>
    {showPayments && <BusinessDialog title="Comprobantes y pagos del período" onClose={() => setShowPayments(false)} wide><div className="business-modal-body"><div className="table-wrap"><table className="data-table"><thead><tr><th>Fecha</th><th>Comprobante</th><th>Vendedor</th><th>Tipo de pago</th><th>Medio</th><th>Importe</th><th>Caja</th></tr></thead><tbody>{paymentRows.map((payment, index) => <tr key={`${payment.sale.id}-${payment.date}-${index}`}><td>{dateLabel(payment.date)}</td><td><Link href={premiumSaleHref(payment.sale)}>{payment.sale.number}</Link></td><td>{payment.sale.sellerName || "—"}</td><td>{payment.kind}</td><td>{payment.method}</td><td>{reportMoney(payment.amount)}</td><td>{payment.cashRecordId ? canViewCash ? <Link href={cashMovementHref(payment.cashRecordId, payment.date, String(payment.sale.branchId || state.activeBranchId), String(payment.sale.warehouseId || ""))}>Ver movimiento</Link> : "Sin acceso a Caja" : "Sin enlace histórico"}</td></tr>)}{!paymentRows.length && <tr><td colSpan={7} className="empty-cell">No hay pagos de comprobantes en este período.</td></tr>}</tbody></table></div></div><footer className="business-modal-footer"><button className="btn primary" onClick={() => setShowPayments(false)}>Cerrar</button></footer></BusinessDialog>}
  </section>;
}

function localSalesByType(sales: (Sale | CashDashboardSale)[]) {
  return (["01", "03", "77"] as const).map(type => {
    const matching = sales.filter(sale => sale.type === type);
    const totals = { cash: 0, card: 0, transfer: 0, other: 0, due: 0, total: 0 };
    for (const sale of matching) {
      totals.total += saleAmount(sale);
      totals.due += Math.max(0, saleAmount(sale) - sale.paid);
      let allocated = 0;
      for (const payment of sale.payments || []) {
        allocated += payment.amount;
        if (payment.method === "Efectivo") totals.cash += payment.amount;
        else if (payment.method === "Tarjeta") totals.card += payment.amount;
        else if (["Transferencia", "Yape / Plin"].includes(payment.method)) totals.transfer += payment.amount;
        else totals.other += payment.amount;
      }
      const unallocatedPaid = Math.max(0, sale.paid - allocated);
      if (unallocatedPaid > 0 && sale.paymentMethod === "Efectivo") totals.cash += unallocatedPaid;
      else if (unallocatedPaid > 0 && sale.paymentMethod === "Tarjeta") totals.card += unallocatedPaid;
      else if (unallocatedPaid > 0 && ["Transferencia", "Yape / Plin"].includes(sale.paymentMethod)) totals.transfer += unallocatedPaid;
      else totals.other += unallocatedPaid;
    }
    return { type, count: matching.length, cash: round(totals.cash), card: round(totals.card), transfer: round(totals.transfer), other: round(totals.other), due: round(totals.due), total: round(totals.total) };
  });
}

function CashSettlementSheet({ state, currency, from, to, records, sales, seller, branchLabel, showBranch, isAdmin, canViewPurchases }: { state: AppState; currency: "PEN" | "USD"; from: string; to: string; records: ModuleRecord[]; sales: (Sale | CashDashboardSale)[]; seller: string; branchLabel: string; showBranch: boolean; isAdmin: boolean; canViewPurchases: boolean }) {
  const incoming = records.filter(record => stringOf(record, "kind") === "Ingreso").reduce((sum, record) => sum + Math.round(numberOf(record, "amount") * 100), 0) / 100;
  const outgoing = records.filter(record => stringOf(record, "kind") === "Egreso").reduce((sum, record) => sum + Math.round(numberOf(record, "amount") * 100), 0) / 100;
  const salesByType = currency === "PEN" ? localSalesByType(sales) : [];
  const sortedRecords = [...records].sort((left, right) => dateOf(left).localeCompare(dateOf(right)) || left.id - right.id);
  return <div className="business-modal-body cash-settlement-sheet">
    <header><h2>Hoja de liquidación · {currency === "PEN" ? "Soles" : "Dólares"}</h2><p>{state.settings.name}</p><p>{branchLabel} · {dateLabel(from)} a {dateLabel(to)}</p><p>Vendedor / responsable: {seller === "all" ? "Todos" : seller}</p></header>
    <section><h3>Movimientos de caja · {currency}</h3><dl className="cash-settlement-totals"><div><dt>Ingresos registrados</dt><dd>{currencyMoney(incoming, currency)}</dd></div><div><dt>Egresos registrados</dt><dd>{currencyMoney(outgoing, currency)}</dd></div><div><dt>Neto de movimientos</dt><dd>{currencyMoney(round(incoming - outgoing), currency)}</dd></div></dl></section>
    {currency === "PEN" && <section><h3>Ventas locales en soles</h3><div className="table-wrap"><table className="data-table"><thead><tr><th>Comprobante</th><th>Cantidad</th><th>Efectivo</th><th>Tarjeta</th><th>Transferencia / Yape</th><th>Otros / sin detalle</th><th>Cuenta por cobrar</th><th>Total</th></tr></thead><tbody>{salesByType.map(row => <tr key={row.type}><td>{documentLabels[row.type]}</td><td>{row.count}</td><td>{money(row.cash)}</td><td>{money(row.card)}</td><td>{money(row.transfer)}</td><td>{money(row.other)}</td><td>{money(row.due)}</td><td>{money(row.total)}</td></tr>)}<tr className="cash-settlement-total-row"><th>Total</th><td>{salesByType.reduce((sum, row) => sum + row.count, 0)}</td><td>{money(salesByType.reduce((sum, row) => sum + row.cash, 0))}</td><td>{money(salesByType.reduce((sum, row) => sum + row.card, 0))}</td><td>{money(salesByType.reduce((sum, row) => sum + row.transfer, 0))}</td><td>{money(salesByType.reduce((sum, row) => sum + row.other, 0))}</td><td>{money(salesByType.reduce((sum, row) => sum + row.due, 0))}</td><td>{money(salesByType.reduce((sum, row) => sum + row.total, 0))}</td></tr></tbody></table></div><p className="business-footnote">Los cobros de ventas ya aparecen como ingresos en Caja; esta tabla los muestra por separado para evitar sumarlos dos veces.</p></section>}
    <section><h3>Detalle de movimientos</h3><div className="table-wrap"><table className="data-table"><thead><tr>{showBranch && <th>Sucursal</th>}<th>Fecha</th><th>Tipo</th><th>Concepto</th><th>Medio</th><th>Referencia</th><th>Origen</th><th>Importe</th></tr></thead><tbody>{sortedRecords.map(record => { const origin = cashOrigin(state, record, isAdmin, canViewPurchases); return <tr key={`${stringOf(record, "branchId")}-${record.id}`}>{showBranch && <td>{stringOf(record, "branchName") || "—"}</td>}<td>{dateLabel(dateOf(record))}</td><td>{stringOf(record, "kind")}</td><td>{stringOf(record, "reason")}</td><td>{stringOf(record, "method") || "—"}</td><td>{stringOf(record, "reference") || "—"}</td><td>{origin.href ? <Link className="text-link" href={origin.href}>{origin.label}</Link> : origin.label}</td><td>{currencyMoney(numberOf(record, "amount"), currency)}</td></tr>; })}{!sortedRecords.length && <tr><td colSpan={showBranch ? 8 : 7} className="empty-cell">No hay movimientos en el período.</td></tr>}</tbody></table></div></section>
    <p className="cash-settlement-disclaimer">Informe local calculado para {branchLabel.toLocaleLowerCase("es")}. No concilia con bancos, terminales ni otras instalaciones; no reemplaza una liquidación fiscal.</p>
  </div>;
}

function CashLedgerPage({ state, onAction, currentUser, isAdmin, initialMovementId, initialMovementDate, initialMovementBranchId }: PageProps & { currentUser: SessionUser; isAdmin: boolean; initialMovementId?: string; initialMovementDate?: string; initialMovementBranchId?: string }) {
  const requestedMovementId = initialMovementId && /^\d+$/.test(initialMovementId) ? Number(initialMovementId) : null;
  const canViewPurchases = isAdmin || currentUser.permissions.includes("purchases");
  const linkedMovement = state.records.find(record => record.module === "cash" && record.id === requestedMovementId && (!initialMovementBranchId || String(record.data.branchId || "main") === initialMovementBranchId) && (!isDateKey(initialMovementDate) || dateOf(record) === initialMovementDate) && record.data.recordType !== "shift" && record.status !== "archived" && record.status !== "cancelled");
  const linkedMovementDate = linkedMovement ? dateOf(linkedMovement) : initialMovementDate && isDateKey(initialMovementDate) ? initialMovementDate : today;
  const [from, setFrom] = useState(linkedMovementDate);
  const [to, setTo] = useState(linkedMovementDate);
  const [tab, setTab] = useState(linkedMovement ? "movements" : "summary");
  const [currency, setCurrency] = useState(linkedMovement ? stringOf(linkedMovement, "currency") || "PEN" : "PEN");
  const [sellerFilter, setSellerFilter] = useState("all");
  const [movementType, setMovementType] = useState<"all" | "Ingreso" | "Egreso">(linkedMovement && ["Ingreso", "Egreso"].includes(stringOf(linkedMovement, "kind")) ? stringOf(linkedMovement, "kind") as "Ingreso" | "Egreso" : "all");
  const [showTotals, setShowTotals] = useState(false);
  const [settlementCurrency, setSettlementCurrency] = useState<"PEN" | "USD" | null>(null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [movementFilterId, setMovementFilterId] = useState<number | null>(linkedMovement?.id ?? null);
  const [branchFilter, setBranchFilter] = useState(isAdmin ? (linkedMovement ? stringOf(linkedMovement, "branchId") || state.activeBranchId : initialMovementBranchId || "all") : state.activeBranchId);
  const [cashDashboard, setCashDashboard] = useState<CashDashboardData | null>(null);
  const [cashDashboardRange, setCashDashboardRange] = useState("");
  const [dashboardErrorState, setDashboardErrorState] = useState<{ range: string; message: string } | null>(null);
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    void fetch(`/api/cash-dashboard?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { cache: "no-store" })
      .then(async response => {
        const payload = await response.json() as CashDashboardData | { error?: string };
        if (!response.ok) throw new Error("error" in payload && payload.error ? payload.error : "No se pudo cargar la caja consolidada.");
        if (active) {
          const dashboard = payload as CashDashboardData;
          setCashDashboard(dashboard); setCashDashboardRange(`${from}:${to}`); setDashboardErrorState(null);
          if (!linkedMovement && requestedMovementId) {
            const movement = dashboard.records.find(record => record.module === "cash" && record.id === requestedMovementId && (!initialMovementBranchId || String(record.data.branchId || "main") === initialMovementBranchId) && (!isDateKey(initialMovementDate) || dateOf(record) === initialMovementDate) && record.data.recordType !== "shift" && !["archived", "cancelled"].includes(record.status));
            if (movement) {
              const kind = stringOf(movement, "kind");
              setMovementFilterId(movement.id);
              setBranchFilter(stringOf(movement, "branchId") || state.activeBranchId);
              setTab("movements");
              setCurrency(stringOf(movement, "currency") || "PEN");
              setMovementType(kind === "Ingreso" || kind === "Egreso" ? kind : "all");
            }
          }
        }
      })
      .catch(error => { if (active) { setCashDashboard(null); setCashDashboardRange(""); setDashboardErrorState({ range: `${from}:${to}`, message: error instanceof Error ? error.message : "No se pudo cargar la caja consolidada." }); } });
    return () => { active = false; };
  }, [isAdmin, from, to, state.activeBranchId, state.records, linkedMovement, requestedMovementId, initialMovementBranchId, initialMovementDate]);
  const branchOptions = isAdmin ? cashDashboard?.branches || state.branches : state.branches;
  const selectedBranchId = isAdmin ? branchFilter : state.activeBranchId;
  const currentRange = `${from}:${to}`;
  const branchLabel = selectedBranchId === "all" ? "Todas las sucursales" : branchOptions.find(branch => branch.id === selectedBranchId)?.name || "Sucursal";
  const cashDataReady = Boolean(cashDashboard && cashDashboardRange === `${from}:${to}`);
  const dashboardError = dashboardErrorState?.range === currentRange ? dashboardErrorState.message : "";
  const dashboardLoading = isAdmin && !cashDataReady && !dashboardError;
  const hasConsolidatedData = !isAdmin || cashDataReady || selectedBranchId === state.activeBranchId;
  const showBranch = isAdmin && selectedBranchId === "all";
  const sourceRecords = isAdmin && cashDataReady && cashDashboard ? cashDashboard.records : state.records;
  const sourceSales = isAdmin && cashDataReady && cashDashboard ? cashDashboard.sales : state.sales;
  const matchesBranch = (recordBranchId: string) => !isAdmin || selectedBranchId === "all" || recordBranchId === selectedBranchId;
  const allPeriodCashRecords = hasConsolidatedData ? sourceRecords.filter(record => record.module === "cash" && record.data.recordType !== "shift" && matchesBranch(String(record.data.branchId || "main")) && record.status !== "archived" && record.status !== "cancelled" && inPeriod(dateOf(record), from, to)) : [];
  const allCashRecords = allPeriodCashRecords.filter(record => (stringOf(record, "currency") || "PEN") === currency);
  const allSales = hasConsolidatedData ? sourceSales.filter(sale => matchesBranch(String(sale.branchId || "main")) && sale.type !== "88" && sale.status !== "cancelled" && inPeriod(localDate(sale.date), from, to)) : [];
  const allCashActors = hasConsolidatedData ? sourceRecords.filter(record => record.module === "cash" && record.data.recordType !== "shift" && matchesBranch(String(record.data.branchId || "main")) && record.status !== "archived" && record.status !== "cancelled" && inPeriod(dateOf(record), from, to)) : [];
  const sellerOptions = [...new Set([...allSales.map(sale => sale.sellerName || ""), ...allCashActors.map(record => stringOf(record, "createdByName") || stringOf(record, "cashierName"))].filter(Boolean))].sort((left, right) => left.localeCompare(right, "es"));
  const isSellerRecord = (record: ModuleRecord) => {
    if (sellerFilter === "all") return true;
    const savedSeller = stringOf(record, "sellerName");
    if (savedSeller) return savedSeller === sellerFilter;
    if (["sales", "sales-refund"].includes(stringOf(record, "sourceModule"))) {
      const sale = sourceSales.find(item => item.id === numberOf(record, "sourceRecordId") && String(item.branchId || "main") === String(record.data.branchId || "main"));
      return sale?.sellerName === sellerFilter;
    }
    return (stringOf(record, "createdByName") || stringOf(record, "cashierName")) === sellerFilter;
  };
  const branchCashRecords = allCashRecords.filter(isSellerRecord);
  const records = branchCashRecords.filter(record => (movementFilterId === null || record.id === movementFilterId) && normalizeSearch(`${stringOf(record, "reason")} ${stringOf(record, "reference")} ${cashOrigin(state, record, isAdmin, canViewPurchases).label}`).includes(normalizeSearch(query))).sort((left, right) => dateOf(right).localeCompare(dateOf(left)) || right.id - left.id);
  const movementRecords = movementType === "all" ? records : records.filter(record => stringOf(record, "kind") === movementType);
  const incoming = records.filter(record => stringOf(record, "kind") === "Ingreso").reduce((sum, record) => sum + Math.round(numberOf(record, "amount") * 100), 0) / 100;
  const outgoing = records.filter(record => stringOf(record, "kind") === "Egreso").reduce((sum, record) => sum + Math.round(numberOf(record, "amount") * 100), 0) / 100;
  const movementIncome = movementRecords.filter(record => stringOf(record, "kind") === "Ingreso").reduce((sum, record) => sum + Math.round(numberOf(record, "amount") * 100), 0) / 100;
  const movementExpense = movementRecords.filter(record => stringOf(record, "kind") === "Egreso").reduce((sum, record) => sum + Math.round(numberOf(record, "amount") * 100), 0) / 100;
  const sales = allSales.filter(sale => sellerFilter === "all" || sale.sellerName === sellerFilter);
  const salesByType = localSalesByType(sales);
  const settlementRecords = allPeriodCashRecords.filter(record => (stringOf(record, "currency") || "PEN") === (settlementCurrency || "PEN") && isSellerRecord(record));
  function exportRows() { downloadCsv(`caja-${currency}-${today()}.csv`, [[...(showBranch ? ["Sucursal"] : []), "Fecha", "Tipo", "Concepto", "Moneda", "Importe", "Medio", "Referencia", "Origen"], ...movementRecords.map(record => [...(showBranch ? [stringOf(record, "branchName")] : []), dateOf(record), stringOf(record, "kind"), stringOf(record, "reason"), stringOf(record, "currency") || "PEN", numberOf(record, "amount"), stringOf(record, "method"), stringOf(record, "reference"), cashOrigin(state, record, isAdmin, canViewPurchases).label]) ]); }
  async function exportExcel() {
    if (!movementRecords.length) return;
    const XLSX = await import("xlsx"), workbook = XLSX.utils.book_new();
    const rows = movementRecords.map(record => ({ ...(showBranch ? { Sucursal: stringOf(record, "branchName") } : {}), Fecha: dateOf(record), Tipo: stringOf(record, "kind"), Concepto: stringOf(record, "reason"), Detalle: stringOf(record, "detail"), Moneda: stringOf(record, "currency") || "PEN", Importe: numberOf(record, "amount"), Medio: stringOf(record, "method"), Referencia: stringOf(record, "reference"), Proveedor: stringOf(record, "supplierName"), Documento: stringOf(record, "voucherType") ? `${stringOf(record, "voucherType")} ${stringOf(record, "voucherNumber")}` : "", Origen: cashOrigin(state, record, isAdmin, canViewPurchases).label }));
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "Movimientos");
    XLSX.writeFile(workbook, `caja-${currency}-${today()}.xlsx`);
  }
  return <section className="business-screen">
    <div className="page-heading"><div><h1>Caja Chica</h1><p className="muted">Consulta ingresos, egresos y cobros locales de {branchLabel.toLocaleLowerCase("es")}.</p></div><div className="toolbar"><button className="btn" onClick={() => setSettlementCurrency("PEN")}>Hoja liquidación Soles</button><button className="btn" onClick={() => setSettlementCurrency("USD")}>Hoja liquidación Dólares</button><button className="btn primary" onClick={() => setSettlementCurrency(currency === "USD" ? "USD" : "PEN")}><Printer size={16}/> Descargar PDF</button><button className="btn" disabled={showBranch || (isAdmin && selectedBranchId !== state.activeBranchId)} title={showBranch || (isAdmin && selectedBranchId !== state.activeBranchId) ? "Selecciona la sucursal activa para registrar un movimiento." : undefined} onClick={() => setAdding(true)}><Plus size={16}/> Nuevo ingreso / egreso</button></div></div>
    <div className="panel business-filters cash-ledger-filters"><Period from={from} to={to} setFrom={setFrom} setTo={setTo}/><label className="field">Sucursal<select aria-label="Filtrar sucursal" value={selectedBranchId} onChange={event => setBranchFilter(event.target.value)} disabled={!isAdmin}>{isAdmin && <option value="all">Todos</option>}{branchOptions.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label><label className="field">Vendedor<select value={sellerFilter} onChange={event => setSellerFilter(event.target.value)}><option value="all">Todos</option>{sellerOptions.map(name => <option key={name}>{name}</option>)}</select></label><label className="field">Moneda<select value={currency} onChange={event => setCurrency(event.target.value)}><option value="PEN">Soles · PEN</option><option value="USD">Dólares · USD</option><option value="EUR">Euros · EUR</option></select></label><label className="business-search"><Search size={17}/><input placeholder="Busca concepto, referencia u origen…" aria-label="Buscar movimientos de caja" value={query} onChange={event => { setMovementFilterId(null); setQuery(event.target.value); }}/></label>{movementFilterId !== null && <button className="btn small" type="button" onClick={() => setMovementFilterId(null)}>Quitar foco #{movementFilterId}</button>}</div>
    {dashboardLoading && <p className="business-footnote" role="status">Cargando datos de las sucursales…</p>}{dashboardError && <p className="business-footnote" role="alert">{dashboardError} {selectedBranchId === state.activeBranchId ? "Se muestran los datos locales disponibles de la sucursal activa." : "Selecciona la sucursal activa para continuar con sus datos locales."}</p>}
    {tab === "summary" && <Stats items={[{ label: "Ingresos de caja", value: currencyMoney(incoming, currency), note: `${records.filter(record => stringOf(record, "kind") === "Ingreso").length} movimientos` }, { label: "Egresos de caja", value: currencyMoney(outgoing, currency), note: `${records.filter(record => stringOf(record, "kind") === "Egreso").length} movimientos` }, { label: "Neto de caja", value: currencyMoney(round(incoming - outgoing), currency), note: "Solo movimientos del período" }]}/>}
    {tab === "movements" && <div className="panel cash-movement-tools"><div className="cash-movement-types" role="group" aria-label="Tipo de movimiento"><strong>Tipo:</strong>{(["all", "Ingreso", "Egreso"] as const).map(value => <button key={value} type="button" aria-pressed={movementType === value} className={movementType === value ? "active" : ""} onClick={() => setMovementType(value)}>{value === "all" ? "Todos" : value === "Ingreso" ? "Ingresos" : "Egresos"}</button>)}</div><label className="business-check"><input type="checkbox" checked={showTotals} onChange={event => setShowTotals(event.target.checked)}/> Ver totales</label><button className="btn" onClick={exportRows}><Download size={16}/> Exportar CSV</button><button className="btn" type="button" onClick={() => void exportExcel()} disabled={!movementRecords.length}><FileSpreadsheet size={16}/> Exportar Excel</button></div>}
    {tab === "movements" && showTotals && <Stats items={[{ label: "Ingresos", value: currencyMoney(movementIncome, currency), note: `${movementRecords.filter(record => stringOf(record, "kind") === "Ingreso").length} movimientos` }, { label: "Egresos", value: currencyMoney(movementExpense, currency), note: `${movementRecords.filter(record => stringOf(record, "kind") === "Egreso").length} movimientos` }, { label: "Neto", value: currencyMoney(round(movementIncome - movementExpense), currency), note: "Según filtros actuales" }]}/>}
    <div className="panel business-tabs cash-ledger-tabs" role="tablist" aria-label="Vistas de caja"><button type="button" role="tab" aria-selected={tab === "summary"} className={tab === "summary" ? "active" : ""} onClick={() => setTab("summary")}>Caja Chica</button><button type="button" role="tab" aria-selected={tab === "movements"} className={tab === "movements" ? "active" : ""} onClick={() => setTab("movements")}>Ingresos y egresos</button></div>
    {tab === "summary" ? <div className="panel cash-ledger-summary"><h2>Resumen de comprobantes</h2><p className="muted">Ventas locales registradas en PEN para {branchLabel.toLocaleLowerCase("es")} y período.</p><div className="table-wrap"><table className="data-table"><thead><tr><th>Comprobantes</th><th>Efectivo</th><th>Tarjeta</th><th>Transferencia / Yape</th><th>Otros / sin detalle</th><th>Cuenta por cobrar</th><th>Total</th></tr></thead><tbody>{salesByType.map(row => <tr key={row.type}><th>{documentLabels[row.type]} <small className="cell-subtext">{row.count} doc.</small></th><td>{money(row.cash)}</td><td>{money(row.card)}</td><td>{money(row.transfer)}</td><td>{money(row.other)}</td><td>{money(row.due)}</td><td>{money(row.total)}</td></tr>)}<tr className="cash-settlement-total-row"><th>Totales</th><td>{money(salesByType.reduce((sum, row) => sum + row.cash, 0))}</td><td>{money(salesByType.reduce((sum, row) => sum + row.card, 0))}</td><td>{money(salesByType.reduce((sum, row) => sum + row.transfer, 0))}</td><td>{money(salesByType.reduce((sum, row) => sum + row.other, 0))}</td><td>{money(salesByType.reduce((sum, row) => sum + row.due, 0))}</td><td>{money(salesByType.reduce((sum, row) => sum + row.total, 0))}</td></tr></tbody></table></div><div className="cash-ledger-note"><strong>Ingresos de caja:</strong> {currencyMoney(incoming, currency)} · <strong>Egresos:</strong> {currencyMoney(outgoing, currency)} · <strong>Saldo neto:</strong> {currencyMoney(round(incoming - outgoing), currency)}<p>Los cobros de ventas ya figuran como ingresos enlazados; no los sumes otra vez al saldo. Pagos históricos sin método se muestran en «Otros / sin detalle».</p></div></div> : <div className="panel table-wrap cash-ledger-table"><table className="data-table business-table"><thead><tr>{showBranch && <th>Sucursal</th>}<th>Fecha</th><th>Tipo</th><th>Concepto</th><th>Moneda</th><th>Importe</th><th>Medio</th><th>Referencia</th><th>Origen</th></tr></thead><tbody>{!movementRecords.length && <tr><td colSpan={showBranch ? 9 : 8} className="empty-cell">No hay movimientos para estos filtros.</td></tr>}{movementRecords.map(record => { const origin = cashOrigin(state, record, isAdmin, canViewPurchases); return <tr key={`${stringOf(record, "branchId")}-${record.id}`}>{showBranch && <td>{stringOf(record, "branchName") || "—"}</td>}<td>{dateLabel(dateOf(record))}</td><td><span className={`badge ${stringOf(record, "kind") === "Ingreso" ? "green" : "amber"}`}>{stringOf(record, "kind")}</span></td><td>{stringOf(record, "reason") || "—"}<small className="cell-subtext">{stringOf(record, "detail")}</small>{stringOf(record, "supplierName") && <small className="cell-subtext">Proveedor: {stringOf(record, "supplierName")}</small>}{stringOf(record, "voucherNumber") && <small className="cell-subtext">{stringOf(record, "voucherType")} {stringOf(record, "voucherNumber")}</small>}</td><td>{stringOf(record, "currency") || "PEN"}</td><td>{currencyMoney(numberOf(record, "amount"), currency)}</td><td>{stringOf(record, "method") || "—"}</td><td>{stringOf(record, "reference") || "—"}</td><td>{origin.href ? <Link className="text-link" href={origin.href}>{origin.label}</Link> : origin.label}</td></tr>; })}</tbody></table></div>}
    <p className="business-footnote">Los movimientos son de solo lectura y se corrigen con un asiento compensatorio. Los cobros, abonos y devoluciones se originan en su módulo.</p>
    {adding && <CashMovement state={state} currentUser={currentUser} currency={currency} onAction={onAction} onClose={() => setAdding(false)}/>}
    {settlementCurrency && <BusinessDialog title={`Hoja de liquidación · ${settlementCurrency === "PEN" ? "Soles" : "Dólares"}`} onClose={() => setSettlementCurrency(null)} wide><CashSettlementSheet state={state} currency={settlementCurrency} from={from} to={to} records={settlementRecords} sales={settlementCurrency === "PEN" ? sales : []} seller={sellerFilter} branchLabel={branchLabel} showBranch={showBranch} isAdmin={isAdmin} canViewPurchases={canViewPurchases}/><footer className="business-modal-footer"><button className="btn" onClick={() => window.print()}><Printer size={16}/> Imprimir / guardar PDF</button><button className="btn primary" onClick={() => setSettlementCurrency(null)}>Cerrar</button></footer></BusinessDialog>}
  </section>;
}

function CashMovement({ state, currentUser, onAction, currency, onClose }: PageProps & { currentUser: SessionUser; currency: string; onClose: () => void }) {
  const operation = useOperation(onAction);
  const [kind, setKind] = useState("Egreso");
  const [supplierId, setSupplierId] = useState("");
  const [supplierDocumentType, setSupplierDocumentType] = useState("DNI");
  const [supplierDocument, setSupplierDocument] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [voucherIncluded, setVoucherIncluded] = useState("Sin comprobante");
  const suppliers = state.records.filter(record => record.module === "suppliers" && record.status !== "archived").sort((left, right) => String(left.data.name || "").localeCompare(String(right.data.name || ""), "es"));
  function selectSupplier(value: string) {
    setSupplierId(value);
    const supplier = suppliers.find(record => String(record.id) === value);
    if (!supplier) { setSupplierDocumentType("DNI"); setSupplierDocument(""); setSupplierName(""); return; }
    setSupplierDocumentType(["DNI", "RUC"].includes(stringOf(supplier, "documentType")) ? stringOf(supplier, "documentType") : "Otro documento");
    setSupplierDocument(stringOf(supplier, "document"));
    setSupplierName(stringOf(supplier, "name"));
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    const result = await operation.run({ type: "module", module: "cash", operation: "save", data: { date: String(values.get("date")), kind, currency: String(values.get("currency")), amount: Number(values.get("amount")), reason: String(values.get("reason")), detail: String(values.get("detail")), method: String(values.get("method")), reference: String(values.get("reference")), supplierId: supplierId ? Number(supplierId) : null, supplierDocumentType, supplierDocument, supplierName, voucherIncluded, voucherType: String(values.get("voucherType") || ""), voucherNumber: String(values.get("voucherNumber") || "") } }, "Movimiento registrado.");
    if (result) onClose();
  }
  return <BusinessDialog title="Nuevo movimiento de caja" busy={operation.busy} onClose={onClose}><form onSubmit={submit}><div className="business-modal-body">
    <div className="cash-movement-kind-buttons" role="group" aria-label="Tipo de movimiento"><button type="button" className={kind === "Egreso" ? "active" : ""} aria-pressed={kind === "Egreso"} onClick={() => setKind("Egreso")}>Egreso (−)</button><button type="button" className={kind === "Ingreso" ? "active" : ""} aria-pressed={kind === "Ingreso"} onClick={() => setKind("Ingreso")}>Ingreso (+)</button></div>
    <div className="form-grid"><label className="field">Sucursal<input value={state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal"} readOnly/></label><label className="field">Responsable<input value={currentUser.name} readOnly/></label><label className="field">Moneda<select name="currency" defaultValue={currency}><option value="PEN">PEN</option><option value="USD">USD</option><option value="EUR">EUR</option></select></label><label className="field">Importe *<input required type="number" name="amount" min="0.01" max="1000000" step="0.01"/></label><label className="field">Medio de pago<select name="method">{methods.map(method => <option key={method}>{method}</option>)}</select></label><label className="field">Fecha *<input type="date" required name="date" defaultValue={today()}/></label><label className="field business-span">Descripción del movimiento *<input name="reason" required maxLength={300} placeholder="Movilidad, pago menor…"/></label><label className="field business-span">Detalle adicional (opcional)<textarea name="detail" rows={2} maxLength={250}/></label><label className="field business-span">Referencia<input name="reference" maxLength={200}/></label></div>
    <details className="cash-movement-optional"><summary>Proveedor opcional</summary><div className="form-grid"><label className="field business-span">Usar proveedor guardado<select value={supplierId} onChange={event => selectSupplier(event.target.value)}><option value="">Captura manual o sin proveedor</option>{suppliers.map(record => <option key={record.id} value={record.id}>{stringOf(record, "name")} · {stringOf(record, "document") || "Sin documento"}</option>)}</select></label><label className="field">Tipo de documento<select value={supplierDocumentType} onChange={event => setSupplierDocumentType(event.target.value)}><option>DNI</option><option>RUC</option><option>Otro documento</option></select></label><label className="field">Número de documento<input maxLength={20} value={supplierDocument} onChange={event => setSupplierDocument(event.target.value)}/></label><label className="field business-span">Nombre completo / razón social<input maxLength={250} value={supplierName} onChange={event => setSupplierName(event.target.value)}/></label></div></details>
    <details className="cash-movement-optional"><summary>Comprobante opcional</summary><label className="field">Comprobante<select value={voucherIncluded} onChange={event => setVoucherIncluded(event.target.value)}><option>Sin comprobante</option><option>Con comprobante</option></select></label>{voucherIncluded === "Con comprobante" && <div className="form-grid"><label className="field">Tipo *<select name="voucherType" required><option value="">Seleccionar</option><option>Boleta</option><option>Factura</option><option>Nota de Venta</option></select></label><label className="field">Serie - número *<input name="voucherNumber" required maxLength={80}/></label></div>}</details>
    <Notice error={operation.error}/><p className="business-footnote">Registro contable local. No ejecuta pagos ni transferencias.</p></div><footer className="business-modal-footer"><button className="btn" type="button" disabled={operation.busy} onClick={onClose}>Cancelar</button><button className="btn primary" disabled={operation.busy}><Save size={16}/>{operation.busy ? "Guardando…" : `Guardar ${kind.toLocaleLowerCase("es")}`}</button></footer></form></BusinessDialog>;
}

function CashShiftPanel({ state, onAction, currentUser }: PageProps & { currentUser: SessionUser }) {
  const [closing, setClosing] = useState(false);
  const operation = useOperation(onAction);
  const shifts = state.records.filter(record => record.module === "cash" && record.data.recordType === "shift" && String(record.data.branchId || "main") === state.activeBranchId && Number(record.data.cashierId) === currentUser.id);
  const openShift = shifts.find(record => record.status === "open");
  const lastClosed = shifts.find(record => record.status === "closed");
  const movements = openShift ? state.records.filter(record => record.module === "cash" && record.data.recordType !== "shift" && Number(record.data.cashShiftId) === openShift.id && record.status === "active") : [];
  async function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await operation.run({ type: "module", module: "cash", operation: "openShift", data: { initialAmount: Number(form.get("initialAmount")) } }, "Turno abierto.");
  }
  return <>
    <section className="panel business-section cash-shift-panel">
      <div className="page-heading"><div><h2>Apertura y cierre de caja</h2><p className="muted">Turno individual · {currentUser.name} · {state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal"}</p></div><span className={`badge ${openShift ? "green" : state.settings.cashShiftEnabled ? "amber" : ""}`}>{openShift ? "Turno abierto" : state.settings.cashShiftEnabled ? "Caja cerrada" : "Desactivado"}</span></div>
      {openShift ? <div className="cash-shift-open"><div><strong>Turno #{openShift.id}</strong><small>Abierto {dateLabel(stringOf(openShift, "openedAt"))} · Fondo inicial {currencyMoney(numberOf(openShift, "initialAmount"), "PEN")}</small><small>{movements.length} movimientos vinculados a este turno</small></div><button className="btn primary" onClick={() => setClosing(true)}>Cerrar caja</button></div> : !state.settings.cashShiftEnabled ? <p className="business-footnote">Activa control por turno en Administración del negocio o en Configuración del Hotel. Al activarlo, los cobros en efectivo PEN requieren turno abierto.</p> : <form className="cash-shift-open-form" onSubmit={open}><label className="field">Fondo inicial en efectivo (PEN)<input name="initialAmount" type="number" min="0" max="1000000" step="0.01" required defaultValue="0.00"/></label><button className="btn primary" disabled={operation.busy}><Banknote size={16}/>{operation.busy ? "Abriendo…" : "Abrir turno"}</button></form>}
      <Notice error={operation.error} success={operation.success}/>
      {!openShift && lastClosed && <p className="business-footnote">Último cierre: {dateLabel(stringOf(lastClosed, "closedAt"))} · Diferencia {currencyMoney(numberOf(lastClosed, "difference"), "PEN")}</p>}
    </section>
    {closing && openShift && <CashShiftCloseDialog shift={openShift} movements={movements} onAction={onAction} onClose={() => setClosing(false)}/>}
  </>;
}

function cashShiftCategory(record: ModuleRecord) {
  const source = stringOf(record, "sourceModule");
  if (["sales", "sales-refund"].includes(source)) return "Ventas y devoluciones";
  if (source === "bookings") return "Adelantos y pagos de hotel";
  if (source === "workshop") return "Pagos de taller";
  if (source === "purchases") return "Pagos a proveedores";
  if (source === "exchange") return "Operaciones de divisas";
  return "Caja Chica manual";
}

function CashShiftCloseDialog({ shift, movements, onAction, onClose }: { shift: ModuleRecord; movements: ModuleRecord[]; onAction: DispatchAction; onClose: () => void }) {
  const operation = useOperation(onAction);
  const cashIncome = movements.filter(record => stringOf(record, "currency") === "PEN" && stringOf(record, "method") === "Efectivo" && stringOf(record, "kind") === "Ingreso").reduce((sum, record) => sum + numberOf(record, "amount"), 0);
  const cashExpense = movements.filter(record => stringOf(record, "currency") === "PEN" && stringOf(record, "method") === "Efectivo" && stringOf(record, "kind") === "Egreso").reduce((sum, record) => sum + numberOf(record, "amount"), 0);
  const expected = round(numberOf(shift, "initialAmount") + cashIncome - cashExpense);
  const groups = new Map<string, { income: number; expense: number }>();
  for (const record of movements) {
    const label = cashShiftCategory(record), current = groups.get(label) || { income: 0, expense: 0 };
    if (stringOf(record, "kind") === "Ingreso") current.income = round(current.income + numberOf(record, "amount"));
    if (stringOf(record, "kind") === "Egreso") current.expense = round(current.expense + numberOf(record, "amount"));
    groups.set(label, current);
  }
  async function close(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = await operation.run({ type: "module", module: "cash", operation: "closeShift", id: shift.id, data: { countedAmount: Number(form.get("countedAmount")), closingNote: String(form.get("closingNote")) } }, "Turno cerrado con arqueo guardado.");
    if (result) onClose();
  }
  return <BusinessDialog title={`Cerrar turno #${shift.id}`} wide busy={operation.busy} onClose={onClose}><form onSubmit={close}><div className="business-modal-body"><p>Arqueo PEN · fondo inicial <strong>{currencyMoney(numberOf(shift, "initialAmount"), "PEN")}</strong></p><div className="table-wrap"><table className="data-table"><thead><tr><th>Origen</th><th>Ingresos</th><th>Egresos</th></tr></thead><tbody>{[...groups.entries()].map(([label, totals]) => <tr key={label}><td>{label}</td><td>{currencyMoney(totals.income, "PEN")}</td><td>{currencyMoney(totals.expense, "PEN")}</td></tr>)}{!groups.size && <tr><td colSpan={3} className="empty-cell">Sin movimientos vinculados.</td></tr>}</tbody></table></div><div className="cash-shift-totals"><span>Entradas en efectivo<strong>{currencyMoney(cashIncome, "PEN")}</strong></span><span>Salidas en efectivo<strong>{currencyMoney(cashExpense, "PEN")}</strong></span><span>Efectivo esperado<strong>{currencyMoney(expected, "PEN")}</strong></span></div><label className="field">Efectivo contado *<input type="number" name="countedAmount" min="0" max="1000000" step="0.01" required defaultValue={expected.toFixed(2)}/></label><label className="field">Observación del cierre<textarea name="closingNote" maxLength={500} placeholder="Motivo de diferencia o nota de arqueo"/></label><p className="business-footnote">Efectivo esperado = fondo inicial + cobros en efectivo − egresos en efectivo. Tarjeta, transferencia y pagos digitales aparecen en el resumen, pero no suman al efectivo físico.</p><Notice error={operation.error}/></div><footer className="business-modal-footer"><button className="btn" type="button" disabled={operation.busy} onClick={onClose}>Volver</button><button className="btn primary" disabled={operation.busy}><Check size={16}/>{operation.busy ? "Cerrando…" : "Confirmar cierre"}</button></footer></form></BusinessDialog>;
}

function ExchangePage({ state, onAction, initialExchangeId, isAdmin, canViewReports }: PageProps & { initialExchangeId?: string; isAdmin: boolean; canViewReports: boolean }) {
  const exchanges = state.records.filter(record => record.module === "exchange" && record.status !== "archived" && record.status !== "cancelled");
  const initialSelectedId = linkedRecordId(initialExchangeId, exchanges);
  const [kind, setKind] = useState("Compra");
  const [currency, setCurrency] = useState("USD");
  const [amount, setAmount] = useState(0);
  const [rate, setRate] = useState(0);
  const [sunatQuote, setSunatQuote] = useState<{ date: string; buyRate: number; sellRate: number; source: string } | null>(null);
  const [selectedQuoteSide, setSelectedQuoteSide] = useState<"buy" | "sell" | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState("");
  const [receivedPen, setReceivedPen] = useState(0);
  const [receiptType, setReceiptType] = useState("Nota de venta");
  const [series, setSeries] = useState("N001");
  const storedMapping = state.settings.exchangeProductsByBranch?.[state.activeBranchId] || { USD: null, EUR: null };
  const [usdProductId, setUsdProductId] = useState(storedMapping.USD ? String(storedMapping.USD) : "");
  const [eurProductId, setEurProductId] = useState(storedMapping.EUR ? String(storedMapping.EUR) : "");
  const reportActive = Boolean(state.settings.exchangeProfitReports?.[state.activeBranchId]);
  const [selected, setSelected] = useState<number | null>(initialSelectedId);
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const operation = useOperation(onAction);
  const mappingOperation = useOperation(onAction);
  const reportOperation = useOperation(onAction);
  const form = useRef<HTMLFormElement>(null);
  const clearOperation = operation.clear;
  const shown = exchanges.filter(record => inPeriod(dateOf(record), from, to));
  const current = exchanges.find(record => record.id === selected);
  const balance = (code: string) => round(exchanges.filter(record => stringOf(record, "currency") === code).reduce((sum, record) => sum + (stringOf(record, "kind") === "Compra" ? 1 : -1) * numberOf(record, "amount"), 0));
  const converted = round(amount * rate);
  const configured = Boolean(storedMapping.USD && storedMapping.EUR);
  const linkedProduct = (code: "USD" | "EUR") => state.products.find(product => product.id === storedMapping[code]);
  const eligibleProducts = (code: "USD" | "EUR") => {
    const ownId = storedMapping[code] || Number(code === "USD" ? usdProductId : eurProductId) || null;
    const otherId = Number(code === "USD" ? eurProductId : usdProductId) || null;
    const otherCurrencyIds = new Set(Object.values(state.settings.exchangeProductsByBranch || {}).map(mapping => mapping?.[code === "USD" ? "EUR" : "USD"]).filter((value): value is number => typeof value === "number"));
    return state.products.filter(product => product.active && product.unit.toLowerCase() !== "servicio" && !product.managesBatches && product.id !== otherId && !otherCurrencyIds.has(product.id) && (product.id === ownId || (product.stock === 0 && !state.movements.some(movement => movement.productId === product.id))));
  };
  const reset = useCallback(() => { form.current?.reset(); setAmount(0); setRate(0); setSunatQuote(null); setSelectedQuoteSide(null); setQuoteError(""); setReceivedPen(0); setReceiptType("Nota de venta"); setSeries("N001"); clearOperation(); }, [clearOperation]);
  function changeCurrency(nextCurrency: "USD" | "EUR") {
    setCurrency(nextCurrency);
    setRate(0);
    setSunatQuote(null);
    setSelectedQuoteSide(null);
    setQuoteError("");
    setReceivedPen(0);
  }
  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat || selected !== null) return;
      if (event.key === "F9") {
        event.preventDefault();
        if (operation.busy) return;
        reset();
        form.current?.querySelector<HTMLInputElement>('input[aria-label="Cantidad de divisas"]')?.focus();
      } else if (event.key === "F12") {
        event.preventDefault();
        if (configured && !operation.busy) form.current?.requestSubmit();
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [configured, operation.busy, reset, selected]);
  async function refreshSunatQuote() {
    const quoteDate = form.current?.querySelector<HTMLInputElement>('input[name="date"]')?.value || "";
    if (!quoteDate) { setQuoteError("Selecciona una fecha para consultar."); return; }
    if (selectedQuoteSide) setRate(0);
    setSelectedQuoteSide(null);
    setQuoteLoading(true); setQuoteError(""); setSunatQuote(null);
    try {
      const response = await fetch("/api/exchange-rate?date=" + encodeURIComponent(quoteDate), { cache: "no-store" });
      const payload = await response.json() as { error?: unknown; date?: unknown; buyRate?: unknown; sellRate?: unknown; source?: unknown };
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "No se pudo consultar el tipo de cambio.");
      if (typeof payload.date !== "string" || typeof payload.buyRate !== "number" || typeof payload.sellRate !== "number" || typeof payload.source !== "string") throw new Error("La respuesta de la cotización no es válida.");
      setSunatQuote({ date: payload.date, buyRate: payload.buyRate, sellRate: payload.sellRate, source: payload.source });
    } catch (error) {
      setQuoteError(error instanceof Error ? error.message : "No se pudo consultar el tipo de cambio. Puedes ingresarlo manualmente.");
    } finally {
      setQuoteLoading(false);
    }
  }
  async function saveMapping() {
    const usd = Number(usdProductId), eur = Number(eurProductId);
    const result = await mappingOperation.run({ type: "saveExchangeProducts", branchId: state.activeBranchId, mappings: { USD: usd || null, EUR: eur || null } }, "Productos de USD y EUR vinculados a esta sucursal.");
    if (result) { setUsdProductId(String(usd)); setEurProductId(String(eur)); }
  }
  async function activateReport() {
    await reportOperation.run({ type: "activateExchangeReport", branchId: state.activeBranchId }, "Reporte de utilidades activado en esta sucursal.");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    const quoteMetadata: Record<string, JsonValue> = currency === "USD" && selectedQuoteSide && sunatQuote ? { exchangeRateMode: "Cotización externa", exchangeRateDate: sunatQuote.date, exchangeRateSource: sunatQuote.source, exchangeRateProvider: "apis.net.pe", exchangeRateSide: selectedQuoteSide === "buy" ? "Compra" : "Venta" } : { exchangeRateMode: "Ingreso manual" };
    const result = await operation.run({ type: "module", module: "exchange", operation: "save", data: { branchId: state.activeBranchId, warehouseId: state.activeWarehouseId, date: String(values.get("date")), kind, currency, amount, rate, ...quoteMetadata, clientName: String(values.get("clientName")), document: String(values.get("document")), paymentMethod: String(values.get("paymentMethod")), paymentCondition: "Contado", receiptType, series, receivedPen: kind === "Venta" ? Number(values.get("receivedPen")) : converted } }, "Operación local registrada.");
    if (result) { setSelected(result.state.records.filter(record => record.module === "exchange").sort((a, b) => b.id - a.id)[0]?.id || null); setAmount(0); setRate(0); setSelectedQuoteSide(null); setReceivedPen(0); }
  }
  function exportRows() { downloadCsv(`divisas-${today()}.csv`, [["Fecha", "Operación", "Cliente", "Documento", "Moneda", "Cantidad", "Tipo de cambio", "Origen de la tasa", "Fecha cotización", "Origen cotización", "Proveedor cotización", "Tipo cotización", "Total PEN", "Comprobante local"], ...shown.map(record => [dateOf(record), stringOf(record, "kind"), stringOf(record, "clientName"), stringOf(record, "document"), stringOf(record, "currency"), numberOf(record, "amount"), numberOf(record, "rate"), stringOf(record, "exchangeRateMode"), stringOf(record, "exchangeRateDate"), stringOf(record, "exchangeRateSource"), stringOf(record, "exchangeRateProvider"), stringOf(record, "exchangeRateSide"), round(numberOf(record, "amount") * numberOf(record, "rate")), stringOf(record, "receiptNumber")])]); }
  return <section className="business-screen">
    <div className="page-heading"><div><h1>POS Divisas</h1><p className="muted">{state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal"} · {state.warehouses.find(warehouse => warehouse.id === state.activeWarehouseId)?.name || "Almacén principal"}. USD consultable · EUR manual.</p></div>{reportActive && canViewReports && <Link className="btn" href="/sys/posdivisasreporte"><History size={16}/> Utilidades</Link>}</div>
    {isAdmin && <section className="panel business-section exchange-mapping">
      <div className="business-section-heading"><div><h2>Productos de divisa · {state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal"}</h2><p className="muted">Vincula dos productos físicos exclusivos. El saldo histórico sin almacén se carga al almacén principal.</p></div></div>
      <div className="form-grid">
        <label className="field">Producto para USD<select aria-label="Producto de USD" value={usdProductId} disabled={Boolean(storedMapping.USD) || mappingOperation.busy} onChange={event => setUsdProductId(event.target.value)}><option value="">Selecciona un producto…</option>{eligibleProducts("USD").map(product => <option key={product.id} value={product.id}>{product.name} · {product.code}</option>)}</select></label>
        <label className="field">Producto para EUR<select aria-label="Producto de EUR" value={eurProductId} disabled={Boolean(storedMapping.EUR) || mappingOperation.busy} onChange={event => setEurProductId(event.target.value)}><option value="">Selecciona un producto…</option>{eligibleProducts("EUR").map(product => <option key={product.id} value={product.id}>{product.name} · {product.code}</option>)}</select></label>
      </div>
      {(!eligibleProducts("USD").length || !eligibleProducts("EUR").length) && !configured && <p className="business-footnote">Crea productos físicos sin lotes, saldo ni movimientos previos en <Link className="text-link" href="/sys/inventarioproducto/index">Inventario</Link>. Puedes usar las unidades USD y EUR para identificarlos.</p>}
      <Notice error={mappingOperation.error} success={mappingOperation.success}/>
      <div className="business-submit-row"><span className="business-footnote">Una vez vinculados, los productos quedan reservados para POS Divisas.</span><button className="btn primary" type="button" disabled={mappingOperation.busy || !usdProductId || !eurProductId || usdProductId === eurProductId || Boolean(storedMapping.USD && storedMapping.EUR)} onClick={() => void saveMapping()}><Save size={16}/>{mappingOperation.busy ? "Guardando…" : "Guardar productos"}</button></div>
      {storedMapping.USD && storedMapping.EUR && !reportActive && <div className="exchange-report-activation"><div><strong>Reporte de utilidades opcional</strong><p className="business-footnote">Su activación es permanente para esta sucursal.</p></div><button className="btn" type="button" disabled={reportOperation.busy} onClick={() => void activateReport()}><History size={16}/>{reportOperation.busy ? "Activando…" : "Activar reporte"}</button><Notice error={reportOperation.error} success={reportOperation.success}/></div>}
    </section>}
    {!reportActive && !isAdmin && <p className="business-footnote">El reporte de utilidades no está activo para esta sucursal.</p>}
    {!configured && <p className="error">Un administrador debe vincular productos de USD y EUR para esta sucursal antes de operar.</p>}
    {configured && <p className="business-footnote exchange-linked-products">USD: {linkedProduct("USD")?.name || "Producto vinculado"} · Saldo {linkedProduct("USD")?.stock.toFixed(2) || "0.00"} · EUR: {linkedProduct("EUR")?.name || "Producto vinculado"} · Saldo {linkedProduct("EUR")?.stock.toFixed(2) || "0.00"}</p>}
    <Stats items={[{ label: "Saldo registrado USD", value: currencyMoney(balance("USD"), "USD") }, { label: "Saldo registrado EUR", value: currencyMoney(balance("EUR"), "EUR") }, { label: "Operaciones", value: String(exchanges.length), note: "Registro local" }]}/>
    <div className="exchange-layout">
      <form ref={form} className="panel exchange-form" onSubmit={submit}>
        <header><Banknote size={22}/><strong>POS Divisas</strong><span>USD consultable · EUR manual</span></header>
        <div className={`exchange-direction ${kind === "Venta" ? "selling" : ""}`}><span>{kind === "Compra" ? <ArrowDownLeft size={19}/> : <ArrowUpRight size={19}/>} {kind.toUpperCase()} DE {currency === "USD" ? "DÓLARES" : "EUROS"}</span><button className="btn" type="button" disabled={!configured} onClick={() => { if (selectedQuoteSide) setRate(0); setSelectedQuoteSide(null); setKind(kind === "Compra" ? "Venta" : "Compra"); }}><ArrowRightLeft size={16}/> Cambiar</button></div>
        <div className="business-section">
          <div className="form-grid"><label className="field">Moneda<select aria-label="Moneda de cambio" value={currency} onChange={event => changeCurrency(event.target.value as "USD" | "EUR")}><option value="USD">Dólares (USD)</option><option value="EUR">Euros (EUR)</option></select></label><label className="field">Fecha *<input name="date" type="date" required defaultValue={today()} disabled={!configured} onChange={() => { if (selectedQuoteSide) setRate(0); setSelectedQuoteSide(null); setSunatQuote(null); setQuoteError(""); }}/></label></div>
          <div className="exchange-conversion"><label className="field">{kind === "Compra" ? "Cliente entrega" : "Cliente recibe"} · {currency}<input aria-label="Cantidad de divisas" required type="number" min="0.01" step="0.01" max="1000000" value={amount || ""} onChange={event => setAmount(Number(event.target.value))} placeholder="0.00" disabled={!configured}/></label><label className="field exchange-rate">T.C.<input aria-label="Tipo de cambio" required type="number" min="0.0001" max="10000" step="0.0001" value={rate || ""} onChange={event => { setSelectedQuoteSide(null); setRate(Number(event.target.value)); }} placeholder="0.0000" disabled={!configured}/></label><div className="exchange-output"><small>{kind === "Compra" ? "Cliente recibe" : "Cliente entrega"} · PEN</small><strong>{money(converted)}</strong></div></div>
          {currency === "USD" && <section className="exchange-quote" aria-label="Cotización de dólares"><div className="exchange-quote-heading"><strong>Tipo de cambio USD</strong><small>Consulta externa · vía apis.net.pe</small></div><div className="exchange-quote-actions"><button className="btn" type="button" disabled={!configured || quoteLoading} onClick={() => void refreshSunatQuote()}>{quoteLoading ? "Consultando…" : sunatQuote ? "Actualizar cotización" : "Consultar cotización"}</button>{sunatQuote && <><button className={"btn " + (selectedQuoteSide === "buy" ? "selected" : "")} type="button" onClick={() => { setRate(sunatQuote.buyRate); setSelectedQuoteSide("buy"); }}>Compra {sunatQuote.buyRate.toFixed(4)}</button><button className={"btn " + (selectedQuoteSide === "sell" ? "selected" : "")} type="button" onClick={() => { setRate(sunatQuote.sellRate); setSelectedQuoteSide("sell"); }}>Venta {sunatQuote.sellRate.toFixed(4)}</button></>}</div>{sunatQuote && <small className="exchange-quote-source">Dato reportado como {sunatQuote.source} · fecha {dateLabel(sunatQuote.date)}. Verifica la tasa antes de usarla.</small>}{quoteError && <p className="error" role="alert">{quoteError} Se conserva la entrada manual.</p>}</section>}
          {kind === "Venta" && <div className="exchange-conversion"><label className="field">Importe recibido · PEN<input name="receivedPen" aria-label="Importe recibido en soles" required type="number" min={converted || 0.01} step="0.01" max="1000000" value={receivedPen || ""} onChange={event => setReceivedPen(Number(event.target.value))} placeholder="0.00" disabled={!configured}/></label><div className="exchange-output"><small>Vuelto · PEN</small><strong>{money(Math.max(0, round(receivedPen - converted)))}</strong></div></div>}
          <div className="form-grid"><label className="field">Nombre del cliente *<input name="clientName" required maxLength={250} placeholder="Nombre o razón social" disabled={!configured}/></label><label className="field">Documento{receiptType === "Factura" ? " · RUC de 11 dígitos *" : ""}<input name="document" maxLength={20} required={receiptType === "Factura"} disabled={!configured}/></label><label className="field">Condición de pago<select name="paymentCondition" defaultValue="Contado" disabled={!configured}><option value="Contado">Contado</option></select></label><label className="field">Medio de pago<select name="paymentMethod" defaultValue="Efectivo" disabled={!configured}><option>Efectivo</option><option>Tarjeta</option><option>Transferencia</option><option>Yape / Plin</option></select></label><label className="field">Comprobante local<select name="receiptType" value={receiptType} onChange={event => { const selectedType = event.target.value; setReceiptType(selectedType); setSeries(selectedType === "Factura" ? "F001" : selectedType === "Boleta" ? "B001" : "N001"); }} disabled={!configured}><option>Boleta</option><option>Factura</option><option>Nota de venta</option></select></label><label className="field">Serie local<input name="series" required maxLength={8} value={series} onChange={event => setSeries(event.target.value.toUpperCase())} disabled={!configured}/></label></div>
          <Notice error={operation.error} success={operation.success}/><p className="business-footnote">Compra y venta actualizan en una transacción el inventario de moneda y Caja Chica PEN. No ejecutan transferencias. Para USD se puede consultar una referencia de terceros atribuida a SUNAT; la tasa manual sigue disponible y EUR siempre requiere ingreso manual. Los registros no se editan; una corrección requiere una operación inversa.</p>
          <div className="business-submit-row"><button className="btn" type="button" disabled={operation.busy} onClick={reset}>Nuevo <kbd>F9</kbd></button><button className="btn primary" type="submit" disabled={!configured || operation.busy || amount <= 0 || rate <= 0 || (kind === "Venta" && receivedPen < converted)}><Save size={17}/>{operation.busy ? "Guardando…" : <>Guardar operación local <kbd>F12</kbd></>}</button></div>
        </div>
      </form>
      <aside className="panel business-section exchange-help"><h2>Control de divisas</h2><p>Las compras suman saldo de la moneda seleccionada; las ventas lo descuentan.</p><p>Saldo {currency}: <strong>{currencyMoney(balance(currency), currency)}</strong></p>{kind === "Venta" && amount > balance(currency) && <p className="error">La cantidad supera el saldo registrado.</p>}{reportActive && canViewReports ? <Link className="text-link" href="/sys/posdivisasreporte">Ver utilidad registrada <ArrowUpRight size={15}/></Link> : <p className="business-footnote">{reportActive ? "El reporte está activo; solicita el permiso de Reportes para consultarlo." : "El reporte opcional no está activo en esta sucursal."}</p>}</aside>
    </div>
    <div className="business-section-heading business-history-heading"><h2><History size={18}/> Últimas operaciones registradas</h2><button className="btn" onClick={exportRows}><Download size={16}/> Exportar CSV</button></div>
    <div className="business-filters"><Period from={from} to={to} setFrom={setFrom} setTo={setTo}/></div>
    <div className="panel table-wrap"><table className="data-table"><thead><tr><th>Fecha</th><th>Operación</th><th>Cliente</th><th>Moneda</th><th>Cantidad</th><th>T.C.</th><th>Total PEN</th><th>Comprobante</th><th>Constancia</th></tr></thead><tbody>{!shown.length && <tr><td colSpan={9} className="empty-cell">No hay operaciones en este período.</td></tr>}{shown.map(record => <tr key={record.id}><td>{dateLabel(dateOf(record))}</td><td><span className={`badge ${stringOf(record, "kind") === "Compra" ? "green" : "amber"}`}>{stringOf(record, "kind")}</span></td><td>{stringOf(record, "clientName")}</td><td>{stringOf(record, "currency")}</td><td>{numberOf(record, "amount").toFixed(2)}</td><td>{numberOf(record, "rate").toFixed(4)}</td><td>{money(round(numberOf(record, "amount") * numberOf(record, "rate")))}</td><td>{stringOf(record, "receiptNumber") || "—"}</td><td><button className="btn" onClick={() => setSelected(record.id)}>Ver</button></td></tr>)}</tbody></table></div>
    {current && <BusinessDialog title="Constancia local de cambio" onClose={() => setSelected(null)}><ExchangeReceipt state={state} record={current}/><footer className="business-modal-footer"><button className="btn" onClick={() => window.print()}><Printer size={16}/> Imprimir</button><button className="btn primary" onClick={() => setSelected(null)}>Cerrar</button></footer></BusinessDialog>}
  </section>;
}
