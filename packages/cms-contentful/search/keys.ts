import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const maxRecordBytes = z.coerce
  .number()
  .int()
  .min(1)
  .max(100_000)
  .default(10_000);

export const searchKeys = () =>
  createEnv({
    runtimeEnv: {
      ALGOLIA_APPLICATION_ID: process.env.ALGOLIA_APPLICATION_ID,
      ALGOLIA_CONTENT_INDEX_NAME: process.env.ALGOLIA_CONTENT_INDEX_NAME,
      ALGOLIA_CONTENT_WRITE_API_KEY: process.env.ALGOLIA_CONTENT_WRITE_API_KEY,
      ALGOLIA_MAX_RECORD_BYTES: process.env.ALGOLIA_MAX_RECORD_BYTES,
      CMS_HOMEPAGE_SLUG: process.env.CMS_HOMEPAGE_SLUG,
    },
    server: {
      ALGOLIA_APPLICATION_ID: z.string().min(1),
      ALGOLIA_CONTENT_INDEX_NAME: z.string().min(1),
      ALGOLIA_CONTENT_WRITE_API_KEY: z.string().min(1),
      ALGOLIA_MAX_RECORD_BYTES: maxRecordBytes,
      CMS_HOMEPAGE_SLUG: z.string().min(1).default("/"),
    },
  });
