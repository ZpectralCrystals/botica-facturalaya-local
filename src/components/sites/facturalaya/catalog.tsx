"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { Archive, ArrowDownToLine, ArrowRightLeft, ArrowUpFromLine, BarChart3, Check, ChevronLeft, ChevronRight, Columns3, Download, FileSpreadsheet, History, Layers, Package, Pencil, Plus, RotateCcw, Search, Sparkles, Tag, Trash2, UserRound, Users, X } from "lucide-react";
import { money, moneyInCurrency, parseProductTaxType, productDetractionOptions, productTaxTypeIsTaxed, productTaxTypeOptions, type AppState, type Category, type Client, type ClientCustomFieldDefinition, type ClientCustomFieldType, type ClientInput, type Currency, type DispatchAction, type InventoryAuditEntry, type Product, type ProductCustomFieldDefinition, type ProductCustomFieldTemplate, type ProductCustomFieldType, type ProductCustomFieldValue, type ProductInput, type ProductPresentation, type ProductPriceOption, type TaxType } from "@/lib/domain";
import { UbigeoSelector } from "./ubigeo-selector";
import "./catalog.css";
import "./catalog-presentations.css";

interface CatalogProps { state: AppState; onAction: DispatchAction }
const clientTypeSourceCodes: Record<Client["documentType"], string> = { DNI: "1", RUC: "6", CE: "4", Pasaporte: "7", Otro: "A", "Sin documento": "0" };
const clientDocumentOptions: { code: string; label: string; documentType: Client["documentType"] }[] = [
  { code: "6", label: "RUC · R.U.C.", documentType: "RUC" },
  { code: "1", label: "DNI · D.N.I.", documentType: "DNI" },
  { code: "4", label: "Carnet de extranjería", documentType: "CE" },
  { code: "7", label: "Pasaporte", documentType: "Pasaporte" },
  { code: "0", label: "Sin documento", documentType: "Sin documento" },
  { code: "A", label: "Cédula diplomática", documentType: "Otro" },
  { code: "B", label: "Identificación de país de residencia", documentType: "Otro" },
  { code: "C", label: "TIN", documentType: "Otro" },
  { code: "D", label: "IN", documentType: "Otro" },
];
type ProductFieldPreset = { id: string; name: string; fields: { id: string; name: string; type: ProductCustomFieldType; options?: string[] }[] };
const productFieldPresets: ProductFieldPreset[] = [
  { id: "motos", name: "Motos y repuestos", fields: [
    { id: "motor", name: "Serie del motor", type: "text" }, { id: "chasis", name: "Chasis", type: "text" },
    { id: "anio", name: "Año de fabricación", type: "number" }, { id: "color", name: "Color", type: "select", options: ["Negro", "Rojo", "Azul"] },
    { id: "tarjeta", name: "Tarjeta de propiedad", type: "attachment" }, { id: "compatibilidad", name: "Compatibilidad", type: "longText" },
  ] },
  { id: "farmacia", name: "Farmacia", fields: [
    { id: "laboratorio", name: "Laboratorio", type: "text" }, { id: "principio-activo", name: "Principio activo", type: "text" },
    { id: "registro-sanitario", name: "Registro sanitario", type: "text" }, { id: "vias", name: "Vías de administración", type: "multiSelect", options: ["Oral", "Inyectable", "Tópica"] },
    { id: "alternativos", name: "Medicamentos alternativos", type: "productRelation" }, { id: "receta", name: "¿Requiere receta?", type: "boolean" },
  ] },
  { id: "ropa", name: "Ropa y calzado", fields: [
    { id: "talla", name: "Talla", type: "select", options: ["S", "M", "L"] }, { id: "color", name: "Color", type: "select", options: ["Negro", "Blanco", "Azul"] },
    { id: "material", name: "Material", type: "text" }, { id: "temporada", name: "Temporada", type: "select", options: ["Verano", "Invierno", "Todo el año"] },
  ] },
  { id: "ferreteria", name: "Ferretería", fields: [
    { id: "medida", name: "Medida", type: "text" }, { id: "material", name: "Material", type: "text" },
    { id: "ubicacion", name: "Ubicación en almacén", type: "text" }, { id: "ficha", name: "Ficha técnica", type: "attachment" },
  ] },
  { id: "celulares", name: "Celulares", fields: [
    { id: "imei-1", name: "IMEI 1", type: "text" }, { id: "imei-2", name: "IMEI 2", type: "text" }, { id: "serie", name: "N° de serie", type: "text" },
    { id: "color", name: "Color", type: "select", options: ["Negro", "Azul", "Verde"] }, { id: "capacidad", name: "Capacidad", type: "select", options: ["64 GB / 3 GB", "64 GB / 4 GB", "128 GB / 4 GB"] },
    { id: "condicion", name: "Condición", type: "select", options: ["Nuevo", "Seminuevo", "Exhibición"] }, { id: "garantia", name: "Garantía", type: "select", options: ["3 meses", "6 meses", "12 meses"] },
    { id: "dua", name: "DUA", type: "text" }, { id: "certificado", name: "Certificado de garantía", type: "attachment" },
  ] },
  { id: "tecnologia", name: "Tecnología", fields: [
    { id: "modelo", name: "Modelo", type: "text" }, { id: "capacidad", name: "Capacidad", type: "text" },
    { id: "color", name: "Color", type: "select", options: ["Negro", "Blanco", "Azul"] }, { id: "garantia", name: "Meses de garantía", type: "number" },
  ] },
  { id: "otros", name: "Otros", fields: [
    { id: "ubicacion", name: "Ubicación en almacén", type: "text" }, { id: "codigo-proveedor", name: "Código del proveedor", type: "text" },
    { id: "pais", name: "País de origen", type: "text" }, { id: "garantia", name: "¿Tiene garantía?", type: "boolean" },
  ] },
];
const instantiateProductPreset = (preset: ProductFieldPreset): ProductCustomFieldDefinition[] => preset.fields.map(field => ({ id: `preset:${preset.id}:${field.id}`, name: field.name, type: field.type, options: [...(field.options || [])], searchable: field.type !== "attachment", required: false, showAtSale: false }));
const units = ["Unidades", "Blister", "Cajas", "Cápsula", "Frasco", "Tableta", "Sobre", "Tubo", "Paquete", "Bolsa", "Botella", "Kilogramos", "Litros", "Servicio", "Arroba", "Balde", "Bandeja", "Barriles", "Bobinas", "Botellas", "Cajetilla", "Cajon", "Cartones", "Centimetro cuadrado", "Centimetro cubico", "Centimetro lineal", "Ciento", "Cilindro", "Conos", "Dispensador", "Displey", "Docena", "Docena por 10**6", "Dosis", "Estuche", "Fardo", "Galon ingles (4,545956l)", "Galones", "Gramos", "Gruesa", "Hectolitro", "Hoja", "Jabas", "Jeringa", "Juegos", "Kilogramoss", "Kilometro", "Kilovatio hora", "Kit", "Latas", "Libras", "Media arroba", "Media bolsa", "Media caja", "Media docena", "Media gruesa", "Media java", "Medio ciento", "Medio displey", "Medio millar", "Medio paquete", "Medio saco", "Megawatt hora", "Metro", "Metro cuadrado", "Metro cubico", "Metro lineal", "Metros cuadrados", "Metros cubicos", "Miligramos", "Mililitro", "Milimetro", "Milimetro cuadrado", "Milimetro cubico", "Millares", "Millon de unidades", "Onzas", "Pack", "Paletas", "Par", "Pie cuadrado", "Pies", "Pies cuadrados", "Pies cubicos", "Pieza", "Piezas", "Placas", "Plancha", "Plato", "Pliego", "Pomo", "Porcion", "Pote", "Pulgadas", "Resma", "Rollo", "Sachet", "Saco", "Set", "Sixpak", "Tambor", "Taper", "Tira", "Tonelada", "Tonelada corta", "Tonelada larga", "Toneladas", "Toneladas cortas", "Toneladas largas", "Tubos", "Varilla", "Vaso", "X3", "Yarda", "Yarda cuadrada"];
const clientColumnOptions: [string, string][] = [
  ["document", "Documento"], ["code", "Código interno"], ["id", "ID local"], ["address", "Dirección"],
  ["district", "Distrito (UBIGEO)"], ["email", "Correo electrónico"],
  ["phone", "Celular"], ["landline", "Teléfono fijo"], ["notes", "Notas"],
  ["createdAt", "Fecha de registro"], ["status", "Estado"],
];
type LegacyProductColumn = "createdAt" | "id" | "code" | "warehouseId" | "warehouseName" | "categoryId" | "categoryName" | "name" | "unitId" | "unit" | "taxTypeId" | "taxType" | "averageCost" | "valuedStock" | "cost" | "currency" | "price" | "note" | "stock" | "minStock" | "icbper" | "multiplePrices" | "expiresAt" | "brand" | "weightKg" | "action";
const legacyProductColumns: { key: LegacyProductColumn; label: string }[] = [
  { key: "createdAt", label: "Fecha Registro" }, { key: "id", label: "ID" }, { key: "code", label: "CÓDIGO" },
  { key: "warehouseId", label: "ID Almacén" }, { key: "warehouseName", label: "Sucursal/Almacén" },
  { key: "categoryId", label: "ID Categ." }, { key: "categoryName", label: "Nom. Categ." },
  { key: "name", label: "Producto/Servicio" }, { key: "unitId", label: "ID Unidad" }, { key: "unit", label: "Unidad" },
  { key: "taxTypeId", label: "ID TipoAfec.IGV" }, { key: "taxType", label: "TipoAfec.IGV" },
  { key: "averageCost", label: "Costo Promedio" }, { key: "valuedStock", label: "Stock Valorizado" }, { key: "cost", label: "Costo" },
  { key: "currency", label: "Cod Moneda" }, { key: "price", label: "Precio Venta" }, { key: "note", label: "Nota" },
  { key: "stock", label: "Stock" }, { key: "minStock", label: "Stock Mínimo" }, { key: "icbper", label: "ICBPER" },
  { key: "multiplePrices", label: "MultiPrecio" }, { key: "expiresAt", label: "Vencimiento" }, { key: "brand", label: "Marca" },
  { key: "weightKg", label: "Peso" }, { key: "action", label: "Acción" },
];
type LegacyProductSort = { key: LegacyProductColumn; direction: "asc" | "desc" };
function legacyProductSortValue(product: Product, key: LegacyProductColumn, categories: Category[]) {
  switch (key) {
    case "createdAt": case "unitId": return "";
    case "id": return product.id;
    case "code": return product.code;
    case "warehouseId": case "warehouseName": return "";
    case "categoryId": return product.categoryId || 0;
    case "categoryName": return categories.find(category => category.id === product.categoryId)?.name || "";
    case "name": return product.name;
    case "unit": return product.unit;
    case "taxTypeId": case "taxType": return product.taxType;
    case "averageCost": case "cost": return product.cost;
    case "valuedStock": return product.cost * product.stock;
    case "currency": return product.priceCurrency || "PEN";
    case "price": return product.price;
    case "note": return product.notes;
    case "stock": return product.stock;
    case "minStock": return product.minStock;
    case "icbper": return product.icbper ? 1 : 0;
    case "multiplePrices": return product.multiplePrices ? 1 : 0;
    case "expiresAt": return product.batches.filter(batch => batch.stock > 0).map(batch => batch.expiresAt).sort()[0] || "";
    case "brand": return product.brand;
    case "weightKg": return product.weightKg || 0;
    case "action": return "";
  }
}
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "No se pudo completar la operación. Intenta otra vez.";
function productCustomValueText(product: Product, field: ProductCustomFieldDefinition, products: Product[]) {
  const value = product.customValues?.[field.id];
  if (field.type === "productRelation" && Array.isArray(value)) return value.map(id => products.find(item => String(item.id) === id)?.name || `Producto #${id}`).join(" ");
  return Array.isArray(value) ? value.join(" ") : value ?? "";
}
const quantityText = (value: number) => new Intl.NumberFormat("es-PE", { maximumFractionDigits: 3 }).format(value);
const localDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function generateClientCode(existingClients: Client[]) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const existingCodes = new Set(existingClients.map(client => client.code?.trim().toLocaleUpperCase()).filter(Boolean));
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = [...window.crypto.getRandomValues(new Uint8Array(10))].map(byte => alphabet[byte % alphabet.length]).join("");
    if (!existingCodes.has(code)) return code;
  }
  throw new Error("No se pudo generar un código único. Inténtalo otra vez.");
}

function CatalogDialog({ title, onClose, children, drawer = false, small = false }: { title: string; onClose: () => void; children: ReactNode; drawer?: boolean; small?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    dialog?.showModal();
    return () => { dialog?.close(); if (previous instanceof HTMLElement) previous.focus(); };
  }, []);
  return <dialog ref={ref} aria-labelledby={id} className={`catalog-dialog ${drawer ? "catalog-drawer" : ""} ${small ? "catalog-dialog-small" : ""}`} onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="catalog-dialog-heading"><h2 id={id}>{title}</h2><button type="button" className="catalog-icon-button" aria-label="Cerrar" onClick={onClose}><X size={19} /></button></header>
    {children}
  </dialog>;
}

function Field({ label, children, wide = false, hint }: { label: string; children: ReactNode; wide?: boolean; hint?: string }) {
  return <label className={`catalog-field ${wide ? "catalog-field-wide" : ""}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

function SearchBox({ value, onChange, placeholder, inputRef }: { value: string; onChange: (value: string) => void; placeholder: string; inputRef?: React.RefObject<HTMLInputElement | null> }) {
  return <label className="catalog-search"><Search size={17} /><input ref={inputRef} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={placeholder} />{value && <button type="button" aria-label="Limpiar búsqueda" onClick={() => onChange("")}><X size={15} /></button>}</label>;
}

function ProductCustomFieldsDialog({ state, onAction, onClose }: CatalogProps & { onClose: () => void }) {
  const [fields, setFields] = useState<ProductCustomFieldDefinition[]>(() => state.settings.productCustomFields || []);
  const [templates, setTemplates] = useState<ProductCustomFieldTemplate[]>(() => state.settings.productCustomFieldTemplates || []);
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function update<K extends keyof ProductCustomFieldDefinition>(index: number, key: K, value: ProductCustomFieldDefinition[K]) {
    setFields(current => current.map((field, row) => row === index ? { ...field, [key]: value } : field));
  }
  function addField() {
    setFields(current => [...current, { id: crypto.randomUUID(), name: "", type: "text", options: [], searchable: true, required: false, showAtSale: false }]);
  }
  function addPreset() {
    const preset = productFieldPresets.find(item => item.id === selectedPresetId);
    if (!preset) return;
    const currentIds = new Set(fields.map(field => field.id));
    const additions = instantiateProductPreset(preset).filter(field => !currentIds.has(field.id));
    if (!additions.length) { setError(`Los campos de «${preset.name}» ya están incluidos.`); return; }
    if (fields.length + additions.length > 30) { setError("El rubro supera el límite de 30 campos. Quita algunos campos antes de añadirlo."); return; }
    setFields(current => [...current, ...additions]); setError("");
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await onAction({ type: "saveProductCustomFields", fields }); onClose(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  async function saveTemplate() {
    const name = templateName.trim();
    if (!name) { setError("Escribe el nombre de la plantilla."); return; }
    const next = [...templates, { id: crypto.randomUUID(), name, fields: fields.map(field => ({ ...field, options: [...field.options] })) }];
    setBusy(true); setError("");
    try {
      await onAction({ type: "saveProductCustomFieldTemplates", templates: next });
      setTemplates(next); setSelectedTemplateId(next.at(-1)!.id); setTemplateName("");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  async function deleteTemplate() {
    const next = templates.filter(template => template.id !== selectedTemplateId);
    if (next.length === templates.length) return;
    setBusy(true); setError("");
    try {
      await onAction({ type: "saveProductCustomFieldTemplates", templates: next });
      setTemplates(next); setSelectedTemplateId("");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  function applyTemplate() {
    const template = templates.find(item => item.id === selectedTemplateId);
    if (!template) return;
    if (fields.length && !window.confirm(`Reemplazar la configuración actual por «${template.name}»? Los datos de productos se conservarán cuando coincida el identificador de campo.`)) return;
    setFields(template.fields.map(field => ({ ...field, options: [...field.options] })));
    setError("");
  }
  const types: [ProductCustomFieldType, string][] = [["text", "Texto corto"], ["longText", "Texto largo"], ["number", "Número"], ["select", "Lista de opciones"], ["multiSelect", "Varias opciones"], ["productRelation", "Otros productos relacionados"], ["boolean", "Sí o No"], ["date", "Fecha"], ["attachment", "Adjunto"]];
  return <CatalogDialog title="Campos personalizados" onClose={() => !busy && onClose()}>
    <form onSubmit={save}><div className="catalog-dialog-body catalog-form-stack">
      <p className="muted">Define datos propios del negocio para cada producto. Los campos buscables se incluyen en las búsquedas; los marcados para venta salen en el comprobante local.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <fieldset className="catalog-custom-template-panel"><legend>Plantillas por rubro</legend>
        <div className="catalog-form-grid"><Field label="Rubro predefinido"><select value={selectedPresetId} onChange={event => setSelectedPresetId(event.target.value)}><option value="">Selecciona un rubro</option>{productFieldPresets.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}</select></Field><div className="catalog-custom-template-actions"><button type="button" className="btn" disabled={busy || !selectedPresetId || fields.length >= 30} onClick={addPreset}>Añadir campos del rubro</button></div></div>
        <p className="muted">Añade campos al esquema actual. Los valores de opciones son ejemplos observados y se pueden editar antes de guardar.</p>
      </fieldset>
      <fieldset className="catalog-custom-template-panel"><legend>Plantillas reutilizables</legend>
        <div className="catalog-form-grid"><Field label="Plantilla guardada"><select value={selectedTemplateId} onChange={event => setSelectedTemplateId(event.target.value)}><option value="">Selecciona una plantilla</option>{templates.map(template => <option key={template.id} value={template.id}>{template.name}</option>)}</select></Field><div className="catalog-custom-template-actions"><button type="button" className="btn" disabled={busy || !selectedTemplateId} onClick={applyTemplate}>Aplicar plantilla</button><button type="button" className="btn" disabled={busy || !selectedTemplateId} onClick={() => void deleteTemplate()}>Eliminar plantilla</button></div></div>
        <div className="catalog-form-grid"><Field label="Guardar configuración actual como plantilla"><input maxLength={80} value={templateName} onChange={event => setTemplateName(event.target.value)} placeholder="Ej.: Catálogo de repuestos"/></Field><div className="catalog-custom-template-actions"><button type="button" className="btn" disabled={busy || templates.length >= 50} onClick={() => void saveTemplate()}>Guardar plantilla</button></div></div>
        <p className="muted">Puedes guardar hasta 50 esquemas propios y aplicarlos sin borrar campos que ya tengan otro identificador.</p>
      </fieldset>
      {fields.map((field, index) => <fieldset className="catalog-custom-field-row" key={field.id}>
        <legend>{field.name || `Campo ${index + 1}`}</legend>
        <div className="catalog-form-grid"><Field label="Nombre *"><input required maxLength={80} value={field.name} onChange={event => update(index, "name", event.target.value)} placeholder="Ej.: Laboratorio"/></Field><Field label="Tipo"><select value={field.type} onChange={event => { const type = event.target.value as ProductCustomFieldType; setFields(current => current.map((item, row) => row === index ? { ...item, type, options: type === "select" || type === "multiSelect" ? item.options : [], required: type === "attachment" ? false : item.required, searchable: type === "attachment" ? false : item.searchable, showAtSale: type === "attachment" ? false : item.showAtSale } : item)); }}>{types.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field></div>
        {(field.type === "select" || field.type === "multiSelect") && <Field label="Opciones, separadas por coma *"><textarea required rows={2} value={field.options.join(", ")} onChange={event => update(index, "options", [...new Set(event.target.value.split(",").map(option => option.trim()).filter(Boolean))])} placeholder="Rojo, Azul, Negro"/></Field>}
        {field.type === "productRelation" && <p className="muted">Permite vincular productos existentes del inventario, por ejemplo alternativas o repuestos compatibles.</p>}
        {field.type === "attachment" && <p className="muted">PDF, JPG, PNG o WebP · hasta 8 MB por archivo. El adjunto queda privado, no se copia a comprobantes y se carga desde la ficha del producto.</p>}
        <div className="catalog-custom-field-flags"><label><input type="checkbox" checked={field.searchable} disabled={field.type === "attachment"} onChange={event => update(index, "searchable", event.target.checked)}/> Se puede buscar</label><label><input type="checkbox" checked={field.required} disabled={field.type === "attachment"} onChange={event => update(index, "required", event.target.checked)}/> Obligatorio al guardar</label><label><input type="checkbox" checked={field.showAtSale} disabled={field.type === "attachment"} onChange={event => update(index, "showAtSale", event.target.checked)}/> Mostrar en la venta</label></div>
        <button type="button" className="btn catalog-presentation-remove" onClick={() => setFields(current => current.filter((_, row) => row !== index))}>Quitar campo</button>
      </fieldset>)}
      {!fields.length && <div className="catalog-empty"><Tag size={34}/><h3>No hay campos personalizados</h3><p>Añade un campo para capturar datos específicos de tus productos.</p></div>}
      <button type="button" className="btn" disabled={fields.length >= 30} onClick={addField}><Plus size={16}/> Añadir campo</button>
      <p className="muted">Hasta 30 campos. Tipos: texto corto/largo, número, lista, varias opciones, productos relacionados, sí/no, fecha y adjunto. Aplicar un rubro o guardar una plantilla no cambia el esquema activo hasta guardar los campos.</p>
    </div><footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy}>{busy ? "Guardando…" : "Guardar campos"}</button></footer></form>
  </CatalogDialog>;
}

function ClientCustomFieldsDialog({ state, onAction, onClose }: CatalogProps & { onClose: () => void }) {
  const [fields, setFields] = useState<ClientCustomFieldDefinition[]>(() => state.settings.clientCustomFields || []);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const update = <K extends keyof ClientCustomFieldDefinition,>(index: number, key: K, value: ClientCustomFieldDefinition[K]) => setFields(current => current.map((field, row) => row === index ? { ...field, [key]: value } : field));
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await onAction({ type: "saveClientCustomFields", fields }); onClose(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  const types: [ClientCustomFieldType, string][] = [["text", "Texto corto"], ["longText", "Texto largo"], ["number", "Número"], ["select", "Lista de opciones"], ["boolean", "Sí o No"], ["date", "Fecha"]];
  return <CatalogDialog title="Campos personalizados de clientes" onClose={() => !busy && onClose()}>
    <form onSubmit={save}><div className="catalog-dialog-body catalog-form-stack"><p className="muted">Define datos propios del hotel para cada huésped. Se completan en la ficha del cliente o durante la estadía.</p>{error && <p role="alert" className="error">{error}</p>}
      {fields.map((field, index) => <fieldset className="catalog-custom-field-row" key={field.id}><legend>{field.name || `Campo ${index + 1}`}</legend><div className="catalog-form-grid"><Field label="Nombre *"><input required maxLength={80} value={field.name} onChange={event => update(index, "name", event.target.value)} placeholder="Ej.: Nacionalidad"/></Field><Field label="Tipo"><select value={field.type} onChange={event => update(index, "type", event.target.value as ClientCustomFieldType)}>{types.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field></div>
        {field.type === "select" && <Field label="Opciones, separadas por coma *"><textarea required rows={2} value={field.options.join(", ")} onChange={event => update(index, "options", [...new Set(event.target.value.split(",").map(option => option.trim()).filter(Boolean))])} placeholder="Perú, Chile, Otro"/></Field>}
        <div className="catalog-custom-field-flags"><label><input type="checkbox" checked={field.required} onChange={event => update(index, "required", event.target.checked)}/> Obligatorio al guardar</label></div><button type="button" className="btn catalog-presentation-remove" onClick={() => setFields(current => current.filter((_, row) => row !== index))}>Quitar campo</button>
      </fieldset>)}
      {!fields.length && <div className="catalog-empty"><Tag size={34}/><h3>No hay campos personalizados</h3><p>Añade datos propios que el hotel solicita a sus huéspedes.</p></div>}
      <button type="button" className="btn" disabled={fields.length >= 30} onClick={() => setFields(current => [...current, { id: crypto.randomUUID(), name: "", type: "text", options: [], required: false }])}><Plus size={16}/> Añadir campo</button><p className="muted">Hasta 30 campos. Tipos: texto corto/largo, número, lista, sí/no y fecha.</p>
    </div><footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy}>{busy ? "Guardando…" : "Guardar campos"}</button></footer></form>
  </CatalogDialog>;
}

function Pager({ page, count, pageSize, onPage }: { page: number; count: number; pageSize: number; onPage: (page: number) => void }) {
  const last = Math.max(1, Math.ceil(count / pageSize));
  return <footer className="catalog-pager"><span>{count ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, count)} de ${count} registros` : "Sin registros para mostrar"}</span><div><button type="button" aria-label="Página anterior" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16} /></button><span>{page} / {last}</span><button type="button" aria-label="Página siguiente" disabled={page >= last} onClick={() => onPage(page + 1)}><ChevronRight size={16} /></button></div></footer>;
}

