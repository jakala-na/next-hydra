import {
  CategoryIndexPage,
  CategoryPageSkeleton,
} from "@repo/commerce-core/product/category-pages";
import { categoriesPath } from "@repo/commerce-core/product/paths";
import { getTranslations, hasLocale, setRequestLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { pageUrl } from "@repo/seo/alternates";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/categories">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  const t = await getTranslations({ locale, namespace: "web.categories" });
  return {
    alternates: { canonical: pageUrl({ locale, path: categoriesPath }) },
    description: t("description"),
    title: t("title"),
  };
}

export default async function CategoriesPage({
  params,
}: PageProps<"/[locale]/categories">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  // oxlint-disable-next-line typescript/no-deprecated -- Match the repository's next-intl request-locale contract.
  setRequestLocale(locale);
  return (
    <Suspense fallback={<CategoryPageSkeleton />}>
      <CategoryIndexPage locale={locale} />
    </Suspense>
  );
}
