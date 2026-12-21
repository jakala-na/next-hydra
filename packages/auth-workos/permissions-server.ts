import "server-only";
import { getTokenClaims, withAuth } from "@workos-inc/authkit-nextjs";
import { Layer } from "effect";

import {
  permissionAdapterLayer,
  roleAssignmentsLayer,
  workosPermissionSessionLayerWith,
} from "./permissions";

/** AuthKit's verified request session is the only source of the decoded token. */
export const workosPermissionSessionLayer = workosPermissionSessionLayerWith({
  readClaims: async (accessToken) => await getTokenClaims(accessToken),
  readSession: async () => await withAuth(),
});

export const storefrontPermissionAdapterLayer = permissionAdapterLayer({
  source: "metadata",
}).pipe(Layer.provide(workosPermissionSessionLayer));

export const storefrontRoleAssignmentsLayer = roleAssignmentsLayer.pipe(
  Layer.provide(workosPermissionSessionLayer)
);
