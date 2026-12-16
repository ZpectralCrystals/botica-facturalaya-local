import type { AccessArea, AppState, Product, SessionUser } from "./domain";
import { findModule, MODULES } from "./module-config";

const reportSourceModules = new Set([
  "purchases", "credit-notes", "debit-notes", "guides", "workshop",
  "bookings", "rooms", "orders",
]);

export const ACCESS_AREAS: { key: AccessArea; label: string }[] = [
  { key: "sales", label: "Ventas, POS y cobranzas" },
  { key: "clients", label: "Clientes" },
  { key: "inventory", label: "Inventario y kardex" },
  { key: "purchases", label: "Compras y proveedores" },
  { key: "cash", label: "Caja y divisas" },
  { key: "restaurant", label: "Restaurante" },
  { key: "hotel", label: "Hotel" },
  { key: "workshop", label: "Taller" },
  { key: "guides", label: "Guías de remisión" },
  { key: "crm", label: "CRM y campañas" },
  { key: "reports", label: "Reportes y libros" },
];
export const PRODUCT_PHOTO_ACCESS_AREAS: AccessArea[] = ["sales", "inventory", "purchases", "cash", "restaurant", "hotel", "workshop", "guides"];

export type RouteAccess = AccessArea | "admin" | "public";

export function moduleAccessArea(key: string): AccessArea | null {
  if (key === "daily-sales-plan") return "sales";
  if (["purchases", "payables", "suppliers"].includes(key)) return "purchases";
  if (["cash", "exchange", "yape-received"].includes(key)) return "cash";
  if (["restaurant", "menu", "menu-import", "orders", "tables", "restaurant-settings", "restaurant-personalization"].includes(key)) return "restaurant";
  if (["bookings", "rooms", "room-plan", "hotel-settings", "room-types"].includes(key)) return "hotel";
  if (["workshop", "workshop-settings", "workshop-appointments", "equipment"].includes(key)) return "workshop";
  if (key === "guides") return "guides";
  if (["crm", "crm-team", "campaigns", "whatsapp", "push"].includes(key)) return "crm";
  if (["credit-notes", "debit-notes"].includes(key)) return "sales";
  if (["sales-book", "sales-detail", "purchases-book", "purchases-detail", "sire-sales", "sire-purchases", "summaries", "top-clients", "top-products", "permanent-inventory"].includes(key)) return "reports";
  if (key === "catalog") return "inventory";
  if (["company", "users", "billing", "branches", "banks", "payment-terms", "print-settings", "crm-team"].includes(key)) return null;
  const moduleDefinition = findModule(key);
  if (moduleDefinition?.kind === "report") return "reports";
  return null;
}

