import { listWorkshopStaff, requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { AppError } from "@/lib/server/store";
import { readModuleRecords } from "@/lib/server/modules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request), url = new URL(request.url);
    const branchId = user.role === "admin" ? url.searchParams.get("branchId") || "main" : user.branchId;
    const permissionKey = url.searchParams.get("permissionKey") || "";
    const settings = readModuleRecords().find(record => record.module === "workshop-settings" && record.status !== "archived" && String(record.data.branchId || "main") === branchId);
    if (!settings || settings.data.sharedTabletEnabled !== "Encendido" || Number(settings.data.sharedTabletUserId) !== user.id) throw new AppError("Esta sesión no tiene activa la configuración de tablet compartida.", 403);
    const technicianUserIds = Array.isArray(settings.data.technicianUserIds) ? settings.data.technicianUserIds.filter((value): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0) : [];
    return json(listWorkshopStaff(user, branchId, technicianUserIds, permissionKey));
  });
}
