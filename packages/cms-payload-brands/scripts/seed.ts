import { readFile } from "node:fs/promises";
/* oxlint-disable no-await-in-loop -- Create starter records in dependency order. */
import path from "node:path";

import { getCms, offlineWriteContext } from "@repo/cms-payload/client";
import { keys } from "@repo/cms-payload/keys";
import { defaultLocale, locales } from "@repo/i18n/config";
import type { CollectionSlug, RequiredDataFromCollectionSlug } from "payload";
import { z } from "zod";

import type { Page, Media, SiteSetting } from "../../cms-payload/payload-types";
import { brandId } from "../routing";
import { brandsCollection, routesCollection } from "../store";

type SeedData = Partial<Page | Media | SiteSetting> & {
  tenant?: number;
  brand?: number;
  host?: string;
  pathPrefix?: string;
};

const cms = await getCms();
async function createDocument(
  collection: CollectionSlug,
  data: SeedData,
  extra: { file?: Parameters<typeof cms.create>[0]["file"] } = {}
) {
  // SAFETY: These constant seed documents use fields registered by brandsPlugin.
  // Payload validates each write; baseline SDK types omit tenant and brand fields.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Opt-in schema fields are validated by Payload.
  const input = data as RequiredDataFromCollectionSlug<CollectionSlug>;
  const document = await cms.create({
    collection,
    context: offlineWriteContext(),
    data: input,
    overrideAccess: true,
    locale: defaultLocale,
    ...extra,
  });
  if (collection === "pages" || collection === "site-settings") {
    for (const locale of locales.filter((value) => value !== defaultLocale)) {
      await cms.update({
        collection,
        context: offlineWriteContext(),
        data,
        id: document.id,
        locale,
        overrideAccess: true,
      });
    }
  }
  return z.object({ id: brandId }).parse(document);
}
try {
  if (!process.env.PAYLOAD_ADMIN_EMAIL || !process.env.PAYLOAD_ADMIN_PASSWORD) {
    throw new Error("Provide the initial editorial credentials");
  }
  const users = await cms.count({ collection: "users", overrideAccess: true });
  if (users.totalDocs) {
    throw new Error("Payload already has users. Provision a fresh database.");
  }
  await cms.create({
    collection: "users",
    data: {
      email: process.env.PAYLOAD_ADMIN_EMAIL,
      password: process.env.PAYLOAD_ADMIN_PASSWORD,
      role: "admin",
    },
    overrideAccess: true,
  });
  const centralHost = new URL(keys().PAYLOAD_PUBLIC_URL).hostname;
  for (const entry of [
    {
      domain: "atlas.localhost",
      image: "article-excavator-selection.jpg",
      message: "Atlas field notes",
      name: "Atlas",
      slug: "atlas",
    },
    {
      domain: "boreal.example.test",
      image: "article-preventive-maintenance.jpg",
      message: "Boreal service journal",
      name: "Boreal",
      slug: "boreal",
    },
  ]) {
    const brand = await createDocument(brandsCollection, {
      name: entry.name,
      slug: entry.slug,
    });
    for (const route of [
      { host: centralHost, pathPrefix: `/${entry.slug}` },
      { host: entry.domain, pathPrefix: "" },
    ]) {
      await createDocument(routesCollection, { ...route, brand: brand.id });
    }
    const imageData = await readFile(
      path.resolve(
        import.meta.dirname,
        "../../cms-payload/starter/media",
        entry.image
      )
    );
    const media = await createDocument(
      "media",
      { alt: `${entry.name} equipment guide`, tenant: brand.id },
      {
        file: {
          data: imageData,
          mimetype: "image/jpeg",
          name: `${entry.slug}-${entry.image}`,
          size: imageData.length,
        },
      }
    );
    const article = await createDocument("pages", {
      _status: "published",
      body: {
        root: {
          children: [
            {
              children: [
                {
                  type: "text",
                  // oxlint-disable-next-line typescript/no-deprecated -- Generated Lexical types still require version even though v4 ignores it.
                  version: 1,
                  detail: 0,
                  mode: "normal",
                  format: 0,
                  style: "",
                  text: `${entry.name} operators inspect equipment before every shift. This guide belongs exclusively to ${entry.name}.`,
                },
              ],
              direction: "ltr",
              format: "",
              indent: 0,
              type: "paragraph",
              textFormat: 0,
              textStyle: "",
              // oxlint-disable-next-line typescript/no-deprecated -- Generated Lexical types still require version even though v4 ignores it.
              version: 1,
            },
          ],
          direction: "ltr",
          format: "",
          indent: 0,
          type: "root",
          // oxlint-disable-next-line typescript/no-deprecated -- Generated Lexical types still require version even though v4 ignores it.
          version: 1,
        },
      },
      image: media.id,
      kind: "article",
      publishedAt: "2026-10-03T00:00:00.000Z",
      slug: "guides/maintenance",
      summary: `${entry.name} guidance, maintained by its own editorial team.`,
      tenant: brand.id,
      title: `${entry.name} maintenance guide`,
    });
    await createDocument("pages", {
      _status: "published",
      blocks: [
        {
          blockType: "hero",
          description: `Equipment expertise from the ${entry.name} team.`,
          links: [{ label: "Explore guides", url: "/resources" }],
          title: entry.message,
        },
        {
          articles: [article.id],
          blockType: "featuredArticles",
          title: `${entry.name} guides`,
        },
      ],
      kind: "landing",
      slug: "home",
      tenant: brand.id,
      title: `${entry.name} editorial home`,
    });
    await createDocument("pages", {
      _status: "published",
      blocks: [
        {
          blockType: "latestArticles",
          limit: 6,
          title: `${entry.name} resources`,
        },
      ],
      kind: "landing",
      slug: "resources",
      tenant: brand.id,
      title: `${entry.name} resources`,
    });
    await createDocument("site-settings", {
      _status: "published",
      announcement: {
        enabled: true,
        linkLabel: "Read our guide",
        linkUrl: "/guides/maintenance",
        message: entry.message,
      },
      brandName: entry.name,
      footerDescription: `${entry.name} equipment expertise.`,
      footerItems: [{ href: "/resources", title: "Resources" }],
      name: "site",
      navigation: [
        { href: "/", title: entry.name },
        { href: "/resources", title: "Resources" },
      ],
      tenant: brand.id,
    });
  }
  cms.logger.info("Brand starter content created.");
} catch (error) {
  cms.logger.error({ err: error }, "Brand seeding failed");
  process.exitCode = 1;
} finally {
  await cms.destroy();
  process.exit(process.exitCode ?? 0);
}
