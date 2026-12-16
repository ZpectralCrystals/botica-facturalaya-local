export type WorkshopSystemStatus = "received" | "diagnosis" | "approval" | "approved" | "repair" | "ready" | "delivered";

export interface WorkshopColumn {
  id: string;
  name: string;
  status: WorkshopSystemStatus;
  color: string;
  active: boolean;
}

export const workshopStatusOptions: { value: WorkshopSystemStatus; label: string }[] = [
  { value: "received", label: "Recibida" },
  { value: "diagnosis", label: "En diagnóstico" },
  { value: "approval", label: "Esperando aprobación" },
  { value: "approved", label: "Aprobada" },
  { value: "repair", label: "En reparación" },
  { value: "ready", label: "Lista para entregar" },
  { value: "delivered", label: "Entregada" },
];

export const workshopColorPalette = [
  "#6366F1", "#0EA5E9", "#F59E0B", "#8B5CF6", "#F97316",
  "#14B8A6", "#10B981", "#EC4899", "#64748B", "#EF4444",
];

export const defaultWorkshopColumns: WorkshopColumn[] = [
  { id: "receive", name: "Recepción", status: "received", color: "#6366F1", active: true },
  { id: "diagnosis", name: "Diagnóstico", status: "diagnosis", color: "#0EA5E9", active: true },
  { id: "parts", name: "Repuestos", status: "approval", color: "#F59E0B", active: true },
  { id: "approval", name: "Aprobación", status: "approved", color: "#8B5CF6", active: true },
  { id: "repair", name: "Reparación", status: "repair", color: "#F97316", active: true },
  { id: "quality", name: "Control", status: "ready", color: "#14B8A6", active: true },
  { id: "delivery", name: "Entrega", status: "delivered", color: "#10B981", active: true },
];

export function workshopColumnStatusLabel(status: string) {
  return workshopStatusOptions.find(item => item.value === status)?.label || status;
}
