import { BoticaApp } from "@/components/sites/facturalaya/app";
import { MODULES, MODULE_ALIASES } from "@/lib/module-config";
import { notFound } from "next/navigation";
const paths = new Set(["", "login", "dashboard", "inventarioproducto/index", "producto/listaproductos", "category", "client", "reportedocumentos", "cuentasporcobrar", "reportekardex/kardexdeproducto", "systempos", "configuracion", "reportes", "panelminegocio/index", "inventarioproducto/auditoria", ...MODULES.map(module => module.route), ...Object.keys(MODULE_ALIASES)]);
export default async function SystemPage({ params, searchParams }: { params: Promise<{ path?: string[] }>; searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const [routeParams, query] = await Promise.all([params, searchParams]);
  const route = routeParams.path?.join("/") || "dashboard";
  if (!paths.has(route) && !/^documentoelectronico\/index\/(01|03|77|88)\/nuevo$/.test(route)) notFound();
  const routeQuery = Object.fromEntries(Object.entries(query).flatMap(([key, value]) => typeof value === "string" ? [[key, value]] : []));
  return <BoticaApp route={route} routeQuery={routeQuery} initialTableId={typeof query.mesa === "string" ? query.mesa : ""} linkedBranchId={typeof query.branchId === "string" ? query.branchId : ""} linkedWarehouseId={typeof query.warehouseId === "string" ? query.warehouseId : ""}/>;
}
