"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowDownToLine, ArrowRight, ArrowUpRight, CalendarDays, ChartNoAxesCombined, ChevronLeft, ChevronRight, ChevronUp, CircleHelp, Download, FileText, List, Package, Search, SlidersHorizontal, Users, X } from "lucide-react";
import { dashboardGuideWeightKg, documentLabels, money, purchaseOpenBalances, saleAmount, type AppState, type DashboardAdjustment, type DashboardGuide, type DashboardSale, type ModuleRecord, type Sale } from "@/lib/domain";
const asset = "/sites/facturalaya/";
const docTypes = ["01", "03", "77", "88"] as const;
const icons = { "01":"factura.svg", "03":"boleta.svg", "77":"nota_venta.svg", "88":"cotizacion.svg" };
function localDate(date:string) { return new Date(date.length===10?`${date}T12:00:00Z`:date).toLocaleDateString("es-PE",{timeZone:"America/Lima"}); }
function dayKey(date:string|Date) { return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Lima",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(date)); }
function currentMonth(){return dayKey(new Date()).slice(0,7);}
type DashboardPeriod = "day" | "month" | "year";
type SortDirection = "asc" | "desc";
type DocumentSortKey = "date" | "number" | "client" | "total" | "balance" | "status";
type GuideSortKey = "date" | "number" | "client" | "destination" | "weight" | "status";
type AllBranchDashboardData = Pick<AppState, "branches"> & { sales: DashboardSale[]; adjustments: DashboardAdjustment[]; guides: DashboardGuide[]; payables: { branchId: string; amount: number; credit: number }[] };

function compareDashboardValues(left: string | number, right: string | number) {
  if (typeof left === "number" && typeof right === "number") return left - right;
  return String(left).localeCompare(String(right), "es", { numeric: true, sensitivity: "base" });
}

function saleSellerKey(sale: Pick<DashboardSale, "sellerId" | "sellerName">) {
  return sale.sellerId ? `id:${sale.sellerId}` : sale.sellerName ? `name:${sale.sellerName}` : "unassigned";
}

function salePeriodKey(date: string, period: DashboardPeriod) {
  const day = date.length === 10 ? date : dayKey(date);
  return period === "day" ? day : period === "month" ? day.slice(0, 7) : day.slice(0, 4);
}

function dashboardGuideRow(record: ModuleRecord, fallbackBranchId: string): DashboardGuide {
  return {
    id: record.id, number: String(record.data.number || `GR local #${record.id}`),
    date: typeof record.data.date === "string" ? record.data.date : record.createdAt,
    documentRole: record.data.documentRole === "carrier" ? "carrier" : "sender",
    clientName: String(record.data.clientName || ""), destination: String(record.data.destination || ""),
    weightKg: dashboardGuideWeightKg(record.data.weight, record.data.weightUnit),
    status: record.status, branchId: String(record.data.branchId || fallbackBranchId),
  };
}

function guideWeightLabel(weightKg: number | null) {
  return weightKg === null ? "—" : new Intl.NumberFormat("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 3 }).format(weightKg);
}

function downloadDashboardCsv(filename: string, rows: (string | number)[][]) {
  const csv = "\uFEFF" + rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function downloadDashboardWorkbook(filename: string, rows: (string | number)[][]) {
  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "Listado local");
  XLSX.writeFile(workbook, filename);
}

function printDashboardPdf(title: string, rows: (string | number)[][], startDate: string, endDate: string) {
  const printWindow = window.open("", "_blank");
  if (!printWindow) throw new Error("El navegador bloqueó la ventana de impresión. Permite ventanas emergentes para guardar el PDF.");

  const escapeHtml = (value: string | number) => String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
  const headers = rows[0] || [];
  const body = rows.slice(1);
  const tableHead = headers.map(value => `<th scope="col">${escapeHtml(value)}</th>`).join("");
  const tableBody = body.map(row => `<tr>${headers.map((_, index) => `<td>${escapeHtml(row[index] ?? "")}</td>`).join("")}</tr>`).join("");
  const dateRange = `${escapeHtml(localDate(startDate))}–${escapeHtml(localDate(endDate))}`;

  printWindow.document.open();
  printWindow.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><style>
    @page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font:11px/1.45 Arial,Helvetica,sans-serif;color:#202435;margin:0}header{display:flex;justify-content:space-between;align-items:end;gap:24px;margin-bottom:16px;border-bottom:2px solid #5558b5;padding-bottom:10px}h1{font-size:19px;margin:0}p{margin:4px 0 0;color:#687083;font-size:10px}header strong{font-size:10px;color:#5558b5}table{width:100%;border-collapse:collapse;table-layout:auto}thead{display:table-header-group}th,td{padding:6px 7px;text-align:left;vertical-align:top;border:1px solid #dfe2eb;overflow-wrap:anywhere}th{background:#f0f1f8;color:#30364a;font-weight:700}tbody tr:nth-child(even){background:#fafbfc}footer{margin-top:12px;color:#7c8290;font-size:9px}@media print{tr{break-inside:avoid}}
  </style></head><body><header><div><h1>${escapeHtml(title)}</h1><p>Período ${dateRange} · ${body.length} filas coincidentes</p></div><strong>REPORTE LOCAL · NO ES DOCUMENTO FISCAL</strong></header><table><thead><tr>${tableHead}</tr></thead><tbody>${tableBody}</tbody></table><footer>Generado desde los datos locales de Facturalaya.</footer></body></html>`);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}

function SortHeader({ label, active, direction, onClick }: { label: string; active: boolean; direction: SortDirection; onClick: () => void }) {
  return <th aria-sort={active ? direction === "asc" ? "ascending" : "descending" : "none"}><button type="button" className="dashboard-sort-button" onClick={onClick}>{label}{active ? <ChevronUp size={13} className={direction === "desc" ? "rotated" : ""}/> : <span aria-hidden="true">↕</span>}</button></th>;
}

function dashboardAdjustmentRows(records: ModuleRecord[], sales: Sale[], fallbackBranchId: string): DashboardAdjustment[] {
  return records.flatMap(record => {
    if (!["credit-notes", "debit-notes"].includes(record.module) || ["archived", "cancelled"].includes(record.status)) return [];
    const amount = typeof record.data.amount === "number" && Number.isFinite(record.data.amount) ? record.data.amount : 0;
    if (amount <= 0) return [];
    const branchId = String(record.data.branchId || fallbackBranchId);
    const sale = sales.find(item => item.id === Number(record.data.saleId || 0) && String(item.branchId || fallbackBranchId) === branchId);
    return [{
      id: record.id, module: record.module as DashboardAdjustment["module"],
      date: typeof record.data.date === "string" ? record.data.date : record.createdAt,
      amount, branchId,
      ...(sale?.sellerId ? { sellerId: sale.sellerId } : {}),
      ...(sale?.sellerName ? { sellerName: sale.sellerName } : {}),
    }];
  });
}

function dashboardPaymentTotals(sales: (Sale | DashboardSale)[]) {
  const totals = { cash: 0, card: 0, transfer: 0, other: 0, credit: 0, refunds: 0 };
  const cents = (amount: number) => Math.round(amount * 100);
  const add = (method: string, amount: number) => {
    const value = Math.max(0, cents(amount));
    if (method === "Efectivo") totals.cash += value;
    else if (method === "Tarjeta") totals.card += value;
    else if (["Transferencia", "Yape / Plin"].includes(method)) totals.transfer += value;
    else totals.other += value;
  };
  for (const sale of sales) {
    let allocated = 0;
    for (const payment of sale.payments || []) {
      const amount = cents(payment.amount);
      if (amount < 0) {
        totals.refunds += Math.abs(amount);
        continue;
      }
      allocated += amount;
      add(payment.method, payment.amount);
    }
    const unallocated = Math.max(0, cents(sale.paid) - allocated);
    if (unallocated) add(sale.paymentMethod === "Crédito" ? "Pagado" : sale.paymentMethod, unallocated / 100);
    totals.credit += Math.max(0, cents(saleAmount(sale)) - cents(sale.paid));
  }
  return Object.fromEntries(Object.entries(totals).map(([key, value]) => [key, value / 100])) as typeof totals;
}

function dateKey(value: string) {
  return value.length === 10 ? value : value ? dayKey(value) : "";
}

function payableBalance(records: ModuleRecord[]) {
  const balances = purchaseOpenBalances(records);
  const balance = records
    .filter(record => record.module === "purchases" && record.status === "received")
    .reduce((sum, record) => sum + Math.max(0, balances.get(record.id) || 0), 0);
  return Math.max(0, Math.round(balance * 100) / 100);
}

function supplierCreditBalance(records: ModuleRecord[]) {
  const balances = purchaseOpenBalances(records);
  const credit = records
    .filter(record => record.module === "purchases" && record.status === "received")
    .reduce((sum, record) => sum + Math.max(0, -(balances.get(record.id) || 0)), 0);
  return Math.round(credit * 100) / 100;
}

function dashboardBuckets(start: string, end: string, period: DashboardPeriod) {
  if (!start || !end || start > end) return { keys: [] as string[], tooWide: false };
  const cursor = new Date(`${start.slice(0, period === "year" ? 4 : period === "month" ? 7 : 10)}${period === "year" ? "-01-01" : period === "month" ? "-01" : ""}T12:00:00Z`);
  const lastKey = salePeriodKey(end, period);
  const maxBuckets = period === "day" ? 3660 : period === "month" ? 600 : 150;
  const keys: string[] = [];
  while (salePeriodKey(cursor.toISOString(), period) <= lastKey && keys.length < maxBuckets) {
    keys.push(salePeriodKey(cursor.toISOString(), period));
    if (period === "day") cursor.setUTCDate(cursor.getUTCDate() + 1);
    else if (period === "month") cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCFullYear(cursor.getUTCFullYear() + 1);
  }
  return { keys, tooWide: salePeriodKey(cursor.toISOString(), period) <= lastKey };
}

function bucketLabel(key: string, period: DashboardPeriod) {
  if (period === "day") return `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  if (period === "month") return new Intl.DateTimeFormat("es-PE", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${key}-01T12:00:00Z`)).replace(".", "");
  return key;
}

export function Dashboard({state,isAdmin,canViewGuides}:{state:AppState;isAdmin:boolean;canViewGuides:boolean}) {
  const today = dayKey(new Date());
  const [banner,setBanner]=useState(true),[cards,setCards]=useState(true),[tab,setTab]=useState("all"),[query,setQuery]=useState(""),[pending,setPending]=useState(false);
  const [exportError,setExportError]=useState("");
  const [filtersOpen,setFiltersOpen]=useState(false),[dateFrom,setDateFrom]=useState(()=>shiftDay(today,-30)),[dateTo,setDateTo]=useState(today),[sellerFilter,setSellerFilter]=useState("all"),[period,setPeriod]=useState<DashboardPeriod>("day");
  const [pageSize,setPageSize]=useState(10),[guidePage,setGuidePage]=useState(0),[documentsPage,setDocumentsPage]=useState(0);
  const [documentSort,setDocumentSort]=useState<{key:DocumentSortKey;direction:SortDirection}>({key:"date",direction:"desc"});
  const [guideSort,setGuideSort]=useState<{key:GuideSortKey;direction:SortDirection}>({key:"date",direction:"desc"});
  const [allBranchData,setAllBranchData]=useState<AllBranchDashboardData|null>(null),[branchFilter,setBranchFilter]=useState(isAdmin?"all":state.activeBranchId),[branchDataLoading,setBranchDataLoading]=useState(isAdmin);
  useEffect(()=>{
    if(!isAdmin)return;
    let active=true;
    void fetch("/api/dashboard",{cache:"no-store"}).then(async response=>{
      if(!response.ok)throw new Error("No se pudo cargar el consolidado de sucursales.");
      return await response.json() as AllBranchDashboardData;
    }).then(data=>{if(active){setAllBranchData(data);setBranchDataLoading(false);}}).catch(()=>{if(active){setAllBranchData(null);setBranchFilter(state.activeBranchId);setBranchDataLoading(false);}});
    return()=>{active=false;};
  },[isAdmin,state.activeBranchId,state.sales,state.records]);
  const resetTablePages=()=>{setGuidePage(0);setDocumentsPage(0);};
  const branchOptions=allBranchData?.branches||state.branches;
  const selectedBranchName=branchOptions.find(branch=>branch.id===branchFilter)?.name||"Sucursal activa";
  const showBranchColumn=isAdmin&&branchFilter==="all"&&Boolean(allBranchData&&allBranchData.branches.length>1);
  const canOpenSaleReceipt=(sale:DashboardSale)=>state.sales.some(localSale=>localSale.id===sale.id&&String(localSale.branchId||state.activeBranchId)===sale.branchId)||(isAdmin&&Boolean(allBranchData));
  const saleReceiptHref=(sale:DashboardSale)=>`/sys/reportedocumentos?saleId=${sale.id}&branchId=${encodeURIComponent(sale.branchId)}${sale.warehouseId?`&warehouseId=${encodeURIComponent(sale.warehouseId)}`:""}`;
  const visibleBranchSales:DashboardSale[]=allBranchData
    ? allBranchData.sales.filter(sale=>branchFilter==="all"||sale.branchId===branchFilter)
    : isAdmin&&branchFilter==="all"?[]:state.sales.map(sale=>({...sale,branchId:sale.branchId||state.activeBranchId}));
  const validRange = Boolean(dateFrom && dateTo && dateFrom <= dateTo);
  const sellerOptions = [...new Map(visibleBranchSales.map(sale => {
    const key = saleSellerKey(sale), label = sale.sellerName || (sale.sellerId ? `Colaborador #${sale.sellerId}` : "Sin colaborador asignado");
    return [key, label] as const;
  })).entries()].sort((left,right)=>left[1].localeCompare(right[1],"es"));
  const filteredDocuments = visibleBranchSales.filter(sale=>validRange&&dayKey(sale.date)>=dateFrom&&dayKey(sale.date)<=dateTo&&(sellerFilter==="all"||saleSellerKey(sale)===sellerFilter));
  const sales=filteredDocuments.filter(s=>s.status==="registered"&&s.type!=="88");
  const monthSales=visibleBranchSales.filter(s=>s.status==="registered"&&s.type!=="88"&&dayKey(s.date).startsWith(currentMonth()));
  const priorTaxMonths = [3, 2, 1].map(offset => {
    const month = shiftMonth(currentMonth(), -offset);
    const monthDocuments = visibleBranchSales.filter(sale => sale.status === "registered" && sale.type !== "88" && dayKey(sale.date).startsWith(month));
    return { documents: monthDocuments.length, tax: monthDocuments.reduce((sum, sale) => sum + sale.tax, 0) };
  });
  const hasTaxPattern = priorTaxMonths.filter(month => month.documents > 0).length >= 2;
  const projectedTax = Math.round(priorTaxMonths.reduce((sum, month) => sum + month.tax, 0) / priorTaxMonths.length * 100) / 100;
  const currentPayableBalance = allBranchData
    ? allBranchData.payables.filter(item => branchFilter === "all" || item.branchId === branchFilter).reduce((sum, item) => sum + item.amount, 0)
    : payableBalance(state.records);
  const currentSupplierCreditBalance = allBranchData
    ? allBranchData.payables.filter(item => branchFilter === "all" || item.branchId === branchFilter).reduce((sum, item) => sum + item.credit, 0)
    : supplierCreditBalance(state.records);
  const total=sales.reduce((sum,s)=>sum+saleAmount(s),0),paid=sales.reduce((sum,s)=>sum+s.paid,0),tax=monthSales.reduce((sum,s)=>sum+s.tax,0);
  const visibleAdjustments: DashboardAdjustment[] = allBranchData
    ? allBranchData.adjustments.filter(adjustment => branchFilter === "all" || adjustment.branchId === branchFilter)
    : isAdmin&&branchFilter==="all"?[]:dashboardAdjustmentRows(state.records, state.sales, state.activeBranchId);
  const filteredAdjustments = visibleAdjustments.filter(adjustment => validRange && dateKey(adjustment.date) >= dateFrom && dateKey(adjustment.date) <= dateTo && (sellerFilter === "all" || saleSellerKey(adjustment) === sellerFilter));
  const creditNotesTotal = filteredAdjustments.filter(adjustment => adjustment.module === "credit-notes").reduce((sum, adjustment) => sum + adjustment.amount, 0);
  const debitNotesTotal = filteredAdjustments.filter(adjustment => adjustment.module === "debit-notes").reduce((sum, adjustment) => sum + adjustment.amount, 0);
  const invoiceTotal = sales.filter(sale => sale.type === "01").reduce((sum, sale) => sum + sale.total, 0);
  const boletaTotal = sales.filter(sale => sale.type === "03").reduce((sum, sale) => sum + sale.total, 0);
  const saleNoteTotal = sales.filter(sale => sale.type === "77").reduce((sum, sale) => sum + sale.total, 0);
  const netDocumentTotal = invoiceTotal + boletaTotal + saleNoteTotal + debitNotesTotal - creditNotesTotal;
  const paymentTotals = dashboardPaymentTotals(sales);
  const paymentSlices = [
    { key: "cash", label: "En Efectivo", value: paymentTotals.cash, color: "#49b8bf", legend: "legend-paid" },
    { key: "card", label: "Tarjeta Crédito", value: paymentTotals.card, color: "#a998cd", legend: "legend-card" },
    { key: "transfer", label: "Transferencia", value: paymentTotals.transfer, color: "#cf66a4", legend: "legend-transfer" },
    { key: "other", label: "Pagado", value: paymentTotals.other, color: "#e3ad4d", legend: "legend-other" },
    { key: "credit", label: "Al Crédito", value: paymentTotals.credit, color: "#7784c4", legend: "legend-credit" },
  ];
  const paymentTotal = paymentSlices.reduce((sum, slice) => sum + slice.value, 0);
  const hasRefunds = paymentTotals.refunds > 0;
  let paymentOffset = 0;
  const paymentStops = paymentSlices.map(slice => {
    const start = paymentOffset;
    paymentOffset += paymentTotal > 0 ? slice.value / paymentTotal * 100 : 0;
    return `${slice.color} ${start}% ${paymentOffset}%`;
  }).join(",");
  const matchingDocs=filteredDocuments.filter(s=>(tab==="all"||s.type===tab)&&(!pending||(s.status==="registered"&&s.type!=="88"&&s.paid<saleAmount(s)))&&`${s.number} ${s.clientName} ${s.clientDocument}`.toLowerCase().includes(query.toLowerCase()));
  const sortedDocs=matchingDocs.slice().sort((left,right)=>{
    const value=(sale:DashboardSale):string|number=>{
      switch(documentSort.key){
        case "date":return dateKey(sale.date);
        case "number":return sale.number;
        case "client":return sale.clientName;
        case "total":return saleAmount(sale);
        case "balance":return sale.type==="88"||sale.status==="cancelled"?0:saleAmount(sale)-sale.paid;
        case "status":return sale.status==="cancelled"?"Anulado local":"Registrado local";
      }
    };
    return compareDashboardValues(value(left),value(right))*(documentSort.direction==="asc"?1:-1);
  });
  const documentsPageCount=Math.max(1,Math.ceil(sortedDocs.length/pageSize));
  const currentDocumentsPage=Math.min(documentsPage,documentsPageCount-1);
  const docs=sortedDocs.slice(currentDocumentsPage*pageSize,(currentDocumentsPage+1)*pageSize);
  const documentStart=sortedDocs.length?currentDocumentsPage*pageSize+1:0;
  const documentEnd=Math.min((currentDocumentsPage+1)*pageSize,sortedDocs.length);
  const documentTabs=[...[ ["all","Documentos locales"], ["77","Notas de Venta"], ["88","Cotizaciones"], ["01","Facturas"], ["03","Boletas"] ], ...(canViewGuides&&!pending?[["guides","Guías de Remisión"],["carrier","Guías Transportista"]]:[])];
  const guideTab=tab==="guides"||tab==="carrier";
  const allVisibleGuides=allBranchData?allBranchData.guides.filter(guide=>branchFilter==="all"||guide.branchId===branchFilter):isAdmin&&branchFilter==="all"?[]:canViewGuides?state.records.filter(record=>record.module==="guides"&&record.status!=="archived").map(record=>dashboardGuideRow(record,state.activeBranchId)):[];
  const matchingGuideRows=allVisibleGuides.filter(guide=>validRange&&guide.documentRole===(tab==="carrier"?"carrier":"sender")&&dateKey(guide.date)>=dateFrom&&dateKey(guide.date)<=dateTo&&`${guide.number} ${guide.clientName} ${guide.destination}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const sortedGuides=matchingGuideRows.slice().sort((left,right)=>{
    const value=(guide:DashboardGuide):string|number=>{
      switch(guideSort.key){
        case "date":return dateKey(guide.date);
        case "number":return guide.number;
        case "client":return guide.clientName;
        case "destination":return guide.destination;
        case "weight":return guide.weightKg ?? "";
        case "status":return guide.status==="prepared"?"Preparada local":guide.status==="draft"?"Borrador local":guide.status;
      }
    };
    return compareDashboardValues(value(left),value(right))*(guideSort.direction==="asc"?1:-1);
  });
  const guidePageCount=Math.max(1,Math.ceil(sortedGuides.length/pageSize));
  const currentGuidePage=Math.min(guidePage,guidePageCount-1);
  const guideRows=sortedGuides.slice(currentGuidePage*pageSize,(currentGuidePage+1)*pageSize);
  const guideStart=sortedGuides.length?currentGuidePage*pageSize+1:0;
  const guideEnd=Math.min((currentGuidePage+1)*pageSize,sortedGuides.length);
  const toggleDocumentSort=(key:DocumentSortKey)=>{setDocumentSort(current=>({key,direction:current.key===key&&current.direction==="asc"?"desc":"asc"}));setDocumentsPage(0);};
  const toggleGuideSort=(key:GuideSortKey)=>{setGuideSort(current=>({key,direction:current.key===key&&current.direction==="asc"?"desc":"asc"}));setGuidePage(0);};
  const dashboardCsvRows: (string | number)[][] = guideTab
    ? [[...(showBranchColumn ? ["Sucursal"] : []), "Fecha", "Guía", "Destinatario", "Destino", "Peso KGM", "Estado local"], ...sortedGuides.map(guide => [...(showBranchColumn ? [branchOptions.find(branch => branch.id === guide.branchId)?.name || "Sucursal"] : []), localDate(guide.date), guide.number, guide.clientName, guide.destination, guide.weightKg ?? "", guide.status === "prepared" ? "Preparada local" : guide.status === "draft" ? "Borrador local" : guide.status])]
    : [[...(showBranchColumn ? ["Sucursal"] : []), "Fecha", "Comprobante", "Cliente", "Total PEN", "Saldo PEN", "Estado local"], ...sortedDocs.map(sale => [...(showBranchColumn ? [branchOptions.find(branch => branch.id === sale.branchId)?.name || "Sucursal"] : []), localDate(sale.date), sale.number, sale.clientName, saleAmount(sale), sale.type === "88" || sale.status === "cancelled" ? 0 : saleAmount(sale) - sale.paid, sale.status === "cancelled" ? "Anulado local" : "Registrado local"])];
  const groupedSales=sales;
  return <section className="dashboard">
    {banner&&<div className="business-banner"><img src={asset+"erp_robot_pose_presentando_onboarding.png"} width="37" height="37" alt=""/><strong>Panel de mi Negocio</strong><span className="new-tag">NUEVO</span><span className="banner-copy">Ventas, alertas de stock y cuentas por cobrar, en un solo lugar.</span><Link href="/sys/panelminegocio/index" className="btn primary">Abrir mi panel <ArrowRight size={18}/></Link><button className="icon-button" onClick={()=>setBanner(false)} aria-label="Ocultar aviso"><X size={16}/></button></div>}
    <div className="quick-actions panel"><div className="dashboard-tabs"><button className={!pending?"selected":""} onClick={()=>{setPending(false);resetTablePages();}}><List size={17}/> Dashboard</button><button className={pending?"selected":""} onClick={()=>{setPending(true);resetTablePages();if(guideTab)setTab("all");}}><CalendarDays size={17}/> Pendientes</button></div><div className="quick-document-links">{docTypes.map(t=><Link key={t} href={`/sys/documentoelectronico/index/${t}/nuevo`}><img src={asset+icons[t]} alt="" width="19" height="22"/>{t==="01"?"Crear Factura":t==="03"?"Crear Boleta":documentLabels[t]}</Link>)}</div><button className="dashboard-filter-toggle" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={15}/>{filtersOpen?"Ocultar filtros":"Opciones avanzadas"}</button></div>
    {isAdmin&&branchFilter==="all"&&branchDataLoading&&<p className="dashboard-filter-context" role="status">Cargando datos de las sucursales…</p>}
    {filtersOpen&&<div className="panel dashboard-filter-panel"><label className="dashboard-filter-field"><span>Fecha inicio</span><input aria-label="Fecha inicio del dashboard" type="date" required value={dateFrom} max={dateTo||undefined} onChange={event=>{setDateFrom(event.target.value);resetTablePages();}}/></label><label className="dashboard-filter-field"><span>Fecha fin</span><input aria-label="Fecha fin del dashboard" type="date" required value={dateTo} min={dateFrom||undefined} max={today} onChange={event=>{setDateTo(event.target.value);resetTablePages();}}/></label>{isAdmin&&allBranchData&&<label className="dashboard-filter-field"><span>Sucursal</span><select aria-label="Sucursal del dashboard" value={branchFilter} onChange={event=>{setBranchFilter(event.target.value);setSellerFilter("all");resetTablePages();}}><option value="all">Todas</option>{branchOptions.map(branch=><option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}{!guideTab&&<label className="dashboard-filter-field"><span>Vendedor</span><select aria-label="Vendedor del dashboard" value={sellerFilter} onChange={event=>{setSellerFilter(event.target.value);resetTablePages();}}><option value="all">Todos</option>{sellerOptions.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>}<label className="dashboard-filter-field"><span>Periodo del gráfico</span><select aria-label="Periodo del gráfico" value={period} onChange={event=>setPeriod(event.target.value as DashboardPeriod)}><option value="day">Día</option><option value="month">Mes</option><option value="year">Año</option></select></label><p className="dashboard-filter-context">{isAdmin&&allBranchData?(branchFilter==="all"?"Consolidado de todas las sucursales y almacenes; la alerta de stock sigue el almacén activo.":`Ventas de ${selectedBranchName} en todos sus almacenes; la alerta de stock sigue el almacén activo.`):branchDataLoading?"Cargando el consolidado de sucursales…":isAdmin?"No se pudo cargar el consolidado; se muestran los datos de la sucursal activa.":"Se usan los datos de la sucursal y almacén asignados."}</p>{!validRange&&<p className="dashboard-filter-error" role="alert">La fecha de inicio debe ser anterior o igual a la fecha fin.</p>}</div>}
    <div className="fiscal-heading"><div><strong>Tu pulso fiscal y de caja</strong><span>Saldos locales · IGV del mes y proyección del próximo mes</span></div><button className="pill" onClick={()=>setCards(!cards)}>{cards?"Ocultar":"Mostrar"}<ChevronUp size={14} className={cards?"":"rotated"}/></button></div>
    {cards&&<div className="fiscal-grid">
      <div className="fiscal-card violet"><div className="fiscal-label"><FileText size={20}/><strong>IGV DE VENTAS DEL MES</strong><CircleHelp size={15} aria-label="IGV de ventas locales; no es una declaración fiscal"/></div>{monthSales.length?<b>{money(tax)}</b>:<p>Aún no registras ventas de este mes.</p>}<small className="mini-tag">No incluye compras ni declaración tributaria.</small><Link href="/sys/documentoelectronico/index/01/nuevo">Crear comprobante <ArrowRight size={14}/></Link></div>
      <div className="fiscal-card purple"><div className="fiscal-label"><ChartNoAxesCombined size={20}/><strong>IGV PROYECTADO (PRÓXIMO MES)</strong><CircleHelp size={15} aria-label="Promedio local de los últimos tres meses completos"/></div>{hasTaxPattern?<b>{money(projectedTax)}</b>:<p>Aprendiendo tu patrón</p>}<small className="mini-tag">Promedio local de ventas de los últimos tres meses completos; sin IA.</small></div>
      <div className="fiscal-card green"><div className="fiscal-label"><ArrowDownToLine size={20}/><strong>POR COBRAR</strong><CircleHelp size={15}/></div>{total-paid>0?<b>{money(total-paid)}</b>:<p>¿Vendes al crédito? Lleva el control aquí.</p>}<Link href="/sys/cuentasporcobrar">Cuentas por cobrar <ArrowRight size={14}/></Link></div>
      <div className="fiscal-card orange"><div className="fiscal-label"><Package size={20}/><strong>POR PAGAR</strong><CircleHelp size={15}/></div>{isAdmin&&branchFilter==="all"&&branchDataLoading?<p>Cargando saldos de sucursales…</p>:currentPayableBalance>0?<b>{money(currentPayableBalance)}</b>:<p>¿Compras al crédito? Lleva el control aquí.</p>}<small className="mini-tag">Saldo a favor de proveedores: {money(currentSupplierCreditBalance)} · separado de la deuda.</small><Link href="/sys/cuentasporpagar">Cuentas por pagar <ArrowRight size={14}/></Link></div>
    </div>}
    <div className="panel charts-panel">
      <div className="sales-totals">{[
        { label: "Total con Facturas", icon: "factura.svg", value: invoiceTotal },
        { label: "Total en Boletas", icon: "boleta.svg", value: boletaTotal },
        { label: "Total en Notas Crédito", icon: "nota_credito.svg", value: -creditNotesTotal, negative: true },
        { label: "Total en Notas Débito", icon: "nota_debito.svg", value: debitNotesTotal },
        { label: "Total en Notas de Venta", icon: "nota_venta.svg", value: saleNoteTotal },
        { label: "Total Neto", icon: "money.svg", value: netDocumentTotal },
      ].map(item => <div key={item.label}><strong className={item.negative ? "negative" : ""}><img src={asset + item.icon} width="25" height="28" alt=""/>{money(item.value)}</strong><span>{item.label}</span></div>)}</div>
      <div className="charts-row">
        <SalesChart sales={groupedSales} start={dateFrom} end={dateTo} period={period}/>
        <div className="donut-area">
          <div className="donut-chart" role="img" aria-label={`Distribución de pagos: efectivo ${money(paymentTotals.cash)}, tarjeta ${money(paymentTotals.card)}, transferencia ${money(paymentTotals.transfer)}, pagado sin detalle ${money(paymentTotals.other)}, al crédito ${money(paymentTotals.credit)}, devoluciones ${money(paymentTotals.refunds)}, pagado neto ${money(paid)}`} style={{ background: paymentTotal > 0 ? `conic-gradient(${paymentStops})` : "conic-gradient(#e9ebef 0 100%)" }}>
            <div><strong>{paymentTotal > 0 ? hasRefunds ? money(paid) : `${Math.round(paid / paymentTotal * 100)}%` : "Sin ventas"}</strong><small>{paymentTotal > 0 ? hasRefunds ? "pagado neto" : "cobrado" : "Registra tu primera venta"}</small></div>
          </div>
          <div className="chart-legend payment-chart-legend">{paymentSlices.map(slice => <span key={slice.key}><i className={slice.legend}/>{slice.label}</span>)}</div>
          {hasRefunds && <p className="dashboard-filter-context">Devoluciones registradas: {money(paymentTotals.refunds)}. El centro muestra el pago neto; los medios conservan el detalle de cobros originales.</p>}
        </div>
      </div>
    </div>
    <div className="panel dashboard-documents">
      <div className="document-tabs">{documentTabs.map(([key,label])=><button className={tab===key?"selected":""} key={key} onClick={()=>{setTab(key);setSellerFilter("all");resetTablePages();}}><FileText size={17}/>{label}</button>)}</div>
      <div className="documents-inner">
        <div className="table-toolbar"><span className="muted">{pending?"Documentos con saldo pendiente en el período":guideTab?"Guías locales registradas en el período":"Comprobantes del período seleccionado"}</span><Link className="btn primary" href={guideTab?(tab==="carrier"?"/sys/guiatransportista":"/sys/guiaderemision"):"/sys/documentoelectronico/index/77/nuevo"}>{guideTab?"＋ Crear guía":"＋ Crear comprobante"}</Link></div>
        <div className="table-toolbar"><label className="search-control"><Search size={16}/><input aria-label={guideTab?"Buscar guías":"Buscar documentos"} placeholder={guideTab?"Buscar número, destinatario o destino…":"Buscar documento o cliente…"} value={query} onChange={event=>{setQuery(event.target.value);resetTablePages();}}/></label><label className="dashboard-page-size">Mostrar <select aria-label={guideTab?"Filas de guías por página":"Filas de documentos por página"} value={pageSize} onChange={event=>{setPageSize(Number(event.target.value));setGuidePage(0);setDocumentsPage(0);}}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select> filas</label><button type="button" className="btn small" disabled={!dashboardCsvRows.length || dashboardCsvRows.length === 1} title="Abre la impresión del navegador; elige Guardar como PDF" onClick={() => { setExportError(""); try { printDashboardPdf(guideTab ? (tab === "carrier" ? "Guías de transportista" : "Guías de remisión") : "Documentos locales", dashboardCsvRows, dateFrom, dateTo); } catch (cause) { setExportError(cause instanceof Error ? cause.message : "No se pudo abrir la impresión del reporte local."); } }}><Download size={14}/> Exportar PDF local</button><button type="button" className="btn small" disabled={!dashboardCsvRows.length || dashboardCsvRows.length === 1} onClick={() => downloadDashboardCsv(`${guideTab?"guias":"documentos"}-locales-${today}.csv`, dashboardCsvRows)}><Download size={14}/> Exportar CSV local</button><button type="button" className="btn small" disabled={!dashboardCsvRows.length || dashboardCsvRows.length === 1} onClick={() => { setExportError(""); void downloadDashboardWorkbook(`${guideTab?"guias":"documentos"}-locales-${today}.xlsx`, dashboardCsvRows).catch(cause => setExportError(cause instanceof Error ? cause.message : "No se pudo exportar el Excel local.")); }}><Download size={14}/> Exportar Excel local</button><Link href={guideTab?(tab==="carrier"?"/sys/guiatransportista":"/sys/guiaderemision"):"/sys/reportedocumentos"} className="text-link">Ver todos <ArrowRight size={14}/></Link></div>
        {exportError && <p className="error" role="alert">{exportError}</p>}
        <div className="table-wrap">
          {guideTab ? <table className="data-table">
            <thead><tr>{showBranchColumn && <th>Sucursal</th>}<SortHeader label="Fecha" active={guideSort.key==="date"} direction={guideSort.direction} onClick={()=>toggleGuideSort("date")}/><SortHeader label="Guía" active={guideSort.key==="number"} direction={guideSort.direction} onClick={()=>toggleGuideSort("number")}/><SortHeader label="Destinatario" active={guideSort.key==="client"} direction={guideSort.direction} onClick={()=>toggleGuideSort("client")}/><SortHeader label="Destino" active={guideSort.key==="destination"} direction={guideSort.direction} onClick={()=>toggleGuideSort("destination")}/><SortHeader label="Peso (KGM)" active={guideSort.key==="weight"} direction={guideSort.direction} onClick={()=>toggleGuideSort("weight")}/><SortHeader label="Estado local" active={guideSort.key==="status"} direction={guideSort.direction} onClick={()=>toggleGuideSort("status")}/></tr></thead>
            <tbody>
              {guideRows.map(guide => <tr key={`${guide.branchId}:${guide.id}`}>
                {showBranchColumn && <td>{branchOptions.find(branch => branch.id === guide.branchId)?.name || "Sucursal"}</td>}
                <td>{localDate(guide.date)}</td>
                <td><strong>{guide.number}</strong><small className="cell-subtext">{guide.documentRole === "carrier" ? "Transportista" : "Remisión"}</small></td>
                <td>{guide.clientName || "—"}</td>
                <td>{guide.destination || "—"}</td>
                <td>{guideWeightLabel(guide.weightKg)}</td>
                <td>{guide.status === "prepared" ? "Preparada local" : guide.status === "draft" ? "Borrador local" : guide.status}</td>
              </tr>)}
              {!guideRows.length && <tr><td colSpan={6 + Number(showBranchColumn)} className="empty-cell">{!validRange ? "Revisa el rango de fechas." : tab === "carrier" ? "No hay guías de transportista en este período." : "No hay guías de remisión en este período."}</td></tr>}
            </tbody>
          </table> : <table className="data-table">
            <thead><tr>{showBranchColumn && <th>Sucursal</th>}<SortHeader label="Fecha" active={documentSort.key==="date"} direction={documentSort.direction} onClick={()=>toggleDocumentSort("date")}/><SortHeader label="Comprobante" active={documentSort.key==="number"} direction={documentSort.direction} onClick={()=>toggleDocumentSort("number")}/><SortHeader label="Cliente" active={documentSort.key==="client"} direction={documentSort.direction} onClick={()=>toggleDocumentSort("client")}/><SortHeader label="Total" active={documentSort.key==="total"} direction={documentSort.direction} onClick={()=>toggleDocumentSort("total")}/><SortHeader label="Saldo" active={documentSort.key==="balance"} direction={documentSort.direction} onClick={()=>toggleDocumentSort("balance")}/><SortHeader label="Estado local" active={documentSort.key==="status"} direction={documentSort.direction} onClick={()=>toggleDocumentSort("status")}/></tr></thead>
            <tbody>
              {docs.map(s => <tr key={`${s.branchId}:${s.id}`}>
                {showBranchColumn && <td>{branchOptions.find(branch => branch.id === s.branchId)?.name || "Sucursal"}</td>}
                <td>{localDate(s.date)}</td><td>{canOpenSaleReceipt(s) ? <Link className="text-link" aria-label={`Ver recibo local ${s.number}`} href={saleReceiptHref(s)}>{s.number}</Link> : <strong>{s.number}</strong>}<small className="cell-subtext">{documentLabels[s.type]}</small></td><td>{s.clientName}</td><td>{money(saleAmount(s))}</td><td>{money(s.type === "88" || s.status === "cancelled" ? 0 : saleAmount(s) - s.paid)}</td>
                <td><span className={`badge ${s.status === "cancelled" ? "red" : "green"}`}>{s.status === "cancelled" ? "Anulado" : "Registrado local"}</span></td>
              </tr>)}
              {!docs.length && <tr><td colSpan={6 + Number(showBranchColumn)} className="empty-cell">{!validRange ? "Revisa el rango de fechas." : pending ? "No hay cobros pendientes en este período." : "No hay documentos para este período."}</td></tr>}
            </tbody>
          </table>}
        </div>
        <p className="table-count">{guideTab?<><span>Mostrando {guideStart}–{guideEnd} de {matchingGuideRows.length} guías locales</span><span className="dashboard-page-controls"><button type="button" aria-label="Página anterior" disabled={currentGuidePage===0} onClick={()=>setGuidePage(page=>Math.max(0,page-1))}><ChevronLeft size={15}/></button><span>Página {currentGuidePage+1} de {guidePageCount}</span><button type="button" aria-label="Página siguiente" disabled={currentGuidePage+1>=guidePageCount} onClick={()=>setGuidePage(page=>Math.min(guidePageCount-1,page+1))}><ChevronRight size={15}/></button></span></>:<><span>Mostrando {documentStart}–{documentEnd} de {matchingDocs.length} documentos locales</span><span className="dashboard-page-controls"><button type="button" aria-label="Página anterior" disabled={currentDocumentsPage===0} onClick={()=>setDocumentsPage(page=>Math.max(0,page-1))}><ChevronLeft size={15}/></button><span>Página {currentDocumentsPage+1} de {documentsPageCount}</span><button type="button" aria-label="Página siguiente" disabled={currentDocumentsPage+1>=documentsPageCount} onClick={()=>setDocumentsPage(page=>Math.min(documentsPageCount-1,page+1))}><ChevronRight size={15}/></button></span></>}</p>
      </div>
    </div>
  </section>;
}
function SalesChart({sales,start,end,period}:{sales:DashboardSale[];start:string;end:string;period:DashboardPeriod}){
  const {keys,tooWide}=dashboardBuckets(start,end,period);
  const totals=new Map<string,number>();
  for(const sale of sales){const key=salePeriodKey(sale.date,period);totals.set(key,(totals.get(key)||0)+saleAmount(sale));}
  const values=keys.map(key=>totals.get(key)||0),max=Math.max(1,...values),width=600/Math.max(1,keys.length-1);
  const points=values.map((value,index)=>`${40+index*width},${258-value/max*220}`).join(" ");
  const labelEvery=Math.max(1,Math.ceil(keys.length/8));
  if(tooWide)return <div className="sales-chart dashboard-chart-message">Acota las fechas o cambia la agrupación para ver el gráfico.</div>;
  return <div className="sales-chart"><div className="chart-legend"><span><i className="legend-paid"/>Ventas</span><span><i className="legend-credit"/>Por {period==="day"?"día":period==="month"?"mes":"año"}</span></div><svg viewBox="0 0 680 300" role="img" aria-label={`Ventas por ${period==="day"?"día":period==="month"?"mes":"año"}: ${money(values.reduce((a,b)=>a+b,0))}`}><defs><linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5b66cb" stopOpacity=".18"/><stop offset="100%" stopColor="#5b66cb" stopOpacity="0"/></linearGradient></defs>{[0,1,2,3,4].map(i=><g key={i}><line x1="40" y1={38+i*55} x2="640" y2={38+i*55} stroke="#e9ebef"/><text x="32" y={42+i*55} textAnchor="end" fill="#8b91a0" fontSize="10">{(max*(1-i/4)).toFixed(max>10?0:1)}</text></g>)}{keys.map((key,index)=><g key={key}><line x1={40+index*width} y1="38" x2={40+index*width} y2="258" stroke="#f2f3f5"/>{index%labelEvery===0&&<text x={40+index*width} y="282" fontSize="9" textAnchor="middle" fill="#7c8491">{bucketLabel(key,period)}</text>}</g>)}{points&&<><polygon points={`40,258 ${points} ${40+(keys.length-1)*width},258`} fill="url(#chart-fill)"/><polyline points={points} fill="none" stroke="#5661bb" strokeWidth="2.5"/></>}{values.map((value,index)=><circle key={keys[index]} cx={40+index*width} cy={258-value/max*220} r="3.5" fill="white" stroke="#5661bb" strokeWidth="2"><title>{keys[index]}: {money(value)}</title></circle>)}</svg></div>;
}
export function Reports({state,canCreateSales=false}:{state:AppState;canCreateSales?:boolean}) {
  const [month,setMonth]=useState(currentMonth());
  const [paretoMode,setParetoMode]=useState<"clients"|"products">("clients");
  const [comparison,setComparison]=useState<"month"|"year">("month");
  const today=dayKey(new Date());
  const allSales=state.sales.filter(s=>s.status==="registered"&&s.type!=="88");
  const products=state.products.filter(p=>p.active&&!p.system&&!p.exchangeProduct&&p.unit.toLowerCase()!=="servicio");
  const daysInMonth=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate();
  const monthFrom=`${month}-01`, monthTo=`${month}-${String(daysInMonth).padStart(2,"0")}`, periodEnd=month===currentMonth()?today:monthTo;
  const monthSales=allSales.filter(s=>dayKey(s.date)>=monthFrom&&dayKey(s.date)<=periodEnd);
  const revenue=monthSales.reduce((n,s)=>n+saleAmount(s),0);
  const cash=monthSales.reduce((n,s)=>n+s.paid,0);
  const daysElapsed=month===currentMonth()?Math.max(1,Number(today.slice(8,10))):daysInMonth;
  const forecast=month===currentMonth()?revenue/daysElapsed*daysInMonth:revenue;
  const compareFrom=shiftMonth(month,comparison==="month"?-1:-12), compareDays=new Date(Date.UTC(Number(compareFrom.slice(0,4)),Number(compareFrom.slice(5,7)),0)).getUTCDate();
  const compareTo=`${compareFrom}-${String(Math.min(compareDays,month===currentMonth()?daysElapsed:daysInMonth)).padStart(2,"0")}`;
  const compareSales=allSales.filter(s=>dayKey(s.date)>=compareFrom+"-01"&&dayKey(s.date)<=compareTo);
  const monthRangeSales=allSales.filter(s=>dayKey(s.date)>=monthFrom&&dayKey(s.date)<=periodEnd);
  const recentSales=allSales.filter(s=>dayKey(s.date)>=shiftDay(today,-29)&&dayKey(s.date)<=today);
  const recentProductUnits=new Map<number,number>(),lastSoldByProduct=new Map<number,string>();
  for(const sale of allSales){const date=dayKey(sale.date);for(const item of sale.items){const last=lastSoldByProduct.get(item.productId);if(!last||date>last)lastSoldByProduct.set(item.productId,date);}}
  for(const sale of recentSales)for(const item of sale.items)recentProductUnits.set(item.productId,(recentProductUnits.get(item.productId)||0)+(item.baseQuantity??item.quantity));
  const riskAll=products.map(product=>{const units=recentProductUnits.get(product.id)||0,velocity=units/30,daysCover=velocity>0?product.stock/velocity:Number.POSITIVE_INFINITY;return {product,units,daysCover,atRisk:product.stock<=product.minStock||daysCover<=7};}).filter(item=>item.atRisk).sort((a,b)=>a.daysCover-b.daysCover||a.product.stock-b.product.stock);
  const riskProducts=riskAll.slice(0,8);
  const dormantAll=products.flatMap(product=>{
    if(product.stock<=0)return [];
    const last=lastSoldByProduct.get(product.id),daysSince=last?Math.floor((Date.parse(`${today}T12:00:00Z`)-Date.parse(`${last}T12:00:00Z`))/86_400_000):null;
    return daysSince===null||daysSince>=60?[{product,last,daysSince,value:product.stock*product.cost}]:[];
  }).sort((a,b)=>b.value-a.value);
  const dormantProducts=dormantAll.slice(0,8);
  const dormantCapital=dormantAll.reduce((sum,item)=>sum+item.value,0);
  const paretoSales=allSales.filter(s=>dayKey(s.date)>=shiftMonth(month,-12)+"-01"&&dayKey(s.date)<=periodEnd);
  const paretoTotals=new Map<string,{name:string;total:number}>();
  for(const sale of paretoSales){
    if(paretoMode==="clients"){
      const name=sale.clientName.trim()||"Público en general";
      const key=`client:${sale.clientId??name}`,entry=paretoTotals.get(key)||{name,total:0};entry.total+=saleAmount(sale);paretoTotals.set(key,entry);
    }else for(const item of sale.items){const key=`product:${item.productId}`,entry=paretoTotals.get(key)||{name:item.name,total:0};entry.total+=item.total;paretoTotals.set(key,entry);}
  }
  const paretoEntries=[...paretoTotals].map(([key,value])=>({key,...value})).sort((a,b)=>b.total-a.total);
  const paretoTotal=paretoEntries.reduce((sum,item)=>sum+item.total,0);
  let paretoCount=0,paretoCumulative=0;
  for(const entry of paretoEntries){if(paretoCumulative<paretoTotal*.8){paretoCount++;paretoCumulative+=entry.total;}}
  const beforeByProduct=new Map<number,{name:string;total:number}>(),afterByProduct=new Map<number,{name:string;total:number}>();
  for(const sale of compareSales)for(const item of sale.items){const current=beforeByProduct.get(item.productId)||{name:item.name,total:0};current.total+=item.total;beforeByProduct.set(item.productId,current);}
  for(const sale of monthRangeSales)for(const item of sale.items){const current=afterByProduct.get(item.productId)||{name:item.name,total:0};current.total+=item.total;afterByProduct.set(item.productId,current);}
  const changedProducts=[...new Set([...beforeByProduct.keys(),...afterByProduct.keys()])].map(id=>{const before=beforeByProduct.get(id),after=afterByProduct.get(id);return {id,name:after?.name||before?.name||"Producto",before:before?.total||0,after:after?.total||0,change:(after?.total||0)-(before?.total||0)};}).filter(item=>item.change!==0).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change)).slice(0,6);
  const expiring=products.flatMap(p=>p.batches.filter(b=>b.stock>0&&b.expiresAt&&b.expiresAt<=shiftDay(today,30)).map(b=>({...b,productName:p.name})));
  function download(){const lines=[["Número","Fecha","Cliente","Total","IGV","Cobrado","Saldo"],...monthSales.map(s=>[s.number,localDate(s.date),s.clientName,saleAmount(s),s.tax,s.paid,saleAmount(s)-s.paid])];const csv="\uFEFF"+lines.map(r=>r.map(v=>`"${String(v).replaceAll('"','""')}"`).join(";")).join("\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8;"}));const a=document.createElement("a");a.href=url;a.download=`ventas-${month}.csv`;a.click();URL.revokeObjectURL(url);}
  return <section className="reports-page business-insights">
    <div className="page-heading"><div><p className="module-eyebrow">INTELIGENCIA DE NEGOCIOS · ANÁLISIS LOCAL</p><h1>Panel de mi Negocio</h1><p className="muted">{state.branches.find(branch=>branch.id===state.activeBranchId)?.name||"Sucursal principal"} · {state.warehouses.find(warehouse=>warehouse.id===state.activeWarehouseId)?.name||"Almacén principal"}. Datos hasta hoy.</p></div><div className="toolbar"><label className="field">Período<input aria-label="Mes del análisis" type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label><button className="btn" onClick={download}><ArrowDownToLine size={16}/> Exportar ventas CSV</button></div></div>
    <div className="business-insight-kpis">
      <article className="panel insight-kpi"><span>VENTAS DEL MES</span><strong>{money(revenue)}</strong><small>{monthSales.length} comprobantes locales vigentes</small></article>
      <article className="panel insight-kpi forecast"><span>{month===currentMonth()?(revenue>0?"CIERRE ESTIMADO":"SIN VENTAS PARA PROYECTAR"):"TOTAL DEL PERÍODO"}</span><strong>{month===currentMonth()&&revenue<=0?"—":money(forecast)}</strong><small>{month===currentMonth()?(revenue>0?"Proyección lineal desde el acumulado diario; no usa IA.":"Registra una venta local para mostrar una estimación."):"Período histórico seleccionado."}</small>{month===currentMonth()&&revenue<=0&&canCreateSales&&<Link className="insight-action-link" href="/sys/documentoelectronico/index/03/nuevo">Crear primera boleta</Link>}</article>
      <article className="panel insight-kpi risk"><span>PRODUCTOS POR QUEBRAR</span><strong>{riskAll.length}</strong><small>Stock mínimo o hasta 7 días de cobertura, según venta de 30 días.</small></article>
      <article className="panel insight-kpi dormant"><span>CAPITAL DORMIDO</span><strong>{money(dormantCapital)}</strong><small>{dormantAll.length} productos con stock y sin rotación en 60+ días o sin ventas locales.</small></article>
    </div>
    <section className="panel business-insight-section"><div className="insight-heading"><div><h2>Tus ventas y lo que viene</h2><p>Últimos 13 meses · PEN · comprobantes locales vigentes</p></div><CircleHelp size={17} aria-label="Usa fecha local del comprobante; el historial local no conserva fecha de registro separada."/></div><MonthlyTrend sales={allSales} endMonth={month}/></section>
    <div className="business-insight-grid">
      <section className="panel business-insight-section"><div className="insight-heading"><div><h2>Los que mueven tu negocio</h2><p>Regla 80/20 calculada sobre ventas de los últimos 13 meses.</p></div></div><div className="insight-switch" role="group" aria-label="Agrupar Pareto"><button className={paretoMode==="clients"?"selected":""} aria-pressed={paretoMode==="clients"} onClick={()=>setParetoMode("clients")}><Users size={15}/> Clientes</button><button className={paretoMode==="products"?"selected":""} aria-pressed={paretoMode==="products"} onClick={()=>setParetoMode("products")}><Package size={15}/> Productos</button></div><p className="insight-pareto-summary">{paretoTotal?`${paretoCount} de ${paretoEntries.length} ${paretoMode==="clients"?"clientes":"productos"} concentran al menos el 80% de las ventas.`:"Aún no hay ventas locales para analizar."}</p>{paretoMode==="products"&&<small className="muted">Se usan importes de línea; notas de ajuste no se distribuyen entre productos.</small>}<div className="insight-ranked-list">{paretoEntries.slice(0,6).map((entry,index)=><div className="insight-ranked-row" key={entry.key}><span>{index+1}</span><div><strong>{entry.name}</strong><i><b style={{width:`${paretoTotal?entry.total/paretoTotal*100:0}%`}}/></i></div><small>{money(entry.total)}</small></div>)}</div></section>
      <section className="panel business-insight-section"><div className="insight-heading"><div><h2>¿Por qué cambiaron mis ventas?</h2><p>Contribuciones por producto; no afirma causalidad ni prorratea notas de ajuste.</p></div></div><div className="insight-switch" role="group" aria-label="Comparar ventas"><button className={comparison==="month"?"selected":""} aria-pressed={comparison==="month"} onClick={()=>setComparison("month")}>vs mes anterior</button><button className={comparison==="year"?"selected":""} aria-pressed={comparison==="year"} onClick={()=>setComparison("year")}>vs año pasado</button></div><div className="insight-ranked-list">{changedProducts.map(item=><div className="insight-change-row" key={item.id}><div><strong>{item.name}</strong><small>{money(item.before)} → {money(item.after)}</small></div><span className={item.change>=0?"positive":"negative"}>{item.change>=0?<ArrowUpRight size={15}/>:<ArrowDownRight size={15}/>} {money(Math.abs(item.change))}</span></div>)}{!changedProducts.length&&<p className="empty-cell">No hay variaciones de productos para este período.</p>}</div></section>
      <section className="panel business-insight-section"><div className="insight-heading"><div><h2>Stock en riesgo</h2><p>Velocidad de venta de los últimos 30 días · cobertura estimada</p></div><span className="badge amber">{riskAll.length}</span></div><div className="insight-ranked-list">{riskProducts.map(item=><Link className="insight-stock-row" href="/sys/inventarioproducto/index" key={item.product.id}><div><strong>{item.product.name}</strong><small>{item.product.stock} en stock · mínimo {item.product.minStock}</small></div><span className="badge red">{Number.isFinite(item.daysCover)?`${Math.max(0,Math.floor(item.daysCover))} días`:"Stock mínimo"}</span></Link>)}{riskAll.length>riskProducts.length&&<small className="muted">Mostrando {riskProducts.length} de {riskAll.length} productos.</small>}{!riskAll.length&&<p className="empty-cell">No hay productos bajo el umbral local.</p>}</div></section>
      <section className="panel business-insight-section"><div className="insight-heading"><div><h2>Capital dormido</h2><p>Stock al costo sin ventas hace 60+ días o sin ventas registradas.</p></div><strong>{money(dormantCapital)}</strong></div><div className="insight-ranked-list">{dormantProducts.map(item=><Link className="insight-stock-row" href="/sys/inventarioproducto/index" key={item.product.id}><div><strong>{item.product.name}</strong><small>{item.last?`Última venta ${localDate(item.last)}`:"Sin ventas locales registradas"}</small></div><span>{money(item.value)}</span></Link>)}{dormantAll.length>dormantProducts.length&&<small className="muted">Mostrando {dormantProducts.length} de {dormantAll.length} productos.</small>}{!dormantAll.length&&<p className="empty-cell">No hay capital dormido según el historial local.</p>}</div></section>
    </div>
    <div className="report-metrics"><div className="panel"><span>Ventas del período</span><strong>{money(revenue)}</strong></div><div className="panel"><span>Cobrado</span><strong>{money(cash)}</strong></div><div className="panel"><span>Por cobrar</span><strong>{money(revenue-cash)}</strong></div><div className="panel"><span>Inventario al costo</span><strong>{money(products.reduce((n,p)=>n+p.cost*p.stock,0))}</strong></div></div>
    <div className="report-columns"><div className="panel report-list"><h2><Package size={18}/> Alertas de stock <span className="badge amber">{products.filter(p=>p.stock<=p.minStock).length}</span></h2>{products.filter(p=>p.stock<=p.minStock).slice(0,8).map(p=><Link href="/sys/inventarioproducto/index" key={p.id}><div><strong>{p.name}</strong><small>{p.code}</small></div><span className="badge red">{p.stock} / mín. {p.minStock}</span></Link>)}{!products.some(p=>p.stock<=p.minStock)&&<p className="empty-cell">Sin alertas de stock.</p>}</div><div className="panel report-list"><h2><CalendarDays size={18}/> Lotes por vencer · 30 días</h2>{expiring.length?expiring.slice(0,8).map(b=><Link href="/sys/inventarioproducto/index" key={`${b.id}-${b.code}`}><div><strong>{b.productName}</strong><small>Lote {b.code} · {b.stock} unidades</small></div><span className="badge amber">{b.expiresAt}</span></Link>):<p className="empty-cell">Sin lotes próximos a vencer.</p>}</div></div>
    <p className="module-footnote">Este panel usa los datos de la sucursal y almacén activos. El pronóstico y las alertas son fórmulas locales explicables; no se consulta ni se simula un servicio de IA. Para tendencias solo existe la fecha del comprobante local.</p>
  </section>;
}

