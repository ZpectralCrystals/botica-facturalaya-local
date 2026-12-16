import { login, sessionCookie } from "@/lib/server/auth";
import { body, handle, json, sameOrigin } from "@/lib/server/http";
import { publishLiveChange } from "@/lib/server/live";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return handle(async () => {
    sameOrigin(request);
    const { user, token } = login(await body(request));
    publishLiveChange("session");
    return json({ needsSetup: false, user }, 200, { "Set-Cookie": sessionCookie(request, token) });
  });
}
