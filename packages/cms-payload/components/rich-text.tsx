import { RichText } from "@payloadcms/richtext-lexical/react";
import type { JSXConvertersFunction } from "@payloadcms/richtext-lexical/react";
import type { Locale } from "@repo/i18n";
import { z } from "zod";

import { scopedMediaUrl } from "../lib/media";
import { contentPath, localizeLink } from "../lib/paths";
import type { ContentScope } from "../lib/scope";
import { getContentScope, scopedLink } from "../lib/scope";
import type { Page } from "../payload-types";

const documentLink = z.object({
  relationTo: z.enum(["pages", "media"]),
  value: z.object({ slug: z.string().optional(), url: z.string().optional() }),
});
const upload = z.object({
  alt: z.string().nullish(),
  filename: z.string(),
  height: z.number().nullish(),
  mimeType: z.string(),
  url: z.string(),
  width: z.number().nullish(),
});

function convertersFor(
  locale: Locale,
  scope: ContentScope
): JSXConvertersFunction {
  return ({ defaultConverters }) => ({
    ...defaultConverters,
    link: ({ node, nodesToJSX }) => {
      let href = scopedLink(localizeLink(node.fields.url ?? "", locale), scope);
      if (node.fields.linkType === "internal") {
        const document = documentLink.safeParse(node.fields.doc);
        href = "#";
        if (document.success) {
          const { relationTo, value } = document.data;
          if (relationTo === "pages" && value.slug) {
            href = scopedLink(contentPath(value.slug, locale), scope);
          } else if (relationTo === "media" && value.url) {
            href = scopedMediaUrl(value.url, scope.pathPrefix);
          }
        }
      }
      return (
        <a
          href={href}
          rel={node.fields.newTab ? "noopener noreferrer" : undefined}
          target={node.fields.newTab ? "_blank" : undefined}
        >
          {nodesToJSX({ nodes: node.children })}
        </a>
      );
    },
    upload: ({ node }) => {
      const result = upload.safeParse(node.value);
      if (!result.success) {
        return null;
      }
      const media = result.data;
      const url = scopedMediaUrl(media.url, scope.pathPrefix);
      return media.mimeType.startsWith("image/") ? (
        // oxlint-disable-next-line nextjs/no-img-element -- Tenant media must retain the browser's host and editorial cookie; Lexical renders native images.
        <img
          alt={media.alt ?? ""}
          height={media.height ?? undefined}
          src={url}
          width={media.width ?? undefined}
        />
      ) : (
        <a href={url}>{media.filename}</a>
      );
    },
  });
}

export async function ContentRichText({
  data,
  locale,
}: {
  data: NonNullable<Page["body"]>;
  locale: Locale;
}) {
  const scope = await getContentScope();
  return <RichText converters={convertersFor(locale, scope)} data={data} />;
}