export type ActionPermissionOption = { key: string; label: string };
const directActionOptions: Partial<Record<AccessArea, ActionPermissionOption[]>> = {
  sales: [
    { key: "createSale", label: "Registrar venta" },
    { key: "cancelSale", label: "Anular venta local" },
    { key: "recordPayment", label: "Registrar abono" },
    { key: "recordSaleRefund", label: "Registrar devolución por nota de crédito" },
  ],
  clients: [
    { key: "saveClient", label: "Crear o editar cliente" },
    { key: "importClients", label: "Importar clientes desde archivo" },
    { key: "saveClientCustomFields", label: "Configurar campos personalizados de clientes" },
    { key: "toggleClient", label: "Activar o desactivar cliente" },
  ],
  inventory: [
    { key: "saveProduct", label: "Crear o editar producto" },
    { key: "importProducts", label: "Importar productos desde archivo" },
    { key: "updateProducts", label: "Actualizar productos desde archivo" },
    { key: "saveProductCustomFields", label: "Configurar campos personalizados de productos" },
    { key: "archiveProduct", label: "Archivar producto" },
    { key: "restoreProduct", label: "Restaurar producto archivado" },
    { key: "stockMovement:in", label: "Registrar entrada de stock" },
    { key: "stockMovement:out", label: "Registrar salida de stock" },
    { key: "transferStock", label: "Transferir stock entre almacenes autorizados" },
    { key: "transformStock", label: "Transformar stock entre productos" },
    { key: "saveCategory", label: "Crear o editar categoría" },
    { key: "deleteCategory", label: "Eliminar categoría" },
  ],
};
const moduleOperationLabels: Record<string, string> = {
  save: "Crear o editar", archive: "Archivar", restore: "Restaurar", transition: "Cambiar estado", cancel: "Anular proceso y comprobante local",
  cancelWithAdvance: "Cancelar reserva con adelanto",
  receivePurchase: "Recibir compra o aplicar nota", payPurchase: "Registrar pago a proveedor",
  createProductFromPurchase: "Crear producto desde compras", createCategoryFromPurchase: "Crear categoría desde compras",
  checkout: "Cerrar estadía", adjustDocument: "Registrar nota de ajuste",
  addLateCheckoutCharge: "Agregar cargo por salida tardía",
  addDeliveryItems: "Agregar productos a Delivery",
  collectWorkshopPayment: "Registrar abono de taller", collectBookingPayment: "Registrar abono de estadía",
  updatePlanPosition: "Mover habitación en el plano",
  openTable: "Abrir mesa en el POS",
  openShift: "Abrir turno de caja",
  closeShift: "Cerrar turno de caja",
  transitionOrderItem: "Cambiar estado de plato",
  cancelOrderItem: "Anular plato",
  openWarrantyClaim: "Abrir revisión por garantía",
  resolveWarrantyClaim: "Resolver reclamo de garantía",
  createWorkshopTrackingLink: "Crear o renovar enlace de seguimiento",
  revokeWorkshopTrackingLink: "Revocar enlace de seguimiento",
  uploadAttachment: "Adjuntar documento de sustento", deleteAttachment: "Eliminar adjunto de borrador",
  convertProspect: "Convertir prospecto ganado en cliente",
  convertAppointment: "Convertir cita en orden de taller",
  createLocalSummary: "Preparar borrador local de resumen de boletas",
};
const specialModuleOperations: Record<string, string[]> = {
  summaries: ["createLocalSummary"],
  crm: ["save", "archive", "restore", "transition", "convertProspect"],
  "daily-sales-plan": ["save", "archive", "restore", "transition"],
  cash: ["save", "openShift", "closeShift"], exchange: ["save"], purchases: ["save", "archive", "restore", "receivePurchase", "payPurchase", "createProductFromPurchase", "createCategoryFromPurchase"],
  catalog: ["save", "archive", "restore", "transition"],
  orders: ["save", "archive", "restore", "transition", "transitionOrderItem", "cancelOrderItem", "cancel", "checkout", "addDeliveryItems"], tables: ["save", "archive", "restore", "transition", "openTable"], menu: ["save", "archive", "restore", "transition"],
  bookings: ["save", "archive", "restore", "transition", "cancel", "cancelWithAdvance", "checkout", "collectBookingPayment", "addLateCheckoutCharge"],
  rooms: ["save", "archive", "restore", "transition", "updatePlanPosition"],
  "room-plan": ["save", "archive", "restore"],
  workshop: ["save", "archive", "restore", "transition", "cancel", "collectWorkshopPayment", "openWarrantyClaim", "resolveWarrantyClaim", "createWorkshopTrackingLink", "revokeWorkshopTrackingLink"],
  "workshop-appointments": ["save", "archive", "restore", "transition", "convertAppointment"],
  "workshop-settings": ["save", "archive", "restore", "transition"],
  guides: ["save", "archive", "restore", "transition", "uploadAttachment", "deleteAttachment"],
  "credit-notes": ["adjustDocument"], "debit-notes": ["adjustDocument"],
};

export const ACTION_PERMISSION_OPTIONS: Record<AccessArea, ActionPermissionOption[]> = Object.fromEntries(
  ACCESS_AREAS.map(({ key: area }) => {
    const options = [...(directActionOptions[area] || [])];
    for (const moduleDef of MODULES) {
      if (moduleAccessArea(moduleDef.key) !== area) continue;
      const operations = specialModuleOperations[moduleDef.key] || (moduleDef.kind === "records"
        ? ["save", "archive", "restore", ...(moduleDef.statuses?.length ? ["transition"] : [])]
        : []);
      for (const operation of operations) {
        const operationLabel = operation === "checkout" && moduleDef.key === "orders" ? "Cobrar pedido" : moduleOperationLabels[operation] || operation;
        options.push({ key: `${moduleDef.key}:${operation}`, label: `${moduleDef.title} · ${operationLabel}` });
      }
    }
    return [area, options];
  }),
) as Record<AccessArea, ActionPermissionOption[]>;

