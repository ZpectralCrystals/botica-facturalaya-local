"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { Archive, ArrowUpRight, Globe2, Link2, Package, Plus, RotateCcw, Search, Store } from "lucide-react";
import type { AppState, DispatchAction, JsonValue, ModuleRecord } from "@/lib/domain";
import { moneyInCurrency } from "@/lib/domain";
import { statusLabels } from "@/lib/module-config";
import styles from "./catalog-web.module.css";

type Props = { state: AppState; onAction: DispatchAction };
const slugify = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
const textValue = (record: ModuleRecord | null, key: string) => String(record?.data[key] ?? "");
const idsOf = (record: ModuleRecord | null) => Array.isArray(record?.data.productIds) ? record.data.productIds.filter((value): value is number => typeof value === "number") : [];

export function CatalogWeb({ state, onAction }: Props) {
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [editor, setEditor] = useState<ModuleRecord | "new" | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const activeProducts = state.products.filter(product => product.active && !product.exchangeProduct);
  const catalogProducts = state.products.filter(product => !product.exchangeProduct);
  const records = useMemo(() => state.records.filter(item => item.module === "catalog" && (item.status === "archived") === archived).filter(item => `${item.data.name || ""} ${item.data.slug || ""} ${item.status}`.toLowerCase().includes(query.toLowerCase())), [state.records, archived, query]);

  async function updateRecord(record: ModuleRecord, operation: "archive" | "restore" | "transition", status?: string) {
    setBusyId(record.id); setError(""); setNotice("");
    try {
      await onAction({ type: "module", module: "catalog", operation, id: record.id, ...(status ? { status } : {}) });
      setNotice(operation === "archive" ? "Catálogo archivado." : operation === "restore" ? "Catálogo restaurado." : status === "active" ? "Catálogo publicado." : "Catálogo pausado.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo actualizar el catálogo."); }
    finally { setBusyId(null); }
  }

  return <section className={styles.manager}>
    <header className={styles.heading}>
      <div className={styles.headingIcon}><Store size={24}/></div>
      <div><p className={styles.eyebrow}>Inventario · sucursal activa</p><h1>Mis catálogos</h1><p>Tus clientes ven tus productos desde el celular, con precios siempre al día, y te piden por WhatsApp.</p></div>
      <button className="btn primary" type="button" disabled={!activeProducts.length} onClick={() => { setError(""); setEditor("new"); }}><Plus size={17}/> Nuevo catálogo</button>
    </header>
    {!activeProducts.length && <div className={styles.notice}><Package size={18}/><span>Activa al menos un producto para crear un catálogo.</span><Link href="/sys/inventarioproducto/index">Abrir inventario <ArrowUpRight size={15}/></Link></div>}
    {notice && <p className="success-message" role="status">{notice}</p>}{error && <p className="error" role="alert">{error}</p>}
    <div className={styles.toolbar}>
      <label className={styles.search}><Search size={17}/><input aria-label="Buscar catálogos" placeholder="Buscar catálogo o enlace…" value={query} onChange={event => setQuery(event.target.value)}/></label>
      <button type="button" className={`btn ${archived ? "selected" : ""}`} onClick={() => { setArchived(value => !value); setError(""); setNotice(""); }}>{archived ? <RotateCcw size={16}/> : <Archive size={16}/>} {archived ? "Volver a catálogos" : "Ver archivados"}</button>
      <span>{records.length} {records.length === 1 ? "catálogo" : "catálogos"}</span>
    </div>
    {records.length ? <div className={styles.grid}>{records.map(record => {
      const selectedIds = idsOf(record);
      const selectedCount = selectedIds.filter(productId => activeProducts.some(product => product.id === productId)).length;
      const slug = textValue(record, "slug");
      return <article className={styles.card} key={record.id}>
        <div className={styles.cardTop}><span className={`${styles.status} ${record.status === "active" ? styles.published : ""}`}><i/>{statusLabels[record.status] || record.status}</span><small>#{record.id}</small></div>
        <h2>{textValue(record, "name") || "Catálogo"}</h2>
        <p className={styles.description}>{textValue(record, "description") || "Sin descripción"}</p>
        <div className={styles.cardMeta}><span><Package size={15}/>{selectedCount} productos activos</span><span><Link2 size={15}/>/catalog/{slug}</span></div>
        <div className={styles.cardActions}>
          {record.status === "active" && <Link className="btn" href={`/catalog/${encodeURIComponent(slug)}`} target="_blank"><Globe2 size={16}/> Ver catálogo</Link>}
          {!archived && <button type="button" className="btn" disabled={busyId === record.id} onClick={() => { setError(""); setEditor(record); }}>Editar</button>}
          {!archived && <button type="button" className="btn primary" disabled={busyId === record.id} onClick={() => void updateRecord(record, "transition", record.status === "active" ? "draft" : "active")}>{record.status === "active" ? "Pausar" : "Publicar"}</button>}
          {archived ? <button type="button" className="btn" disabled={busyId === record.id} onClick={() => void updateRecord(record, "restore")}><RotateCcw size={15}/> Restaurar</button> : <button type="button" className="btn" disabled={busyId === record.id} onClick={() => void updateRecord(record, "archive")}><Archive size={15}/> Archivar</button>}
        </div>
      </article>;
    })}</div> : <div className={styles.empty}><span><Store size={28}/></span><h2>{archived ? "No hay catálogos archivados" : query ? "No encontramos resultados" : "Aún no tienes catálogos"}</h2><p>{archived ? "Los catálogos que archives aparecerán aquí y se pueden restaurar." : query ? "Prueba otro nombre o enlace." : "Crea un catálogo, elige productos activos y compártelo con tus clientes."}</p>{!archived && !query && activeProducts.length > 0 && <button className="btn primary" type="button" onClick={() => setEditor("new")}><Plus size={16}/> Crear mi primer catálogo</button>}</div>}
    {editor && <CatalogEditor key={editor === "new" ? "new" : editor.id} record={editor === "new" ? null : editor} products={catalogProducts} categories={state.categories} onAction={onAction} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); setError(""); setNotice(editor === "new" ? "Catálogo creado como borrador." : "Catálogo actualizado."); }}/ >}
  </section>;
}

