import { db } from "./store";

export type LiveChangeKind = "state" | "session";
export type LiveChange = { kind: LiveChangeKind; revision: number };
type LiveListener = (change: LiveChange) => void;
type LiveRuntime = {
  listeners: Set<LiveListener>;
  revision: number;
  lastSequence?: number;
  poller?: ReturnType<typeof setInterval>;
};

const runtime = globalThis as typeof globalThis & { __facturalayaLive?: LiveRuntime };
const live = runtime.__facturalayaLive ??= { listeners: new Set<LiveListener>(), revision: 0 };

function notify(change: LiveChange) {
  for (const listener of [...live.listeners]) {
    try { listener(change); }
    catch { live.listeners.delete(listener); }
  }
}

function latestSequence() {
  const row = db().prepare("SELECT COALESCE(MAX(id), 0) AS id FROM live_events").get() as Record<string, unknown> | undefined;
  return Number(row?.id || 0);
}

function syncDatabaseEvents() {
  if (live.lastSequence === undefined) live.lastSequence = latestSequence();
  const rows = db().prepare("SELECT id,kind FROM live_events WHERE id>? ORDER BY id ASC LIMIT 500").all(live.lastSequence) as Record<string, unknown>[];
  for (const row of rows) {
    const revision = Number(row.id);
    if (!Number.isSafeInteger(revision) || revision <= live.lastSequence) continue;
    live.lastSequence = revision;
    live.revision = revision;
    notify({ kind: row.kind === "session" ? "session" : "state", revision });
  }
}

function startPolling() {
  if (live.lastSequence === undefined) live.lastSequence = latestSequence();
  if (live.poller) return;
  live.poller = setInterval(() => {
    try { syncDatabaseEvents(); }
    catch { /* A later poll retries transient SQLite locks or I/O errors. */ }
  }, 1_000);
}

export function subscribeLiveChanges(listener: LiveListener) {
  live.listeners.add(listener);
  startPolling();
  return () => {
    live.listeners.delete(listener);
    if (live.listeners.size === 0 && live.poller) {
      clearInterval(live.poller);
      live.poller = undefined;
    }
  };
}

export function publishLiveChange(kind: LiveChangeKind = "state") {
  try {
    const inserted = db().prepare("INSERT INTO live_events(kind,created_at) VALUES(?,?)").run(kind, new Date().toISOString());
    const revision = Number(inserted.lastInsertRowid);
    if (live.lastSequence === undefined && live.listeners.size > 0) live.lastSequence = revision - 1;
    if (live.lastSequence === undefined) live.lastSequence = revision;
    else syncDatabaseEvents();
    if (revision > 0 && revision % 512 === 0) db().prepare("DELETE FROM live_events WHERE id<?").run(revision - 1024);
  } catch {
    const change = { kind, revision: ++live.revision };
    notify(change);
  }
}
