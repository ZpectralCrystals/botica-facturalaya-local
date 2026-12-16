"use client";

import { useState, type ChangeEvent, type CSSProperties } from "react";
import Image from "next/image";
import { Check, FileImage, Printer, Save, Trash2 } from "lucide-react";
import { documentLabels, type AppState, type DispatchAction, type DocumentType, type ModuleRecord } from "@/lib/domain";
import "./print-settings.css";

type TemplateKey = "classic" | "band" | "tax-id" | "detailed" | "ticket-cards" | "airy" | "full-color" | "services" | "ticket-compact" | "boutique" | "all-visible";
type Paper = "A4" | "Ticket 78 mm";
type PrintDocumentType = DocumentType | "07" | "08";
const printDocumentLabels: Record<PrintDocumentType, string> = { ...documentLabels, "07": "Nota de crédito", "08": "Nota de débito" };
type Draft = {
  id?: number; name: string; documentType: PrintDocumentType; paper: Paper; templateKey: TemplateKey; fontSize: "small" | "normal" | "large";
  color: string; topMessage: string; detailMessage: string; freeText: string; businessLegend: string; footer: string;
  showBankAccounts: boolean; showWalletQrs: boolean; bankAccountIds: number[]; walletMethodIds: number[]; images: string[];
};
type Props = { state: AppState; onAction: DispatchAction };
const templates: { key: TemplateKey; name: string; detail: string }[] = [
  { key: "classic", name: "Clásico", detail: "Encabezado centrado y detalle sencillo" },
  { key: "band", name: "Con banda de color", detail: "Identificación visual con banda" },
  { key: "tax-id", name: "RUC destacado", detail: "Documento del negocio en primer plano" },
  { key: "detailed", name: "Detallado, con fotos", detail: "Más espacio para productos y piezas" },
  { key: "ticket-cards", name: "Para ticket, en fichas", detail: "Bloques compactos para térmica" },
  { key: "airy", name: "Aire", detail: "Separación amplia entre secciones" },
  { key: "full-color", name: "Color pleno", detail: "Acento de color más visible" },
  { key: "services", name: "Para servicios", detail: "Prioriza la descripción del trabajo" },
  { key: "ticket-compact", name: "Ticket al grano", detail: "Resumen compacto para 78 mm" },
  { key: "boutique", name: "Boutique", detail: "Jerarquía tipográfica elegante" },
  { key: "all-visible", name: "Todo a la vista", detail: "Muestra las piezas configuradas" },
];
const scenarios = ["Normal", "Crédito + detracción", "Pago dividido", "Retención", "Percepción", "Adelanto aplicado", "Anulado"];
const values = (record: ModuleRecord | undefined, key: string, fallback = "") => typeof record?.data[key] === "string" ? String(record.data[key]) : fallback;
const selection = (record: ModuleRecord | undefined, key: string) => Array.isArray(record?.data[key]) ? (record.data[key] as unknown[]).filter((value): value is number => typeof value === "number") : [];
function newDraft(documentType: PrintDocumentType, paper: Paper): Draft {
  return { name: `Diseño ${printDocumentLabels[documentType]} · ${paper}`, documentType, paper, templateKey: "classic", fontSize: "normal", color: "#544fc1", topMessage: "", detailMessage: "", freeText: "", businessLegend: "", footer: "Gracias por tu compra", showBankAccounts: true, showWalletQrs: false, bankAccountIds: [], walletMethodIds: [], images: ["", "", "", ""] };
}
function fromRecord(record: ModuleRecord | undefined, documentType: PrintDocumentType, paper: Paper): Draft {
  const base = newDraft(documentType, paper);
  if (!record) return base;
  const templateKey = templates.some(template => template.key === record.data.templateKey) ? record.data.templateKey as TemplateKey : "classic";
  const fontSize = ["small", "normal", "large"].includes(String(record.data.fontSize)) ? record.data.fontSize as Draft["fontSize"] : "normal";
  const images = Array.isArray(record.data.images) ? record.data.images.slice(0, 4).map(value => typeof value === "string" ? value : "") : [];
  return {
    ...base, id: record.id, name: values(record, "name", base.name),
    documentType: (values(record, "documentType", documentType) as PrintDocumentType), paper: (values(record, "paper", paper) as Paper),
    templateKey, fontSize, color: values(record, "color", base.color), topMessage: values(record, "topMessage"),
    detailMessage: values(record, "detailMessage"), freeText: values(record, "freeText"), businessLegend: values(record, "businessLegend"),
    footer: values(record, "footer", base.footer), showBankAccounts: typeof record.data.showBankAccounts === "boolean" ? record.data.showBankAccounts : true,
    showWalletQrs: record.data.showWalletQrs === true, bankAccountIds: selection(record, "bankAccountIds"),
    walletMethodIds: selection(record, "walletMethodIds"), images: [...images, ...Array(Math.max(0, 4 - images.length)).fill("")],
  };
}