function shiftDay(date:string,days:number){const value=new Date(`${date}T12:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);}
function shiftMonth(month:string,amount:number){const value=new Date(`${month}-01T12:00:00Z`);value.setUTCMonth(value.getUTCMonth()+amount);return value.toISOString().slice(0,7);}
function MonthlyTrend({sales,endMonth}:{sales:Sale[];endMonth:string}){
  const months=Array.from({length:13},(_,index)=>shiftMonth(endMonth,index-12));
  const values=months.map(month=>sales.filter(s=>dayKey(s.date).startsWith(month)).reduce((sum,sale)=>sum+saleAmount(sale),0));
  if(values.every(value=>value<=0))return <div className="sales-chart dashboard-chart-message business-trend-empty" role="status">No hay ventas locales con importe en los últimos 13 meses.</div>;
  const max=Math.max(1,...values);
  return <div className="business-trend" role="img" aria-label={`Ventas de los últimos trece meses: ${money(values.reduce((sum,value)=>sum+value,0))}`}>
    {months.map((month,index)=><div className="business-trend-column" key={month} title={`${month}: ${money(values[index])}`}><div className="business-trend-track"><i style={{height:`${Math.max(values[index]?3:0,values[index]/max*100)}%`}}/></div><small>{new Intl.DateTimeFormat("es-PE",{month:"short",timeZone:"UTC"}).format(new Date(`${month}-01T12:00:00Z`)).replace(".","")}</small></div>)}
  </div>;
}
