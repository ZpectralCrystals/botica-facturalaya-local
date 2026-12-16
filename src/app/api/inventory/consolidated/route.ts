import { canAccess } from "@/lib/access-control";
import { requireUser } from "@/lib/server/auth";
import { AppError, readConsolidatedInventory, resolveWarehouseId, transaction } from "@/lib/server/store";
import { handle, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request);
    if (!canAccess(user, "inventory")) throw new AppError("No tienes permiso para consultar Inventario.", 403);
    const params = new URL(request.url).searchParams;
    const branchId = user.role === "admin" ? params.get("branchId") || "main" : user.branchId || "main";
    const requestedWarehouse = params.get("warehouseId");
    let warehouseIds: string[] | undefined = user.role === "admin" ? undefined : user.warehouseIds || [];
    if (requestedWarehouse) {
      const warehouseId = resolveWarehouseId(requestedWarehouse, branchId);
      if (user.role !== "admin" && !user.warehouseIds?.includes(warehouseId)) throw new AppError("No tienes acceso a ese almacén.", 403);
      warehouseIds = [warehouseId];
    }
    return json(transaction(() => readConsolidatedInventory(branchId, warehouseIds)));
  });
}
