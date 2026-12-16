import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { AppError } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function GET(request: Request) {
  return handle(async () => {
    requireUser(request);
    const requestedDate = new URL(request.url).searchParams.get("date") || "";
    if (!validDate(requestedDate)) throw new AppError("Indica una fecha válida para consultar el tipo de cambio.", 400);

    const endpoint = new URL("https://api.apis.net.pe/v1/tipo-cambio-sunat");
    endpoint.searchParams.set("fecha", requestedDate);
    let response: Response;
    try {
      response = await fetch(endpoint, {
        headers: { Accept: "application/json" },
        next: { revalidate: 900 },
        signal: AbortSignal.timeout(7000),
      });
    } catch {
      throw new AppError("No se pudo consultar la fuente de cambio. Puedes escribir el tipo de cambio manualmente.", 503);
    }
    if (!response.ok) throw new AppError("La fuente de cambio no respondió correctamente. Puedes escribir el tipo de cambio manualmente.", 503);

    let payload: Record<string, unknown>;
    try {
      payload = await response.json() as Record<string, unknown>;
    } catch {
      throw new AppError("La fuente devolvió una respuesta inválida. Puedes escribir el tipo de cambio manualmente.", 503);
    }
    const date = typeof payload.fecha === "string" ? payload.fecha : "";
    const buyRate = Number(payload.compra);
    const sellRate = Number(payload.venta);
    const source = typeof payload.origen === "string" ? payload.origen : "";
    if (!validDate(date) || date > requestedDate || payload.moneda !== "USD" || !source.toLowerCase().includes("sunat") ||
        !Number.isFinite(buyRate) || !Number.isFinite(sellRate) || buyRate < 0.0001 || sellRate < 0.0001 || buyRate > 1000 || sellRate > 1000) {
      throw new AppError("La fuente devolvió una cotización incompleta. Puedes escribir el tipo de cambio manualmente.", 503);
    }
    return json({ date, currency: "USD", buyRate, sellRate, source });
  });
}
