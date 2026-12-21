import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import type { Locale } from "@repo/i18n";
import { getPathname } from "@repo/i18n/navigation";
import { draftMode } from "next/headers";
import { notFound } from "next/navigation";

import { getPage } from "../lib/page";
import { inspectorFor } from "../lib/utils/live-preview-helper";
import { PageRenderer } from "./page-renderer";

export async function Page({ url, locale }: { url: string; locale: Locale }) {
  const data = await getPage(url, locale);
  if (!data) {
    notFound();
  }
  const draft = await draftMode();
  return (
    <ArchitectureBoundary
      name="Contentful page"
      description="Includes linked entries and assets. Published pages revalidate after an hour and expire after a day."
      cacheTags={data.tags}
      getCaching={() => {
        if (draft.isEnabled) {
          return "Bypassed · preview";
        }
        return data.tags
          ? "Cached · revalidate after 1h"
          : "Uncached · per request";
      }}
      composition="cms"
    >
      <PageRenderer
        page={data.page}
        references={data.references}
        locale={locale}
        inspect={draft.isEnabled ? inspectorFor(locale) : undefined}
        localize={(href) => getPathname({ href, locale })}
      />
    </ArchitectureBoundary>
  );
}
