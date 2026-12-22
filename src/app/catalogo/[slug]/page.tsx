import type { Metadata } from "next";
import { Store } from "lucide-react";
import { resolveBrandAccent } from "@/lib/branding";
import { PublicCatalogView } from "@/features/catalog/public-catalog-view";
import { getPublicCatalogBySlug } from "@/features/catalog/queries";
import styles from "@/features/catalog/public-catalog.module.css";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const res = await getPublicCatalogBySlug(slug);
  if (res.status === "ok") {
    return {
      title: `Catálogo · ${res.business.name}`,
      description: res.config.welcomeMessage || `Lista de precios y pedidos de ${res.business.name}.`,
    };
  }
  if (res.status === "disabled") {
    return { title: `Catálogo · ${res.businessName}` };
  }
  return { title: "Catálogo no encontrado · TCP POS" };
}

export default async function PublicCatalogPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const res = await getPublicCatalogBySlug(slug);

  if (res.status === "not_found") {
    return (
      <main className={styles.statusWrap}>
        <div className={styles.statusCard}>
          <span className={styles.statusIcon}>
            <Store />
          </span>
          <h1>Catálogo no encontrado</h1>
          <p>Verifica que el enlace esté bien escrito o pídele al negocio que te comparta su catálogo actualizado.</p>
        </div>
      </main>
    );
  }

  if (res.status === "unavailable") {
    return (
      <main className={styles.statusWrap}>
        <div className={styles.statusCard}>
          <span className={styles.statusIcon}>
            <Store />
          </span>
          <h1>Catálogo temporalmente no disponible</h1>
          <p>Intenta nuevamente en unos minutos o contacta directamente al comercio.</p>
        </div>
      </main>
    );
  }

  if (res.status === "disabled") {
    return (
      <main className={styles.statusWrap}>
        <div className={styles.statusCard}>
          <span className={styles.statusIcon}>
            {res.businessLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={res.businessLogoUrl} alt={res.businessName} />
            ) : (
              <Store />
            )}
          </span>
          <h1>{res.businessName}</h1>
          <p>El catálogo en línea está pausado en este momento. Vuelve más tarde o escribe directamente al comercio.</p>
        </div>
      </main>
    );
  }

  const accent = resolveBrandAccent(res.business.brandColor);
  const customBrandCss =
    accent.id !== "lime"
      ? `:root{--lime:${accent.lime};--lime-strong:${accent.strong};--lime-soft:${accent.soft};--lime-ink:${accent.ink};}`
      : null;

  return (
    <>
      {customBrandCss && <style>{customBrandCss}</style>}
      <PublicCatalogView
        business={res.business}
        config={res.config}
        products={res.products}
        categories={res.categories}
        paymentMethods={res.paymentMethods}
        isOwnerPreview={res.isOwnerPreview}
      />
    </>
  );
}
