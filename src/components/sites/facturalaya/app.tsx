"use client";
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Menu, X, ChevronDown, Home, Settings, FileText, ShoppingCart, Users, Package, ChartNoAxesCombined, LogOut, Wallet, Layers, ArrowDownToLine, ArrowRight, ShieldCheck, Eye, EyeOff, RefreshCw } from "lucide-react";
import type { Action, ActionResult, AppState, DispatchAction, DocumentType, SessionInfo, SessionUser } from "@/lib/domain";
import { MAX_JSON_BACKUP_BYTES } from "@/lib/backup";
import { limaBusinessDate } from "@/lib/business-date";
import { InventoryPage, ClientsPage, CategoriesPage, KardexPage, InventoryHistoryPage } from "./catalog";
import { SalePage, DocumentsPage, ReceivablesPage } from "./sales";
import { Dashboard, Reports } from "./dashboard";
import { BusinessPage } from "./business";
import { BankAccountsPage } from "./bank-accounts";
import { PaymentMethodsPage } from "./payment-methods";
import { PrintSettingsPage } from "./print-settings";
import { SpecializedPage } from "./specialized";
import { ModuleWorkspace } from "./module-workspace";
import { CatalogWeb } from "./catalog-web";
import { findModule, MODULES } from "@/lib/module-config";
import { canAccess, canPerformAction, routeAccess } from "@/lib/access-control";
import { workshopAppointmentsEnabled } from "@/lib/workshop-appointments";
import { UserManagementPage } from "./users";
const assets = "/sites/facturalaya/";
const standaloneModuleKeys = new Set(["restaurant", "orders", "tables", "bookings", "workshop"]);
function canUseLinkedContext(user: SessionUser, branchId: string, warehouseId: string) {
  if (!branchId) return false;
  return user.role === "admin" || (branchId === user.branchId && (!warehouseId || Boolean(user.warehouseIds?.includes(warehouseId))));
}
async function request<T>(url: string, data?: unknown): Promise<T> {
  const response = await fetch(url, { method: data === undefined ? "GET" : "POST", headers: data === undefined ? undefined : { "Content-Type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data), cache: "no-store" });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || "No se pudo completar la operación.");
  return value as T;
}
type LocalYapeAlert = { id: number; amount: number; date: string; reference: string };
export function BoticaApp({ route, routeQuery = {}, initialTableId = "", linkedBranchId = "", linkedWarehouseId = "" }: { route: string; routeQuery?: Record<string, string>; initialTableId?: string; linkedBranchId?: string; linkedWarehouseId?: string }) {
  const router = useRouter();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [state, setState] = useState<AppState | null>(null);
  const [branchId, setBranchId] = useState("main");
  const [warehouseId, setWarehouseId] = useState("");
  const [error, setError] = useState("");
  const [menu, setMenu] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const [yapeAlerts, setYapeAlerts] = useState<{ scope: string; items: LocalYapeAlert[] } | null>(null);
  const seenYapeIds = useRef(new Set<number>());
  const yapeScope = useRef("");
  const [busy, setBusy] = useState(0);
  const [linkedContextLoaded, setLinkedContextLoaded] = useState("");
  const linkedContextKey = linkedBranchId ? JSON.stringify([linkedBranchId, linkedWarehouseId]) : "";
  const moduleInfo = findModule(route);
  const userId = session?.user?.id;
  const yapeAlertScope = state && session?.user && canAccess(session.user, "cash")
    ? [session.user.id, session.user.role, session.user.permissions.join(","), state.activeBranchId].join(":")
    : "";
  const load = useCallback(async () => {
    try {
      const next = await request<SessionInfo>("/api/session"); setError(""); setSession(next);
      if (next.user) {
        let saved = next.user.role === "admin" ? window.localStorage.getItem("facturalaya.branch") || "main" : next.user.branchId || "main";
        let savedWarehouse = next.user.role === "admin" ? window.localStorage.getItem(`facturalaya.warehouse.${saved}`) || "" : next.user.warehouseIds?.[0] || "";
        const useLinkedContext = canUseLinkedContext(next.user, linkedBranchId, linkedWarehouseId);
        if (useLinkedContext) {
          saved = linkedBranchId;
          savedWarehouse = linkedWarehouseId || window.localStorage.getItem(`facturalaya.warehouse.${saved}`) || "";
        }
        setBranchId(saved);
        try {
          const loaded = await request<AppState>(`/api/state?branchId=${encodeURIComponent(saved)}&warehouseId=${encodeURIComponent(savedWarehouse)}`);
          setState(loaded); setBranchId(loaded.activeBranchId); setWarehouseId(loaded.activeWarehouseId);
          setLinkedContextLoaded(useLinkedContext ? linkedContextKey : "");
          if (next.user.role === "admin") {
            window.localStorage.setItem("facturalaya.branch", loaded.activeBranchId);
            window.localStorage.setItem(`facturalaya.warehouse.${loaded.activeBranchId}`, loaded.activeWarehouseId);
          }
        }
        catch { setBranchId("main"); window.localStorage.setItem("facturalaya.branch", "main"); const loaded = await request<AppState>("/api/state?branchId=main"); setState(loaded); setBranchId(loaded.activeBranchId); setWarehouseId(loaded.activeWarehouseId); setLinkedContextLoaded(useLinkedContext ? linkedContextKey : ""); }
      } else { setState(null); setWarehouseId(""); setLinkedContextLoaded(""); }
    }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo conectar con el sistema."); }
  }, [linkedBranchId, linkedContextKey, linkedWarehouseId]);
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);
  const refreshState = useCallback(async () => {
    try {
      const next = await request<AppState>(`/api/state?branchId=${encodeURIComponent(branchId)}&warehouseId=${encodeURIComponent(warehouseId)}`);
      setState(next); setWarehouseId(next.activeWarehouseId);
    } catch { /* A session update event rechecks authentication and permissions. */ }
  }, [branchId, warehouseId]);
  useEffect(() => {
    if (!userId) return;
    const stream = new EventSource("/api/live");
    let refreshTimer: number | undefined;
    const scheduleRefresh = () => {
      if (document.visibilityState === "hidden") return;
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => { void refreshState(); }, 80);
    };
    const onChange = (event: Event) => {
      let kind = "state";
      try { kind = (JSON.parse((event as MessageEvent<string>).data) as { kind?: string }).kind || "state"; } catch { /* Empty invalidations still refresh the current state. */ }
      if (kind === "session") void load();
      else scheduleRefresh();
    };
    const onVisibility = () => { if (document.visibilityState === "visible") scheduleRefresh(); };
    stream.addEventListener("change", onChange);
    stream.addEventListener("auth-expired", () => { void load(); });
    stream.onopen = scheduleRefresh;
    document.addEventListener("visibilitychange", onVisibility);
    const fallback = window.setInterval(() => {
      if (stream.readyState !== EventSource.OPEN) scheduleRefresh();
    }, 30000);
    return () => {
      stream.close();
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(fallback);
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
    };
  }, [load, refreshState, userId]);
  useEffect(() => {
    if (!session?.user || !moduleInfo || !standaloneModuleKeys.has(moduleInfo.key) || !canAccess(session.user, routeAccess(route))) return;
    const timer = window.setInterval(() => {
      if (busy > 0) return;
      void request<AppState>(`/api/state?branchId=${encodeURIComponent(branchId)}&warehouseId=${encodeURIComponent(warehouseId)}`).then(next => { setState(next); setWarehouseId(next.activeWarehouseId); }).catch(() => undefined);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [branchId, busy, moduleInfo, route, session?.user, warehouseId]);
  const onAction: DispatchAction = async (action: Action) => {
    setBusy(v => v + 1);
    try {
      const admin = session?.user?.role === "admin";
      const targetBranchId = admin && action.branchId ? action.branchId : branchId;
      const activeWarehouseId = state?.activeWarehouseId || warehouseId;
      const targetWarehouseId = action.warehouseId || (targetBranchId === branchId ? activeWarehouseId : "");
      const result = await request<ActionResult>("/api/actions", { ...action, branchId: targetBranchId, warehouseId: targetWarehouseId });
      if (targetBranchId === branchId && (!targetWarehouseId || targetWarehouseId === activeWarehouseId)) {
        setState(result.state); setWarehouseId(result.state.activeWarehouseId);
      } else {
        await refreshState();
      }
      return result;
    }
    finally { setBusy(v => v - 1); }
  };
  async function authenticated(next: SessionInfo) { const assigned = next.user?.role === "admin" ? window.localStorage.getItem("facturalaya.branch") || "main" : next.user?.branchId || "main"; const savedWarehouse = next.user?.role === "admin" ? window.localStorage.getItem(`facturalaya.warehouse.${assigned}`) || "" : next.user?.warehouseIds?.[0] || ""; setSession(next); setBranchId(assigned); const loaded = await request<AppState>(`/api/state?branchId=${encodeURIComponent(assigned)}&warehouseId=${encodeURIComponent(savedWarehouse)}`); setState(loaded); setWarehouseId(loaded.activeWarehouseId); router.replace("/sys/dashboard"); }
  async function changeBranch(nextBranchId: string) { setBranchId(nextBranchId); window.localStorage.setItem("facturalaya.branch", nextBranchId); const requested = window.localStorage.getItem(`facturalaya.warehouse.${nextBranchId}`) || ""; const loaded = await request<AppState>(`/api/state?branchId=${encodeURIComponent(nextBranchId)}&warehouseId=${encodeURIComponent(requested)}`); setState(loaded); setWarehouseId(loaded.activeWarehouseId); }
  async function changeWarehouse(nextWarehouseId: string) { const loaded = await request<AppState>(`/api/state?branchId=${encodeURIComponent(branchId)}&warehouseId=${encodeURIComponent(nextWarehouseId)}`); setState(loaded); setWarehouseId(loaded.activeWarehouseId); if (session?.user?.role === "admin") window.localStorage.setItem(`facturalaya.warehouse.${branchId}`, loaded.activeWarehouseId); }
  async function logout() { try { await request("/api/logout", {}); setState(null); setSession({ needsSetup: false, user: null }); router.replace("/sys/login"); } catch (e) { setError((e as Error).message); } }
  useEffect(() => {
    if (!state || !session?.user || !canAccess(session.user, "cash")) {
      yapeScope.current = "";
      seenYapeIds.current.clear();
      return;
    }
    const current = state.records.filter(record => record.module === "cash" && record.status === "active"
      && record.data.kind === "Ingreso" && record.data.method === "Yape / Plin");
    const scope = [session.user.id, session.user.role, session.user.permissions.join(","), state.activeBranchId].join(":");
    if (yapeScope.current !== scope) {
      yapeScope.current = scope;
      seenYapeIds.current = new Set(current.map(record => record.id));
      return;
    }
    const newRecords = current.filter(record => !seenYapeIds.current.has(record.id));
    current.forEach(record => seenYapeIds.current.add(record.id));
    if (newRecords.length) {
      const alerts = newRecords.map(record => ({
        id: record.id,
        amount: typeof record.data.amount === "number" ? record.data.amount : 0,
        date: limaBusinessDate(typeof record.data.date === "string" ? record.data.date : record.createdAt),
        reference: typeof record.data.reference === "string" ? record.data.reference : "",
      }));
      setYapeAlerts(previous => ({ scope, items: [...alerts, ...(previous?.scope === scope ? previous.items : [])].slice(0, 3) }));
    }
  }, [session?.user, state]);
  if (!session) return <main className="standalone-message"><img src={assets+"logo_facturalaya_461.png"} alt="FacturalaYa" width="230" height="47"/><p>{error || "Cargando tu negocio…"}</p>{error && <button className="btn" onClick={load}><RefreshCw size={16}/> Reintentar</button>}</main>;
  if (!session.user) return <AuthScreen needsSetup={session.needsSetup} onAuthenticated={authenticated}/>;
  const authorizedLinkedContext = canUseLinkedContext(session.user, linkedBranchId, linkedWarehouseId);
  if (!state || (authorizedLinkedContext && linkedContextLoaded !== linkedContextKey)) return <main className="standalone-message"><p>{error || (authorizedLinkedContext ? "Abriendo sucursal y almacén del registro…" : "Cargando datos…")}</p>{error && <button className="btn" onClick={load}>Reintentar</button>}</main>;
  const activeWarehouses = state.warehouses.filter(warehouse => warehouse.branchId === state.activeBranchId);
  let content: ReactNode;
  const props = { state, onAction };
  if (!canAccess(session.user, routeAccess(route))) content = <section className="panel business-section"><h1>Acceso restringido</h1><p className="muted">Tu cuenta no tiene permiso para abrir este módulo. Pide acceso a un administrador.</p></section>;
  else if (moduleInfo?.key === "workshop-appointments" && !workshopAppointmentsEnabled(state.records, state.activeBranchId)) content = <section className="panel business-section"><h1>Citas desactivadas</h1><p className="muted">Activa «Citas en el taller» en la configuración de esta sucursal.</p><Link className="btn" href="/sys/tallerconfig">Abrir configuración del taller</Link></section>;
  else if (route === "inventarioproducto/index" || route === "producto/listaproductos") content = <InventoryPage key={`${route}:${routeQuery.productId || ""}:${state.activeBranchId}:${state.activeWarehouseId}`} {...props} initialProductId={routeQuery.productId} legacyMode={route === "producto/listaproductos"} showSalesLinks={canAccess(session.user, "sales")}/>;
  else if (route === "client") content = <ClientsPage key={`${route}:${JSON.stringify(routeQuery)}`} {...props} initialClientId={routeQuery.clientId} showCustomFieldsInitially={routeQuery.campos === "1"}/>;
  else if (route === "category") content = <CategoriesPage {...props}/>;
  else if (route === "inventarioproducto/auditoria") content = <InventoryHistoryPage key={`${route}:${state.activeBranchId}:${state.activeWarehouseId}`} {...props} isAdmin={session.user.role === "admin"}/>;
  else if (route.includes("kardex")) content = <KardexPage {...props}/>;
  else if (route === "reportedocumentos") content = <DocumentsPage key={`${route}:${JSON.stringify(routeQuery)}`} {...props} initialSaleId={routeQuery.saleId} canEditClients={canPerformAction(session.user, { type: "saveClient" })} canRefundSales={canPerformAction(session.user, { type: "recordSaleRefund" })}/>;
  else if (route === "cuentasporcobrar") content = <ReceivablesPage {...props} isAdmin={session.user.role === "admin"} canViewCash={canAccess(session.user, "cash")} operationalAccess={{
    bookings: canAccess(session.user, "hotel"),
    workshop: canAccess(session.user, "workshop"),
    bookingPayments: canPerformAction(session.user, { type: "module", module: "bookings", operation: "collectBookingPayment" }),
    workshopPayments: canPerformAction(session.user, { type: "module", module: "workshop", operation: "collectWorkshopPayment" }),
  }}/>;
  else if (moduleInfo && ["credit-notes", "debit-notes"].includes(moduleInfo.key)) content = <ModuleWorkspace module={moduleInfo} {...props}/>;
  else if (route.startsWith("documentoelectronico")) content = <SalePage key={`${route}:${JSON.stringify(routeQuery)}`} {...props} documentType={route.split("/")[2] as DocumentType} initialQuoteId={routeQuery.cotizacion}/>;
  else if (route === "systempos") content = <SalePage {...props} documentType="77" pos/>;
  else if (route === "configuracion") content = <SettingsPage {...props}/>;
  else if (route === "reportes" || route === "panelminegocio/index") content = <Reports state={state} canCreateSales={canPerformAction(session.user, { type: "createSale" })}/>;
  else {
    if (!moduleInfo) content = <Dashboard state={state} isAdmin={session.user.role === "admin"} canViewGuides={session.user.role === "admin" || session.user.permissions.includes("guides")}/>;
    else if (moduleInfo.key === "company") content = <SettingsPage {...props}/>;
    else if (moduleInfo.key === "users") content = <UserManagementPage currentUser={session.user} branches={state.branches} warehouses={state.warehouses}/>;
    else if (moduleInfo.key === "catalog") content = <CatalogWeb {...props}/>;
    else if (["restaurant", "restaurant-settings", "menu", "orders", "tables", "restaurant-personalization", "bookings", "rooms", "room-plan", "equipment", "workshop", "guides", "daily-sales-plan"].includes(moduleInfo.key)) content = <SpecializedPage key={`${route}:${JSON.stringify(routeQuery)}`} moduleKey={moduleInfo.key} currentUser={session.user} transportistaMode={["guiatransportista", "guiatransportistapremiun"].includes(route)} initialTableId={initialTableId} routeQuery={routeQuery} {...props}/>;
    else if (moduleInfo.key === "banks") content = <BankAccountsPage {...props}/>;
    else if (moduleInfo.key === "payment-terms") content = <PaymentMethodsPage key={`${route}:${routeQuery.methodId || ""}`} {...props} isAdmin={session.user.role === "admin"} auditMode={route.endsWith("/auditoria")} initialMethodId={routeQuery.methodId}/>;
    else if (moduleInfo.key === "print-settings") content = <PrintSettingsPage key={state.activeBranchId} {...props}/>;
    else if (["purchases", "payables", "cash", "exchange"].includes(moduleInfo.key)) content = <BusinessPage key={`${route}:${JSON.stringify(routeQuery)}`} moduleKey={moduleInfo.key} routeQuery={routeQuery} currentUser={session.user} isAdmin={session.user.role === "admin"} canViewReports={session.user.role === "admin" || session.user.permissions.includes("reports")} {...props}/>;
    else content = <ModuleWorkspace key={`${moduleInfo.key}:${routeQuery.appointmentId || ""}`} module={moduleInfo} routeQuery={routeQuery} isAdmin={session.user.role === "admin"} canConvertProspects={canPerformAction(session.user, { type: "module", module: "crm", operation: "convertProspect" })} canCreateLocalSummary={canPerformAction(session.user, { type: "module", module: "summaries", operation: "createLocalSummary" })} canViewSales={session.user.role === "admin" || session.user.permissions.includes("sales")} canViewPurchases={session.user.role === "admin" || session.user.permissions.includes("purchases")} canViewGuides={session.user.role === "admin" || session.user.permissions.includes("guides")} canEditProducts={canPerformAction(session.user, { type: "module", module: "inventory", operation: "saveProduct" })} {...props}/>;
  }
  const access = routeAccess(route);
  if (session.user.role === "collaborator" && access !== "admin" && access !== "public" && (session.user.readOnlyPermissions || []).includes(access)) {
    content = <><section className="panel business-section"><strong>Acceso de solo lectura</strong><p className="muted">Puedes consultar este módulo. El servidor rechazará cualquier cambio.</p></section>{content}</>;
  }
  const standalone = !!moduleInfo && standaloneModuleKeys.has(moduleInfo.key) && canAccess(session.user, routeAccess(route));
  if (standalone) {
    const activeBranchName = state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal";
    return <div className="standalone-operational">
      <header className="standalone-topbar">
        <Link href="/sys/dashboard" className="standalone-brand" aria-label="Volver al sistema"><img src={assets + "logo_facturalaya_461.png"} alt="FacturalaYa" width="190" height="39"/></Link>
        <div className="standalone-branch">
          <span>Sucursal activa</span>
          {session.user.role === "admin" && state.branches.length > 1 ? <select aria-label="Sucursal activa" value={branchId} onChange={event => { void changeBranch(event.target.value).catch(e => setError((e as Error).message)); }}>{state.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select> : <strong>{activeBranchName}</strong>}
          {activeWarehouses.length > 1 && <select aria-label="Almacén activo" value={state.activeWarehouseId} onChange={event => { void changeWarehouse(event.target.value).catch(e => setError((e as Error).message)); }}>{activeWarehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select>}
        </div>
        <span className="standalone-environment">LOCAL · SIN ENVÍO A SUNAT</span>
      </header>
      <main className="standalone-main" key={route}>
        {error && <div className="error" role="alert">{error}<button onClick={() => setError("")} aria-label="Cerrar error"><X size={16}/></button></div>}
        {content}
      </main>
      {busy > 0 && <div className="saving-indicator" role="status">Guardando cambios…</div>}
    </div>;
  }
  const lowStock = state.products.filter(p => p.active && p.stock <= p.minStock);
  return <div className={`app-shell ${menu ? "sidebar-open" : ""}`}>
    <header className="topbar"><Link href="/sys/dashboard" className="brand"><img src={assets+"logo_facturalaya_461.png"} alt="FacturalaYa" width="218" height="45"/></Link><button className="topbar-icon" onClick={() => setMenu(!menu)} aria-label="Abrir o cerrar menú" aria-expanded={menu}><Menu size={21}/></button><span className="environment">ENTORNO LOCAL · SIN SUNAT</span><div className="topbar-right">{session.user.role === "admin" && state.branches.length > 1 && <label className="branch-switcher"><span>Sucursal</span><select aria-label="Sucursal activa" value={branchId} onChange={event => { void changeBranch(event.target.value).catch(e => setError((e as Error).message)); }}><option value="main">Sucursal principal</option>{state.branches.filter(branch => branch.id !== "main").map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}{activeWarehouses.length > 1 && <label className="branch-switcher"><span>Almacén</span><select aria-label="Almacén activo" value={state.activeWarehouseId} onChange={event => { void changeWarehouse(event.target.value).catch(e => setError((e as Error).message)); }}>{activeWarehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label>}{canAccess(session.user,"inventory") && <button className="topbar-icon notification-button" onClick={() => setNotifications(!notifications)} aria-label="Notificaciones de inventario"><Bell size={19}/>{lowStock.length > 0 && <i/>}</button>}<img src={assets+"man_default.svg"} width="30" height="30" alt=""/><Link href="/sys/configuracion">{session.user.name.split(" ")[0]} <ChevronDown size={12}/></Link></div></header>
    {menu && <button className="sidebar-scrim" onClick={() => setMenu(false)} aria-label="Cerrar menú"/>}
    <Sidebar route={route} user={session.user} state={state} businessDocument={state.settings.document} branchName={state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal"} onNavigate={() => setMenu(false)} onLogout={logout}/>
    <main className="app-main" key={route}>{error && <div className="error" role="alert">{error}<button onClick={() => setError("")} aria-label="Cerrar error"><X size={16}/></button></div>}{content}<footer className="app-footer">{state.settings.name} · Gestión local <span>Documentos sin envío a SUNAT</span></footer></main>
    {busy > 0 && <div className="saving-indicator" role="status">Guardando cambios…</div>}
    {notifications && <div className="notification-panel panel"><div className="notification-heading"><strong>Alertas de inventario</strong><button className="icon-button" onClick={() => setNotifications(false)} aria-label="Cerrar notificaciones"><X size={18}/></button></div>{lowStock.length ? lowStock.slice(0,6).map(p => <Link onClick={() => setNotifications(false)} href="/sys/inventarioproducto/index" key={p.id}><Package size={17}/><div><strong>{p.name}</strong><small>{p.stock} {p.unit} · mínimo {p.minStock}</small></div></Link>) : <p className="muted">Todo al día. No hay productos con stock bajo.</p>}</div>}
{(yapeAlerts?.scope === yapeAlertScope ? yapeAlerts.items : []).length > 0 && <aside className="yape-alert-stack" aria-label="Avisos de Yape y Plin" aria-live="polite">{(yapeAlerts?.scope === yapeAlertScope ? yapeAlerts.items : []).map(alert => <div className="yape-alert panel" key={alert.id}><Link href="/sys/avisospago/hoy" onClick={() => setYapeAlerts(current => current ? { ...current, items: current.items.filter(item => item.id !== alert.id) } : current)}><strong>Ingreso Yape / Plin registrado</strong><span>{new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" }).format(alert.amount)}</span><small>{alert.date}{alert.reference ? " · " + alert.reference : ""}</small></Link><button className="icon-button" type="button" onClick={() => setYapeAlerts(current => current ? { ...current, items: current.items.filter(item => item.id !== alert.id) } : current)} aria-label="Cerrar aviso de Yape o Plin"><X size={17}/></button></div>)}</aside>}
  </div>;
}
function Sidebar({ route, user, state, businessDocument, branchName, onNavigate, onLogout }: { route:string;user:SessionUser;state:AppState;businessDocument:string;branchName:string;onNavigate:()=>void;onLogout:()=>void }) {
  const activeModule = findModule(route);
  const [groups, setGroups] = useState<Record<string,boolean>>({ documentos: route.startsWith("documentoelectronico") || route==="reportedocumentos", inventario: route.includes("inventario") || route==="category" || route.includes("kardex"), clientes: route==="client", ...(activeModule ? { [activeModule.group]: true } : {}) });
  const toggle = (name:string) => setGroups(v=>({...v,[name]:!v[name]}));
  const item = (path:string,label:string,icon:ReactNode,extra?:ReactNode) => canAccess(user,routeAccess(path)) ? <Link key={path} href={`/sys/${path}`} onClick={onNavigate} className={`nav-item ${route===path ? "active" : ""}`}><span className="nav-icon">{icon}</span><span>{label}</span>{extra}</Link> : null;
  const visibleModules = MODULES.filter(module => canAccess(user, routeAccess(module.route)) && (module.key !== "workshop-appointments" || workshopAppointmentsEnabled(state.records, state.activeBranchId)));
  const moduleGroups = [...new Set(visibleModules.map(module => module.group))];
  return <aside className="sidebar"><div className="profile-card"><img src={assets+"man_default.svg"} alt="Avatar de usuario" width="108" height="108"/><strong>{user.name}</strong><span>{user.role === "admin" ? businessDocument || branchName : branchName}</span><small><ShieldCheck size={12}/> {user.role === "admin" ? "ADMINISTRADOR" : "COLABORADOR"}</small></div><nav aria-label="Navegación principal"><h2 className="nav-section">PRINCIPAL</h2>{item("dashboard","Inicio",<Home size={17}/>)}{item("panelminegocio/index","Panel de mi Negocio",<ChartNoAxesCombined size={17}/>)}{item("configuracion","Administración",<Settings size={17}/>)}
    {canAccess(user,"sales") && <><button className={`nav-item ${route.includes("documento") ? "parent-active" : ""}`} onClick={()=>toggle("documentos")} aria-expanded={!!groups.documentos}><FileText size={17}/><span>Comprobantes de pago</span><ChevronDown size={13}/></button>{groups.documentos && <div className="nav-subitems">{item("reportedocumentos","Ver Facturas, Boletas, Notas",<FileText size={14}/>)}{([['01','Emitir Factura'],['03','Emitir Boleta'],['77','Emitir Nota de Venta'],['88','Emitir Cotización']] as const).map(([type,label])=><div key={type}>{item(`documentoelectronico/index/${type}/nuevo`,label,<span>＋</span>)}</div>)}</div>}</>}
    {canAccess(user,"sales") && <><h2 className="nav-section">MÓDULOS PARA TU NEGOCIO<small>Herramientas para tu operación diaria</small></h2>{item("systempos","Punto de Venta",<ShoppingCart size={17}/>,<small className="new-tag">NUEVO</small>)}<h2 className="nav-section">TU OPERACIÓN</h2>{item("cuentasporcobrar","Cuentas por Cobrar",<Wallet size={17}/>)}</>}
    {canAccess(user,"clients") && <><button className="nav-item" onClick={()=>toggle("clientes")} aria-expanded={!!groups.clientes}><Users size={17}/><span>Clientes</span><ChevronDown size={13}/></button>{groups.clientes && <div className="nav-subitems">{item("client","Gestión de Clientes",<Users size={15}/>)}</div>}</>}
    {canAccess(user,"inventory") && <><button className="nav-item" onClick={()=>toggle("inventario")} aria-expanded={!!groups.inventario}><Package size={17}/><span>Inventario</span><ChevronDown size={13}/></button>{groups.inventario && <div className="nav-subitems">{item("reportekardex/kardexdeproducto","Kardex Valorizado",<ChartNoAxesCombined size={15}/>)}{item("category","Gestionar Categorías",<Layers size={15}/>)}{item("inventarioproducto/index","Gestión Productos/Servicios",<Package size={15}/>)}</div>}</>}
    {canAccess(user,"reports") && <><h2 className="nav-section">REPORTES Y LIBROS</h2>{item("reportes","Reportes",<ChartNoAxesCombined size={17}/>)}</>}
    <h2 className="nav-section">MÓDULOS DEL SISTEMA</h2>{moduleGroups.map(group=><div key={group}><button className={`nav-item ${activeModule?.group===group ? "parent-active" : ""}`} onClick={()=>toggle(group)} aria-expanded={!!groups[group]}><Layers size={17}/><span>{group}</span><ChevronDown size={13}/></button>{groups[group]&&<div className="nav-subitems">{visibleModules.filter(module=>module.group===group).map(module=>item(module.route,module.navTitle || module.title,<FileText size={14}/>))}</div>}</div>)}
    <button className="nav-item logout" onClick={onLogout}><LogOut size={17}/><span>Cerrar Sesión</span></button></nav></aside>;
}
function AuthScreen({ needsSetup, onAuthenticated }: { needsSetup:boolean;onAuthenticated:(session:SessionInfo)=>Promise<void> }) {
  const [show, setShow] = useState(false), [busy,setBusy] = useState(false), [error,setError] = useState("");
  async function submit(e:FormEvent<HTMLFormElement>) { e.preventDefault(); const data = new FormData(e.currentTarget); setBusy(true);setError("");try { const session=await request<SessionInfo>(needsSetup?"/api/setup":"/api/login",{name:data.get("name"),email:data.get("email"),password:data.get("password")});await onAuthenticated(session);}catch(e){setError((e as Error).message);}finally{setBusy(false);} }
  return <main className="login-screen"><div className="login-decoration"/><div className="login-layout"><section className="login-intro" aria-labelledby="login-intro-title"><span className="login-eyebrow"><ShieldCheck size={15}/> ACCESO SEGURO · INSTALACIÓN LOCAL</span><h1 id="login-intro-title">Gestiona tu negocio desde una sola instalación</h1><p className="login-intro-copy">Ventas, compras e inventario conectados a los registros de este negocio.</p><ul className="login-feature-list"><li><span><Users size={19}/></span><div><strong>Multi sucursal y multi usuario</strong><small>Permisos locales para cada colaborador.</small></div></li><li><span><FileText size={19}/></span><div><strong>Módulo de ventas</strong><small>Documentos locales, cotizaciones, guías y notas.</small></div></li><li><span><Package size={19}/></span><div><strong>Compras e inventario</strong><small>Proveedores, stock, almacenes y kardex conectados.</small></div></li><li><span><ArrowDownToLine size={19}/></span><div><strong>Datos bajo tu control</strong><small>SQLite local y respaldo desde Administración.</small></div></li></ul><p className="login-local-caption">Esta copia usa una cuenta local independiente. No inicia sesión ni envía documentos a la cuenta web de FacturalaYa.</p></section><section className="login-card"><img className="login-logo" src={assets+"logo_facturalaya_461.png"} alt="FacturalaYa" width="270" height="56"/><span className="local-label">GESTIÓN LOCAL</span><h2>{needsSetup ? "Configura tu negocio" : "Bienvenido a Facturalaya Local"}</h2><p>{needsSetup ? "Crea tu administrador para empezar." : "Introduce tus credenciales para continuar"}</p><form onSubmit={submit}>{needsSetup && <label className="field">NOMBRE<input autoComplete="name" name="name" placeholder="Nombre del administrador" required maxLength={80}/></label>}<label className="field">CORREO ELECTRÓNICO<input name="email" type="email" autoComplete="username" placeholder="tu@correo.com" required/></label><label className="field">CONTRASEÑA<div className="password-field"><input name="password" type={show?"text":"password"} autoComplete={needsSetup?"new-password":"current-password"} placeholder={needsSetup?"Mínimo 8 caracteres":"Tu contraseña"} minLength={8} required/><button type="button" onClick={()=>setShow(!show)} aria-label={show?"Ocultar contraseña":"Mostrar contraseña"}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>{error&&<p className="error" role="alert">{error}</p>}<button className="btn primary login-submit" disabled={busy}>{busy?"Ingresando…":needsSetup?"Crear administrador local":"Ingresar al Sistema"}<ArrowRight size={17}/></button></form><p className="login-note"><ShieldCheck size={16}/> Cuenta propia de esta instalación. No reutilices tu contraseña web.</p>{!needsSetup && <details className="login-reset-help"><summary>¿Olvidaste la contraseña local?</summary><p>Detén el servidor y ejecuta este comando en la carpeta del proyecto. Conserva los datos del negocio.</p><code>npm run admin:reset-password</code></details>}</section></div></main>;
}
type RestorePreview = { exportedAt: string; counts: Record<string, number> };

function SettingsPage({ state, onAction }: { state: AppState; onAction: DispatchAction }) {
  const [busy, setBusy] = useState(false), [status, setStatus] = useState(""), [error, setError] = useState("");
  const [backupBusy, setBackupBusy] = useState(false), [backupStatus, setBackupStatus] = useState(""), [backupError, setBackupError] = useState("");
  const [restoreFile, setRestoreFile] = useState<File | null>(null), [restorePreview, setRestorePreview] = useState<RestorePreview | null>(null);
  const [restoreConfirmation, setRestoreConfirmation] = useState(""), [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreStatus, setRestoreStatus] = useState(""), [restoreError, setRestoreError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError(""); setStatus("");
    try {
      await onAction({ type: "saveSettings", settings: {
        name: String(form.get("name")), document: String(form.get("document")), address: String(form.get("address")),
        phone: String(form.get("phone")), currency: "PEN", taxRate: Number(form.get("taxRate")),
        cashShiftEnabled: form.get("cashShiftEnabled") === "on", amazonTaxGlosa: form.get("amazonTaxGlosa") === "on",
      } });
      setStatus("Configuración guardada.");
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }

  async function exportData() {
    setBackupBusy(true); setBackupError(""); setBackupStatus("");
    try {
      const response = await fetch("/api/export", { cache: "no-store" });
      const blob = await response.blob();
      if (!response.ok) {
        let message = "No se pudo crear el respaldo.";
        try { const result: unknown = JSON.parse(await blob.text()); if (typeof result === "object" && result !== null && "error" in result) message = String(result.error); } catch { /* Invalid error response. */ }
        throw new Error(message);
      }
      const url = URL.createObjectURL(blob), anchor = document.createElement("a");
      anchor.href = url; anchor.download = `facturalaya-respaldo-${new Date().toISOString().slice(0, 10)}.json`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000); setBackupStatus("Respaldo completo descargado.");
    } catch (cause) { setBackupError(cause instanceof Error ? cause.message : "No se pudo descargar el respaldo."); }
    finally { setBackupBusy(false); }
  }

  async function sendRestore(mode: "preview" | "restore", file = restoreFile) {
    if (!file) { setRestoreError("Selecciona un archivo JSON de respaldo."); return; }
    setRestoreBusy(true); setRestoreError(""); setRestoreStatus("");
    try {
      const form = new FormData(); form.set("file", file); form.set("mode", mode);
      if (mode === "restore") form.set("confirmation", restoreConfirmation);
      const response = await fetch("/api/restore", { method: "POST", body: form, cache: "no-store" });
      const result = await response.json() as { error?: unknown; summary?: RestorePreview; recoveryFile?: unknown };
      if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "No se pudo procesar el respaldo.");
      if (mode === "preview") {
        if (!result.summary || typeof result.summary.exportedAt !== "string" || !Number.isFinite(Date.parse(result.summary.exportedAt)) || typeof result.summary.counts !== "object" || result.summary.counts === null || !Object.values(result.summary.counts).every(count => Number.isSafeInteger(count) && count >= 0)) throw new Error("La vista previa del respaldo no es válida.");
        setRestorePreview(result.summary); setRestoreConfirmation("");
      } else {
        const fileName = typeof result.recoveryFile === "string" ? result.recoveryFile : "respaldo-anterior.json";
        setRestoreStatus(`Restauración completada. Copia previa privada guardada junto a la base de datos, en restore-backups/${fileName}.`);
        setRestoreFile(null); setRestorePreview(null); setRestoreConfirmation("");
        window.setTimeout(() => window.location.reload(), 1200);
      }
    } catch (cause) { setRestoreError(cause instanceof Error ? cause.message : "No se pudo procesar el respaldo."); }
    finally { setRestoreBusy(false); }
  }

  const restoreCountLabels: Record<string, string> = {
    products: "Productos", categories: "Categorías", clients: "Clientes", sales: "Ventas",
    movements: "Movimientos de inventario", moduleRecords: "Registros de módulos", attachments: "Archivos adjuntos",
  };
  return <section className="settings-page">
    <div className="page-heading"><div><h1>Administración del negocio</h1><p className="muted">Datos que aparecerán en tus documentos locales</p></div></div>
    <form className="panel settings-form" onSubmit={submit}>
      <h2>Mi empresa</h2><div className="form-grid">
        <label className="field">Nombre comercial<input name="name" defaultValue={state.settings.name} required/></label>
        <label className="field">RUC / documento<input name="document" defaultValue={state.settings.document} maxLength={20}/></label>
        <label className="field">Dirección<input name="address" defaultValue={state.settings.address}/></label>
        <label className="field">Teléfono<input name="phone" defaultValue={state.settings.phone}/></label>
        <label className="field">Moneda<select disabled defaultValue="PEN"><option value="PEN">Soles (S/)</option></select></label>
        <label className="field">Tasa de IGV (%)<input name="taxRate" type="number" min="0" max="100" step="0.01" defaultValue={state.settings.taxRate} required/></label>
      </div>
      <label className="settings-checkbox"><input name="amazonTaxGlosa" type="checkbox" defaultChecked={state.settings.amazonTaxGlosa === true}/> Imprimir glosa de Amazonía (Ley 27037)</label>
      <label className="settings-checkbox"><input name="cashShiftEnabled" type="checkbox" defaultChecked={state.settings.cashShiftEnabled === true}/> Apertura y cierre de caja por turno</label>
      <p className="muted">Control global por sucursal y usuario. Al activarlo, los cobros en efectivo PEN exigen turno abierto.</p>
      {error && <p className="error" role="alert">{error}</p>}{status && <p className="success-message" role="status">{status}</p>}
      <button className="btn primary" disabled={busy}>{busy ? "Guardando…" : "Guardar configuración"}</button>
    </form>
    <div className="panel settings-form">
      <h2>Respaldo completo</h2>
      <p className="muted">Incluye productos, sucursales y almacenes, lotes, kardex, ventas y sus asignaciones de lotes, clientes, compras, catálogos, auditoría, contadores y adjuntos. Excluye hashes de contraseñas, sesiones activas e intentos de inicio. El respaldo JSON admite hasta 25 MB; para bases mayores, usa la copia completa de la carpeta de datos descrita en COMO-LEVANTAR.md.</p>
      {backupError && <p className="error" role="alert">{backupError}</p>}{backupStatus && <p className="success-message" role="status">{backupStatus}</p>}
      <button type="button" className="btn" disabled={backupBusy} onClick={() => void exportData()}><ArrowDownToLine size={16}/>{backupBusy ? "Preparando respaldo…" : "Descargar respaldo JSON"}</button>
      <hr/>
      <h3>Restaurar respaldo JSON</h3>
      <p className="muted">El archivo reemplazará datos operativos de esta instalación. Se conservarán tus cuentas y sesiones locales. Antes de restaurar, el servidor guardará una copia privada actual junto a la base de datos SQLite.</p>
      <label className="field">Archivo de respaldo · JSON, máximo 25 MB<input type="file" accept="application/json,.json" disabled={restoreBusy} onChange={event => { const file = event.currentTarget.files?.[0] || null; setRestoreFile(file); setRestorePreview(null); setRestoreConfirmation(""); setRestoreStatus(""); setRestoreError(""); if (file && file.size > MAX_JSON_BACKUP_BYTES) setRestoreError("El archivo supera el máximo local de 25 MB."); else if (file) void sendRestore("preview", file); }}/></label>
      {restorePreview && <div className="settings-restore-preview" aria-live="polite"><strong>Respaldo v2 · exportado {restorePreview.exportedAt}</strong><dl>{Object.entries(restorePreview.counts).map(([key, count]) => <div key={key}><dt>{restoreCountLabels[key] || key}</dt><dd>{count}</dd></div>)}</dl><p className="muted">Usuarios, permisos, sesiones y auditoría administrativa local se conservarán; los registros operativos actuales serán reemplazados.</p></div>}
      {restorePreview && <><label className="field">Escribe RESTAURAR para confirmar<input value={restoreConfirmation} onChange={event => setRestoreConfirmation(event.target.value)} autoComplete="off" disabled={restoreBusy}/></label><button type="button" className="btn danger" disabled={restoreBusy || restoreConfirmation !== "RESTAURAR"} onClick={() => void sendRestore("restore")}>{restoreBusy ? "Restaurando…" : "Reemplazar datos locales"}</button></>}
      {restoreError && <p className="error" role="alert">{restoreError}</p>}{restoreStatus && <p className="success-message" role="status">{restoreStatus}</p>}
    </div>
    <div className="panel settings-form"><h2>Comprobantes y conexiones</h2><div className="integration-row"><span>Registro local e impresión</span><span className="badge green">Disponible</span></div><div className="integration-row"><span>Emisión y validación SUNAT</span><span className="badge amber">Sin conectar</span></div><p className="muted">Las facturas y boletas de este entorno son registros locales; no tienen CDR ni validez de emisión electrónica.</p></div>
  </section>;
}
