import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const searchKeys = () =>
  createEnv({
    runtimeEnv: {
      ALGOLIA_APPLICATION_ID: process.env.ALGOLIA_APPLICATION_ID,
      ALGOLIA_CONTENT_INDEX_NAME: process.env.ALGOLIA_CONTENT_INDEX_NAME,
      ALGOLIA_CONTENT_WRITE_API_KEY: process.env.ALGOLIA_CONTENT_WRITE_API_KEY,
      CMS_HOMEPAGE_SLUG: process.env.CMS_HOMEPAGE_SLUG,
    },
    server: {
      ALGOLIA_APPLICATION_ID: z.string().min(1),
      ALGOLIA_CONTENT_INDEX_NAME: z.string().min(1),
      ALGOLIA_CONTENT_WRITE_API_KEY: z.string().min(1),
      CMS_HOMEPAGE_SLUG: z.string().min(1).default("/"),
    },
  });
