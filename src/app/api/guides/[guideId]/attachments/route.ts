import { canAccess, canPerformAction } from "@/lib/access-control";
import { requireUser } from "@/lib/server/auth";
import { createGuideAttachment, listGuideAttachments } from "@/lib/server/modules";
import { handle, json, sameOrigin } from "@/lib/server/http";
import { AppError } from "@/lib/server/store";
import { publishLiveChange } from "@/lib/server/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ guideId: string }> };

function parseGuideId(value: string) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) throw new AppError("Guía no encontrada.", 404);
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
    const { guideId } = await params;
    return json({ attachments: listGuideAttachments(parseGuideId(guideId), user.role === "admin" ? undefined : user.branchId, authorizedWarehouseId(request, user)) });
  });
}

export async function POST(request: Request, { params }: Context) {
  return handle(async () => {
    sameOrigin(request);
    const user = requireUser(request);
    if (!canPerformAction(user, { type: "module", module: "guides", operation: "uploadAttachment" })) throw new AppError("No tienes permiso para adjuntar documentos en Guías de Remisión.", 403);
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) throw new AppError("Envía el archivo como formulario multipart.", 415);
    const contentLength = Number(request.headers.get("content-length"));
    if (!Number.isFinite(contentLength) || contentLength <= 0 || contentLength > 8_250_000) throw new AppError("El archivo supera el máximo de 8 MB.", 413);
    const { guideId } = await params;
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new AppError("Selecciona un documento sustentatorio.");
    if (file.size > 8_000_000) throw new AppError("El archivo supera el máximo de 8 MB.", 413);
    const attachment = createGuideAttachment(parseGuideId(guideId), file.name, new Uint8Array(await file.arrayBuffer()), user.id, user.role === "admin" ? undefined : user.branchId, authorizedWarehouseId(request, user));
    publishLiveChange();
    return json({ attachment }, 201);
  });
}
