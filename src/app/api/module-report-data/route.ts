import type { ModuleRecord, Product, Sale, StockMovement } from "@/lib/domain";
import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { AppError, readState, transaction } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reportRecords: Record<string, string[]> = {
  "yape-received": ["cash"],
  "sales-detail": [],
  "purchases-detail": ["purchases", "credit-notes", "debit-notes", "suppliers"],
  "top-clients": [],
  "top-sellers": [],
  "top-products": [],
  "consolidated-products": [],
  "sales-book": ["credit-notes", "debit-notes"],
  "purchases-book": ["purchases", "credit-notes", "debit-notes", "suppliers"],
  "sire-sales": ["credit-notes", "debit-notes"],
  "sire-purchases": ["purchases", "credit-notes", "debit-notes", "suppliers"],
  "exchange-report": ["exchange"],
  "permanent-inventory": [],
  "guide-list": ["guides"],
  "restaurant-report": ["orders"],
  "hotel-report": ["bookings", "rooms"],
  "workshop-report": ["workshop"],
};
const reportsWithSales = new Set(["yape-received", "sales-detail", "top-clients", "top-sellers", "top-products", "consolidated-products", "sales-book", "sire-sales", "restaurant-report", "hotel-report"]);
const reportsWithProducts = new Set(["purchases-detail", "purchases-book", "sire-purchases", "top-products", "consolidated-products", "permanent-inventory", "restaurant-report"]);

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request);
    if (user.role !== "admin") throw new AppError("Solo administradores pueden consultar reportes de varias sucursales.", 403);
    const params = new URL(request.url).searchParams;
    const reportKey = params.get("module") || "";
    const modules = reportRecords[reportKey];
    if (!modules) throw new AppError("Este reporte no admite consulta consolidada.", 400);
    const requestedBranchId = params.get("branchId") || "all";
    const requestedWarehouseId = params.get("warehouseId") || "all";

    return transaction(() => {
      const state = readState(user.branchId || "main", user.warehouseIds?.[0]);
      let branchIds = requestedBranchId === "all"
        ? state.branches.map(branch => branch.id)
        : state.branches.some(branch => branch.id === requestedBranchId)
          ? [requestedBranchId]
          : [];
      if (!branchIds.length) throw new AppError("La sucursal solicitada no existe.", 404);
      const selectedWarehouse = requestedWarehouseId === "all"
        ? undefined
        : state.warehouses.find(warehouse => warehouse.id === requestedWarehouseId && branchIds.includes(warehouse.branchId));
      if (requestedWarehouseId !== "all" && !selectedWarehouse) {
        throw new AppError("El almacén solicitado no existe dentro del alcance del reporte.", 404);
      }
      if (selectedWarehouse) branchIds = [selectedWarehouse.branchId];

      const salesById = new Map<number, Sale>();
      const recordsByKey = new Map<string, ModuleRecord>();
      const movementsById = new Map<number, StockMovement>();
      const productsById = new Map<number, Product>();
      for (const branchId of branchIds) {
        const warehouseIds = state.warehouses.filter(warehouse => warehouse.branchId === branchId && (!selectedWarehouse || warehouse.id === selectedWarehouse.id)).map(warehouse => warehouse.id);
        const branchStates = warehouseIds.length
          ? warehouseIds.map(warehouseId => readState(branchId, warehouseId))
          : [readState(branchId)];
        for (const branchState of branchStates) {
          if (reportsWithSales.has(reportKey)) for (const sale of branchState.sales) salesById.set(sale.id, sale);
          for (const record of branchState.records) {
            if (modules.includes(record.module)) recordsByKey.set(`${record.module}:${record.id}`, record);
          }
          if (reportKey === "permanent-inventory") {
            for (const movement of branchState.movements) movementsById.set(movement.id, movement);
          }
          if (reportsWithProducts.has(reportKey)) {
            for (const product of branchState.products) {
              const current = productsById.get(product.id) || { ...product, stock: 0, batches: [], branchInventory: {} };
              const branchInventory = current.branchInventory || {};
              const prior = branchInventory[branchId] || { stock: 0, batches: [], warehouses: {} };
              const warehouses = { ...(prior.warehouses || {}), [branchState.activeWarehouseId]: { stock: product.stock, batches: product.batches, cost: product.cost } };
              const warehouseValues = Object.values(warehouses);
              branchInventory[branchId] = {
                ...prior,
                stock: warehouseValues.reduce((sum, inventory) => sum + inventory.stock, 0),
                batches: warehouseValues.flatMap(inventory => inventory.batches),
                warehouses,
              };
              current.branchInventory = branchInventory;
              current.stock = Object.values(branchInventory).reduce((sum, inventory) => sum + inventory.stock, 0);
              current.batches = Object.values(branchInventory).flatMap(inventory => inventory.batches);
              productsById.set(product.id, current);
            }
          }
        }
      }

      return json({
        sales: reportsWithSales.has(reportKey) ? [...salesById.values()] : [],
        records: [...recordsByKey.values()],
        movements: reportKey === "permanent-inventory" ? [...movementsById.values()] : [],
        products: reportsWithProducts.has(reportKey) ? [...productsById.values()] : [],
      });
    });
  });
}
