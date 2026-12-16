export const productTaxTypeOptions = [
  ["10", "10 - Gravado - Operación Onerosa"],
  ["11", "11 - [Gratuita] Gravado - Retiro por premio"],
  ["12", "12 - [Gratuita] Gravado - Retiro por donación"],
  ["13", "13 - [Gratuita] Gravado - Retiro"],
  ["14", "14 - [Gratuita] Gravado - Retiro por publicidad"],
  ["15", "15 - [Gratuita] Gravado - Bonificaciones"],
  ["16", "16 - [Gratuita] Gravado - Retiro por entrega a trabajadores"],
  ["20", "20 - Exonerado - Operación Onerosa"],
  ["30", "30 - Inafecto - Operación Onerosa"],
  ["31", "31 - [Gratuita] Inafecto - Retiro por Bonificación"],
  ["32", "32 - [Gratuita] Inafecto - Retiro"],
  ["33", "33 - [Gratuita] Inafecto - Retiro por Muestras Médicas"],
  ["34", "34 - [Gratuita] Inafecto - Retiro por Convenio Colectivo"],
  ["35", "35 - [Gratuita] Inafecto - Retiro por premio"],
  ["36", "36 - [Gratuita] Inafecto - Retiro por publicidad"],
  ["40", "40 - Exportación"],
  ["7152", "7152 - Gravado - ICBPER · tributo Catálogo 05"],
] as const;
export type TaxType = typeof productTaxTypeOptions[number][0];
const freeTaxTypes = new Set<TaxType>(["11", "12", "13", "14", "15", "16", "31", "32", "33", "34", "35", "36"]);
export const taxTypeLabel = (value: TaxType | string) => productTaxTypeOptions.find(([code]) => code === value)?.[1] || `Afectación ${value}`;
export const taxTypeShortLabel = (value: TaxType | string) => {
  if (value === "10") return "Gravado";
  if (value === "20") return "Exonerado";
  if (value === "30") return "Inafecto";
  if (value === "40") return "Exportación";
  if (value === "7152") return "Gravado · ICBPER";
  if (["11", "12", "13", "14", "15", "16"].includes(value)) return "Gratuito gravado";
  if (["31", "32", "33", "34", "35", "36"].includes(value)) return "Gratuito inafecto";
  return taxTypeLabel(value);
};
export const productTaxTypeIsFree = (value: TaxType) => freeTaxTypes.has(value);
export const parseProductTaxType = (value: string): TaxType | null => {
  const normalized = value.trim().toLocaleLowerCase("es");
  const match = /(?:^|\D)(7152|10|11|12|13|14|15|16|20|30|31|32|33|34|35|36|40)(?:\D|$)/.exec(normalized);
  if (match) return match[1] as TaxType;
  if (["gravado", "afecto"].includes(normalized)) return "10";
  if (normalized === "exonerado") return "20";
  if (normalized === "inafecto") return "30";
  return null;
};
export const productTaxTypeIsTaxed = (value: TaxType) => ["10", "11", "12", "13", "14", "15", "16", "7152"].includes(value);
export const productSupportsLocalSale = (value: TaxType, icbper = false) => ["10", "20", "30"].includes(value) && !icbper;
export const productSupportsDirectSale = (value: TaxType) => ["10", "20", "30"].includes(value);
export const ICBPER_UNIT_RATE_PEN = 0.5;
export type DocumentType = "01" | "03" | "77" | "88";
export type PaymentMethod = "Efectivo" | "Tarjeta" | "Transferencia" | "Yape / Plin" | "Crédito";
export interface Category { id: number; name: string; code?: string; description?: string }
export interface Batch { id: number; code: string; expiresAt: string; stock: number }
export interface WarehouseInventory { stock: number; batches: Batch[]; cost?: number }
export interface BranchInventory extends WarehouseInventory { warehouses?: Record<string, WarehouseInventory> }
export interface InventoryBranch { id: string; name: string; code: string; taxRate?: number; amazonTaxGlosa?: string }
export interface InventoryWarehouse { id: string; branchId: string; name: string; code: string; isDefault: boolean }
export interface ExchangeProductMappings { USD: number | null; EUR: number | null }
export type Currency = "PEN" | "USD";
export interface ProductPresentation { id: number; name: string; code: string; unit: string; factor: number; price: number; minPrice: number }
export interface ProductPriceOption { id: number; name: string; price: number }
export const productDetractionOptions = [
  ["001", "Azúcar"], ["003", "Alcohol etílico"], ["004", "Recursos hidrobiológicos"],
  ["005", "Maíz amarillo duro"], ["006", "Algodón"], ["007", "Caña de azúcar"],
  ["008", "Madera"], ["009", "Arena y piedra"], ["010", "Residuos y desperdicios"],
  ["011", "Bienes del Apéndice I de la Ley del IGV"], ["012", "Intermediación laboral y tercerización"],
  ["013", "Animales vivos"], ["014", "Carnes y despojos comestibles"], ["015", "Abonos, cueros y pieles de origen animal"],
  ["016", "Aceite de pescado"], ["017", "Harina y pellets de productos hidrobiológicos"],
  ["018", "Embarcaciones pesqueras"], ["019", "Arrendamiento de bienes"],
  ["020", "Mantenimiento y reparación de bienes muebles"], ["021", "Movimiento de carga"],
  ["022", "Otros servicios empresariales"], ["023", "Leche"], ["024", "Comisión mercantil"],
  ["025", "Fabricación de bienes por encargo"], ["026", "Transporte de personas"],
  ["027", "Transporte de carga"], ["029", "Algodón en rama sin desmontar"],
  ["030", "Contratos de construcción"], ["031", "Oro gravado con IGV"],
  ["032", "Páprika y otros frutos capsicum o pimienta"], ["033", "Espárragos"],
  ["034", "Minerales metálicos no auríferos"], ["035", "Bienes exonerados del IGV"],
  ["036", "Oro y minerales metálicos exonerados del IGV"], ["037", "Demás servicios gravados con IGV"],
  ["039", "Minerales no metálicos"], ["040", "Bien inmueble gravado con IGV"],
  ["044", "Beneficio de minerales metálicos gravado con IGV"],
  ["045", "Minerales de oro y concentrados gravados con IGV"],
] as const;
export interface RestaurantDishOptionSnapshot { groupId: string; groupName: string; selectionMode?: "single" | "multiple" | "remove"; optionId: string; optionName: string; price: number; receiptMode: "inline" | "separate" }
export const restaurantDishOptionLabel = (option: Pick<RestaurantDishOptionSnapshot, "groupName" | "selectionMode" | "optionName">) => option.selectionMode === "remove" ? `Retirar (${option.groupName}): ${option.optionName}` : `${option.groupName}: ${option.optionName}`;
export type ProductCustomFieldType = "text" | "longText" | "number" | "select" | "multiSelect" | "productRelation" | "boolean" | "date" | "attachment";
export type ProductCustomFieldValue = string | number | boolean | string[];
export type ClientCustomFieldType = "text" | "longText" | "number" | "select" | "boolean" | "date";
export interface ProductCustomFieldDefinition { id: string; name: string; type: ProductCustomFieldType; options: string[]; searchable: boolean; required: boolean; showAtSale: boolean }
export interface ProductCustomFieldTemplate { id: string; name: string; fields: ProductCustomFieldDefinition[] }
export interface ProductCustomFieldAttachment { fileName: string; mediaType: string; size: number; createdAt: string }
export interface Product {
  id: number; code: string; name: string; unit: string; brand: string;
  categoryId: number | null; price: number; minPrice?: number; priceCurrency?: Currency; cost: number; stock: number;
  minStock: number; taxType: TaxType; active: boolean; notes: string;
  detraccionCode?: string; weightKg?: number; icbper?: boolean;
  managesBatches: boolean; batches: Batch[]; branchInventory?: Record<string, BranchInventory>; system?: boolean; exchangeProduct?: boolean;
  presentations?: ProductPresentation[];
  multiplePrices?: boolean; priceOptions?: ProductPriceOption[];
  customValues?: Record<string, ProductCustomFieldValue>;
  customAttachments?: Record<string, ProductCustomFieldAttachment>;
  photoUrl?: string;
  photoDataUrl?: string;
}
export interface Client {
  id: number; documentType: "DNI" | "RUC" | "CE" | "Pasaporte" | "Otro" | "Sin documento";
  documentTypeSourceCode?: string; code?: string;
  createdAt?: string;
  document: string; name: string; email: string; phone: string;
  landline?: string; detraccionAccount?: string;
  address: string; district: string; districtUbigeo?: string; notes: string; active: boolean;
  nationality?: string; birthDate?: string; sex?: string; countryOfResidence?: string;
  customValues?: Record<string, string | number | boolean>;
  photoUrl?: string; photoDataUrl?: string;
}
export interface ClientCustomFieldDefinition { id: string; name: string; type: ClientCustomFieldType; options: string[]; required: boolean }
export interface SaleItem {
  productId: number; code: string; name: string; unit: string;
  quantity: number; price: number; taxType: TaxType; unitCost?: number;
  catalogPriceCurrency?: Currency; catalogPriceExchangeRate?: number;
  baseQuantity?: number; presentationId?: number; presentationName?: string;
  priceOptionId?: number; priceOptionName?: string;
  comboName?: string; comboSelections?: string[];
  dishOptions?: RestaurantDishOptionSnapshot[];
  customValues?: Record<string, ProductCustomFieldValue>;
  icbperUnits?: number; icbperRate?: number; icbperAmount?: number;
  subtotal: number; tax: number; total: number;
}
export interface SalePayment { amount: number; method: string; date: string; reference: string; kind: string; cashRecordId?: number }
export interface SaleInitialPaymentInput { amount: number; method: PaymentMethod; reference?: string; cashReceived?: number }
export interface PaymentAccountSnapshot { id?: number; bank: string; accountType?: string; holder: string; account: string; cci?: string; currency: string }
export interface BusinessIdentitySnapshot { name: string; document: string; address: string; phone: string; branchName: string; branchCode: string }
export interface Sale {
  id: number; number: string; type: DocumentType; date: string;
  clientId: number | null; clientName: string; clientDocument: string;
  clientDocumentType?: Client["documentType"];
  clientDocumentTypeSourceCode?: string;
  clientAddress: string; clientEmail?: string; clientPhone?: string; clientDistrict?: string; clientDistrictUbigeo?: string; items: SaleItem[]; discountPercent: number;
  subtotal: number; tax: number; total: number; adjustedTotal?: number; paid: number; taxRate?: number; amazonTaxGlosa?: boolean; icbperTotal?: number;
  paymentMethod: PaymentMethod; status: "registered" | "cancelled";
  notes: string; dueDate: string; paymentTerm?: string; paymentTermId?: number; warehouseId?: string;
  payments?: SalePayment[]; branchId?: string; sellerId?: number; sellerName?: string;
  paymentAccounts?: PaymentAccountSnapshot[];
  businessSnapshot?: BusinessIdentitySnapshot;
  cashReceived?: number; cashChange?: number;
  /** Restaurant display currency snapshot. Monetary values remain normalized to PEN internally. */
  currency?: "PEN" | "USD"; exchangeRate?: number; exchangeRateDate?: string; exchangeRateSource?: string;
  quoteId?: number;
}
export type DashboardSale = Pick<Sale, "id" | "number" | "type" | "date" | "clientName" | "clientDocument" | "total" | "adjustedTotal" | "tax" | "paid" | "status" | "sellerId" | "sellerName" | "paymentMethod"> & { payments?: { amount: number; method: string }[]; branchId: string; warehouseId?: string };
export interface DashboardAdjustment {
  id: number; module: "credit-notes" | "debit-notes"; date: string; amount: number;
  branchId: string; sellerId?: number; sellerName?: string;
}
export interface StockMovement {
  id: number; productId: number; productName: string; productCode: string;
  date: string; kind: "in" | "out"; quantity: number; balance: number;
  reason: string; saleId: number | null; batchCode: string; branchId?: string;
  unitCost?: number; warehouseId?: string; counterpartWarehouseId?: string;
  transferId?: string; counterpartBranchId?: string;
  transformationId?: string; counterpartProductId?: number;
}
export interface InventoryAuditEntry {
  id: number; branchId: string; warehouseId: string; actorId: number | null;
  actorName: string; productId: number; productCode: string; productName: string;
  action: string; details: string; date: string;
}
export interface BusinessSettings {
  name: string; document: string; address: string; phone: string;
  currency: "PEN"; taxRate: number;
  amazonTaxGlosa?: boolean;
  cashShiftEnabled?: boolean;
  exchangeProductsByBranch?: Record<string, ExchangeProductMappings>;
  exchangeProfitReports?: Record<string, boolean>;
  productCustomFields?: ProductCustomFieldDefinition[];
  productCustomFieldTemplates?: ProductCustomFieldTemplate[];
  clientCustomFields?: ClientCustomFieldDefinition[];
}
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export interface ModuleRecord {
  id: number; module: string; data: Record<string, JsonValue>; status: string;
  createdAt: string; updatedAt: string;
}
export interface CashDashboardSale {
  id: number; number: string; type: Sale["type"]; date: string; total: number; adjustedTotal?: number; paid: number;
  paymentMethod: PaymentMethod; status: Sale["status"]; sellerName?: string;
  currency?: Sale["currency"]; exchangeRate?: number; warehouseId?: string;
  payments?: { amount: number; method: string; date: string; kind: string; cashRecordId?: number }[]; branchId: string;
}
export interface CashDashboardAdjustment {
  id: number; module: "credit-notes" | "debit-notes"; date: string; amount: number;
  saleId: number; saleNumber: string; branchId: string; branchName: string; warehouseId?: string; sellerName?: string;
  currency?: Sale["currency"]; exchangeRate?: number;
}
export interface CashDashboardData {
  branches: Pick<InventoryBranch, "id" | "name">[];
  sales: CashDashboardSale[];
  adjustments: CashDashboardAdjustment[];
  records: ModuleRecord[];
}
export interface PayablesDashboardData {
  branches: Pick<InventoryBranch, "id" | "name">[];
  warehouses: Pick<InventoryWarehouse, "id" | "branchId" | "name">[];
  records: ModuleRecord[];
}
export type ReceivablesDashboardSale = Pick<Sale, "id" | "number" | "type" | "date" | "clientName" | "clientDocument" | "total" | "adjustedTotal" | "paid" | "status" | "dueDate" | "payments" | "currency" | "exchangeRate"> & {
  branchId: string;
  warehouseId: string;
  branchName: string;
  warehouseName: string;
};
export type ReceivablesOperationalBalance = {
  id: number;
  module: "bookings" | "workshop";
  number: string;
  date: string;
  clientName: string;
  status: string;
  total: number;
  paid: number;
  branchId: string;
  branchName: string;
  warehouseId: string;
  warehouseName: string;
};
export type SaleAuditActor = { id: number | null; name: string };
export interface ReceivablesAuditEvent {
  id: number;
  saleId: number;
  saleNumber: string;
  branchId: string;
  warehouseId: string;
  branchName: string;
  warehouseName: string;
  actorId: number | null;
  actorName: string;
  action: string;
  details: string;
  createdAt: string;
}
export interface ReceivablesDashboardData {
  branches: Pick<InventoryBranch, "id" | "name">[];
  warehouses: Pick<InventoryWarehouse, "id" | "branchId" | "name">[];
  sales: ReceivablesDashboardSale[];
  operationalBalances: ReceivablesOperationalBalance[];
  audit: ReceivablesAuditEvent[];
}
export interface PurchaseAuditEvent {
  id: number;
  recordId: number;
  recordModule: string;
  recordNumber: string;
  branchId: string;
  branchName: string;
  warehouseId: string;
  warehouseName: string;
  actorId: number | null;
  actorName: string;
  action: string;
  details: string;
  createdAt: string;
}
export interface PurchaseAuditData {
  branches: Pick<InventoryBranch, "id" | "name">[];
  warehouses: Pick<InventoryWarehouse, "id" | "branchId" | "name">[];
  events: PurchaseAuditEvent[];
}
export interface DashboardGuide { id: number; number: string; date: string; documentRole: "sender" | "carrier"; clientName: string; destination: string; weightKg: number | null; status: string; branchId: string }
export function dashboardGuideWeightKg(weight: JsonValue | undefined, unit: JsonValue | undefined): number | null {
  const amount = typeof weight === "number" ? weight : typeof weight === "string" ? Number(weight) : Number.NaN;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const kilograms = unit === "TNE" ? amount * 1000 : amount;
  return Math.round(kilograms * 1000) / 1000;
}
export const purchaseAmountEffect = (record: ModuleRecord) => {
  const amount = typeof record.data.total === "number" ? record.data.total : 0;
  return record.data.documentType === "Nota de Crédito" ? -amount : amount;
};
export const purchaseNetAdjustment = (record: ModuleRecord) => {
  const paid = typeof record.data.paid === "number" ? record.data.paid : 0;
  return Math.round((purchaseAmountEffect(record) - paid) * 100) / 100;
};
export const purchaseOpenBalances = (records: ModuleRecord[]) => {
  const purchases = records.filter(item => item.module === "purchases");
  const linkedAdjustments = new Map<number, number>();
  for (const item of purchases) {
    const targetId = typeof item.data.adjustsPurchaseId === "number" ? item.data.adjustsPurchaseId : 0;
    if (item.status !== "received" || targetId <= 0) continue;
    linkedAdjustments.set(targetId, (linkedAdjustments.get(targetId) || 0) + purchaseNetAdjustment(item));
  }
  return new Map(purchases.map(record => {
    const paid = typeof record.data.paid === "number" ? record.data.paid : 0;
    const linkedToId = typeof record.data.adjustsPurchaseId === "number" ? record.data.adjustsPurchaseId : 0;
    if (record.data.documentType === "Nota de Crédito" || record.data.documentType === "Nota de Débito") {
      return [record.id, linkedToId > 0 ? 0 : purchaseNetAdjustment(record)] as const;
    }
    const total = typeof record.data.total === "number" ? record.data.total : 0;
    return [record.id, Math.round((total - paid + (linkedAdjustments.get(record.id) || 0)) * 100) / 100] as const;
  }));
};
export const purchaseOpenBalance = (record: ModuleRecord, records: ModuleRecord[]) => record.module === "purchases" ? purchaseOpenBalances(records).get(record.id) || 0 : 0;
export function purchasePaymentMaxAmount(record: ModuleRecord, balancePen: number): number {
  const rate = record.data.currency === "USD" ? Number(record.data.exchangeRate) : 1;
  if (!Number.isFinite(balancePen) || balancePen <= 0 || !Number.isFinite(rate) || rate <= 0) return 0;
  const balanceCents = Math.round(balancePen * 100);
  if (!Number.isSafeInteger(balanceCents) || balanceCents <= 0) return 0;
  const roundedDocumentCents = Math.round(balanceCents / rate);
  // Match the server's existing one-cent tolerance for accumulated USD conversion rounding.
  const conversionRounding = record.data.currency === "USD" ? 1 : 0;
  const documentCents = Math.round(roundedDocumentCents * rate) <= balanceCents + conversionRounding
    ? roundedDocumentCents
    : Math.floor(balanceCents / rate);
  return Math.round(documentCents * rate) > 0 ? documentCents / 100 : 0;
}
export interface ModuleAction {
  type: "module";
  operation: "save" | "archive" | "restore" | "transition" | "transitionOrderItem" | "cancelOrderItem" | "cancel" | "cancelWithAdvance" | "receivePurchase" | "payPurchase" | "createProductFromPurchase" | "createCategoryFromPurchase" | "checkout" | "addDeliveryItems" | "adjustDocument" | "collectWorkshopPayment" | "collectBookingPayment" | "addLateCheckoutCharge" | "updatePlanPosition" | "openTable" | "convertAppointment" | "convertProspect" | "openWarrantyClaim" | "resolveWarrantyClaim" | "createWorkshopTrackingLink" | "revokeWorkshopTrackingLink" | "openShift" | "closeShift" | "createLocalSummary";
  module: string; id?: number; itemIndex?: number; productId?: number; branchId?: string; warehouseId?: string; targetColumnId?: string; data?: Record<string, JsonValue>; allowIncompleteGuideDraft?: boolean; items?: { productId: number; quantity: number; price: number; priceOptionId?: number; priceOptionName?: string; prepStation?: string; quickNotes?: { id: string; name: string; color: string }[]; dishOptions?: { groupId: string; optionIds: string[] }[] }[]; combos?: { comboId: number; quantity: number; selections: { groupId: string; productIds: number[] }[] }[]; status?: string; amount?: number; reason?: string;
}
export interface AppState {
  products: Product[]; categories: Category[]; clients: Client[];
  sales: Sale[]; movements: StockMovement[]; settings: BusinessSettings; records: ModuleRecord[];
  branches: InventoryBranch[]; activeBranchId: string; warehouses: InventoryWarehouse[]; activeWarehouseId: string;
}
export type UserRole = "admin" | "collaborator";
export type AccessArea = "sales" | "clients" | "inventory" | "purchases" | "cash" | "restaurant" | "hotel" | "workshop" | "guides" | "crm" | "reports";
export interface SessionUser { id: number; name: string; email: string; role: UserRole; permissions: AccessArea[]; readOnlyPermissions?: AccessArea[]; blockedActions?: string[]; branchId: string; warehouseIds?: string[] }
export interface SessionInfo { needsSetup: boolean; user: SessionUser | null }
export type ProductInput = Omit<Product, "id" | "batches" | "active"> & {
  id?: number; batchCode?: string; expiresAt?: string; presentations?: ProductPresentation[]; priceOptions?: ProductPriceOption[];
};
export type ClientInput = Omit<Client, "id" | "active"> & { id?: number };
export interface SaleInput {
  type: DocumentType; clientId: number | null;
  clientName: string; clientDocument: string; clientAddress: string;
  clientEmail?: string; clientPhone?: string; clientDistrict?: string; clientDistrictUbigeo?: string;
  items: { productId: number; quantity: number; price: number; presentationId?: number; priceOptionId?: number }[];
  currency?: Currency; exchangeRate?: number; priceExchangeRate?: number; exchangeRateDate?: string; exchangeRateSource?: string;
  quoteId?: number;
  cashReceived?: number;
  discountPercent: number; paymentMethod: PaymentMethod;
  paid: number; notes: string; dueDate: string; paymentTermId?: number | null;
  initialPaymentMethod?: PaymentMethod; initialPaymentReference?: string;
  initialPayments?: SaleInitialPaymentInput[];
}
export type Action = (
  | ModuleAction
  | { type: "saveProduct"; product: ProductInput }
  | { type: "importProducts"; products: ProductInput[] }
  | { type: "importRestaurantMenu"; products: ProductInput[]; menuName: string }
  | { type: "updateProducts"; products: ProductInput[] }
  | { type: "saveProductCustomFields"; fields: ProductCustomFieldDefinition[] }
  | { type: "saveProductCustomFieldTemplates"; templates: ProductCustomFieldTemplate[] }
  | { type: "saveClientCustomFields"; fields: ClientCustomFieldDefinition[] }
  | { type: "archiveProduct"; id: number }
  | { type: "restoreProduct"; id: number }
  | { type: "stockMovement"; productId: number; kind: "in" | "out"; quantity: number; reason: string; batchCode?: string; expiresAt?: string }
  | { type: "saveCategory"; name: string; code?: string; description?: string; id?: number }
  | { type: "deleteCategory"; id: number }
  | { type: "saveClient"; client: ClientInput }
  | { type: "importClients"; clients: ClientInput[] }
  | { type: "toggleClient"; id: number }
  | { type: "createSale"; sale: SaleInput }
  | { type: "cancelSale"; id: number }
  | { type: "recordPayment"; id: number; amount: number; method: PaymentMethod; reference?: string }
  | { type: "recordSaleRefund"; id: number; amount: number; method: Exclude<PaymentMethod, "Crédito">; reference?: string; confirmed: boolean }
  | { type: "saveSettings"; settings: BusinessSettings }
  | { type: "saveExchangeProducts"; mappings: ExchangeProductMappings }
  | { type: "activateExchangeReport" }
  | { type: "transferStock"; productId: number; quantity: number; destinationBranchId?: string; destinationWarehouseId?: string; batchCode?: string }
  | { type: "transformStock"; sourceProductId: number; destinationProductId: number; sourceQuantity: number; destinationQuantity: number; sourceBatchCode?: string; destinationBatchCode?: string; destinationExpiresAt?: string; reason: string }
) & { branchId?: string; warehouseId?: string; restaurantStaffId?: number; restaurantPin?: string; workshopStaffId?: number; workshopPin?: string };
export interface ActionResult { state: AppState; sale?: Sale; record?: ModuleRecord; clientId?: number; trackingToken?: string; createdProduct?: Pick<Product, "id" | "code" | "name" | "unit" | "categoryId" | "taxType" | "icbper">; createdCategory?: Category }
export type DispatchAction = (action: Action) => Promise<ActionResult>;
export const documentLabels: Record<DocumentType, string> = { "01": "Factura", "03": "Boleta", "77": "Nota de Venta", "88": "Cotización" };
export const money = (value: number) => new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" }).format(value);
export const convertCurrencyAmount = (value: number, from: Currency, to: Currency, exchangeRate: number) => {
  if (from === to) return value;
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) return Number.NaN;
  return from === "USD" ? value * exchangeRate : value / exchangeRate;
};
export const moneyInCurrency = (value: number, currency: Currency = "PEN", exchangeRate = 1) =>
  new Intl.NumberFormat("es-PE", { style: "currency", currency }).format(currency === "USD" ? value / exchangeRate : value);
export const saleAmount = (sale: Pick<Sale, "total" | "adjustedTotal">) => sale.adjustedTotal ?? sale.total;