export function routeAccess(route: string): RouteAccess {
  if (["", "dashboard", "index"].includes(route)) return "public";
  const moduleDefinition = findModule(route);
  if (moduleDefinition && ["credit-notes", "debit-notes"].includes(moduleDefinition.key)) return "sales";
  if (["systempos", "cuentasporcobrar", "reportedocumentos"].includes(route) || route.startsWith("documentoelectronico")) return "sales";
  if (route === "client") return "clients";
  if (["category", "inventarioproducto/index", "producto/listaproductos", "inventarioproducto/auditoria"].includes(route) || route.includes("kardex")) return "inventory";
  if (["reportes", "panelminegocio/index"].includes(route)) return "reports";
  if (route === "configuracion") return "admin";
  return moduleDefinition ? moduleAccessArea(moduleDefinition.key) ?? "admin" : "admin";
}

export function canAccess(user: SessionUser, access: RouteAccess | null): boolean {
  if (user.role === "admin") return true;
  if (access === "public") return true;
  return !!access && access !== "admin" && user.permissions.includes(access);
}

function canWrite(user: SessionUser, access: AccessArea | "admin", actionKey?: string): boolean {
  if (!canAccess(user, access)) return false;
  return user.role === "admin" || (!(user.readOnlyPermissions || []).includes(access as AccessArea)
    && (!actionKey || !(user.blockedActions || []).includes(actionKey)));
}

export function canPerformAction(user: SessionUser, value: unknown): boolean {
  if (user.role === "admin") return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const action = value as Record<string, unknown>;
  if (action.type === "importRestaurantMenu") {
    return canWrite(user, "inventory", "importProducts") && canWrite(user, "restaurant", "menu:save");
  }
  if (action.type === "module" && typeof action.module === "string" && typeof action.operation === "string") {
    const moduleKey = findModule(action.module)?.key || action.module;
    if (moduleKey === "hotel-settings") return false;
    const permissionModuleKey = moduleKey === "payables" ? "purchases" : moduleKey;
    const allowed = canWrite(user, moduleAccessArea(action.module) ?? "admin", `${permissionModuleKey}:${action.operation}`);
    return allowed && !(moduleKey === "crm" && action.operation === "convertProspect" && !canWrite(user, "clients", "saveClient"));
  }
  const required: Record<string, AccessArea | "admin"> = {
    createSale: "sales", cancelSale: "sales", recordPayment: "sales", recordSaleRefund: "sales",
    saveClient: "clients", importClients: "clients", saveClientCustomFields: "clients", toggleClient: "clients",
    saveProduct: "inventory", importProducts: "inventory", updateProducts: "inventory", saveProductCustomFields: "inventory", saveProductCustomFieldTemplates: "inventory", archiveProduct: "inventory", restoreProduct: "inventory", stockMovement: "inventory", transferStock: "inventory", transformStock: "inventory", saveCategory: "inventory", deleteCategory: "inventory",
    saveSettings: "admin", saveExchangeProducts: "admin", activateExchangeReport: "admin",
  };
  const access = required[String(action.type)];
  const actionKey = action.type === "saveProductCustomFieldTemplates"
    ? "saveProductCustomFields"
    : action.type === "stockMovement" && (action.kind === "in" || action.kind === "out")
    ? `stockMovement:${action.kind}`
    : String(action.type);
  return access ? canWrite(user, access, actionKey) : false;
}

type ClientView = "summary" | "sales" | "hotel" | "full";
function clientsForUser(clients: AppState["clients"], view: ClientView) {
  if (view === "full") return clients;
  return clients.map(client => {
    const safe: AppState["clients"][number] = {
      id: client.id,
      documentType: client.documentType,
      document: client.document,
      name: client.name,
      email: "",
      phone: "",
      address: "",
      district: "",
      notes: "",
      active: client.active,
    };
    if (view === "sales" || view === "hotel") {
      safe.address = client.address;
      safe.district = client.district;
    }
    if (view === "hotel") {
      safe.email = client.email;
      safe.phone = client.phone;
      safe.nationality = client.nationality;
      safe.birthDate = client.birthDate;
      safe.sex = client.sex;
      safe.countryOfResidence = client.countryOfResidence;
      safe.customValues = client.customValues ? { ...client.customValues } : undefined;
    }
    return safe;
  });
}