function CatalogEditor({ record, products, categories, onAction, onClose, onSaved }: { record: ModuleRecord | null; products: AppState["products"]; categories: AppState["categories"]; onAction: DispatchAction; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(textValue(record, "name"));
  const [slug, setSlug] = useState(textValue(record, "slug"));
  const [slugEdited, setSlugEdited] = useState(Boolean(record));
  const [description, setDescription] = useState(textValue(record, "description"));
  const [whatsapp, setWhatsapp] = useState(textValue(record, "whatsapp"));
  const [productIds, setProductIds] = useState<number[]>(idsOf(record));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const activeSlugLocked = record?.status === "active";
  const activeSelectionCount = productIds.filter(id => products.some(product => product.id === id && product.active)).length;
  const toggleProduct = (productId: number) => setProductIds(current => current.includes(productId) ? current.filter(id => id !== productId) : [...current, productId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const data: Record<string, JsonValue> = { name: name.trim(), slug: slugify(slug), description: description.trim(), whatsapp: whatsapp.trim(), productIds };
    try { await onAction({ type: "module", module: "catalog", operation: "save", ...(record ? { id: record.id } : {}), data }); onSaved(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar el catálogo."); }
    finally { setBusy(false); }
  }

  return <div className={styles.overlay}>
    <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="catalog-editor-title">
      <header className={styles.dialogHeader}><div><p className={styles.eyebrow}>{record ? "Editar catálogo" : "Nuevo catálogo"}</p><h2 id="catalog-editor-title">Configura tu enlace</h2></div><button type="button" className="icon-button" aria-label="Cerrar" disabled={busy} onClick={onClose}>×</button></header>
      <form onSubmit={submit}>
        <div className={styles.formBody}>
          {error && <p className="error" role="alert">{error}</p>}
          <label className="field">Nombre del catálogo<input autoFocus required maxLength={120} value={name} onChange={event => { const next = event.target.value; setName(next); if (!slugEdited) setSlug(slugify(next)); }}/></label>
          <label className="field">Enlace público<div className={styles.slugField}><span>/catalog/</span><input required maxLength={80} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={slug} disabled={activeSlugLocked} onChange={event => { setSlugEdited(true); setSlug(event.target.value.toLowerCase()); }}/></div><small>Solo letras sin tilde, números y guiones. El enlace no se puede cambiar publicado.</small></label>
          <label className="field">WhatsApp con código de país<input required type="tel" maxLength={30} placeholder="+51 999 999 999" value={whatsapp} onChange={event => setWhatsapp(event.target.value)}/><small>Se usará para abrir una consulta con el producto elegido. No se envían mensajes automáticamente.</small></label>
          <label className="field">Descripción<textarea maxLength={2000} rows={3} value={description} onChange={event => setDescription(event.target.value)} placeholder="Cuéntales a tus clientes sobre este catálogo…"/></label>
          <fieldset className={styles.productPicker}><legend>Productos del catálogo ({productIds.length})</legend>{products.map(product => { const selected = productIds.includes(product.id); return <label className={styles.productOption} key={product.id}><input type="checkbox" checked={selected} disabled={!product.active && !selected} onChange={() => toggleProduct(product.id)}/><span><strong>{product.name}</strong><small>{product.brand || "Sin marca"}{product.categoryId ? ` · ${categories.find(category => category.id === product.categoryId)?.name || ""}` : ""} · {product.unit}{!product.active ? " · Inactivo: quítalo para guardar" : ""}</small></span><b>{moneyInCurrency(product.price, product.priceCurrency || "PEN")}</b></label>; })}{!products.length && <p className="muted">No hay productos activos disponibles.</p>}</fieldset>
        </div>
        <footer className={styles.dialogFooter}><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button><button type="submit" className="btn primary" disabled={busy || !activeSelectionCount}>{busy ? "Guardando…" : record ? "Guardar cambios" : "Guardar borrador"}</button></footer>
      </form>
    </section>
  </div>;
}
