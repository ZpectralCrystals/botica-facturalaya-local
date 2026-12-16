"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { Banknote, CheckCircle2, ChevronRight, CreditCard, Download, FileText, History, Package, Plus, Printer, ReceiptText, Save, Search, ShoppingCart, Trash2, UserRound, Wallet, X } from "lucide-react";
import { convertCurrencyAmount, documentLabels, ICBPER_UNIT_RATE_PEN, money, moneyInCurrency, productSupportsDirectSale, restaurantDishOptionLabel, saleAmount, taxTypeShortLabel, type AppState, type DispatchAction, type DocumentType, type PaymentMethod, type Product, type ProductCustomFieldDefinition, type ReceivablesDashboardData, type ReceivablesDashboardSale, type ReceivablesOperationalBalance, type Sale } from "@/lib/domain";
import { limaBusinessDate } from "@/lib/business-date";
import { UbigeoSelector } from "./ubigeo-selector";
import "./sales.css";
import "./sales-presentations.css";

type PageProps = { state: AppState; onAction: DispatchAction };
type CartLine = { productId: number; quantity: number; price: number; presentationId?: number; priceOptionId?: number };
type SplitPaymentDraft = { method: Exclude<PaymentMethod, "Crédito">; amount: string; reference: string; cashReceived: string };
const paymentMethods: PaymentMethod[] = ["Efectivo", "Tarjeta", "Transferencia", "Yape / Plin", "Crédito"];
const documentTypes: DocumentType[] = ["01", "03", "77", "88"];
const operationalStatusLabels: Record<string, string> = { reserved: "Reservada", occupied: "Ocupada", received: "Recibida", diagnosis: "Diagnóstico", approval: "Por aprobar", repair: "En reparación", quality: "Control de calidad", finished: "Finalizada", delivered: "Entregada", ready: "Lista" };
const cents = (value: number) => Math.round((value + Number.EPSILON) * 100);
const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const currencyMoney = (value: number, currency: "PEN" | "USD") => new Intl.NumberFormat("es-PE", { style: "currency", currency }).format(value);
const documentPriceFromPEN = (amount: number, currency: "PEN" | "USD", exchangeRate: number) => currency === "USD" && exchangeRate > 0 ? roundMoney(amount / exchangeRate) : amount;
const productPriceInDocument = (amount: number, productCurrency: "PEN" | "USD", documentCurrency: "PEN" | "USD", exchangeRate: number) => roundMoney(convertCurrencyAmount(amount, productCurrency, documentCurrency, exchangeRate));
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const dateLabel = (value: string) => value ? new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", dateStyle: "short", ...(value.includes("T") ? { timeStyle: "short" as const } : {}) }).format(new Date(value.includes("T") ? value : `${value}T12:00:00-05:00`)) : "—";
const cashMovementHref = (movementId: number, date: string, branchId: string, warehouseId = "") => {
  const cashDate = date.includes("T") ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(date)) : date;
  return `/sys/cajachica?movementId=${movementId}&date=${encodeURIComponent(cashDate)}&branch=${encodeURIComponent(branchId)}&branchId=${encodeURIComponent(branchId)}${warehouseId ? `&warehouseId=${encodeURIComponent(warehouseId)}` : ""}`;
};
const saleMoney = (sale: Sale, amount: number) => moneyInCurrency(amount, sale.currency || "PEN", sale.exchangeRate || 1);
const errorText = (error: unknown) => error instanceof Error ? error.message : "No se pudo completar la operación.";
function productCustomSearchText(product: Product, field: ProductCustomFieldDefinition, products: Product[]) {
  const value = product.customValues?.[field.id];
  if (field.type === "productRelation" && Array.isArray(value)) return value.map(id => products.find(item => String(item.id) === id)?.name || "").join(" ");
  return Array.isArray(value) ? value.join(" ") : value ?? "";
}

function SalesDialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusable = () => [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select, textarea, a[href], [tabindex="0"]') ?? [])].filter(element => element.getClientRects().length > 0);
    focusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(); }
      if (event.key === "Tab") {
        const controls = focusable();
        const first = controls[0];
        const last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, []);
  return <div className="modal-backdrop sales-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} className={`modal sales-dialog ${wide ? "sales-dialog-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="modal-header sales-dialog-header"><h2 id={titleId}>{title}</h2><button type="button" className="sales-icon-button" aria-label="Cerrar" onClick={onClose}><X size={20} /></button></div>
      {children}
    </div>
  </div>;
}

function SplitPaymentsEditor({ rows, total, currency, onChange, onAdd, format }: { rows: SplitPaymentDraft[]; total: number; currency: "PEN" | "USD"; onChange: (rows: SplitPaymentDraft[]) => void; onAdd: () => void; format: (amount: number) => string }) {
  const distributed = rows.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
  const matches = cents(distributed) === cents(total);
  return <section className="sales-split-payments" aria-label="Pagos divididos">
    <header><strong>Distribuye el importe entre medios</strong><button className="btn small" type="button" disabled={rows.length >= 8} onClick={onAdd}>Agregar medio</button></header>
    {rows.map((payment, index) => <div className="sales-split-payment" key={index}>
      <label className="field">Medio de pago<select value={payment.method} onChange={event => onChange(rows.map((row, rowIndex) => rowIndex === index ? { ...row, method: event.target.value as SplitPaymentDraft["method"], cashReceived: event.target.value === "Efectivo" ? row.amount : "" } : row))}>{paymentMethods.filter(method => method !== "Crédito").map(method => <option key={method}>{method}</option>)}</select></label>
      <label className="field">Importe ({currency})<input type="number" min="0.01" step="0.01" value={payment.amount} onChange={event => onChange(rows.map((row, rowIndex) => rowIndex === index ? { ...row, amount: event.target.value, cashReceived: row.method === "Efectivo" && Number(row.cashReceived) === Number(row.amount) ? event.target.value : row.cashReceived } : row))}/></label>
      <label className="field">Referencia<input maxLength={200} value={payment.reference} onChange={event => onChange(rows.map((row, rowIndex) => rowIndex === index ? { ...row, reference: event.target.value } : row))}/></label>
      {payment.method === "Efectivo" && <label className="field">Efectivo recibido<input type="number" min={payment.amount || "0.01"} step="0.01" value={payment.cashReceived} onChange={event => onChange(rows.map((row, rowIndex) => rowIndex === index ? { ...row, cashReceived: event.target.value } : row))}/></label>}
      {rows.length > 2 && <button className="btn small" type="button" onClick={() => onChange(rows.filter((_, rowIndex) => rowIndex !== index))}>Quitar</button>}
    </div>)}
    <p className={matches ? "muted" : "error"}>Distribuido: {format(distributed)} · Total pagado: {format(total)}</p>
  </section>;
}

function DocLinks({ active }: { active: DocumentType }) {
  return <nav className="sales-doc-tabs panel" aria-label="Tipo de comprobante">
    <span className="sales-doc-active"><ReceiptText size={18} /> Creando {documentLabels[active]}</span>
    <div>{documentTypes.map(type => <Link aria-current={active === type ? "page" : undefined} key={type} href={`/sys/documentoelectronico/index/${type}/nuevo`}><FileText size={16} /> {type === "01" || type === "03" ? "Crear " : ""}{documentLabels[type]}</Link>)}</div>
  </nav>;
}

function getLineAmounts(line: CartLine, product: Product | undefined, discount: number, taxRate: number) {
  const lineTotalCents = Math.round(cents(line.price) * line.quantity * (1 - discount / 100));
  const subtotalCents = product?.taxType === "10" ? Math.round(lineTotalCents / (1 + taxRate / 100)) : lineTotalCents;
  const presentation = product?.presentations?.find(item => item.id === line.presentationId);
  const icbperUnits = product?.icbper ? line.quantity * (presentation?.factor || 1) : 0;
  const icbperCents = Math.round(icbperUnits * ICBPER_UNIT_RATE_PEN * 100);
  return { total: (lineTotalCents + icbperCents) / 100, subtotal: subtotalCents / 100, tax: (lineTotalCents - subtotalCents) / 100, icbper: icbperCents / 100, icbperUnits };
}

function availableStock(product: Product) {
  if (product.unit.toLowerCase() === "servicio") return Number.POSITIVE_INFINITY;
  if (!product.managesBatches) return product.stock;
  return product.batches.filter(batch => !batch.expiresAt || batch.expiresAt >= today()).reduce((sum, batch) => sum + batch.stock, 0);
}

