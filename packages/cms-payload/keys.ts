import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

/** Keep the local/explicit pair independent of a Marketplace connection. */
export function databaseConnection(
  env: Record<string, string | undefined>,
  migrate = false
) {
  if (env.DATABASE_URI) {
    return (migrate && env.DATABASE_URI_UNPOOLED) || env.DATABASE_URI;
  }
  return (migrate && env.DATABASE_URL_UNPOOLED) || env.DATABASE_URL;
}

export const keys = () =>
  createEnv({
    client: {},
    emptyStringAsUndefined: true,
    runtimeEnv: {
      BLOB_READ_WRITE_TOKEN: process.env.BLOB_READ_WRITE_TOKEN,
      DATABASE_URI: databaseConnection(process.env),
      PAYLOAD_PUBLIC_URL: process.env.PAYLOAD_PUBLIC_URL,
      PAYLOAD_SECRET: process.env.PAYLOAD_SECRET,
      PAYLOAD_STORAGE: process.env.PAYLOAD_STORAGE,
      S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
      S3_BUCKET: process.env.S3_BUCKET,
      S3_ENDPOINT: process.env.S3_ENDPOINT,
      S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE,
      S3_REGION: process.env.S3_REGION,
      S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
    },
    server: {
      BLOB_READ_WRITE_TOKEN: z.string().optional(),
      DATABASE_URI: z.string().url(),
      PAYLOAD_PUBLIC_URL: z.string().url(),
      PAYLOAD_SECRET: z.string().min(32),
      PAYLOAD_STORAGE: z.enum(["local", "vercel-blob", "s3"]).default("local"),
      S3_ACCESS_KEY_ID: z.string().optional(),
      S3_BUCKET: z.string().optional(),
      S3_ENDPOINT: z.string().url().optional(),
      S3_FORCE_PATH_STYLE: z.enum(["true", "false"]).optional(),
      S3_REGION: z.string().optional(),
      S3_SECRET_ACCESS_KEY: z.string().optional(),
    },
  });
