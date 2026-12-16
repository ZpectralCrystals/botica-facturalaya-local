import { canAccess } from "@/lib/access-control";
import { requireUser } from "@/lib/server/auth";
import { body, handle, json, sameOrigin } from "@/lib/server/http";
import { AppError } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function objectOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function textOf(value: unknown) {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

export function POST(request: Request) {
  return handle(async () => {
    sameOrigin(request);
    const user = requireUser(request);
    if (!canAccess(user, "purchases")) throw new AppError("No tienes permiso para consultar datos de proveedores.", 403);
    const input = objectOf(await body(request));
    const ruc = typeof input?.ruc === "string" ? input.ruc : "";
    if (!/^\d{11}$/.test(ruc)) throw new AppError("Ingresa un RUC válido de 11 dígitos.", 400);

    const token = process.env.APIS_NET_PE_RUC_TOKEN?.trim();
    if (!token) throw new AppError("La consulta de RUC no está configurada. Define APIS_NET_PE_RUC_TOKEN en .env.local y reinicia la aplicación.", 503);

    const endpoint = new URL("https://api.apis.net.pe/v2/sunat/ruc");
    endpoint.searchParams.set("numero", ruc);
    let response: Response;
    try {
      response = await fetch(endpoint, {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
          Referer: "https://apis.net.pe/api-consulta-ruc",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(7000),
      });
    } catch {
      throw new AppError("No se pudo consultar el proveedor de datos RUC. Verifica tu conexión e inténtalo de nuevo.", 503);
    }

    if (response.status === 404 || response.status === 422) throw new AppError("No se encontraron datos para ese RUC. Verifica el número.", 404);
    if (response.status === 401 || response.status === 403) throw new AppError("El token de consulta RUC fue rechazado. Revisa APIS_NET_PE_RUC_TOKEN en .env.local.", 503);
    if (response.status === 429) throw new AppError("El proveedor limitó las consultas RUC. Espera un momento y vuelve a intentarlo.", 503);
    if (!response.ok) throw new AppError("El proveedor de datos RUC no respondió correctamente.", 503);

    let payload: Record<string, unknown> | null;
    try {
      payload = objectOf(await response.json() as unknown);
    } catch {
      throw new AppError("El proveedor devolvió datos RUC inválidos.", 503);
    }
    const reportedRuc = textOf(payload?.numeroDocumento);
    const razonSocial = textOf(payload?.razonSocial) || textOf(payload?.nombre);
    if (!payload || reportedRuc !== ruc || !razonSocial) throw new AppError("El proveedor devolvió datos incompletos o de otro RUC.", 503);

    return json({
      ruc,
      razonSocial,
      direccion: textOf(payload.direccion),
      ubigeo: textOf(payload.ubigeo),
      distrito: textOf(payload.distrito),
      provincia: textOf(payload.provincia),
      departamento: textOf(payload.departamento),
      estado: textOf(payload.estado),
      condicion: textOf(payload.condicion),
      source: "APIS.NET.PE",
    });
  });
}
