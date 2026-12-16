import { canAccess } from "@/lib/access-control";
import { requireUser } from "@/lib/server/auth";
import { handle, json, sameOrigin } from "@/lib/server/http";
import { AppError } from "@/lib/server/store";
import { readPaymentMethodQr, savePaymentMethodQr } from "@/lib/server/modules";
import { publishLiveChange } from "@/lib/server/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ methodId: string }> };

function parseMethodId(value: string) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) throw new AppError("Forma de pago no encontrada.", 404);
  return Number(value);
}

export async function GET(request: Request, { params }: Context) {
  return handle(async () => {
    const user = requireUser(request);
    if (user.role !== "admin" && !canAccess(user, "sales") && !canAccess(user, "cash")) throw new AppError("No tienes permiso para consultar este QR.", 403);
    const { methodId } = await params;
    const qr = readPaymentMethodQr(parseMethodId(methodId));
    return new Response(Buffer.from(qr.bytes), { status: 200, headers: {
      "Content-Type": qr.mediaType, "Content-Length": String(qr.size), "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin", "Content-Disposition": "inline",
    } });
  });
}

export async function POST(request: Request, { params }: Context) {
  return handle(async () => {
    sameOrigin(request);
    const user = requireUser(request);
    if (user.role !== "admin") throw new AppError("Solo un administrador puede actualizar el QR.", 403);
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) throw new AppError("Envía el QR como formulario multipart.", 415);
    const contentLength = Number(request.headers.get("content-length"));
    if (!Number.isFinite(contentLength) || contentLength <= 0 || contentLength > 650_000) throw new AppError("El QR supera el límite de 500 KB.", 413);
    const { methodId } = await params;
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new AppError("Selecciona un QR JPG o PNG.");
    if (file.size > 500_000) throw new AppError("El QR supera el límite de 500 KB.", 413);
    const result = savePaymentMethodQr(parseMethodId(methodId), file.name, new Uint8Array(await file.arrayBuffer()), user.id, user.name);
    publishLiveChange();
    return json({ qr: result }, 201);
  });
}
