import { RichText } from "@payloadcms/richtext-lexical/react";
import type { JSXConvertersFunction } from "@payloadcms/richtext-lexical/react";
import { CmsImage } from "@repo/design-system/components/cms/image";
import type { Locale } from "@repo/i18n";
import { z } from "zod";

import { imageProps, scopedMediaUrl } from "../lib/media";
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
  url: z.string().min(1),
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
        href = "";
        if (document.success) {
          const { relationTo, value } = document.data;
          if (relationTo === "pages" && value.slug) {
            href = scopedLink(contentPath(value.slug, locale), scope);
          } else if (relationTo === "media" && value.url) {
            href = scopedMediaUrl(value.url, scope);
          }
        }
      }
      if (!href) {
        return <>{nodesToJSX({ nodes: node.children })}</>;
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
      if (!media.mimeType.startsWith("image/")) {
        return <a href={scopedMediaUrl(media.url, scope)}>{media.filename}</a>;
      }
      const image = imageProps({ ...media, alt: media.alt ?? "" }, scope);
      return image ? (
        <CmsImage
          image={image}
          fallbackClassName="aspect-video"
          sizes="(min-width: 48rem) 45rem, calc(100vw - 2rem)"
        />
      ) : null;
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
