import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Botica · Gestión local", description: "Ventas e inventario de tu negocio", robots: { index: false, follow: false } };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es"><body>{children}</body></html>;
}