function exportCsv(name: string, rows: (string | number)[][]) {
  const cell = (value: string | number) => { let text = String(value); if (/^[=+@\-\t\r]/.test(text)) text = `'${text}`; return `"${text.replaceAll('"', '""')}"`; };
  const blob = new Blob(["\uFEFF", rows.map((row) => row.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a"); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const normalizeHeader = (value: unknown) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function importedNumber(value: unknown, label: string, row: number, fallback?: number) {
  if (value === undefined || value === null || String(value).trim() === "") {
    if (fallback !== undefined) return fallback;
    throw new Error(`Fila ${row}: falta ${label}.`);
  }
  const source = String(value).trim().replace(/\s/g, "").replace(/[^\d,.-]/g, "");
  const normalized = source.includes(",") && source.includes(".")
    ? source.lastIndexOf(",") > source.lastIndexOf(".") ? source.replace(/\./g, "").replace(",", ".") : source.replace(/,/g, "")
    : source.replace(",", ".");
  const result = Number(normalized);
  if (!Number.isFinite(result) || result < 0) throw new Error(`Fila ${row}: ${label} debe ser un número mayor o igual a cero.`);
  return result;
}

function importedBoolean(value: unknown, label: string, row: number) {
  const normalized = normalizeHeader(value);
  if (!normalized) return undefined;
  if (["si", "true", "1", "yes", "x"].includes(normalized)) return true;
  if (["no", "false", "0"].includes(normalized)) return false;
  throw new Error(`Fila ${row}: ${label} debe ser Sí o No.`);
}

function importedProductCustomValue(field: ProductCustomFieldDefinition, raw: unknown, row: number, products: Product[]): ProductCustomFieldValue {
  const rawText = String(raw ?? "").trim();
  if (field.type === "number") return importedNumber(raw, field.name, row);
  if (field.type === "boolean") {
    const booleanText = normalizeHeader(rawText);
    if (["si", "true", "1", "yes"].includes(booleanText)) return true;
    if (["no", "false", "0"].includes(booleanText)) return false;
    throw new Error(`Fila ${row}: ${field.name} debe ser Sí o No.`);
  }
  if (field.type === "date") return importedDate(raw, row, field.name);
  if (field.type === "select") {
    const option = field.options.find(item => normalizeHeader(item) === normalizeHeader(rawText));
    if (!option) throw new Error(`Fila ${row}: «${rawText}» no es una opción válida para ${field.name}.`);
    return option;
  }
  if (field.type === "multiSelect") {
    const tokens = [...new Set(rawText.split(/[|,]/).map(item => item.trim()).filter(Boolean))];
    const options = tokens.map(token => field.options.find(item => normalizeHeader(item) === normalizeHeader(token)));
    if (options.some(option => !option)) throw new Error(`Fila ${row}: hay opciones no válidas para ${field.name}.`);
    return options as string[];
  }
  if (field.type === "productRelation") {
    const tokens = [...new Set(rawText.split("|").map(item => item.trim()).filter(Boolean))];
    return tokens.map(token => {
      const normalized = normalizeHeader(token);
      const matches = products.filter(product => normalizeHeader(product.code) === normalized || normalizeHeader(product.name) === normalized);
      if (matches.length !== 1) throw new Error(`Fila ${row}: «${token}» debe coincidir con un único código o nombre de producto para ${field.name}.`);
      return String(matches[0].id);
    });
  }
  return rawText;
}

async function optimizeProductPhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("El navegador no pudo preparar la foto.");
    let scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    for (let resize = 0; resize < 6; resize++) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (let quality = 0.88; quality >= 0.48; quality -= 0.1) {
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error("No se pudo comprimir la foto.")), "image/webp", quality));
        if (blob.size <= 256_000) return blob;
      }
      scale *= 0.78;
    }
    throw new Error("La foto no se pudo reducir lo suficiente; prueba con otra imagen.");
  } finally { bitmap.close(); }
}

function blobDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("No se pudo leer la foto optimizada."));
    reader.onerror = () => reject(new Error("No se pudo leer la foto optimizada."));
    reader.readAsDataURL(blob);
  });
}

function importedDate(value: unknown, row: number, label = "Vencimiento") {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === "number" && Number.isFinite(value) && value >= 1) return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000).toISOString().slice(0, 10);
  const source = String(value ?? "").trim();
  if (!source) return "";
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(source);
  if (iso) return checkedImportDate(`${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`, row, label);
  const local = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(source);
  if (local) return checkedImportDate(`${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}`, row, label);
  throw new Error(`Fila ${row}: ${label} debe tener formato AAAA-MM-DD o DD/MM/AAAA.`);
}

function checkedImportDate(value: string, row: number, label = "Vencimiento") {
  if (Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw new Error(`Fila ${row}: ${label} contiene una fecha inválida.`);
  return value;
}

function clientCustomFieldHeader(name: string) { return "Campo personalizado: " + name; }

async function downloadClientWorkbook(fileName: string, rows: (string | number | boolean)[][], referenceRows?: (string | number)[][]) {
  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!cols"] = rows[0].map(value => ({ wch: Math.min(36, Math.max(14, String(value).length + 2)) }));
  XLSX.utils.book_append_sheet(workbook, sheet, fileName.startsWith("plantilla-") ? "Lista Clientes" : "Clientes");
  if (referenceRows) XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(referenceRows), "Tipo Documento Identidad");
  XLSX.writeFile(workbook, fileName);
}

async function parseClientFile(file: File, state: AppState): Promise<ClientInput[]> {
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new Error("Selecciona un archivo .xlsx, .xls o .csv.");
  if (file.size > 5_000_000) throw new Error("El archivo supera el máximo de 5 MB.");
  const XLSX = await import("xlsx");
  const isCsv = file.name.toLocaleLowerCase().endsWith(".csv");
  const workbook = XLSX.read(isCsv ? await file.text() : await file.arrayBuffer(), { type: isCsv ? "string" : "array", cellDates: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error("El archivo Excel no contiene hojas.");
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true });
  if (rows.length < 2) throw new Error("Agrega encabezados y al menos un cliente.");
  const headers = rows[0].map(normalizeHeader);
  const column = (names: string[]) => headers.findIndex(header => names.includes(header));
  const columns = {
    documentType: column(["tipo de documento", "tipo documento", "document type"]),
    code: column(["codigo", "codigo interno", "internal code"]),
    document: column(["num documento", "numero de documento", "numero documento", "documento", "ruc", "dni", "document"]),
    name: column(["nombre razon social", "nombre o razon social", "razon social", "nombre", "cliente", "name"]),
    email: column(["correo electronico", "correo", "email", "e mail"]),
    phone: column(["celular", "telefono celular", "mobile"]),
    landline: column(["telefono fijo", "telefono", "phone", "landline"]),
    detraccionAccount: column(["num cuenta detraccion", "numero cuenta detraccion", "cuenta detraccion"]),
    address: column(["direccion", "address"]),
    district: column(["distrito", "district"]),
    districtUbigeo: column(["ubigeo", "codigo ubigeo", "codigo de ubigeo"]),
    nationality: column(["nacionalidad", "nacionalidad codigo pais", "nationality"]),
    birthDate: column(["fecha de nacimiento", "fecha nacimiento dd mm aaaa", "nacimiento", "birth date"]),
    sex: column(["sexo", "sexo masculino femenino", "sex"]),
    countryOfResidence: column(["pais de residencia", "pais residencia", "pais residencia codigo pais", "country of residence"]),
    notes: column(["detalle", "notas", "observaciones", "notes"]),
  };
  const customColumns = (state.settings.clientCustomFields || []).map(field => ({
    field,
    index: headers.indexOf(normalizeHeader(clientCustomFieldHeader(field.name))),
  }));
  if (columns.name < 0) throw new Error("Incluye el encabezado Nombre o razón social. Descarga la plantilla para ver todas las columnas.");
  const dataRows = rows.slice(1).filter(row => row.some(value => String(value ?? "").trim() !== ""));
  if (!dataRows.length || dataRows.length > 700) throw new Error("El archivo debe incluir entre 1 y 700 clientes.");
  const seenDocuments = new Set(state.clients.map(client => client.document.trim().toLocaleUpperCase()).filter(Boolean));
  const seenCodes = new Set(state.clients.map(client => client.code?.trim().toLocaleUpperCase() || "").filter(Boolean));
  const read = (row: unknown[], index: number) => index >= 0 ? row[index] : "";
  const readText = (row: unknown[], index: number) => String(read(row, index) ?? "").trim();
  return dataRows.map((row, index) => {
    const rowNumber = index + 2;
    const document = readText(row, columns.document);
    const documentTypeValue = readText(row, columns.documentType);
    const suppliedType = normalizeHeader(documentTypeValue);
    let documentType: Client["documentType"];
    let documentTypeSourceCode: string;
    const codedTypes: Record<string, Client["documentType"]> = { "0": "Sin documento", "1": "DNI", "4": "CE", "6": "RUC", "7": "Pasaporte", a: "Otro", b: "Otro", c: "Otro", d: "Otro" };
    if (codedTypes[documentTypeValue.toLocaleLowerCase()]) {
      documentType = codedTypes[documentTypeValue.toLocaleLowerCase()];
      documentTypeSourceCode = documentTypeValue.toLocaleUpperCase();
    } else if (["sin documento", "sin doc", "ninguno", "sin doc 0 otr doc", "0 otr doc", "otr doc"].includes(suppliedType) || !suppliedType && !document) {
      documentType = "Sin documento";
      documentTypeSourceCode = "0";
    } else if (["dni", "d n i", "1 d n i"].includes(suppliedType)) { documentType = "DNI"; documentTypeSourceCode = "1"; }
    else if (["ruc", "r u c", "6 r u c"].includes(suppliedType)) { documentType = "RUC"; documentTypeSourceCode = "6"; }
    else if (["ce", "carnet de extranjeria", "carnet extranjeria", "4 carnet extranjeria"].includes(suppliedType)) { documentType = "CE"; documentTypeSourceCode = "4"; }
    else if (["pasaporte", "passport", "7 pasaporte"].includes(suppliedType)) { documentType = "Pasaporte"; documentTypeSourceCode = "7"; }
    else if (["otro", "otro documento"].includes(suppliedType)) { documentType = "Otro"; documentTypeSourceCode = "A"; }
    else if (!suppliedType && /^\d{11}$/.test(document)) { documentType = "RUC"; documentTypeSourceCode = "6"; }
    else if (!suppliedType && /^\d{8}$/.test(document)) { documentType = "DNI"; documentTypeSourceCode = "1"; }
    else throw new Error("Fila " + rowNumber + ": indica un Tipo de documento válido.");
    if (documentType === "Sin documento" && document) throw new Error("Fila " + rowNumber + ": el tipo «Sin documento» no debe incluir número.");
    if (documentType !== "Sin documento" && !document) throw new Error("Fila " + rowNumber + ": falta Documento.");
    const key = document.toLocaleUpperCase();
    if (documentType !== "Sin documento" && seenDocuments.has(key)) throw new Error("Fila " + rowNumber + ": el documento " + document + " ya existe o se repite en el archivo.");
    if (documentType !== "Sin documento") seenDocuments.add(key);
    const code = readText(row, columns.code);
    if (code && seenCodes.has(code.toLocaleUpperCase())) throw new Error("Fila " + rowNumber + ": el código interno " + code + " ya existe o se repite en el archivo.");
    if (code) seenCodes.add(code.toLocaleUpperCase());
    const name = readText(row, columns.name);
    if (!name) throw new Error("Fila " + rowNumber + ": falta Nombre o razón social.");
    const birthDate = importedDate(read(row, columns.birthDate), rowNumber, "Fecha de nacimiento");
    const customValues: NonNullable<ClientInput["customValues"]> = {};
    for (const { field, index: fieldIndex } of customColumns) {
      const raw = read(row, fieldIndex);
      const value = String(raw ?? "").trim();
      if (!value) {
        if (field.required) throw new Error("Fila " + rowNumber + ": falta el campo obligatorio «" + field.name + "».");
        continue;
      }
      if (field.type === "number") customValues[field.id] = importedNumber(raw, field.name, rowNumber);
      else if (field.type === "date") customValues[field.id] = importedDate(raw, rowNumber, field.name);
      else if (field.type === "boolean") {
        const booleanValue = normalizeHeader(value);
        if (["si", "true", "1", "yes"].includes(booleanValue)) customValues[field.id] = true;
        else if (["no", "false", "0"].includes(booleanValue)) customValues[field.id] = false;
        else throw new Error("Fila " + rowNumber + ": «" + field.name + "» debe ser Sí o No.");
      } else if (field.type === "select") {
        const option = field.options.find(item => normalizeHeader(item) === normalizeHeader(value));
        if (!option) throw new Error("Fila " + rowNumber + ": «" + value + "» no es una opción de «" + field.name + "».");
        customValues[field.id] = option;
      } else customValues[field.id] = value;
    }
    return {
      documentType,
      documentTypeSourceCode,
      code,
      document: documentType === "Sin documento" ? "" : document,
      name,
      email: readText(row, columns.email),
      phone: readText(row, columns.phone),
      landline: readText(row, columns.landline),
      detraccionAccount: readText(row, columns.detraccionAccount),
      address: readText(row, columns.address),
      district: readText(row, columns.district),
      districtUbigeo: readText(row, columns.districtUbigeo),
      notes: readText(row, columns.notes),
      nationality: readText(row, columns.nationality),
      birthDate,
      sex: readText(row, columns.sex),
      countryOfResidence: readText(row, columns.countryOfResidence),
      customValues,
    };
  });
}

async function parseProductFile(file: File, state: AppState): Promise<ProductInput[]> {
  if (!/\.(xlsx|csv)$/i.test(file.name)) throw new Error("Selecciona un archivo .xlsx o .csv.");
  if (file.size > 5_000_000) throw new Error("El archivo supera el máximo de 5 MB.");
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(file.name.toLocaleLowerCase().endsWith(".csv") ? await file.text() : await file.arrayBuffer(), { type: file.name.toLocaleLowerCase().endsWith(".csv") ? "string" : "array", cellDates: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error("El archivo Excel no contiene hojas.");
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true });
  if (rows.length < 2) throw new Error("Agrega una fila de encabezados y al menos un producto.");
  const headers = rows[0].map(normalizeHeader);
  const column = (names: string[]) => headers.findIndex(header => names.includes(header));
  const columns = {
    code: column(["codigo", "code", "sku"]), name: column(["nombre", "producto", "name"]),
    unit: column(["unidad", "unidad de medida", "unit"]), brand: column(["marca", "brand"]), category: column(["categoria", "category"]),
    price: column(["precio venta", "precio", "price"]), minPrice: column(["precio minimo", "minimum price"]), priceCurrency: column(["moneda venta", "moneda", "currency", "price currency"]), cost: column(["costo promedio pen", "costo", "precio compra", "cost"]),
    stock: column(["stock inicial", "stock", "cantidad inicial"]), minStock: column(["stock minimo", "minimo", "minimum stock"]),
    tax: column(["igv", "afectacion igv", "tipo igv", "tax type"]), batches: column(["gestiona lotes", "maneja lotes", "control lotes"]),
    detraction: column(["detraccion", "codigo detraccion", "detraccion sunat"]), weight: column(["peso kg", "peso", "weight kg"]), icbper: column(["afecto icbper", "icbper", "impuesto bolsas plasticas"]),
    batchCode: column(["codigo lote", "lote", "batch code"]), expiresAt: column(["vencimiento", "fecha vencimiento", "expiry"]),
    notes: column(["detalle", "notas", "observaciones", "notes"]),
  };
  const customColumns = (state.settings.productCustomFields || []).map(field => ({ field, index: column([normalizeHeader(field.name)]) }));
  if (columns.code < 0 || columns.name < 0 || columns.price < 0) throw new Error("Incluye encabezados Código, Nombre y Precio venta. Descarga la plantilla para ver todas las columnas.");
  const dataRows = rows.slice(1).filter(row => row.some(value => String(value ?? "").trim() !== ""));
  if (!dataRows.length || dataRows.length > 200) throw new Error("El archivo debe incluir entre 1 y 200 productos.");
  const categories = new Map(state.categories.map(category => [normalizeHeader(category.name), category.id]));
  const seenCodes = new Set<string>();
  return dataRows.map((row, index) => {
    const rowNumber = index + 2;
    const read = (index: number) => index >= 0 ? String(row[index] ?? "").trim() : "";
    const code = read(columns.code), name = read(columns.name), unit = read(columns.unit) || "Unidades";
    if (!code || !name) throw new Error(`Fila ${rowNumber}: Código y Nombre son obligatorios.`);
    const normalizedCode = code.toLocaleUpperCase();
    if (seenCodes.has(normalizedCode)) throw new Error(`Fila ${rowNumber}: código duplicado dentro del archivo (${code}).`);
    seenCodes.add(normalizedCode);
    const categoryName = read(columns.category);
    const categoryId = categoryName ? categories.get(normalizeHeader(categoryName)) : null;
    if (categoryName && categoryId === undefined) throw new Error(`Fila ${rowNumber}: la categoría «${categoryName}» no existe; créala antes de importar.`);
    const taxValue = read(columns.tax);
    const taxType = taxValue ? parseProductTaxType(taxValue) : null;
    if (taxValue && !taxType) throw new Error(`Fila ${rowNumber}: el código de afectación IGV no existe en el catálogo local.`);
    const detraccionCode = read(columns.detraction);
    if (detraccionCode && !productDetractionOptions.some(([code]) => code === detraccionCode)) throw new Error(`Fila ${rowNumber}: el código de detracción no existe en el catálogo local.`);
    const managesBatches = ["1", "true", "si", "yes", "x"].includes(normalizeHeader(read(columns.batches)));
    const stock = importedNumber(read(columns.stock), "Stock inicial", rowNumber, 0);
    const batchCode = read(columns.batchCode);
    const expiresAt = importedDate(read(columns.expiresAt), rowNumber);
    if (managesBatches && stock > 0 && (!batchCode || !expiresAt)) throw new Error(`Fila ${rowNumber}: producto con lotes y stock inicial requiere Código lote y Vencimiento.`);
    const customValues: NonNullable<ProductInput["customValues"]> = {};
    for (const { field, index: customIndex } of customColumns) {
      if (field.type === "attachment") continue;
      const raw = customIndex >= 0 ? row[customIndex] : "";
      if (raw === undefined || raw === null || String(raw).trim() === "") {
        if (field.required) throw new Error(`Fila ${rowNumber}: falta el campo obligatorio «${field.name}».`);
        continue;
      }
      customValues[field.id] = importedProductCustomValue(field, raw, rowNumber, state.products);
    }
    const priceCurrencyValue = read(columns.priceCurrency).toLocaleUpperCase();
    if (priceCurrencyValue && priceCurrencyValue !== "PEN" && priceCurrencyValue !== "USD") throw new Error(`Fila ${rowNumber}: Moneda venta debe ser PEN o USD.`);
    return {
      code, name, unit, brand: read(columns.brand), categoryId: categoryId ?? null,
      price: importedNumber(read(columns.price), "Precio venta", rowNumber),
      minPrice: importedNumber(read(columns.minPrice), "Precio mínimo", rowNumber, 0),
      priceCurrency: (priceCurrencyValue || "PEN") as Currency,
      cost: importedNumber(read(columns.cost), "Costo", rowNumber, 0), stock,
      minStock: importedNumber(read(columns.minStock), "Stock mínimo", rowNumber, 0),
      taxType: taxType || "10", notes: read(columns.notes), managesBatches,
      detraccionCode, weightKg: importedNumber(read(columns.weight), "Peso (Kg)", rowNumber, 0),
      icbper: importedBoolean(read(columns.icbper), "ICBPER", rowNumber) ?? false,
      batchCode, expiresAt, presentations: [], customValues,
    };
  });
}

