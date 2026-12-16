import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { AppError, readState, transaction } from "@/lib/server/store";
import { stateForUser } from "@/lib/access-control";
import { extendOccupiedHotelStays, releaseNoShowBookings } from "@/lib/server/modules";
import { publishLiveChange } from "@/lib/server/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request);
    const params = new URL(request.url).searchParams;
    const requestedBranch = user.role === "admin" ? params.get("branchId") || "main" : user.branchId || "main";
    const requestedWarehouse = user.role === "admin" ? params.get("warehouseId") || undefined : params.get("warehouseId") || user.warehouseIds?.[0];
    if (user.role !== "admin" && (!requestedWarehouse || !user.warehouseIds?.includes(requestedWarehouse))) throw new AppError("No tienes acceso a ese almacén.", 403);

    const result = transaction(() => {
      const releasedBookings = releaseNoShowBookings(requestedBranch);
      const extendedStays = extendOccupiedHotelStays(requestedBranch);
      return {
        state: stateForUser(readState(requestedBranch, requestedWarehouse), user),
        changed: releasedBookings + extendedStays > 0,
      };
    });
    if (result.changed) publishLiveChange();
    return json(result.state);
  });
}
