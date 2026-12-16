import { setupAccount, sessionCookie } from "@/lib/server/auth";
import { body, handle, json, sameOrigin } from "@/lib/server/http";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return handle(async () => {
    sameOrigin(request);
    const { user, token } = setupAccount(await body(request));
    return json({ needsSetup: false, user }, 201, { "Set-Cookie": sessionCookie(request, token) });
  });
}
