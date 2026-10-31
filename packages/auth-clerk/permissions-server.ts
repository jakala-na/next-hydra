import "server-only";
import { auth } from "@clerk/nextjs/server";
import { Layer } from "effect";

import {
  clerkPermissionSessionLayerWith,
  permissionAdapterLayer,
} from "./permissions";

export const clerkPermissionSessionLayer = clerkPermissionSessionLayerWith({
  readSession: async () => await auth(),
});

export const storefrontPermissionAdapterLayer = permissionAdapterLayer({
  source: "metadata",
}).pipe(Layer.provide(clerkPermissionSessionLayer));
