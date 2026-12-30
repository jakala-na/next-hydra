import { useTranslations } from "@repo/i18n";
import type { ReactNode } from "react";

import type { LivePreviewProps } from "../../../lib/types";
import ProductCard from "../product-card";
import type { ProductCardProps } from "../product-card";

interface ProductCollectionProps {
  description?: ReactNode;
  products: ProductCardProps[];
  title: string;
}

interface ProductCollectionLayoutProps {
  children: ReactNode;
  livePreviewProps?: LivePreviewProps<["title", "description", "products"]>;
  description?: ReactNode;
  title: string;
}

interface ProductGridProps {
  products: ProductCardProps[];
}

export function ProductCollectionLayout({
  children,
  description,
  livePreviewProps,
  title,
}: ProductCollectionLayoutProps) {
  const hasDescription = Boolean(description);
  return (
    <section {...livePreviewProps?.root} className="py-24">
      <div className="container px-4 md:px-6 lg:px-8">
        <div className="mb-12 flex items-end justify-between">
          <div className="space-y-4">
            <h3
              {...livePreviewProps?.title}
              className="font-bold text-4xl tracking-tight lg:text-5xl"
            >
              {title}
            </h3>
            {hasDescription ? (
              <div
                {...livePreviewProps?.description}
                className="max-w-2xl text-muted-foreground text-xl"
              >
                {description}
              </div>
            ) : null}
          </div>
        </div>

        {livePreviewProps ? (
          <div {...livePreviewProps.products}>{children}</div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

export function ProductGrid({ products }: ProductGridProps) {
  return (
    <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
      {products.map((product) => (
        <ProductCard key={product.id} {...product} />
      ))}
    </div>
  );
}

export function ProductCollection(props: ProductCollectionProps) {
  const { title, description, products } = props;

  return (
    <ProductCollectionLayout description={description} title={title}>
      <ProductGrid products={products} />
    </ProductCollectionLayout>
  );
}

const SKELETON_CARDS = ["one", "two", "three"] as const;

export function ProductCatalogSkeleton() {
  const t = useTranslations("web.accessibility");
  return (
    <div role="status">
      <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
        {SKELETON_CARDS.map((card) => (
          <div
            className="h-[32rem] animate-pulse rounded-xl bg-muted"
            key={card}
          />
        ))}
      </div>
      <span className="sr-only">{t("products")}</span>
    </div>
  );
}