async function parseProductUpdateFile(file: File, state: AppState): Promise<ProductInput[]> {
  if (!/\.(xlsx|csv)$/i.test(file.name)) throw new Error("Selecciona un archivo .xlsx o .csv.");
  if (file.size > 5_000_000) throw new Error("El archivo supera el máximo de 5 MB.");
  const XLSX = await import("xlsx");
  const isCsv = file.name.toLocaleLowerCase().endsWith(".csv");
  const workbook = XLSX.read(isCsv ? await file.text() : await file.arrayBuffer(), { type: isCsv ? "string" : "array", cellDates: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error("El archivo Excel no contiene hojas.");
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true });
  if (rows.length < 2) throw new Error("Agrega encabezados y al menos un producto.");
  const headers = rows[0].map(normalizeHeader);
  const column = (names: string[]) => headers.findIndex(header => names.includes(header));
  const columns = {
    code: column(["codigo", "code", "sku"]), name: column(["nombre", "producto", "name"]),
    unit: column(["unidad", "unidad de medida", "unit"]), brand: column(["marca", "brand"]),
    category: column(["categoria", "category"]), price: column(["precio venta", "precio", "price"]), minPrice: column(["precio minimo", "minimum price"]), priceCurrency: column(["moneda venta", "moneda", "currency", "price currency"]),
    cost: column(["costo promedio pen", "costo", "precio compra", "cost"]), minStock: column(["stock minimo", "minimo", "minimum stock"]),
    tax: column(["igv", "afectacion igv", "tipo igv", "tax type"]), notes: column(["detalle", "notas", "observaciones", "notes"]),
    detraction: column(["detraccion", "codigo detraccion", "detraccion sunat"]), weight: column(["peso kg", "peso", "weight kg"]), icbper: column(["afecto icbper", "icbper", "impuesto bolsas plasticas"]),
  };
  const customColumns = (state.settings.productCustomFields || []).map(field => ({ field, index: column([normalizeHeader(field.name)]) }));
  if (columns.code < 0) throw new Error("Incluye la columna Código para identificar productos existentes.");
  if (![columns.name, columns.unit, columns.brand, columns.category, columns.price, columns.minPrice, columns.priceCurrency, columns.cost, columns.minStock, columns.tax, columns.notes, columns.detraction, columns.weight, columns.icbper, ...customColumns.map(item => item.index)].some(index => index >= 0)) throw new Error("Incluye al menos una columna de datos para actualizar.");
  const dataRows = rows.slice(1).filter(row => row.some(value => String(value ?? "").trim() !== ""));
  if (!dataRows.length || dataRows.length > 200) throw new Error("El archivo debe incluir entre 1 y 200 productos.");
  const productsByCode = new Map(state.products.map(product => [product.code.trim().toLocaleUpperCase(), product]));
  const categories = new Map(state.categories.map(category => [normalizeHeader(category.name), category.id]));
  const seenCodes = new Set<string>();
  return dataRows.map((row, index) => {
    const rowNumber = index + 2;
    const read = (index: number) => index >= 0 ? String(row[index] ?? "").trim() : "";
    const code = read(columns.code), normalizedCode = code.toLocaleUpperCase();
    if (!code) throw new Error(`Fila ${rowNumber}: falta Código.`);
    if (seenCodes.has(normalizedCode)) throw new Error(`Fila ${rowNumber}: el código ${code} está repetido.`);
    seenCodes.add(normalizedCode);
    const existing = productsByCode.get(normalizedCode);
    if (!existing) throw new Error(`Fila ${rowNumber}: no existe un producto con código ${code}. Usa la acción de importar para crear productos nuevos.`);
    const categoryName = read(columns.category);
    const categoryId = categoryName ? categories.get(normalizeHeader(categoryName)) : existing.categoryId;
    if (categoryName && categoryId === undefined) throw new Error(`Fila ${rowNumber}: la categoría «${categoryName}» no existe.`);
    const taxValue = read(columns.tax);
    const taxType = taxValue ? parseProductTaxType(taxValue) : null;
    if (taxValue && !taxType) throw new Error(`Fila ${rowNumber}: el código de afectación IGV no existe en el catálogo local.`);
    const detraccionCode = read(columns.detraction);
    if (detraccionCode && !productDetractionOptions.some(([option]) => option === detraccionCode)) throw new Error(`Fila ${rowNumber}: el código de detracción no existe en el catálogo local.`);
    const icbper = importedBoolean(read(columns.icbper), "ICBPER", rowNumber);
    const priceCurrencyValue = read(columns.priceCurrency).toLocaleUpperCase();
    if (priceCurrencyValue && priceCurrencyValue !== "PEN" && priceCurrencyValue !== "USD") throw new Error(`Fila ${rowNumber}: Moneda venta debe ser PEN o USD.`);
    const numeric = (index: number, label: string, previous: number) => read(index) ? importedNumber(read(index), label, rowNumber) : previous;
    const customValues = { ...(existing.customValues || {}) };
    for (const { field, index: customIndex } of customColumns) {
      if (field.type === "attachment") continue;
      const raw = customIndex >= 0 ? row[customIndex] : "";
      if (raw === undefined || raw === null || String(raw).trim() === "") continue;
      customValues[field.id] = importedProductCustomValue(field, raw, rowNumber, state.products);
    }
    return {
      ...existing,
      id: existing.id,
      code: existing.code,
      name: read(columns.name) || existing.name,
      unit: read(columns.unit) || existing.unit,
      brand: read(columns.brand) || existing.brand,
      categoryId: categoryId ?? null,
      price: numeric(columns.price, "Precio venta", existing.price),
      minPrice: numeric(columns.minPrice, "Precio mínimo", existing.minPrice ?? 0),
      priceCurrency: (priceCurrencyValue || existing.priceCurrency || "PEN") as Currency,
      cost: numeric(columns.cost, "Costo", existing.cost),
      minStock: numeric(columns.minStock, "Stock mínimo", existing.minStock),
      taxType: taxType || existing.taxType,
      notes: read(columns.notes) || existing.notes,
      detraccionCode: columns.detraction >= 0 && detraccionCode ? detraccionCode : existing.detraccionCode || "",
      weightKg: numeric(columns.weight, "Peso (Kg)", existing.weightKg ?? 0),
      icbper: icbper ?? existing.icbper ?? false,
      stock: existing.stock,
      presentations: existing.presentations || [],
      customValues,
    };
  });
}

