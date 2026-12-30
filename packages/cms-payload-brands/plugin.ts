import nodePath from "node:path";
import { fileURLToPath } from "node:url";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { multiTenantPlugin } from "@payloadcms/plugin-multi-tenant";
import { keys } from "@repo/cms-payload/keys";
import { relationshipId } from "@repo/cms-payload/lib/relationships";
import type {
  CollectionConfig,
  CollectionBeforeValidateHook,
  Plugin,
  ValidationFieldError,
} from "payload";
import { ValidationError } from "payload";
import { z } from "zod";

import { scopedBrandRead, brandAdministrator, requestBrandId } from "./access";
import { hostName, pathPrefix } from "./routing";
import { brandsCollection } from "./store";

// oxlint-disable-next-line unicorn/prefer-import-meta-properties -- Turbopack does not preserve import.meta.dirname.
const directory = nodePath.dirname(fileURLToPath(import.meta.url));

interface Reference {
  collection: "media" | "pages";
  id: number;
  path: string;
  label: string;
  requiredKind?: "article";
  position?: number;
}

function richTextReferences(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Lexical JSON is recursively parsed at each node before inspecting document references.
  value: unknown,
  field: Pick<Reference, "path" | "label">,
  refs: Reference[]
) {
  const array = z.array(z.unknown()).safeParse(value);
  if (array.success) {
    for (const child of array.data) {
      richTextReferences(child, field, refs);
    }
    return;
  }
  const object = z.record(z.unknown()).safeParse(value);
  if (!object.success) {
    return;
  }
  const reference = z
    .object({ relationTo: z.enum(["media", "pages"]), value: relationshipId })
    .safeParse(value);
  if (reference.success) {
    refs.push({
      collection: reference.data.relationTo,
      id: reference.data.value,
      ...field,
    });
  }
  for (const child of Object.values(object.data)) {
    richTextReferences(child, field, refs);
  }
}

const guardRelationships: CollectionBeforeValidateHook = async ({
  data,
  originalDoc,
  req,
}) => {
  const document = z.record(z.unknown()).parse({ ...originalDoc, ...data });
  const tenant = relationshipId.safeParse(document.tenant);
  if (!tenant.success) {
    throw new ValidationError({
      errors: [{ message: "A brand is required", path: "tenant" }],
    });
  }
  const refs: Reference[] = [];
  const page = z
    .object({
      blocks: z
        .array(
          z.object({
            image: relationshipId.nullish(),
            articles: z.array(relationshipId).nullish(),
            content: z.unknown(),
          })
        )
        .nullish(),
      body: z.unknown(),
      image: relationshipId.nullish(),
    })
    .parse(document);
  if (page.image !== null && page.image !== undefined) {
    refs.push({
      collection: "media",
      id: page.image,
      label: "Image",
      path: "image",
    });
  }
  richTextReferences(page.body, { path: "body", label: "Body" }, refs);
  for (const [index, block] of (page.blocks ?? []).entries()) {
    const path = `blocks.${index}`;
    const label = `Blocks > Block ${index + 1}`;
    if (block.image !== null && block.image !== undefined) {
      refs.push({
        collection: "media",
        id: block.image,
        path: `${path}.image`,
        label: `${label} > Image`,
      });
    }
    richTextReferences(
      block.content,
      { path: `${path}.content`, label: `${label} > Content` },
      refs
    );
    for (const [position, id] of (block.articles ?? []).entries()) {
      refs.push({
        collection: "pages",
        id,
        path: `${path}.articles`,
        label: `${label} (Featured Articles) > Articles`,
        requiredKind: "article",
        position: position + 1,
      });
    }
  }

  const errors = new Map<string, ValidationFieldError>();
  for (const collection of ["media", "pages"] as const) {
    const targets = refs.filter((ref) => ref.collection === collection);
    if (!targets.length) {
      continue;
    }
    // Check ownership independently of publication and the editor's other brands.
    // oxlint-disable-next-line no-await-in-loop -- Share the current Payload transaction.
    const { docs } = await req.payload.find({
      collection,
      depth: 0,
      overrideAccess: true,
      pagination: false,
      req,
      select: collection === "pages" ? { kind: true } : { id: true },
      where: {
        and: [
          { tenant: { equals: tenant.data } },
          { id: { in: targets.map(({ id }) => id) } },
        ],
      },
    });
    const documents = new Map(docs.map((doc) => [doc.id, doc]));
    for (const { id, label, path, position, requiredKind } of targets) {
      const doc = documents.get(id);
      const valid =
        doc && (!requiredKind || ("kind" in doc && doc.kind === requiredKind));
      if (errors.has(path) || valid) {
        continue;
      }
      errors.set(path, {
        label,
        message:
          position === undefined
            ? "This reference is unavailable for this brand. Remove or replace it."
            : `Article ${position} is unavailable for this brand. Remove or replace it.`,
        path,
      });
    }
  }
  if (errors.size) {
    throw new ValidationError({
      collection: "pages",
      errors: [...errors.values()],
      req,
    });
  }
  return data;
};

