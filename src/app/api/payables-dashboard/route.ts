import type { ModuleRecord, PayablesDashboardData } from "@/lib/domain";
import { purchaseOpenBalances } from "@/lib/domain";
import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { AppError, readState, transaction } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const purchaseFields = [
  "date", "dueDate", "number", "documentType", "supplierId", "supplierName", "supplierDocumentType", "supplierDocument",
  "supplierAddress", "supplierDistrict", "supplierEmail",
  "currency", "exchangeRate", "exchangeRateDate", "exchangeRateSource", "subtotal", "tax", "total", "paid",
  "documentSubtotal", "documentTax", "documentTotal", "documentPaid", "discountMode", "discountValue",
  "documentDiscountValue", "discountAmount", "documentDiscountAmount", "otherCharges", "documentOtherCharges",
  "paymentCondition", "paymentMethod", "paymentReference", "lastPaymentReference", "lastPaymentAt", "paymentHistory",
  "adjustsPurchaseId", "noteReason", "modifiedDocumentType", "modifiedSeries", "modifiedNumber", "modifiedDate",
  "items", "notes", "taxRate", "receivedAt",
] as const;

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request);
    if (user.role !== "admin") throw new AppError("Solo administradores pueden consultar cuentas por pagar consolidadas.", 403);

    return transaction(() => {
      const state = readState(user.branchId || "main", user.warehouseIds?.[0]);
      const recordsById = new Map<number, ModuleRecord>();

      for (const branch of state.branches) {
        const warehouses = state.warehouses.filter(warehouse => warehouse.branchId === branch.id);
        const branchStates = warehouses.length
          ? warehouses.map(warehouse => readState(branch.id, warehouse.id))
          : [readState(branch.id)];
        for (const branchState of branchStates) {
          for (const record of branchState.records) {
            if (record.module === "purchases") recordsById.set(record.id, record);
          }
        }
      }

      const purchases = [...recordsById.values()];
      const balances = purchaseOpenBalances(purchases);
      const branchNames = new Map(state.branches.map(branch => [branch.id, branch.name]));
      const warehouseNames = new Map(state.warehouses.map(warehouse => [warehouse.id, warehouse.name]));
      const defaultWarehouseIds = new Map(state.warehouses.filter(warehouse => warehouse.isDefault).map(warehouse => [warehouse.branchId, warehouse.id]));
      const records = purchases.map(record => {
        const branchId = String(record.data.branchId || "main");
        const warehouseId = String(record.data.warehouseId || defaultWarehouseIds.get(branchId) || "");
        const data: ModuleRecord["data"] = {};
        for (const field of purchaseFields) {
          const value = record.data[field];
          if (value !== undefined) data[field] = value;
        }
        data.branchId = branchId;
        data.branchName = branchNames.get(branchId) || "Sucursal";
        data.warehouseId = warehouseId;
        data.warehouseName = warehouseNames.get(warehouseId) || "Almacén principal";
        data.openBalance = balances.get(record.id) || 0;
        return {
          id: record.id,
          module: "purchases",
          status: record.status,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
          data,
        } satisfies ModuleRecord;
      });

      return json({
        branches: state.branches.map(({ id, name }) => ({ id, name })),
        warehouses: state.warehouses.map(({ id, branchId, name }) => ({ id, branchId, name })),
        records,
      } satisfies PayablesDashboardData);
    });
  });
}
