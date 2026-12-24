import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { generateImportMap } from "payload";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { databaseConnection } from "../keys";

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
  it("rejects incomplete credentials before attempting a cloud upload", async () => {
    vi.stubEnv("S3_ACCESS_KEY_ID", "example");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", undefined);
    await expect(storageConfig("s3")).rejects.toThrow(/both S3/u);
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
