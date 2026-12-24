/* oxlint-disable no-await-in-loop -- Seed writes and translations apply in a stable order. */
import path from "node:path";

import type { Locale } from "@repo/i18n";
import { locales } from "@repo/i18n/config";

import { getCms } from "../client";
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
  return {
    root: {
      children: nodes.map(
        (node): NonNullable<Page["body"]>["root"]["children"][number] => {
          const block: Extract<
            NonNullable<Page["body"]>["root"]["children"][number],
            { type: "paragraph" }
          > = {
            children: [
              {
                detail: 0,
                format: 0,
                mode: "normal",
                style: "",
                text: node.text,
                type: "text",
                // oxlint-disable-next-line typescript/no-deprecated -- Generated Lexical types still require version even though v4 ignores it.
                version: 1,
              },
            ],
            direction: "ltr",
            format: "",
            indent: 0,
            textFormat: 0,
            textStyle: "",
            type: "paragraph",
            // oxlint-disable-next-line typescript/no-deprecated -- Generated Lexical types still require version even though v4 ignores it.
            version: 1,
          };
          return node.type === "heading"
            ? { ...block, type: "heading", tag: "h2" }
            : block;
        }
      ),
      direction: "ltr",
      format: "",
      indent: 0,
      type: "root",
      // oxlint-disable-next-line typescript/no-deprecated -- Generated Lexical types still require version even though v4 ignores it.
      version: 1,
    },
  };
}
async function media(filename: string, alt: string) {
  const image = await cms.create({
    collection: "media",
    data: { alt },
    filePath: path.join(mediaDirectory, filename),
    overrideAccess: true,
  });
  return image.id;
}
async function page(
  data: SeedPage,
  translations: Partial<Record<Locale, Partial<SeedPage>>> = {}
) {
  const document = await cms.create({
    collection: "pages",
    data: { ...data, _status: "published" },
    locale: "en-US",
    overrideAccess: true,
  });
  for (const locale of locales.filter((value) => value !== "en-US")) {
    await cms.update({
      collection: "pages",
      data: { ...data, ...translations[locale], _status: "published" },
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
      french ? { "fr-FR": { ...french, body: lexicalBody(french.body) } } : {}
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
          ? "Next Hydra combines a swappable CMS, commerce provider, and production-ready Next.js application behind stable package contracts."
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
        ? "Field-ready guidance from the Next Hydra editorial team."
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
          linkLabel: "Explore Next Hydra",
          linkUrl: "https://next-hydra.dev",
          message: "This is a Next Hydra template demo.",
        }
      : {
          enabled: true,
          linkLabel: "Explore resources",
          linkUrl: "/resources",
          message: "Equipment guidance for your next project",
        },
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
  await cms.create({
    collection: "site-settings",
    data: site,
    locale: "en-US",
    overrideAccess: true,
    publishAllLocales: true,
  });
  console.log(
    demo
      ? "Demo starter articles, images and site announcement created."
      : "Editorial starter content created."
  );
} catch (error) {
  console.error("Editorial seeding failed", error);
  process.exitCode = 1;
} finally {
  await cms.destroy();
  process.exit(process.exitCode ?? 0);
}
