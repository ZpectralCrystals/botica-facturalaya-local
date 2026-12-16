import { logout, sessionCookie } from "@/lib/server/auth";
import { handle, json, sameOrigin } from "@/lib/server/http";
import { publishLiveChange } from "@/lib/server/live";
export const runtime = "nodejs";
export function POST(request: Request) {
  return handle(() => { sameOrigin(request); logout(request); publishLiveChange("session"); return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(request, "", true) }); });
}
