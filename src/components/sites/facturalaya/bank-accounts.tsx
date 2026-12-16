"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Archive, Banknote, Eye, EyeOff, History, Landmark, Pencil, Plus, RotateCcw, Save, Search, X } from "lucide-react";
import type { AppState, DispatchAction, JsonValue, ModuleRecord } from "@/lib/domain";
import "./bank-accounts.css";

type Props = { state: AppState; onAction: DispatchAction };
type BankForm = { id?: number; bank: string; customBank: string; accountType: string; currency: string; holder: string; account: string; cci: string; notes: string };
const bankOptions = ["BCP", "Banco de la Nación", "BBVA", "Interbank", "Scotiabank Perú", "Mibanco", "Otro banco"];
const accountTypes = ["Cuenta corriente", "Cuenta de ahorro", "Cuenta de detracción"];
const textValue = (record: ModuleRecord, key: string) => typeof record.data[key] === "string" ? String(record.data[key]) : "";
const objectValue = (value: JsonValue | undefined): Record<string, JsonValue> => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
const logoText = (name: string) => name === "BCP" ? "BCP" : name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase().slice(0, 4);
const maskAccount = (value: string) => value.replace(/\s/g, "").length > 4 ? `•••• ${value.replace(/\s/g, "").slice(-4)}` : "••••";
const dateTime = (value: string) => {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat("es-PE", { dateStyle: "short", timeStyle: "short", timeZone: "America/Lima" }).format(parsed);
};

