import { Announcement } from "@repo/design-system/components/cms/announcement";
import type { Locale } from "@repo/i18n";
import type { ReactNode } from "react";

import { LivePreview } from "./components/live-preview";
import { keys } from "./keys";
import { localizeLink } from "./lib/paths";
import { getSettings, previewUser } from "./lib/reads";
import { getContentScope, scopedLink } from "./lib/scope";

export async function getNavigation(locale: Locale) {
  const settings = await getSettings(locale);
  const scope = await getContentScope();
  return {
    brandName: settings?.brandName ?? "",
    footerDescription: settings?.footerDescription ?? "",
    footerItems: (settings?.footerItems ?? []).map((item) => ({
      children:
        item.children?.map((child) => ({
          title: child.title,
          href: scopedLink(child.href, scope),
          description: "",
        })) ?? [],
      href: scopedLink(item.href, scope),
      title: item.title,
    })),
    homeHref: scopedLink("/", scope),
    linkPrefix: scope.pathPrefix,
    navigationItems: (settings?.navigation ?? []).map((item) => ({
      children:
        item.children?.map((child) => ({
          description: child.description ?? "",
          href: scopedLink(child.href, scope),
          title: child.title,
        })) ?? [],
      href: scopedLink(item.href, scope),
      title: item.title,
    })),
  };
}

export async function CmsLayoutIntegration() {
  return (await previewUser()) ? (
    <LivePreview serverURL={keys().PAYLOAD_PUBLIC_URL} />
  ) : null;
}

async function SiteAnnouncement({ locale }: { locale: Locale }) {
  const settings = await getSettings(locale);
  const scope = await getContentScope();
  const announcement = settings?.announcement;
  return announcement?.enabled &&
    announcement.message &&
    announcement.linkLabel &&
    announcement.linkUrl ? (
    <Announcement
      message={announcement.message}
      linkLabel={announcement.linkLabel}
      linkUrl={scopedLink(localizeLink(announcement.linkUrl, locale), scope)}
    />
  ) : null;
}

export function CmsPageLayout({
  children,
  header,
  footer,
  locale,
}: {
  children: ReactNode;
  header: ReactNode;
  footer: ReactNode;
  locale: Locale;
}) {
  return (
    <>
      <SiteAnnouncement locale={locale} />
      {header}
      {children}
      {footer}
    </>
  );
}

export type CmsGlobalRegionName =
  | "pre-header"
  | "post-header"
  | "pre-footer"
  | "post-footer";
export function CmsGlobalRegion(_props: {
  locale: Locale;
  name: CmsGlobalRegionName;
}) {
  return null;
}
