/*{% echo imports %}*/
import {
  generateMetadataHandler,
  ProductDetailPage,
} from "@repo/commerce-core/product/product-detail";
import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import { ProductDetailSkeleton } from "@repo/design-system/components/commerce/blocks/product-detail-skeleton";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/products/[slug]">): Promise<Metadata> {
  const { slug, locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return await generateMetadataHandler({ locale, slug });
}

async function ProductDetail({
  params,
  searchParams,
}: PageProps<"/[locale]/products/[slug]">) {
  const { slug, locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return (
    <ProductDetailPage
      slug={slug}
      locale={locale}
      searchParams={
        /*{% echo slots.productSearchParams.open %}*/
        searchParams
        /*{% echo slots.productSearchParams.close %}*/
      }
    />
  );
}

export default function Page(props: PageProps<"/[locale]/products/[slug]">) {
  return (
    <ArchitectureBoundary
      name="Product page"
      description="Shows a placeholder while product details load."
      streaming
    >
      <Suspense fallback={<ProductDetailSkeleton />}>
        <ProductDetail {...props} />
      </Suspense>
    </ArchitectureBoundary>
  );
}