export function BankAccountsPage({ state, onAction }: Props) {
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [showIds, setShowIds] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [form, setForm] = useState<BankForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const accounts = useMemo(() => state.records.filter(record => record.module === "banks" && (record.status === "archived") === archived)
    .filter(record => `${record.data.bank || ""} ${record.data.holder || ""} ${record.data.account || ""} ${record.data.cci || ""} ${record.data.notes || ""}`.toLocaleLowerCase("es").includes(query.toLocaleLowerCase("es")))
    .sort((left, right) => `${left.data.bank || ""} ${left.data.currency || "PEN"}`.localeCompare(`${right.data.bank || ""} ${right.data.currency || "PEN"}`, "es")), [state.records, archived, query]);
  const events = useMemo(() => state.records.filter(record => record.module === "banks").flatMap(record => {
    const audit = Array.isArray(record.data.bankAudit) ? record.data.bankAudit : [];
    return audit.flatMap(value => {
      const entry = objectValue(value);
      if (typeof entry.at !== "string" || typeof entry.action !== "string") return [];
      const fields = Array.isArray(entry.fields) ? entry.fields.filter((item): item is string => typeof item === "string") : [];
      return [{ id: record.id, bank: typeof entry.bank === "string" ? entry.bank : textValue(record, "bank"), account: maskAccount(textValue(record, "account")), at: entry.at, actor: typeof entry.actorName === "string" ? entry.actorName : "Usuario", action: entry.action, fields }];
    });
  }).sort((left, right) => right.at.localeCompare(left.at)), [state.records]);
  const activeCount = state.records.filter(record => record.module === "banks" && record.status !== "archived").length;
  const previewBank = form ? form.bank === "Otro banco" ? form.customBank : form.bank : "";

  function addAccount() {
    setError(""); setNotice(""); setShowHistory(false);
    setForm({ bank: "BCP", customBank: "", accountType: accountTypes[0], currency: "PEN", holder: "", account: "", cci: "", notes: "" });
  }
  function editAccount(record: ModuleRecord) {
    const bank = textValue(record, "bank");
    setError(""); setNotice(""); setShowHistory(false);
    setForm({ id: record.id, bank: bankOptions.includes(bank) ? bank : "Otro banco", customBank: bankOptions.includes(bank) ? "" : bank,
      accountType: textValue(record, "accountType"), currency: textValue(record, "currency") || "PEN", holder: textValue(record, "holder"), account: textValue(record, "account"), cci: textValue(record, "cci"), notes: textValue(record, "notes") });
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    const bank = form.bank === "Otro banco" ? form.customBank.trim() : form.bank;
    if (!bank) { setError("Escribe el nombre del banco."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      await onAction({ type: "module", module: "banks", operation: "save", ...(form.id ? { id: form.id } : {}), data: {
        bank, accountType: form.accountType, currency: form.currency, holder: form.holder.trim(), account: form.account.trim(), cci: form.cci.replace(/\D/g, ""), notes: form.notes.trim(),
      } });
      setForm(null); setNotice(form.id ? "Cuenta actualizada." : "Cuenta bancaria agregada.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar la cuenta."); }
    finally { setBusy(false); }
  }
  async function changeArchive(record: ModuleRecord, operation: "archive" | "restore") {
    setBusy(true); setError(""); setNotice("");
    try {
      await onAction({ type: "module", module: "banks", operation, id: record.id });
      setNotice(operation === "archive" ? "La cuenta dejó de aparecer en comprobantes nuevos." : "La cuenta volvió a aparecer en comprobantes nuevos.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo actualizar la cuenta."); }
    finally { setBusy(false); }
  }

  return <section className="bank-accounts-page">
    <header className="bank-accounts-heading"><div className="bank-heading-icon"><Landmark size={22}/></div><div><p className="bank-eyebrow">Administración · Datos para comprobantes</p><h1>Cuentas de banco</h1><p>Las cuentas activas se guardan en los nuevos comprobantes de venta para que el cliente pueda ver dónde pagarte.</p></div><button type="button" className="btn primary" onClick={addAccount}><Plus size={17}/> Agregar cuenta</button></header>
    <div className="bank-accounts-summary"><div className="panel"><Banknote size={20}/><span>Cuentas activas</span><strong>{activeCount}</strong></div><p>Datos locales de esta instalación · no hay conexión con bancos</p></div>
    {notice && <p className="success-message" role="status">{notice}</p>}{error && !form && <p className="error" role="alert">{error}</p>}
    <div className="panel bank-accounts-toolbar"><label><Search size={17}/><input aria-label="Buscar cuentas" placeholder="Buscar banco, titular o número…" value={query} onChange={event => setQuery(event.target.value)}/></label><button type="button" className={`btn ${archived ? "selected" : ""}`} onClick={() => setArchived(value => !value)}>{archived ? <RotateCcw size={16}/> : <Archive size={16}/>} {archived ? "Cuentas archivadas" : "Ver archivadas"}</button><button type="button" className="btn" onClick={() => setShowHistory(value => !value)} aria-expanded={showHistory}><History size={16}/>{showHistory ? "Ocultar historial" : "Ver quién cambió estas cuentas"}</button><label className="bank-id-toggle"><input type="checkbox" checked={showIds} onChange={event => setShowIds(event.target.checked)}/>{showIds ? <EyeOff size={15}/> : <Eye size={15}/>} Ver IDs</label></div>
    {showHistory ? <section className="panel bank-history"><header><div><h2>Historial de cambios</h2><p>Quién modificó cada cuenta y qué campos cambiaron.</p></div><span>{events.length} eventos</span></header>{events.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Fecha</th><th>Cuenta</th><th>Acción</th><th>Campos</th><th>Usuario</th></tr></thead><tbody>{events.map((event, index) => <tr key={`${event.id}-${event.at}-${index}`}><td>{dateTime(event.at)}</td><td>{event.bank} · {event.account}</td><td>{event.action}</td><td>{event.fields.join(", ") || "—"}</td><td>{event.actor}</td></tr>)}</tbody></table></div> : <p className="bank-empty-history">Aún no se han registrado cambios en esta réplica.</p>}</section> : <div className="bank-account-grid">{accounts.map(record => {
      const bank = textValue(record, "bank") || "Banco"; const currency = textValue(record, "currency") || "PEN"; const type = textValue(record, "accountType"); const account = textValue(record, "account");
      return <article className={`panel bank-account-card ${record.status === "archived" ? "is-archived" : ""}`} key={record.id}>
        <header><span className="bank-logo" aria-hidden="true">{logoText(bank)}</span><div><h2>{bank}</h2><p>{type || "Tipo no especificado en el registro histórico"} · {currency === "PEN" ? "Soles" : currency === "USD" ? "Dólares" : currency}</p></div>{showIds && <small className="bank-account-id">ID #{record.id}</small>}</header>
        <dl><div><dt>Titular</dt><dd>{textValue(record, "holder") || "—"}</dd></div><div><dt>Número de cuenta</dt><dd className="bank-account-number">{account || "—"}</dd></div>{textValue(record, "cci") && <div><dt>CCI</dt><dd className="bank-account-number">{textValue(record, "cci")}</dd></div>}</dl>
        {textValue(record, "notes") && <p className="bank-private-note"><strong>Nota interna:</strong> {textValue(record, "notes")}</p>}
        <footer>{record.status === "archived" ? <><span className="bank-archived-badge">Archivada · no se imprime</span><button type="button" className="btn small" disabled={busy} onClick={() => void changeArchive(record, "restore")}><RotateCcw size={14}/> Restaurar</button></> : <><button type="button" className="btn small" onClick={() => editAccount(record)}><Pencil size={14}/> Editar datos</button><button type="button" className="btn small" disabled={busy} onClick={() => void changeArchive(record, "archive")} title="Deja de incluirla en los comprobantes nuevos"><Archive size={14}/> Dejar de imprimir</button></>}</footer>
      </article>;
    })}{!accounts.length && <div className="panel bank-empty"><Landmark size={28}/><strong>{archived ? "No hay cuentas archivadas" : "Todavía no hay cuentas"}</strong><p>{archived ? "Las cuentas que dejes de imprimir aparecerán aquí y se pueden restaurar." : "Agrega la primera cuenta para que aparezca en las nuevas facturas y boletas locales."}</p>{!archived && <button type="button" className="btn primary" onClick={addAccount}><Plus size={16}/> Agregar cuenta</button>}</div>}</div>}
    {form && <div className="bank-form-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setForm(null); }}><section className="bank-form-dialog panel" role="dialog" aria-modal="true" aria-labelledby="bank-form-title"><header><div><p className="bank-eyebrow">Cuentas de banco</p><h2 id="bank-form-title">{form.id ? "Editar cuenta" : "Agregar una cuenta"}</h2><p>Aparecerá impresa en las nuevas facturas y boletas locales.</p></div><button type="button" className="icon-button" aria-label="Cerrar" disabled={busy} onClick={() => setForm(null)}><X size={20}/></button></header>
      <form onSubmit={save}><div className="bank-form-grid">
        <label>Banco<select required value={form.bank} disabled={Boolean(form.id)} onChange={event => setForm(current => current ? { ...current, bank: event.target.value, customBank: "" } : current)}>{bankOptions.map(option => <option key={option}>{option}</option>)}{form.id && !bankOptions.includes(form.bank) && <option>{form.bank}</option>}</select></label>
        {form.bank === "Otro banco" && <label>Nombre del banco<input required maxLength={120} value={form.customBank} disabled={Boolean(form.id)} onChange={event => setForm(current => current ? { ...current, customBank: event.target.value } : current)}/></label>}
        <label>Tipo de cuenta<select required={!form.id || !form.accountType} disabled={Boolean(form.id && form.accountType)} value={form.accountType} onChange={event => setForm(current => current ? { ...current, accountType: event.target.value } : current)}><option value="">Selecciona…</option>{accountTypes.map(option => <option key={option}>{option}</option>)}</select></label>
        <label>Moneda<select required value={form.currency} disabled={Boolean(form.id)} onChange={event => setForm(current => current ? { ...current, currency: event.target.value } : current)}>{["PEN", "USD", ...(form.currency === "EUR" ? ["EUR"] : [])].map(option => <option key={option} value={option}>{option === "PEN" ? "S/ Soles" : option === "USD" ? "US$ Dólares" : "EUR (registro histórico)"}</option>)}</select></label>
        <label className="bank-field-wide">Titular<input required maxLength={200} value={form.holder} onChange={event => setForm(current => current ? { ...current, holder: event.target.value } : current)} placeholder="Nombre como aparece en el banco"/><small>El cliente lo ve al pagar.</small></label>
        <label className="bank-field-wide">Número de cuenta<input required maxLength={80} value={form.account} onChange={event => setForm(current => current ? { ...current, account: event.target.value } : current)} placeholder="Escríbelo tal como aparece en tu banco"/></label>
        <label className="bank-field-wide">Código interbancario (CCI)<input inputMode="numeric" maxLength={24} value={form.cci} onChange={event => setForm(current => current ? { ...current, cci: event.target.value } : current)} placeholder="20 dígitos · opcional"/><small>Se guardará solo con dígitos. Déjalo vacío si no tienes CCI.</small></label>
        <label className="bank-field-wide">Nota para ti <span className="bank-muted-label">— no se imprime</span><textarea maxLength={500} rows={3} value={form.notes} onChange={event => setForm(current => current ? { ...current, notes: event.target.value } : current)} placeholder="Por ejemplo: cuenta principal del negocio"/></label>
      </div>
      {form.id && <p className="bank-immutable-note">El banco, el tipo de cuenta y la moneda quedan fijos al guardar. Puedes corregir el titular, número, CCI y nota.</p>}
      {error && <p className="error bank-form-error" role="alert">{error}</p>}
      <section className="bank-receipt-preview" aria-label="Vista previa para comprobante"><span className="bank-preview-label">Así aparecerá en una factura o boleta nueva</span><strong>Cuentas para pago</strong><div><span>{previewBank || "Banco"}</span><span>{form.currency === "PEN" ? "Soles" : form.currency}</span></div><p>Titular: {form.holder || "—"}</p><p>N.º de cuenta: {form.account || "—"}</p><p>CCI: {form.cci.replace(/\D/g, "") || "—"}</p></section>
      <footer><button type="button" className="btn" disabled={busy} onClick={() => setForm(null)}>Cancelar</button><button type="submit" className="btn primary" disabled={busy}><Save size={16}/>{busy ? "Guardando…" : "Guardar cuenta"}</button></footer></form></section></div>}
  </section>;
}
