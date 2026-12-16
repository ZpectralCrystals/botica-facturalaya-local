import { requireUser, sessionForToken, tokenFromRequest } from "@/lib/server/auth";
import { handle } from "@/lib/server/http";
import { subscribeLiveChanges } from "@/lib/server/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const token = tokenFromRequest(request);
    requireUser(request);
    let stopStream = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        let closed = false;
        let unsubscribe = () => {};
        const timers: { heartbeat?: ReturnType<typeof setInterval> } = {};
        const close = () => {
          if (closed) return;
          closed = true;
          if (timers.heartbeat) clearInterval(timers.heartbeat);
          unsubscribe();
          request.signal.removeEventListener("abort", close);
          try { controller.close(); } catch { /* Stream already cancelled by the client. */ }
        };
        const send = (message: string) => {
          if (closed) return;
          try { controller.enqueue(encoder.encode(message)); }
          catch { close(); }
        };
        unsubscribe = subscribeLiveChanges(change => send(`id: ${change.revision}\nevent: change\ndata: ${JSON.stringify(change)}\n\n`));
        request.signal.addEventListener("abort", close, { once: true });
        send("retry: 3000\n\n");
        send("event: ready\ndata: {}\n\n");
        timers.heartbeat = setInterval(() => {
          if (!sessionForToken(token)) {
            send("event: auth-expired\ndata: {}\n\n");
            close();
            return;
          }
          send(": keep-alive\n\n");
        }, 25_000);
        stopStream = close;
      },
      cancel() { stopStream(); },
    });
    return new Response(stream, { headers: {
      "Cache-Control": "no-store, no-transform",
      "Connection": "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
    } });
  });
}
