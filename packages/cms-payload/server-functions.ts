import { handleServerFunctions } from "@payloadcms/next/layouts";
import type { ServerFunctionClient } from "payload";

import config from "./config";
import { importMap } from "./import-map";
import { deliverInvalidations } from "./lib/invalidate";

export const serverFunction: ServerFunctionClient = async (args) => {
  "use server";
  const result = await handleServerFunctions({ ...args, config, importMap });
  await deliverInvalidations();
  return result;
};
