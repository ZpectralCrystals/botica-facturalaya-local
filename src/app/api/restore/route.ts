import { requireUser } from "@/lib/server/auth";
import { MAX_JSON_BACKUP_BYTES } from "@/lib/backup";
import { handle, json, sameOrigin } from "@/lib/server/http";
import { AppError, inspectRestoreSnapshot, restoreSnapshot } from "@/lib/server/store";
import { publishLiveChange } from "@/lib/server/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(async () => {
    sameOrigin(request);
    const user = requireUser(request);
    if (user.role !== "admin") throw new AppError("Solo un administrador puede restaurar un respaldo.", 403);
    const lengthHeader = request.headers.get("content-length");
    const declaredLength = lengthHeader === null ? Number.NaN : Number(lengthHeader);
    if (!Number.isSafeInteger(declaredLength) || declaredLength <= 0) throw new AppError("No se pudo verificar el tamaño del respaldo.", 411);
    if (declaredLength > MAX_JSON_BACKUP_BYTES + 100_000) throw new AppError("El respaldo supera el máximo local de 25 MB.", 413);
    let form: FormData;
    try { form = await request.formData(); }
    catch { throw new AppError("No se pudo leer el archivo de respaldo.", 400); }
    const file = form.get("file");
    if (!(file instanceof File)) throw new AppError("Selecciona un archivo JSON de respaldo.");
    if (file.size < 1 || file.size > MAX_JSON_BACKUP_BYTES) throw new AppError("El respaldo debe tener un tamaño entre 1 byte y 25 MB.", 413);
    const mode = form.get("mode");
    if (mode !== "preview" && mode !== "restore") throw new AppError("Selecciona una operación válida.");
    if (mode === "restore" && form.get("confirmation") !== "RESTAURAR") throw new AppError("Escribe RESTAURAR para confirmar el reemplazo de datos.", 409);
    const text = await file.text();
    let snapshot: unknown;
    try { snapshot = JSON.parse(text) as unknown; }
    catch { throw new AppError("El archivo no contiene JSON válido."); }
    if (mode === "preview") return json({ summary: inspectRestoreSnapshot(snapshot) });
    const result = restoreSnapshot(snapshot, user.id);
    publishLiveChange();
    return json(result);
  });
}
