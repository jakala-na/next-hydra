import "@/app/[locale]/styles.css";
import {
  CmsPageLayout,
  CmsLayoutIntegration,
  getNavigation,
} from "@repo/cms/layout";
/*{% unless enabled.regionSelector %}*/
import { LocaleSelector } from "@repo/design-system/components/layout/locale-selector";
/*{% endunless %}*/
import { MobileMenu } from "@repo/design-system/components/layout/mobile-menu";
import { Navigation } from "@repo/design-system/components/layout/navigation";
import type { NavigationItem } from "@repo/design-system/components/layout/navigation";
import { SiteFooter } from "@repo/design-system/components/layout/site-footer";
import { SiteHeader } from "@repo/design-system/components/layout/site-header";
/*{% if enabled.account or enabled.businessUnit %}*/
import { Skeleton } from "@repo/design-system/components/ui/skeleton";
/*{% endif %}*/
import { hasLocale, NextIntlClientProvider } from "@repo/i18n";
import type { Locale } from "@repo/i18n";
import { getPathname } from "@repo/i18n/navigation";
import { routing } from "@repo/i18n/routing";
import type { Route } from "next";
import { notFound } from "next/navigation";
import { locale as rootLocale } from "next/root-params";
import { Suspense } from "react";
import type { ReactNode } from "react";

import { DocumentShell } from "@/components/layout/document-shell";
/*{% echo imports %}*/

export const instant = false;
export const generateStaticParams = () => [{ locale: routing.defaultLocale }];

async function PageShell({
  children,
  locale,
}: {
  children: ReactNode;
  locale: Locale;
}) {
  const navigation: Awaited<ReturnType<typeof getNavigation>> & {
    homeHref?: string;
  } = await getNavigation(locale);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: getPathname returns a string; the localized home path is this layout's own route.
  const homeHref = getPathname({
    href: navigation.homeHref ?? "/",
    locale,
  }) as Route;
  const localize = (href: string) => {
    const [, firstSegment] = href.split(/[/?#]/u);
    return href.startsWith("/") &&
      !href.startsWith("//") &&
      !hasLocale(routing.locales, firstSegment)
      ? getPathname({ href, locale })
      : href;
  };
  const localizeItems = (items: NavigationItem[]) =>
    items.map((item) => ({
      ...item,
      children: item.children?.map((child) => ({
        ...child,
        href: localize(child.href),
      })),
      href: item.href ? localize(item.href) : undefined,
    }));
  const navigationItems = localizeItems(navigation.navigationItems);
  /*{% if enabled.search %}*/
  const headerSearch = (
    <Suspense fallback={null}>{/*{{ slots.search }}*/}</Suspense>
  );
  /*{% endif %}*/
  return (
    <CmsPageLayout
      locale={locale}
      footer={
        <SiteFooter
          brandName={navigation.brandName}
          description={navigation.footerDescription}
          homeHref={homeHref}
          items={localizeItems(navigation.footerItems)}
        />
      }
      header={
        <SiteHeader
          brandName={navigation.brandName}
          homeHref={homeHref}
          MainNavigation={<Navigation navigationItems={navigationItems} />}
          RegionSelectorSlot={
            <Suspense
              fallback={
                <div className="h-8 w-16 animate-pulse rounded bg-accent-foreground/15" />
              }
            >
              {/*{% if enabled.regionSelector %}*/}
              {/*{{ slots.regionSelector }}*/}
              {/*{% else %}*/}
              <LocaleSelector />
              {/*{% endif %}*/}
            </Suspense>
          }
          MobileMenuSlot={
            <MobileMenu
              navigationItems={navigationItems}
              {...{
                /*{% if enabled.mobileSearch %}*/
                Search: (
                  <Suspense fallback={null}>
                    {/*{{ slots.mobileSearch }}*/}
                  </Suspense>
                ),
                /*{% endif %}*/
              }}
            />
          }
          {...{
            /*{% if enabled.account %}*/
            AccountSlot: (
              <Suspense
                fallback={
                  <Skeleton
                    aria-hidden="true"
                    className="size-8 rounded-full"
                  />
                }
              >
                {/*{{ slots.account }}*/}
              </Suspense>
            ),
            /*{% endif %}*/
            /*{% if enabled.businessUnit %}*/
            BusinessUnitSwitcher: (
              <Suspense
                fallback={
                  <Skeleton
                    aria-hidden="true"
                    className="h-8 w-40 max-w-[35vw]"
                  />
                }
              >
                {/*{{ slots.businessUnit }}*/}
              </Suspense>
            ),
            /*{% endif %}*/
            /*{% if enabled.cart %}*/
            CartSlot: {/*{{ slots.cart }}*/},
            /*{% endif %}*/
            /*{% if enabled.search %}*/
            Search: headerSearch,
            /*{% endif %}*/
          }}
        />
      }
    >
      {/*{% if enabled.impersonation %}*/}
      <Suspense fallback={null}>{/*{{ slots.impersonation }}*/}</Suspense>
      {/*{% endif %}*/}
      {children}
    </CmsPageLayout>
  );
}

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const locale = await rootLocale();
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return (
    <DocumentShell lang={locale}>
      <NextIntlClientProvider locale={locale}>
        {/*{{ slots.commerce.open }}*/}
        <Suspense fallback={<div aria-busy="true" className="min-h-screen" />}>
          <PageShell locale={locale}>
            <Suspense fallback={<div aria-busy="true" className="min-h-64" />}>
              {children}
            </Suspense>
          </PageShell>
        </Suspense>
        <Suspense fallback={null}>
          <CmsLayoutIntegration />
        </Suspense>
        {/*{{ slots.commerce.close }}*/}
      </NextIntlClientProvider>
    </DocumentShell>
  );
}
