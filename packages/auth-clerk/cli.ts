import { makeAuthCommand } from "@repo/auth-contract/cli";
import type { ConfigProvider, Effect } from "effect";

import { createClerkOAuthCommand } from "./oauth-cli";
import { createClerkAuthProvisioningLayer } from "./provisioning";

export const createAuthCommand = <E, R>(
  configProvider: Effect.Effect<ConfigProvider.ConfigProvider, E, R>
) =>
  makeAuthCommand(
    createClerkAuthProvisioningLayer(configProvider),
    createClerkOAuthCommand(configProvider)
  );
