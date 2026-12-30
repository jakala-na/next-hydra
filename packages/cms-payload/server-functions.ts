import { handleServerFunctions } from "@payloadcms/next/layouts";
import type { ServerFunctionClient } from "payload";

import config from "./config";
import { importMap } from "./import-map";
import { withSearchDelivery } from "./lib/search-delivery";

export const serverFunction: ServerFunctionClient = async (args) => {
  "use server";
  return await withSearchDelivery(
    async () => await handleServerFunctions({ ...args, config, importMap })
  );
};
