import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { ProductListingPage } from "@repo/search/product-listing-page";
import { notFound } from "next/navigation";

export default async function ProductsPage({
  params,
  searchParams,
}: PageProps<"/[locale]/products">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  return <ProductListingPage locale={locale} searchParams={searchParams} />;
}
