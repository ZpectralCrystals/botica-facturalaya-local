import { requireUser, listManagedUserHistory, listManagedUsers, listWorkshopTechnicianCandidates, saveManagedUser, setManagedUserActive } from "@/lib/server/auth";
import { body, handle, json, sameOrigin } from "@/lib/server/http";
import { AppError, object } from "@/lib/server/store";
import { publishLiveChange } from "@/lib/server/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const actor = requireUser(request);
    const url = new URL(request.url), view = url.searchParams.get("view");
    if (view === "history") return json(listManagedUserHistory(actor));
    if (view === "workshop-technicians") return json(listWorkshopTechnicianCandidates(actor, url.searchParams.get("branchId")));
    return json(listManagedUsers(actor));
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    sameOrigin(request);
    const actor = requireUser(request), input = object(await body(request));
    if (input.operation === "save") saveManagedUser(input.user, actor);
    else if (input.operation === "setActive") setManagedUserActive(input.user, actor);
    else throw new AppError("Operación de usuarios no reconocida.");
    publishLiveChange("session");
    return json(listManagedUsers(actor));
  });
}
