import { requireUser, listRestaurantStaff } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request);
    const params = new URL(request.url).searchParams;
    const branchId = params.get("branchId") || user.branchId || "main";
    return json(listRestaurantStaff(user, branchId, params.get("permissionKey")));
  });
}
