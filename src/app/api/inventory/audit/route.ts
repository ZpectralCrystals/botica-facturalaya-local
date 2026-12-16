import { canAccess } from "@/lib/access-control";
import { requireUser } from "@/lib/server/auth";
import { AppError, readInventoryAudit, resolveBranchId, resolveWarehouseId } from "@/lib/server/store";
import { handle, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request);
    if (!canAccess(user, "inventory")) throw new AppError("No tienes permiso para consultar el historial del inventario.", 403);
    const params = new URL(request.url).searchParams;
    const branchParam = user.role === "admin" ? params.get("branchId") || "main" : user.branchId || "main";
    const branchId = user.role === "admin" && branchParam === "all" ? null : resolveBranchId(branchParam);
    const requestedWarehouse = user.role === "admin" ? params.get("warehouseId") : params.get("warehouseId") || user.warehouseIds?.[0] || "";
    if (user.role !== "admin" && (!requestedWarehouse || !user.warehouseIds?.includes(requestedWarehouse))) throw new AppError("No tienes acceso a ese almacén.", 403);
    if (user.role === "admin" && branchId === null && requestedWarehouse && requestedWarehouse !== "all") throw new AppError("Selecciona una sucursal antes de limitar el historial a un almacén.");
    const warehouseId = requestedWarehouse === "all" ? null : branchId === null ? null : resolveWarehouseId(requestedWarehouse, branchId);
    return json(readInventoryAudit(branchId, warehouseId));
  });
}
