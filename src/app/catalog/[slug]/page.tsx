import { notFound } from "next/navigation";
import Image from "next/image";
import { moneyInCurrency } from "@/lib/domain";
import { readPublicCatalog } from "@/lib/server/store";
import { Package, ShoppingBag, Store } from "lucide-react";
import styles from "./page.module.css";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function PublicCatalogPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const catalog = readPublicCatalog(slug);
  if (!catalog) notFound();

  return <main className={styles.page}>
    <header className={styles.header}>
      <div className={styles.brand}><span><Store size={21}/></span><div><strong>{catalog.businessName}</strong><small>Catálogo en línea</small></div></div>
      <a className={styles.whatsappTop} href={`https://wa.me/${catalog.whatsapp}?text=${encodeURIComponent(`Hola, tengo una consulta sobre ${catalog.name}.`)}`} target="_blank" rel="noreferrer"><ShoppingBag size={16}/> Consultar por WhatsApp</a>
    </header>
    <section className={styles.intro}><p>CATÁLOGO</p><h1>{catalog.name}</h1>{catalog.description && <div>{catalog.description}</div>}<small>Precios actualizados · {catalog.products.length} productos</small></section>
    <section className={styles.products} aria-label="Productos">
      {catalog.products.map(product => {
        const message = `Hola, me interesa ${product.name}${product.brand ? ` (${product.brand})` : ""}. ¿Me brindas más información?`;
        return <article className={styles.product} key={product.id}>
          <div className={styles.productImage}>{product.photoUrl ? <Image src={product.photoUrl} alt={`Foto de ${product.name}`} width={420} height={240} unoptimized/> : <Package size={35}/>}</div>
          <div className={styles.productInfo}>{product.category && <small>{product.category}</small>}<h2>{product.name}</h2>{product.brand && <p>{product.brand}</p>}<span>Por {product.unit.toLowerCase()}</span><strong>{moneyInCurrency(product.price, product.priceCurrency)}</strong><a href={`https://wa.me/${catalog.whatsapp}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><ShoppingBag size={15}/> Consultar producto</a></div>
        </article>;
      })}
    </section>
    {!catalog.products.length && <p className={styles.empty}>Estamos actualizando este catálogo. Escríbenos por WhatsApp para consultar.</p>}
    <footer className={styles.footer}>Catálogo de {catalog.businessName} · Consulta disponibilidad directamente con el negocio.</footer>
  </main>;
}
