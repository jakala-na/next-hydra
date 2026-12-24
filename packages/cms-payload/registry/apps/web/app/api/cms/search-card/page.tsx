import { getCms } from "@repo/cms/client";
import {
  readPublishedPages,
  SearchRecordTooLargeError,
  toContentSearchDocument,
} from "@repo/cms/lib/content-search";
import { locales } from "@repo/i18n/config";
import { SearchResourceCard } from "@repo/search/resource-card";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

export const instant = false;

export default async function Preview({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; locale?: string }>;
}) {
  const cms = await getCms();
  const { user } = await cms.auth({ headers: await headers() });
  if (user?.role !== "admin") {
    notFound();
  }
  const params = await searchParams;
  const id = Number(params.id);
  const locale = locales.find((code) => code === params.locale);
  if (!locale || !Number.isSafeInteger(id) || id < 1) {
    notFound();
  }
  const [page] = await readPublishedPages(cms, [id], locale);
  if (page?._status !== "published") {
    return <p>This page has no published version in {locale}.</p>;
  }
  if (page.includeInInternalSearch === false) {
    return <p>This translation is excluded from internal search.</p>;
  }
  let hit;
  try {
    hit = toContentSearchDocument(page, locale);
  } catch (error) {
    if (error instanceof SearchRecordTooLargeError) {
      return (
        <p>The required card fields exceed the search record size limit.</p>
      );
    }
    throw error;
  }
  return (
    <main lang={locale}>
      <SearchResourceCard hit={hit} locale={locale} layout="row" />
    </main>
  );
}
