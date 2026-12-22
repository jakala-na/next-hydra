import { callToAction } from "../components/call-to-action";
import { CallToActionFields } from "../components/call-to-action-fragment";
import { graphql } from "../graphql";
import type { ResultOf } from "../graphql";
import { menu } from "./fields";

export const layoutQuery = graphql(
  `
    query Layout($locale: String!, $preview: Boolean!) {
      navigationCollection(preview: $preview, locale: $locale, limit: 1) {
        items {
          brandName
          footerDescription
          menu
          footer
        }
      }
      announcementCollection(
        preview: $preview
        locale: $locale
        where: { enabled: true }
        limit: 1
      ) {
        items {
          message
          action {
            ...CallToActionFields
          }
        }
      }
    }
  `,
  [CallToActionFields]
);

export function navigationProps(data: ResultOf<typeof layoutQuery>) {
  const navigation = data.navigationCollection?.items[0];
  const announcement = data.announcementCollection?.items[0];
  const message = announcement?.message?.trim();
  const action = callToAction(announcement?.action);
  return {
    announcement: message && action ? { link: action, message } : undefined,
    brandName: navigation?.brandName ?? undefined,
    footerDescription: navigation?.footerDescription ?? undefined,
    footerItems: menu.safeParse(navigation?.footer).data?.items ?? [],
    navigationItems: menu.safeParse(navigation?.menu).data?.items ?? [],
  };
}
