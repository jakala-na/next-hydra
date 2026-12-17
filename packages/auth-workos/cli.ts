import { makeAuthCommand } from "@repo/auth-contract/cli";
import { makeSessionClaimsCommand } from "@repo/auth-contract/session-claims-cli";
import type { ConfigProvider, Effect } from "effect";

import { createWorkosAuthProvisioningLayer } from "./provisioning";
import { createWorkosSessionClaimsLayer } from "./session-claims-provisioning";

export const createAuthCommand = <E, R>(
  configProvider: Effect.Effect<ConfigProvider.ConfigProvider, E, R>
) =>
  makeAuthCommand(
    createWorkosAuthProvisioningLayer(configProvider),
    makeSessionClaimsCommand(createWorkosSessionClaimsLayer(configProvider))
  );
