import { getContentstackEndpoint } from "@contentstack/utils";
import { z } from "zod";

import { regionKeys } from "./keys";

export const contentstackEditorOrigin = z
  .string()
  .url()
  .transform((value) => new URL(value).origin)
  .parse(
    getContentstackEndpoint(regionKeys().CONTENTSTACK_REGION, "application")
  );

export const cmsFrameAncestors: readonly string[] = [contentstackEditorOrigin];