async function downloadProducts(products: Product[], categories: Category[], customFields: ProductCustomFieldDefinition[]) {
  const XLSX = await import("xlsx");
  const categoryName = new Map(categories.map(category => [category.id, category.name]));
  const rows: (string | number | boolean)[][] = [["Código", "Nombre", "Unidad", "Marca", "Categoría", "Precio venta", "Precio mínimo", "Moneda venta", "Costo promedio (PEN)", "Stock", "Stock mínimo", "IGV", "Detracción", "Peso (Kg)", "Afecto ICBPER", "Estado", "Lotes", ...customFields.map(field => field.name)]];
  for (const product of products) rows.push([
    product.code, product.name, product.unit, product.brand, categoryName.get(product.categoryId || -1) || "",
    product.price, product.minPrice ?? 0, product.priceCurrency || "PEN", product.cost, product.stock, product.minStock, product.taxType, product.detraccionCode || "", product.weightKg ?? 0, product.icbper ? "Sí" : "No", product.active ? "Activo" : "Archivado",
    product.managesBatches ? product.batches.map(batch => `${batch.code} · ${batch.expiresAt} · ${batch.stock}`).join(" | ") : "",
    ...customFields.map(field => {
      const value = product.customValues?.[field.id];
      if (field.type === "attachment") return product.customAttachments?.[field.id]?.fileName || "";
      if (Array.isArray(value)) return value.map(item => field.type === "productRelation" ? products.find(candidate => String(candidate.id) === item)?.code || item : item).join(" | ");
      return typeof value === "boolean" ? value ? "Sí" : "No" : value ?? "";
    }),
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "Productos");
  XLSX.writeFile(workbook, "inventario-productos.xlsx");
}

async function downloadProductTemplate(customFields: ProductCustomFieldDefinition[]) {
  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([["Código", "Nombre", "Unidad", "Marca", "Categoría", "Precio venta", "Precio mínimo", "Moneda venta", "Costo promedio (PEN)", "Stock inicial", "Stock mínimo", "IGV", "Detracción", "Peso (Kg)", "Afecto ICBPER", "Gestiona lotes", "Código lote", "Vencimiento", "Notas", ...customFields.map(field => field.type === "attachment" ? `${field.name} (adjuntar en ficha)` : field.name)]]);
  XLSX.utils.book_append_sheet(workbook, sheet, "Productos");
  XLSX.writeFile(workbook, "plantilla-productos.xlsx");
}

function ProductForm({ product, state, onAction, onClose }: CatalogProps & { product?: Product; onClose: () => void }) {
  const [form, setForm] = useState<ProductInput>(() => {
    const initial: ProductInput = product ? { ...product, priceCurrency: product.priceCurrency || "PEN", minPrice: product.minPrice ?? 0, detraccionCode: product.detraccionCode || "", weightKg: product.weightKg ?? 0, icbper: product.icbper ?? false, presentations: product.presentations || [], multiplePrices: product.multiplePrices || false, priceOptions: product.priceOptions || [], customValues: { ...(product.customValues || {}) }, photoDataUrl: undefined } : { code: "", name: "", unit: "Unidades", brand: "", categoryId: null, price: 0, minPrice: 0, priceCurrency: "PEN", cost: 0, stock: 0, minStock: 0, taxType: "10", notes: "", managesBatches: false, batchCode: "", expiresAt: "", detraccionCode: "", weightKg: 0, icbper: false, presentations: [], multiplePrices: true, priceOptions: [], customValues: {}, photoDataUrl: undefined };
    return initial;
  });
  const [customUploads, setCustomUploads] = useState<Record<string, { file: File } | { remove: true }>>({});
  const [photoPreview, setPhotoPreview] = useState(product?.photoUrl || "");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [tab, setTab] = useState<"general" | "lots" | "presentations" | "prices" | "images" | "custom">("general");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function update<K extends keyof ProductInput>(key: K, value: ProductInput[K]) { setForm((current) => ({ ...current, [key]: value })); }
  function updateCustomValue(id: string, value: ProductCustomFieldValue | undefined) {
    setForm(current => {
      const customValues = { ...(current.customValues || {}) };
      if (value === undefined || value === "") delete customValues[id]; else customValues[id] = value;
      return { ...current, customValues };
    });
  }
  function updatePresentation(index: number, key: keyof Omit<ProductPresentation, "id">, value: string | number) {
    setForm(current => ({ ...current, presentations: (current.presentations || []).map((presentation, row) => row === index ? { ...presentation, [key]: value } : presentation) }));
  }
  function updatePriceOption(index: number, key: keyof Omit<ProductPriceOption, "id">, value: string | number) {
    setForm(current => ({ ...current, priceOptions: (current.priceOptions || []).map((option, row) => row === index ? { ...option, [key]: value } : option) }));
  }
  async function processPhoto(file: File) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 5_000_000) { setError("Elige una foto JPG, PNG o WebP de hasta 5 MB."); return; }
    setPhotoBusy(true); setError("");
    try {
      const dataUrl = await blobDataUrl(await optimizeProductPhoto(file));
      update("photoDataUrl", dataUrl); setPhotoPreview(dataUrl);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setPhotoBusy(false); }
  }
  function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget, file = input.files?.[0];
    input.value = "";
    if (file) void processPhoto(file);
  }
  function dropPhoto(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file) void processPhoto(file);
  }
  function chooseCustomAttachment(event: ChangeEvent<HTMLInputElement>, fieldId: string) {
    const input = event.currentTarget, file = input.files?.[0];
    if (!file) return;
    const extension = file.name.split(".").pop()?.toLocaleLowerCase();
    const validType = ["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type);
    const validExtension = ["pdf", "jpg", "jpeg", "png", "webp"].includes(extension || "");
    if ((!validType && file.type !== "") || !validExtension || file.size > 8_000_000) {
      setError("Elige un archivo PDF, JPG, PNG o WebP válido de hasta 8 MB."); input.value = ""; return;
    }
    setCustomUploads(current => ({ ...current, [fieldId]: { file } }));
    setError(""); input.value = "";
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    let productSaved = false;
    try {
      const result = await onAction({ type: "saveProduct", product: { ...form, ...(product?.id || form.id ? { id: product?.id || form.id } : {}), priceOptions: (form.priceOptions || []).filter(option => option.name.trim()) } });
      productSaved = true;
      const savedProductId = product?.id || form.id || result.state.products.find(item => item.code.toLocaleLowerCase() === form.code.trim().toLocaleLowerCase())?.id;
      if (savedProductId && !form.id) setForm(current => ({ ...current, id: savedProductId }));
      if (Object.keys(customUploads).length && !savedProductId) throw new Error("Producto guardado; no se pudo identificar para subir sus adjuntos.");
      for (const [fieldId, staged] of Object.entries(customUploads)) {
        const endpoint = `/api/products/${savedProductId}/custom-fields/${encodeURIComponent(fieldId)}/attachment`;
        let response: Response;
        if ("remove" in staged) response = await fetch(endpoint, { method: "DELETE" });
        else {
          const data = new FormData(); data.append("file", staged.file);
          response = await fetch(endpoint, { method: "POST", body: data });
        }
        const payload = await response.json() as { error?: string };
        if (!response.ok) throw new Error(payload.error || "No se pudo guardar el adjunto.");
        setCustomUploads(current => { const next = { ...current }; delete next[fieldId]; return next; });
      }
      onClose();
    } catch (cause) {
      const message = errorMessage(cause);
      setError(productSaved ? `Producto guardado, pero no se completaron todos los adjuntos: ${message} Reintenta desde la ficha.` : message);
    } finally { setBusy(false); }
  }
  const margin = (form.priceCurrency || "PEN") === "PEN" && form.price > 0 ? ((form.price - form.cost) / form.price * 100).toFixed(1) : null;
  const branchName = state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal";
  const customFields = state.settings.productCustomFields || [];
  const persistedProduct = product || (form.id ? state.products.find(item => item.id === form.id) : undefined);
  return <CatalogDialog title={persistedProduct ? "Editar producto" : "Nuevo producto"} onClose={() => !busy && !photoBusy && onClose()}>
    <form onSubmit={save} className="catalog-product-form">
      <div className="catalog-tabs" role="tablist" aria-label="Datos del producto"><button type="button" role="tab" aria-selected={tab === "general"} className={tab === "general" ? "active" : ""} onClick={() => setTab("general")}>General</button><button type="button" role="tab" aria-selected={tab === "lots"} className={tab === "lots" ? "active" : ""} onClick={() => setTab("lots")}>Lotes y vencimientos</button><button type="button" role="tab" aria-selected={tab === "presentations"} className={tab === "presentations" ? "active" : ""} onClick={() => setTab("presentations")}>Presentaciones</button><button type="button" role="tab" aria-selected={tab === "prices"} className={tab === "prices" ? "active" : ""} onClick={() => setTab("prices")}>Multi-precio</button><button type="button" role="tab" aria-selected={tab === "images"} className={tab === "images" ? "active" : ""} onClick={() => setTab("images")}>Imágenes</button>{customFields.length > 0 && <button type="button" role="tab" aria-selected={tab === "custom"} className={tab === "custom" ? "active" : ""} onClick={() => setTab("custom")}>Personalizados</button>}</div>
      <div className="catalog-dialog-body">
        {error && <p className="error" role="alert">{error}</p>}
        <div hidden={tab !== "general"}>
          <div className="catalog-product-top"><div className="catalog-product-photo-wrap"><label className="catalog-product-photo-drop" onDragOver={event => event.preventDefault()} onDrop={dropPhoto}>{photoPreview ? <Image src={photoPreview} alt="" width={104} height={104} unoptimized /> : <Package size={38} strokeWidth={1.3} />}<strong>{photoBusy ? "Optimizando foto…" : photoPreview ? "Cambiar foto" : "Suelta foto del producto"}</strong><span>Imagen principal · JPG, PNG o WebP · hasta 5 MB</span><input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Foto del producto" disabled={photoBusy} onChange={choosePhoto} /></label>{photoPreview && <button type="button" className="catalog-photo-remove" disabled={photoBusy} onClick={() => { update("photoDataUrl", ""); setPhotoPreview(""); }}>Quitar foto</button>}</div><div className="catalog-form-grid"><Field label="Código *"><div className="catalog-input-action"><input autoFocus required maxLength={60} value={form.code} onChange={(e) => update("code", e.target.value)} /><button type="button" title="Generar código automático" aria-label="Generar código automático" onClick={() => update("code", `PRD-${Date.now().toString().slice(-8)}`)}><Sparkles size={17} /></button></div></Field><Field label="Unidad de medida *"><select value={form.unit} onChange={(e) => update("unit", e.target.value)}>{[...new Set([...units, form.unit].filter(Boolean))].map((unit) => <option key={unit}>{unit}</option>)}</select></Field><Field label="Nombre del producto *" wide><input required maxLength={200} value={form.name} onChange={(e) => update("name", e.target.value)} placeholder="Nombre o descripción del producto" /></Field></div></div>
          <div className="catalog-form-grid catalog-three-columns"><Field label="Marca"><input maxLength={100} value={form.brand} onChange={(e) => update("brand", e.target.value)} placeholder="Marca" /></Field><Field label="Categoría"><select value={form.categoryId ?? ""} onChange={(e) => update("categoryId", e.target.value ? Number(e.target.value) : null)}><option value="">Sin categoría</option>{state.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field><Field label="Sucursal"><input value={branchName} readOnly /></Field><Field label="Moneda de venta"><select value={form.priceCurrency || "PEN"} onChange={event => update("priceCurrency", event.target.value as Currency)}><option value="PEN">Soles (PEN)</option><option value="USD">Dólares (USD)</option></select></Field><Field label="Afectación IGV *" hint={form.taxType === "7152" ? "7152 es el código del tributo ICBPER (Catálogo 05), no un tipo de afectación del Catálogo 07. Las ventas locales admiten 10, 20 o 30; usa la casilla ICBPER para calcular el cargo por bolsa." : ["10", "20", "30"].includes(form.taxType) ? "Este tipo tiene cálculo local. El ICBPER se configura por separado con la casilla siguiente." : "Este tipo se conserva en catálogo, pero aún no tiene cálculo local. Ventas, Restaurante, Hotel y Taller rechazarán estos productos al operar."}><select value={form.taxType} onChange={(e) => update("taxType", e.target.value as TaxType)}>{productTaxTypeOptions.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></Field><Field label="Detracción" hint="Guarda solo el código; no calcula ni retiene la detracción."><select value={form.detraccionCode || ""} onChange={event => update("detraccionCode", event.target.value)}><option value="">Ninguno</option>{productDetractionOptions.map(([code, label]) => <option key={code} value={code}>{code} - {label}</option>)}</select></Field><Field label="Costo promedio (PEN)"><input type="number" min="0" max="999999999" step="0.01" required value={form.cost} onChange={(e) => update("cost", Number(e.target.value))} /></Field><Field label={`Precio venta (con IGV, ${form.priceCurrency || "PEN"}) *`}><input type="number" min="0" max="999999999" step="0.01" required value={form.price} onChange={(e) => update("price", Number(e.target.value))} /></Field><Field label={`Precio mínimo (${form.priceCurrency || "PEN"})`}><input type="number" min="0" max={form.price} step="0.01" value={form.minPrice ?? 0} onChange={(e) => update("minPrice", Number(e.target.value))} /></Field><Field label={product ? "Stock actual" : "Stock inicial"} hint={product ? "Modifica el stock desde Ingreso o Salida." : undefined}><input type="number" min="0" step="0.001" required readOnly={Boolean(product)} value={form.stock} onChange={(e) => update("stock", Number(e.target.value))} /></Field><Field label="Stock mínimo"><input type="number" min="0" step="0.001" required value={form.minStock} onChange={(e) => update("minStock", Number(e.target.value))} /></Field><Field label="Peso (Kg)"><input type="number" min="0" max="100000" step="0.001" value={form.weightKg ?? 0} onChange={e => update("weightKg", Number(e.target.value))} /></Field></div>
          <label className="catalog-icbper-toggle"><span><strong>¿Afecto a ICBPER?</strong><small>Impuesto a las bolsas plásticas</small></span><input type="checkbox" checked={form.icbper ?? false} onChange={event => update("icbper", event.target.checked)} /></label>
          <div className="catalog-price-info"><span>Sin IGV: <strong>{moneyInCurrency(productTaxTypeIsTaxed(form.taxType) ? form.price / (1 + state.settings.taxRate / 100) : form.price, form.priceCurrency || "PEN")}</strong></span><span>Margen sobre venta: <strong>{margin === null ? "Requiere tipo de cambio" : `${margin}%`}</strong></span></div><p className="muted">Presentaciones y precios alternativos usan esta moneda. Costo promedio y kardex permanecen en PEN. Cambiar la moneda reinterpretará los precios; el historial conserva PEN.</p>
          <label className="catalog-lot-toggle"><span><Layers size={23} /><span><strong>Gestión de lotes y vencimientos</strong><small>Controla vencimientos y vende primero lo que vence antes.</small></span></span><input type="checkbox" disabled={Boolean(product)} checked={form.managesBatches} onChange={(e) => { update("managesBatches", e.target.checked); if (e.target.checked) setTab("lots"); }} /></label>
          <Field label="Detalle (para uso interno del negocio)" wide><textarea rows={3} value={form.notes} maxLength={2000} onChange={(e) => update("notes", e.target.value)} /></Field>
        </div>
        <div hidden={tab !== "lots"}>
          <div className="catalog-lots-intro"><Layers size={26} /><div><h3>Lotes y vencimientos</h3><p>Las salidas utilizan primero los lotes con vencimiento más próximo. Los lotes vencidos no se venden.</p></div></div>
          {!product && <label className="catalog-checkbox"><input type="checkbox" checked={form.managesBatches} onChange={(e) => update("managesBatches", e.target.checked)} /> Gestionar lotes para este producto</label>}
          {form.managesBatches && !product && <div className="catalog-form-grid"><Field label="Código del lote inicial" hint={form.stock > 0 ? "Obligatorio para registrar el stock inicial." : "Puedes añadir lotes después desde Ingreso."}><input required={form.managesBatches && form.stock > 0} value={form.batchCode ?? ""} onChange={(e) => update("batchCode", e.target.value)} /></Field><Field label="Fecha de vencimiento"><input type="date" required={form.managesBatches && form.stock > 0} value={form.expiresAt ?? ""} onChange={(e) => update("expiresAt", e.target.value)} /></Field></div>}
          {product && (product.batches.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Lote</th><th>Vencimiento</th><th>Stock</th><th>Estado</th></tr></thead><tbody>{product.batches.map((batch) => <tr key={batch.id}><td>{batch.code}</td><td>{batch.expiresAt || "—"}</td><td>{quantityText(batch.stock)}</td><td><span className={`catalog-status ${batch.expiresAt && batch.expiresAt < localDay() ? "warning" : ""}`}>{batch.expiresAt && batch.expiresAt < localDay() ? "Vencido" : "Vigente"}</span></td></tr>)}</tbody></table></div> : <div className="catalog-empty"><Layers size={34} /><h3>Sin lotes registrados</h3><p>{product.managesBatches ? "Añade existencias y un lote desde Ingreso." : "Este producto no utiliza control por lotes."}</p></div>)}
          {!product && !form.managesBatches && <p className="muted">Activa el control por lotes para registrar fechas de vencimiento.</p>}
        </div>
        <div hidden={tab !== "presentations"} className="catalog-presentations">
          <div className="catalog-lots-intro"><Package size={26} /><div><h3>Presentaciones de venta</h3><p>Define empaques, factor de conversión y precio. El stock se descuenta en la unidad base ({form.unit}).</p></div></div>
          {(form.presentations || []).map((presentation, index) => <fieldset className="catalog-presentation-row" key={presentation.id || index}><legend>{presentation.name || `Presentación ${index + 1}`}</legend><div className="catalog-form-grid catalog-three-columns"><Field label="Nombre *"><input required maxLength={100} value={presentation.name} onChange={event => updatePresentation(index, "name", event.target.value)} placeholder="Caja x12" /></Field><Field label="Código *"><input required maxLength={80} value={presentation.code} onChange={event => updatePresentation(index, "code", event.target.value)} placeholder={`${form.code || "PRD"}-P${index + 1}`} /></Field><Field label="Unidad de venta *"><select required value={presentation.unit} onChange={event => updatePresentation(index, "unit", event.target.value)}><option value="">Selecciona una unidad</option>{[...new Set([...units, presentation.unit].filter(Boolean))].map(unit => <option key={unit}>{unit}</option>)}</select></Field><Field label={`Unidades base por empaque *`}><input required type="number" min="0.001" max="1000000" step="0.001" value={presentation.factor} onChange={event => updatePresentation(index, "factor", Number(event.target.value))} /></Field><Field label="Precio de venta *"><input required type="number" min="0" step="0.01" value={presentation.price} onChange={event => updatePresentation(index, "price", Number(event.target.value))} /></Field><Field label={`Precio mínimo (${form.priceCurrency || "PEN"})`}><input type="number" min="0" step="0.01" value={presentation.minPrice} onChange={event => updatePresentation(index, "minPrice", Number(event.target.value))} /></Field></div><p className="catalog-presentation-conversion">1 {presentation.unit || "empaque"} = {presentation.factor || 0} {form.unit}</p><button type="button" className="btn catalog-presentation-remove" onClick={() => update("presentations", (form.presentations || []).filter((_, row) => row !== index))}>Quitar presentación</button></fieldset>)}
          <button type="button" className="btn" disabled={(form.presentations || []).length >= 50} onClick={() => update("presentations", [...(form.presentations || []), { id: 0, name: "", code: "", unit: "", factor: 1, price: form.price, minPrice: 0 }])}><Plus size={16} /> Nueva presentación</button>
          {!(form.presentations || []).length && <div className="catalog-empty"><h3>Sin presentaciones adicionales</h3><p>El producto seguirá vendiéndose en su unidad base.</p></div>}
        </div>
        <div hidden={tab !== "prices"} className="catalog-presentations">
          <div className="catalog-lots-intro"><Tag size={26}/><div><h3>Precios alternativos</h3><p>Configura precios como Mayorista, VIP o Distribuidor. Si están activos, el cajero podrá elegir uno al cobrar.</p></div></div>
          <label className="catalog-lot-toggle"><span><span><strong>Permitir elegir precio al cobrar</strong><small>El precio estándar seguirá disponible en la venta.</small></span></span><input type="checkbox" checked={Boolean(form.multiplePrices)} onChange={event => update("multiplePrices", event.target.checked)}/></label>
          {(form.priceOptions || []).map((option, index) => <fieldset className="catalog-presentation-row" key={option.id || index}><legend>{option.name || `Precio ${index + 1}`}</legend><div className="catalog-form-grid"><Field label="Nombre del precio *"><input required={Boolean(form.multiplePrices)} maxLength={100} value={option.name} onChange={event => updatePriceOption(index, "name", event.target.value)} placeholder="Mayorista" /></Field><Field label={`Precio venta (con IGV, ${form.priceCurrency || "PEN"}) *`}><input required={Boolean(form.multiplePrices)} type="number" min="0" max="999999999" step="0.01" value={option.price} onChange={event => updatePriceOption(index, "price", Number(event.target.value))} /></Field></div><p className="catalog-presentation-conversion">Comparación vs precio estándar ({moneyInCurrency(form.price, form.priceCurrency || "PEN")}): {form.price > 0 ? `${moneyInCurrency(option.price - form.price, form.priceCurrency || "PEN")} · ${((option.price - form.price) / form.price * 100).toFixed(1)}%` : "Configura primero el precio estándar en General."}</p><button type="button" className="btn catalog-presentation-remove" onClick={() => update("priceOptions", (form.priceOptions || []).filter((_, row) => row !== index))}>Quitar precio</button></fieldset>)}
          <button type="button" className="btn" disabled={(form.priceOptions || []).length >= 50} onClick={() => update("priceOptions", [...(form.priceOptions || []), { id: 0, name: "", price: form.price }])}><Plus size={16} /> Nuevo precio alternativo</button>
          {!(form.priceOptions || []).length && <div className="catalog-empty"><h3>Sin precios alternativos</h3><p>Añade una lista para ofrecer otro precio durante el cobro.</p></div>}
        </div>
        <div hidden={tab !== "images"} className="catalog-form-stack">
          <div className="catalog-lots-intro"><Package size={26}/><div><h3>Imágenes del producto</h3><p>Administra la imagen usada en inventario, punto de venta y catálogo público.</p></div></div>
          <div className="catalog-photo-editor"><div className="catalog-photo-preview">{photoPreview ? <Image src={photoPreview} alt={`Foto de ${form.name || "producto"}`} width={96} height={96} unoptimized/> : <Package size={34} strokeWidth={1.4}/>}</div><div className="catalog-photo-controls"><Field label="Imagen del producto" hint="PNG, JPG o WebP · máximo 256 KB"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={choosePhoto}/></Field>{photoPreview && <button type="button" className="btn" onClick={() => { update("photoDataUrl", ""); setPhotoPreview(""); }}>Eliminar imagen</button>}</div></div>
        </div>
        {customFields.length > 0 && <div hidden={tab !== "custom"} className="catalog-form-stack catalog-custom-values">
          <div className="catalog-lots-intro"><Tag size={26}/><div><h3>Datos personalizados</h3><p>Información adicional para este producto.</p></div></div>
          {customFields.map(field => {
            const value = form.customValues?.[field.id];
            const label = `${field.name}${field.required ? " *" : ""}`;
            const attachment = persistedProduct?.customAttachments?.[field.id];
            const staged = customUploads[field.id];
            const control = <>{field.type === "attachment" ? <div className="catalog-custom-attachment">
                {attachment && !(staged && "remove" in staged) && <a href={`/api/products/${persistedProduct?.id}/custom-fields/${encodeURIComponent(field.id)}/attachment`} target="_blank" rel="noreferrer">{attachment.fileName} · {(attachment.size / 1_000_000).toFixed(2)} MB</a>}
                <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp" onChange={event => chooseCustomAttachment(event, field.id)}/>
                {staged && "file" in staged && <small>Nuevo archivo: {staged.file.name}</small>}
                {staged && "remove" in staged && <small>El adjunto se eliminará al guardar.</small>}
                {attachment && !staged && <button type="button" className="btn" disabled={busy} onClick={() => setCustomUploads(current => ({ ...current, [field.id]: { remove: true } }))}>Eliminar adjunto</button>}
                {attachment && staged && "file" in staged && <button type="button" className="btn" disabled={busy} onClick={() => setCustomUploads(current => { const next = { ...current }; delete next[field.id]; return next; })}>Cancelar reemplazo</button>}
                {attachment && staged && "remove" in staged && <button type="button" className="btn" disabled={busy} onClick={() => setCustomUploads(current => { const next = { ...current }; delete next[field.id]; return next; })}>Deshacer</button>}
                {!attachment && staged && "file" in staged && <button type="button" className="btn" disabled={busy} onClick={() => setCustomUploads(current => { const next = { ...current }; delete next[field.id]; return next; })}>Quitar selección</button>}
              </div> : field.type === "multiSelect" ? <div className="catalog-custom-value-options">{field.options.map((option, optionIndex) => { const selected = Array.isArray(value) ? value : []; return <label key={option}><input type="checkbox" required={field.required && selected.length === 0 && optionIndex === 0} checked={selected.includes(option)} onChange={event => updateCustomValue(field.id, event.target.checked ? [...selected, option] : selected.filter(item => item !== option))}/>{option}</label>; })}</div> : field.type === "productRelation" ? <div className="catalog-custom-value-options">{(() => { const selected = Array.isArray(value) ? value : []; const relatedProducts = state.products.filter(item => item.id !== persistedProduct?.id && (item.active || selected.includes(String(item.id)))); return relatedProducts.length ? relatedProducts.map((item, optionIndex) => { const id = String(item.id); return <label key={item.id}><input type="checkbox" required={field.required && selected.length === 0 && optionIndex === 0} checked={selected.includes(id)} onChange={event => updateCustomValue(field.id, event.target.checked ? [...selected, id] : selected.filter(value => value !== id))}/>{item.name} · {item.code}</label>; }) : <small>No hay otros productos disponibles para relacionar.</small>; })()}</div> : field.type === "longText" ? <textarea required={field.required} rows={3} maxLength={2000} value={typeof value === "string" ? value : ""} onChange={event => updateCustomValue(field.id, event.target.value || undefined)}/> : field.type === "number" ? <input required={field.required} type="number" min="0" step="any" value={typeof value === "number" ? value : ""} onChange={event => updateCustomValue(field.id, event.target.value === "" ? undefined : Number(event.target.value))}/> : field.type === "date" ? <input required={field.required} type="date" value={typeof value === "string" ? value : ""} onChange={event => updateCustomValue(field.id, event.target.value || undefined)}/> : field.type === "select" ? <select required={field.required} value={typeof value === "string" ? value : ""} onChange={event => updateCustomValue(field.id, event.target.value || undefined)}><option value="">Selecciona una opción</option>{field.options.map(option => <option key={option}>{option}</option>)}</select> : field.type === "boolean" ? <select required={field.required} value={typeof value === "boolean" ? String(value) : ""} onChange={event => updateCustomValue(field.id, event.target.value === "" ? undefined : event.target.value === "true")}><option value="">Sin respuesta</option><option value="true">Sí</option><option value="false">No</option></select> : <input required={field.required} maxLength={250} value={typeof value === "string" ? value : ""} onChange={event => updateCustomValue(field.id, event.target.value || undefined)} />}</>;
            return field.type === "multiSelect" || field.type === "productRelation"
              ? <fieldset key={field.id} className="catalog-custom-value-field"><legend>{label}</legend>{control}</fieldset>
              : <Field key={field.id} label={label}>{control}</Field>;
          })}
        </div>}
      </div><footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={busy || photoBusy} onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy || photoBusy}>{photoBusy ? "Optimizando foto…" : busy ? "Guardando…" : persistedProduct ? "Guardar cambios" : "Crear producto"}</button></footer>
    </form>
  </CatalogDialog>;
}

function MovementForm({ state, onAction, kind, productId, onClose }: CatalogProps & { kind: "in" | "out"; productId?: number; onClose: () => void }) {
  const [selected, setSelected] = useState(productId ?? state.products.find((product) => product.active && !product.exchangeProduct)?.id ?? 0);
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState("");
  const [batchCode, setBatchCode] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const product = state.products.find((entry) => entry.id === selected);
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await onAction({ type: "stockMovement", productId: selected, kind, quantity, reason, batchCode, expiresAt }); onClose(); } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  }
  return <CatalogDialog title={kind === "in" ? "Ingreso de stock" : "Salida de stock"} onClose={() => !busy && onClose()} small><form onSubmit={save}><div className="catalog-dialog-body catalog-form-stack">{error && <p role="alert" className="error">{error}</p>}<Field label="Producto *"><select autoFocus required value={selected || ""} onChange={(e) => { setSelected(Number(e.target.value)); setBatchCode(""); setExpiresAt(""); }}><option value="" disabled>Selecciona un producto</option>{state.products.filter((entry) => entry.active && !entry.exchangeProduct).map((entry) => <option key={entry.id} value={entry.id}>{entry.code} — {entry.name}</option>)}</select></Field>{product && <div className="catalog-stock-balance">Stock disponible <strong>{quantityText(product.stock)} {product.unit}</strong></div>}<Field label="Cantidad *"><input type="number" min="0.001" step="0.001" required value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} /></Field>{product?.managesBatches && (kind === "in" ? <div className="catalog-form-grid"><Field label="Código de lote *"><input required maxLength={100} value={batchCode} onChange={(e) => setBatchCode(e.target.value)} /></Field><Field label="Vencimiento *"><input type="date" required value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></Field></div> : <Field label="Lote"><select value={batchCode} onChange={(e) => setBatchCode(e.target.value)}><option value="">Automático por vencimiento</option>{product.batches.filter((batch) => batch.stock > 0).map((batch) => <option key={batch.id} value={batch.code}>{batch.code} · {batch.expiresAt} · {batch.stock} disponibles</option>)}</select></Field>)}<Field label="Motivo *"><textarea required rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={kind === "in" ? "Compra, devolución, ajuste…" : "Merma, vencimiento, ajuste…"} /></Field></div><footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy || !selected}>{busy ? "Registrando…" : "Registrar movimiento"}</button></footer></form></CatalogDialog>;
}

