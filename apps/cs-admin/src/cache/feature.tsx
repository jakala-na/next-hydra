import { useMemo } from "react";

import type { AppSDK, AdminFeature } from "../feature";
import { stackClient } from "./gateways";
import { Destinations } from "./screen";

function CacheScreen({ sdk }: { sdk: AppSDK }) {
  const client = useMemo(
    () =>
      stackClient(
        sdk.installationUID,
        async (path, init) => await sdk.api(sdk.endpoints.CMA + path, init)
      ),
    [sdk]
  );
  return <Destinations client={client} />;
}
export const cacheFeature = {
  Screen: CacheScreen,
  id: "cache",
  label: "Cache invalidation",
} satisfies AdminFeature;
