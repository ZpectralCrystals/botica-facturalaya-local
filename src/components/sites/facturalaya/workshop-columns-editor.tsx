"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Save, Trash2, UserRoundCog } from "lucide-react";
import Link from "next/link";
import type { AppState, DispatchAction, JsonValue } from "@/lib/domain";
import { defaultWorkshopColumns, workshopColorPalette, workshopStatusOptions, type WorkshopColumn, type WorkshopSystemStatus } from "@/lib/workshop-columns";

const defaultEquipmentTypes = "Vehículo\nCelular\nComputadora\nElectrodoméstico\nOtro";
const getColumns = (value: unknown): WorkshopColumn[] => Array.isArray(value) ? value as WorkshopColumn[] : defaultWorkshopColumns.map(column => ({ ...column }));
type TechnicianCandidate = { id: number; name: string; code: string; active: boolean; eligible: boolean; pinConfigured: boolean };

export function WorkshopColumnsEditor({ state, onAction, isAdmin }: { state: AppState; onAction: DispatchAction; isAdmin: boolean }) {
  const settings = state.records.find(record => record.module === "workshop-settings" && record.status !== "archived" && String(record.data.branchId || "main") === state.activeBranchId);
  const storedColumns = getColumns(settings?.data.workshopColumns);
  const settingsVersion = state.activeBranchId + ":" + (settings?.id ?? "new") + ":" + (settings?.updatedAt ?? "unset");
  const storedTechnicianIds = Array.isArray(settings?.data.technicianUserIds) ? settings.data.technicianUserIds.filter((value): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0) : [];
  const [columns, setColumns] = useState(storedColumns);
  const [technicianUserIds, setTechnicianUserIds] = useState<number[]>(storedTechnicianIds);
  const [sharedTabletEnabled, setSharedTabletEnabled] = useState(String(settings?.data.sharedTabletEnabled || "Apagado"));
  const [sharedTabletUserId, setSharedTabletUserId] = useState(String(settings?.data.sharedTabletUserId || ""));
  const [technicianCandidates, setTechnicianCandidates] = useState<TechnicianCandidate[]>([]);
  const [techniciansLoaded, setTechniciansLoaded] = useState(false);
  const [techniciansLoading, setTechniciansLoading] = useState(isAdmin);
  const [techniciansError, setTechniciansError] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newStatus, setNewStatus] = useState<WorkshopSystemStatus>("diagnosis");
  const [newColor, setNewColor] = useState(workshopColorPalette[0]);
  const [series, setSeries] = useState(String(settings?.data.series || "OS01"));
  const [initialOrderNumber, setInitialOrderNumber] = useState(String(settings?.data.initialOrderNumber || 1));
  const [syncedSettingsVersion, setSyncedSettingsVersion] = useState(settingsVersion);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  if (syncedSettingsVersion !== settingsVersion) {
    setSyncedSettingsVersion(settingsVersion);
    setSeries(String(settings?.data.series || "OS01"));
    setInitialOrderNumber(String(settings?.data.initialOrderNumber || 1));
    setColumns(getColumns(settings?.data.workshopColumns));
    setTechnicianUserIds(Array.isArray(settings?.data.technicianUserIds) ? settings.data.technicianUserIds.filter((value): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0) : []);
    setSharedTabletEnabled(String(settings?.data.sharedTabletEnabled || "Apagado"));
    setSharedTabletUserId(String(settings?.data.sharedTabletUserId || ""));
  }

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    void fetch(`/api/users?view=workshop-technicians&branchId=${encodeURIComponent(state.activeBranchId)}`, { cache: "no-store" })
      .then(async response => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error(typeof result === "object" && result !== null && "error" in result ? String(result.error) : "No se pudieron cargar los colaboradores.");
        if (!Array.isArray(result)) throw new Error("La lista de colaboradores no es válida.");
        const candidates = result.filter((value): value is TechnicianCandidate => typeof value === "object" && value !== null && "id" in value && typeof value.id === "number" && "name" in value && typeof value.name === "string" && "code" in value && typeof value.code === "string" && "active" in value && typeof value.active === "boolean" && "eligible" in value && typeof value.eligible === "boolean" && "pinConfigured" in value && typeof value.pinConfigured === "boolean");
        if (active) { setTechnicianCandidates(candidates); setTechniciansLoaded(true); }
      })
      .catch(cause => { if (active) setTechniciansError(cause instanceof Error ? cause.message : "No se pudieron cargar los colaboradores."); })
      .finally(() => { if (active) setTechniciansLoading(false); });
    return () => { active = false; };
  }, [isAdmin, state.activeBranchId]);

  function updateColumn(index: number, patch: Partial<WorkshopColumn>) {
    setColumns(current => current.map((column, row) => row === index ? { ...column, ...patch } : column));
    setMessage("");
  }

  function moveColumn(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (index <= 0 || index >= columns.length - 1 || target <= 0 || target >= columns.length - 1) return;
    setColumns(current => current.map((column, row) => row === index ? current[target] : row === target ? current[index] : column));
    setMessage("");
  }

  function addColumn() {
    const name = newName.trim();
    if (!name) { setError("Escribe un nombre para la columna."); return; }
    if (columns.length >= 20) { setError("El tablero admite hasta 20 columnas."); return; }
    const column: WorkshopColumn = { id: crypto.randomUUID(), name, status: newStatus, color: newColor, active: true };
    setColumns(current => [...current.slice(0, -1), column, current[current.length - 1]]);
    setNewName(""); setAdding(false); setError(""); setMessage("");
  }

  async function save() {
    setBusy(true); setError(""); setMessage("");
    try {
      const normalizedSeries = series.trim().toUpperCase();
      const unchangedLegacySeries = Boolean(settings && normalizedSeries === String(settings.data.series || "").toUpperCase());
      if (!/^OS[A-Z0-9]{2}$/.test(normalizedSeries) && !unchangedLegacySeries) throw new Error("La serie debe empezar con OS y terminar con dos letras o números, por ejemplo OS01.");
      const parsedInitialOrderNumber = Number(initialOrderNumber);
      if (!Number.isSafeInteger(parsedInitialOrderNumber) || parsedInitialOrderNumber < 1 || parsedInitialOrderNumber > 999999999) throw new Error("El número inicial debe ser entero entre 1 y 999 999 999.");
      const data = {
        name: String(settings?.data.name || "Configuración del Taller"),
        series: normalizedSeries,
        initialOrderNumber: parsedInitialOrderNumber,
        approvalRequired: String(settings?.data.approvalRequired || "Sí"),
        partsConsumption: String(settings?.data.partsConsumption || "Al recibir el equipo"),
        technicians: String(settings?.data.technicians || ""),
        ...(isAdmin && techniciansLoaded ? {
          technicianUserIds: technicianUserIds.filter(userId => technicianCandidates.some(candidate => candidate.id === userId && candidate.eligible)),
        } : {}),
        equipmentTypes: String(settings?.data.equipmentTypes || defaultEquipmentTypes),
        warrantyDays: typeof settings?.data.warrantyDays === "number" ? settings.data.warrantyDays : Number(settings?.data.warrantyDays || 0),
        checklist: String(settings?.data.checklist || ""),
        workshopColumns: columns.map(column => ({ ...column })) as unknown as JsonValue[],
        sharedTabletEnabled,
        sharedTabletUserId: sharedTabletUserId ? Number(sharedTabletUserId) : null,
      };
      await onAction({ type: "module", module: "workshop-settings", operation: "save", ...(settings ? { id: settings.id } : {}), branchId: state.activeBranchId, data });
      setMessage("Configuración del taller guardada para esta sucursal.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo guardar el tablero.");
    } finally { setBusy(false); }
  }

  return <section className="panel workshop-columns-settings">
    <header><div><h2>Columnas del tablero</h2><p>El estado del sistema controla cada orden. Recepción y Entrega son etapas fijas.</p></div><button className="btn primary" type="button" disabled={busy} onClick={() => void save()}><Save size={15}/>{busy ? "Guardando…" : "Guardar configuración"}</button></header>
    <div className="form-grid workshop-series-settings">
      <label className="field">Serie de órdenes<input value={series} onChange={event => setSeries(event.target.value.toUpperCase())} maxLength={4} pattern="OS[A-Z0-9]{2}" required placeholder="OS01"/><small>Usa OS y dos letras o números. La serie se guarda para esta sucursal.</small></label>
      <label className="field">Número inicial<input type="number" value={initialOrderNumber} onChange={event => setInitialOrderNumber(event.target.value)} min={1} max={999999999} step={1} required/><small>Se usa antes de crear la primera orden; después el correlativo no se reinicia.</small></label>
    </div>
    <ol className="workshop-column-list">
      {columns.map((column, index) => {
        const fixed = column.id === "receive" || column.id === "delivery";
        return <li key={column.id} style={{ borderInlineStartColor: column.color }}>
          <span className="workshop-column-swatch" style={{ backgroundColor: column.color }}/>
          <label className="field">Nombre<input aria-label={`Nombre de columna ${index + 1}`} value={column.name} maxLength={60} disabled={fixed} onChange={event => updateColumn(index, { name: event.target.value })}/></label>
          <label className="field">Estado del sistema<select aria-label={`Estado del sistema de ${column.name}`} value={column.status} disabled={fixed} onChange={event => updateColumn(index, { status: event.target.value as WorkshopSystemStatus })}>{workshopStatusOptions.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
          <label className="field workshop-column-color">Color<input aria-label={`Color de ${column.name}`} type="color" value={column.color} disabled={fixed} onChange={event => updateColumn(index, { color: event.target.value.toUpperCase() })}/></label>
          <label className="workshop-column-active"><input type="checkbox" checked={column.active} disabled={fixed} onChange={event => updateColumn(index, { active: event.target.checked })}/> Activa</label>
          <div className="workshop-column-actions"><button className="icon-button" type="button" aria-label={`Subir ${column.name}`} title="Subir" disabled={fixed || index === 1} onClick={() => moveColumn(index, -1)}><ArrowUp size={16}/></button><button className="icon-button" type="button" aria-label={`Bajar ${column.name}`} title="Bajar" disabled={fixed || index === columns.length - 2} onClick={() => moveColumn(index, 1)}><ArrowDown size={16}/></button>{!fixed && <button className="icon-button" type="button" aria-label={`Eliminar ${column.name}`} title="Eliminar" onClick={() => { setColumns(current => current.filter((_, row) => row !== index)); setMessage(""); }}><Trash2 size={16}/></button>}</div>
        </li>;
      })}
    </ol>
    {adding ? <div className="workshop-column-new"><label className="field">Nombre *<input autoFocus required maxLength={60} value={newName} onChange={event => setNewName(event.target.value)}/></label><label className="field">Estado del sistema<select value={newStatus} onChange={event => setNewStatus(event.target.value as WorkshopSystemStatus)}>{workshopStatusOptions.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label><label className="field workshop-column-color">Color<input type="color" value={newColor} onChange={event => setNewColor(event.target.value.toUpperCase())}/></label><button className="btn primary" type="button" onClick={addColumn}>Crear columna</button><button className="btn" type="button" onClick={() => { setAdding(false); setNewName(""); setError(""); }}>Cancelar</button></div> : <button className="btn" type="button" disabled={columns.length >= 20} onClick={() => setAdding(true)}><Plus size={16}/> Nueva columna</button>}
    <section className="workshop-technician-assignment" aria-labelledby="workshop-technician-assignment-title">
      <header><div><h3 id="workshop-technician-assignment-title"><UserRoundCog size={16}/> Técnicos y permisos</h3><p>Asigna colaboradores con acceso de edición al Taller. Sus nombres aparecerán en órdenes, citas e informes.</p></div></header>
      {!isAdmin ? <p className="workshop-column-note">Pide a un administrador que asigne los técnicos desde esta configuración.</p> : techniciansLoading ? <p className="workshop-column-note">Cargando colaboradores de esta sucursal…</p> : techniciansError ? <p className="error" role="alert">{techniciansError}</p> : <>
        <div className="workshop-technician-list">{technicianCandidates.map(candidate => {
          const selected = technicianUserIds.includes(candidate.id);
          return <label key={candidate.id} className={!candidate.eligible ? "is-ineligible" : ""}>
            <input type="checkbox" checked={selected} disabled={busy || (!candidate.eligible && !selected)} onChange={event => setTechnicianUserIds(current => event.target.checked ? [...new Set([...current, candidate.id])] : current.filter(id => id !== candidate.id))}/>
            <span><strong>{candidate.name}</strong><small>{candidate.code || "Sin código"}{!candidate.active ? " · Inactivo" : !candidate.eligible ? " · Requiere permiso Taller con edición" : candidate.pinConfigured ? " · PIN configurado" : " · PIN pendiente"}</small></span>
          </label>;
        })}</div>
        {!technicianCandidates.length && <p className="workshop-column-note">No hay colaboradores en esta sucursal. <Link href="/sys/gestionuser">Créalo en Gestión de Usuarios</Link> y regresa para asignarlo.</p>}
        {technicianUserIds.some(id => !technicianCandidates.some(candidate => candidate.id === id)) && <p className="workshop-column-note">Hay asignaciones antiguas sin colaborador disponible; se retirarán al guardar.</p>}
      </>}
      <p className="workshop-column-note">La matriz de acciones se configura en <Link href="/sys/gestionuser">Gestión de Usuarios</Link>. Las órdenes históricas conservan el nombre asignado al momento de guardarlas.</p>
    </section>
    <section className="workshop-technician-assignment" aria-labelledby="workshop-shared-tablet-title">
      <header><div><h3 id="workshop-shared-tablet-title"><UserRoundCog size={16}/> Tablet compartida del taller</h3><p>Identifica a cada técnico cuando varias personas usan una sola sesión.</p></div></header>
      <div className="form-grid">
        <label className="field">Pedir PIN al mover órdenes o cambiar avances<select value={sharedTabletEnabled} disabled={busy || !isAdmin} onChange={event => setSharedTabletEnabled(event.target.value)}><option>Apagado</option><option>Encendido</option></select><small>Se solicita en cada acción. Cinco intentos incorrectos bloquean el PIN por cinco minutos.</small></label>
        <label className="field">Colaborador de la sesión compartida<select value={sharedTabletUserId} disabled={busy || !isAdmin || sharedTabletEnabled !== "Encendido"} onChange={event => setSharedTabletUserId(event.target.value)}><option value="">Selecciona la cuenta de la tablet</option>{technicianCandidates.filter(candidate => candidate.active && candidate.eligible && !technicianUserIds.includes(candidate.id)).map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}{candidate.code ? ` · ${candidate.code}` : ""}</option>)}</select><small>Debe tener acceso de edición a Taller y quedar fuera de la lista de técnicos asignados.</small></label>
      </div>
      {sharedTabletEnabled === "Encendido" && !technicianCandidates.some(candidate => candidate.id === Number(sharedTabletUserId) && candidate.active && candidate.eligible && !technicianUserIds.includes(candidate.id)) && <p className="workshop-column-note">Crea una cuenta de colaborador para la tablet en <Link href="/sys/gestionuser">Gestión de Usuarios</Link>; no la marques como técnico. Esa cuenta no podrá cobrar ni anular órdenes.</p>}
      <p className="workshop-column-note">Configura un PIN de 4 a 6 dígitos en Gestión de Usuarios para cada técnico asignado. El PIN se guarda como hash; al cambiarlo se limpia cualquier bloqueo.</p>
    </section>
    <p className="workshop-column-note">Al mover una orden, su estado cambia según la columna. Se conserva el flujo de aprobación, el control de calidad y el cobro de entrega.</p>
    {error && <p className="error" role="alert">{error}</p>}{message && <p className="success-message" role="status">{message}</p>}
  </section>;
}
