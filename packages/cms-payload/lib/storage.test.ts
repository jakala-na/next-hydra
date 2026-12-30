import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { BasePayload, createPayloadRequest, generateImportMap } from "payload";
import { createFileSource } from "payload/internal";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { databaseConnection, keys } from "../keys";
import { articleCardImage } from "./media";
import { publicFileUrl, storageEnvironment } from "./storage";

async function storageConfig(storage: "local" | "s3" | "vercel-blob") {
  vi.resetModules();
  vi.stubEnv("PAYLOAD_STORAGE", storage);
  const { default: config } = await import("../config");
  return await config;
}

describe("native storage configuration", () => {
  let temporaryDirectory: string | undefined;

  beforeEach(() => {
    vi.stubEnv(
      "DATABASE_URI",
      "postgresql://editor:unused@localhost:5999/editorial"
    );
    vi.stubEnv("PAYLOAD_PUBLIC_URL", "http://localhost:3018");
    vi.stubEnv(
      "PAYLOAD_SECRET",
      "verification-secret-with-at-least-32-characters"
    );
    vi.stubEnv(
      "BLOB_READ_WRITE_TOKEN",
      "vercel_blob_rw_verification_synthetic"
    );
    vi.stubEnv("S3_BUCKET", "verification");
    vi.stubEnv("S3_PUBLIC_URL", undefined);
    vi.stubEnv("S3_REGION", "us-east-1");
    vi.stubEnv("VERCEL", "");
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (temporaryDirectory) {
      await rm(temporaryDirectory, { recursive: true });
      temporaryDirectory = undefined;
    }
  });

  it("resolves the Neon pair without mixing in another database for explicit connections", () => {
    const neon = {
      DATABASE_URL: "postgresql://pool/site",
      DATABASE_URL_UNPOOLED: "postgresql://direct/site",
    };
    expect(databaseConnection(neon)).toBe(neon.DATABASE_URL);
    expect(databaseConnection(neon, true)).toBe(neon.DATABASE_URL_UNPOOLED);
    const local = { ...neon, DATABASE_URI: "postgresql://localhost/test" };
    expect(databaseConnection(local, true)).toBe(local.DATABASE_URI);
  });

  it("uses Marketplace storage defaults unless an S3 endpoint and region are supplied", () => {
    vi.stubEnv("AWS_ENDPOINT_URL_S3", "https://storage.example.org");
    vi.stubEnv("AWS_REGION", "us-east-1");
    vi.stubEnv("S3_ENDPOINT", "");
    vi.stubEnv("S3_REGION", "");
    expect(keys().S3_ENDPOINT).toBe(process.env.AWS_ENDPOINT_URL_S3);
    expect(keys().S3_REGION).toBe(process.env.AWS_REGION);

    vi.stubEnv("S3_ENDPOINT", "https://other.example.org");
    vi.stubEnv("S3_REGION", "eu-west-1");
    expect(keys().S3_ENDPOINT).toBe(process.env.S3_ENDPOINT);
    expect(keys().S3_REGION).toBe(process.env.S3_REGION);
  });

  it("keeps the CLI deployment isolated from local storage overrides", () => {
    const local = {
      S3_ENDPOINT: "http://localhost:9000",
      S3_REGION: "local",
      S3_PUBLIC_URL: "http://localhost:9000/development",
      S3_ACCESS_KEY_ID: "local",
      S3_SECRET_ACCESS_KEY: "local",
    };
    const explicit = {
      PAYLOAD_STORAGE: "s3",
      S3_BUCKET: "production",
      AWS_ENDPOINT_URL_S3: "https://storage.example.org",
      AWS_REGION: "us-east-1",
    };
    for (const [key, value] of Object.entries({
      ...local,
      ...explicit,
      ...storageEnvironment(explicit, local),
    })) {
      vi.stubEnv(key, value);
    }
    const env = keys();
    expect(env.S3_ENDPOINT).toBe(explicit.AWS_ENDPOINT_URL_S3);
    expect(env.S3_REGION).toBe(explicit.AWS_REGION);
    expect(env.S3_ACCESS_KEY_ID).toBeUndefined();
    expect(env.S3_PUBLIC_URL).toBeUndefined();
  });

  it("preserves the brand mount and browser credentials only for local card sources", () => {
    const scope = { pathPrefix: "/atlas", unoptimizedLocalMedia: true };
    const original = {
      id: 8,
      alt: "A pump",
      url: "/api/cms/media/file/pump.jpg?v=1",
      createdAt: "2026-10-03",
      updatedAt: "2026-10-03",
    };
    expect(articleCardImage(original, scope)).toMatchObject({
      url: `/atlas${original.url}`,
      unoptimized: true,
    });
    const card = {
      url: "https://media.example.org/card.webp",
      width: 160,
      height: 100,
    };
    expect(
      articleCardImage({ ...original, variants: { card } }, scope)
    ).toEqual({
      altText: original.alt,
      ...card,
    });
  });

  it("keeps reserved characters inside their object key segments", () => {
    const url = new URL(
      publicFileUrl("https://example.org/bucket", "a b.jpg", "spring#1/abc?2")
    );
    expect(url.pathname.split("/").map(decodeURIComponent)).toEqual([
      "",
      "bucket",
      "spring#1",
      "abc?2",
      "a b.jpg",
    ]);
    expect(url.search).toBe("");
    expect(url.hash).toBe("");
  });

  it("rejects incomplete credentials before attempting a cloud upload", async () => {
    vi.stubEnv("S3_ACCESS_KEY_ID", "example");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", undefined);
    await expect(storageConfig("s3")).rejects.toThrow(/both S3/u);
  });

  it.each([
    "https://user:password@storage.example.org/media",
    "https://storage.example.org/media?token=secret",
    "file:///media",
    "https://*.example.org/media",
    "https://storage.example.org/media/**",
    "https://storage.example.org/media?",
    "https://storage.example.org/media#",
  ])("rejects a bucket root that cannot be published safely", (url) => {
    vi.stubEnv("S3_PUBLIC_URL", url);
    expect(() => keys()).toThrow(/Invalid environment variables/iu);
  });

  it.each(["local", "s3", "vercel-blob"] as const)(
    "initializes the native %s storage configuration without network access",
    async (storage) => {
      const config = await storageConfig(storage);
      expect(
        config.collections.some((collection) => collection.slug === "media")
      ).toBeTruthy();
    }
  );

  it("blocks proxy reads for direct S3 delivery and lets Payload read transform sources", async () => {
    vi.stubEnv("S3_PUBLIC_URL", "https://storage.example.org/verification/");
    const config = await storageConfig("s3");
    const payload = new BasePayload();
    payload.config = config;
    const req = await createPayloadRequest({ payload });
    const media = config.collections.find(({ slug }) => slug === "media");
    const handler = media?.upload && media.upload.handlers?.at(0);
    if (!handler) {
      throw new Error("Expected a media file handler");
    }
    const doc = { id: 15 };
    const params = { collection: "media", filename: "excavator.jpg" };
    const read = await handler(req, {
      doc,
      params: { ...params, operation: "read" },
    });
    expect(read?.status).toBe(404);
    const transform = await handler(req, {
      doc,
      params: { ...params, operation: "transform" },
    });
    const upload = await handler(req, {
      doc,
      params: { ...params, uploadReference: {} },
    });
    expect(transform).toBeUndefined();
    expect(upload).toBeUndefined();
  });

  it("crops a small portrait around its focal point at the original resolution", async () => {
    const config = await storageConfig("local");
    const payload = new BasePayload();
    payload.config = config;
    const req = await createPayloadRequest({ payload });
    const transform = config.upload.transformers?.find(
      (transformer) => transformer.transformVariant
    )?.transformVariant;
    if (!transform) {
      throw new Error("Missing media transformer");
    }

    // The camera stored this portrait sideways. After orientation the red
    // half is at the top and the blue half is at the bottom.
    const pixels = await sharp({
      create: { width: 320, height: 160, channels: 3, background: "red" },
    })
      .composite([
        {
          input: {
            create: {
              width: 160,
              height: 160,
              channels: 3,
              background: "blue",
            },
          },
          gravity: "east",
        },
      ])
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const source = createFileSource({
      file: new File([new Uint8Array(pixels)], "portrait.jpg", {
        type: "image/jpeg",
      }),
    });
    const crop = async (y: number) => {
      const result = await transform({
        collectionSlug: "media",
        doc: { _transforms: { focalPoint: { x: 50, y } } },
        options: undefined,
        originalSource: source,
        req,
        signal: new AbortController().signal,
        source,
        variantName: "card",
      });
      if (result.status !== "complete") {
        throw new Error("Expected a card crop");
      }
      const image = sharp(await result.file.arrayBuffer());
      await expect(image.metadata()).resolves.toMatchObject({
        width: 160,
        height: 100,
      });
      return await image.resize(1, 1).raw().toBuffer();
    };
    const [top, bottom] = await Promise.all([crop(10), crop(90)]);
    expect(top[0]).toBeGreaterThan(230);
    expect(bottom[2]).toBeGreaterThan(230);
  });

  it("can generate the cloud upload providers with local storage enabled", async () => {
    const blob = await storageConfig("vercel-blob");
    const blobProvider = z.object({
      path: z.string().startsWith("@payloadcms/storage-vercel-blob/"),
    });
    const required = (blob.admin.components.providers ?? []).flatMap(
      (provider) => {
        const component = blobProvider.safeParse(provider);
        return component.success ? [component.data.path] : [];
      }
    );
    expect(required.length).toBeGreaterThan(0);

    const local = await storageConfig("local");
    temporaryDirectory = await mkdtemp(
      path.join(tmpdir(), "payload-import-map-")
    );
    const file = path.join(temporaryDirectory, "import-map.ts");
    local.admin.importMap.importMapFile = file;
    await generateImportMap(local, { force: true, log: false });
    const generated = await readFile(file, "utf-8");
    for (const component of required) {
      const entry = `${JSON.stringify(component)}:`;
      expect(generated).toContain(entry);
    }
  });
});
