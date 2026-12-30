import type { TenantImports } from "@repo/cms-payload/cli/operations";
import { keys } from "@repo/cms-payload/keys";
import type { CollectionSlug, RequiredDataFromCollectionSlug } from "payload";
import { z } from "zod";

import { brandId } from "./routing";
import { brandsCollection, routesCollection } from "./store";

const sites = [
  {
    name: "Atlas",
    slug: "atlas",
    localHost: "atlas.localhost",
    article: "excavator",
    image: "hero",
    en: {
      title: "Atlas field notes",
      announcement: "Atlas | Choosing the right excavator",
    },
    fr: {
      title: "Atlas sur le terrain",
      announcement: "Atlas | Choisir la bonne pelle",
    },
  },
  {
    name: "Boreal",
    slug: "boreal",
    localHost: "boreal.example.test",
    article: "maintenance-guide",
    image: "maintenance-guide",
    en: {
      title: "Boreal service journal",
      announcement: "Boreal | Planning your next inspection",
    },
    fr: {
      title: "Le journal d’entretien de Boreal",
      announcement: "Boreal | Préparer la prochaine inspection",
    },
  },
];

export const brandImports: TenantImports = {
  starters: sites.map(({ slug }) => slug),
  async resolve(cms, slug, install) {
    if (!install) {
      const { docs } = await cms.find({
        collection: brandsCollection,
        where: { slug: { equals: slug } },
        depth: 0,
        overrideAccess: true,
        limit: 1,
      });
      return docs[0] ? brandId.parse(docs[0].id) : null;
    }
    const site = sites.find((item) => item.slug === slug);
    if (!site) {
      throw new Error(`Unknown starter brand "${slug}".`);
    }
    const create = async (
      collection: CollectionSlug,
      data: Record<string, string | number>
    ) => {
      const doc = await cms.create({
        collection,
        // SAFETY: The plugin registers Brands and Brand Routes at composition time.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The shared generated types omit optional collections.
        data: data as RequiredDataFromCollectionSlug<CollectionSlug>,
        overrideAccess: true,
      });
      return z.object({ id: brandId }).parse(doc).id;
    };
    const brand = await create(brandsCollection, { name: site.name, slug });
    const host = new URL(keys().PAYLOAD_PUBLIC_URL).hostname;
    await create(routesCollection, { brand, host, pathPrefix: `/${slug}` });
    if (host === "localhost" || host.endsWith(".localhost")) {
      await create(routesCollection, {
        brand,
        host: site.localHost,
        pathPrefix: "",
      });
    }
    return brand;
  },
  starter(profile, slug) {
    const site = sites.find((item) => item.slug === slug);
    if (!site) {
      return profile;
    }
    const copy = (locale: string) => {
      if (locale.startsWith("fr-")) {
        return site.fr;
      }
      return locale.startsWith("en-") ? site.en : undefined;
    };
    return {
      ...profile,
      navigation: profile.navigation.map((menu) => ({
        ...menu,
        brandName: site.name,
      })),
      announcements: profile.announcements.map((item) => ({
        ...item,
        message: copy(item.locale)?.announcement ?? item.message,
        link: {
          ...item.link,
          entryKey: site.article,
        },
      })),
      entries: profile.entries.map((entry) =>
        entry.type === "page" && entry.key === "home"
          ? {
              ...entry,
              title: copy(entry.locale)?.title ?? entry.title,
              blocks: entry.blocks.map((block) =>
                block.type === "hero"
                  ? {
                      ...block,
                      title: copy(entry.locale)?.title ?? block.title,
                      imageKey: site.image,
                    }
                  : block
              ),
            }
          : entry
      ),
    };
  },
};
