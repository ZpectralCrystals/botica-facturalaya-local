import { AppError } from "./store";

export function json(value: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers } });
}
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const requestUrl = new URL(request.url);
  // Next may normalize request.url to localhost even when accessed through 127.0.0.1.
  // The actual Host header must still match Origin exactly; never trust X-Forwarded-Host.
  const host = request.headers.get("host") || requestUrl.host;
  let same = false;
  try { const source = new URL(origin || ""); same = source.host === host && source.protocol === requestUrl.protocol; } catch { /* Missing or malformed origin. */ }
  if (!same || request.headers.get("sec-fetch-site") === "cross-site") throw new AppError("Solicitud desde un origen no permitido.", 403);
}
export async function body(request: Request): Promise<unknown> {
  if (!request.headers.get("content-type")?.includes("application/json")) throw new AppError("El formulario debe enviarse como JSON.", 415);
  if (Number(request.headers.get("content-length")) > 1_000_000) throw new AppError("El formulario es demasiado grande.", 413);
  const content = await request.text();
  if (content.length > 1_000_000) throw new AppError("El formulario es demasiado grande.", 413);
  try { return JSON.parse(content) as unknown; } catch { throw new AppError("El formulario contiene datos inválidos."); }
}
export async function handle(work: () => Response | Promise<Response>): Promise<Response> {
  try { return await work(); }
  catch (error) {
    if (error instanceof AppError) return json({ error: error.message }, error.status);
    console.error("Error interno de operación", error instanceof Error ? error.name : "Unknown");
    return json({ error: "No se pudo completar la operación. Inténtalo nuevamente." }, 500);
  }
}