const Brands: CollectionConfig = {
  access: {
    create: brandAdministrator,
    delete: () => false,
    read: ({ req }) => {
      const id = requestBrandId(req);
      return id === null ? Boolean(req.user) : { id: { equals: id } };
    },
    update: brandAdministrator,
  },
  admin: { useAsTitle: "name" },
  fields: [
    { name: "name", required: true, type: "text" },
    { name: "slug", required: true, type: "text", unique: true },
  ],
  slug: "brands",
  versions: false,
  authorship: false,
};
const BrandRoutes: CollectionConfig = {
  access: {
    create: brandAdministrator,
    delete: brandAdministrator,
    read: brandAdministrator,
    update: brandAdministrator,
  },
  admin: { useAsTitle: "host" },
  fields: [
    {
      name: "brand",
      type: "relationship",
      relationTo: brandsCollection,
      required: true,
    },
    {
      name: "host",
      type: "text",
      required: true,
      index: true,
      validate: (value: string | null | undefined) =>
        hostName.safeParse(value).success ||
        "Use a lowercase hostname without scheme or port",
    },
    {
      name: "pathPrefix",
      admin: {
        description:
          "For Commerce, use a dedicated domain or subdomain and leave this empty. Directory prefixes are supported for CMS-only sites.",
      },
      type: "text",
      defaultValue: "",
      validate: (value: string | null | undefined) =>
        pathPrefix.safeParse(value).success ||
        "Use an empty prefix or a lowercase public path",
    },
  ],
  hooks: {
    beforeValidate: [
      ({ data }) =>
        data
          ? {
              ...data,
              pathPrefix:
                z.object({ pathPrefix: pathPrefix.nullish() }).parse(data)
                  .pathPrefix ?? "",
            }
          : data,
    ],
  },
  indexes: [{ fields: ["host", "pathPrefix"], unique: true }],
  slug: "brand-routes",
  versions: false,
  authorship: false,
};

export const brandsPlugin: Plugin = (config): ReturnType<Plugin> => {
  const env = keys();
  config.db = postgresAdapter({
    disableCreateDatabase: true,
    migrationDir: nodePath.join(directory, "migrations"),
    pool: { connectionString: env.DATABASE_URI, max: 5 },
    push: false,
  });
  config.collections = [...(config.collections ?? []), Brands, BrandRoutes];
  for (const collection of config.collections) {
    if (collection.slug === "pages" || collection.slug === "site-settings") {
      const fieldName = collection.slug === "pages" ? "slug" : "name";
      for (const field of collection.fields) {
        if ("name" in field && field.name === fieldName && "unique" in field) {
          field.unique = false;
        }
      }
      collection.indexes = [
        ...(collection.indexes ?? []),
        { fields: ["tenant", fieldName], unique: true },
      ];
    }
    if (collection.slug === "pages") {
      const blocks = collection.fields.find(
        (field) => field.type === "blocks" && field.name === "blocks"
      );
      if (blocks?.type === "blocks") {
        const featured = blocks.blocks.find(
          (block) => block.slug === "featuredArticles"
        );
        const articles = featured?.fields.find(
          (field) => field.type === "relationship" && field.name === "articles"
        );
        if (articles?.type === "relationship") {
          articles.admin = {
            ...articles.admin,
            components: {
              ...articles.admin?.components,
              Field:
                "../cms-payload-brands/featured-articles-field#FeaturedArticlesField",
            },
          };
        }
      }
      collection.hooks = {
        ...collection.hooks,
        beforeValidate: [
          ...(collection.hooks?.beforeValidate ?? []),
          guardRelationships,
        ],
      };
    }
  }
  const wrapped = multiTenantPlugin({
    cleanupAfterTenantDelete: false,
    collections: {
      media: {
        accessResultOverride: ({ req, accessKey, accessResult }) =>
          accessKey === "read"
            ? scopedBrandRead(req, accessResult, false)
            : accessResult,
      },
      pages: {
        accessResultOverride: ({ req, accessKey, accessResult }) =>
          accessKey === "read"
            ? scopedBrandRead(req, accessResult, true)
            : accessResult,
      },
      "site-settings": {
        accessResultOverride: ({ req, accessKey, accessResult }) =>
          accessKey === "read"
            ? scopedBrandRead(req, accessResult, true)
            : accessResult,
      },
    },
    tenantsArrayField: {
      arrayFieldAccess: {
        create: brandAdministrator,
        update: brandAdministrator,
      },
      tenantFieldAccess: {
        create: brandAdministrator,
        update: brandAdministrator,
      },
    },
    tenantsSlug: "brands",
    userHasAccessToAllTenants: (user) => user.role === "admin",
  });
  return wrapped(config);
};
