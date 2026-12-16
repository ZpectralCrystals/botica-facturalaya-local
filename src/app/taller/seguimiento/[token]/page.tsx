import { notFound } from "next/navigation";
import { readPublicWorkshopTracking } from "@/lib/server/modules";
import styles from "./page.module.css";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Seguimiento de taller",
  robots: { index: false, follow: false },
};

function dateLabel(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Por confirmar";
  return new Intl.DateTimeFormat("es-PE", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

function dateTimeLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" }).format(date);
}

export default async function WorkshopTrackingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const order = readPublicWorkshopTracking(token);
  if (!order) notFound();

  return <main className={styles.page}>
    <header className={styles.header}><span className={styles.mark}>FL</span><div><strong>Facturalaya</strong><small>Seguimiento de taller</small></div></header>
    <section className={styles.card}>
      <p className={styles.eyebrow}>ESTADO DE TU EQUIPO</p>
      <h1>Orden {order.orderNumber}</h1>
      <div className={styles.status}><span aria-hidden="true"/><strong>{order.status}</strong></div>
      <dl>
        <div><dt>Fecha prometida</dt><dd>{dateLabel(order.promisedAt)}</dd></div>
        <div><dt>Última actualización</dt><dd>{dateTimeLabel(order.updatedAt) || "Sin información"}</dd></div>
      </dl>
      <p className={styles.notice}>{order.closed ? "Esta orden ya terminó su atención." : "El estado se actualiza cuando el taller registra cambios."} Para información adicional, comunícate directamente con el taller.</p>
    </section>
    <footer className={styles.footer}>Consulta privada · No se muestran datos personales ni detalles internos de la orden.</footer>
  </main>;
}
