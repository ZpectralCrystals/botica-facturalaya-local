import { canAccess, stateForUser } from "@/lib/access-control";
import { requireUser } from "@/lib/server/auth";
import { handle } from "@/lib/server/http";
import { AppError, readClientPhoto, readState } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request);
    if (!canAccess(user, "clients")) throw new AppError("No tienes permiso para consultar los datos privados de clientes.", 403);
    const clientId = Number(new URL(request.url).searchParams.get("id"));
    if (!Number.isSafeInteger(clientId) || clientId < 1) return new Response(null, { status: 404 });
    const state = stateForUser(readState(user.branchId || "main", user.warehouseIds?.[0]), user);
    if (!state.clients.some(client => client.id === clientId)) return new Response(null, { status: 404 });
    const photo = readClientPhoto(clientId);
    if (!photo) return new Response(null, { status: 404 });
    const bytes = new ArrayBuffer(photo.bytes.byteLength);
    new Uint8Array(bytes).set(photo.bytes);
    return new Response(bytes, { headers: {
      "Content-Type": photo.mediaType,
      "Content-Length": String(photo.bytes.byteLength),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  });
}