function ProductPicker({ products, quotation, currency, exchangeRate, onSelect, onClose }: { products: Product[]; quotation: boolean; currency: "PEN" | "USD"; exchangeRate: number; onSelect: (product: Product, quantity: number, presentationId?: number) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [presentationId, setPresentationId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const unsupportedCount = products.filter(product => product.active && !productSupportsDirectSale(product.taxType)).length;
  const filtered = products.filter(product => product.active && productSupportsDirectSale(product.taxType) && `${product.name} ${product.code} ${product.brand} ${(product.presentations || []).map(presentation => `${presentation.name} ${presentation.code}`).join(" ")}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const product = products.find(item => item.id === selected);
  const presentation = product?.presentations?.find(item => String(item.id) === presentationId);
  const factor = presentation?.factor || 1;
  const maxQuantity = product ? availableStock(product) / factor : 0;
  const priceLabel = (amount: number, priceCurrency: "PEN" | "USD" = product?.priceCurrency || "PEN") => {
    if (priceCurrency !== currency && exchangeRate <= 0) return "Configura el tipo de cambio";
    return currencyMoney(productPriceInDocument(amount, priceCurrency, currency, exchangeRate), currency);
  };
  return <SalesDialog title="Buscar Producto" onClose={onClose}>
    <form onSubmit={event => { event.preventDefault(); if (product && quantity > 0) onSelect(product, quantity, presentation?.id); }}>
      <div className="modal-body sales-picker-body">
        <p className="sales-picker-intro"><ShoppingCart size={18} /> Aquí puedes buscar y seleccionar tu producto/Servicio</p>
        <label className="sales-search"><Search size={18} /><input aria-label="Buscar producto" placeholder="Buscar producto por nombre o código..." value={query} onChange={event => setQuery(event.target.value)} autoComplete="off" /></label>
        {unsupportedCount > 0 && <p className="sales-tax-notice" role="status">{unsupportedCount} producto(s) usan afectaciones tributarias aún no disponibles en ventas locales y no aparecen en esta lista.</p>}
        <div className="sales-picker-list">
          {!filtered.length && <div className="empty-state"><Package size={34} /><p>{products.some(item => item.active) ? "No se encontraron productos disponibles con esta búsqueda." : "Aún no tienes productos registrados."}</p><Link href="/sys/inventarioproducto/index" className="btn">Gestionar productos <ChevronRight size={16} /></Link></div>}
          {filtered.map(item => <label key={item.id} className={`sales-picker-item ${selected === item.id ? "selected" : ""}`}>
            <input type="radio" name="selectedProduct" value={item.id} checked={selected === item.id} onChange={() => { setSelected(item.id); setPresentationId(""); setQuantity(1); }} disabled={(!quotation && availableStock(item) <= 0) || ((currency === "USD" || (item.priceCurrency || "PEN") === "USD") && exchangeRate <= 0)} />
            <span><strong>{item.name}</strong><small>{item.code} · {item.unit} · Stock disponible: {availableStock(item)}{item.icbper ? ` · ICBPER ${money(ICBPER_UNIT_RATE_PEN)} por bolsa base` : ""}</small></span><b>{priceLabel(item.price, item.priceCurrency || "PEN")}</b>
          </label>)}
        </div>
        {product && <div className="sales-picker-quantity">{(product.presentations || []).length > 0 && <label className="field">Presentación<select value={presentationId} onChange={event => { setPresentationId(event.target.value); setQuantity(1); }}><option value="">Unidad base · {product.unit}</option>{product.presentations?.map(item => <option key={item.id} value={item.id}>{item.name} · {item.factor} {product.unit} · {priceLabel(item.price)}</option>)}</select></label>}<label className="field">Cantidad<input type="number" min={product.icbper ? "1" : "0.001"} step={product.icbper ? "1" : "0.001"} max={quotation ? undefined : maxQuantity} required value={quantity} onChange={event => setQuantity(Number(event.target.value))} /></label><p className="muted">Precio unitario: {priceLabel(presentation?.price ?? product.price)}{product.icbper && <><br />ICBPER: {money(ICBPER_UNIT_RATE_PEN)} por bolsa · {presentation ? `${presentation.factor} bolsas por presentación` : "1 bolsa por unidad"}</>}<br />{presentation ? `1 ${presentation.unit} = ${presentation.factor} ${product.unit}; stock disponible: ${availableStock(product)} ${product.unit}` : product.managesBatches ? "Se usarán primero los lotes próximos a vencer." : `${product.stock} ${product.unit} disponibles`}</p></div>}
      </div>
      <div className="modal-footer"><button className="btn primary" type="submit" disabled={!product || quantity <= 0}><Plus size={16} /> AGREGAR A LA LISTA</button><button className="btn" type="button" onClick={onClose}><X size={16} /> CERRAR</button></div>
    </form>
  </SalesDialog>;
}

export function SalePage({ state, onAction, documentType, initialQuoteId, pos = false }: PageProps & { documentType: DocumentType; initialQuoteId?: string; pos?: boolean }) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [clientId, setClientId] = useState<number | null>(null);
  const [clientName, setClientName] = useState("Consumidor final");
  const [clientDocument, setClientDocument] = useState("");
  const [clientAddress, setClientAddress] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [clientDistrict, setClientDistrict] = useState("");
  const [clientDistrictUbigeo, setClientDistrictUbigeo] = useState("");
  const [documentKind, setDocumentKind] = useState(documentType === "01" ? "RUC" : "DNI");
  const [discount, setDiscount] = useState(0);
  const [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Efectivo");
  const [initialPaymentMethod, setInitialPaymentMethod] = useState<PaymentMethod>("Efectivo");
  const [initialPaymentReference, setInitialPaymentReference] = useState("");
  const [paymentTermId, setPaymentTermId] = useState("");
  const [partialPayment, setPartialPayment] = useState(0);
  const [multiPayment, setMultiPayment] = useState(false);
  const [splitPayments, setSplitPayments] = useState<SplitPaymentDraft[]>([]);
  const [cashReceivedDraft, setCashReceivedDraft] = useState<number | null>(null);
  const [currency, setCurrency] = useState<"PEN" | "USD">("PEN");
  const [exchangeRate, setExchangeRate] = useState(0);
  const [rateLoading, setRateLoading] = useState(false);
  const [rateError, setRateError] = useState("");
  const [rateSource, setRateSource] = useState("");
  const [rateDate, setRateDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [showPicker, setShowPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState<Sale | null>(null);
  const [sourceQuoteId, setSourceQuoteId] = useState<number | null>(null);
  const [posSearch, setPosSearch] = useState("");
  const [posCategory, setPosCategory] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const sourceQuotePrefillRef = useRef("");
  const quotation = documentType === "88";
  const hasUsdCatalogPrices = state.products.some(product => product.priceCurrency === "USD");
  const cartHasUsdCatalogPrice = cart.some(line => state.products.find(product => product.id === line.productId)?.priceCurrency === "USD");
  const detractionProductCount = cart.reduce((count, line) => count + Number(Boolean(state.products.find(product => product.id === line.productId)?.detraccionCode)), 0);
  const sourceQuote = state.sales.find(sale => sale.id === sourceQuoteId && sale.type === "88");
  const paymentTerms = state.records.filter(record => record.module === "payment-terms" && record.status === "active");
  const selectedTerm = paymentTerms.find(record => record.id === Number(paymentTermId));
  const termMethod = paymentMethods.find(method => method === String(selectedTerm?.data.kind)) || paymentMethod;
  const activePaymentMethod = selectedTerm ? termMethod : paymentMethod;
  const cashPaymentMethod = activePaymentMethod === "Crédito" ? initialPaymentMethod : activePaymentMethod;
  const activeDueDate = selectedTerm ? activePaymentMethod === "Crédito" ? addDays(today(), Math.max(0, Number(selectedTerm.data.days || 0))) : "" : dueDate;
  const branchTax = state.records.find(record => record.module === "branches" && String(record.id) === state.activeBranchId)?.data.taxRate;
  const taxRate = typeof branchTax === "string" || typeof branchTax === "number" ? Number(branchTax) : state.settings.taxRate;
  const amountsInPEN = cart.map(line => {
    const priceInPEN = currency === "USD" ? Math.round(cents(line.price) * exchangeRate) / 100 : line.price;
    return getLineAmounts({ ...line, price: priceInPEN }, state.products.find(product => product.id === line.productId), discount, taxRate);
  });
  const subtotalInPEN = amountsInPEN.reduce((sum, amount) => sum + cents(amount.subtotal), 0) / 100;
  const taxInPEN = amountsInPEN.reduce((sum, amount) => sum + cents(amount.tax), 0) / 100;
  const icbperInPEN = amountsInPEN.reduce((sum, amount) => sum + cents(amount.icbper), 0) / 100;
  const totalInPEN = amountsInPEN.reduce((sum, amount) => sum + cents(amount.total), 0) / 100;
  const amounts = amountsInPEN.map(amount => currency === "USD" && exchangeRate > 0
    ? { subtotal: roundMoney(amount.subtotal / exchangeRate), tax: roundMoney(amount.tax / exchangeRate), icbper: roundMoney(amount.icbper / exchangeRate), icbperUnits: amount.icbperUnits, total: roundMoney(amount.total / exchangeRate) }
    : amount);
  const subtotal = currency === "USD" && exchangeRate > 0 ? roundMoney(subtotalInPEN / exchangeRate) : subtotalInPEN;
  const tax = currency === "USD" && exchangeRate > 0 ? roundMoney(taxInPEN / exchangeRate) : taxInPEN;
  const icbper = currency === "USD" && exchangeRate > 0 ? roundMoney(icbperInPEN / exchangeRate) : icbperInPEN;
  const total = currency === "USD" && exchangeRate > 0 ? roundMoney(totalInPEN / exchangeRate) : totalInPEN;
  const paid = quotation ? 0 : activePaymentMethod === "Crédito" ? partialPayment : total;
  const displayMoney = (amount: number) => currencyMoney(amount, currency);
  const showCashDetails = !quotation && !multiPayment && paid > 0 && cashPaymentMethod === "Efectivo";
  const cashReceived = cashReceivedDraft ?? paid;
  const cashChange = Math.max(0, cashReceived - paid);

  const chooseCurrency = (nextCurrency: "PEN" | "USD") => {
    if (nextCurrency === currency) return;
    if (cart.length > 0 && exchangeRate <= 0) { setError("Indica un tipo de cambio antes de cambiar la moneda de una venta con productos."); return; }
    if (cart.length > 0) {
      const factor = nextCurrency === "USD" ? 1 / exchangeRate : exchangeRate;
      setCart(lines => lines.map(line => ({ ...line, price: roundMoney(line.price * factor) })));
      setPartialPayment(value => roundMoney(value * factor));
      setCashReceivedDraft(value => value === null ? null : roundMoney(value * factor));
    }
    setCurrency(nextCurrency);
    setError("");
  };

  const queryExchangeRate = async () => {
    setRateLoading(true);
    setRateError("");
    try {
      const date = today();
      const response = await fetch("/api/exchange-rate?date=" + encodeURIComponent(date), { cache: "no-store" });
      const payload = await response.json() as { error?: unknown; date?: unknown; buyRate?: unknown; sellRate?: unknown; source?: unknown };
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "No se pudo consultar el tipo de cambio.");
      if (typeof payload.date !== "string" || typeof payload.sellRate !== "number" || typeof payload.source !== "string") throw new Error("La respuesta del tipo de cambio no es válida.");
      setExchangeRate(payload.sellRate);
      setRateDate(payload.date);
      setRateSource(payload.source);
    } catch (caught) {
      setRateError(errorText(caught));
    } finally {
      setRateLoading(false);
    }
  };

  useEffect(() => {
    const quoteIdText = initialQuoteId || "";
    if (!quoteIdText || sourceQuotePrefillRef.current === quoteIdText) return;
    const timer = window.setTimeout(() => {
      if (sourceQuotePrefillRef.current === quoteIdText) return;
      sourceQuotePrefillRef.current = quoteIdText;
      if (pos || !["01", "03"].includes(documentType)) { setError("Abre una cotización desde una factura o boleta."); return; }
      const quoteId = Number(quoteIdText);
      const quote = state.sales.find(sale => sale.id === quoteId && sale.type === "88");
      if (!Number.isSafeInteger(quoteId) || !quote || quote.status !== "registered") { setError("La cotización no está disponible en esta sucursal."); return; }
      const existingConversion = state.sales.find(sale => sale.quoteId === quote.id && sale.status === "registered");
      if (existingConversion) { setError(`La cotización ya está vinculada a la venta ${existingConversion.number}.`); return; }
      const quoteCurrency = quote.currency === "USD" ? "USD" : "PEN";
      const quoteRate = quoteCurrency === "USD" ? Number(quote.exchangeRate || 0) : Number(quote.items.find(item => item.catalogPriceCurrency === "USD")?.catalogPriceExchangeRate || 0);
      if (quoteCurrency === "USD" && (!Number.isFinite(quoteRate) || quoteRate <= 0)) { setError("La cotización USD no tiene un tipo de cambio válido."); return; }
      setSourceQuoteId(quote.id);
      setClientId(quote.clientId);
      setClientName(quote.clientName);
      setClientDocument(quote.clientDocument);
      setClientAddress(quote.clientAddress);
      const quoteClient = state.clients.find(client => client.id === quote.clientId);
      setClientEmail(quote.clientEmail || quoteClient?.email || "");
      setClientPhone(quote.clientPhone || quoteClient?.phone || "");
      setClientDistrict(quote.clientDistrict || quoteClient?.district || "");
      setClientDistrictUbigeo(quote.clientDistrictUbigeo || quoteClient?.districtUbigeo || "");
      setDocumentKind(documentType === "01" ? "RUC" : /^\d{8}$/.test(quote.clientDocument) ? "DNI" : "Sin documento");
      setCurrency(quoteCurrency);
      setExchangeRate(quoteCurrency === "USD" || quoteRate > 0 ? quoteRate : 0);
      setRateDate(quote.exchangeRateDate || "");
      setRateSource(quote.exchangeRateSource || "");
      setCart(quote.items.map(item => ({ productId: item.productId, quantity: item.quantity, price: documentPriceFromPEN(item.price, quoteCurrency, quoteRate), ...(item.presentationId ? { presentationId: item.presentationId } : {}), ...(item.priceOptionId ? { priceOptionId: item.priceOptionId } : {}) })));
      setDiscount(quote.discountPercent);
      setNotes(quote.notes);
      setError("");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [documentType, initialQuoteId, pos, state.sales, state.clients]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (completed || busy || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return;
      if (event.key === "F1") { event.preventDefault(); setShowPicker(true); }
      if (event.key === "F12" && !showPicker) { event.preventDefault(); formRef.current?.requestSubmit(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [completed, busy, showPicker]);

  const addProduct = (product: Product, quantity = 1, presentationId?: number) => {
    if ((currency === "USD" || (product.priceCurrency || "PEN") === "USD") && exchangeRate <= 0) { setError("Configura el tipo de cambio PEN por USD antes de agregar este producto."); return; }
    const current = cart.find(line => line.productId === product.id);
    const presentation = product.presentations?.find(item => item.id === presentationId);
    if (current && current.presentationId !== presentationId) { setError(`Elimina la línea de ${product.name} antes de cambiar su presentación.`); return; }
    const factor = presentation?.factor || 1;
    if (!quotation && ((current?.quantity ?? 0) + quantity) * factor > availableStock(product)) { setError(`Stock insuficiente para ${product.name}. Disponible: ${availableStock(product)} ${product.unit}.`); return; }
    setCart(lines => current ? lines.map(line => line.productId === product.id ? { ...line, quantity: Math.round((line.quantity + quantity) * 1000) / 1000 } : line) : [...lines, { productId: product.id, quantity, price: productPriceInDocument(presentation?.price ?? product.price, product.priceCurrency || "PEN", currency, exchangeRate), ...(presentation ? { presentationId: presentation.id } : {}) }]);
    setShowPicker(false);
    setError("");
  };
  const chooseClient = (value: string) => {
    const client = state.clients.find(item => item.id === Number(value));
    setClientId(client?.id ?? null);
    setClientName(client?.name ?? "Consumidor final");
    setClientDocument(client?.document ?? "");
    const address = client?.address?.trim() || "";
    const district = client?.district?.trim() || "";
    setClientAddress(address && district && !address.toLocaleLowerCase().includes(district.toLocaleLowerCase()) ? `${address}, ${district}` : address || district);
    setClientEmail(client?.email ?? "");
    setClientPhone(client?.phone ?? "");
    setClientDistrict(client?.district ?? "");
    setClientDistrictUbigeo(client?.districtUbigeo ?? "");
    setDocumentKind(client?.documentType ?? (documentType === "01" ? "RUC" : "DNI"));
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (!cart.length) { setError("Agrega al menos un producto a la venta."); return; }
    if (currency === "USD" && (!Number.isFinite(exchangeRate) || exchangeRate <= 0)) { setError("Indica un tipo de cambio válido para el comprobante en dólares."); return; }
    if (documentType === "01" && !/^\d{11}$/.test(clientDocument)) { setError("Para una factura, ingresa el RUC de 11 dígitos del cliente."); return; }
    if (!clientName.trim()) { setError("Ingresa el nombre del cliente."); return; }
    if (!Number.isFinite(discount) || discount < 0 || discount > 100) { setError("El descuento debe estar entre 0 y 100 %."); return; }
    if (cart.some(line => !Number.isFinite(line.price) || line.price < 0 || !Number.isFinite(line.quantity) || line.quantity <= 0)) { setError("Revisa los precios y cantidades de los productos."); return; }
    if (cart.some(line => { const product = state.products.find(item => item.id === line.productId); const presentation = product?.presentations?.find(item => item.id === line.presentationId); return product?.icbper === true && !Number.isInteger(line.quantity * (presentation?.factor || 1)); })) { setError("Los productos afectos a ICBPER requieren una cantidad entera de bolsas."); return; }
    if ((currency === "USD" || cartHasUsdCatalogPrice) && exchangeRate <= 0) { setError("Indica un tipo de cambio PEN por USD válido."); return; }
    if (paymentTerms.length && !quotation && !selectedTerm && !multiPayment) { setError("Selecciona una condición de pago o registra varios medios de pago."); return; }
    if (activePaymentMethod === "Crédito" && !quotation && (!activeDueDate || partialPayment < 0 || partialPayment > total)) { setError("Indica una fecha de vencimiento y un pago inicial entre cero y el total."); return; }
    if (multiPayment) {
      if (splitPayments.length < 2 || splitPayments.some(payment => !Number.isFinite(Number(payment.amount)) || Number(payment.amount) <= 0)) { setError("Agrega al menos dos pagos divididos con importes positivos."); return; }
      if (splitPayments.reduce((sum, payment) => sum + cents(Number(payment.amount)), 0) !== cents(paid)) { setError("La suma de los pagos divididos debe coincidir con el total pagado."); return; }
      if (splitPayments.some(payment => payment.method === "Efectivo" && (!Number.isFinite(Number(payment.cashReceived)) || Number(payment.cashReceived) < Number(payment.amount)))) { setError("El efectivo recibido debe cubrir el importe de cada pago en efectivo."); return; }
    }
    if (showCashDetails && (!Number.isFinite(cashReceived) || cashReceived < paid)) { setError("El total recibido en efectivo debe cubrir el importe aplicado."); return; }
    setBusy(true);
    try {
      const formData = new FormData(event.currentTarget as HTMLFormElement);
      const result = await onAction({ type: "createSale", sale: { type: documentType, clientId, clientName: clientName.trim(), clientDocument: clientDocument.trim(), clientAddress: clientAddress.trim(), clientEmail, clientPhone, clientDistrict: String(formData.get("clientDistrict") ?? clientDistrict), clientDistrictUbigeo: String(formData.get("clientDistrictUbigeo") ?? clientDistrictUbigeo), items: cart, currency, ...(currency === "USD" ? { exchangeRate, exchangeRateDate: rateDate, exchangeRateSource: rateSource } : {}), ...(cartHasUsdCatalogPrice ? { priceExchangeRate: exchangeRate } : {}), ...(sourceQuoteId ? { quoteId: sourceQuoteId } : {}), ...(showCashDetails ? { cashReceived } : {}), ...(multiPayment ? { initialPayments: splitPayments.map(payment => ({ method: payment.method, amount: Number(payment.amount), reference: payment.reference, ...(payment.method === "Efectivo" ? { cashReceived: Number(payment.cashReceived) } : {}) })) } : {}), discountPercent: discount, paymentMethod: activePaymentMethod, paid, initialPaymentMethod, initialPaymentReference, notes: notes.trim(), dueDate: activePaymentMethod === "Crédito" && !quotation ? activeDueDate : "", paymentTermId: multiPayment && !selectedTerm ? null : selectedTerm?.id ?? null } });
      if (!result.sale) throw new Error("El documento se guardó, pero no se recibió el comprobante. Revisa la lista de documentos antes de repetir la venta.");
      setCompleted(result.sale);
      setCart([]);
      setInitialPaymentMethod("Efectivo");
      setInitialPaymentReference("");
      setMultiPayment(false);
      setSplitPayments([]);
    } catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  };
  const reset = () => { setCompleted(null); setSourceQuoteId(null); setClientId(null); setClientName("Consumidor final"); setClientDocument(""); setClientAddress(""); setClientEmail(""); setClientPhone(""); setClientDistrict(""); setClientDistrictUbigeo(""); setDiscount(0); setNotes(""); setPaymentMethod("Efectivo"); setPaymentTermId(""); setPartialPayment(0); setMultiPayment(false); setSplitPayments([]); setCashReceivedDraft(null); setDueDate(""); setCurrency("PEN"); setExchangeRate(0); setRateDate(""); setRateSource(""); setRateError(""); setError(""); };
  if (completed) return <section className="sales-page sales-success">
    <div className="panel sales-success-heading"><CheckCircle2 size={34} /><div><h1>{documentLabels[completed.type]} guardada</h1><p>{completed.number} · {quotation ? "Cotización registrada sin afectar stock." : "Venta registrada. Inventario actualizado."}</p></div><button className="btn primary" onClick={() => window.print()}><Printer size={17} /> Imprimir</button><button className="btn" onClick={reset}><Plus size={17} /> Nueva {quotation ? "cotización" : "venta"}</button><Link className="btn" href="/sys/dashboard">Ir al inicio</Link></div>
    <Receipt state={state} sale={completed} />
  </section>;

  const searchableFields = (state.settings.productCustomFields || []).filter(field => field.searchable);
  const unsupportedPosProductCount = state.products.filter(product => product.active && !product.exchangeProduct && !productSupportsDirectSale(product.taxType)).length;
  const activeProducts = state.products.filter(product => product.active && !product.exchangeProduct && productSupportsDirectSale(product.taxType) && `${product.name} ${product.code} ${searchableFields.map(field => productCustomSearchText(product, field, state.products)).join(" ")}`.toLowerCase().includes(posSearch.toLowerCase()) && (!posCategory || product.categoryId === Number(posCategory)));
  return <section className={`sales-page ${pos ? "sales-pos" : ""}`}>
    {pos ? <div className="page-heading"><div><h1><ShoppingCart size={24} /> Punto de Venta</h1><p className="muted">Venta rápida · {state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal"}</p></div><Link className="btn" href="/sys/reportedocumentos"><ReceiptText size={16} /> Ver documentos</Link></div> : <DocLinks active={documentType} />}
    {sourceQuote && <p className="business-info">Venta desde cotización {sourceQuote.number}. Revisa precios, disponibilidad y datos del cliente antes de guardarla.</p>}
    {pos && unsupportedPosProductCount > 0 && <p className="sales-tax-notice" role="status">{unsupportedPosProductCount} producto(s) con afectación tributaria pendiente no se incluyen en ventas locales.</p>}
    <div className={pos ? "sales-pos-layout" : ""}>
      {pos && <div className="panel sales-pos-catalog"><label className="sales-search"><Search size={18} /><input aria-label="Buscar productos del punto de venta" placeholder="Buscar producto o código..." value={posSearch} onChange={event => setPosSearch(event.target.value)} /></label><div className="sales-pos-categories"><button className={`pill ${!posCategory ? "active" : ""}`} onClick={() => setPosCategory("")}>Todos</button>{state.categories.map(category => <button key={category.id} className={`pill ${posCategory === String(category.id) ? "active" : ""}`} onClick={() => setPosCategory(String(category.id))}>{category.name}</button>)}</div><div className="sales-pos-grid">{activeProducts.map(product => <button key={product.id} type="button" className="sales-product-tile" onClick={() => addProduct(product)} disabled={availableStock(product) <= 0 || ((currency === "USD" || product.priceCurrency === "USD") && exchangeRate <= 0)}>{product.photoUrl ? <span className="sales-product-symbol sales-product-photo"><Image src={product.photoUrl} alt="" width={56} height={56} unoptimized/></span> : <span className="sales-product-symbol"><Package size={30} /></span>}<small>{product.code}</small><strong>{product.name}</strong><span className="sales-product-price">{((currency === "USD" || product.priceCurrency === "USD") && exchangeRate <= 0) ? "Configura T.C." : displayMoney(productPriceInDocument(product.price, product.priceCurrency || "PEN", currency, exchangeRate))}</span>{product.icbper && <small>+ {money(ICBPER_UNIT_RATE_PEN)} ICBPER / bolsa</small>}<span className={availableStock(product) <= product.minStock ? "sales-stock-low" : "muted"}>{availableStock(product)} {product.unit}</span></button>)}</div>{!activeProducts.length && <div className="empty-state"><Package size={38} /><h3>{state.products.some(product => product.active && !product.exchangeProduct) ? "No se encontraron productos disponibles" : "No hay productos para mostrar"}</h3><p>{unsupportedPosProductCount > 0 ? `${unsupportedPosProductCount} producto(s) usan afectaciones tributarias aún no admitidas en ventas locales.` : "Registra tus productos y su stock para comenzar a vender."}</p><Link className="btn primary" href="/sys/inventarioproducto/index">Gestionar productos</Link></div>}</div>}
      <form ref={formRef} onSubmit={submit} className="panel sales-form">
        <h2 className="sales-section-title"><UserRound size={16} /> CLIENTE:</h2>
        <div className="sales-client-fields">
          <label className="field sales-client-picker">Cliente registrado<select aria-label="Cliente registrado" value={clientId ?? ""} onChange={event => chooseClient(event.target.value)}><option value="">Consumidor final / ingreso manual</option>{state.clients.filter(client => client.active).map(client => <option key={client.id} value={client.id}>{client.name}{client.document ? ` · ${client.document}` : ""}</option>)}</select></label>
          <label className="field">Tipo Doc.Ident.<select value={documentKind} onChange={event => setDocumentKind(event.target.value)} disabled={documentType === "01"}><option>DNI</option><option>RUC</option><option>CE</option><option>Sin documento</option></select></label>
          <label className="field">N° de Documento{documentType === "01" && <span className="sales-required"> *</span>}<input value={clientDocument} onChange={event => { setClientDocument(event.target.value); setClientId(null); }} maxLength={documentKind === "RUC" ? 11 : documentKind === "DNI" ? 8 : 20} inputMode={documentKind === "DNI" || documentKind === "RUC" ? "numeric" : "text"} placeholder="Número de documento" required={documentType === "01"} /></label>
          <label className="field sales-client-name">Nombre / Razón Social <span className="sales-required">*</span><input required value={clientName} onChange={event => { setClientName(event.target.value); setClientId(null); }} placeholder="Nombre o Razón Social Aquí" /></label>
          <label className="field sales-client-address">Dirección<input value={clientAddress} onChange={event => setClientAddress(event.target.value)} placeholder="Escribe aquí la dirección completa" /></label>
          <label className="field">Celular<input type="tel" maxLength={30} value={clientPhone} onChange={event => setClientPhone(event.target.value)} placeholder="Número de celular" /></label>
          <label className="field">Correo electrónico<input type="email" maxLength={254} value={clientEmail} onChange={event => setClientEmail(event.target.value)} placeholder="correo@ejemplo.com" /></label>
          <UbigeoSelector key={`${clientId ?? "manual"}:${clientDistrict}:${clientDistrictUbigeo}`} label="UBIGEO" fieldName="clientDistrict" codeName="clientDistrictUbigeo" initialValue={clientDistrict} initialCode={clientDistrictUbigeo}/>
        </div>
        <div className="sales-cart-heading"><h2 className="sales-section-title">LISTA DE PRODUCTOS:</h2><button className="btn success" type="button" onClick={() => setShowPicker(true)}><Plus size={18} /> AGREGAR (F1)</button></div>
        <div className="table-wrap sales-cart-wrap"><table className="data-table sales-cart"><thead><tr><th>Descripción</th>{!pos && <><th>Tipo IGV</th><th>Und/Medida</th></>}<th>Precio ({currency})</th><th>Cantidad</th>{!pos && <><th>Sub.Total</th><th>IGV</th></>}<th>Importe</th><th><span className="sales-sr-only">Acciones</span></th></tr></thead><tbody>
          {cart.map((line, index) => { const product = state.products.find(item => item.id === line.productId); const presentation = product?.presentations?.find(item => item.id === line.presentationId); const amount = amounts[index]; const activePriceOptions = product?.multiplePrices && !presentation ? product.priceOptions || [] : []; return <tr key={line.productId}><td><strong>{product?.name ?? "Producto"}</strong><small className="sales-line-code">{product?.code}{presentation ? ` · ${presentation.name} (${presentation.factor} ${product?.unit})` : ""}</small>{product?.icbper && <small className="sales-line-code">ICBPER · {amount.icbperUnits} bolsa(s) × {money(ICBPER_UNIT_RATE_PEN)}</small>}</td>{!pos && <><td>{product ? taxTypeShortLabel(product.taxType) : "—"}</td><td>{presentation?.unit || product?.unit}</td></>}<td>{activePriceOptions.length > 0 && <label className="sales-price-option"><span className="sales-sr-only">Lista de precio</span><select aria-label={`Lista de precio de ${product?.name}`} value={line.priceOptionId ?? ""} onChange={event => { const option = activePriceOptions.find(item => String(item.id) === event.target.value); setCart(lines => lines.map(item => item.productId === line.productId ? { ...item, priceOptionId: option?.id, price: productPriceInDocument(option?.price ?? product?.price ?? 0, product?.priceCurrency || "PEN", currency, exchangeRate) } : item)); }}><option value="">Estándar · {displayMoney(productPriceInDocument(product?.price || 0, product?.priceCurrency || "PEN", currency, exchangeRate))}</option>{activePriceOptions.map(option => <option key={option.id} value={option.id}>{option.name} · {displayMoney(productPriceInDocument(option.price, product?.priceCurrency || "PEN", currency, exchangeRate))}</option>)}</select></label>}<input className="sales-number" aria-label={`Precio de ${product?.name}`} type="number" step="0.01" min={productPriceInDocument(presentation?.minPrice ?? product?.minPrice ?? 0, product?.priceCurrency || "PEN", currency, exchangeRate)} required value={line.price} onChange={event => setCart(lines => lines.map(item => item.productId === line.productId ? { ...item, price: Number(event.target.value) } : item))} /></td><td><input className="sales-number sales-quantity" aria-label={`Cantidad de ${product?.name}`} type="number" step={product?.icbper ? "1" : "0.001"} min={product?.icbper ? "1" : "0.001"} required value={line.quantity} onChange={event => setCart(lines => lines.map(item => item.productId === line.productId ? { ...item, quantity: Number(event.target.value) } : item))} /></td>{!pos && <><td>{displayMoney(amount.subtotal)}</td><td>{displayMoney(amount.tax)}</td></>}<td><strong>{displayMoney(amount.total)}</strong></td><td><button type="button" className="sales-icon-button sales-delete" aria-label={`Quitar ${product?.name}`} onClick={() => setCart(lines => lines.filter(item => item.productId !== line.productId))}><Trash2 size={16} /></button></td></tr>; })}
          {!cart.length && <tr><td colSpan={pos ? 5 : 9} className="sales-cart-empty"><ShoppingCart size={32} /><p>{pos ? "Selecciona productos para iniciar una venta" : "Agrega productos a tu comprobante"}</p><span>Busca por nombre o código con F1</span></td></tr>}
        </tbody></table></div>
        {!quotation && detractionProductCount > 0 && <p className="sales-tax-notice" role="status">{detractionProductCount} producto(s) del comprobante tienen código de detracción. Esta copia no calcula ni retiene el depósito SPOT. Verifica aplicabilidad, porcentaje, base y excepciones antes de registrar.</p>}
        <div className="sales-payment-title"><CreditCard size={17} /> DETALLE DOCUMENTO <span>{quotation ? "Cotización" : "Pago y resumen"}</span></div>
        <div className="sales-bottom-grid"><div className="sales-bottom-fields">
          <label className="field">Tipo de Moneda<select value={currency} onChange={event => chooseCurrency(event.target.value as "PEN" | "USD")}><option value="PEN">Soles (PEN)</option><option value="USD">Dólares (USD)</option></select></label>
          {(currency === "USD" || hasUsdCatalogPrices) && <div className="sales-currency-rate"><label className="field">Tipo de cambio (PEN por USD)<input type="number" min="0.0001" max="1000000" step="0.0001" required={currency === "USD" || cartHasUsdCatalogPrice} value={exchangeRate || ""} onChange={event => { setExchangeRate(Number(event.target.value)); setRateSource(""); setRateDate(""); }} placeholder="Ej. 3.7500"/><small>{currency === "USD" ? "Contabilidad, caja y saldos se guardan en PEN." : "Necesario al vender productos con precio USD. Caja y contabilidad permanecen en PEN."}</small></label><button className="btn" type="button" disabled={rateLoading} onClick={() => void queryExchangeRate()}>{rateLoading ? "Consultando…" : "Consultar tipo de cambio"}</button>{rateSource && <small className="sales-rate-source">Cotización reportada como {rateSource} · {dateLabel(rateDate)}. Verifica la tasa antes de emitir.</small>}{rateError && <p className="error" role="alert">{rateError}</p>}</div>}
          <label className="field">Descuento en %<div className="sales-input-addon"><span>%</span><input type="number" aria-label="Descuento en porcentaje" step="0.01" min="0" max="100" required value={discount} onChange={event => setDiscount(Number(event.target.value))} /></div></label>
          {!quotation && <>{paymentTerms.length ? <label className="field">Condición de pago<select required={!multiPayment} value={paymentTermId} onChange={event => { const nextTerm = paymentTerms.find(term => String(term.id) === event.target.value); setPaymentTermId(event.target.value); setDueDate(""); if (nextTerm && nextTerm.data.kind !== "Crédito") { setMultiPayment(false); setSplitPayments([]); } }}><option value="">Selecciona una condición</option>{paymentTerms.map(term => <option key={term.id} value={term.id}>{String(term.data.name)} · {String(term.data.kind)}{term.data.kind === "Crédito" ? ` · ${String(term.data.days)} días` : ""}</option>)}</select></label> : <label className="field">Forma de pago<select value={paymentMethod} onChange={event => { const nextMethod = event.target.value as PaymentMethod; setPaymentMethod(nextMethod); if (nextMethod === "Crédito") { setMultiPayment(false); setSplitPayments([]); } }}>{paymentMethods.map(method => <option key={method}>{method}</option>)}</select></label>}{selectedTerm?.data.category === "Billetera digital" && <aside className="sales-wallet-instructions"><div><strong>{String(selectedTerm.data.walletBrand || selectedTerm.data.name)}</strong>{typeof selectedTerm.data.holder === "string" && selectedTerm.data.holder && <span>Titular: {selectedTerm.data.holder}</span>}{typeof selectedTerm.data.phone === "string" && selectedTerm.data.phone && <span>Celular: {selectedTerm.data.phone}</span>}{typeof selectedTerm.data.description === "string" && selectedTerm.data.description && <small>{selectedTerm.data.description}</small>}</div>{selectedTerm.data.qrAvailable === true && <Image unoptimized width={104} height={104} src={`/api/payment-methods/${selectedTerm.id}/qr`} alt={`QR de ${String(selectedTerm.data.name)}`} />}</aside>}{activePaymentMethod === "Crédito" ? <div className="sales-credit-fields"><label className="field">Pago inicial ({currency})<input type="number" step="0.01" min="0" max={total} value={partialPayment} required onChange={event => setPartialPayment(Number(event.target.value))} /></label>{partialPayment > 0 && !multiPayment && <><label className="field">Medio del pago inicial<select value={initialPaymentMethod} onChange={event => setInitialPaymentMethod(event.target.value as PaymentMethod)}>{paymentMethods.filter(method => method !== "Crédito").map(method => <option key={method}>{method}</option>)}</select></label><label className="field">Referencia del pago inicial<input maxLength={200} value={initialPaymentReference} onChange={event => setInitialPaymentReference(event.target.value)} /></label></>}<label className="field">Vencimiento<input type="date" value={activeDueDate} required disabled={!!selectedTerm} onChange={event => setDueDate(event.target.value)} /></label></div> : paid > 0 && !multiPayment && <label className="field">Referencia del pago<input maxLength={200} value={initialPaymentReference} onChange={event => setInitialPaymentReference(event.target.value)} /></label>}</>}
          {!quotation && <label className="sales-multipay-toggle"><input type="checkbox" checked={multiPayment} disabled={paid <= 0 || Boolean(selectedTerm && activePaymentMethod !== "Crédito")} onChange={event => {
            const enabled = event.target.checked;
            setMultiPayment(enabled);
            if (enabled) {
              const suggested = activePaymentMethod === "Crédito" ? initialPaymentMethod : activePaymentMethod;
              const firstMethod: SplitPaymentDraft["method"] = suggested === "Crédito" ? "Efectivo" : suggested;
              const secondMethod: SplitPaymentDraft["method"] = paymentMethods.find((method): method is SplitPaymentDraft["method"] => method !== "Crédito" && method !== firstMethod) || "Tarjeta";
              const amount = Math.max(0, paid).toFixed(2);
              setSplitPayments([{ method: firstMethod, amount, reference: "", cashReceived: amount }, { method: secondMethod, amount: "0.00", reference: "", cashReceived: "0.00" }]);
              setCashReceivedDraft(null);
            } else setSplitPayments([]);
          }}/><span>Multipagos</span></label>}
          {multiPayment && <SplitPaymentsEditor rows={splitPayments} total={paid} currency={currency} onChange={setSplitPayments} onAdd={() => setSplitPayments(rows => [...rows, { method: "Tarjeta", amount: "0.00", reference: "", cashReceived: "0.00" }])} format={displayMoney}/>}
          {showCashDetails && <div className="sales-cash-details"><label className="field">Total recibido ({currency})<input type="number" step="0.01" min={paid} required value={cashReceived} onChange={event => setCashReceivedDraft(Number(event.target.value))}/></label><div className="sales-cash-change"><span>Vuelto</span><strong>{displayMoney(cashChange)}</strong></div></div>}
          <label className="field sales-notes">Observación<textarea rows={3} value={notes} onChange={event => setNotes(event.target.value)} placeholder="Escribe aquí una observación" /></label>
        </div><div className="sales-totals"><h3>Resumen:</h3><dl><div><dt>Subtotal:</dt><dd>{displayMoney(subtotal)}</dd></div><div><dt>Descuento aplicado:</dt><dd>{discount}%</dd></div><div><dt>IGV ({taxRate}%):</dt><dd>{displayMoney(tax)}</dd></div>{icbper > 0 && <div><dt>ICBPER:</dt><dd>{displayMoney(icbper)}</dd></div>}<div className="sales-grand-total"><dt>Total:</dt><dd>{displayMoney(total)}</dd></div>{!quotation && <><div><dt>Pagado:</dt><dd>{displayMoney(paid)}</dd></div><div><dt>Por cobrar:</dt><dd>{displayMoney(Math.max(0, total - paid))}</dd></div></>}</dl></div></div>
        {error && <p className="error sales-error" role="alert">{error}</p>}
        <div className="sales-submit"><button className="btn primary" type="submit" disabled={busy || !cart.length}><Save size={18} /> {busy ? "GUARDANDO..." : quotation ? "GUARDAR COTIZACIÓN (F12)" : "GUARDAR DOCUMENTO LOCAL (F12)"}</button><p className="muted">Documento local. No se envía a SUNAT.</p></div>
      </form>
    </div>
    {showPicker && <ProductPicker products={state.products.filter(product => !product.exchangeProduct)} quotation={quotation} currency={currency} exchangeRate={exchangeRate} onSelect={addProduct} onClose={() => setShowPicker(false)} />}
  </section>;
}

export function Receipt({ state, sale }: { state: AppState; sale: Sale }) {
  const payments = sale.payments?.length ? sale.payments : sale.paid > 0 ? [{ amount: sale.paid, method: sale.paymentMethod === "Crédito" ? "No registrado" : sale.paymentMethod, date: sale.date, reference: "", kind: "Saldo previo sin historial" }] : [];
  const branchId = sale.branchId || state.activeBranchId || "main";
  const issuer = sale.businessSnapshot || { ...state.settings, branchName: "Sucursal principal", branchCode: "PRINCIPAL" };
  const allPrintConfigs = state.records.filter(record => record.module === "print-settings" && record.status !== "archived" && String(record.data.branchId || "main") === branchId);
  const documentConfigs = allPrintConfigs.filter(record => String(record.data.documentType || "03") === sale.type);
  const papers = [...new Set(documentConfigs.map(record => record.data.paper === "Ticket 78 mm" ? "Ticket 78 mm" : "A4"))];
  const [paperChoice, setPaperChoice] = useState("");
  const paperName = papers.includes(paperChoice as "A4" | "Ticket 78 mm") ? paperChoice : papers.includes("A4") ? "A4" : papers[0] || "";
  const printConfig = documentConfigs.find(record => (record.data.paper === "Ticket 78 mm" ? "Ticket 78 mm" : "A4") === paperName)
    || (!documentConfigs.length ? allPrintConfigs.find(record => record.data.documentType === undefined) : undefined);
  const paper = (paperName || printConfig?.data.paper) === "Ticket 78 mm" ? "ticket" : "a4";
  const templateKey = typeof printConfig?.data.templateKey === "string" ? printConfig.data.templateKey : "classic";
  const fontSize = typeof printConfig?.data.fontSize === "string" ? printConfig.data.fontSize : "normal";
  const configuredColor = typeof printConfig?.data.color === "string" && /^#[\da-f]{6}$/i.test(printConfig.data.color) ? printConfig.data.color : null;
  const receiptStyle = configuredColor ? { "--receipt-accent": configuredColor } as CSSProperties : undefined;
  const footer = typeof printConfig?.data.footer === "string" && printConfig.data.footer.trim() ? printConfig.data.footer.trim() : `Gracias por tu compra · ${issuer.name}`;
  const idList = (value: unknown) => Array.isArray(value) ? value.filter((item): item is number => typeof item === "number") : [];
  const bankIds = idList(printConfig?.data.bankAccountIds);
  const paymentAccounts = printConfig?.data.showBankAccounts === false ? [] : (sale.paymentAccounts || []).filter(account => !bankIds.length || !account.id || bankIds.includes(account.id));
  const walletIds = idList(printConfig?.data.walletMethodIds).slice(0, 3);
  const walletQrs = printConfig?.data.showWalletQrs === true ? state.records.filter(record => record.module === "payment-terms" && record.status === "active" && walletIds.includes(record.id) && record.data.qrAvailable === true) : [];
  const images = Array.isArray(printConfig?.data.images) ? printConfig.data.images.filter((image): image is string => typeof image === "string" && image.startsWith("data:image/")) : [];
  return <>
    {papers.length > 1 && <div className="sales-receipt-print-tools"><label className="field">Papel para imprimir<select value={paperName} onChange={event => setPaperChoice(event.target.value)}>{papers.map(value => <option key={value}>{value}</option>)}</select></label></div>}
    <article className={`sales-receipt panel paper-${paper} template-${templateKey} font-${fontSize}`} style={receiptStyle}>
    <div className="sales-receipt-top"><div><h2>{issuer.name}</h2>{issuer.document && <p>RUC: {issuer.document}</p>}{issuer.address && <p>{issuer.address}</p>}{issuer.phone && <p>Tel. {issuer.phone}</p>}{sale.businessSnapshot && sale.branchId !== "main" && <p>{issuer.branchName} · {issuer.branchCode}</p>}</div><div className="sales-receipt-number"><strong>{documentLabels[sale.type].toUpperCase()}</strong><b>{sale.number}</b><span className={`badge ${sale.status === "cancelled" ? "sales-cancelled" : ""}`}>{sale.status === "cancelled" ? "ANULADO" : "REGISTRADO"}</span></div></div>
    {typeof printConfig?.data.topMessage === "string" && printConfig.data.topMessage.trim() && <p className="sales-receipt-custom-message">{printConfig.data.topMessage}</p>}
    {images.length > 0 && <div className="sales-receipt-custom-images">{images.map((image, index) => <Image key={index} src={image} alt={`Imagen del diseño ${index + 1}`} width={220} height={120} unoptimized/>)}</div>}
    <p className="sales-local-notice">DOCUMENTO LOCAL — SIN ENVÍO A SUNAT</p>
    <dl className="sales-receipt-client"><div><dt>Cliente</dt><dd>{sale.clientName}</dd></div><div><dt>Documento</dt><dd>{sale.clientDocument || "Sin documento"}</dd></div><div><dt>Fecha</dt><dd>{dateLabel(sale.date)}</dd></div><div><dt>Dirección</dt><dd>{sale.clientAddress || "—"}</dd></div>{sale.clientDistrict && <div><dt>Distrito</dt><dd>{sale.clientDistrict}</dd></div>}{sale.clientDistrictUbigeo && <div><dt>UBIGEO</dt><dd>{sale.clientDistrictUbigeo}</dd></div>}{sale.clientPhone && <div><dt>Celular</dt><dd>{sale.clientPhone}</dd></div>}{sale.clientEmail && <div><dt>Correo</dt><dd>{sale.clientEmail}</dd></div>}{sale.quoteId && <div><dt>Cotización origen</dt><dd>{state.sales.find(quote => quote.id === sale.quoteId)?.number || `#${sale.quoteId}`}</dd></div>}{sale.currency === "USD" && sale.exchangeRate && <div><dt>Tipo de cambio</dt><dd>S/ {sale.exchangeRate.toFixed(4)} por US$ 1</dd></div>}{sale.exchangeRateDate && <div><dt>Fecha cotización</dt><dd>{dateLabel(sale.exchangeRateDate)}</dd></div>}{sale.exchangeRateSource && <div><dt>Origen cotización</dt><dd>{sale.exchangeRateSource}</dd></div>}</dl>
    <div className="table-wrap"><table className="data-table"><thead><tr><th>Descripción</th><th>Cant.</th><th>P. unitario</th><th>Importe</th></tr></thead><tbody>{sale.items.map((item, index) => <tr key={`${item.productId}-${index}`}><td><strong>{item.name}</strong><small className="sales-line-code">{item.code} · {item.presentationName ? `${item.presentationName} · ${item.unit}` : item.unit}</small>{item.icbperAmount ? <small className="sales-line-code">ICBPER · {item.icbperUnits} bolsa(s) × {saleMoney(sale, item.icbperRate || ICBPER_UNIT_RATE_PEN)}</small> : null}{item.comboName && <small className="sales-line-code">Combo · {item.comboName}{item.comboSelections?.length ? ` · ${item.comboSelections.join(" · ")}` : ""}</small>}{item.priceOptionName && <small className="sales-line-code">Precio: {item.priceOptionName}</small>}{item.dishOptions?.filter(option => option.receiptMode === "inline").length ? <small className="sales-line-code">Opciones: {item.dishOptions.filter(option => option.receiptMode === "inline").map(option => restaurantDishOptionLabel(option)).join(" · ")}</small> : null}{item.dishOptions?.filter(option => option.receiptMode === "separate").map(option => <small key={`${option.groupId}-${option.optionId}`} className="sales-line-code">{option.selectionMode === "remove" ? restaurantDishOptionLabel(option) : `Adicional: ${option.groupName} · ${option.optionName}${option.price > 0 ? ` + ${saleMoney(sale, option.price)}` : ""}`}</small>)}{item.customValues && Object.entries(item.customValues).map(([name, value]) => <small key={name} className="sales-line-code">{name}: {Array.isArray(value) ? value.join(", ") : String(value)}</small>)}</td><td>{item.quantity}</td><td>{saleMoney(sale, item.price)}</td><td>{saleMoney(sale, item.total)}</td></tr>)}</tbody></table></div>
    {typeof printConfig?.data.detailMessage === "string" && printConfig.data.detailMessage.trim() && <p className="sales-receipt-custom-message">{printConfig.data.detailMessage}</p>}
    <div className="sales-receipt-bottom"><div><p><strong>Forma de pago:</strong> {sale.type === "88" ? "No aplica" : (sale.payments?.length || 0) > 1 ? "Multipagos" : sale.paymentMethod}</p>{sale.cashReceived !== undefined && <><p><strong>Efectivo recibido:</strong> {saleMoney(sale, sale.cashReceived)}</p><p><strong>Vuelto:</strong> {saleMoney(sale, sale.cashChange || 0)}</p></>}{sale.paymentTerm && <p><strong>Condición:</strong> {sale.paymentTerm}</p>}{sale.dueDate && <p><strong>Vencimiento:</strong> {dateLabel(sale.dueDate)}</p>}{sale.notes && <p><strong>Observación:</strong> {sale.notes}</p>}{sale.type === "88" && <p className="muted">Cotización informativa. No afecta inventario ni cuentas por cobrar.</p>}</div><dl><div><dt>Subtotal</dt><dd>{saleMoney(sale, sale.subtotal)}</dd></div><div><dt>Descuento aplicado</dt><dd>{sale.discountPercent}%</dd></div><div><dt>IGV</dt><dd>{saleMoney(sale, sale.tax)}</dd></div>{(sale.icbperTotal || 0) > 0 && <div><dt>ICBPER</dt><dd>{saleMoney(sale, sale.icbperTotal || 0)}</dd></div>}<div className="sales-grand-total"><dt>Total</dt><dd>{saleMoney(sale, saleAmount(sale))}</dd></div>{sale.type !== "88" && <><div><dt>Pagado</dt><dd>{saleMoney(sale, sale.paid)}</dd></div>{sale.status !== "cancelled" && sale.paid > saleAmount(sale) ? <div><dt>Saldo a favor</dt><dd>{saleMoney(sale, sale.paid - saleAmount(sale))}</dd></div> : <div><dt>Saldo</dt><dd>{saleMoney(sale, sale.status === "cancelled" ? 0 : Math.max(0, saleAmount(sale) - sale.paid))}</dd></div>}</>}</dl></div>
    {payments.length > 0 && <div className="sales-receipt-payments"><h3>Historial de pagos</h3><div className="table-wrap"><table className="data-table"><thead><tr><th>Tipo</th><th>Fecha</th><th>Importe</th><th>Medio</th><th>Referencia</th></tr></thead><tbody>{payments.map((payment, index) => <tr key={`${payment.date}-${index}`}><td>{payment.kind}</td><td>{dateLabel(payment.date)}</td><td>{saleMoney(sale, payment.amount)}</td><td>{payment.method}</td><td>{payment.reference || "—"}</td></tr>)}</tbody></table></div></div>}
    {paymentAccounts.length > 0 && <section className="sales-receipt-bank-accounts"><h3>Cuentas para pago</h3><div>{paymentAccounts.map((account, index) => <article key={`${account.bank}-${account.currency}-${index}`}><strong>{account.bank} · {account.currency === "PEN" ? "Soles" : account.currency === "USD" ? "Dólares" : account.currency}</strong><span>Titular: {account.holder}</span>{account.accountType && <span>Tipo: {account.accountType}</span>}<span>N.º de cuenta: {account.account}</span>{account.cci && <span>CCI: {account.cci}</span>}</article>)}</div></section>}
    {walletQrs.length > 0 && <section className="sales-receipt-wallet-qrs"><h3>Medios de pago</h3><div>{walletQrs.map(wallet => <article key={wallet.id}><Image src={`/api/payment-methods/${wallet.id}/qr`} alt={`QR de ${String(wallet.data.name || "billetera")}`} width={120} height={120} unoptimized/><strong>{String(wallet.data.name || wallet.data.walletBrand || "Billetera")}</strong></article>)}</div></section>}
    {typeof printConfig?.data.freeText === "string" && printConfig.data.freeText.trim() && <p className="sales-receipt-custom-message">{printConfig.data.freeText}</p>}
    {typeof printConfig?.data.businessLegend === "string" && printConfig.data.businessLegend.trim() && <p className="sales-receipt-business-legend">{printConfig.data.businessLegend}</p>}
    {sale.amazonTaxGlosa && <p className="sales-receipt-amazon-glosa">Bienes y servicios de la Amazonía · Ley 27037</p>}
    <p className="sales-receipt-footer">{footer}</p>
    </article>
  </>;
}

export function DocumentsPage({ state, onAction, initialSaleId, canEditClients = false, canRefundSales = false }: PageProps & { initialSaleId?: string; canEditClients?: boolean; canRefundSales?: boolean }) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const linkedSaleId = initialSaleId && /^\d+$/.test(initialSaleId) ? Number(initialSaleId) : null;
  const [selectedId, setSelectedId] = useState<number | null>(() => linkedSaleId !== null && Number.isSafeInteger(linkedSaleId) && state.sales.some(sale => sale.id === linkedSaleId) ? linkedSaleId : null);
  const [cancelId, setCancelId] = useState<number | null>(null);
  const [refundId, setRefundId] = useState<number | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundMethod, setRefundMethod] = useState<Exclude<PaymentMethod, "Crédito">>("Efectivo");
  const [refundReference, setRefundReference] = useState("");
  const [refundConfirmed, setRefundConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sales = state.sales.filter(sale => (!type || sale.type === type) && (!status || sale.status === status) && `${sale.number} ${sale.clientName} ${sale.clientDocument}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())).toSorted((a, b) => b.id - a.id);
  const selected = state.sales.find(sale => sale.id === selectedId);
  const hasRegisteredCreditNote = selected ? state.records.some(record => record.module === "credit-notes" && record.status === "registered" && Number(record.data.saleId) === selected.id) : false;
  const linkedClient = selected?.clientId ? state.clients.find(client => client.id === selected.clientId) : undefined;
  const convertedSale = selected?.type === "88" ? state.sales.find(sale => sale.quoteId === selected.id && sale.status === "registered") : undefined;
  const cancelling = state.sales.find(sale => sale.id === cancelId);
  const refunding = state.sales.find(sale => sale.id === refundId);
  const refundableAmount = refunding ? Math.max(0, cents(refunding.paid) - cents(saleAmount(refunding))) / 100 : 0;
  const cancel = async () => {
    if (!cancelling || busy) return;
    setBusy(true); setError("");
    try { await onAction({ type: "cancelSale", id: cancelling.id }); setCancelId(null); }
    catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  };
  const refund = async (event: FormEvent) => {
    event.preventDefault();
    if (!refunding || busy) return;
    const amount = Number(refundAmount);
    if (!refundConfirmed) { setError("Confirma que la devolución ya se realizó fuera de la aplicación."); return; }
    if (!Number.isFinite(amount) || amount <= 0 || cents(amount) > cents(refundableAmount)) { setError("El importe debe ser positivo y no superar el saldo a favor."); return; }
    setBusy(true); setError("");
    try {
      await onAction({ type: "recordSaleRefund", id: refunding.id, amount, method: refundMethod, reference: refundReference, confirmed: true, branchId: refunding.branchId || state.activeBranchId, warehouseId: refunding.warehouseId || state.activeWarehouseId });
      setRefundId(null); setSelectedId(refunding.id);
      setRefundConfirmed(false); setRefundReference("");
    } catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  };
  return <section className="sales-page"><div className="page-heading"><div><h1>Comprobantes de pago</h1><p className="muted">Facturas, boletas, notas de venta y cotizaciones locales</p></div><Link href="/sys/documentoelectronico/index/77/nuevo" className="btn primary"><Plus size={17} /> Nueva venta</Link></div>
    <div className="panel sales-documents"><div className="toolbar sales-documents-toolbar"><label className="sales-search"><Search size={18} /><input aria-label="Buscar documentos" placeholder="Buscar número, cliente o documento..." value={query} onChange={event => setQuery(event.target.value)} /></label><label className="field">Tipo<select aria-label="Filtrar tipo de documento" value={type} onChange={event => setType(event.target.value)}><option value="">Todos los documentos</option>{documentTypes.map(item => <option key={item} value={item}>{documentLabels[item]}</option>)}</select></label><label className="field">Estado<select aria-label="Filtrar estado" value={status} onChange={event => setStatus(event.target.value)}><option value="">Todos</option><option value="registered">Registrados</option><option value="cancelled">Anulados</option></select></label></div>
      <div className="table-wrap"><table className="data-table"><thead><tr><th>Fecha</th><th>Comprobante</th><th>Cliente</th><th>Total</th><th>Saldo / crédito</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{sales.map(sale => { const balanceCents = cents(saleAmount(sale)) - cents(sale.paid); return <tr key={sale.id}><td>{dateLabel(sale.date)}</td><td><button className="sales-text-button" onClick={() => setSelectedId(sale.id)}>{sale.number}</button><small className="sales-line-code">{documentLabels[sale.type]}</small>{sale.quoteId && <small className="sales-line-code">Desde cotización {state.sales.find(quote => quote.id === sale.quoteId)?.number || `#${sale.quoteId}`}</small>}</td><td>{sale.clientName}<small className="sales-line-code">{sale.clientDocument}</small></td><td><strong>{saleMoney(sale, saleAmount(sale))}</strong></td><td>{saleMoney(sale, sale.type === "88" || sale.status === "cancelled" ? 0 : Math.abs(balanceCents) / 100)}{balanceCents < 0 && sale.status !== "cancelled" ? <small className="sales-line-code">Saldo a favor</small> : null}</td><td><span className={`badge ${sale.status === "cancelled" ? "sales-cancelled" : "sales-registered"}`}>{sale.status === "cancelled" ? "Anulado" : "Local"}</span></td><td><div className="sales-row-actions"><button className="btn" onClick={() => setSelectedId(sale.id)} aria-label={`Ver ${sale.number}`}><FileText size={16} /> Ver</button>{sale.status !== "cancelled" && <button className="sales-icon-button sales-delete" disabled={sale.type === "88" && state.sales.some(linkedSale => linkedSale.quoteId === sale.id && linkedSale.status === "registered")} title={sale.type === "88" && state.sales.some(linkedSale => linkedSale.quoteId === sale.id && linkedSale.status === "registered") ? "Anula primero la venta vinculada" : "Anular documento"} aria-label={`Anular ${sale.number}`} onClick={() => { setCancelId(sale.id); setError(""); }}><Trash2 size={17} /></button>}</div></td></tr>; })}{!sales.length && <tr><td colSpan={7}><div className="empty-state"><ReceiptText size={34} /><h3>No hay documentos para mostrar</h3><p>{query || type || status ? "Prueba con otros filtros." : "Crea tu primera venta desde el botón Nueva venta."}</p></div></td></tr>}</tbody></table></div><div className="sales-table-footer">{sales.length} documento{sales.length !== 1 ? "s" : ""} · Cada comprobante conserva moneda y tipo de cambio; saldos internos en PEN</div>
    </div>
    {selected && <SalesDialog title={`${documentLabels[selected.type]} · ${selected.number}`} wide onClose={() => setSelectedId(null)}><div className="modal-body"><Receipt state={state} sale={selected} /></div><div className="modal-footer"><button className="btn" onClick={() => setSelectedId(null)}>Cerrar</button>{canEditClients && linkedClient && <Link className="btn" href={`/sys/client?clientId=${linkedClient.id}`}>Abrir ficha del cliente</Link>}{canRefundSales && selected.status === "registered" && selected.type !== "88" && cents(selected.paid) > cents(saleAmount(selected)) && hasRegisteredCreditNote && <button className="btn" onClick={() => { setRefundId(selected.id); setRefundAmount(((cents(selected.paid) - cents(saleAmount(selected))) / 100).toFixed(2)); setRefundMethod("Efectivo"); setRefundReference(""); setRefundConfirmed(false); setError(""); setSelectedId(null); }}>Registrar devolución · {money((cents(selected.paid) - cents(saleAmount(selected))) / 100)}</button>}{canRefundSales && selected.status === "registered" && selected.type !== "88" && cents(selected.paid) > cents(saleAmount(selected)) && !hasRegisteredCreditNote && <span className="muted">Registra una nota de crédito antes de devolver el saldo a favor.</span>}{selected.type === "88" && (convertedSale ? <span className="muted">Venta vinculada: {convertedSale.number}</span> : selected.status === "registered" && <><Link className="btn" href={`/sys/documentoelectronico/index/01/nuevo?cotizacion=${selected.id}`}>Usar en factura</Link><Link className="btn" href={`/sys/documentoelectronico/index/03/nuevo?cotizacion=${selected.id}`}>Usar en boleta</Link></>)}<button className="btn primary" onClick={() => window.print()}><Printer size={17} /> Imprimir</button></div></SalesDialog>}
    {refunding && <SalesDialog title={`Registrar devolución · ${refunding.number}`} onClose={() => { if (!busy) setRefundId(null); }}><form onSubmit={refund}><div className="modal-body sales-payment-modal"><p>Saldo a favor disponible: <strong>{money(refundableAmount)}</strong></p><p className="sales-warning">La devolución debe haberse realizado fuera de esta aplicación. Aquí solo se registra como egreso enlazado en Caja Chica; no se transfiere dinero.</p><label className="field">Importe devuelto (PEN)<input type="number" min="0.01" max={refundableAmount} step="0.01" required value={refundAmount} onChange={event => setRefundAmount(event.target.value)} /></label><label className="field">Medio<select value={refundMethod} onChange={event => setRefundMethod(event.target.value as Exclude<PaymentMethod, "Crédito">)}>{paymentMethods.filter(method => method !== "Crédito").map(method => <option key={method}>{method}</option>)}</select></label><label className="field">Referencia / operación<input maxLength={200} value={refundReference} onChange={event => setRefundReference(event.target.value)} /></label><label className="sales-multipay-toggle"><input type="checkbox" checked={refundConfirmed} onChange={event => setRefundConfirmed(event.target.checked)} /> Confirmo que el reembolso ya se realizó fuera de la aplicación.</label>{error && <p className="error" role="alert">{error}</p>}</div><div className="modal-footer"><button type="button" className="btn" disabled={busy} onClick={() => setRefundId(null)}>Cancelar</button><button type="submit" className="btn primary" disabled={busy || !refundConfirmed}>{busy ? "Guardando…" : "Registrar devolución"}</button></div></form></SalesDialog>}
    {cancelling && <SalesDialog title="Anular documento" onClose={() => { if (!busy) setCancelId(null); }}><div className="modal-body"><p>¿Anular <strong>{cancelling.number}</strong> por <strong>{saleMoney(cancelling, saleAmount(cancelling))}</strong>?</p><p>{cancelling.type === "88" ? "La cotización quedará marcada como anulada." : "El stock se devolverá al inventario y el documento quedará anulado en el historial."}</p>{cancelling.paid > 0 && <p className="sales-warning">Los cobros guardados en Caja Chica generarán un egreso local enlazado. La devolución del dinero al cliente se coordina fuera de la aplicación.</p>}{error && <p className="error" role="alert">{error}</p>}</div><div className="modal-footer"><button className="btn" disabled={busy} onClick={() => setCancelId(null)}>Volver</button><button className="btn danger" disabled={busy} onClick={cancel}>{busy ? "Anulando..." : "Sí, anular documento"}</button></div></SalesDialog>}
  </section>;
}

type OperationalReceivablesAccess = { bookings: boolean; workshop: boolean; bookingPayments: boolean; workshopPayments: boolean };
export function ReceivablesPage({ state, onAction, isAdmin = false, canViewCash = false, operationalAccess }: PageProps & { isAdmin?: boolean; canViewCash?: boolean; operationalAccess: OperationalReceivablesAccess }) {
  const [query, setQuery] = useState("");
  const [branchFilter, setBranchFilter] = useState(isAdmin ? "all" : state.activeBranchId);
  const [warehouseFilter, setWarehouseFilter] = useState("all");
  const [clientFilter, setClientFilter] = useState("");
  const [documentFilter, setDocumentFilter] = useState<"" | "01" | "03" | "77">("");
  const [saleFilter, setSaleFilter] = useState<"all" | "paid" | "pending" | "overdue" | "credit">("pending");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [consolidated, setConsolidated] = useState<ReceivablesDashboardData | null>(null);
  const [loadedConsolidatedKey, setLoadedConsolidatedKey] = useState("");
  const [refreshingConsolidated, setRefreshingConsolidated] = useState(false);
  const [loadErrorState, setLoadErrorState] = useState<{ key: string; message: string } | null>(null);
  const [paymentId, setPaymentId] = useState<number | null>(null);
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditPage, setAuditPage] = useState(1);
  const [statementOpen, setStatementOpen] = useState(false);
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [operationalPageSize, setOperationalPageSize] = useState(10);
  const [operationalPage, setOperationalPage] = useState(1);
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState<PaymentMethod>("Efectivo");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const consolidatedRequestKey = `${branchFilter}:${warehouseFilter}`;
  const loading = isAdmin && (loadedConsolidatedKey !== consolidatedRequestKey || refreshingConsolidated);
  const currentConsolidated = loadedConsolidatedKey === consolidatedRequestKey ? consolidated : null;
  const loadError = loadErrorState?.key === consolidatedRequestKey ? loadErrorState.message : "";

  const loadConsolidated = useCallback(async () => {
    const params = new URLSearchParams({ branchId: branchFilter, warehouseId: warehouseFilter });
    const response = await fetch(`/api/receivables-dashboard?${params.toString()}`, { cache: "no-store" });
    const result = await response.json() as ReceivablesDashboardData & { error?: string };
    if (!response.ok) throw new Error(result.error || "No se pudo cargar el consolidado de Cuentas por Cobrar.");
    return result;
  }, [branchFilter, warehouseFilter]);
  const refreshConsolidated = useCallback(async () => {
    setRefreshingConsolidated(true);
    try {
      setConsolidated(await loadConsolidated());
      setLoadedConsolidatedKey(consolidatedRequestKey);
      setLoadErrorState(null);
    } catch (caught) {
      setConsolidated(null);
      setLoadedConsolidatedKey(consolidatedRequestKey);
      setLoadErrorState({ key: consolidatedRequestKey, message: errorText(caught) });
    } finally {
      setRefreshingConsolidated(false);
    }
  }, [consolidatedRequestKey, loadConsolidated]);
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    void loadConsolidated().then(result => {
      if (!active) return;
      setConsolidated(result);
      setLoadedConsolidatedKey(consolidatedRequestKey);
      setLoadErrorState(null);
    }).catch(caught => {
      if (!active) return;
      setConsolidated(null);
      setLoadedConsolidatedKey(consolidatedRequestKey);
      setLoadErrorState({ key: consolidatedRequestKey, message: errorText(caught) });
    });
    return () => { active = false; };
  }, [isAdmin, loadConsolidated, state, consolidatedRequestKey]);

  const allSales: (Sale | ReceivablesDashboardSale)[] = isAdmin ? currentConsolidated?.sales || [] : state.sales;
  const branches = currentConsolidated?.branches || state.branches;
  const warehouses = isAdmin ? currentConsolidated?.warehouses || [] : state.warehouses;
  const selectedWarehouse = warehouses.find(warehouse => warehouse.id === warehouseFilter);
  const effectiveBranchFilter = warehouseFilter !== "all" && selectedWarehouse ? selectedWarehouse.branchId : branchFilter;
  const availableWarehouses = warehouses.filter(warehouse => branchFilter === "all" || warehouse.branchId === branchFilter);
  const operationalBalances: ReceivablesOperationalBalance[] = isAdmin
    ? (currentConsolidated?.operationalBalances || []).filter(item => (effectiveBranchFilter === "all" || item.branchId === effectiveBranchFilter) && (warehouseFilter === "all" || item.module === "bookings" || item.warehouseId === warehouseFilter))
    : state.records.filter(record => record.module === "bookings"
      ? operationalAccess.bookings && ["reserved", "occupied"].includes(record.status)
      : record.module === "workshop" && operationalAccess.workshop && !["archived", "cancelled", "delivered"].includes(record.status)).flatMap(record => {
      if (record.module !== "bookings" && record.module !== "workshop") return [];
      const moduleKey = record.module;
      const total = Number(record.data.total || 0), paid = Number(record.data.paid || 0);
      if (!Number.isFinite(total) || !Number.isFinite(paid) || total <= 0 || total - paid <= 0.009) return [];
      const branchId = String(record.data.branchId || state.activeBranchId);
      const warehouseId = String(record.data.warehouseId || "");
      const dateValue = moduleKey === "bookings" ? record.data.checkOut || record.data.checkIn : record.data.promisedAt;
      return [{
        id: record.id,
        module: moduleKey,
        number: String(record.data.documentNumber || record.data.number || `${moduleKey === "bookings" ? "Estadía" : "OS"} #${record.id}`),
        date: limaBusinessDate(typeof dateValue === "string" ? dateValue : record.createdAt),
        clientName: String(record.data.clientName || "Sin cliente"),
        status: record.status,
        total,
        paid,
        branchId,
        branchName: state.branches.find(branch => branch.id === branchId)?.name || "Sucursal",
        warehouseId,
        warehouseName: state.warehouses.find(warehouse => warehouse.id === warehouseId)?.name || "Almacén principal",
      }];
    });
  const operationalBalanceTotal = operationalBalances.reduce((sum, record) => sum + Math.max(0, record.total - record.paid), 0);
  const orderedOperationalBalances = [...operationalBalances].sort((left, right) => left.date.localeCompare(right.date) || left.module.localeCompare(right.module) || left.id - right.id);
  const filteredOperationalBalances = orderedOperationalBalances.filter(record => `${record.number} ${record.clientName} ${record.module} ${record.branchName} ${record.warehouseName}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const operationalPageCount = Math.max(1, Math.ceil(filteredOperationalBalances.length / operationalPageSize));
  const activeOperationalPage = Math.min(operationalPage, operationalPageCount);
  const visibleOperationalBalances = filteredOperationalBalances.slice((activeOperationalPage - 1) * operationalPageSize, activeOperationalPage * operationalPageSize);
  const auditEvents = isAdmin ? (currentConsolidated?.audit || []).filter(event => (branchFilter === "all" || event.branchId === branchFilter) && (warehouseFilter === "all" || event.warehouseId === warehouseFilter)) : [];
  const auditPageSize = 25;
  const auditPageCount = Math.max(1, Math.ceil(auditEvents.length / auditPageSize));
  const activeAuditPage = Math.min(auditPage, auditPageCount);
  const visibleAuditEvents = auditEvents.slice((activeAuditPage - 1) * auditPageSize, activeAuditPage * auditPageSize);
  const dateRangeInvalid = Boolean(dateFrom && dateTo && dateFrom > dateTo);
  const branchSales = allSales.filter(sale => sale.status === "registered" && sale.type !== "88"
    && (!isAdmin || branchFilter === "all" || (sale.branchId || state.activeBranchId) === branchFilter)
    && (!isAdmin || warehouseFilter === "all" || sale.warehouseId === warehouseFilter));
  const customerCreditTotal = branchSales.reduce((sum, sale) => sum + Math.max(0, cents(sale.paid) - cents(saleAmount(sale))), 0) / 100;
  const clientOptions = [...new Map(branchSales.map(sale => { const key = JSON.stringify([sale.clientDocument, sale.clientName]); return [key, { key, name: sale.clientName, document: sale.clientDocument }] as const; })).values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
  const statementClient = clientOptions.find(client => client.key === clientFilter);
  const statementSales = statementClient ? branchSales.filter(sale => JSON.stringify([sale.clientDocument, sale.clientName]) === clientFilter && (!dateFrom || sale.date >= dateFrom) && (!dateTo || sale.date <= dateTo)).toSorted((a, b) => a.date.localeCompare(b.date) || a.id - b.id) : [];
  const scopedSales = branchSales.filter(sale => {
    const balanceCents = cents(saleAmount(sale)) - cents(sale.paid);
    const matchesStatus = saleFilter === "all" || (saleFilter === "credit" ? balanceCents < 0 : saleFilter === "paid" ? balanceCents === 0 : saleFilter === "overdue" ? balanceCents > 0 && Boolean(sale.dueDate && sale.dueDate < today()) : balanceCents > 0);
    return !dateRangeInvalid && matchesStatus && (!documentFilter || sale.type === documentFilter)
      && (!clientFilter || JSON.stringify([sale.clientDocument, sale.clientName]) === clientFilter)
      && (!dateFrom || sale.date >= dateFrom) && (!dateTo || sale.date <= dateTo);
  });
  const filtered = scopedSales.filter(sale => `${sale.number} ${sale.clientName} ${sale.clientDocument}`.toLowerCase().includes(query.toLowerCase())).toSorted((a, b) => (a.dueDate || "9999-12-31").localeCompare(b.dueDate || "9999-12-31") || b.id - a.id);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const activePage = Math.min(page, pageCount);
  const visible = filtered.slice((activePage - 1) * pageSize, activePage * pageSize);
  const selected = allSales.find(sale => sale.id === paymentId);
  const historySale = allSales.find(sale => sale.id === historyId);
  const balance = selected ? (cents(saleAmount(selected)) - cents(selected.paid)) / 100 : 0;
  const debtByDocument = (type: "01" | "03" | "77" | null, currency: "PEN" | "USD") => scopedSales.reduce((sum, sale) => {
    if ((type && sale.type !== type) || (sale.currency || "PEN") !== currency) return sum;
    const penBalance = Math.max(0, saleAmount(sale) - sale.paid);
    const rate = Number(sale.exchangeRate || 0);
    if (currency === "USD") return sum + (rate > 0 ? penBalance / rate : 0);
    return sum + penBalance;
  }, 0);
  const usdWithoutRateCount = scopedSales.filter(sale => sale.currency === "USD" && !(Number(sale.exchangeRate) > 0) && cents(saleAmount(sale)) > cents(sale.paid)).length;
  const showBranch = isAdmin && branchFilter === "all";
  const branchNameFor = (sale: Sale | ReceivablesDashboardSale | undefined) => sale ? ("branchName" in sale ? sale.branchName : branches.find(branch => branch.id === (sale.branchId || state.activeBranchId))?.name || "Sucursal") : "";
  const warehouseNameFor = (sale: Sale | ReceivablesDashboardSale | undefined) => sale ? ("warehouseName" in sale ? sale.warehouseName : state.warehouses.find(warehouse => warehouse.id === sale.warehouseId)?.name || "Almacén principal") : "";
  const receiptHref = (sale: Sale | ReceivablesDashboardSale) => {
    const branchId = sale.branchId || state.activeBranchId || "main";
    return `/sys/reportedocumentos?saleId=${sale.id}&branchId=${encodeURIComponent(branchId)}${sale.warehouseId ? `&warehouseId=${encodeURIComponent(sale.warehouseId)}` : ""}`;
  };
  const paymentBranchName = branchNameFor(selected);
  const paymentWarehouseName = warehouseNameFor(selected);
  const historyBranchName = branchNameFor(historySale);
  const historyWarehouseName = warehouseNameFor(historySale);
  const clearFilters = () => { setQuery(""); setClientFilter(""); setDocumentFilter(""); setSaleFilter("pending"); setDateFrom(""); setDateTo(""); setPage(1); };
  const downloadReport = () => {
    const rows = [["Fecha emisión", "Documento", "Tipo", "Cliente", "Documento cliente", "Vencimiento", "Moneda documental", "Total PEN", "Abonado neto PEN", "Saldo / crédito PEN", "Saldo / crédito documental", "Sucursal", "Almacén"], ...filtered.map(sale => { const currency = sale.currency || "PEN", penBalance = (cents(saleAmount(sale)) - cents(sale.paid)) / 100, rate = Number(sale.exchangeRate || 0); return [sale.date, sale.number, documentLabels[sale.type], sale.clientName, sale.clientDocument, sale.dueDate, currency, saleAmount(sale).toFixed(2), sale.paid.toFixed(2), penBalance.toFixed(2), (currency === "USD" && rate > 0 ? penBalance / rate : penBalance).toFixed(2), branchNameFor(sale), warehouseNameFor(sale)]; })];
    const csv = `\uFEFF${rows.map(row => row.map(value => `"${String(value ?? "").replaceAll('"', '""')}"`).join(";")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `cuentas-por-cobrar-${today()}.csv`; anchor.click(); URL.revokeObjectURL(url);
  };

  const pay = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || busy) return;
    if (!Number.isFinite(amount) || amount <= 0 || cents(amount) > cents(balance)) { setError("El abono debe ser mayor a cero y no superar el saldo."); return; }
    setBusy(true); setError("");
    try {
      await onAction({
        type: "recordPayment", id: selected.id, amount, method, reference,
        ...(isAdmin ? { branchId: selected.branchId || state.activeBranchId, warehouseId: selected.warehouseId || "" } : {}),
      });
      if (isAdmin) await refreshConsolidated();
      setNotice(`Abono de ${money(amount)} registrado en ${selected.number}.`);
      setPaymentId(null);
    } catch (caught) { setError(errorText(caught)); }
    finally { setBusy(false); }
  };
  const openPayment = (sale: Sale | ReceivablesDashboardSale) => {
    setPaymentId(sale.id);
    setAmount((cents(saleAmount(sale)) - cents(sale.paid)) / 100);
    setMethod("Efectivo");
    setReference("");
    setError("");
  };

  return <section className="sales-page">
    <div className="page-heading"><div><h1>Cuentas por Cobrar</h1><p className="muted">Saldos contables en PEN; registra abonos sobre documentos locales</p></div></div>
    {isAdmin && loading && <p role="status" className="sales-notice">Actualizando cuentas de todas las sucursales…</p>}
    {isAdmin && loadError && <p className="error" role="alert">{loadError}</p>}
    <div className="sales-receivable-stats">
      <div className="panel"><FileText size={24} /><span>Deuda en Facturas</span><strong>{money(debtByDocument("01", "PEN"))}</strong><small>{currencyMoney(debtByDocument("01", "USD"), "USD")}</small></div>
      <div className="panel"><ReceiptText size={24} /><span>Deuda en Boletas</span><strong>{money(debtByDocument("03", "PEN"))}</strong><small>{currencyMoney(debtByDocument("03", "USD"), "USD")}</small></div>
      <div className="panel"><ReceiptText size={24} /><span>Deuda en Notas de Venta</span><strong>{money(debtByDocument("77", "PEN"))}</strong><small>{currencyMoney(debtByDocument("77", "USD"), "USD")}</small></div>
      <div className="panel"><Wallet size={24} /><span>Total Adeudado</span><strong>{money(debtByDocument(null, "PEN"))}</strong><small>{currencyMoney(debtByDocument(null, "USD"), "USD")}</small></div>
    </div>
    {customerCreditTotal > 0 && <p className="sales-notice" role="status">Saldo a favor pendiente de devolución: {money(customerCreditTotal)}. Filtra «Saldo a favor» o abre el comprobante para registrar devolución realizada fuera del sistema.</p>}
    {usdWithoutRateCount > 0 && <p className="muted">{usdWithoutRateCount} documento(s) USD sin tipo de cambio guardado no se suman a los subtotales en dólares.</p>}
    {notice && <p className="sales-notice" role="status"><CheckCircle2 size={18} />{notice}<button className="sales-icon-button" onClick={() => setNotice("")} aria-label="Cerrar aviso"><X size={16} /></button></p>}
    <div className="panel sales-documents">
      <div className="toolbar sales-documents-toolbar">
        {isAdmin && <label className="field">Sucursal<select aria-label="Filtrar cuentas por cobrar por sucursal" value={branchFilter} onChange={event => { setBranchFilter(event.target.value); setWarehouseFilter("all"); setClientFilter(""); setPage(1); setOperationalPage(1); setAuditPage(1); setPaymentId(null); setHistoryId(null); }}><option value="all">Todas las sucursales</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
        {isAdmin && <label className="field">Almacén<select aria-label="Filtrar cuentas por cobrar por almacén" value={warehouseFilter} disabled={loading || !consolidated} onChange={event => { setWarehouseFilter(event.target.value); setClientFilter(""); setPage(1); setOperationalPage(1); setAuditPage(1); setPaymentId(null); setHistoryId(null); }}><option value="all">Todos los almacenes</option>{availableWarehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{branchFilter === "all" ? `${branches.find(branch => branch.id === warehouse.branchId)?.name || "Sucursal"} · ` : ""}{warehouse.name}</option>)}</select></label>}
        <label className="field">Fecha desde<input type="date" aria-label="Fecha de emisión desde" max={dateTo || undefined} value={dateFrom} onChange={event => { setDateFrom(event.target.value); setPage(1); }}/></label>
        <label className="field">Fecha hasta<input type="date" aria-label="Fecha de emisión hasta" min={dateFrom || undefined} value={dateTo} onChange={event => { setDateTo(event.target.value); setPage(1); }}/></label>
        <label className="field">Cliente<select aria-label="Filtrar cuentas por cobrar por cliente" value={clientFilter} onChange={event => { setClientFilter(event.target.value); setPage(1); }}><option value="">Todos los clientes</option>{clientOptions.map(client => <option key={client.key} value={client.key}>{client.document ? `${client.document} · ` : ""}{client.name}</option>)}</select></label>
        <label className="field">Tipo de venta<select aria-label="Filtrar cuentas por cobrar por estado de pago" value={saleFilter} onChange={event => { setSaleFilter(event.target.value as typeof saleFilter); setPage(1); }}><option value="all">Todos</option><option value="pending">Pendientes de pago</option><option value="overdue">Pagos vencidos</option><option value="paid">Pagado</option><option value="credit">Saldo a favor</option></select></label>
        <label className="field">Tipo de documento<select aria-label="Filtrar cuentas por cobrar por documento" value={documentFilter} onChange={event => { setDocumentFilter(event.target.value as typeof documentFilter); setPage(1); }}><option value="">Todos</option><option value="03">Boletas</option><option value="01">Facturas</option><option value="77">Notas de venta</option></select></label>
        <label className="sales-search"><Search size={18} /><input aria-label="Buscar cuentas por cobrar" placeholder="Buscar por cliente o comprobante..." value={query} onChange={event => { setQuery(event.target.value); setPage(1); setOperationalPage(1); }} /></label>
        <button type="button" className="btn" onClick={downloadReport} disabled={!filtered.length}><Download size={16}/> Descargar CSV</button>
        <button type="button" className="btn" onClick={() => setStatementOpen(true)} disabled={!clientFilter}><FileText size={16}/> Estado de cuenta</button>
        <button type="button" className="btn" onClick={clearFilters} disabled={!query && !clientFilter && !documentFilter && saleFilter === "pending" && !dateFrom && !dateTo}>Limpiar filtros</button>
        {isAdmin && <button type="button" className="btn" onClick={() => setAuditOpen(true)}><History size={16}/> Historial y Auditoría</button>}
      </div>
      {dateRangeInvalid && <p className="error" role="alert">La fecha inicial no puede ser posterior a la fecha final.</p>}
      <div className="table-wrap"><table className="data-table"><thead><tr>{showBranch && <th>Sucursal</th>}{isAdmin && <th>Almacén</th>}<th>Documento</th><th>Cliente</th><th>Vencimiento</th><th>Total</th><th>Abonado neto</th><th>Saldo / crédito</th><th>Acciones</th></tr></thead><tbody>
        {visible.map(sale => { const balanceCents = cents(saleAmount(sale)) - cents(sale.paid); return <tr key={`${sale.branchId || state.activeBranchId}-${sale.id}`}>{showBranch && <td>{"branchName" in sale ? sale.branchName : branches.find(branch => branch.id === sale.branchId)?.name || "Sucursal"}</td>}{isAdmin && <td>{warehouseNameFor(sale)}</td>}<td><Link className="text-link" href={receiptHref(sale)} aria-label={`Abrir comprobante ${sale.number}`}>{sale.number}</Link><small className="sales-line-code">{documentLabels[sale.type]}</small></td><td>{sale.clientName}</td><td><span className={sale.dueDate && sale.dueDate < today() && balanceCents > 0 ? "sales-stock-low" : ""}>{sale.dueDate && sale.dueDate < today() && balanceCents > 0 ? "Vencida · " : ""}{dateLabel(sale.dueDate)}</span></td><td>{money(saleAmount(sale))}</td><td>{money(sale.paid)}</td><td><strong>{money(Math.abs(balanceCents) / 100)}</strong>{balanceCents < 0 && <small className="sales-line-code">Saldo a favor</small>}</td><td><div className="sales-row-actions"><button className="btn" onClick={() => setHistoryId(sale.id)} aria-label={`Ver historial de pagos de ${sale.number}`}><History size={16} /> Historial</button>{balanceCents > 0 && <button className="btn primary" onClick={() => openPayment(sale)}><Banknote size={16} /> Registrar abono</button>}</div></td></tr>; })}
        {!filtered.length && <tr><td colSpan={isAdmin ? showBranch ? 9 : 8 : 7}><div className="empty-state"><CheckCircle2 size={36} /><h3>{loading && isAdmin ? "Cargando cuentas por cobrar…" : query || clientFilter || documentFilter || saleFilter !== "pending" || dateFrom || dateTo ? "No hay resultados" : "No tienes cuentas pendientes"}</h3><p>{query || clientFilter || documentFilter || saleFilter !== "pending" || dateFrom || dateTo ? "Prueba con otros filtros o amplía el período." : "Las ventas al crédito aparecerán aquí."}</p></div></td></tr>}
      </tbody></table></div>
      <div className="sales-table-footer sales-receivable-footer"><label>Mostrar<select aria-label="Registros de cuentas por cobrar por página" value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label><span>{filtered.length ? `${(activePage - 1) * pageSize + 1}–${Math.min(activePage * pageSize, filtered.length)} de ${filtered.length}` : "0 registros"}</span><div><button type="button" className="btn" aria-label="Página anterior de cuentas por cobrar" disabled={activePage <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>Anterior</button><span>Página {activePage} de {pageCount}</span><button type="button" className="btn" aria-label="Página siguiente de cuentas por cobrar" disabled={activePage >= pageCount} onClick={() => setPage(value => Math.min(pageCount, value + 1))}>Siguiente</button></div></div>
    </div>
    <section className="panel sales-documents sales-operational-receivables">
      <header className="sales-operational-receivables-header"><div><h2>Saldos operativos de Hotel y Taller</h2><p className="muted">Control local de estadías y órdenes con saldo pendiente. Hotel se filtra por sucursal y Taller por almacén. Se mantienen separados del total de comprobantes; registra abonos desde la ficha operativa.</p></div><strong>{money(operationalBalanceTotal)}</strong></header>
      {isAdmin && loading && <p className="sales-notice" role="status">Cargando saldos operativos de todas las sucursales…</p>}
      {!loading && filteredOperationalBalances.length > 0 ? <><div className="table-wrap"><table className="data-table"><thead><tr>{showBranch && <th>Sucursal</th>}{isAdmin && <th>Almacén</th>}<th>Módulo</th><th>Registro</th><th>Cliente</th><th>Fecha operativa</th><th>Estado</th><th>Total</th><th>Abonado</th><th>Saldo</th><th>Acción</th></tr></thead><tbody>{visibleOperationalBalances.map(record => {
        const inActiveContext = record.branchId === state.activeBranchId && (record.module !== "workshop" || !record.warehouseId || record.warehouseId === state.activeWarehouseId);
        const canOpenModule = record.module === "bookings" ? operationalAccess.bookings : operationalAccess.workshop;
        const canRegisterPayment = record.module === "bookings" ? operationalAccess.bookingPayments : operationalAccess.workshopPayments;
        const query = new URLSearchParams(record.module === "bookings"
          ? canRegisterPayment ? { paymentBookingId: String(record.id) } : { bookingId: String(record.id) }
          : canRegisterPayment ? { paymentWorkshopId: String(record.id) } : { workshopId: String(record.id) });
        if (isAdmin) {
          query.set("branchId", record.branchId);
          if (record.warehouseId) query.set("warehouseId", record.warehouseId);
        }
        const detailHref = `${record.module === "bookings" ? "/sys/hotel" : "/sys/taller"}?${query.toString()}`;
        return <tr key={`${record.branchId}-${record.module}-${record.id}`}>{showBranch && <td>{record.branchName}</td>}{isAdmin && <td>{record.warehouseName}</td>}<td>{record.module === "bookings" ? "Hotel" : "Taller"}</td><td>{record.number}</td><td>{record.clientName}</td><td>{dateLabel(record.date)}</td><td>{operationalStatusLabels[record.status] || record.status.replaceAll("-", " ")}</td><td>{money(record.total)}</td><td>{money(record.paid)}</td><td><strong>{money(Math.max(0, record.total - record.paid))}</strong></td><td>{canOpenModule && (inActiveContext || isAdmin) ? <Link className="btn small" href={detailHref}>{canRegisterPayment ? "Registrar abono" : "Ver ficha"}</Link> : <span className="muted">{canOpenModule ? `Cambia a ${record.branchName}${record.module === "workshop" && record.warehouseName ? ` · ${record.warehouseName}` : ""} para abrir` : "Sin acceso al módulo"}</span>}</td></tr>;
      })}</tbody></table></div><div className="sales-table-footer sales-receivable-footer"><label>Mostrar<select aria-label="Saldos operativos por página" value={operationalPageSize} onChange={event => { setOperationalPageSize(Number(event.target.value)); setOperationalPage(1); }}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label><span>{(activeOperationalPage - 1) * operationalPageSize + 1}–{Math.min(activeOperationalPage * operationalPageSize, filteredOperationalBalances.length)} de {filteredOperationalBalances.length}</span><div><button type="button" className="btn" aria-label="Página anterior de saldos operativos" disabled={activeOperationalPage <= 1} onClick={() => setOperationalPage(value => Math.max(1, value - 1))}>Anterior</button><span>Página {activeOperationalPage} de {operationalPageCount}</span><button type="button" className="btn" aria-label="Página siguiente de saldos operativos" disabled={activeOperationalPage >= operationalPageCount} onClick={() => setOperationalPage(value => Math.min(operationalPageCount, value + 1))}>Siguiente</button></div></div></> : !loading && <div className="empty-state"><ReceiptText size={28}/><h3>{query ? "No hay saldos que coincidan" : "Sin saldos operativos abiertos"}</h3><p>{query ? "Prueba con otro cliente o registro." : "No hay estadías ni órdenes de Taller con saldo pendiente en el alcance seleccionado."}</p></div>}
    </section>
    {statementOpen && statementClient && <SalesDialog title={`Estado de cuenta · ${statementClient.name}`} wide onClose={() => setStatementOpen(false)}><div className="modal-body"><p><strong>{statementClient.name}</strong>{statementClient.document ? ` · ${statementClient.document}` : ""}</p><p className="muted">Documentos locales registrados · saldos contables en PEN · {dateFrom || "Desde el inicio"} a {dateTo || "hoy"}. Saldo negativo representa crédito del cliente.</p><div className="sales-payment-history-summary"><div><span>Total de documentos</span><strong>{money(statementSales.reduce((sum, sale) => sum + cents(saleAmount(sale)), 0) / 100)}</strong></div><div><span>Abonos netos</span><strong>{money(statementSales.reduce((sum, sale) => sum + cents(sale.paid), 0) / 100)}</strong></div><div><span>Saldo / crédito</span><strong>{money(statementSales.reduce((sum, sale) => sum + cents(saleAmount(sale)) - cents(sale.paid), 0) / 100)}</strong></div></div>{statementSales.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Fecha</th><th>Documento</th><th>Vencimiento</th><th>Total</th><th>Abonado neto</th><th>Saldo / crédito</th></tr></thead><tbody>{statementSales.map(sale => <tr key={`${sale.branchId || state.activeBranchId}-${sale.id}`}><td>{dateLabel(sale.date)}</td><td>{sale.number}<small className="sales-line-code">{documentLabels[sale.type]}</small></td><td>{dateLabel(sale.dueDate)}</td><td>{money(saleAmount(sale))}</td><td>{money(sale.paid)}</td><td>{money((cents(saleAmount(sale)) - cents(sale.paid)) / 100)}</td></tr>)}</tbody></table></div> : <div className="empty-state"><ReceiptText size={30}/><h3>Sin documentos en este período</h3><p>Amplía las fechas para consultar el historial del cliente.</p></div>}</div><div className="modal-footer"><button className="btn" onClick={() => setStatementOpen(false)}>Cerrar</button><button className="btn primary" onClick={() => window.print()} disabled={!statementSales.length}><Printer size={16}/> Imprimir</button></div></SalesDialog>}
    {auditOpen && isAdmin && <SalesDialog title="Historial y Auditoría" wide onClose={() => setAuditOpen(false)}><div className="modal-body"><p className="muted">Eventos locales de emisión, anulación y abonos. Se muestran 25 por página; la consulta conserva hasta 5.000 del alcance de sucursal seleccionado.</p>{auditEvents.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Fecha</th>{branchFilter === "all" && <th>Sucursal</th>}<th>Almacén</th><th>Documento</th><th>Acción</th><th>Responsable</th><th>Detalle</th></tr></thead><tbody>{visibleAuditEvents.map(event => <tr key={event.id}><td>{dateLabel(event.createdAt)}</td>{branchFilter === "all" && <td>{event.branchName}</td>}<td>{event.warehouseName}</td><td><Link href={`/sys/reportedocumentos?saleId=${event.saleId}&branchId=${encodeURIComponent(event.branchId)}${event.warehouseId ? `&warehouseId=${encodeURIComponent(event.warehouseId)}` : ""}`}>{event.saleNumber}</Link></td><td>{event.action}</td><td>{event.actorName}</td><td>{event.details}</td></tr>)}</tbody></table></div> : <div className="empty-state"><History size={30}/><h3>Sin eventos registrados</h3><p>Las acciones nuevas aparecerán aquí; el historial anterior no se reconstruye.</p></div>}</div><div className="modal-footer"><span className="muted">{auditEvents.length ? `Página ${activeAuditPage} de ${auditPageCount} · ${Math.min(auditEvents.length, (activeAuditPage - 1) * auditPageSize + 1)}–${Math.min(activeAuditPage * auditPageSize, auditEvents.length)} de ${auditEvents.length}` : "0 eventos"}</span><button type="button" className="btn" disabled={activeAuditPage <= 1} onClick={() => setAuditPage(value => Math.max(1, value - 1))}>Anterior</button><button type="button" className="btn" disabled={activeAuditPage >= auditPageCount} onClick={() => setAuditPage(value => Math.min(auditPageCount, value + 1))}>Siguiente</button><button type="button" className="btn primary" onClick={() => setAuditOpen(false)}>Cerrar</button></div></SalesDialog>}
    {historySale && <SalesDialog title={`Historial de pagos · ${historySale.number}`} onClose={() => setHistoryId(null)} wide><div className="modal-body">{isAdmin && <p><strong>{historyBranchName}</strong> · {historyWarehouseName}</p>}<p><strong>{historySale.clientName}</strong> · {documentLabels[historySale.type]}</p><div className="sales-payment-history-summary"><div><span>Total del documento</span><strong>{money(saleAmount(historySale))}</strong></div><div><span>Total abonado neto</span><strong>{money(historySale.paid)}</strong></div><div><span>Saldo / crédito</span><strong>{money((cents(saleAmount(historySale)) - cents(historySale.paid)) / 100)}</strong></div></div>{historySale.payments?.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Movimiento</th><th>Fecha</th><th>Importe</th><th>Medio</th><th>Referencia</th><th>Caja</th></tr></thead><tbody>{historySale.payments.map((payment, index) => <tr key={`${payment.date}-${index}`}><td>{payment.kind}</td><td>{dateLabel(payment.date)}</td><td>{money(payment.amount)}</td><td>{payment.method}</td><td>{payment.reference || "—"}</td><td>{payment.cashRecordId ? canViewCash ? <Link href={cashMovementHref(payment.cashRecordId, payment.date, String(historySale.branchId || state.activeBranchId), String(historySale.warehouseId || ""))}>Ver movimiento</Link> : <span className="muted">Sin acceso a Caja</span> : "Sin enlace histórico"}</td></tr>)}</tbody></table></div> : <div className="empty-state"><ReceiptText size={30} /><h3>Sin detalle de pagos</h3><p>{historySale.paid > 0 ? "El documento conserva un saldo abonado anterior, pero no tiene movimientos históricos detallados." : "Todavía no hay abonos registrados para este documento."}</p></div>}</div><div className="modal-footer"><button type="button" className="btn" onClick={() => setHistoryId(null)}>Cerrar</button>{historySale.status === "registered" && cents(saleAmount(historySale)) > cents(historySale.paid) && <button type="button" className="btn primary" onClick={() => { setHistoryId(null); openPayment(historySale); }}><Banknote size={16} /> Registrar abono</button>}</div></SalesDialog>}
    {selected && <SalesDialog title={`Registrar abono · ${selected.number}`} onClose={() => { if (!busy) setPaymentId(null); }}><form onSubmit={pay}><div className="modal-body sales-payment-modal">{isAdmin && <p><strong>{paymentBranchName}</strong> · {paymentWarehouseName}</p>}<p><strong>{selected.clientName}</strong></p><div className="sales-balance">Saldo pendiente <b>{money(balance)}</b></div><label className="field">Importe del abono (PEN contable)<input type="number" step="0.01" min="0.01" max={balance} required value={amount} onChange={event => setAmount(Number(event.target.value))} /></label><label className="field">Medio de pago<select value={method} onChange={event => setMethod(event.target.value as PaymentMethod)}>{paymentMethods.filter(item => item !== "Crédito").map(item => <option key={item}>{item}</option>)}</select></label><label className="field">Referencia / operación<input maxLength={200} value={reference} onChange={event => setReference(event.target.value)} /></label>{error && <p className="error" role="alert">{error}</p>}</div><div className="modal-footer"><button type="button" className="btn" disabled={busy} onClick={() => setPaymentId(null)}>Cancelar</button><button type="submit" className="btn primary" disabled={busy}><Save size={16} /> {busy ? "Guardando..." : "Guardar abono"}</button></div></form></SalesDialog>}
  </section>;
}
