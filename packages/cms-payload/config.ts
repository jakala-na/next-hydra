import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { resendAdapter } from "@payloadcms/email-resend";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { s3Storage } from "@payloadcms/storage-s3";
import { vercelBlobStorage } from "@payloadcms/storage-vercel-blob";
import { sharpTransformer } from "@payloadcms/transformer-sharp";
import { defaultLocale, locales } from "@repo/i18n/config";
import { buildConfig } from "payload";
import type {
  Access,
  CollectionBeforeChangeHook,
  CollectionConfig,
  GeneratePreviewURL,
} from "payload";
import { payloadCache } from "payload-cache";
import sharp from "sharp";
import { z } from "zod";

import { pageBlocks } from "./blocks";
import { configPlugins } from "./extensions";
import { keys } from "./keys";
import { pagePath } from "./lib/paths";
import { publicFileUrl } from "./lib/storage";
import type { User } from "./payload-types";

// Keep Payload's GeneratedTypes augmentation visible to config-only consumers,
// including the independently typechecked CLI and optional Brands package.
export type { Config as PayloadSchema } from "./payload-types";

// oxlint-disable-next-line unicorn/prefer-import-meta-properties -- Turbopack does not preserve import.meta.dirname in the server bundle.
const directory = path.dirname(fileURLToPath(import.meta.url));
const env = keys();
const editor = ({ req }: Parameters<Access>[0]) => Boolean(req.user);
const administrator: Access = ({ req }) => req.user?.role === "admin";
const published: Access = ({ req }) =>
  req.user ? true : { _status: { equals: "published" } };

// Payload creates the first account with access overridden inside its registration
// transaction. Keep the ordinary editor default for every later account.
const bootstrapAdministrator: CollectionBeforeChangeHook<User> = async ({
  data,
  operation,
  overrideAccess,
  req,
}) => {
  if (
    operation !== "create" ||
    !overrideAccess ||
    req.user ||
    data.role === "admin"
  ) {
    return data;
  }
  const { totalDocs } = await req.payload.count({
    collection: "users",
    overrideAccess: true,
    req,
  });
  return totalDocs === 0 ? { ...data, role: "admin" } : data;
};

const previewDocument = z.object({
  id: z.union([z.number(), z.string()]),
  slug: z.string(),
});
function previewURL(doc: Parameters<GeneratePreviewURL>[0], locale: string) {
  const result = previewDocument.safeParse(doc);
  if (!result.success) {
    return null;
  }
  const url = new URL("/api/draft", env.PAYLOAD_PUBLIC_URL);
  url.searchParams.set("id", String(result.data.id));
  url.searchParams.set("locale", locale);
  return url.toString();
}

const sourceKey = {
  name: "sourceKey",
  type: "text",
  unique: true,
  admin: { hidden: true },
  access: { create: () => false, update: () => false, read: () => false },
} as const;

const Pages: CollectionConfig = {
  access: {
    create: editor,
    delete: editor,
    read: published,
    readVersions: editor,
    update: editor,
  },
  admin: {
    defaultColumns: ["title", "kind", "slug", "_status", "publishedAt"],
    description:
      "Create landing pages or articles. Article collections include only published articles on the public site.",
    livePreview: { url: ({ data, locale }) => previewURL(data, locale.code) },
    preview: (doc, { locale }) => previewURL(doc, locale),
    useAsTitle: "title",
  },
  fields: [
    sourceKey,
    { localized: true, name: "title", required: true, type: "text" },
    {
      index: true,
      name: "slug",
      required: true,
      type: "text",
      unique: true,
      validate: (value: string | null | undefined) => {
        try {
          pagePath(String(value));
          return true;
        } catch {
          return "Use a lowercase relative path, for example articles/maintenance";
        }
      },
    },
    {
      defaultValue: "landing",
      name: "kind",
      options: ["landing", "article"],
      required: true,
      type: "select",
    },
    { localized: true, name: "summary", type: "textarea" },
    {
      admin: {
        condition: (_data, siblingData) => siblingData.kind === "article",
      },
      localized: true,
      name: "body",
      type: "richText",
    },
    { name: "image", relationTo: "media", type: "upload" },
    {
      name: "publishedAt",
      type: "date",
      admin: {
        components: {
          Field: "./components/publication-date#PublicationDateField",
          Cell: "./components/publication-date#PublicationDateCell",
        },
      },
    },
    {
      fields: [
        { localized: true, name: "title", type: "text" },
        { localized: true, name: "description", type: "textarea" },
      ],
      name: "seo",
      type: "group",
    },
    {
      admin: {
        condition: (_data, siblingData) => siblingData.kind !== "article",
      },
      blocks: pageBlocks,
      localized: true,
      name: "blocks",
      type: "blocks",
    },
  ],
  slug: "pages",
  versions: {
    drafts: { autosave: { interval: 1000 }, validate: true },
    maxPerDoc: 20,
  },
  authorship: false,
};

