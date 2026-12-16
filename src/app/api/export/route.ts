import { requireUser } from "@/lib/server/auth";
import { MAX_JSON_BACKUP_BYTES } from "@/lib/backup";
import { handle } from "@/lib/server/http";
import { AppError, exportSnapshot, inspectRestoreSnapshot } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request);
    if (user.role !== "admin") throw new AppError("Solo un administrador puede descargar el respaldo completo.", 403);
    const snapshot = exportSnapshot();
    const content = JSON.stringify(snapshot);
    if (Buffer.byteLength(content, "utf8") > MAX_JSON_BACKUP_BYTES) throw new AppError("El respaldo JSON supera 25 MB. Usa la copia completa de la carpeta de datos indicada en COMO-LEVANTAR.md.", 413);
    try { inspectRestoreSnapshot(snapshot); }
    catch (error) {
      if (error instanceof AppError) throw new AppError(`Los datos actuales no producen un JSON restaurable: ${error.message} Usa la copia completa de la carpeta de datos indicada en COMO-LEVANTAR.md.`, 409);
      throw error;
    }
    return new Response(content, { status: 200, headers: {
      "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": "attachment; filename=\"facturalaya-local-backup.json\"",
      "Content-Length": String(Buffer.byteLength(content, "utf8")), "X-Content-Type-Options": "nosniff",
    } });
  });
}