function productsForUser(products: Product[], settings: AppState["settings"], permissions: {
  fullAccess: boolean;
  canSeeCosts: boolean;
  canUseSales: boolean;
  canUseRestaurant: boolean;
  canUseGuides: boolean;
  canViewPhotos: boolean;
}) {
  if (permissions.fullAccess) return products;
  const searchableFields = permissions.canUseSales
    ? (settings.productCustomFields || []).filter(field => field.searchable)
    : [];
  const searchableIds = new Set(searchableFields.map(field => field.id));
  return products.map(product => {
    const customValues = Object.entries(product.customValues || {}).reduce<NonNullable<Product["customValues"]>>(
      (visible, [fieldId, value]) => {
        if (searchableIds.has(fieldId)) visible[fieldId] = value;
        return visible;
      },
      {},
    );
    return {
      ...product,
      cost: permissions.canSeeCosts ? product.cost : 0,
      minPrice: 0,
      notes: "",
      detraccionCode: undefined,
      weightKg: permissions.canUseGuides ? product.weightKg : undefined,
      branchInventory: undefined,
      batches: permissions.canUseSales
        ? product.batches.map(batch => ({ ...batch, code: "" }))
        : [],
      presentations: permissions.canUseSales || permissions.canUseRestaurant
        ? product.presentations?.map(presentation => ({ ...presentation, minPrice: 0 }))
        : undefined,
      multiplePrices: permissions.canUseSales || permissions.canUseRestaurant ? product.multiplePrices : false,
      priceOptions: permissions.canUseSales || permissions.canUseRestaurant ? product.priceOptions : undefined,
      customValues: Object.keys(customValues).length ? customValues : undefined,
      customAttachments: undefined,
      photoUrl: permissions.canViewPhotos ? product.photoUrl : undefined,
      photoDataUrl: undefined,
    };
  });
}

type SaleContactVisibility = "full" | "address" | "none";

const reportContactFields: Partial<Record<string, string[]>> = {
  orders: ["deliveryAddress", "deliveryPhone", "deliveryTracking"],
  workshop: ["clientPhone"],
};

function recordForReportViewer(record: AppState["records"][number], hasModuleAccess: boolean) {
  const fields = reportContactFields[record.module];
  if (hasModuleAccess || !fields?.length) return record;
  const data = { ...record.data };
  for (const field of fields) delete data[field];
  return { ...record, data };
}

export function salesForUser(sales: AppState["sales"], canSeeCosts: boolean, contactVisibility: SaleContactVisibility) {
  return sales.map(sale => {
    const items = canSeeCosts ? sale.items : sale.items.map(item => {
      const visible = { ...item };
      delete visible.unitCost;
      return visible;
    });
    const visible = { ...sale, items };
    if (contactVisibility === "none") visible.clientAddress = "";
    if (contactVisibility !== "full") {
      delete visible.clientEmail;
      delete visible.clientPhone;
      delete visible.clientDistrict;
      delete visible.clientDistrictUbigeo;
    }
    return visible;
  });
}

function salesForReportViewer(sales: AppState["sales"], canUsePaymentConfiguration: boolean, contactVisibility: SaleContactVisibility) {
  const safeSales = salesForUser(sales, true, contactVisibility);
  if (canUsePaymentConfiguration) return safeSales;
  return safeSales.map(sale => {
    const visible = { ...sale };
    delete visible.paymentAccounts;
    return visible;
  });
}

