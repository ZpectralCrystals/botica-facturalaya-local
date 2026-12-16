import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import type { DashboardAdjustment, ModuleRecord, Sale } from "@/lib/domain";
import { AppError, readDashboardGuides, readDashboardSales, readState, transaction } from "@/lib/server/store";
import { purchaseOpenBalances } from "@/lib/domain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request);
    if (user.role !== "admin") throw new AppError("Solo administradores pueden consultar el consolidado de sucursales.", 403);
    return transaction(() => {
      const state = readState(user.branchId || "main", user.warehouseIds?.[0]);
      const branchIds = state.branches.map(branch => branch.id);
      const adjustments: DashboardAdjustment[] = [];
      const payables = branchIds.map(branchId => {
        const warehouses = state.warehouses.filter(warehouse => warehouse.branchId === branchId);
        const branchStates = warehouses.length
          ? warehouses.map(warehouse => readState(branchId, warehouse.id))
          : [readState(branchId)];
        const recordsById = new Map<number, ModuleRecord>();
        const salesById = new Map<number, Sale>();
        for (const branchState of branchStates) {
          for (const sale of branchState.sales) salesById.set(sale.id, sale);
          for (const record of branchState.records) {
            if (["purchases", "credit-notes", "debit-notes"].includes(record.module)) recordsById.set(record.id, record);
          }
        }
        const branchRecords = [...recordsById.values()];
        for (const record of branchRecords) {
          if (!["credit-notes", "debit-notes"].includes(record.module) || ["archived", "cancelled"].includes(record.status)) continue;
          const amount = typeof record.data.amount === "number" && Number.isFinite(record.data.amount) ? record.data.amount : 0;
          if (amount <= 0) continue;
          const sale = salesById.get(Number(record.data.saleId || 0));
          adjustments.push({
            id: record.id, module: record.module as DashboardAdjustment["module"],
            date: typeof record.data.date === "string" ? record.data.date : record.createdAt,
            amount, branchId,
            ...(sale?.sellerId ? { sellerId: sale.sellerId } : {}),
            ...(sale?.sellerName ? { sellerName: sale.sellerName } : {}),
          });
        }
        const balances = purchaseOpenBalances(branchRecords);
        const amount = branchRecords
          .filter(record => record.module === "purchases" && record.status === "received")
          .reduce((sum, record) => sum + Math.max(0, balances.get(record.id) || 0), 0);
        const credit = branchRecords
          .filter(record => record.module === "purchases" && record.status === "received")
          .reduce((sum, record) => sum + Math.max(0, -(balances.get(record.id) || 0)), 0);
        return { branchId, amount: Math.round(amount * 100) / 100, credit: Math.round(credit * 100) / 100 };
      });
      return json({ branches: state.branches, sales: readDashboardSales(branchIds), adjustments, guides: readDashboardGuides(branchIds), payables });
    });
  });
}
