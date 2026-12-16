import type { ModuleRecord } from "./domain";

export function workshopAppointmentsEnabled(records: readonly ModuleRecord[], branchId: string) {
  const branchRecords = records.filter(record => String(record.data.branchId || "main") === branchId);
  const settings = branchRecords.find(record => record.module === "workshop-settings" && record.status !== "archived");
  if (typeof settings?.data.appointmentsEnabled === "string") return settings.data.appointmentsEnabled === "Encendido";

  // Keep older local agendas reachable until a branch explicitly chooses a setting.
  return branchRecords.some(record => record.module === "workshop-appointments");
}
