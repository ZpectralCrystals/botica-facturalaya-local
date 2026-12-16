import { canAccess, canPerformAction, stateForUser } from "@/lib/access-control";
import { requireUser } from "@/lib/server/auth";
import { createProductCustomFieldAttachment, deleteProductCustomFieldAttachment, readProductCustomFieldAttachment } from "@/lib/server/modules";
import { AppError, readState } from "@/lib/server/store";
import { handle, json, sameOrigin } from "@/lib/server/http";
import { publishLiveChange } from "@/lib/server/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ productId: string; fieldId: string }> };

function parseProductId(value: string) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) throw new AppError("Producto no encontrado.", 404);
  return Number(value);
}

function authorizedProduct(request: Request, user: ReturnType<typeof requireUser>, productId: number) {
  if (!canAccess(user, "inventory")) throw new AppError("No tienes permiso para consultar Inventario.", 403);
  const params = new URL(request.url).searchParams;
  const branchId = user.role === "admin" ? params.get("branchId") || "main" : user.branchId;
  const warehouseId = user.role === "admin" ? params.get("warehouseId") || undefined : user.warehouseIds?.[0];
  if (user.role !== "admin" && (!warehouseId || !user.warehouseIds?.includes(warehouseId))) throw new AppError("No tienes acceso a este almacén.", 403);
  const state = stateForUser(readState(branchId, warehouseId), user);
  if (!state.products.some(product => product.id === productId)) throw new AppError("Producto no encontrado en tu inventario autorizado.", 404);
}

async function readMultipartForm(request: Request, maxBytes: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new AppError("Envía un archivo para adjuntar.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new AppError("La solicitud supera el máximo de 8 MB.", 413);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Request(request.url, { method: request.method, headers: request.headers, body }).formData();
}

function attachmentResponse(info: { fileName: string; size: number }, content: Uint8Array) {
  const safeName = encodeURIComponent(info.fileName).replace(/[!'()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  const bytes = new ArrayBuffer(content.byteLength);
  new Uint8Array(bytes).set(content);
  return new Response(bytes, { headers: {
    "Cache-Control": "no-store",
    "Content-Disposition": `attachment; filename*=UTF-8''${safeName}`,
    "Content-Length": String(info.size),
    "Content-Type": "application/octet-stream",
    "Content-Security-Policy": "sandbox",
    "X-Content-Type-Options": "nosniff",
  } });
}

export async function GET(request: Request, { params }: Context) {
  return handle(async () => {
    const user = requireUser(request);
    const { productId: rawId, fieldId } = await params;
    const productId = parseProductId(rawId);
    authorizedProduct(request, user, productId);
    const attachment = readProductCustomFieldAttachment(productId, fieldId);
    return attachmentResponse(attachment.info, attachment.content);
  });
}

export async function POST(request: Request, { params }: Context) {
  return handle(async () => {
    sameOrigin(request);
    const user = requireUser(request);
    if (!canPerformAction(user, { type: "saveProduct" })) throw new AppError("No tienes permiso para editar productos.", 403);
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) throw new AppError("Envía el archivo como formulario multipart.", 415);
    const contentLengthHeader = request.headers.get("content-length");
    const contentLength = contentLengthHeader === null ? null : Number(contentLengthHeader);
    if (contentLength !== null && (!Number.isFinite(contentLength) || contentLength <= 0 || contentLength > 8_250_000)) throw new AppError("La solicitud supera el máximo de 8 MB.", 413);
    const { productId: rawId, fieldId } = await params;
    const productId = parseProductId(rawId);
    authorizedProduct(request, user, productId);
    const form = await readMultipartForm(request, 8_250_000);
    const file = form.get("file");
    if (!(file instanceof File)) throw new AppError("Selecciona un archivo para adjuntar.");
    if (file.size > 8_000_000) throw new AppError("El archivo supera el máximo de 8 MB.", 413);
    const attachment = createProductCustomFieldAttachment(productId, fieldId, file.name, new Uint8Array(await file.arrayBuffer()), user.id);
    publishLiveChange();
    return json({ attachment }, 201);
  });
}

export async function DELETE(request: Request, { params }: Context) {
  return handle(async () => {
    sameOrigin(request);
    const user = requireUser(request);
    if (!canPerformAction(user, { type: "saveProduct" })) throw new AppError("No tienes permiso para editar productos.", 403);
    const { productId: rawId, fieldId } = await params;
    const productId = parseProductId(rawId);
    authorizedProduct(request, user, productId);
    deleteProductCustomFieldAttachment(productId, fieldId);
    publishLiveChange();
    return json({ deleted: true });
  });
}