const SiteSettings: CollectionConfig = {
  access: {
    create: administrator,
    delete: administrator,
    read: published,
    readVersions: editor,
    update: editor,
  },
  admin: { useAsTitle: "name" },
  fields: [
    {
      defaultValue: "site",
      name: "name",
      required: true,
      type: "text",
      unique: true,
    },
    { name: "brandName", localized: true, required: true, type: "text" },
    { name: "footerDescription", localized: true, type: "textarea" },
    {
      name: "footerItems",
      localized: true,
      type: "array",
      fields: [
        { name: "title", required: true, type: "text" },
        { name: "href", required: true, type: "text" },
        {
          name: "children",
          type: "array",
          fields: [
            { name: "title", required: true, type: "text" },
            { name: "href", required: true, type: "text" },
          ],
        },
      ],
    },
    {
      fields: [
        { name: "title", required: true, type: "text" },
        { name: "href", required: true, type: "text" },
        {
          fields: [
            { name: "title", type: "text", required: true },
            { name: "href", type: "text", required: true },
            { name: "description", type: "text" },
          ],
          name: "children",
          type: "array",
        },
      ],
      localized: true,
      name: "navigation",
      type: "array",
    },
    {
      fields: [
        {
          localized: true,
          defaultValue: false,
          name: "enabled",
          type: "checkbox",
        },
        { localized: true, name: "message", type: "text" },
        { localized: true, name: "linkLabel", type: "text" },
        { localized: true, name: "linkUrl", type: "text" },
      ],
      name: "announcement",
      type: "group",
    },
  ],
  slug: "site-settings",
  versions: { drafts: true, maxPerDoc: 20 },
  authorship: false,
};

const publicMediaURL =
  env.PAYLOAD_STORAGE === "s3" ? env.S3_PUBLIC_URL : undefined;

// Insert the same cloud fields in every environment to keep SQL migrations stable.
const storage = [
  vercelBlobStorage({
    addRandomSuffix: false,
    clientUploads: true,
    collections: { media: true },
    enabled: env.PAYLOAD_STORAGE === "vercel-blob",
    token: env.BLOB_READ_WRITE_TOKEN,
  }),
  s3Storage({
    bucket: env.S3_BUCKET ?? "unused",
    clientUploads: true,
    collections: {
      media: publicMediaURL
        ? {
            disablePayloadAccessControl: true,
            generateFileURL: ({ filename, prefix }) =>
              publicFileUrl(publicMediaURL, filename, prefix),
          }
        : true,
    },
    config: {
      credentials:
        env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
          ? {
              accessKeyId: env.S3_ACCESS_KEY_ID,
              secretAccessKey: env.S3_SECRET_ACCESS_KEY,
            }
          : undefined,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
      region: env.S3_REGION,
    },
    enabled: env.PAYLOAD_STORAGE === "s3",
  }),
];
if (env.PAYLOAD_STORAGE === "vercel-blob" && !env.BLOB_READ_WRITE_TOKEN) {
  throw new Error("Vercel Blob storage requires BLOB_READ_WRITE_TOKEN");
}
if (env.PAYLOAD_STORAGE === "s3" && (!env.S3_BUCKET || !env.S3_REGION)) {
  throw new Error("S3 storage requires S3_BUCKET and S3_REGION");
}
if (
  env.PAYLOAD_STORAGE === "s3" &&
  Boolean(env.S3_ACCESS_KEY_ID) !== Boolean(env.S3_SECRET_ACCESS_KEY)
) {
  throw new Error(
    "Provide both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY or use the runtime credential chain."
  );
}
if (process.env.VERCEL && env.PAYLOAD_STORAGE === "local") {
  throw new Error("Vercel deployments require Vercel Blob or S3 storage");
}
if (Boolean(env.RESEND_FROM) !== Boolean(env.RESEND_TOKEN)) {
  throw new Error("Payload email requires both RESEND_FROM and RESEND_TOKEN");
}

