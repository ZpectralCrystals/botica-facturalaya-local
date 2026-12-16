import Link from "next/link";
export default function NotFound() { return <main className="standalone-message"><h1>Página no disponible</h1><p>Esta ruta no forma parte del sistema local.</p><Link className="btn primary" href="/sys/dashboard">Volver al inicio</Link></main>; }
