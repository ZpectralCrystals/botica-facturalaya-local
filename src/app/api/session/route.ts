import { getSession } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(request: Request) { return handle(() => json(getSession(request))); }
