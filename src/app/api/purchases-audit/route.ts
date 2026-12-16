import type { PurchaseAuditData } from "@/lib/domain";
import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { AppError, readPurchaseAuditRows, readState, transaction } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request);
    if (user.role !== "admin") throw new AppError("Solo administradores pueden consultar el historial de compras.", 403);
    const params = new URL(request.url).searchParams;
    const requestedBranchId = params.get("branchId") || "all";
    const requestedWarehouseId = params.get("warehouseId") || "all";

    return transaction(() => {
      const state = readState(user.branchId || "main", user.warehouseIds?.[0]);
      const branchNames = new Map(state.branches.map(branch => [branch.id, branch.name]));
      const warehouseNames = new Map(state.warehouses.map(warehouse => [warehouse.id, warehouse.name]));
      if (requestedBranchId !== "all" && !state.branches.some(branch => branch.id === requestedBranchId)) throw new AppError("La sucursal solicitada no existe.", 404);
      const selectedWarehouse = requestedWarehouseId === "all" ? undefined : state.warehouses.find(warehouse => warehouse.id === requestedWarehouseId && (requestedBranchId === "all" || warehouse.branchId === requestedBranchId));
      if (requestedWarehouseId !== "all" && !selectedWarehouse) throw new AppError("El almacén solicitado no existe dentro del alcance seleccionado.", 404);
      const auditScope = {
        ...(requestedBranchId !== "all" ? { branchId: requestedBranchId } : {}),
        ...(selectedWarehouse ? { warehouseId: selectedWarehouse.id } : {}),
      };
      for (const branch of state.branches) {
        for (const warehouse of readState(branch.id).warehouses) warehouseNames.set(warehouse.id, warehouse.name);
      }
      const events = readPurchaseAuditRows(5_000, auditScope).map(event => ({
        ...event,
        branchName: branchNames.get(event.branchId) || "Sucursal",
        warehouseName: warehouseNames.get(event.warehouseId) || "Almacén principal",
      }));
      return json({
        branches: state.branches.map(({ id, name }) => ({ id, name })),
        warehouses: state.warehouses.map(({ id, branchId, name }) => ({ id, branchId, name })),
        events,
      } satisfies PurchaseAuditData);
    });
  });
}
