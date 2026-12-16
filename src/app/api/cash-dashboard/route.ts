import type { CashDashboardAdjustment, CashDashboardData, CashDashboardSale, ModuleRecord, Sale } from "@/lib/domain";
import { limaBusinessDate } from "@/lib/business-date";
import { requireUser } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";
import { AppError, readState, transaction } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function dateParameter(value: string | null, label: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new AppError(`Elige una fecha ${label} válida.`);
  const timestamp = Date.parse(`${value}T12:00:00Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) throw new AppError(`Elige una fecha ${label} válida.`);
  return value;
}

const textValue = (value: unknown) => typeof value === "string" ? value : "";
const numberValue = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
const dateValue = limaBusinessDate;

export function GET(request: Request) {
  return handle(() => {
    const user = requireUser(request);
    if (user.role !== "admin") throw new AppError("Solo administradores pueden consultar la caja consolidada.", 403);
    const search = new URL(request.url).searchParams;
    const from = dateParameter(search.get("from"), "de inicio");
    const to = dateParameter(search.get("to"), "de fin");
    if (from > to) throw new AppError("La fecha de inicio no puede ser posterior a la fecha final.");

    return transaction(() => {
      const state = readState(user.branchId || "main", user.warehouseIds?.[0]);
      const branchIds = state.branches.map(branch => branch.id);
      const sales: CashDashboardSale[] = [];
      const adjustments: CashDashboardAdjustment[] = [];
      const records: ModuleRecord[] = [];
      const sourceLabels: Record<string, string> = {
        sales: "Venta", "sales-refund": "Anulación", purchases: "Compra", bookings: "Estadía",
        workshop: "Taller", orders: "Pedido", exchange: "Divisas",
      };

      for (const branchId of branchIds) {
        const warehouses = state.warehouses.filter(warehouse => warehouse.branchId === branchId);
        const branchStates = warehouses.length
          ? warehouses.map(warehouse => readState(branchId, warehouse.id))
          : [readState(branchId)];
        const recordsByKey = new Map<string, ModuleRecord>();
        const salesById = new Map<number, Sale>();
        for (const branchState of branchStates) {
          for (const sale of branchState.sales) salesById.set(sale.id, sale);
          for (const record of branchState.records) recordsByKey.set(`${record.module}:${record.id}`, record);
        }
        const branchRecords = [...recordsByKey.values()];
        const branchName = state.branches.find(branch => branch.id === branchId)?.name || "Sucursal";
        for (const sale of salesById.values()) {
          const saleInPeriod = dateValue(sale.date) >= from && dateValue(sale.date) <= to;
          const paymentInPeriod = (sale.payments || []).some(payment => typeof payment.date === "string" && dateValue(payment.date) >= from && dateValue(payment.date) <= to);
          if ((!saleInPeriod && !paymentInPeriod) || !["01", "03", "77", "88"].includes(sale.type)) continue;
          sales.push({
            id: sale.id, number: sale.number, type: sale.type, date: sale.date, total: sale.total,
            ...(typeof sale.adjustedTotal === "number" ? { adjustedTotal: sale.adjustedTotal } : {}),
            paid: sale.paid, paymentMethod: sale.paymentMethod, status: sale.status,
            ...(sale.sellerName ? { sellerName: sale.sellerName } : {}),
            ...(sale.currency ? { currency: sale.currency } : {}),
            ...(sale.exchangeRate ? { exchangeRate: sale.exchangeRate } : {}),
            ...(sale.warehouseId ? { warehouseId: sale.warehouseId } : {}),
            ...(sale.payments ? { payments: sale.payments.map(payment => ({ amount: payment.amount, method: payment.method, date: typeof payment.date === "string" ? payment.date : sale.date, kind: typeof payment.kind === "string" ? payment.kind : "Pago inicial", ...(typeof payment.cashRecordId === "number" ? { cashRecordId: payment.cashRecordId } : {}) })) } : {}),
            branchId,
          });
        }

        for (const record of branchRecords) {
          if (["credit-notes", "debit-notes"].includes(record.module) && record.status === "registered") {
            const date = textValue(record.data.date) || dateValue(record.createdAt);
            const saleId = numberValue(record.data.saleId);
            const sourceSale = salesById.get(saleId);
            if (dateValue(date) >= from && dateValue(date) <= to && saleId > 0 && sourceSale) {
              adjustments.push({
                id: record.id, module: record.module as CashDashboardAdjustment["module"], date,
                amount: numberValue(record.data.amount), saleId, saleNumber: textValue(record.data.saleNumber) || sourceSale.number,
                branchId, branchName,
                ...(typeof record.data.warehouseId === "string" ? { warehouseId: record.data.warehouseId } : {}),
                ...(sourceSale.sellerName ? { sellerName: sourceSale.sellerName } : {}),
                ...(sourceSale.currency ? { currency: sourceSale.currency } : {}),
                ...(sourceSale.exchangeRate ? { exchangeRate: sourceSale.exchangeRate } : {}),
              });
            }
          }
          if (record.module !== "cash" || record.data.recordType === "shift" || ["archived", "cancelled"].includes(record.status)) continue;
          const date = textValue(record.data.date) || dateValue(record.createdAt);
          if (dateValue(date) < from || dateValue(date) > to) continue;
          const sourceModule = textValue(record.data.sourceModule);
          const sourceId = numberValue(record.data.sourceRecordId) || numberValue(record.data.sourceId);
          const sourceSale = ["sales", "sales-refund"].includes(sourceModule) ? salesById.get(sourceId) : undefined;
          const sourceRecord = sourceId > 0 ? recordsByKey.get(`${sourceModule}:${sourceId}`) : undefined;
          const sourceAvailable = ["sales", "sales-refund"].includes(sourceModule) ? Boolean(sourceSale) : Boolean(sourceRecord);
          const sourceReference = sourceSale?.number || textValue(sourceRecord?.data.number) || (sourceId > 0 ? `#${sourceId}` : "");
          const sourceLabel = sourceModule === "sales-refund" && textValue(record.data.reason).toLocaleLowerCase("es").startsWith("devolución por nota de crédito") ? "Devolución" : sourceLabels[sourceModule] || sourceModule;
          const linkedReceipt = sourceRecord && ["bookings", "workshop"].includes(sourceModule)
            ? salesById.get(numberValue(sourceRecord.data.documentSaleId)) : undefined;
          const receiptReference = linkedReceipt ? ` · ${linkedReceipt.number}` : "";
          const originLabel = sourceId > 0
            ? `${sourceLabel} ${sourceReference}${receiptReference}`
            : "Manual";
          const sellerName = sourceSale?.sellerName || textValue(record.data.createdByName) || textValue(record.data.cashierName);
          records.push({
            id: record.id, module: "cash", status: record.status,
            createdAt: record.createdAt, updatedAt: record.updatedAt,
            data: {
              date, branchId, branchName, kind: textValue(record.data.kind),
              amount: numberValue(record.data.amount), currency: textValue(record.data.currency) || "PEN",
              reason: textValue(record.data.reason), detail: textValue(record.data.detail),
              method: textValue(record.data.method), reference: textValue(record.data.reference),
              createdByName: textValue(record.data.createdByName), cashierName: textValue(record.data.cashierName),
              sellerName, sourceModule, sourceId, sourceAvailable, originLabel,
              ...(sourceSale?.currency || sourceRecord?.data.currency ? { sourceCurrency: String(sourceSale?.currency || sourceRecord?.data.currency) } : {}),
              ...(sourceSale?.exchangeRate || sourceRecord?.data.exchangeRate ? { sourceExchangeRate: Number(sourceSale?.exchangeRate || sourceRecord?.data.exchangeRate) } : {}),
              ...(sourceSale?.warehouseId || sourceRecord?.data.warehouseId || record.data.warehouseId ? { sourceWarehouseId: String(sourceSale?.warehouseId || sourceRecord?.data.warehouseId || record.data.warehouseId) } : {}),
              supplierName: textValue(record.data.supplierName), voucherType: textValue(record.data.voucherType),
              voucherNumber: textValue(record.data.voucherNumber),
            },
          });
        }
      }

      return json({ branches: state.branches.map(({ id, name }) => ({ id, name })), sales, adjustments, records } satisfies CashDashboardData);
    });
  });
}
