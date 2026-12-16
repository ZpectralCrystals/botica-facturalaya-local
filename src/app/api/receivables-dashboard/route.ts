import type { ReceivablesDashboardData, ReceivablesOperationalBalance, ReceivablesDashboardSale } from "@/lib/domain";
import { limaBusinessDate } from "@/lib/business-date";
import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { AppError, readSalesAuditRows, readState, transaction } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request);
    if (user.role !== "admin") throw new AppError("Solo administradores pueden consultar cuentas por cobrar consolidadas.", 403);
    const params = new URL(request.url).searchParams;
    const requestedBranchId = params.get("branchId") || "all";
    const requestedWarehouseId = params.get("warehouseId") || "all";

    return transaction(() => {
      const state = readState(user.branchId || "main", user.warehouseIds?.[0]);
      const salesById = new Map<number, ReceivablesDashboardSale>();
      const operationalById = new Map<string, ReceivablesOperationalBalance>();
      const branchNames = new Map(state.branches.map(branch => [branch.id, branch.name]));
      const warehouseNames = new Map(state.warehouses.map(warehouse => [warehouse.id, warehouse.name]));
      const defaultWarehouseIds = new Map(state.warehouses.filter(warehouse => warehouse.isDefault).map(warehouse => [warehouse.branchId, warehouse.id]));
      if (requestedBranchId !== "all" && !state.branches.some(branch => branch.id === requestedBranchId)) throw new AppError("La sucursal solicitada no existe.", 404);
      const selectedWarehouse = requestedWarehouseId === "all" ? undefined : state.warehouses.find(warehouse => warehouse.id === requestedWarehouseId && (requestedBranchId === "all" || warehouse.branchId === requestedBranchId));
      if (requestedWarehouseId !== "all" && !selectedWarehouse) throw new AppError("El almacén solicitado no existe dentro del alcance seleccionado.", 404);
      const auditScope = {
        ...(requestedBranchId !== "all" ? { branchId: requestedBranchId } : {}),
        ...(selectedWarehouse ? { warehouseId: selectedWarehouse.id } : {}),
      };

      for (const branch of state.branches) {
        const warehouses = state.warehouses.filter(warehouse => warehouse.branchId === branch.id);
        const branchStates = warehouses.length
          ? warehouses.map(warehouse => readState(branch.id, warehouse.id))
          : [readState(branch.id)];
        for (const branchState of branchStates) {
          for (const warehouse of branchState.warehouses) warehouseNames.set(warehouse.id, warehouse.name);
          for (const sale of branchState.sales) {
            const branchId = String(sale.branchId || branch.id);
            const warehouseId = String(sale.warehouseId || defaultWarehouseIds.get(branchId) || "");
            salesById.set(sale.id, {
              id: sale.id,
              number: sale.number,
              type: sale.type,
              date: sale.date,
              clientName: sale.clientName,
              clientDocument: sale.clientDocument,
              total: sale.total,
              ...(sale.adjustedTotal !== undefined ? { adjustedTotal: sale.adjustedTotal } : {}),
              paid: sale.paid,
              ...(sale.currency ? { currency: sale.currency } : {}),
              ...(sale.exchangeRate !== undefined ? { exchangeRate: sale.exchangeRate } : {}),
              status: sale.status,
              dueDate: sale.dueDate,
              payments: (sale.payments || []).map(({ amount, method, date, reference, kind, cashRecordId }) => ({ amount, method, date, reference, kind, ...(typeof cashRecordId === "number" ? { cashRecordId } : {}) })),
              branchId,
              warehouseId,
              branchName: branchNames.get(branchId) || "Sucursal",
              warehouseName: warehouseNames.get(warehouseId) || "Almacén principal",
            });
          }
          for (const record of branchState.records) {
            if (record.module !== "bookings" && record.module !== "workshop") continue;
            if (record.module === "bookings" && !["reserved", "occupied"].includes(record.status)) continue;
            if (record.module === "workshop" && ["archived", "cancelled", "delivered"].includes(record.status)) continue;
            const total = Number(record.data.total || 0), paid = Number(record.data.paid || 0);
            if (!Number.isFinite(total) || !Number.isFinite(paid) || total <= 0 || total - paid <= 0.009) continue;
            const branchId = String(record.data.branchId || branch.id);
            const warehouseId = record.module === "workshop" ? String(record.data.warehouseId || defaultWarehouseIds.get(branchId) || "") : "";
            const number = String(record.data.documentNumber || record.data.number || `${record.module === "bookings" ? "Estadía" : "OS"} #${record.id}`);
            const dateValue = record.module === "bookings" ? record.data.checkOut || record.data.checkIn : record.data.promisedAt;
            const key = `${branchId}:${record.module}:${record.id}`;
            operationalById.set(key, {
              id: record.id,
              module: record.module,
              number,
              date: limaBusinessDate(typeof dateValue === "string" ? dateValue : record.createdAt),
              clientName: String(record.data.clientName || "Sin cliente"),
              status: record.status,
              total,
              paid,
              branchId,
              branchName: branchNames.get(branchId) || "Sucursal",
              warehouseId,
              warehouseName: record.module === "workshop" ? warehouseNames.get(warehouseId) || "Almacén principal" : "Por sucursal",
            });
          }
        }
      }
      const audit = readSalesAuditRows(5_000, auditScope).map(event => ({
        ...event,
        branchName: branchNames.get(event.branchId) || "Sucursal",
        warehouseName: warehouseNames.get(event.warehouseId) || "Almacén principal",
      }));

      return json({
        branches: state.branches.map(({ id, name }) => ({ id, name })),
        warehouses: state.warehouses.map(({ id, branchId, name }) => ({ id, branchId, name })),
        sales: [...salesById.values()],
        operationalBalances: [...operationalById.values()],
        audit,
      } satisfies ReceivablesDashboardData);
    });
  });
}
