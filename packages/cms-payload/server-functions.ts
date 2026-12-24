import { handleServerFunctions } from "@payloadcms/next/layouts";
import type { ServerFunctionClient } from "payload";

import config from "./config";
import { importMap } from "./import-map";
import { withContentDelivery } from "./lib/invalidate";

export const serverFunction: ServerFunctionClient = async (args) => {
  "use server";
  return await withContentDelivery(
    async () => await handleServerFunctions({ ...args, config, importMap })
  );
};