export default buildConfig({
  admin: {
    dependencies: {
      VercelBlobClientUploadHandler: {
        path: "@payloadcms/storage-vercel-blob/client#VercelBlobClientUploadHandler",
        type: "component",
      },
    },
    importMap: {
      autoGenerate: false,
      baseDir: directory,
      importMapFile: path.join(directory, "base-import-map.ts"),
    },
    user: "users",
  },
  collections: [
    {
      access: {
        admin: editor,
        create: administrator,
        delete: administrator,
        read: editor,
        update: administrator,
      },
      admin: { useAsTitle: "email" },
      auth: true,
      hooks: { beforeChange: [bootstrapAdministrator] },
      fields: [
        {
          name: "role",
          admin: { condition: (_data, _siblings, { user }) => Boolean(user) },
          type: "select",
          required: true,
          defaultValue: "editor",
          options: ["admin", "editor"],
          access: {
            create: ({ req }) => req.user?.role === "admin",
            update: ({ req }) => req.user?.role === "admin",
          },
        },
      ],
      slug: "users",
      versions: false,
      authorship: false,
    },
    {
      access: {
        create: editor,
        delete: editor,
        read: () => true,
        update: editor,
      },
      admin: {
        description:
          "Media is public as soon as you upload it, even on draft pages. Only upload images intended for public use.",
      },
      fields: [
        sourceKey,
        { name: "alt", type: "text", required: true, localized: true },
      ],
      slug: "media",
      versions: false,
      upload: {
        // Direct delivery has no local file fallback. Keep transforms and
        // signed upload verification in the S3 handler.
        handlers: publicMediaURL
          ? [
              (_req, { params }) => {
                if (
                  params.operation !== "transform" &&
                  !("uploadReference" in params)
                ) {
                  return new Response(null, { status: 404 });
                }
              },
            ]
          : undefined,
        mimeTypes: ["image/*"],
        staticDir: path.join(directory, ".cache/media"),
      },
      authorship: false,
    },
    Pages,
    SiteSettings,
  ],
  db: postgresAdapter({
    disableCreateDatabase: true,
    migrationDir: path.join(directory, "migrations"),
    pool: { connectionString: env.DATABASE_URI, max: 5 },
    push: false,
  }),
  editor: lexicalEditor(),
  email:
    env.RESEND_FROM && env.RESEND_TOKEN
      ? resendAdapter({
          apiKey: env.RESEND_TOKEN,
          defaultFromAddress: env.RESEND_FROM,
          defaultFromName: "Editorial team",
        })
      : undefined,
  graphQL: {
    disableIntrospectionInProduction: true,
    disablePlaygroundInProduction: true,
    maxComplexity: 200,
  },
  localization: {
    defaultLocale,
    fallback: true,
    locales: [...locales],
  },
  // Optional recipes supply their own admin maps. The native CLI generates
  // the shared base map, while types and migrations use the full configuration.
  plugins: [
    ...(process.argv.includes("generate:importmap") ? [] : configPlugins),
    payloadCache({
      admin: { access: ({ req }) => req.user?.role === "admin", panel: false },
      trackByDefault: false,
      collections: { pages: true, media: true, "site-settings": true },
      read: { tag: true },
      // The first request after a publish must see the new content.
      profiles: { soft: { expire: 0 } },
    }),
  ],
  storage,
  routes: { admin: "/cms", api: "/api/cms" },
  secret: env.PAYLOAD_SECRET,
  serverURL: env.PAYLOAD_PUBLIC_URL,
  typescript: {
    autoGenerate: false,
    outputFile: path.join(directory, "payload-types.ts"),
    schema: [
      ({ jsonSchema }) => ({
        ...jsonSchema,
        properties: {
          ...jsonSchema.properties,
          locale: { type: "string", tsType: 'import("@repo/i18n").Locale' },
          fallbackLocale: {
            tsType:
              'false | import("@repo/i18n").Locale | import("@repo/i18n").Locale[]',
          },
        },
      }),
    ],
  },
  upload: {
    transformers: [
      sharpTransformer({
        sharp,
        collections: {
          media: {
            variants: [
              {
                name: "card",
                width: 2304,
                height: 1440,
                fit: "cover",
                withoutEnlargement: true,
                formatOptions: { format: "webp", options: { quality: 92 } },
                // A rebuilt crop must also change the optimizer key on local storage.
                generateImageName: ({ extension }) =>
                  `card-${randomUUID()}.${extension}`,
              },
            ],
          },
        },
      }),
    ],
  },
});