export function InventoryPage({ state, onAction, legacyMode = false, showSalesLinks = false, initialProductId }: CatalogProps & { legacyMode?: boolean; showSalesLinks?: boolean; initialProductId?: string }) {
  const [query, setQuery] = useState(""); const [category, setCategory] = useState(""); const [lowStock, setLowStock] = useState(false); const [searchField, setSearchField] = useState("all");
  const [legacyType, setLegacyType] = useState<"all" | "product" | "service">("all");
  const [legacyColumns, setLegacyColumns] = useState<Record<LegacyProductColumn, boolean>>({ createdAt: false, id: false, code: false, warehouseId: true, warehouseName: false, categoryId: false, categoryName: false, name: true, unitId: false, unit: true, taxTypeId: false, taxType: false, averageCost: false, valuedStock: false, cost: true, currency: false, price: true, note: false, stock: true, minStock: false, icbper: false, multiplePrices: false, expiresAt: false, brand: false, weightKg: false, action: true });
  const [legacyWarehouseScope, setLegacyWarehouseScope] = useState<string>(legacyMode ? "all" : state.activeWarehouseId);
  const [legacyPageSize, setLegacyPageSize] = useState<10 | 25 | 50 | 100 | 300>(10);
  const [consolidatedProducts, setConsolidatedProducts] = useState<Product[] | null>(null);
  const [consolidatedBusy, setConsolidatedBusy] = useState(false); const [consolidatedError, setConsolidatedError] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [editor, setEditor] = useState<Product | "new" | null>(() => {
    if (!initialProductId || !/^\d+$/.test(initialProductId)) return null;
    const productId = Number(initialProductId);
    return Number.isSafeInteger(productId) && productId > 0 ? state.products.find(entry => entry.id === productId) || null : null;
  });
  const [showCustomFields, setShowCustomFields] = useState(false);
  const [movement, setMovement] = useState<{ kind: "in" | "out"; productId?: number } | null>(null);
  const [transfer, setTransfer] = useState(false); const [transformation, setTransformation] = useState(false);
  const [archive, setArchive] = useState<Product | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [page, setPage] = useState(1); const [sort, setSort] = useState<"name" | "stock" | "cost" | "price">("name"); const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc"); const [legacySort, setLegacySort] = useState<LegacyProductSort | null>(null); const [activeRowIndex, setActiveRowIndex] = useState<number | null>(null);
  const [columns, setColumns] = useState({ unit: true, stock: true, cost: true, price: true });
  const [importRows, setImportRows] = useState<ProductInput[]>([]); const [importFileName, setImportFileName] = useState(""); const [importBusy, setImportBusy] = useState(false); const [importError, setImportError] = useState(""); const [importNotice, setImportNotice] = useState("");
  const importInputRef = useRef<HTMLInputElement>(null); const updateInputRef = useRef<HTMLInputElement>(null);
  const [updateRows, setUpdateRows] = useState<ProductInput[]>([]); const [updateFileName, setUpdateFileName] = useState(""); const [updateBusy, setUpdateBusy] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const effectiveLegacyWarehouseScope = legacyWarehouseScope !== "all" && !state.warehouses.some(warehouse => warehouse.id === legacyWarehouseScope) ? state.activeWarehouseId : legacyWarehouseScope;
  const remoteInventoryScope = legacyMode && effectiveLegacyWarehouseScope !== state.activeWarehouseId;
  useEffect(() => { const handle = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); searchRef.current?.focus(); } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") { e.preventDefault(); if (!remoteInventoryScope) setEditor("new"); } }; window.addEventListener("keydown", handle); return () => window.removeEventListener("keydown", handle); }, [remoteInventoryScope]);
  useEffect(() => {
    if (!remoteInventoryScope) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (controller.signal.aborted) return;
      setConsolidatedProducts(null); setConsolidatedBusy(true); setConsolidatedError("");
      const params = new URLSearchParams({ branchId: state.activeBranchId });
      if (effectiveLegacyWarehouseScope !== "all") params.set("warehouseId", effectiveLegacyWarehouseScope);
      return fetch(`/api/inventory/consolidated?${params}`, { cache: "no-store", signal: controller.signal }).then(async response => {
        const result = await response.json() as { products?: Product[]; error?: string };
        if (!response.ok) throw new Error(result.error || "No se pudo consultar el stock consolidado.");
        setConsolidatedProducts(Array.isArray(result.products) ? result.products : []);
      });
    }).catch(cause => {
      if (!controller.signal.aborted) setConsolidatedError(errorMessage(cause));
    }).finally(() => { if (!controller.signal.aborted) setConsolidatedBusy(false); });
    return () => controller.abort();
  }, [remoteInventoryScope, effectiveLegacyWarehouseScope, state.activeBranchId]);
  const activeProducts = state.products.filter((product) => product.active);
  const archivedProducts = state.products.filter((product) => !product.active);
  const visibleProducts = showArchived ? archivedProducts : activeProducts;
  const consolidatedMode = remoteInventoryScope;
  const displayProducts = consolidatedMode ? (consolidatedProducts || []).filter(product => showArchived ? !product.active : product.active) : visibleProducts;
  const exportProducts = consolidatedMode ? displayProducts : state.products;
  const customFields = state.settings.productCustomFields || [];
  const searchFieldOptions = [{ id: "all", name: "Sin filtro" }, { id: "code", name: "Código" }, { id: "brand", name: "Marca" }, { id: "notes", name: "Detalle interno" }, ...customFields.map(field => ({ id: `custom:${field.id}`, name: field.name }))];
  const selectedSearchField = searchFieldOptions.find(field => field.id === searchField);
  const operableProducts = activeProducts.filter(product => !product.exchangeProduct);
  const filtered = displayProducts.filter((product) => {
    const isService = product.unit.toLocaleLowerCase() === "servicio";
    if (legacyMode && ((legacyType === "product" && isService) || (legacyType === "service" && !isService))) return false;
    if (lowStock && product.stock > product.minStock || category && product.categoryId !== Number(category)) return false;
    const field = searchField.startsWith("custom:") ? customFields.find(item => item.id === searchField.slice("custom:".length)) : undefined;
    const searchableText = searchField === "code" ? product.code : searchField === "brand" ? product.brand : searchField === "notes" ? product.notes : field ? productCustomValueText(product, field, state.products) : `${product.name} ${product.code} ${product.brand} ${(product.presentations || []).map(presentation => `${presentation.name} ${presentation.code}`).join(" ")} ${customFields.filter(item => item.searchable).map(item => productCustomValueText(product, item, state.products)).join(" ")}`;
    return String(searchableText).toLocaleLowerCase().includes(query.toLocaleLowerCase());
  }).sort((a, b) => {
    if (legacyMode && legacySort) {
      const left = legacyProductSortValue(a, legacySort.key, state.categories);
      const right = legacyProductSortValue(b, legacySort.key, state.categories);
      const comparison = typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right), "es", { numeric: true, sensitivity: "base" });
      return comparison * (legacySort.direction === "asc" ? 1 : -1);
    }
    const comparison = sort === "name" ? a.name.localeCompare(b.name, "es", { numeric: true, sensitivity: "base" }) : a[sort] - b[sort];
    return comparison * (sortDirection === "asc" ? 1 : -1);
  });
  const pageSize = legacyMode ? legacyPageSize : 10;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const rows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const keyboardRowIndex = activeRowIndex === null ? -1 : Math.min(activeRowIndex, Math.max(0, rows.length - 1));
  const selectedWarehouse = state.warehouses.find(warehouse => warehouse.id === effectiveLegacyWarehouseScope);
  const inventoryScopeLabel = effectiveLegacyWarehouseScope === "all" ? "Todos los almacenes permitidos" : selectedWarehouse?.name || state.warehouses.find(warehouse => warehouse.id === state.activeWarehouseId)?.name || "Almacén activo";
  const branchName = state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal";
  function modernSortHeader(key: "name" | "stock" | "cost" | "price", label: string) {
    const direction = sort === key ? sortDirection === "asc" ? "ascending" : "descending" : "none";
    const indicator = sort === key ? sortDirection === "asc" ? " ↑" : " ↓" : "";
    return <th aria-sort={direction}><button type="button" className="catalog-sort-button" onClick={() => { if (sort === key) setSortDirection(current => current === "asc" ? "desc" : "asc"); else { setSort(key); setSortDirection("asc"); } setPage(1); }}>{label}{indicator}</button></th>;
  }
  async function archiveProduct() { if (!archive) return; setBusy(true); setError(""); try { await onAction({ type: "archiveProduct", id: archive.id }); setArchive(null); } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); } }
  async function restoreProduct(product: Product) { setBusy(true); setError(""); try { await onAction({ type: "restoreProduct", id: product.id }); setImportNotice(`${product.name} volvió al inventario activo.`); } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); } }
  async function chooseImportFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget, file = input.files?.[0];
    if (!file) return;
    setImportError(""); setImportNotice(""); setImportRows([]);
    try { setImportRows(await parseProductFile(file, state)); setImportFileName(file.name); }
    catch (cause) { setImportError(errorMessage(cause)); }
    finally { input.value = ""; }
  }
  async function chooseUpdateFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget, file = input.files?.[0];
    if (!file) return;
    setImportError(""); setImportNotice(""); setUpdateRows([]);
    try { setUpdateRows(await parseProductUpdateFile(file, state)); setUpdateFileName(file.name); }
    catch (cause) { setImportError(errorMessage(cause)); }
    finally { input.value = ""; }
  }
  async function confirmUpdate(event: FormEvent) {
    event.preventDefault();
    if (!updateRows.length || updateBusy) return;
    setUpdateBusy(true); setImportError("");
    try {
      await onAction({ type: "updateProducts", products: updateRows });
      setImportNotice(`${updateRows.length} productos actualizados desde ${updateFileName}.`);
      setUpdateRows([]); setUpdateFileName("");
    } catch (cause) { setImportError(errorMessage(cause)); }
    finally { setUpdateBusy(false); }
  }
  async function confirmImport(event: FormEvent) {
    event.preventDefault();
    if (!importRows.length || importBusy) return;
    setImportBusy(true); setImportError("");
    try {
      await onAction({ type: "importProducts", products: importRows });
      setImportNotice(`${importRows.length} productos importados desde ${importFileName}.`);
      setImportRows([]); setImportFileName("");
    } catch (cause) { setImportError(errorMessage(cause)); }
    finally { setImportBusy(false); }
  }
  return <section className="catalog-page catalog-inventory" tabIndex={!legacyMode ? 0 : undefined} aria-label={!legacyMode ? "Inventario. Usa las flechas para navegar y Enter para abrir el producto." : undefined} onKeyDown={event => {
    if (legacyMode || !rows.length || (event.target instanceof HTMLElement && event.target.closest("button, a, input, select, textarea, dialog[open]"))) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const nextIndex = keyboardRowIndex < 0 ? (event.key === "ArrowDown" ? 0 : rows.length - 1) : keyboardRowIndex + (event.key === "ArrowDown" ? 1 : -1);
      setActiveRowIndex(Math.max(0, Math.min(rows.length - 1, nextIndex)));
    } else if (event.key === "Enter") {
      const product = rows[keyboardRowIndex];
      if (product && !showArchived && !consolidatedMode && !product.exchangeProduct) { event.preventDefault(); setEditor(product); }
    }
  }}>
    <div className="catalog-page-heading"><div className="catalog-title-icon"><Package size={26} /><div><h1>{legacyMode ? "Lista de Artículos" : "Gestión de Productos y Servicios"}</h1><p>{showArchived ? `${archivedProducts.length} archivados` : `${activeProducts.length} productos`} <span>· {branchName}</span></p></div></div><div className="catalog-heading-tools">{!legacyMode && <Link className="catalog-version-link" href="/sys/producto/listaproductos" title="Abrir la pantalla anterior de Gestión de Productos">Versión anterior</Link>}<span className="catalog-branch"><Package size={16} /> {branchName}</span></div></div>
    {legacyMode && <div className="catalog-legacy-banner" role="note"><span>Estás viendo la versión anterior de Gestión de Productos.</span><Link className="btn" href="/sys/inventarioproducto/index">Ir al nuevo módulo de inventario <ChevronRight size={15}/></Link></div>}
    {legacyMode && <nav className="catalog-legacy-quick-links" aria-label="Accesos rápidos">{showSalesLinks && <><Link href="/sys/documentoelectronico/index/03/nuevo">Boleta</Link><Link href="/sys/documentoelectronico/index/01/nuevo">Factura</Link><Link href="/sys/documentoelectronico/index/77/nuevo">Nota de Venta</Link><Link href="/sys/documentoelectronico/index/88/nuevo">Cotización</Link></>}<Link href="/sys/dashboard">Dashboard</Link></nav>}
    <div hidden><input ref={importInputRef} type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" aria-label="Importar productos desde Excel o CSV" onChange={event => void chooseImportFile(event)} /><input ref={updateInputRef} type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" aria-label="Actualizar productos existentes desde Excel o CSV" onChange={event => void chooseUpdateFile(event)} /></div>
    <div className="catalog-toolbar">{!legacyMode && <SearchBox inputRef={searchRef} value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Buscar código, nombre, marca…" />}{showArchived && <button type="button" className="btn" onClick={() => { setShowArchived(false); setLowStock(false); setPage(1); setError(""); }}><RotateCcw size={16} /> Volver a productos</button>}{legacyMode ? <details className="catalog-column-menu"><summary><Columns3 size={16} /> Columnas <b>{Object.values(legacyColumns).filter(Boolean).length}</b></summary><div className="catalog-legacy-column-options">{legacyProductColumns.map(({ key, label }) => <label key={key}><input type="checkbox" checked={legacyColumns[key]} onChange={event => setLegacyColumns(current => ({ ...current, [key]: event.target.checked }))} />{label}</label>)}</div></details> : <details className="catalog-column-menu"><summary><Columns3 size={16} /> Columnas <b>{1 + Object.values(columns).filter(Boolean).length}</b></summary><div>{([ ["unit", "Unidad"], ["stock", "Stock"], ["cost", "Precio compra"], ["price", "Precio venta"] ] as const).map(([key, label]) => <label key={key}><input type="checkbox" checked={columns[key]} onChange={(e) => setColumns({ ...columns, [key]: e.target.checked })} />{label}</label>)}</div></details>}<Link className="btn" href="/sys/inventarioproducto/auditoria"><History size={16} /> Historial</Link><button type="button" className={`btn ${showArchived ? "catalog-mode-hidden" : ""}`} onClick={() => setShowCustomFields(true)}><Tag size={16} /> Campos personalizados</button>{!legacyMode && <button type="button" className={`btn primary catalog-new-product ${showArchived ? "catalog-mode-hidden" : ""}`} disabled={consolidatedMode} onClick={() => setEditor("new")}><Plus size={17} /> Nuevo producto <kbd>Ctrl N</kbd></button>}</div>
    {importNotice && <p className="success-message" role="status">{importNotice}</p>}{importError && !importRows.length && <p className="error" role="alert">{importError}</p>}{error && !archive && <p className="error" role="alert">{error}</p>}
    <div className={"catalog-operation-row " + (showArchived ? "catalog-mode-hidden" : "")}>
      <div className="catalog-operation-group">
        <span>OPERAR</span>
        {legacyMode && <button type="button" disabled={consolidatedMode} title={consolidatedMode ? "Cambia al almacén activo para registrar productos" : "Registrar producto o servicio"} onClick={() => setEditor("new")}><Plus size={17} /> Registrar producto/servicio</button>}
        <button type="button" disabled={consolidatedMode || !operableProducts.length} onClick={() => setMovement({ kind: "in" })}><ArrowDownToLine size={17} /> {legacyMode ? "Ingresos" : "Ingreso"}</button>
        <button type="button" disabled={consolidatedMode || !operableProducts.length} onClick={() => setMovement({ kind: "out" })}><ArrowUpFromLine size={17} /> {legacyMode ? "Salidas" : "Salida"}</button>
        <button type="button" disabled={consolidatedMode || !operableProducts.length || !state.warehouses.some(warehouse => warehouse.id !== state.activeWarehouseId)} onClick={() => setTransfer(true)}><ArrowRightLeft size={16} /> {legacyMode ? "Traslados" : "Traslado"}</button>
        <button type="button" disabled={consolidatedMode || operableProducts.filter(product => !product.system && product.unit.toLocaleLowerCase() !== "servicio").length < 2} onClick={() => setTransformation(true)}><Sparkles size={16} /> Transformación</button>
        {legacyMode && <>
          <button type="button" disabled={consolidatedMode} onClick={() => importInputRef.current?.click()}><FileSpreadsheet size={15} /> Importar</button>
          <button type="button" disabled={consolidatedMode} onClick={() => updateInputRef.current?.click()}><FileSpreadsheet size={15} /> Actualizar en lote</button>
        </>}
      </div>
      <details className="catalog-more-actions">
        <summary>Más acciones <ChevronRight size={13} /></summary>
        <div className="catalog-more-actions-menu">
          <Link href="/sys/reportekardex/kardexdeproducto"><BarChart3 size={15} /> Ver kardex valorizado</Link>
          <Link href="/sys/category"><Tag size={15} /> Gestionar categorías</Link>
          <button type="button" disabled={consolidatedMode} onClick={() => { setLegacyWarehouseScope(state.activeWarehouseId); setShowArchived(true); setLowStock(false); setPage(1); setError(""); }}><Archive size={15} /> Archivados ({archivedProducts.length})</button>
          <button type="button" onClick={() => void downloadProductTemplate(state.settings.productCustomFields || []).catch(cause => setImportError(errorMessage(cause)))}><Download size={15} /> Plantilla Excel</button>
          {!legacyMode && <button type="button" disabled={consolidatedMode} onClick={() => importInputRef.current?.click()}><FileSpreadsheet size={15} /> Importar nuevos</button>}
          {!legacyMode && <button type="button" disabled={consolidatedMode} onClick={() => updateInputRef.current?.click()}><FileSpreadsheet size={15} /> Actualizar existentes</button>}
          <button type="button" disabled={consolidatedMode && consolidatedBusy} onClick={() => void downloadProducts(exportProducts, state.categories, state.settings.productCustomFields || []).catch(cause => setImportError(errorMessage(cause)))}><Download size={15} /> Exportar Excel</button>
        </div>
      </details>
      {!legacyMode && <Link className="btn" href="/sys/reportekardex/kardexdeproducto"><BarChart3 size={17} /> Reportes de movimientos · Mes actual</Link>}
    </div>
    <div className={`catalog-filter-panel ${legacyMode ? "catalog-legacy-filter-panel" : ""}`}>{legacyMode && <><Field label="Almacén: *"><select value={effectiveLegacyWarehouseScope} onChange={event => { setLegacyWarehouseScope(event.target.value); setPage(1); }}><option value="all">Mostrar Productos/Servicios en Todos los Almacenes</option>{state.warehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.name} (ID: {warehouse.id})</option>)}</select></Field><Field label="Tipo: *"><select value={legacyType} onChange={event => { setLegacyType(event.target.value as typeof legacyType); setPage(1); }}><option value="all">Mostrar Productos y Servicios</option><option value="product">Mostrar Solo Productos</option><option value="service">Mostrar Solo Servicios</option></select></Field><Field label="Show:"><select value={legacyPageSize} onChange={event => { setLegacyPageSize(Number(event.target.value) as typeof legacyPageSize); setPage(1); }}>{([10, 25, 50, 100, 300] as const).map(size => <option key={size} value={size}>{size}</option>)}</select></Field></>}{!legacyMode && <div className={`catalog-pills ${showArchived ? "catalog-mode-hidden" : ""}`}><button type="button" className={!lowStock ? "selected" : ""} onClick={() => { setLowStock(false); setPage(1); }}>● Todos</button><button type="button" className={lowStock ? "selected" : ""} onClick={() => { setLowStock(true); setPage(1); }}><i /> Stock bajo</button></div>}<Field label="Filtrar por campo"><select value={selectedSearchField ? searchField : "all"} onChange={event => { setSearchField(event.target.value); setPage(1); }}>{searchFieldOptions.map(field => <option key={field.id} value={field.id}>{field.name}</option>)}</select></Field><Field label="Categoría"><select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}><option value="">Todas las categorías</option>{state.categories.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></Field><Field label="Ordenar por"><select value={sort} onChange={(e) => { setSort(e.target.value as typeof sort); setSortDirection("asc"); }}><option value="name">Nombre del producto</option><option value="stock">Stock: menor a mayor</option><option value="cost">Precio compra: menor a mayor</option><option value="price">Precio: menor a mayor</option></select></Field></div>
    {legacyMode && <div className="catalog-legacy-export"><button type="button" className="btn" disabled={!filtered.length || (consolidatedMode && consolidatedBusy)} onClick={() => void downloadProducts(filtered, state.categories, state.settings.productCustomFields || []).catch(cause => setImportError(errorMessage(cause)))}><Download size={16}/> EXP. VISTA · {filtered.length}</button></div>}
    {legacyMode && <div className="catalog-legacy-search"><label htmlFor="catalog-legacy-filter">Filter:</label><input id="catalog-legacy-filter" ref={searchRef} type="search" aria-label="Filter" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} /></div>}
    {consolidatedBusy && <p className="catalog-scope-message" role="status">Consultando existencias del alcance seleccionado…</p>}{consolidatedError && <p className="error" role="alert">{consolidatedError}</p>}{consolidatedMode && !consolidatedBusy && !consolidatedError && <p className="catalog-scope-message" role="note">Vista de solo lectura: {inventoryScopeLabel}. Cambia al almacén activo para registrar movimientos, editar productos o importar.</p>}
    {legacyMode && displayProducts.length > 0 && <LegacyInventoryTable rows={rows} page={currentPage} count={filtered.length} pageSize={legacyPageSize} onPage={setPage} columns={legacyColumns} categories={state.categories} warehouseId={effectiveLegacyWarehouseScope === "all" ? "0" : effectiveLegacyWarehouseScope} warehouseLabel={inventoryScopeLabel} archived={showArchived} consolidated={consolidatedMode} busy={busy} sort={legacySort} onSort={key => { setLegacySort(current => current?.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" }); setPage(1); }} onEdit={product => setEditor(product)} onMovement={product => setMovement({ kind: "in", productId: product.id })} onArchive={product => { setError(""); setArchive(product); }} onRestore={product => { void restoreProduct(product); }} />}
    {legacyMode && displayProducts.length === 0 && !consolidatedBusy && !consolidatedError && <div className="catalog-table-card catalog-empty"><span className="catalog-empty-icon"><Package size={39} strokeWidth={1.3} /></span><h2>No hay artículos que coincidan con estos filtros</h2><p>Prueba otro tipo de artículo o cambia el almacén seleccionado.</p>{!consolidatedMode && !showArchived && <button type="button" className="btn primary" onClick={() => setEditor("new")}><Plus size={17} /> Crear primer producto</button>}</div>}
    {!legacyMode && (displayProducts.length ? <div className="catalog-table-card"><div className="table-wrap"><table className="data-table catalog-table"><thead><tr>{modernSortHeader("name", "Producto")}{columns.unit && <th>Unidad</th>}{columns.stock && modernSortHeader("stock", "Stock")}{columns.cost && modernSortHeader("cost", "Precio compra")}{columns.price && modernSortHeader("price", "Precio")}<th>Acciones</th></tr></thead><tbody>{rows.map((product, index) => <tr key={product.id} className={keyboardRowIndex === index ? "catalog-inventory-row-active" : ""} onMouseEnter={() => setActiveRowIndex(index)}><td><div className="catalog-product-cell">{product.photoUrl ? <Image className="catalog-product-thumb" src={product.photoUrl} alt="" width={36} height={36} unoptimized/> : <span className="catalog-product-thumb catalog-product-thumb-empty"><Package size={17}/></span>}<span><button type="button" className="catalog-product-name" disabled={showArchived || consolidatedMode || product.exchangeProduct} title={consolidatedMode ? "Cambia al almacén activo para editar" : showArchived ? "Restaura el producto para editarlo" : product.exchangeProduct ? "Reservado para POS Divisas" : "Editar producto"} onClick={() => setEditor(product)}>{product.name}</button><small className="catalog-row-subtitle">{product.code}{product.brand ? ` · ${product.brand}` : ""}{showArchived ? " · Archivado" : ""}{product.managesBatches ? " · Lotes" : ""}{product.exchangeProduct ? " · POS Divisas" : ""}</small></span></div></td>{columns.unit && <td>{product.unit}</td>}{columns.stock && <td><span className={`catalog-status ${product.stock <= product.minStock ? "warning" : ""}`}>{quantityText(product.stock)}</span></td>}{columns.cost && <td>{money(product.cost)}</td>}{columns.price && <td><strong>{moneyInCurrency(product.price, product.priceCurrency || "PEN")}</strong></td>}<td><div className="catalog-row-actions">{showArchived ? <button type="button" aria-label={`Restaurar ${product.name}`} disabled={busy || consolidatedMode} title="Restaurar producto" onClick={() => void restoreProduct(product)}><RotateCcw size={16} /></button> : <><button type="button" aria-label={`Editar ${product.name}`} disabled={consolidatedMode || product.exchangeProduct} title={consolidatedMode ? "Cambia al almacén activo para editar" : product.exchangeProduct ? "Reservado para POS Divisas" : "Editar producto"} onClick={() => setEditor(product)}><Pencil size={16} /></button><button type="button" aria-label={`Ingreso de ${product.name}`} disabled={consolidatedMode || product.exchangeProduct} title={consolidatedMode ? "Cambia al almacén activo para mover stock" : product.exchangeProduct ? "El stock se administra en POS Divisas" : "Ingresar stock"} onClick={() => setMovement({ kind: "in", productId: product.id })}><ArrowDownToLine size={16} /></button><button type="button" aria-label={`Archivar ${product.name}`} disabled={consolidatedMode || product.exchangeProduct} title={consolidatedMode ? "Cambia al almacén activo para archivar" : product.exchangeProduct ? "Reservado para POS Divisas" : "Archivar producto"} onClick={() => { setError(""); setArchive(product); }}><Archive size={16} /></button></>}</div></td></tr>)}{!rows.length && <tr><td colSpan={2 + Number(columns.unit) + Number(columns.stock) + Number(columns.cost) + Number(columns.price)} className="catalog-no-results">No hay productos que coincidan con los filtros.</td></tr>}</tbody></table></div><Pager page={currentPage} count={filtered.length} pageSize={10} onPage={setPage} /></div> : !consolidatedBusy && !consolidatedError ? <div className="catalog-table-card catalog-empty"><span className="catalog-empty-icon"><Package size={39} strokeWidth={1.3} /></span><h2>{showArchived ? "No hay productos archivados" : legacyMode ? "No hay artículos que coincidan con estos filtros" : "Aún no tienes productos registrados"}</h2><p>{showArchived ? "Los productos que archives aparecerán aquí y podrás restaurarlos." : legacyMode ? "Prueba otro tipo de artículo o cambia el almacén seleccionado." : <>Los productos te permiten manejar stock, lotes y vencimientos.<br />Empieza creando el primero.</>}</p>{!showArchived && !consolidatedMode && <div className="catalog-empty-actions"><button type="button" className="btn primary" onClick={() => setEditor("new")}><Plus size={17} /> Crear primer producto</button><button type="button" className="btn" onClick={() => importInputRef.current?.click()}><FileSpreadsheet size={17} /> Importar desde Excel</button></div>}</div> : null)}
    <div className="catalog-key-hints">{!legacyMode && <><kbd>↑</kbd> <kbd>↓</kbd> navegar <span>·</span> <kbd>Enter</kbd> abrir detalle <span>·</span></>}<kbd>Ctrl</kbd> + <kbd>K</kbd> buscar <span>·</span> <kbd>Ctrl</kbd> + <kbd>N</kbd> nuevo producto <span>·</span> <kbd>Esc</kbd> cerrar</div>
    {showCustomFields && <ProductCustomFieldsDialog state={state} onAction={onAction} onClose={() => setShowCustomFields(false)} />}
    {editor && <ProductForm key={editor === "new" ? "new" : editor.id} state={state} onAction={onAction} product={editor === "new" ? undefined : editor} onClose={() => setEditor(null)} />}
    {importRows.length > 0 && <CatalogDialog title={`Importar ${importRows.length} productos`} onClose={() => !importBusy && setImportRows([])}><form onSubmit={confirmImport}><div className="catalog-dialog-body">{importError && <p className="error" role="alert">{importError}</p>}<p>Archivo: <strong>{importFileName}</strong>. Se crearán productos nuevos en {branchName} y almacén activo. Si un código ya existe, toda la importación se cancela.</p><div className="table-wrap"><table className="data-table"><thead><tr><th>Código</th><th>Producto</th><th>Unidad</th><th>Precio</th><th>Stock inicial</th></tr></thead><tbody>{importRows.slice(0, 8).map((item, index) => <tr key={`${item.code}-${index}`}><td>{item.code}</td><td>{item.name}</td><td>{item.unit}</td><td>{moneyInCurrency(item.price, item.priceCurrency || "PEN")}</td><td>{quantityText(item.stock)}</td></tr>)}</tbody></table></div>{importRows.length > 8 && <p className="muted">Vista previa de 8 de {importRows.length} productos.</p>}<p className="muted">Máximo 200 productos por archivo. Las categorías deben existir antes de importar.</p></div><footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={importBusy} onClick={() => setImportRows([])}>Cancelar</button><button type="submit" className="btn primary" disabled={importBusy}>{importBusy ? "Importando…" : `Importar ${importRows.length} productos`}</button></footer></form></CatalogDialog>}
    {updateRows.length > 0 && <CatalogDialog title={`Actualizar ${updateRows.length} productos`} onClose={() => !updateBusy && setUpdateRows([])}><form onSubmit={confirmUpdate}><div className="catalog-dialog-body">{importError && <p className="error" role="alert">{importError}</p>}<p>Archivo: <strong>{updateFileName}</strong>. Se actualizarán coincidencias por código en {branchName}; las celdas vacías conservarán el dato actual y el stock solo cambia con movimientos.</p><div className="table-wrap"><table className="data-table"><thead><tr><th>Código</th><th>Producto</th><th>Precio</th><th>Costo</th><th>Stock mínimo</th></tr></thead><tbody>{updateRows.slice(0, 8).map((item, index) => <tr key={`${item.id}-${index}`}><td>{item.code}</td><td>{item.name}</td><td>{moneyInCurrency(item.price, item.priceCurrency || "PEN")}</td><td>{money(item.cost)}</td><td>{quantityText(item.minStock)}</td></tr>)}</tbody></table></div>{updateRows.length > 8 && <p className="muted">Vista previa de 8 de {updateRows.length} productos.</p>}<p className="muted">Máximo 200 filas. Si una fila falla, no se guarda ningún cambio.</p></div><footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={updateBusy} onClick={() => setUpdateRows([])}>Cancelar</button><button type="submit" className="btn primary" disabled={updateBusy}>{updateBusy ? "Actualizando…" : `Actualizar ${updateRows.length} productos`}</button></footer></form></CatalogDialog>}
    {movement && <MovementForm state={state} onAction={onAction} {...movement} onClose={() => setMovement(null)} />}
    {transfer && <TransferForm state={state} onAction={onAction} onClose={() => setTransfer(false)} />}{transformation && <TransformationForm state={state} onAction={onAction} onClose={() => setTransformation(false)} />}
    {archive && <CatalogDialog title="Archivar producto" small onClose={() => !busy && setArchive(null)}><div className="catalog-dialog-body"><p><strong>{archive.name}</strong> dejará de aparecer en el catálogo de ventas. Su historial se conservará.</p>{error && <p className="error" role="alert">{error}</p>}</div><footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={busy} onClick={() => setArchive(null)}>Cancelar</button><button type="button" className="btn danger" disabled={busy} onClick={archiveProduct}>{busy ? "Archivando…" : "Archivar producto"}</button></footer></CatalogDialog>}
  </section>;
}

interface LegacyInventoryTableProps {
  rows: Product[]; page: number; pageSize: 10 | 25 | 50 | 100 | 300; count: number; onPage: (page: number) => void;
  columns: Record<LegacyProductColumn, boolean>;
  sort: LegacyProductSort | null; onSort: (key: LegacyProductColumn) => void;
  categories: Category[];
  warehouseId: string; warehouseLabel: string;
  archived: boolean; consolidated: boolean; busy: boolean;
  onEdit: (product: Product) => void; onMovement: (product: Product) => void;
  onArchive: (product: Product) => void; onRestore: (product: Product) => void;
}

function LegacyInventoryTable({ rows, page, pageSize, count, onPage, columns, categories, warehouseId, warehouseLabel, archived, consolidated, busy, sort, onSort, onEdit, onMovement, onArchive, onRestore }: LegacyInventoryTableProps) {
  const visibleColumns = legacyProductColumns.filter(column => columns[column.key]);
  function sortHeader(key: LegacyProductColumn, label: string) {
    const direction = sort?.key === key ? sort.direction === "asc" ? "ascending" : "descending" : "none";
    const indicator = sort?.key === key ? sort.direction === "asc" ? " ↑" : " ↓" : "";
    return <th key={key} aria-sort={direction}><button type="button" className="catalog-sort-button" onClick={() => onSort(key)}>{label}{indicator}</button></th>;
  }
  function value(product: Product, column: LegacyProductColumn): ReactNode {
    const currency = product.priceCurrency || "PEN";
    switch (column) {
      case "createdAt": return "—";
      case "id": return product.id;
      case "code": return product.code || "—";
      case "name": return <button type="button" className="catalog-product-name" disabled={archived || consolidated || product.exchangeProduct} title={consolidated ? "Cambia al almacén activo para editar" : product.exchangeProduct ? "Reservado para POS Divisas" : archived ? "Restaura el producto para editarlo" : "Editar producto"} onClick={() => onEdit(product)}>{product.name}</button>;
      case "warehouseId": return warehouseId;
      case "warehouseName": return warehouseLabel;
      case "categoryId": return product.categoryId ?? "—";
      case "categoryName": return categories.find(item => item.id === product.categoryId)?.name || "—";
      case "unitId": return "—";
      case "unit": return product.unit || "—";
      case "taxTypeId": return String(product.taxType || "—");
      case "taxType": return productTaxTypeOptions.find(([code]) => code === product.taxType)?.[1] || String(product.taxType || "—");
      case "averageCost": return money(product.cost);
      case "valuedStock": return money(product.cost * product.stock);
      case "cost": return money(product.cost);
      case "currency": return currency;
      case "price": return moneyInCurrency(product.price, currency);
      case "note": return product.notes || "—";
      case "stock": return <span className={`catalog-status ${product.stock <= product.minStock ? "warning" : ""}`}>{quantityText(product.stock)}</span>;
      case "minStock": return quantityText(product.minStock);
      case "icbper": return product.icbper ? "Sí" : "No";
      case "multiplePrices": return product.multiplePrices ? product.priceOptions?.map(item => `${item.name}: ${moneyInCurrency(item.price, currency)}`).join("; ") || "Sí" : "No";
      case "expiresAt": return product.batches.filter(batch => batch.stock > 0).map(batch => `${batch.code} · ${batch.expiresAt}`).join("; ") || "—";
      case "brand": return product.brand || "—";
      case "weightKg": return product.weightKg === undefined ? "—" : quantityText(product.weightKg);
      case "action": return null;
    }
  }
  function actions(product: Product) {
    return <div className="catalog-row-actions">{archived ? <button type="button" aria-label={`Restaurar ${product.name}`} disabled={busy || consolidated} title="Restaurar producto" onClick={() => onRestore(product)}><RotateCcw size={16} /></button> : <><button type="button" aria-label={`Editar ${product.name}`} disabled={consolidated || product.exchangeProduct} title={consolidated ? "Cambia al almacén activo para editar" : product.exchangeProduct ? "Reservado para POS Divisas" : "Editar producto"} onClick={() => onEdit(product)}><Pencil size={16} /></button><button type="button" aria-label={`Ingreso de ${product.name}`} disabled={consolidated || product.exchangeProduct} title={consolidated ? "Cambia al almacén activo para mover stock" : product.exchangeProduct ? "El stock se administra en POS Divisas" : "Ingresar stock"} onClick={() => onMovement(product)}><ArrowDownToLine size={16} /></button><button type="button" aria-label={`Archivar ${product.name}`} disabled={consolidated || product.exchangeProduct} title={consolidated ? "Cambia al almacén activo para archivar" : product.exchangeProduct ? "Reservado para POS Divisas" : "Archivar producto"} onClick={() => onArchive(product)}><Archive size={16} /></button></>}</div>;
  }
  return <div className="catalog-table-card"><div className="table-wrap"><table className="data-table catalog-table catalog-legacy-table"><thead><tr>{visibleColumns.map(column => sortHeader(column.key, column.label))}</tr></thead><tbody>{rows.map(product => <tr key={product.id}>{visibleColumns.map(column => <td key={column.key}>{column.key === "action" ? actions(product) : value(product, column.key)}</td>)}</tr>)}{!rows.length && <tr><td colSpan={Math.max(1, visibleColumns.length)} className="catalog-no-results">No hay artículos que coincidan con los filtros.</td></tr>}</tbody></table></div><Pager page={page} count={count} pageSize={pageSize} onPage={onPage} /></div>;
}

function TransferForm({ state, onAction, onClose }: CatalogProps & { onClose: () => void }) {
  const products = state.products.filter(product => product.active && !product.exchangeProduct && product.unit.toLowerCase() !== "servicio");
  const destinations = state.warehouses.filter(warehouse => warehouse.id !== state.activeWarehouseId);
  const [productId, setProductId] = useState(products[0]?.id || 0);
  const [destinationWarehouseId, setDestinationWarehouseId] = useState(destinations[0]?.id || "");
  const [amount, setAmount] = useState(1);
  const [batchCode, setBatchCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const product = products.find(item => item.id === productId);
  const destination = destinations.find(warehouse => warehouse.id === destinationWarehouseId);
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { if (!destination) throw new Error("Selecciona un almacén de destino."); await onAction({ type: "transferStock", productId, quantity: amount, destinationBranchId: destination.branchId, destinationWarehouseId: destination.id, batchCode }); onClose(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return <CatalogDialog title="Transferir stock entre almacenes" small onClose={() => !busy && onClose()}>
    <form onSubmit={save}><div className="catalog-dialog-body catalog-form-stack">
      {error && <p role="alert" className="error">{error}</p>}
      {!products.length && <p>No hay productos con inventario para transferir.</p>}
      <Field label="Origen"><input readOnly value={`${state.branches.find(branch => branch.id === state.activeBranchId)?.name || "Sucursal principal"} · ${state.warehouses.find(warehouse => warehouse.id === state.activeWarehouseId)?.name || "Almacén principal"}`}/></Field>
      <Field label="Almacén de destino *"><select required value={destinationWarehouseId} onChange={event => setDestinationWarehouseId(event.target.value)}>{destinations.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{state.branches.find(branch => branch.id === warehouse.branchId)?.name || "Sucursal"} · {warehouse.name}</option>)}</select></Field>
      <Field label="Producto *"><select required value={productId || ""} onChange={event => { setProductId(Number(event.target.value)); setBatchCode(""); }}>{products.map(entry => <option key={entry.id} value={entry.id}>{entry.code} — {entry.name}</option>)}</select></Field>
      {product && <div className="catalog-stock-balance">Disponible en origen<strong>{quantityText(product.stock)} {product.unit}</strong></div>}
      <Field label="Cantidad *"><input type="number" min="0.001" step="0.001" required value={amount} onChange={event => setAmount(Number(event.target.value))}/></Field>
      {product?.managesBatches && <Field label="Lote"><select value={batchCode} onChange={event => setBatchCode(event.target.value)}><option value="">Asignar por vencimiento (FEFO)</option>{product.batches.filter(batch => batch.stock > 0).map(batch => <option key={batch.id} value={batch.code}>{batch.code} · vence {batch.expiresAt} · {quantityText(batch.stock)}</option>)}</select></Field>}
      <p className="muted">Se registrará una salida en origen y un ingreso en destino. Los lotes conservarán código y vencimiento.</p>
    </div><footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy || !products.length || !destination}>{busy ? "Transfiriendo…" : "Confirmar transferencia"}</button></footer></form>
  </CatalogDialog>;
}

function TransformationForm({ state, onAction, onClose }: CatalogProps & { onClose: () => void }) {
  const products = state.products.filter(product => product.active && !product.system && !product.exchangeProduct && product.unit.toLocaleLowerCase() !== "servicio");
  const [sourceProductId, setSourceProductId] = useState(products[0]?.id || 0);
  const [destinationProductId, setDestinationProductId] = useState(products[1]?.id || 0);
  const [sourceQuantity, setSourceQuantity] = useState(1);
  const [destinationQuantity, setDestinationQuantity] = useState(1);
  const [sourceBatchCode, setSourceBatchCode] = useState("");
  const [destinationBatchCode, setDestinationBatchCode] = useState("");
  const [destinationExpiresAt, setDestinationExpiresAt] = useState(localDay());
  const [reason, setReason] = useState("Reempaque o transformación");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const source = products.find(product => product.id === sourceProductId);
  const destination = products.find(product => product.id === destinationProductId);
  const currentDay = localDay();
  const available = source ? source.managesBatches
    ? source.batches.filter(batch => batch.expiresAt >= currentDay).reduce((sum, batch) => sum + batch.stock, 0)
    : source.stock : 0;
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (!source || !destination) throw new Error("Selecciona productos de origen y destino.");
      if (source.id === destination.id) throw new Error("Elige dos productos distintos.");
      await onAction({ type: "transformStock", sourceProductId: source.id, destinationProductId: destination.id, sourceQuantity, destinationQuantity, sourceBatchCode, destinationBatchCode, destinationExpiresAt, reason });
      onClose();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return <CatalogDialog title="Transformación de inventario" small onClose={() => !busy && onClose()}>
    <form onSubmit={save}><div className="catalog-dialog-body catalog-form-stack catalog-transformation-form">
      {error && <p role="alert" className="error">{error}</p>}
      {!products.length && <p>No hay productos activos aptos para transformar.</p>}
      <p className="muted">Consume un producto y registra su rendimiento como otro producto dentro del almacén activo.</p>
      <Field label="Producto de origen *"><select required value={sourceProductId || ""} onChange={event => { const nextId = Number(event.target.value); setSourceProductId(nextId); setSourceBatchCode(""); if (destinationProductId === nextId) setDestinationProductId(products.find(product => product.id !== nextId)?.id || 0); }}>{products.map(product => <option key={product.id} value={product.id}>{product.code} — {product.name}</option>)}</select></Field>
      {source && <div className="catalog-stock-balance">Disponible vigente<strong>{quantityText(available)} {source.unit}</strong></div>}
      <Field label={`Cantidad consumida (${source?.unit || "unidad"}) *`}><input type="number" min="0.001" step="0.001" required value={sourceQuantity} onChange={event => setSourceQuantity(Number(event.target.value))}/></Field>
      {source?.managesBatches && <Field label="Lote consumido"><select value={sourceBatchCode} onChange={event => setSourceBatchCode(event.target.value)}><option value="">Asignar por vencimiento (FEFO)</option>{source.batches.filter(batch => batch.stock > 0 && batch.expiresAt >= currentDay).map(batch => <option key={batch.id} value={batch.code}>{batch.code} · vence {batch.expiresAt} · {quantityText(batch.stock)}</option>)}</select></Field>}
      <Field label="Producto producido *"><select required value={destinationProductId || ""} onChange={event => { setDestinationProductId(Number(event.target.value)); setDestinationBatchCode(""); }}>{products.map(product => <option key={product.id} value={product.id} disabled={product.id === sourceProductId}>{product.code} — {product.name}</option>)}</select></Field>
      <Field label={`Cantidad producida (${destination?.unit || "unidad"}) *`}><input type="number" min="0.001" step="0.001" required value={destinationQuantity} onChange={event => setDestinationQuantity(Number(event.target.value))}/></Field>
      {destination?.managesBatches && <><Field label="Lote producido *"><input required maxLength={80} value={destinationBatchCode} onChange={event => setDestinationBatchCode(event.target.value)} /></Field><Field label="Vencimiento *"><input type="date" required min={currentDay} value={destinationExpiresAt} onChange={event => setDestinationExpiresAt(event.target.value)} /></Field></>}
      <Field label="Motivo *"><input required maxLength={300} value={reason} onChange={event => setReason(event.target.value)} /></Field>
      <p className="muted">Se generan dos movimientos enlazados. El costo consumido se transfiere al costo unitario producido.</p>
    </div><footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy || products.length < 2 || !source || !destination || source.id === destination.id}>{busy ? "Transformando…" : "Confirmar transformación"}</button></footer></form>
  </CatalogDialog>;
}

function ClientForm({ client, state, onAction, onClose }: CatalogProps & { client?: Client; onClose: () => void }) {
  const [form, setForm] = useState<ClientInput>(() => client ? { ...client, customValues: { ...(client.customValues || {}) } } : { documentType: "RUC", documentTypeSourceCode: "6", code: "", document: "", name: "", email: "", phone: "", landline: "", detraccionAccount: "", address: "", district: "", districtUbigeo: "", notes: "", nationality: "", birthDate: "", sex: "", countryOfResidence: "", customValues: {} });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [photoPreview, setPhotoPreview] = useState(client?.photoUrl || ""), [photoBusy, setPhotoBusy] = useState(false);
  const customFields = state.settings.clientCustomFields || [];
  function update<K extends keyof ClientInput>(key: K, value: ClientInput[K]) { setForm(current => ({ ...current, [key]: value })); }
  function updateCustomValue(id: string, value: string | number | boolean | undefined) {
    setForm(current => { const customValues = { ...(current.customValues || {}) }; if (value === undefined || value === "") delete customValues[id]; else customValues[id] = value; return { ...current, customValues }; });
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (photoBusy) return; const values = new FormData(event.currentTarget); setBusy(true); setError("");
    try { await onAction({ type: "saveClient", client: { ...form, district: String(values.get("district") || ""), districtUbigeo: String(values.get("districtUbigeo") || "") } }); onClose(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  async function processClientPhoto(file: File) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 5_000_000) { setError("Elige una foto JPG, PNG o WebP de hasta 5 MB."); return; }
    setPhotoBusy(true); setError("");
    try {
      const dataUrl = await blobDataUrl(await optimizeProductPhoto(file));
      update("photoDataUrl", dataUrl); setPhotoPreview(dataUrl);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setPhotoBusy(false); }
  }
  function chooseClientPhoto(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget, file = input.files?.[0];
    input.value = "";
    if (file) void processClientPhoto(file);
  }
  function customControl(field: ClientCustomFieldDefinition) {
    const value = form.customValues?.[field.id], required = field.required;
    if (field.type === "longText") return <textarea required={required} rows={3} maxLength={2000} value={typeof value === "string" ? value : ""} onChange={event => updateCustomValue(field.id, event.target.value || undefined)}/>;
    if (field.type === "number") return <input required={required} type="number" min="0" step="any" value={typeof value === "number" ? value : ""} onChange={event => updateCustomValue(field.id, event.target.value === "" ? undefined : Number(event.target.value))}/>;
    if (field.type === "date") return <input required={required} type="date" value={typeof value === "string" ? value : ""} onChange={event => updateCustomValue(field.id, event.target.value || undefined)}/>;
    if (field.type === "select") return <select required={required} value={typeof value === "string" ? value : ""} onChange={event => updateCustomValue(field.id, event.target.value || undefined)}><option value="">Selecciona una opción</option>{field.options.map(option => <option key={option}>{option}</option>)}</select>;
    if (field.type === "boolean") return <select required={required} value={typeof value === "boolean" ? String(value) : ""} onChange={event => updateCustomValue(field.id, event.target.value === "" ? undefined : event.target.value === "true")}><option value="">Sin respuesta</option><option value="true">Sí</option><option value="false">No</option></select>;
    return <input required={required} maxLength={250} value={typeof value === "string" ? value : ""} onChange={event => updateCustomValue(field.id, event.target.value || undefined)}/>;
  }
  return <CatalogDialog title={client ? "Editar cliente" : "Nuevo cliente"} drawer onClose={() => !busy && !photoBusy && onClose()}><form className="catalog-client-form" onSubmit={save}><div className="catalog-dialog-body">{error && <p className="error" role="alert">{error}</p>}<div className="catalog-client-avatar"><UserRound size={25} /><span><strong>Datos del cliente</strong><small>Información para sus comprobantes</small></span></div><div className="catalog-client-photo"><div className="catalog-client-photo-preview">{photoPreview ? <Image src={photoPreview} alt={`Foto de ${form.name || "cliente"}`} width={76} height={76} unoptimized/> : <UserRound size={28}/>}</div><div className="catalog-client-photo-controls"><Field label="Foto privada del cliente" hint="JPG, PNG o WebP · máximo 5 MB; se optimiza al guardar"><input type="file" accept="image/jpeg,image/png,image/webp" disabled={photoBusy || busy} onChange={chooseClientPhoto}/></Field>{photoPreview && <button type="button" className="btn" disabled={photoBusy || busy} onClick={() => { update("photoDataUrl", ""); setPhotoPreview(""); }}>Quitar foto</button>}</div></div><div className="catalog-form-grid"><Field label="Tipo de documento"><select value={form.documentTypeSourceCode || clientTypeSourceCodes[form.documentType]} onChange={event => { const option = clientDocumentOptions.find(item => item.code === event.target.value); if (!option) return; update("documentType", option.documentType); update("documentTypeSourceCode", option.code); update("document", ""); }}>{clientDocumentOptions.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}</select></Field><Field label="Número de documento"><input autoFocus required={form.documentType !== "Sin documento"} value={form.document} disabled={form.documentType === "Sin documento"} maxLength={form.documentType === "RUC" ? 11 : form.documentType === "DNI" ? 8 : 20} inputMode={form.documentType === "RUC" || form.documentType === "DNI" ? "numeric" : "text"} onChange={event => update("document", event.target.value)} placeholder={form.documentType === "RUC" ? "11 dígitos" : form.documentType === "DNI" ? "8 dígitos" : "Número de documento"}/></Field><Field label="Código interno (opcional)"><div className="catalog-inline-action"><input maxLength={50} value={form.code || ""} onChange={event => update("code", event.target.value)}/><button type="button" className="btn" onClick={() => { try { update("code", generateClientCode(state.clients)); setError(""); } catch (cause) { setError(errorMessage(cause)); } }}>Generar</button></div><small>Si lo dejas vacío, se asigna uno al guardar.</small></Field><Field label="Nombre o razón social *" wide><input required maxLength={200} value={form.name} onChange={event => update("name", event.target.value)} placeholder="Nombre o razón social"/></Field></div>
    <details className="catalog-client-section" open><summary>Dirección <span>Dirección y distrito</span></summary><div className="catalog-form-stack"><Field label="Dirección (opcional)"><input value={form.address} maxLength={250} onChange={event => update("address", event.target.value)} placeholder="Av., calle, número…"/></Field><UbigeoSelector label="Distrito (opcional)" fieldName="district" codeName="districtUbigeo" initialValue={form.district} initialCode={form.districtUbigeo || ""}/></div></details>
    <details className="catalog-client-section" open><summary>Contacto <span>Correo y celular</span></summary><div className="catalog-form-stack"><Field label="Correo electrónico (opcional)"><input type="email" value={form.email} maxLength={150} onChange={event => update("email", event.target.value)} placeholder="correo@ejemplo.com"/></Field><Field label="Celular (opcional)"><input type="tel" value={form.phone} maxLength={30} onChange={event => update("phone", event.target.value)} placeholder="Número de celular"/></Field><Field label="Teléfono fijo (opcional)"><input type="tel" value={form.landline || ""} maxLength={30} onChange={event => update("landline", event.target.value)}/></Field></div></details>
    <details className="catalog-client-section"><summary>Datos del huésped <span>Información útil para hoteles</span></summary><div className="catalog-form-grid"><Field label="Nacionalidad (código de país)"><input value={form.nationality || ""} maxLength={100} onChange={event => update("nationality", event.target.value)}/></Field><Field label="Fecha de nacimiento"><input type="date" value={form.birthDate || ""} onChange={event => update("birthDate", event.target.value)}/></Field><Field label="Sexo"><select value={form.sex || ""} onChange={event => update("sex", event.target.value)}><option value="">Sin especificar</option>{form.sex && !["Masculino", "Femenino"].includes(form.sex) && <option value={form.sex}>{form.sex}</option>}<option>Masculino</option><option>Femenino</option></select></Field><Field label="País de residencia (código de país)"><input value={form.countryOfResidence || ""} maxLength={100} onChange={event => update("countryOfResidence", event.target.value)}/></Field></div></details>
    {customFields.length > 0 && <details className="catalog-client-section" open><summary>Campos del huésped <span>Datos propios del hotel</span></summary><div className="catalog-form-stack">{customFields.map(field => <Field key={field.id} label={`${field.name}${field.required ? " *" : ""}`}>{customControl(field)}</Field>)}</div></details>}
    <details className="catalog-client-section"><summary>Información adicional <span>Notas y datos tributarios</span></summary><div className="catalog-form-stack"><Field label="Cuenta de detracción (opcional)"><input maxLength={50} value={form.detraccionAccount || ""} onChange={event => update("detraccionAccount", event.target.value)}/></Field><Field label="Notas (opcional)"><textarea value={form.notes} maxLength={2000} rows={4} onChange={event => update("notes", event.target.value)}/></Field></div></details></div><footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={busy || photoBusy} onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy || photoBusy}><Check size={16}/> {photoBusy ? "Optimizando foto…" : busy ? "Guardando…" : "Guardar cliente"}</button></footer></form></CatalogDialog>;
}

export function ClientsPage({ state, onAction, initialClientId, showCustomFieldsInitially = false }: CatalogProps & { initialClientId?: string; showCustomFieldsInitially?: boolean }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState<{ key: "document" | "name" | "email" | "phone" | "active"; direction: "asc" | "desc" }>({ key: "name", direction: "desc" });
  const initialClientIdNumber = initialClientId && /^\d+$/.test(initialClientId) ? Number(initialClientId) : null;
  const initialClient = initialClientIdNumber !== null && Number.isSafeInteger(initialClientIdNumber) && initialClientIdNumber > 0 ? state.clients.find(item => item.id === initialClientIdNumber) || null : null;
  const [editor, setEditor] = useState<Client | "new" | null>(initialClient);
  const [toggle, setToggle] = useState<Client | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [visibleColumns, setVisibleColumns] = useState(["document", "email", "phone", "status"]);
  const [showCustomFields, setShowCustomFields] = useState(showCustomFieldsInitially);
  const [importRows, setImportRows] = useState<ClientInput[]>([]);
  const [importFileName, setImportFileName] = useState("");
  const [importError, setImportError] = useState("");
  const [importBusy, setImportBusy] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const customFields = state.settings.clientCustomFields || [];
  const matchesQuery = (client: Client) => [
    client.name, client.document, client.code || "", client.email, client.phone,
    client.landline || "", client.detraccionAccount || "", client.address, client.district,
    client.notes, client.nationality || "",
    client.birthDate || "", client.sex || "", client.countryOfResidence || "",
    ...customFields.map(field => client.customValues?.[field.id] ?? ""),
  ].join(" ").toLocaleLowerCase().includes(query.toLocaleLowerCase());
  const compareClients = (a: Client, b: Client) => {
    const left = sort.key === "active" ? Number(a.active) : a[sort.key] || "";
    const right = sort.key === "active" ? Number(b.active) : b[sort.key] || "";
    const order = typeof left === "number" && typeof right === "number"
      ? left - right
      : String(left).localeCompare(String(right), "es", { numeric: true, sensitivity: "base" });
    return order * (sort.direction === "asc" ? 1 : -1);
  };
  const filtered = state.clients
    .filter(client => (status === "all" || client.active === (status === "active")) && matchesQuery(client))
    .sort(compareClients);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / 10)));
  const activeCount = state.clients.filter(client => client.active).length;
  const exportRows = state.clients.filter(client => client.active && matchesQuery(client)).sort(compareClients);
  const hasColumn = (column: string) => visibleColumns.includes(column);
  function toggleColumn(column: string, checked: boolean) {
    const next = checked ? [...new Set([...visibleColumns, column])] : visibleColumns.filter(item => item !== column);
    setVisibleColumns(next);
    try { window.localStorage.setItem("facturalaya:clients:columns", JSON.stringify(next)); } catch { /* storage is optional */ }
  }
  function sortHeader(key: "document" | "name" | "email" | "phone" | "active", label: string) {
    const direction = sort.key === key ? sort.direction === "asc" ? "ascending" : "descending" : "none";
    const indicator = sort.key === key ? sort.direction === "asc" ? " ↑" : " ↓" : "";
    return <th aria-sort={direction}><button type="button" className="catalog-sort-button" onClick={() => setSort(current => current.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: key === "name" ? "desc" : "asc" })}>{label}{indicator}</button></th>;
  }
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored: unknown = JSON.parse(window.localStorage.getItem("facturalaya:clients:columns") || "null");
        if (Array.isArray(stored)) setVisibleColumns(stored.filter((item): item is string => typeof item === "string" && clientColumnOptions.some(([key]) => key === item)));
      } catch { /* use default columns */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  async function toggleClient() {
    if (!toggle) return;
    setBusy(true);
    setError("");
    try {
      await onAction({ type: "toggleClient", id: toggle.id });
      setToggle(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  async function chooseClientImport(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setImportError("");
    try {
      const parsed = await parseClientFile(file, state);
      if (new TextEncoder().encode(JSON.stringify(parsed)).byteLength > 900_000) {
        throw new Error("Los datos superan el tamaño máximo por solicitud. Divide el archivo en partes más pequeñas.");
      }
      setImportFileName(file.name);
      setImportRows(parsed);
    } catch (cause) {
      setImportRows([]);
      setImportFileName(file.name);
      setImportError(errorMessage(cause));
    }
  }
  async function confirmClientImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setImportBusy(true);
    setImportError("");
    try {
      await onAction({ type: "importClients", clients: importRows });
      setImportRows([]);
      setImportFileName("");
    } catch (cause) {
      setImportError(errorMessage(cause));
    } finally {
      setImportBusy(false);
    }
  }
  async function downloadTemplate() {
    const headers = [
      "TIPO DOCUMENTO", "CODIGO", "NUM. DOCUMENTO", "NOMBRE/RAZON_SOCIAL",
      "DIRECCION", "CODIGO UBIGEO", "EMAIL", "CELULAR", "TELEFONO",
      "NUM CUENTA DETRACCION", "DETALLE", "FECHA NACIMIENTO (DD/MM/AAAA)",
      "SEXO (masculino/femenino)", "NACIONALIDAD (CODIGO PAIS)",
      "PAIS RESIDENCIA (CODIGO PAIS)",
      ...customFields.map(field => clientCustomFieldHeader(field.name)),
    ];
    const documentTypes = [
      ["TIPO DOCUMENTO", "NOMBRE"], ["0", "0. Otr.Doc."], ["1", "1. D.N.I."],
      ["4", "4. Carnet Extranjería"], ["6", "6. R.U.C."], ["7", "7. Pasaporte"],
      ["A", "A. Ced. Diplomática"], ["B", "B. OC.IDENT.PAIS.RESIDENCIA-NO.D"],
      ["C", "C. TIN"], ["D", "D. IN"],
    ];
    try {
      await downloadClientWorkbook("plantilla-clientes.xlsx", [headers], documentTypes);
      setError("");
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }
  async function downloadExport() {
    const headers = [
      "TIPO DOCUMENTO", "CODIGO", "NUM. DOCUMENTO", "NOMBRE/RAZON_SOCIAL",
      "DIRECCION", "CODIGO UBIGEO", "EMAIL", "CELULAR", "TELEFONO",
      "NUM CUENTA DETRACCION", "DETALLE", "FECHA NACIMIENTO (DD/MM/AAAA)",
      "SEXO (masculino/femenino)", "NACIONALIDAD (CODIGO PAIS)",
      "PAIS RESIDENCIA (CODIGO PAIS)", "FECHA DE REGISTRO", "ID DEL CLIENTE", "ESTADO",
      ...customFields.map(field => clientCustomFieldHeader(field.name)),
    ];
    const rows = exportRows.map(client => [
      client.documentTypeSourceCode || clientTypeSourceCodes[client.documentType],
      client.code || "", client.document, client.name, client.address,
      client.districtUbigeo || "", client.email, client.phone, client.landline || "",
      client.detraccionAccount || "", client.notes, client.birthDate || "", client.sex || "",
      client.nationality || "", client.countryOfResidence || "",
      client.createdAt ? new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", dateStyle: "short" }).format(new Date(client.createdAt)) : "",
      client.id,
      client.active ? "Activo" : "Inactivo",
      ...customFields.map(field => {
        const value = client.customValues?.[field.id];
        return typeof value === "boolean" ? value ? "Sí" : "No" : value ?? "";
      }),
    ]);
    try {
      await downloadClientWorkbook("clientes-activos.xlsx", [headers, ...rows]);
      setError("");
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }
  return <section className="catalog-page catalog-clients">
    <div className="catalog-page-heading">
      <div><h1>Clientes</h1><p>{state.clients.length} clientes <span>· {activeCount} activos · {state.clients.length - activeCount} inactivos</span></p></div>
      <button type="button" className="btn primary" onClick={() => setEditor("new")}><Plus size={18} /> Nuevo cliente</button>
    </div>
    <div className="catalog-toolbar">
      <SearchBox value={query} onChange={value => { setQuery(value); setPage(1); }} placeholder="Buscar por nombre, número de documento, correo…" />
      <div className="catalog-segmented">{[["all", "Todos"], ["active", "Activos"], ["inactive", "Inactivos"]].map(([value, label]) => <button key={value} type="button" className={status === value ? "selected" : ""} onClick={() => { setStatus(value); setPage(1); }}>{label}</button>)}</div>
      <button type="button" className="btn" onClick={() => setShowCustomFields(true)}><Tag size={16} /> Campos personalizados</button>
      <button type="button" className="btn" onClick={() => void downloadTemplate()}><Download size={16} /> Plantilla Excel</button>
      <input ref={importInputRef} hidden type="file" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" aria-label="Importar clientes desde Excel o CSV" onChange={event => void chooseClientImport(event)} />
      <button type="button" className="btn" onClick={() => importInputRef.current?.click()}><FileSpreadsheet size={16} /> Importar desde Excel</button>
      <button type="button" className="btn" disabled={!exportRows.length} onClick={() => void downloadExport()}><Download size={16} /> Exportar Excel</button>
      <details className="catalog-column-menu"><summary><Columns3 size={16} /> Columnas <b>{visibleColumns.length + 1}</b></summary><div><label><input type="checkbox" checked disabled /> Nombre o razón social</label>{clientColumnOptions.map(([key, label]) => <label key={key}><input type="checkbox" checked={hasColumn(key)} onChange={event => toggleColumn(key, event.target.checked)} /> {label}</label>)}</div></details>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {importError && !importRows.length && <p className="error" role="alert">{importError}</p>}
    <div className="catalog-table-card">
      <div className="table-wrap"><table className="data-table catalog-table"><thead><tr>{hasColumn("document") && sortHeader("document", "Documento")}{sortHeader("name", "Nombre o razón social")}{hasColumn("code") && <th>Código interno</th>}{hasColumn("id") && <th>ID local</th>}{hasColumn("address") && <th>Dirección</th>}{hasColumn("district") && <th>Distrito (UBIGEO)</th>}{hasColumn("email") && sortHeader("email", "Correo electrónico")}{hasColumn("phone") && sortHeader("phone", "Celular")}{hasColumn("landline") && <th>Teléfono fijo</th>}{hasColumn("notes") && <th>Notas</th>}{hasColumn("createdAt") && <th>Fecha de registro</th>}{hasColumn("status") && sortHeader("active", "Estado")}<th>Acciones</th></tr></thead><tbody>
        {filtered.slice((currentPage - 1) * 10, currentPage * 10).map(client => <tr key={client.id}>
          {hasColumn("document") && <td>{client.document || "—"}<small className="catalog-row-subtitle">{client.documentType}</small></td>}
          <td><div className="catalog-client-name-cell">{client.photoUrl && <Image className="catalog-client-table-photo" src={client.photoUrl} alt={`Foto de ${client.name}`} width={34} height={34} unoptimized/>}<div><button type="button" className="catalog-product-name" onClick={() => setEditor(client)}>{client.name}</button>{client.address && <small className="catalog-row-subtitle">{client.address}</small>}</div></div></td>
          {hasColumn("code") && <td>{client.code || "—"}</td>}
          {hasColumn("id") && <td>{client.id}</td>}
          {hasColumn("address") && <td>{client.address || "—"}</td>}
          {hasColumn("district") && <td>{client.district || "—"}{client.districtUbigeo && <small className="catalog-row-subtitle">{client.districtUbigeo}</small>}</td>}
          {hasColumn("email") && <td>{client.email || "—"}</td>}
          {hasColumn("phone") && <td>{client.phone || "—"}</td>}
          {hasColumn("landline") && <td>{client.landline || "—"}</td>}
          {hasColumn("notes") && <td>{client.notes || "—"}</td>}
          {hasColumn("createdAt") && <td>{client.createdAt ? new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", dateStyle: "short" }).format(new Date(client.createdAt)) : "—"}</td>}
          {hasColumn("status") && <td><span className={"catalog-status " + (!client.active ? "inactive" : "")}>{client.active ? "Activo" : "Inactivo"}</span></td>}
          <td><div className="catalog-row-actions">
            <button type="button" title="Editar cliente" aria-label={"Editar " + client.name} onClick={() => setEditor(client)}><Pencil size={16} /></button>
            <button type="button" title={client.active ? "Desactivar cliente" : "Activar cliente"} aria-label={(client.active ? "Desactivar " : "Activar ") + client.name} onClick={() => { setError(""); setToggle(client); }}>{client.active ? <Archive size={16} /> : <Check size={16} />}</button>
          </div></td>
        </tr>)}
        {!filtered.length && <tr><td colSpan={visibleColumns.length + 2}><div className="catalog-empty"><Users size={34} strokeWidth={1.4} /><p>{state.clients.length ? "No hay clientes que coincidan con tu búsqueda." : "Todavía no tienes clientes registrados. Crea el primero con el botón «Nuevo cliente»."}</p></div></td></tr>}
      </tbody></table></div>
      <Pager page={currentPage} count={filtered.length} pageSize={10} onPage={setPage} />
    </div>
    {editor && <ClientForm key={editor === "new" ? "new" : editor.id} state={state} client={editor === "new" ? undefined : editor} onAction={onAction} onClose={() => setEditor(null)} />}
    {showCustomFields && <ClientCustomFieldsDialog state={state} onAction={onAction} onClose={() => setShowCustomFields(false)} />}
    {toggle && <CatalogDialog title={toggle.active ? "Desactivar cliente" : "Activar cliente"} small onClose={() => !busy && setToggle(null)}>
      <div className="catalog-dialog-body"><p>{toggle.active ? "El cliente dejará de estar disponible para nuevas ventas. Sus documentos se conservarán." : "El cliente volverá a estar disponible para tus ventas."}</p><strong>{toggle.name}</strong>{error && <p className="error" role="alert">{error}</p>}</div>
      <footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={busy} onClick={() => setToggle(null)}>Cancelar</button><button type="button" className="btn primary" disabled={busy} onClick={toggleClient}>{busy ? "Guardando…" : "Confirmar"}</button></footer>
    </CatalogDialog>}
    {importRows.length > 0 && <CatalogDialog title={"Importar " + importRows.length + " clientes"} onClose={() => !importBusy && setImportRows([])}>
      <form onSubmit={confirmClientImport}>
        <div className="catalog-dialog-body">
          {importError && <p className="error" role="alert">{importError}</p>}
          <p>Archivo: <strong>{importFileName}</strong>. Se crearán clientes activos; los documentos ya registrados cancelan toda la importación.</p>
          <div className="table-wrap"><table className="data-table"><thead><tr><th>Documento</th><th>Tipo</th><th>Nombre</th><th>Correo</th></tr></thead><tbody>{importRows.slice(0, 8).map((client, index) => <tr key={client.document || index}><td>{client.document || "—"}</td><td>{client.documentType}</td><td>{client.name}</td><td>{client.email || "—"}</td></tr>)}</tbody></table></div>
          {importRows.length > 8 && <p className="muted">Vista previa de 8 de {importRows.length} clientes.</p>}
          <p className="muted">Máximo 700 clientes, 5 MB por archivo y 900 KB de datos procesados. Documento, correo y campos personalizados se validan en servidor; importación completa o sin cambios.</p>
        </div>
        <footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={importBusy} onClick={() => setImportRows([])}>Cancelar</button><button type="submit" className="btn primary" disabled={importBusy}>{importBusy ? "Importando…" : "Importar " + importRows.length + " clientes"}</button></footer>
      </form>
    </CatalogDialog>}
  </section>;
}
export function CategoriesPage({ state, onAction }: CatalogProps) {
  const [editor, setEditor] = useState<Category | "new" | null>(null); const [name, setName] = useState(""); const [code, setCode] = useState(""); const [description, setDescription] = useState(""); const [query, setQuery] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false); const [remove, setRemove] = useState<Category | null>(null);
  const filtered = state.categories.filter((category) => `${category.name} ${category.code || ""} ${category.description || ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  function open(category: Category | "new") { setEditor(category); setName(category === "new" ? "" : category.name); setCode(category === "new" ? "" : category.code || ""); setDescription(category === "new" ? "" : category.description || ""); setError(""); }
  async function save(event: FormEvent) { event.preventDefault(); setBusy(true); setError(""); try { await onAction({ type: "saveCategory", name, code, description, ...(editor && editor !== "new" ? { id: editor.id } : {}) }); setEditor(null); } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); } }
  async function deleteCategory() { if (!remove) return; setBusy(true); setError(""); try { await onAction({ type: "deleteCategory", id: remove.id }); setRemove(null); } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); } }
  return <section className="catalog-page"><div className="catalog-page-heading"><div className="catalog-title-icon"><Tag size={27} /><div><h1>Gestionar Categorías</h1><p>Organiza tus productos y servicios</p></div></div><button type="button" className="btn primary" onClick={() => open("new")}><Plus size={17} /> Nueva categoría</button></div><div className="catalog-toolbar"><SearchBox value={query} onChange={setQuery} placeholder="Buscar categoría…" /></div><div className="catalog-table-card"><div className="table-wrap"><table className="data-table catalog-table"><thead><tr><th>Categoría</th><th>Productos</th><th>Acciones</th></tr></thead><tbody>{filtered.map((category) => { const count = state.products.filter((product) => product.categoryId === category.id).length; return <tr key={category.id}><td><strong>{category.name}</strong>{(category.code || category.description) && <small className="cell-subtext">{[category.code, category.description].filter(Boolean).join(" · ")}</small>}</td><td>{count}</td><td><div className="catalog-row-actions"><button type="button" title="Editar categoría" aria-label={`Editar ${category.name}`} onClick={() => open(category)}><Pencil size={16} /></button><button type="button" disabled={count > 0} title={count > 0 ? "Cambia la categoría de sus productos antes de eliminarla" : "Eliminar categoría"} aria-label={`Eliminar ${category.name}`} onClick={() => { setError(""); setRemove(category); }}><Trash2 size={16} /></button></div></td></tr>; })}{!filtered.length && <tr><td colSpan={3}><div className="catalog-empty"><Tag size={33} /><h3>{state.categories.length ? "No se encontraron categorías" : "Aún no tienes categorías"}</h3><p>Crea categorías para agrupar tu catálogo.</p></div></td></tr>}</tbody></table></div></div>{editor && <CatalogDialog title={editor === "new" ? "Nueva categoría" : "Editar categoría"} small onClose={() => !busy && setEditor(null)}><form onSubmit={save}><div className="catalog-dialog-body">{error && <p className="error" role="alert">{error}</p>}<Field label="Nombre de categoría *"><input autoFocus required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Código"><input maxLength={20} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></Field><Field label="Descripción"><input maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} /></Field></div><footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={busy} onClick={() => setEditor(null)}>Cancelar</button><button className="btn primary" disabled={busy}>{busy ? "Guardando…" : "Guardar categoría"}</button></footer></form></CatalogDialog>}{remove && <CatalogDialog title="Eliminar categoría" small onClose={() => !busy && setRemove(null)}><div className="catalog-dialog-body"><p>Se eliminará la categoría <strong>{remove.name}</strong>.</p>{error && <p className="error" role="alert">{error}</p>}</div><footer className="catalog-dialog-footer"><button type="button" className="btn" disabled={busy} onClick={() => setRemove(null)}>Cancelar</button><button type="button" className="btn danger" disabled={busy} onClick={deleteCategory}>{busy ? "Eliminando…" : "Eliminar categoría"}</button></footer></CatalogDialog>}</section>;
}

export function InventoryHistoryPage({ state, isAdmin = false }: CatalogProps & { isAdmin?: boolean }) {
  const [entries, setEntries] = useState<InventoryAuditEntry[]>([]);
  const [branchFilter, setBranchFilter] = useState(state.activeBranchId);
  const [warehouseFilter, setWarehouseFilter] = useState(state.activeWarehouseId);
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [loadedScope, setLoadedScope] = useState("");
  const [errorState, setErrorState] = useState<{ scope: string; message: string } | null>(null);
  const requestScope = `${isAdmin ? branchFilter : state.activeBranchId}:${isAdmin ? warehouseFilter : state.activeWarehouseId}`;
  const loading = loadedScope !== requestScope;
  const error = errorState?.scope === requestScope ? errorState.message : "";
  useEffect(() => {
    let current = true;
    const scope = `${isAdmin ? branchFilter : state.activeBranchId}:${isAdmin ? warehouseFilter : state.activeWarehouseId}`;
    const params = new URLSearchParams({ branchId: isAdmin ? branchFilter : state.activeBranchId, warehouseId: isAdmin ? warehouseFilter : state.activeWarehouseId });
    void fetch(`/api/inventory/audit?${params}`, { cache: "no-store" })
      .then(async response => {
        const result: unknown = await response.json();
        if (!response.ok) throw new Error(typeof result === "object" && result !== null && "error" in result ? String(result.error) : "No se pudo cargar el historial.");
        if (!Array.isArray(result)) throw new Error("La respuesta del historial no es válida.");
        if (current) { setEntries(result as InventoryAuditEntry[]); setLoadedScope(scope); setErrorState(null); }
      })
      .catch(cause => { if (current) { setEntries([]); setLoadedScope(scope); setErrorState({ scope, message: errorMessage(cause) }); } });
    return () => { current = false; };
  }, [branchFilter, isAdmin, state.activeBranchId, state.activeWarehouseId, warehouseFilter]);
  const localDate = (value: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
  const branchNames = new Map(state.branches.map(branch => [branch.id, branch.name]));
  const warehouseNames = new Map(state.warehouses.map(warehouse => [warehouse.id, warehouse.name]));
  const filtered = entries.filter(entry => (!from || localDate(entry.date) >= from) && (!to || localDate(entry.date) <= to)
    && `${entry.productName} ${entry.productCode} ${entry.actorName} ${entry.action} ${entry.details} ${branchNames.get(entry.branchId) || ""} ${warehouseNames.get(entry.warehouseId) || ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / 20)));
  const formatDate = (value: string) => new Date(value).toLocaleString("es-PE", { timeZone: "America/Lima", dateStyle: "short", timeStyle: "short" });
  const warehouseName = warehouseFilter === "all" ? "Todos los almacenes" : warehouseNames.get(isAdmin ? warehouseFilter : state.activeWarehouseId) || "Almacén principal";
  const branchName = branchFilter === "all" ? "Todas las sucursales" : branchNames.get(isAdmin ? branchFilter : state.activeBranchId) || "Sucursal principal";
  const availableWarehouses = branchFilter === "all" ? [] : state.warehouses.filter(warehouse => warehouse.branchId === branchFilter);
  return <section className="catalog-page">
    <div className="catalog-page-heading"><div className="catalog-title-icon"><History size={27} /><div><h1>Historial del inventario</h1><p>{branchName} · {warehouseName} · cambios y operaciones registrados</p></div></div><Link className="btn" href="/sys/reportekardex/kardexdeproducto"><BarChart3 size={16} /> Reportes de movimientos</Link></div>
    {isAdmin && <div className="catalog-toolbar"><div className="catalog-filter-panel catalog-kardex-filters"><Field label="Sucursal"><select aria-label="Filtrar sucursal del historial" value={branchFilter} onChange={event => { setBranchFilter(event.target.value); setWarehouseFilter("all"); setPage(1); }}><option value="all">Todas las sucursales</option>{state.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field><Field label="Almacén"><select aria-label="Filtrar almacén del historial" value={branchFilter === "all" ? "all" : warehouseFilter} disabled={branchFilter === "all" || loading} onChange={event => { setWarehouseFilter(event.target.value); setPage(1); }}><option value="all">Todos los almacenes</option>{availableWarehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></Field></div></div>}
    <div className="catalog-toolbar"><SearchBox value={query} onChange={value => { setQuery(value); setPage(1); }} placeholder="Buscar producto, código, usuario o detalle…"/><div className="catalog-filter-panel catalog-kardex-filters"><Field label="Desde"><input type="date" value={from} onChange={event => { setFrom(event.target.value); setPage(1); }}/></Field><Field label="Hasta"><input type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setPage(1); }}/></Field></div><button type="button" className="btn" disabled={!filtered.length} onClick={() => exportCsv("historial-inventario.csv", [["Fecha", "Sucursal", "Almacén", "Producto", "Código", "Acción", "Usuario", "Detalle"], ...filtered.map(entry => [formatDate(entry.date), state.branches.find(branch => branch.id === entry.branchId)?.name || "Sucursal principal", state.warehouses.find(warehouse => warehouse.id === entry.warehouseId)?.name || "Almacén principal", entry.productName, entry.productCode, entry.action, entry.actorName, entry.details])])}><Download size={16}/> Exportar CSV</button></div>
    <p className="muted">Se consultan hasta 2.000 eventos recientes del alcance seleccionado; el rango de fechas y la búsqueda se aplican sobre ese conjunto.</p>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="catalog-table-card"><div className="table-wrap"><table className="data-table catalog-table"><thead><tr><th>Fecha</th><th>Producto</th><th>Operación</th><th>Usuario</th><th>Detalle</th></tr></thead><tbody>
      {filtered.slice((currentPage - 1) * 20, currentPage * 20).map(entry => <tr key={entry.id}><td className="catalog-nowrap">{formatDate(entry.date)}</td><td><Link href={`/sys/inventarioproducto/index?productId=${entry.productId}&branchId=${encodeURIComponent(entry.branchId)}&warehouseId=${encodeURIComponent(entry.warehouseId)}`}>{entry.productName}</Link><small className="catalog-row-subtitle">{entry.productCode}</small></td><td><span className={`catalog-status ${entry.action.includes("Salida") || entry.action.includes("archivado") ? "warning" : ""}`}>{entry.action}</span></td><td>{entry.actorName}</td><td>{entry.details}{(branchFilter === "all" || warehouseFilter === "all") && <small className="catalog-row-subtitle">{branchNames.get(entry.branchId) || "Sucursal principal"} · {warehouseNames.get(entry.warehouseId) || "Almacén principal"}</small>}</td></tr>)}
      {!filtered.length && <tr><td colSpan={5}><div className="catalog-empty"><History size={35}/><h3>{loading ? "Cargando historial…" : query || from || to ? "No hay cambios que coincidan" : "Aún no hay cambios registrados"}</h3><p>Las altas y ediciones de productos, ajustes manuales, traslados y transformaciones aparecerán aquí.</p></div></td></tr>}
    </tbody></table></div><Pager page={currentPage} count={filtered.length} pageSize={20} onPage={setPage}/></div>
  </section>;
}

export function KardexPage({ state }: CatalogProps) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"in" | "out" | "transfer" | "transform">("in");
  const [range, setRange] = useState("month");
  const [page, setPage] = useState(1);
  const [from, setFrom] = useState(`${localDay().slice(0, 7)}-01`);
  const [to, setTo] = useState(localDay());
  const formatDate = (value: string) => {
    const date = new Date(value.length === 10 ? `${value}T12:00:00-05:00` : value);
    const localeOptions = value.length === 10
      ? { timeZone: "America/Lima", dateStyle: "short" as const }
      : { timeZone: "America/Lima", dateStyle: "short" as const, timeStyle: "short" as const };
    return date.toLocaleString("es-PE", localeOptions);
  };
  const localDate = (value: string) => value.length === 10 ? value : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
  const warehouseName = (warehouseId?: string) => state.warehouses.find(warehouse => warehouse.id === (warehouseId || state.activeWarehouseId))?.name || "Almacén principal";
  function setPeriod(value: string) {
    setRange(value);
    const today = localDay();
    const start = new Date(`${today}T12:00:00Z`);
    if (value === "month") setFrom(`${today.slice(0, 7)}-01`);
    else if (value === "quarter") { start.setUTCMonth(start.getUTCMonth() - 2, 1); setFrom(start.toISOString().slice(0, 10)); }
    else if (value === "year") setFrom(`${today.slice(0, 4)}-01-01`);
    else if (value === "all") setFrom("");
    setTo(value === "all" ? "" : today);
    setPage(1);
  }
  const byKind = (movement: AppState["movements"][number]) => {
    if (kind === "in") return movement.kind === "in" && !movement.transferId && !movement.transformationId;
    if (kind === "out") return movement.kind === "out" && !movement.transferId && !movement.transformationId;
    if (kind === "transfer") return Boolean(movement.transferId);
    return Boolean(movement.transformationId);
  };
  const movementDays = new Map(state.movements.map(movement => [movement.id, localDate(movement.date)]));
  const filtered = state.movements.filter(movement => byKind(movement)
    && (!from || localDate(movement.date) >= from)
    && (!to || localDate(movement.date) <= to)
    && `${movement.productName} ${movement.productCode} ${movement.reason} ${movement.batchCode} ${movement.transferId || ""} ${movement.transformationId || ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
    .sort((a, b) => (movementDays.get(b.id) || "").localeCompare(movementDays.get(a.id) || "") || b.id - a.id);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / 20)));
  const productCount = new Set(filtered.map(movement => movement.productId)).size;
  const valuationRows = kind === "transfer" || kind === "transform" ? filtered.filter(movement => movement.kind === "out") : filtered;
  const unitsMoved = valuationRows.reduce((sum, movement) => sum + movement.quantity, 0);
  const valueAtCost = valuationRows.reduce((sum, movement) => sum + movement.quantity * (movement.unitCost ?? 0), 0);
  const titleByKind = { in: "Ingresos", out: "Salidas", transfer: "Traslados", transform: "Transformaciones" };
  async function exportReport() {
    const XLSX = await import("xlsx");
    const rows: (string | number)[][] = [["Fecha", "Almacén", "Código", "Producto", "Movimiento", "Cantidad", "Saldo", "Costo unitario", "Valor al costo", "Motivo", "Lote", "Referencia", "Producto relacionado"]];
    for (const movement of filtered) {
      const related = state.products.find(product => product.id === movement.counterpartProductId)?.name || "";
      rows.push([formatDate(movement.date), warehouseName(movement.warehouseId), movement.productCode, movement.productName,
        movement.kind === "in" ? "Ingreso" : "Salida", movement.quantity, movement.balance, movement.unitCost ?? 0,
        movement.quantity * (movement.unitCost ?? 0), movement.reason, movement.batchCode,
        movement.transferId || movement.transformationId || "", related]);
    }
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "Movimientos");
    XLSX.writeFile(workbook, "reporte-movimientos.xlsx");
  }
  return <section className="catalog-page catalog-movement-report">
    <div className="catalog-page-heading">
      <div className="catalog-title-icon"><History size={27} /><div><h1>Reportes de movimientos</h1><p>{warehouseName(state.activeWarehouseId)} · {titleByKind[kind].toLocaleLowerCase()} de inventario</p></div></div>
      <button type="button" className="btn" disabled={!filtered.length} onClick={() => void exportReport()}><Download size={16} /> Exportar a Excel</button>
    </div>
    <div className="catalog-report-tabs" role="tablist" aria-label="Tipo de movimiento">
      {([ ["in", "📥 Ingresos"], ["out", "📤 Salidas"], ["transfer", "🔄 Traslados"], ["transform", "⚗ Transformaciones"] ] as const).map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={kind === value} className={kind === value ? "selected" : ""} onClick={() => { setKind(value); setPage(1); }}>{label}<small>{state.movements.filter(movement => value === "in" ? movement.kind === "in" && !movement.transferId && !movement.transformationId : value === "out" ? movement.kind === "out" && !movement.transferId && !movement.transformationId : value === "transfer" ? Boolean(movement.transferId) : Boolean(movement.transformationId)).length}</small></button>)}
    </div>
    <div className="catalog-report-summary">
      <article><span>MOVIMIENTOS</span><strong>{filtered.length}</strong><small>{from || to ? `del ${from || "inicio"} al ${to || "hoy"}` : "todo el historial"}</small></article>
      <article><span>PRODUCTOS DISTINTOS</span><strong>{productCount}</strong><small>con movimiento</small></article>
      <article><span>UNIDADES</span><strong>{quantityText(unitsMoved)}</strong><small>en {titleByKind[kind].toLocaleLowerCase()}</small></article>
      <article><span>VALOR AL COSTO</span><strong>{money(valueAtCost)}</strong><small>costo registrado por movimiento</small></article>
    </div>
    <div className="catalog-toolbar">
      <SearchBox value={query} onChange={value => { setQuery(value); setPage(1); }} placeholder="Buscar producto, motivo, lote o referencia…" />
      <Field label="Período"><select value={range} onChange={event => setPeriod(event.target.value)}><option value="month">Mes actual</option><option value="quarter">Últimos 3 meses</option><option value="year">Año actual</option><option value="all">Todo el historial</option><option value="custom">Personalizado</option></select></Field>
    </div>
    {range === "custom" && <div className="catalog-filter-panel catalog-kardex-filters"><Field label="Desde"><input type="date" value={from} onChange={event => { setFrom(event.target.value); setPage(1); }} /></Field><Field label="Hasta"><input type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setPage(1); }} /></Field></div>}
    <div className="catalog-table-card"><div className="table-wrap"><table className="data-table catalog-table"><thead><tr><th>Fecha</th><th>Almacén</th><th>Producto</th><th>Movimiento</th><th>Cantidad</th><th>Saldo</th><th>Valor al costo</th><th>Motivo y referencia</th><th>Lote</th></tr></thead><tbody>
      {filtered.slice((currentPage - 1) * 20, currentPage * 20).map(movement => <tr key={movement.id}>
        <td className="catalog-nowrap">{formatDate(movement.date)}</td><td>{warehouseName(movement.warehouseId)}</td>
        <td><strong>{movement.productName}</strong><small className="catalog-row-subtitle">{movement.productCode}</small></td>
        <td><span className={`catalog-status ${movement.kind === "out" ? "warning" : ""}`}>{movement.kind === "in" ? "↓ Ingreso" : "↑ Salida"}</span></td>
        <td>{quantityText(movement.quantity)}</td><td><strong>{quantityText(movement.balance)}</strong></td>
        <td>{money(movement.quantity * (movement.unitCost ?? 0))}</td>
        <td>{movement.reason}{(movement.transferId || movement.transformationId) && <small className="catalog-row-subtitle">Ref. {movement.transferId || movement.transformationId}{movement.counterpartProductId ? ` · ${state.products.find(product => product.id === movement.counterpartProductId)?.name || "producto relacionado"}` : ""}</small>}</td>
        <td>{movement.batchCode || "—"}</td>
      </tr>)}
      {!filtered.length && <tr><td colSpan={9}><div className="catalog-empty"><History size={35} /><h3>Sin {titleByKind[kind].toLocaleLowerCase()} en este rango</h3><p>Prueba otro período o una búsqueda diferente.</p></div></td></tr>}
    </tbody></table></div><Pager page={currentPage} count={filtered.length} pageSize={20} onPage={setPage} /></div>
  </section>;
}
