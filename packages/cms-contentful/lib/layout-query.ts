import { callToAction } from "../components/call-to-action";
import { CallToActionFields } from "../components/call-to-action-fragment";
import { graphql } from "../graphql";
import type { ResultOf } from "../graphql";
import { menu } from "./fields";

export const navigationQuery = graphql(`
  query Navigation($locale: String!, $preview: Boolean!) {
    navigationCollection(preview: $preview, locale: $locale, limit: 1) {
      items {
        sys {
          id
        }
        brandName
        footerDescription
        menu
        footer
      }
    }
  }
`);
export const announcementQuery = graphql(
  `
    query Announcement($locale: String!, $preview: Boolean!) {
      announcementCollection(
        preview: $preview
        locale: $locale
        where: { enabled: true }
        limit: 1
      ) {
        items {
          sys {
            id
          }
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

export function navigationProps(data: ResultOf<typeof navigationQuery>) {
  const navigation = data.navigationCollection?.items[0];
  return {
    brandName: navigation?.brandName ?? undefined,
    footerDescription: navigation?.footerDescription ?? undefined,
    footerItems: menu.safeParse(navigation?.footer).data?.items ?? [],
    navigationItems: menu.safeParse(navigation?.menu).data?.items ?? [],
  };
}

export function announcementProps(data: ResultOf<typeof announcementQuery>) {
  const announcement = data.announcementCollection?.items[0];
  const message = announcement?.message?.trim();
  const action = callToAction(announcement?.action);
  return message && action ? { link: action, message } : undefined;
}
