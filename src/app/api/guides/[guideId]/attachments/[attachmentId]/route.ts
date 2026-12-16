import { canAccess, canPerformAction } from "@/lib/access-control";
import { requireUser } from "@/lib/server/auth";
import { deleteGuideAttachment, readGuideAttachment } from "@/lib/server/modules";
import { handle, json, sameOrigin } from "@/lib/server/http";
import { AppError } from "@/lib/server/store";
import { publishLiveChange } from "@/lib/server/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ guideId: string; attachmentId: string }> };

function parseId(value: string, label: string) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) throw new AppError(`${label} no encontrado.`, 404);
  return Number(value);
}

function authorizedWarehouseId(request: Request, user: ReturnType<typeof requireUser>) {
  const warehouseId = new URL(request.url).searchParams.get("warehouseId") || undefined;
  if (user.role !== "admin" && (!warehouseId || !(user.warehouseIds || []).includes(warehouseId))) throw new AppError("No tienes acceso a este almacén.", 403);
  return warehouseId;
}

export async function GET(request: Request, { params }: Context) {
  return handle(async () => {
    const user = requireUser(request);
    if (!canAccess(user, "guides")) throw new AppError("No tienes permiso para consultar guías.", 403);
    const { guideId, attachmentId } = await params;
    const { info, content } = readGuideAttachment(parseId(guideId, "Guía"), parseId(attachmentId, "Documento"), user.role === "admin" ? undefined : user.branchId, authorizedWarehouseId(request, user));
    const safeName = encodeURIComponent(info.name).replace(/[!'()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
    return new Response(content, { headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename*=UTF-8''${safeName}`,
      "Content-Length": String(info.size),
      "Content-Type": "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
    } });
  });
}

export async function DELETE(request: Request, { params }: Context) {
  return handle(async () => {
    sameOrigin(request);
    const user = requireUser(request);
    if (!canPerformAction(user, { type: "module", module: "guides", operation: "deleteAttachment" })) throw new AppError("No tienes permiso para eliminar adjuntos de Guías de Remisión.", 403);
    const { guideId, attachmentId } = await params;
    deleteGuideAttachment(parseId(guideId, "Guía"), parseId(attachmentId, "Documento"), user.role === "admin" ? undefined : user.branchId, authorizedWarehouseId(request, user));
    publishLiveChange();
    return json({ deleted: true });
  });
}
