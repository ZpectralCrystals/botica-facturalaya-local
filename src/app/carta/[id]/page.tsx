import Image from "next/image";
import { notFound } from "next/navigation";
import { convertCurrencyAmount, moneyInCurrency } from "@/lib/domain";
import { readPublicMenu } from "@/lib/server/store";
import { Package, Store, Utensils } from "lucide-react";
import styles from "./page.module.css";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function PublicMenuPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: rawId } = await params;
  const menuId = Number(rawId);
  if (!Number.isSafeInteger(menuId) || menuId <= 0) notFound();
  const menu = readPublicMenu(menuId);
  if (!menu) notFound();

  return <main className={styles.page}>
    <header className={styles.header}>
      <div className={styles.brand}><span><Store size={21}/></span><div><strong>{menu.businessName}</strong><small>Carta Virtual</small></div></div>
    </header>
    <section className={styles.intro}>
      <p><Utensils size={14}/> CARTA VIRTUAL</p>
      <h1>{menu.name}</h1>
      {menu.description && <div>{menu.description}</div>}
      <small>{menu.products.length} productos en la carta</small>
    </section>
    <section className={styles.products} aria-label="Productos de la carta">
      {menu.products.map(product => <article className={styles.product} key={product.id}>
        <div className={styles.productImage}>
          {product.photoUrl ? <Image src={product.photoUrl} alt={`Foto de ${product.name}`} width={420} height={240} unoptimized/> : <Package size={35}/>}
        </div>
        <div className={styles.productInfo}>
          {product.category && <small>{product.category}</small>}
          <h2>{product.name}</h2>
          {product.unit && <span>Por {product.unit.toLowerCase()}</span>}
          <strong>{moneyInCurrency(convertCurrencyAmount(product.price, product.priceCurrency || "PEN", menu.currency, menu.exchangeRate), menu.currency)}</strong>
        </div>
      </article>)}
    </section>
    {!menu.products.length && <p className={styles.empty}>Esta carta todavía no tiene productos activos.</p>}
    <footer className={styles.footer}>Carta de {menu.businessName} · Precios sujetos a disponibilidad.</footer>
  </main>;
}