export function PrintSettingsPage({ state, onAction }: Props) {
  const [documentType, setDocumentType] = useState<PrintDocumentType>("03");
  const [paper, setPaper] = useState<Paper>("A4");
  const [draft, setDraft] = useState<Draft>(() => newDraft("03", "A4"));
  const [previewRows, setPreviewRows] = useState(1);
  const [scenario, setScenario] = useState("Normal");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const branchName = state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal";
  const branchIdentity = state.records.find(record => record.module === "branches" && String(record.id) === state.activeBranchId && record.status !== "archived");
  const previewIdentity = {
    name: state.settings.name,
    document: state.settings.document,
    address: typeof branchIdentity?.data.address === "string" && branchIdentity.data.address.trim() ? branchIdentity.data.address : state.settings.address,
    phone: typeof branchIdentity?.data.phone === "string" && branchIdentity.data.phone.trim() ? branchIdentity.data.phone : state.settings.phone,
    code: typeof branchIdentity?.data.code === "string" ? branchIdentity.data.code : "PRINCIPAL",
  };
  const candidates = state.records.filter(record => record.module === "print-settings" && record.status !== "archived"
    && String(record.data.branchId || "main") === state.activeBranchId
    && String(record.data.documentType || "03") === documentType && String(record.data.paper || "A4") === paper);
  const current = candidates[0];
  const banks = state.records.filter(record => record.module === "banks" && record.status !== "archived");
  const wallets = state.records.filter(record => record.module === "payment-terms" && record.status === "active"
    && record.data.category === "Billetera digital" && record.data.qrAvailable === true);

  function chooseScope(nextType: PrintDocumentType, nextPaper: Paper) {
    const next = state.records.find(record => record.module === "print-settings" && record.status !== "archived"
      && String(record.data.branchId || "main") === state.activeBranchId
      && String(record.data.documentType || "03") === nextType && String(record.data.paper || "A4") === nextPaper);
    setDocumentType(nextType); setPaper(nextPaper); setDraft(fromRecord(next, nextType, nextPaper)); setError(""); setNotice("");
  }
  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(previous => ({ ...previous, [key]: value }));
  async function save() {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await onAction({ type: "module", module: "print-settings", operation: "save", ...(draft.id ? { id: draft.id } : {}), data: {
        name: draft.name, documentType: draft.documentType, paper: draft.paper, templateKey: draft.templateKey, fontSize: draft.fontSize,
        color: draft.color, topMessage: draft.topMessage, detailMessage: draft.detailMessage, freeText: draft.freeText,
        businessLegend: draft.businessLegend, footer: draft.footer, showBankAccounts: draft.showBankAccounts,
        showWalletQrs: draft.showWalletQrs, bankAccountIds: draft.bankAccountIds, walletMethodIds: draft.walletMethodIds, images: draft.images,
      } });
      if (result.record) setDraft(previous => ({ ...previous, id: result.record?.id }));
      setNotice("Diseño guardado para esta sucursal, comprobante y papel.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar el diseño."); }
    finally { setBusy(false); }
  }
  async function selectImage(index: number, event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]; event.currentTarget.value = "";
    if (!file) return;
    if (!/image\/(png|jpeg|webp)/i.test(file.type) || file.size > 150_000) { setError("Usa una imagen PNG, JPG o WebP de máximo 150 KB."); return; }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("No se pudo leer la imagen.")); reader.onerror = () => reject(new Error("No se pudo leer la imagen.")); reader.readAsDataURL(file); });
      setDraft(previous => ({ ...previous, images: previous.images.map((value, slot) => slot === index ? dataUrl : value) })); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo leer la imagen."); }
  }
  const templateName = templates.find(template => template.key === draft.templateKey)?.name || "Clásico";

  return <section className="print-settings-page">
    <header className="print-settings-heading"><div className="print-settings-heading-icon"><Printer size={22}/></div><div><p className="print-settings-eyebrow">Administración · Impresión</p><h1>Personaliza tus Comprobantes</h1><p>Configura una vista por sucursal, tipo de comprobante y papel. Los cambios afectan las nuevas impresiones locales.</p></div></header>
    <div className="panel print-settings-scope"><div><span>Sucursal activa</span><strong>{branchName}</strong></div><label className="field">Comprobante<select value={documentType} onChange={event => chooseScope(event.target.value as PrintDocumentType, paper)}>{(["01", "03", "07", "08", "77", "88"] as PrintDocumentType[]).map(type => <option key={type} value={type}>{printDocumentLabels[type]}</option>)}</select></label><label className="field">Papel<select value={paper} onChange={event => chooseScope(documentType, event.target.value as Paper)}><option>A4</option><option>Ticket 78 mm</option></select></label></div>
    <div className="print-settings-layout">
      <div className="print-settings-editor">
        <section className="panel print-settings-section"><div className="print-settings-section-heading"><div><h2>Plantillas</h2><p>Elige una base y ajusta el contenido debajo.</p></div><span>{current ? "Diseño guardado" : "Sin diseño propio todavía"}</span></div><div className="print-settings-templates">{templates.map(template => <button type="button" key={template.key} className={`print-template ${draft.templateKey === template.key ? "selected" : ""}`} onClick={() => { update("templateKey", template.key); if (!draft.id) update("name", `${template.name} · ${printDocumentLabels[documentType]} · ${paper}`); }}><span className={`print-template-swatch template-${template.key}`}><i/><i/><i/></span><strong>{template.name}</strong><small>{template.detail}</small>{draft.templateKey === template.key && <Check size={16}/>}</button>)}</div></section>

        <section className="panel print-settings-section"><div className="print-settings-section-heading"><div><h2>Apariencia y piezas</h2><p>Activa textos, medios de pago y recursos propios.</p></div></div><div className="print-settings-form-grid">
          <label className="field">Nombre del diseño<input value={draft.name} maxLength={120} onChange={event => update("name", event.target.value)}/></label>
          <label className="field">Tamaño de letra<select value={draft.fontSize} onChange={event => update("fontSize", event.target.value as Draft["fontSize"])}><option value="small">Chica</option><option value="normal">Normal</option><option value="large">Grande</option></select></label>
          <label className="field">Color principal<input type="color" value={draft.color || "#544fc1"} onChange={event => update("color", event.target.value)}/></label>
          <label className="field">Mensaje superior<textarea rows={2} maxLength={1000} value={draft.topMessage} onChange={event => update("topMessage", event.target.value)}/></label>
          <label className="field">Mensaje después del detalle<textarea rows={2} maxLength={1000} value={draft.detailMessage} onChange={event => update("detailMessage", event.target.value)}/></label>
          <label className="field">Texto libre<textarea rows={2} maxLength={2000} value={draft.freeText} onChange={event => update("freeText", event.target.value)}/></label>
          <label className="field">Leyenda del negocio<textarea rows={2} maxLength={1000} value={draft.businessLegend} onChange={event => update("businessLegend", event.target.value)}/></label>
          <label className="field">Mensaje al pie<textarea rows={2} maxLength={1000} value={draft.footer} onChange={event => update("footer", event.target.value)}/></label>
        </div>
          <label className="print-settings-toggle"><input type="checkbox" checked={draft.showBankAccounts} onChange={event => update("showBankAccounts", event.target.checked)}/><span><strong>Mostrar cuentas bancarias</strong><small>Selecciona qué cuentas activas aparecen en el comprobante.</small></span></label>
          {draft.showBankAccounts && <div className="print-settings-choices">{banks.map(bank => <label key={bank.id}><input type="checkbox" checked={draft.bankAccountIds.includes(bank.id)} onChange={event => update("bankAccountIds", event.target.checked ? [...draft.bankAccountIds, bank.id] : draft.bankAccountIds.filter(id => id !== bank.id))}/><span><strong>{String(bank.data.bank || "Banco")} · {String(bank.data.currency || "PEN")}</strong><small>{String(bank.data.holder || "")} · termina en {String(bank.data.account || "").slice(-4)}</small></span></label>)}{!banks.length && <p className="muted">Aún no hay cuentas activas. Agrégalas en Bancos.</p>}{banks.length > 0 && !draft.bankAccountIds.length && <p className="muted">Sin selección: se imprimen todas las cuentas activas guardadas con la venta.</p>}</div>}
          <label className="print-settings-toggle"><input type="checkbox" checked={draft.showWalletQrs} onChange={event => update("showWalletQrs", event.target.checked)}/><span><strong>Mostrar QR de billeteras</strong><small>QR del diseño impreso; independiente del QR que se muestra en el POS.</small></span></label>
          {draft.showWalletQrs && <div className="print-settings-choices">{wallets.map(wallet => <label key={wallet.id}><input type="checkbox" checked={draft.walletMethodIds.includes(wallet.id)} onChange={event => update("walletMethodIds", event.target.checked ? [...draft.walletMethodIds, wallet.id] : draft.walletMethodIds.filter(id => id !== wallet.id))}/><span><strong>{String(wallet.data.name || "Billetera")}</strong><small>{String(wallet.data.holder || wallet.data.walletBrand || "")} · QR activo</small></span></label>)}{!wallets.length && <p className="muted">No hay billeteras activas con QR cargado.</p>}{wallets.length > 3 && <p className="muted">Puedes seleccionar hasta tres QR.</p>}</div>}
        </section>

        <section className="panel print-settings-section"><div className="print-settings-section-heading"><div><h2>Imágenes propias</h2><p>Agrega hasta cuatro imágenes PNG, JPG o WebP; máximo 150 KB cada una.</p></div></div><div className="print-settings-images">{draft.images.map((image, index) => <label className="print-settings-image" key={index}><span>Imagen {index + 1}</span>{image ? <Image src={image} alt={`Vista previa de imagen ${index + 1}`} width={180} height={110} unoptimized/> : <span className="print-settings-image-empty"><FileImage size={23}/>Sin imagen</span>}<span className="print-settings-image-actions"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => void selectImage(index, event)}/>{image && <button type="button" className="btn small" onClick={() => update("images", draft.images.map((value, slot) => slot === index ? "" : value))}><Trash2 size={14}/> Quitar</button>}</span></label>)}</div></section>
      </div>

      <aside className="print-settings-preview-column"><div className="panel print-preview-controls"><strong>Vista previa</strong><label className="field">Cantidad de productos<select value={previewRows} onChange={event => setPreviewRows(Number(event.target.value))}><option value={1}>1 producto</option><option value={4}>4 productos</option><option value={40}>40 productos</option></select></label><label className="field">Escenario<select value={scenario} onChange={event => setScenario(event.target.value)}>{scenarios.map(value => <option key={value}>{value}</option>)}</select></label><p className="muted">Simulación visual; no modifica una venta.</p></div>
        <div className={`print-preview-paper template-${draft.templateKey} font-${draft.fontSize} ${draft.paper === "Ticket 78 mm" ? "is-ticket" : ""}`} style={{ "--print-preview-accent": draft.color || "#544fc1" } as CSSProperties}>
          {draft.images.some(Boolean) && <div className="print-preview-images">{draft.images.filter(Boolean).map((image, index) => <Image key={`${index}-${image.slice(-12)}`} src={image} alt="Imagen del diseño" width={90} height={56} unoptimized/>)}</div>}
          {draft.topMessage && <p className="print-preview-message">{draft.topMessage}</p>}
          <header><span>{previewIdentity.name || "Tu negocio"}</span><strong>{printDocumentLabels[documentType].toUpperCase()}</strong><small>{previewIdentity.document ? `RUC ${previewIdentity.document}` : "RUC / documento del negocio"}</small>{previewIdentity.address && <small>{previewIdentity.address}</small>}{previewIdentity.phone && <small>Tel. {previewIdentity.phone}</small>}{state.activeBranchId !== "main" && <small>{branchName} · {previewIdentity.code}</small>}</header>
          <div className="print-preview-number">F001-00000001 {scenario === "Anulado" ? <strong className="print-preview-cancelled">ANULADO</strong> : <small>{scenario}</small>}</div>
          <div className="print-preview-client"><span>Cliente de ejemplo</span><span>Fecha · Hoy</span></div>
          <div className="print-preview-lines"><div className="print-preview-table-head"><span>Descripción</span><span>Cant.</span><span>Total</span></div>{Array.from({ length: previewRows }, (_, index) => <div className="print-preview-row" key={index}><span>{index === 0 ? "Producto de ejemplo" : `Artículo ${index + 1}`}</span><span>1</span><span>S/ 25.00</span></div>)}</div>
          {draft.detailMessage && <p className="print-preview-message">{draft.detailMessage}</p>}
          <div className="print-preview-total"><span>Total</span><strong>S/ {(25 * previewRows).toFixed(2)}</strong></div>
          {scenario === "Crédito + detracción" && <p className="print-preview-payment">Crédito · Detracción de ejemplo: S/ 2.00</p>}
          {scenario === "Pago dividido" && <p className="print-preview-payment">Efectivo S/ 10.00 · Tarjeta S/ {(25 * previewRows - 10).toFixed(2)}</p>}
          {scenario === "Retención" && <p className="print-preview-payment">Retención de ejemplo: S/ 2.00</p>}
          {scenario === "Percepción" && <p className="print-preview-payment">Percepción de ejemplo: S/ 2.00</p>}
          {scenario === "Adelanto aplicado" && <p className="print-preview-payment">Adelanto S/ 10.00 · Saldo S/ {(Math.max(0, 25 * previewRows - 10)).toFixed(2)}</p>}
          {draft.freeText && <p className="print-preview-message">{draft.freeText}</p>}{draft.businessLegend && <p className="print-preview-legend">{draft.businessLegend}</p>}
          {draft.showBankAccounts && draft.bankAccountIds.length > 0 && <p className="print-preview-payment">{draft.bankAccountIds.length} cuenta(s) seleccionada(s)</p>}
          {draft.showWalletQrs && draft.walletMethodIds.length > 0 && <p className="print-preview-payment">{draft.walletMethodIds.length} QR seleccionado(s)</p>}
          {draft.footer && <footer>{draft.footer}</footer>}
          <small className="print-preview-template-name">{templateName} · {draft.paper}</small>
        </div>
      </aside>
    </div>
    {error && <p className="error print-settings-feedback" role="alert">{error}</p>}{notice && <p className="success-message print-settings-feedback" role="status">{notice}</p>}
    <div className="print-settings-savebar"><span className="muted">Cada diseño se guarda para el tipo y papel elegidos.</span><button type="button" className="btn primary" disabled={busy} onClick={() => void save()}><Save size={16}/>{busy ? "Guardando…" : current ? "Guardar cambios" : "Guardar diseño"}</button></div>
  </section>;
}