export function stateForUser(state: AppState, user: SessionUser): AppState {
  if (user.role === "admin") return state;
  const has = (area: AccessArea) => user.permissions.includes(area);
  const warehouseIds = user.warehouseIds || [];
  const scopedState = {
    ...state,
    branches: state.branches.filter(branch => branch.id === user.branchId),
    warehouses: state.warehouses.filter(warehouse => warehouse.branchId === user.branchId && warehouseIds.includes(warehouse.id)),
  };
  const settings = {
    ...state.settings,
    exchangeProductsByBranch: state.settings.exchangeProductsByBranch?.[user.branchId]
      ? { [user.branchId]: state.settings.exchangeProductsByBranch[user.branchId] }
      : {},
    exchangeProfitReports: state.settings.exchangeProfitReports?.[user.branchId]
      ? { [user.branchId]: true }
      : {},
  };
  const clientProductSettings = {
    ...settings,
    productCustomFields: has("inventory")
      ? settings.productCustomFields
      : has("sales")
        ? (settings.productCustomFields || []).filter(field => field.searchable).map(field => ({
          id: field.id,
          name: field.name,
          type: field.type,
          options: [],
          required: false,
          searchable: true,
          showAtSale: false,
        }))
        : [],
    productCustomFieldTemplates: has("inventory") ? settings.productCustomFieldTemplates : undefined,
  };
  const readOnlyOperationalConfig: Record<string, AccessArea[]> = {
    "payment-terms": ["sales"], "print-settings": ["sales", "cash"], "hotel-settings": ["hotel"],
  };
  const visibleRecords = state.records.filter(record => {
    if (has("reports") && reportSourceModules.has(record.module)) return true;
    if (record.module === "print-settings") return (has("sales") || has("cash")) && String(record.data.branchId || "main") === user.branchId;
    if (record.module === "payment-terms") return has("sales") && record.status === "active";
    if (record.module === "branches") return String(record.id) === user.branchId;
    const area = moduleAccessArea(record.module);
    const readAreas = readOnlyOperationalConfig[record.module];
    return area ? has(area) : readAreas ? readAreas.some(has) : false;
  }).map(record => {
    let visible = record;
    if (record.module === "payment-terms") {
      const data = { ...record.data };
      delete data.paymentAudit;
      visible = { ...record, data };
    }
    if (has("reports")) {
      const area = moduleAccessArea(record.module);
      visible = recordForReportViewer(visible, area ? has(area) : false);
    }
    return visible;
  });
  if (has("reports")) return {
    ...scopedState,
    settings: clientProductSettings,
    products: productsForUser(state.products, state.settings, {
      fullAccess: has("inventory"),
      canSeeCosts: true,
      canUseSales: has("sales"),
      canUseRestaurant: has("restaurant"),
      canUseGuides: has("guides"),
      canViewPhotos: PRODUCT_PHOTO_ACCESS_AREAS.some(has),
    }),
    sales: salesForReportViewer(state.sales, has("sales") || has("cash"), has("sales") || has("clients") || has("hotel") ? "full" : "address"),
    clients: clientsForUser(state.clients, has("clients") ? "full" : has("hotel") ? "hotel" : has("sales") ? "sales" : "summary"),
    records: visibleRecords,
  };
  const productNeeded = has("sales") || has("inventory") || has("purchases") || has("restaurant") || has("hotel") || has("workshop") || has("guides");
  const exchangeProducts = state.products.filter(product => product.exchangeProduct);
  const canSeeCosts = has("inventory");
  const visibleProducts = productNeeded ? state.products : has("cash") ? exchangeProducts : [];
  const clientNeeded = has("sales") || has("clients") || has("hotel");
  return {
    ...scopedState,
    settings: clientProductSettings,
    products: productsForUser(visibleProducts, state.settings, {
      fullAccess: has("inventory"),
      canSeeCosts: canSeeCosts || has("purchases"),
      canUseSales: has("sales"),
      canUseRestaurant: has("restaurant"),
      canUseGuides: has("guides"),
      canViewPhotos: productNeeded || has("cash"),
    }),
    categories: has("inventory") || has("sales") || has("purchases") ? state.categories : [],
    clients: clientNeeded ? clientsForUser(state.clients, has("clients") ? "full" : has("hotel") ? "hotel" : "sales") : [],
    sales: has("sales") || has("cash") ? salesForUser(state.sales, canSeeCosts || has("reports"), has("sales") || has("clients") || has("hotel") ? "full" : "none") : [],
    movements: has("inventory") ? state.movements : [],
    records: visibleRecords,
  };
}
