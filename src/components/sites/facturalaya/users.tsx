"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { History, KeyRound, Plus, Search, ShieldCheck, UserRound, UserRoundCog } from "lucide-react";
import type { AccessArea, InventoryBranch, InventoryWarehouse, SessionUser } from "@/lib/domain";
import { ACCESS_AREAS, ACTION_PERMISSION_OPTIONS } from "@/lib/access-control";
import "./business.css";
import "./users.css";

type ManagedUser = SessionUser & { active: boolean; code: string; phone: string; createdAt: string; restaurantPinConfigured: boolean; workshopPinConfigured: boolean };
type UserAuditEvent = { id: number; actor: string; target: string; action: string; details: unknown; createdAt: string };
type UserDraft = ManagedUser | "new";

async function requestUsers(data?: unknown): Promise<ManagedUser[]> {
  const response = await fetch("/api/users", { method: data === undefined ? "GET" : "POST", headers: data === undefined ? undefined : { "Content-Type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data), cache: "no-store" });
  const result: unknown = await response.json();
  if (!response.ok) throw new Error(typeof result === "object" && result !== null && "error" in result ? String(result.error) : "No se pudo cargar la lista de usuarios.");
  return result as ManagedUser[];
}
async function requestHistory(): Promise<UserAuditEvent[]> {
  const response = await fetch("/api/users?view=history", { cache: "no-store" });
  const result: unknown = await response.json();
  if (!response.ok) throw new Error(typeof result === "object" && result !== null && "error" in result ? String(result.error) : "No se pudo cargar el historial.");
  return result as UserAuditEvent[];
}

export function UserManagementPage({ currentUser, branches, warehouses }: { currentUser: SessionUser; branches: InventoryBranch[]; warehouses: InventoryWarehouse[] }) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [draft, setDraft] = useState<UserDraft | null>(null);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const [status, setStatus] = useState("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [load, setLoad] = useState(0);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<UserAuditEvent[]>([]);
  const refresh = useCallback(async () => {
    try { setUsers(await requestUsers()); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo cargar usuarios."); }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => { void refresh(); }, 0); return () => window.clearTimeout(timer); }, [refresh, load]);
  useEffect(() => {
    const stream = new EventSource("/api/live");
    stream.addEventListener("change", () => setLoad(value => value + 1));
    return () => stream.close();
  }, []);

  const filtered = useMemo(() => users.filter(user => (status === "all" || (status === "active") === user.active) && (role === "all" || user.role === role) && `${user.name} ${user.email} ${user.code}`.toLowerCase().includes(query.toLowerCase())), [users, status, role, query]);
  const activeCount = users.filter(user => user.active).length;
  const adminCount = users.filter(user => user.active && user.role === "admin").length;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget), roleValue = String(values.get("role"));
    const permissions = values.getAll("permissions").filter((value): value is AccessArea => typeof value === "string") as AccessArea[];
    const readOnlyPermissions = ACCESS_AREAS.filter(area => permissions.includes(area.key) && values.get(`mode:${area.key}`) === "read").map(area => area.key);
    const blockedActions = values.getAll("blockedActions").filter((value): value is string => typeof value === "string");
    const warehouseIds = values.getAll("warehouseIds").filter((value): value is string => typeof value === "string");
    const first = String(values.get("firstName") || "").trim(), last = String(values.get("lastName") || "").trim();
    const data = { ...(draft !== "new" ? { id: draft?.id } : {}), code: String(values.get("code")), name: `${first} ${last}`.trim(), email: String(values.get("email")), phone: String(values.get("phone")), role: roleValue, permissions, readOnlyPermissions, blockedActions, branchId: String(values.get("branchId") || "main"), warehouseIds, password: String(values.get("password") || ""), restaurantPin: String(values.get("restaurantPin") || ""), removeRestaurantPin: values.get("removeRestaurantPin") === "on", workshopPin: String(values.get("workshopPin") || ""), removeWorkshopPin: values.get("removeWorkshopPin") === "on" };
    setBusy(true); setError(""); setNotice("");
    try { await requestUsers({ operation: "save", user: data }); setDraft(null); setNotice(draft === "new" ? "Usuario creado. Comparte la contraseña por un canal seguro." : "Usuario actualizado."); setLoad(value => value + 1); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar el usuario."); }
    finally { setBusy(false); }
  }

  async function toggleActive(user: ManagedUser) {
    setBusy(true); setError(""); setNotice("");
    try { await requestUsers({ operation: "setActive", user: { id: user.id, active: !user.active } }); setNotice(user.active ? "Acceso desactivado; sus sesiones fueron cerradas." : "Acceso reactivado."); setLoad(value => value + 1); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo cambiar el acceso."); }
    finally { setBusy(false); }
  }

  async function toggleHistory() {
    if (showHistory) { setShowHistory(false); return; }
    setBusy(true); setError("");
    try { setHistory(await requestHistory()); setShowHistory(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo cargar el historial."); }
    finally { setBusy(false); }
  }

  return <section className="business-screen">
    <div className="page-heading"><div><h1>Gestión de Usuarios</h1><p className="muted">Administra cuentas locales y el acceso por módulo.</p></div><div className="toolbar"><button className="btn" disabled={busy} onClick={() => void toggleHistory()}><History size={16}/>{showHistory ? "Ocultar historial" : "Historial"}</button><button className="btn primary" onClick={() => setDraft("new")}><Plus size={17}/> Nuevo usuario</button></div></div>
    <div className="business-stats"><div className="panel"><UserRound size={20}/><span>Total</span><strong>{users.length}</strong></div><div className="panel"><ShieldCheck size={20}/><span>Activos</span><strong>{activeCount}</strong></div><div className="panel"><UserRoundCog size={20}/><span>Administradores</span><strong>{adminCount}</strong></div><div className="panel"><KeyRound size={20}/><span>Colaboradores</span><strong>{users.filter(user => user.active && user.role === "collaborator").length}</strong></div></div>
    {error && <p className="error" role="alert">{error}</p>}{notice && <p className="success-message" role="status">{notice}</p>}
    <div className="panel business-filters"><label className="business-search"><Search size={17}/><input aria-label="Buscar usuarios" placeholder="Buscar por nombre, correo o código…" value={query} onChange={event => setQuery(event.target.value)}/></label><label className="field">Estado<select value={status} onChange={event => setStatus(event.target.value)}><option value="all">Todos</option><option value="active">Activos</option><option value="inactive">Inactivos</option></select></label><label className="field">Rol<select value={role} onChange={event => setRole(event.target.value)}><option value="all">Todos los roles</option><option value="admin">Administradores</option><option value="collaborator">Colaboradores</option></select></label></div>
    <div className="panel table-wrap"><table className="data-table business-table"><thead><tr><th>Usuario</th><th>Código</th><th>Rol</th><th>Módulos</th><th>Sucursal / almacenes</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{filtered.map(user => <tr key={user.id}><td><strong>{user.name}</strong><small className="cell-subtext">{user.email}{user.phone ? ` · ${user.phone}` : ""}{user.id === currentUser.id ? " · Tú" : ""}</small>{user.role === "collaborator" && user.permissions.includes("restaurant") && <small className="cell-subtext">PIN de tablet restaurante {user.restaurantPinConfigured ? "configurado" : "pendiente"}</small>}{user.role === "collaborator" && user.permissions.includes("workshop") && <small className="cell-subtext">PIN de tablet Taller {user.workshopPinConfigured ? "configurado" : "pendiente"}</small>}</td><td>{user.code || "—"}</td><td>{user.role === "admin" ? "Administrador" : "Colaborador"}</td><td>{user.role === "admin" ? "Todos" : <>{user.permissions.map(permission => `${ACCESS_AREAS.find(area => area.key === permission)?.label || permission}${(user.readOnlyPermissions || []).includes(permission) ? " (solo lectura)" : ""}`).join(", ")}{user.blockedActions?.length ? <small className="cell-subtext">{user.blockedActions.length} acciones limitadas</small> : null}</>}</td><td>{user.role === "admin" ? "Todas" : <>{branches.find(branch => branch.id === user.branchId)?.name || "Sucursal principal"}<small className="cell-subtext">{(user.warehouseIds || []).map(id => warehouses.find(warehouse => warehouse.id === id)?.name).filter(Boolean).join(", ") || "Sin almacén"}</small></>}</td><td><span className={`badge ${user.active ? "green" : "red"}`}>{user.active ? "Activo" : "Inactivo"}</span></td><td><div className="business-row-actions"><button className="btn" disabled={busy || user.id === currentUser.id} onClick={() => setDraft(user)}>Editar</button>{user.id !== currentUser.id && <button className="btn" disabled={busy} onClick={() => void toggleActive(user)}>{user.active ? "Desactivar" : "Activar"}</button>}</div></td></tr>)}{!filtered.length && <tr><td colSpan={7} className="empty-cell">No hay usuarios con estos filtros.</td></tr>}</tbody></table></div>
    {showHistory && <div className="panel table-wrap"><h2>Historial de cambios de acceso</h2><table className="data-table"><thead><tr><th>Fecha</th><th>Administrador</th><th>Usuario</th><th>Acción</th></tr></thead><tbody>{history.map(event => <tr key={event.id}><td>{event.createdAt ? new Intl.DateTimeFormat("es-PE", { dateStyle: "short", timeStyle: "short" }).format(new Date(event.createdAt)) : "—"}</td><td>{event.actor}</td><td>{event.target}</td><td>{event.action}</td></tr>)}{!history.length && <tr><td colSpan={4} className="empty-cell">Aún no hay cambios registrados.</td></tr>}</tbody></table></div>}
    {draft && <UserForm key={draft === "new" ? "new" : draft.id} draft={draft} busy={busy} error={error} currentUser={currentUser} branches={branches} warehouses={warehouses} onCancel={() => { setDraft(null); setError(""); }} onSave={save}/>}
    <p className="business-footnote">Las contraseñas se guardan como hash. Colaboradores operan en su sucursal y almacenes asignados; cada módulo puede quedar en edición o solo lectura y se pueden bloquear acciones. Desactivar cuenta revoca sesiones.</p>
  </section>;
}

function UserForm({ draft, busy, error, currentUser, branches, warehouses, onCancel, onSave }: { draft: UserDraft; busy: boolean; error: string; currentUser: SessionUser; branches: InventoryBranch[]; warehouses: InventoryWarehouse[]; onCancel: () => void; onSave: (event: FormEvent<HTMLFormElement>) => void }) {
  const existing = draft !== "new" ? draft : undefined;
  const [role, setRole] = useState<SessionUser["role"]>(existing?.role || "collaborator");
  const [permissions, setPermissions] = useState<AccessArea[]>(existing?.permissions || ["sales"]);
  const [readOnlyPermissions, setReadOnlyPermissions] = useState<AccessArea[]>(existing?.readOnlyPermissions || []);
  const [blockedActions, setBlockedActions] = useState<string[]>(existing?.blockedActions || []);
  const [branchId, setBranchId] = useState(existing?.branchId || "main");
  const [warehouseIds, setWarehouseIds] = useState<string[]>(existing?.warehouseIds || warehouses.filter(warehouse => warehouse.branchId === (existing?.branchId || "main") && warehouse.isDefault).map(warehouse => warehouse.id));
  const availableWarehouses = warehouses.filter(warehouse => warehouse.branchId === branchId);
  const visibleActionGroups = ACCESS_AREAS.map(area => [area.key, ACTION_PERMISSION_OPTIONS[area.key]] as const).filter(([area, actions]) => permissions.includes(area) && actions.length > 0);
  const names = (existing?.name || "").split(" ");
  const firstName = names.shift() || "";
  const lastName = names.join(" ");
  const self = existing?.id === currentUser.id;
  return <form className="panel business-section" onSubmit={onSave}>
    <div className="business-section-heading"><h2>{existing ? "Editar usuario" : "Nuevo usuario"}</h2><span className="muted">Cuenta local</span></div>
    <div className="form-grid"><label className="field">Código de usuario<input name="code" maxLength={40} defaultValue={existing?.code || ""}/></label><label className="field">Nombre<input name="firstName" required maxLength={75} defaultValue={firstName}/></label><label className="field">Apellido<input name="lastName" maxLength={75} defaultValue={lastName}/></label><label className="field">Correo electrónico<input name="email" type="email" required maxLength={250} defaultValue={existing?.email || ""}/></label><label className="field">Celular / teléfono<input name="phone" maxLength={30} defaultValue={existing?.phone || ""}/></label><label className="field">Contraseña{self ? <input disabled value="Tu sesión actual"/> : <input name="password" type="password" minLength={8} required={!existing} autoComplete="new-password" placeholder={existing ? "Dejar vacío para conservarla" : "Mínimo 8 caracteres"}/>}</label><label className="field">Rol<select name="role" value={role} disabled={self} onChange={event => setRole(event.target.value as SessionUser["role"])}><option value="admin">Administrador</option><option value="collaborator">Colaborador</option></select></label>{role === "collaborator" && <label className="field">Sucursal asignada<select name="branchId" value={branchId} onChange={event => { const next = event.target.value; setBranchId(next); const defaults = warehouses.filter(warehouse => warehouse.branchId === next && warehouse.isDefault); setWarehouseIds(defaults.map(warehouse => warehouse.id)); }}>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}</div>
    {role === "collaborator" && permissions.includes("restaurant") && !readOnlyPermissions.includes("restaurant") && <div className="form-grid"><label className="field">PIN para tablet compartida<input name="restaurantPin" type="password" inputMode="numeric" pattern="[0-9]{4,8}" minLength={4} maxLength={8} autoComplete="new-password" placeholder={existing?.restaurantPinConfigured ? "Dejar vacío para conservar" : "4 a 8 dígitos"}/><small>Se guarda como hash y se pide al abrir mesa, enviar/anular o devolver un pedido a espera.</small></label>{existing?.restaurantPinConfigured && <label className="user-permission-item"><input type="checkbox" name="removeRestaurantPin"/> Quitar PIN configurado</label>}</div>}
    {role === "collaborator" && permissions.includes("workshop") && !readOnlyPermissions.includes("workshop") && (existing ? <div className="form-grid"><label className="field">PIN para tablet compartida de Taller<input name="workshopPin" type="password" inputMode="numeric" pattern="[0-9]{4,6}" minLength={4} maxLength={6} autoComplete="new-password" placeholder={existing.workshopPinConfigured ? "Dejar vacío para conservar" : "4 a 6 dígitos"}/><small>Se guarda como hash. Primero asigna al colaborador como técnico en Configuración del Taller.</small></label>{existing.workshopPinConfigured && <label className="user-permission-item"><input type="checkbox" name="removeWorkshopPin"/> Quitar PIN de Taller</label>}</div> : <p className="muted">Crea primero el colaborador y asígnalo como técnico en Configuración del Taller; luego define su PIN de Taller desde aquí.</p>)}
    {role === "collaborator" && <fieldset className="user-permissions"><legend>Almacenes permitidos *</legend><div className="user-permission-grid">{availableWarehouses.map(warehouse => <label className="user-permission-item" key={warehouse.id}><span><input type="checkbox" name="warehouseIds" value={warehouse.id} checked={warehouseIds.includes(warehouse.id)} onChange={event => setWarehouseIds(current => event.target.checked ? [...new Set([...current, warehouse.id])] : current.filter(id => id !== warehouse.id))}/>{warehouse.name}{warehouse.isDefault ? " · principal" : ""}</span></label>)}{!availableWarehouses.length && <p className="muted">No hay almacenes activos en esta sucursal.</p>}</div></fieldset>}
    {role === "collaborator" && <><fieldset className="user-permissions"><legend>Módulos permitidos *</legend><div className="user-permission-grid">{ACCESS_AREAS.map(area => <div className="user-permission-item" key={area.key}><label><input type="checkbox" name="permissions" value={area.key} checked={permissions.includes(area.key)} onChange={event => setPermissions(current => event.target.checked ? [...current, area.key] : current.filter(item => item !== area.key))}/>{area.label}</label>{permissions.includes(area.key) && <select aria-label={`Acceso ${area.label}`} name={`mode:${area.key}`} value={readOnlyPermissions.includes(area.key) ? "read" : "write"} onChange={event => setReadOnlyPermissions(current => event.target.value === "read" ? [...new Set([...current, area.key])] : current.filter(item => item !== area.key))}><option value="write">Edición</option><option value="read">Solo lectura</option></select>}</div>)}</div></fieldset>{visibleActionGroups.length > 0 && <fieldset className="user-action-permissions"><legend>Limitar acciones (opcional)</legend><p>Marca las operaciones que este colaborador no podrá ejecutar. El resto sigue el permiso de cada módulo.</p>{visibleActionGroups.map(([area, actions]) => <details key={area}><summary>{ACCESS_AREAS.find(item => item.key === area)?.label} · {actions.filter(action => blockedActions.includes(action.key)).length} limitadas</summary><div className="user-action-grid">{actions.map(action => <label key={action.key}><input type="checkbox" name="blockedActions" value={action.key} checked={blockedActions.includes(action.key)} onChange={event => setBlockedActions(current => event.target.checked ? [...new Set([...current, action.key])] : current.filter(item => item !== action.key))}/>{action.label}</label>)}</div></details>)}</fieldset>}</>}
    {error && <p className="error" role="alert">{error}</p>}<footer className="business-modal-footer"><button type="button" className="btn" disabled={busy} onClick={onCancel}>Cancelar</button><button type="submit" className="btn primary" disabled={busy}>{busy ? "Guardando…" : existing ? "Guardar cambios" : "Crear usuario"}</button></footer>
  </form>;
}
