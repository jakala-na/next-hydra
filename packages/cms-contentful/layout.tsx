import { Announcement } from "@repo/design-system/components/cms/announcement";
import type { Locale } from "@repo/i18n";
import { getPathname } from "@repo/i18n/navigation";
import { draftMode } from "next/headers";
import { cache } from "react";
import type { ReactNode } from "react";

import { PreviewProvider } from "./components/live-preview";
import { keys } from "./keys";
import { cacheContent } from "./lib/cache-tags";
import { query } from "./lib/client";
import {
  navigationQuery,
  navigationProps,
  announcementQuery,
  announcementProps,
} from "./lib/layout-query";

async function publishedNavigation(locale: Locale) {
  "use cache";
  const data = await query(navigationQuery, { locale, preview: false });
  cacheContent("menu", data);
  return data;
}

async function publishedAnnouncement(locale: Locale) {
  "use cache";
  const data = await query(announcementQuery, { locale, preview: false });
  cacheContent("announcement", data);
  return data;
}

// The shared shell and CMS layout render separately. Start both reads together
// and reuse them for this render, including in draft mode.
export const getNavigation = cache(async (locale: Locale) => {
  const { isEnabled } = await draftMode();
  const [navigation, announcement] = await Promise.all([
    isEnabled
      ? query(navigationQuery, { locale, preview: true }, true)
      : publishedNavigation(locale),
    isEnabled
      ? query(announcementQuery, { locale, preview: true }, true)
      : publishedAnnouncement(locale),
  ]);
  return {
    ...navigationProps(navigation),
    announcement: announcementProps(announcement),
  };
});

export async function CmsPageLayout({
  locale,
  children,
  header,
  footer,
}: {
  locale: Locale;
  children: ReactNode;
  header: ReactNode;
  footer: ReactNode;
}) {
  const draft = await draftMode();
  const { announcement } = await getNavigation(locale);
  const content = (
    <>
      {announcement ? (
        <Announcement
          message={announcement.message}
          linkLabel={announcement.link.title}
          linkUrl={
            announcement.link.href.startsWith("/")
              ? getPathname({ href: announcement.link.href, locale })
              : announcement.link.href
          }
        />
      ) : null}
      {header}
      {children}
      {footer}
    </>
  );
  if (!draft.isEnabled) {
    return content;
  }
  const config = keys();
  return (
    <PreviewProvider
      locale={locale}
      space={config.CONTENTFUL_SPACE_ID}
      environment={config.CONTENTFUL_ENVIRONMENT}
    >
      {content}
    </PreviewProvider>
  );
}

export function CmsLayoutIntegration() {
  return null;
}
