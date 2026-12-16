import { requireUser } from "@/lib/server/auth";
import { body, handle, json, sameOrigin } from "@/lib/server/http";
import { canPerformAction, salesForUser, stateForUser } from "@/lib/access-control";
import { AppError, executeAction, resolveWarehouseId } from "@/lib/server/store";
import { publishLiveChange } from "@/lib/server/live";
import { readModuleRecords } from "@/lib/server/modules";
import { verifyRestaurantStaffPin, verifyWorkshopStaffPin } from "@/lib/server/auth";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return handle(async () => {
    sameOrigin(request);
    const user = requireUser(request), rawAction = await body(request);
    const action = rawAction && typeof rawAction === "object" && !Array.isArray(rawAction) ? rawAction as Record<string, unknown> : null;
    if (!action || !canPerformAction(user, action)) throw new AppError("No tienes permiso para esta operación. Puede faltarte el módulo, estar en solo lectura o tener esta acción limitada por un administrador.", 403);
    const branchId = user.role === "admin" && "branchId" in action ? action.branchId : user.branchId || "main";
    const restaurantSettings = readModuleRecords().find(record => record.module === "restaurant-settings" && record.status !== "archived" && String(record.data.branchId || "main") === String(branchId));
    const workshopSettings = readModuleRecords().find(record => record.module === "workshop-settings" && record.status !== "archived" && String(record.data.branchId || "main") === String(branchId));
    const orderItemToCancel = action.type === "module" && action.module === "orders" && action.operation === "cancelOrderItem"
      ? readModuleRecords().find(record => record.module === "orders" && record.id === Number(action.id) && String(record.data.branchId || "main") === String(branchId))
      : undefined;
    const orderItemsToCancel = Array.isArray(orderItemToCancel?.data.items) ? orderItemToCancel.data.items : [];
    const cancelledLineValue = typeof action.itemIndex === "number" && Number.isInteger(action.itemIndex) ? orderItemsToCancel[action.itemIndex] : undefined;
    const cancelledLine = typeof cancelledLineValue === "object" && cancelledLineValue !== null && !Array.isArray(cancelledLineValue) ? cancelledLineValue as Record<string, unknown> : null;
    const cancelledLineStatus = cancelledLine?.prepStatus === "waiting" || cancelledLine?.prepStatus === "preparing" || cancelledLine?.prepStatus === "ready"
      ? cancelledLine.prepStatus
      : orderItemToCancel?.status;
    const operationNeedsRestaurantPin = (action.type === "module" && action.module === "orders" && (
      action.operation === "save" || action.operation === "cancel" || action.operation === "cancelOrderItem" && cancelledLineStatus !== "waiting" && Boolean(cancelledLine) || action.operation === "addDeliveryItems" || action.operation === "transition" && action.status === "waiting" || action.operation === "transitionOrderItem" && action.status === "waiting"
    )) || (action.type === "module" && action.module === "tables" && action.operation === "openTable");
    const requiresRestaurantPin = user.role !== "admin" && restaurantSettings?.data.sharedTablet === "Encendido" && operationNeedsRestaurantPin;
    const restaurantPermission = action.type === "module" && typeof action.module === "string" && typeof action.operation === "string" ? `${action.module}:${action.operation}` : "orders:save";
    const restaurantActor = requiresRestaurantPin ? verifyRestaurantStaffPin(user, action.restaurantStaffId, action.restaurantPin, branchId, restaurantPermission) : null;
    const isWorkshopTabletUser = user.role !== "admin" && action.type === "module" && action.module === "workshop" && workshopSettings?.data.sharedTabletEnabled === "Encendido" && Number(workshopSettings.data.sharedTabletUserId) === user.id;
    const workshopOperation = action.type === "module" && action.module === "workshop" && typeof action.operation === "string" ? action.operation : "";
    if (isWorkshopTabletUser && (workshopOperation === "cancel" || workshopOperation === "collectWorkshopPayment")) throw new AppError("La cuenta compartida del taller no puede cobrar ni anular órdenes.", 403);
    let workshopBudgetChanged = false;
    if (isWorkshopTabletUser && workshopOperation === "save") {
      const current = typeof action.id === "number" ? readModuleRecords().find(record => record.module === "workshop" && record.id === action.id && String(record.data.branchId || "main") === String(branchId)) : undefined;
      const next = action.data && typeof action.data === "object" && !Array.isArray(action.data) ? action.data as Record<string, unknown> : {};
      const hasBudget = (value: Record<string, unknown>) => Number(value.laborCost || 0) !== 0 || Number(value.partsCost || 0) !== 0 || Array.isArray(value.inventoryParts) && value.inventoryParts.length > 0;
      const partsKey = (value: unknown) => Array.isArray(value) ? JSON.stringify(value.map(line => {
        if (!line || typeof line !== "object" || Array.isArray(line)) return null;
        const part = line as Record<string, unknown>;
        return [Number(part.productId || 0), Number(part.quantity || 0), Number(part.price || 0), part.icbperApplies === true, Number(part.icbperUnits || 0), Number(part.icbperRate || 0), Number(part.icbperAmount || 0), part.catalogPriceCurrency === "USD" ? "USD" : "PEN", Number(part.catalogPriceExchangeRate || 0), Number(part.catalogPriceAmount || 0)];
      }).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)))) : "[]";
      if (!current) workshopBudgetChanged = hasBudget(next);
      else workshopBudgetChanged = Math.round(Number(next.laborCost ?? current.data.laborCost ?? 0) * 100) !== Math.round(Number(current.data.laborCost || 0) * 100)
        || Math.round(Number(next.partsCost ?? current.data.partsCost ?? 0) * 100) !== Math.round(Number(current.data.partsCost || 0) * 100)
        || partsKey(next.inventoryParts ?? current.data.inventoryParts) !== partsKey(current.data.inventoryParts);
    }
    const requiresWorkshopPin = isWorkshopTabletUser && (workshopOperation === "transition" || workshopOperation === "resolveWarrantyClaim" || workshopBudgetChanged);
    const technicianUserIds = Array.isArray(workshopSettings?.data.technicianUserIds) ? workshopSettings.data.technicianUserIds.filter((value): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0) : [];
    const workshopPermission = workshopOperation === "transition" ? "workshop:transition" : workshopOperation === "resolveWarrantyClaim" ? "workshop:resolveWarrantyClaim" : "workshop:save";
    const workshopActor = requiresWorkshopPin ? verifyWorkshopStaffPin(user, action.workshopStaffId, action.workshopPin, branchId, workshopPermission, technicianUserIds) : null;
    const requestedWarehouse = "warehouseId" in action ? String(action.warehouseId || "") : user.warehouseIds?.[0];
    if (user.role !== "admin" && (!requestedWarehouse || !user.warehouseIds?.includes(requestedWarehouse))) throw new AppError("No tienes acceso a ese almacén.", 403);
    const warehouseId = resolveWarehouseId(requestedWarehouse, String(branchId));
    if (user.role !== "admin" && action.type === "transferStock") {
      const destinationBranchId = String(action.destinationBranchId || user.branchId);
      const destinationWarehouseId = String(action.destinationWarehouseId || "");
      if (destinationBranchId !== user.branchId || !destinationWarehouseId || !user.warehouseIds?.includes(destinationWarehouseId)) throw new AppError("Solo puedes transferir entre almacenes que tienes asignados en tu sucursal.", 403);
    }
    if (user.role !== "admin" && action.type === "module" && action.module === "guides" && action.operation === "transition" && action.status === "prepared") {
      const guide = readModuleRecords().find(record => record.module === "guides" && record.id === Number(action.id));
      if (guide?.data.reason === "Traslado entre establecimientos" && String(guide.data.destinationBranchId || "") !== user.branchId) throw new AppError("Solo administradores pueden trasladar stock a otra sucursal.", 403);
    }
    const safeAction = Object.fromEntries(Object.entries(action).filter(([key]) => !["restaurantPin", "restaurantStaffId", "restaurantActor", "workshopPin", "workshopStaffId", "workshopActor", "internalWorkshopOrigin"].includes(key)));
    const result = executeAction({ ...safeAction, ...(restaurantActor ? { restaurantActor } : {}), ...(workshopActor ? { workshopActor } : {}), branchId, warehouseId, actorId: user.id, actorName: user.name, actorRole: user.role });
    publishLiveChange();
    const canSeeSaleCosts = user.role === "admin" || user.permissions.includes("inventory") || user.permissions.includes("reports");
    const saleContactVisibility = user.role === "admin" || user.permissions.some(permission => ["sales", "clients", "hotel"].includes(permission))
      ? "full"
      : user.permissions.includes("reports") ? "address" : "none";
    const safeRecord = result.record ? { ...result.record, data: { ...result.record.data } } : undefined;
    if (safeRecord?.module === "workshop") {
      const trackingAvailable = typeof safeRecord.data.workshopTrackingTokenHash === "string";
      delete safeRecord.data.workshopTrackingTokenHash;
      safeRecord.data.workshopTrackingAvailable = trackingAvailable;
    }
    return json({
      ...result,
      ...(safeRecord ? { record: safeRecord } : {}),
      ...(result.sale ? { sale: salesForUser([result.sale], canSeeSaleCosts, saleContactVisibility)[0] } : {}),
      state: stateForUser(result.state, user),
    });
  });
}
