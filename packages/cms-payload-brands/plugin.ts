import path from "node:path";
import { fileURLToPath } from "node:url";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { multiTenantPlugin } from "@payloadcms/plugin-multi-tenant";
import { keys } from "@repo/cms-payload/keys";
import type {
  CollectionConfig,
  CollectionBeforeValidateHook,
  Plugin,
} from "payload";
import { ValidationError } from "payload";
import { z } from "zod";

import { scopedBrandRead, brandAdministrator, requestBrandId } from "./access";
import { hostName, pathPrefix, relationshipId } from "./routing";
import { brandsCollection } from "./store";

// oxlint-disable-next-line unicorn/prefer-import-meta-properties -- Turbopack does not preserve import.meta.dirname.
const directory = path.dirname(fileURLToPath(import.meta.url));

function richTextReferences(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Lexical JSON is recursively parsed at each node before inspecting document references.
  value: unknown,
  media: Set<number>,
  pages: Set<number>
) {
  const array = z.array(z.unknown()).safeParse(value);
  if (array.success) {
    for (const child of array.data) {
      richTextReferences(child, media, pages);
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
    const target = reference.data.relationTo === "media" ? media : pages;
    target.add(reference.data.value);
  }
  for (const child of Object.values(object.data)) {
    richTextReferences(child, media, pages);
  }
}

const guardRelationships: CollectionBeforeValidateHook = async ({
  data,
  originalDoc,
  req,
}) => {
  const document = z
    .object({ tenant: relationshipId.optional() })
    .safeParse({ ...originalDoc, ...data });
  const tenant = relationshipId.safeParse(
    document.success ? document.data.tenant : undefined
  );
  if (!tenant.success) {
    throw new ValidationError({
      errors: [{ message: "A brand is required", path: "tenant" }],
    });
  }
  const refs = new Set<number>();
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
    .parse({ ...originalDoc, ...data });
  const media = new Set(
    [page.image, ...(page.blocks ?? []).map((block) => block.image)].filter(
      (id): id is number => Boolean(id)
    )
  );
  richTextReferences(page.body, media, refs);
  for (const block of page.blocks ?? []) {
    richTextReferences(block.content, media, refs);
  }
  for (const id of media) {
    // oxlint-disable-next-line no-await-in-loop -- Validate inside the current document transaction.
    const doc = await req.payload.findByID({
      collection: "media",
      depth: 0,
      id,
      overrideAccess: true,
      req,
    });
    if (
      relationshipId.parse(
        z.object({ tenant: relationshipId }).parse(doc).tenant
      ) !== tenant.data
    ) {
      throw new ValidationError({
        errors: [
          { message: "Media must belong to the same brand", path: "image" },
        ],
      });
    }
  }
  for (const block of page.blocks ?? []) {
    for (const id of block.articles ?? []) {
      refs.add(id);
    }
  }
  for (const id of refs) {
    // oxlint-disable-next-line no-await-in-loop -- Validate inside the current document transaction.
    const doc = await req.payload.findByID({
      collection: "pages",
      depth: 0,
      id,
      overrideAccess: true,
      req,
    });
    if (
      z.object({ tenant: relationshipId }).parse(doc).tenant !== tenant.data
    ) {
      throw new ValidationError({
        errors: [
          {
            message: "Featured articles must belong to the same brand",
            path: "blocks",
          },
        ],
      });
    }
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
    migrationDir: path.join(directory, "migrations"),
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
