import { Announcement } from "@repo/design-system/components/cms/announcement";
import type { Locale } from "@repo/i18n";
import { getPathname } from "@repo/i18n/navigation";
import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";
import type { ReactNode } from "react";

import { PreviewProvider } from "./components/live-preview";
import { keys } from "./keys";
import { query } from "./lib/client";
import { layoutQuery, navigationProps } from "./lib/layout-query";

async function publishedLayout(locale: Locale) {
  "use cache";
  cacheLife("hours");
  cacheTag("contentful");
  return await query(layoutQuery, { locale, preview: false });
}

export async function getNavigation(locale: Locale) {
  const { isEnabled } = await draftMode();
  const data = isEnabled
    ? await query(layoutQuery, { locale, preview: true }, true)
    : await publishedLayout(locale);
  return navigationProps(data);
}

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
  const draft = await draftMode();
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
