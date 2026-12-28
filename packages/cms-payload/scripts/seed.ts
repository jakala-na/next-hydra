/* oxlint-disable no-await-in-loop -- Seed writes and translations apply in a stable order. */
import path from "node:path";

import { defaultLocale, locales, messageLocale } from "@repo/i18n/config";

import { lexical } from "../cli/profile";
import { getCms, offlineWriteContext } from "../client";
import type { Page } from "../payload-types";
import articles from "../seed/articles.json";

const cms = await getCms();
const demo = process.argv.includes("--demo");
const mediaDirectory = path.resolve(import.meta.dirname, "../seed/media");

type SeedPage = Pick<Page, "kind" | "slug" | "title"> &
  Partial<Pick<Page, "blocks" | "body" | "image" | "publishedAt" | "summary">>;
function lexicalBody(
  nodes: readonly { type: string; text: string }[]
): NonNullable<Page["body"]> {
  return lexical(
    nodes.map(({ type, text }) => ({
      type: type === "heading" ? "heading" : "paragraph",
      children: [{ text }],
    }))
  );
}
async function media(filename: string, alt: string) {
  const image = await cms.create({
    collection: "media",
    context: offlineWriteContext(),
    data: { alt },
    filePath: path.join(mediaDirectory, filename),
    overrideAccess: true,
  });
  return image.id;
}
async function page(
  data: SeedPage,
  translations: ReadonlyMap<string, Partial<SeedPage>> = new Map()
) {
  const document = await cms.create({
    collection: "pages",
    context: offlineWriteContext(),
    data: { ...data, _status: "published" },
    locale: defaultLocale,
    overrideAccess: true,
  });
  for (const locale of locales.filter((value) => value !== defaultLocale)) {
    await cms.update({
      collection: "pages",
      context: offlineWriteContext(),
      data: {
        ...data,
        ...translations.get(messageLocale(locale)),
        _status: "published",
      },
      id: document.id,
      locale,
      overrideAccess: true,
    });
  }
  return document;
}
try {
  const email = process.env.PAYLOAD_ADMIN_EMAIL;
  const password = process.env.PAYLOAD_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error(
      "Set PAYLOAD_ADMIN_EMAIL and PAYLOAD_ADMIN_PASSWORD before initial seeding"
    );
  }
  await cms.create({
    collection: "users",
    data: { email, password, role: "admin" },
    overrideAccess: true,
  });
  const collection = cms.config.collections.find(
    (candidate) => candidate.slug === "pages"
  );
  const blocksField = collection?.fields.find(
    (field) => "name" in field && field.name === "blocks"
  );
  const commerceEnabled =
    blocksField?.type === "blocks" &&
    blocksField.blocks.some((block) => block.slug === "productCollection");
  const guides: Page[] = [];
  for (const article of articles) {
    const image = await media(article.image.filename, article.image.alt);
    const french =
      "fr-FR" in article.locales ? article.locales["fr-FR"] : undefined;
    const guide = await page(
      {
        ...article.locales["en-US"],
        body: lexicalBody(article.locales["en-US"].body),
        image,
        kind: "article",
        publishedAt: article.publishedAt,
        slug: article.slug,
      },
      french
        ? new Map([["fr-FR", { ...french, body: lexicalBody(french.body) }]])
        : new Map()
    );
    guides.push(guide);
  }
  const heroImage = await media(
    "equipment-hero.webp",
    "Heavy industrial excavator on a construction site"
  );
  await page({
    blocks: [
      {
        blockType: "hero",
        description: demo
          ? "Content, equipment and expertise for the work ahead."
          : "Connect content and commerce while keeping every provider replaceable.",
        image: heroImage,
        links: [
          {
            label: commerceEnabled ? "Explore products" : "Explore resources",
            url: commerceEnabled ? "/products" : "/resources",
          },
        ],
        tagline: demo
          ? "Composable commerce starter"
          : "Equipment and expertise",
        title: demo
          ? "Build enterprise commerce without rebuilding the foundation"
          : "Built for the work ahead",
      },
      {
        articles: guides.map((guide) => guide.id),
        blockType: "featuredArticles",
        description:
          "Practical guidance for selecting, operating, and maintaining heavy equipment.",
        title: "Equipment guides",
      },
    ],
    kind: "landing",
    slug: "home",
    title: "Built for the work ahead",
  });
  const resourceBlocks: Page["blocks"] = [
    {
      articles: guides.map((guide) => guide.id),
      blockType: "featuredArticles",
      description: demo
        ? "Field-ready guidance from our editorial team."
        : "Practical guidance for selecting, operating, and maintaining heavy equipment.",
      title: "Latest equipment guides",
    },
  ];
  await page({
    blocks: resourceBlocks,
    kind: "landing",
    slug: "resources",
    title: "Equipment resources",
  });
  await page({
    blocks: [
      {
        blockType: "latestArticles",
        description:
          "The latest published guidance from our equipment specialists.",
        limit: 6,
        title: "Latest equipment guides",
      },
    ],
    kind: "landing",
    slug: "articles",
    title: "Equipment resources",
  });
  if (commerceEnabled) {
    await page({
      blocks: [
        {
          blockType: "productCollection",
          title: "Equipment for your next project",
        },
      ],
      kind: "landing",
      slug: "equipment",
      title: "Explore equipment",
    });
  }
  const site = {
    _status: "published" as const,
    announcement: demo
      ? {
          enabled: true,
          linkLabel: "Explore resources",
          linkUrl: "/resources",
          message: "This is a template demonstration.",
        }
      : {
          enabled: true,
          linkLabel: "Explore resources",
          linkUrl: "/resources",
          message: "Equipment guidance for your next project",
        },
    brandName: "Equipment & expertise",
    footerDescription: "Practical guidance for the work ahead.",
    footerItems: [
      { href: "/resources", title: "Resources" },
      { href: "/articles", title: "Articles" },
    ],
    name: "site",
    navigation: [
      { href: "/", title: "Home" },
      {
        children: guides.map((guide) => ({
          description: guide.summary ?? "",
          href: `/${guide.slug}`,
          title: guide.title,
        })),
        href: "/resources",
        title: "Resources",
      },
      ...(commerceEnabled ? [{ href: "/equipment", title: "Equipment" }] : []),
    ],
  };
  const settings = await cms.create({
    collection: "site-settings",
    context: offlineWriteContext(),
    data: site,
    locale: defaultLocale,
    overrideAccess: true,
  });
  for (const locale of locales.filter((value) => value !== defaultLocale)) {
    await cms.update({
      collection: "site-settings",
      context: offlineWriteContext(),
      data: site,
      id: settings.id,
      locale,
      overrideAccess: true,
    });
  }
  cms.logger.info(
    demo
      ? "Demo starter articles, images and site announcement created."
      : "Editorial starter content created."
  );
} catch (error) {
  cms.logger.error({ err: error }, "Editorial seeding failed");
  process.exitCode = 1;
} finally {
  await cms.destroy();
  process.exit(process.exitCode ?? 0);
}
