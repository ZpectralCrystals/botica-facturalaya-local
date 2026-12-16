"use client";

import { useCallback, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import { Archive, ArrowLeft, Banknote, CreditCard, Eye, EyeOff, FileImage, History, Pencil, Plus, RotateCcw, Save, Search, Smartphone, X } from "lucide-react";
import type { AppState, DispatchAction, JsonValue, ModuleRecord } from "@/lib/domain";
import "./payment-methods.css";

type Props = { state: AppState; onAction: DispatchAction; isAdmin: boolean; auditMode?: boolean; initialMethodId?: string };
type Category = "Efectivo" | "Billetera digital" | "Tarjeta" | "Transferencia bancaria" | "Pago al crédito";
type Draft = { id?: number; category: Category; name: string; walletBrand: string; holder: string; phone: string; days: string; description: string; notes: string; qrFile: File | null };
const categories: Category[] = ["Efectivo", "Billetera digital", "Tarjeta", "Transferencia bancaria", "Pago al crédito"];
const wallets = ["Yape", "Plin", "Agora", "BIM", "Tunki", "Otra"];
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const limaDay = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? value.slice(0, 10) : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(date); };
const shiftDate = (value: string, days: number) => { const date = new Date(`${value}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };
const categoryOf = (record: ModuleRecord): Category => {
  if (typeof record.data.category === "string" && categories.includes(record.data.category as Category)) return record.data.category as Category;
  const kind = String(record.data.kind || "");
  return kind === "Crédito" ? "Pago al crédito" : kind === "Yape / Plin" ? "Billetera digital" : kind === "Tarjeta" ? "Tarjeta" : kind === "Transferencia" ? "Transferencia bancaria" : "Efectivo";
};
const kindOf: Record<Category, string> = { Efectivo: "Efectivo", "Billetera digital": "Yape / Plin", Tarjeta: "Tarjeta", "Transferencia bancaria": "Transferencia", "Pago al crédito": "Crédito" };
const str = (record: ModuleRecord, key: string) => typeof record.data[key] === "string" || typeof record.data[key] === "number" ? String(record.data[key]) : "";
const draftFor = (record: ModuleRecord): Draft => ({ id: record.id, category: categoryOf(record), name: str(record, "name"), walletBrand: str(record, "walletBrand") || "Yape", holder: str(record, "holder"), phone: str(record, "phone"), days: str(record, "days") || "30", description: str(record, "description"), notes: str(record, "notes"), qrFile: null });
const jsonObject = (value: JsonValue | undefined): Record<string, JsonValue> => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
const formatDate = (value: string) => { const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat("es-PE", { dateStyle: "short", timeStyle: "short", timeZone: "America/Lima" }).format(parsed); };

export function PaymentMethodsPage({ state, onAction, isAdmin, auditMode = false, initialMethodId }: Props) {
  const records = state.records.filter(record => record.module === "payment-terms");
  const routeRecord = !auditMode && initialMethodId && /^\d+$/.test(initialMethodId) && Number.isSafeInteger(Number(initialMethodId)) && Number(initialMethodId) > 0
    ? records.find(record => record.id === Number(initialMethodId) && record.status !== "archived")
    : undefined;
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("Todas");
  const [inactive, setInactive] = useState(routeRecord?.status === "inactive");
  const [showIds, setShowIds] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(() => routeRecord ? draftFor(routeRecord) : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [from, setFrom] = useState(() => shiftDate(today(), -365));
  const [to, setTo] = useState(today());
  const [actorFilter, setActorFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [auditQuery, setAuditQuery] = useState("");
  const listed = useMemo(() => records.filter(record => record.status !== "archived" && (record.status === "inactive") === inactive)
    .filter(record => categoryFilter === "Todas" || categoryOf(record) === categoryFilter)
    .filter(record => `${record.data.name || ""} ${record.data.walletBrand || ""} ${record.data.holder || ""} ${record.data.phone || ""}`.toLocaleLowerCase("es").includes(query.toLocaleLowerCase("es")))
    .sort((a, b) => String(a.data.name || "").localeCompare(String(b.data.name || ""), "es")), [records, inactive, categoryFilter, query]);
  const events = useMemo(() => records.flatMap(record => {
    const raw = Array.isArray(record.data.paymentAudit) ? record.data.paymentAudit : [];
    return raw.flatMap(value => {
      const entry = jsonObject(value);
      if (typeof entry.at !== "string" || typeof entry.action !== "string") return [];
      const fields = Array.isArray(entry.fields) ? entry.fields.filter((field): field is string => typeof field === "string") : [];
      return [{ id: record.id, at: entry.at, actor: typeof entry.actorName === "string" ? entry.actorName : "Usuario", action: entry.action, fields, name: str(record, "name") }];
    });
  }).sort((a, b) => b.at.localeCompare(a.at)), [records]);
  const auditActors = [...new Set(events.map(event => event.actor))].sort((a, b) => a.localeCompare(b, "es"));
  const auditActions = [...new Set(events.map(event => event.action))].sort((a, b) => a.localeCompare(b, "es"));
  const filteredEvents = events.filter(event => limaDay(event.at) >= from && limaDay(event.at) <= to)
    .filter(event => !actorFilter || event.actor === actorFilter).filter(event => !actionFilter || event.action === actionFilter)
    .filter(event => `${event.name} ${event.actor} ${event.action} ${event.fields.join(" ")}`.toLocaleLowerCase("es").includes(auditQuery.toLocaleLowerCase("es")));
  const activeCount = records.filter(record => record.status === "active").length;

  function newMethod() { setError(""); setNotice(""); setDraft({ category: "Efectivo", name: "", walletBrand: "Yape", holder: "", phone: "", days: "30", description: "", notes: "", qrFile: null }); }
  const editMethod = useCallback((record: ModuleRecord) => {
    setError(""); setNotice(""); setDraft(draftFor(record));
  }, []);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!draft) return;
    let savedMethodId = draft.id;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await onAction({ type: "module", module: "payment-terms", operation: "save", ...(draft.id ? { id: draft.id } : {}), data: {
        name: draft.name.trim(), category: draft.category, kind: kindOf[draft.category], walletBrand: draft.category === "Billetera digital" ? draft.walletBrand : "",
        holder: draft.category === "Billetera digital" ? draft.holder.trim() : "", phone: draft.category === "Billetera digital" ? draft.phone.replace(/\D/g, "") : "",
        days: draft.category === "Pago al crédito" ? Number(draft.days) : 0, description: draft.description.trim(), notes: draft.notes.trim(),
      } });
      savedMethodId = result.record?.id || draft.id;
      if (draft.qrFile && savedMethodId) {
        const form = new FormData(); form.set("file", draft.qrFile);
        const response = await fetch(`/api/payment-methods/${savedMethodId}/qr`, { method: "POST", body: form, cache: "no-store" });
        const body = await response.json(); if (!response.ok) throw new Error(body.error || "No se pudo guardar el QR.");
      }
      setDraft(null); setNotice(draft.id ? "Forma de pago actualizada." : "Forma de pago agregada.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo guardar la forma de pago.");
      if (!draft.id && savedMethodId) setDraft(current => current ? { ...current, id: savedMethodId } : current);
    } finally { setBusy(false); }
  }
  async function toggleStatus(record: ModuleRecord) {
    setBusy(true); setError(""); setNotice("");
    const status = record.status === "active" ? "inactive" : "active";
    try { await onAction({ type: "module", module: "payment-terms", operation: "transition", id: record.id, status }); setNotice(status === "active" ? "Forma de pago reactivada." : "Forma de pago desactivada."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo cambiar el estado."); }
    finally { setBusy(false); }
  }

  if (auditMode) return <section className="payment-methods-page"><header className="payment-heading"><div className="payment-heading-icon"><History size={22}/></div><div><p className="payment-eyebrow">Administración · Formas de pago</p><h1>Historial de cambios</h1><p>Quién creó, editó, desactivó o actualizó un QR, cuándo y qué cambió.</p></div><Link className="btn" href="/sys/gestioncondiciondepago"><ArrowLeft size={16}/> Volver a formas de pago</Link></header>
    <div className="panel payment-audit-filters"><label>Desde<input type="date" value={from} max={to} onChange={event => setFrom(event.target.value)}/></label><label>Hasta<input type="date" value={to} min={from} max={today()} onChange={event => setTo(event.target.value)}/></label><label>Usuario<select value={actorFilter} onChange={event => setActorFilter(event.target.value)}><option value="">Todos</option>{auditActors.map(actor => <option key={actor}>{actor}</option>)}</select></label><label>Acción<select value={actionFilter} onChange={event => setActionFilter(event.target.value)}><option value="">Todas</option>{auditActions.map(action => <option key={action}>{action}</option>)}</select></label><label className="payment-audit-search"><Search size={16}/><input placeholder="Buscar forma, usuario o campo…" value={auditQuery} onChange={event => setAuditQuery(event.target.value)}/></label></div>
    <div className="panel payment-history-table"><div className="payment-history-count">{filteredEvents.length} eventos</div><div className="table-wrap"><table className="data-table"><thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Forma de pago</th><th>Cambios</th></tr></thead><tbody>{filteredEvents.map((event, index) => <tr key={`${event.id}-${event.at}-${index}`}><td>{formatDate(event.at)}</td><td>{event.actor}</td><td>{event.action}</td><td>{records.some(record => record.id === event.id && record.status !== "archived") ? <Link href={`/sys/gestioncondiciondepago?methodId=${event.id}`}>{event.name}</Link> : event.name}{showIds && <small className="payment-id">ID #{event.id}</small>}</td><td>{event.fields.join(", ") || "—"}</td></tr>)}{!filteredEvents.length && <tr><td colSpan={5}><div className="payment-empty">No hay cambios en este período.</div></td></tr>}</tbody></table></div></div></section>;

  return <section className="payment-methods-page"><header className="payment-heading"><div className="payment-heading-icon"><CreditCard size={22}/></div><div><p className="payment-eyebrow">Administración · Punto de venta</p><h1>Formas de pago</h1><p>Define qué medios aparecen en ventas y qué datos se muestran al cobrar.</p></div>{isAdmin && <button type="button" className="btn primary" onClick={newMethod}><Plus size={17}/> Agregar forma</button>}</header>
    <div className="payment-method-summary"><div className="panel"><Banknote size={19}/><span>Formas activas</span><strong>{activeCount}</strong></div><p>Los cambios aplican a ventas nuevas. Documentos guardados conservan su forma original.</p></div>
    {notice && <p className="success-message" role="status">{notice}</p>}{error && !draft && <p className="error" role="alert">{error}</p>}
    <nav className="payment-category-tabs" aria-label="Filtrar formas de pago">{["Todas", ...categories].map(category => <button type="button" key={category} className={categoryFilter === category ? "active" : ""} onClick={() => setCategoryFilter(category)}>{category === "Billetera digital" ? "Billeteras" : category === "Transferencia bancaria" ? "Transferencias" : category === "Pago al crédito" ? "Al crédito" : category}</button>)}</nav>
    <div className="panel payment-method-toolbar"><label className="payment-search"><Search size={17}/><input aria-label="Buscar formas de pago" placeholder="Buscar nombre, titular o celular…" value={query} onChange={event => setQuery(event.target.value)}/></label><button type="button" className={`btn ${inactive ? "selected" : ""}`} onClick={() => setInactive(value => !value)}>{inactive ? <RotateCcw size={15}/> : <Archive size={15}/>} {inactive ? "Ver activas" : "Desactivadas"}</button><Link className="btn" href="/sys/gestioncondiciondepago/auditoria"><History size={15}/> Historial</Link><label className="payment-id-toggle"><input type="checkbox" checked={showIds} onChange={event => setShowIds(event.target.checked)}/>{showIds ? <EyeOff size={14}/> : <Eye size={14}/>} IDs</label></div>
    <div className="payment-method-grid">{listed.map(record => {
      const category = categoryOf(record); const wallet = category === "Billetera digital";
      return <article className={`panel payment-method-card ${record.status === "inactive" ? "is-inactive" : ""}`} key={record.id}><header><span className="payment-card-icon">{wallet ? <Smartphone size={20}/> : category === "Efectivo" ? <Banknote size={20}/> : <CreditCard size={20}/>}</span><div><h2>{str(record, "name")}</h2><p>{wallet ? str(record, "walletBrand") || "Billetera digital" : category}</p></div>{showIds && <small className="payment-id">ID #{record.id}</small>}</header>
        {wallet ? <dl><div><dt>Titular</dt><dd>{str(record, "holder") || "—"}</dd></div><div><dt>Celular</dt><dd>{str(record, "phone") || "—"}</dd></div><div><dt>QR para POS</dt><dd>{record.data.qrAvailable === true ? <span className="payment-qr-ready"><FileImage size={14}/> Cargado</span> : "Sin QR"}</dd></div></dl> : category === "Pago al crédito" ? <dl><div><dt>Vencimiento</dt><dd>{str(record, "days")} días</dd></div></dl> : <dl><div><dt>En ventas</dt><dd>{str(record, "kind")}</dd></div></dl>}
        {str(record, "description") && <p className="payment-description">{str(record, "description")}</p>}{str(record, "notes") && <p className="payment-private-note"><strong>Nota interna:</strong> {str(record, "notes")}</p>}
        <footer><span className={`payment-status ${record.status === "active" ? "" : "off"}`}>{record.status === "active" ? "Activa" : "Desactivada"}</span>{isAdmin && <><button type="button" className="btn small" disabled={busy} onClick={() => editMethod(record)}><Pencil size={14}/> Editar</button><button type="button" className="btn small" disabled={busy} onClick={() => void toggleStatus(record)}>{record.status === "active" ? <><Archive size={14}/> Desactivar</> : <><RotateCcw size={14}/> Reactivar</>}</button></>}</footer>
      </article>;
    })}{!listed.length && <div className="panel payment-empty-card"><CreditCard size={28}/><strong>{inactive ? "No hay formas desactivadas" : "No hay formas para mostrar"}</strong><p>{inactive ? "Las formas desactivadas no aparecen en ventas nuevas; puedes reactivarlas." : "Agrega un medio para usarlo en el punto de venta."}</p>{!inactive && isAdmin && <button className="btn primary" onClick={newMethod}><Plus size={15}/> Agregar forma</button>}</div>}</div>
    {draft && <div className="payment-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setDraft(null); }}><section className="panel payment-dialog" role="dialog" aria-modal="true" aria-labelledby="payment-dialog-title"><header><div><p className="payment-eyebrow">Formas de pago</p><h2 id="payment-dialog-title">{draft.id ? "Editar forma" : "Agregar forma"}</h2><p>El nombre aparece en el punto de venta.</p></div><button type="button" className="icon-button" disabled={busy} aria-label="Cerrar" onClick={() => setDraft(null)}><X size={19}/></button></header><form onSubmit={save}><div className="payment-form-grid">
      <label className="payment-wide">Categoría<select required disabled={Boolean(draft.id)} value={draft.category} onChange={event => setDraft(current => current ? { ...current, category: event.target.value as Category } : current)}>{categories.map(category => <option key={category}>{category}</option>)}</select><small>{draft.id ? "La categoría y el tipo quedan fijos al guardar." : "Selecciona el tipo de cobro para configurar sus datos."}</small></label>
      <label className="payment-wide">Nombre<input required maxLength={120} value={draft.name} onChange={event => setDraft(current => current ? { ...current, name: event.target.value } : current)} placeholder={draft.category === "Billetera digital" ? "Ej.: Yape del local" : "Ej.: Efectivo"}/></label>
      {draft.category === "Billetera digital" && <><label>Billetera<select required value={draft.walletBrand} onChange={event => setDraft(current => current ? { ...current, walletBrand: event.target.value } : current)}>{wallets.map(wallet => <option key={wallet}>{wallet}</option>)}</select></label><label>Titular<input maxLength={150} value={draft.holder} onChange={event => setDraft(current => current ? { ...current, holder: event.target.value } : current)} placeholder="Nombre del titular"/></label><label className="payment-wide">Celular<input inputMode="tel" maxLength={22} value={draft.phone} onChange={event => setDraft(current => current ? { ...current, phone: event.target.value } : current)} placeholder="Con código de país"/><small>Se guardará solo con dígitos.</small></label><label className="payment-wide">QR de la billetera<input type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" onChange={event => setDraft(current => current ? { ...current, qrFile: event.target.files?.[0] || null } : current)}/><small>{draft.qrFile ? `Nuevo QR: ${draft.qrFile.name}` : "JPG o PNG · máximo 500 KB. Se muestra dentro del POS; no se imprime en el comprobante."}</small></label>{draft.id && state.records.find(record => record.id === draft.id)?.data.qrAvailable === true && <div className="payment-current-qr"><Image unoptimized width={72} height={72} src={`/api/payment-methods/${draft.id}/qr`} alt="QR actual de la billetera"/><span>QR actual · carga otro archivo para reemplazarlo</span></div>}</>}
      {draft.category === "Pago al crédito" && <label className="payment-wide">Días para pagar<input required type="number" min="1" max="3650" value={draft.days} onChange={event => setDraft(current => current ? { ...current, days: event.target.value } : current)}/><small>El POS calcula la fecha de vencimiento desde la fecha de venta.</small></label>}
      <label className="payment-wide">Descripción<input maxLength={500} value={draft.description} onChange={event => setDraft(current => current ? { ...current, description: event.target.value } : current)} placeholder="Instrucciones que verá el cajero"/></label><label className="payment-wide">Nota interna<textarea rows={3} maxLength={1000} value={draft.notes} onChange={event => setDraft(current => current ? { ...current, notes: event.target.value } : current)} placeholder="No se muestra en el POS"/></label>
    </div>{draft.category === "Pago al crédito" && <p className="payment-immutable-note">Solo puede haber una forma de pago al crédito activa.</p>}{error && <p className="error" role="alert">{error}</p>}<footer><button type="button" className="btn" disabled={busy} onClick={() => setDraft(null)}>Cancelar</button><button type="submit" className="btn primary" disabled={busy}><Save size={15}/>{busy ? "Guardando…" : "Guardar forma"}</button></footer></form></section></div>}
  </section>;
}
