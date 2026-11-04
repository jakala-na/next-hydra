import { PrivateDotEnvFile } from "@repo/cli-core/private-dotenv";
import {
  Config,
  ConfigProvider,
  Effect,
  FileSystem,
  Path,
  Redacted,
  Schema,
} from "effect";

import { connectFailure } from "./model";
import type { ProxyCredentials } from "./model";

export interface CredentialTarget {
  readonly projectKey: string;
  readonly region: string;
  readonly deploymentKey: string;
  readonly connectorKey: string;
}

export const readProxyCredentials = Effect.fn("Connect.readProxyCredentials")(
  function* (file: string, target: CredentialTarget) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    if (!(yield* fs.exists(file))) {
      yield* fs.access(path.dirname(path.resolve(file)), { writable: true });
      return null;
    }
    const info = yield* fs.stat(file);
    if (info.type !== "File" || info.mode % 0o1000 !== 0o600) {
      return yield* connectFailure(
        "credentials",
        "The provisioning output must be a regular private env file with mode 0600."
      );
    }
    const provider = yield* ConfigProvider.fromDotEnv({ path: file });
    const credentials = yield* Config.all({
      clientId: Config.NonEmptyString("CONNECT_PROXY_CLIENT_ID"),
      clientSecret: Config.schema(
        Schema.RedactedFromValue(Schema.NonEmptyString),
        "CONNECT_PROXY_CLIENT_SECRET"
      ),
      connectorKey: Config.NonEmptyString("CONNECT_PROXY_CONNECTOR_KEY"),
      deploymentKey: Config.NonEmptyString("CONNECT_PROXY_DEPLOYMENT_KEY"),
      projectKey: Config.NonEmptyString("CONNECT_PROXY_PROJECT_KEY"),
      region: Config.NonEmptyString("CONNECT_PROXY_REGION"),
      webhookSecret: Config.schema(
        Schema.RedactedFromValue(Schema.NonEmptyString),
        "COMMERCETOOLS_WEBHOOK_SECRET"
      ),
    }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, provider));
    if (
      credentials.projectKey !== target.projectKey ||
      credentials.region !== target.region ||
      credentials.deploymentKey !== target.deploymentKey ||
      credentials.connectorKey !== target.connectorKey
    ) {
      return yield* connectFailure(
        "credentials",
        "--output belongs to another project, region, connector or deployment. Use its matching target or a new output file."
      );
    }
    return credentials;
  }
);

export const saveProxyCredentials = Effect.fn("Connect.saveProxyCredentials")(
  function* (file: string, credentials: ProxyCredentials) {
    const storage = yield* PrivateDotEnvFile;
    return yield* storage.publish(
      {
        COMMERCETOOLS_WEBHOOK_SECRET: Redacted.value(credentials.webhookSecret),
        CONNECT_PROXY_CLIENT_ID: credentials.clientId,
        CONNECT_PROXY_CLIENT_SECRET: Redacted.value(credentials.clientSecret),
        CONNECT_PROXY_CONNECTOR_KEY: credentials.connectorKey,
        CONNECT_PROXY_DEPLOYMENT_KEY: credentials.deploymentKey,
        CONNECT_PROXY_PROJECT_KEY: credentials.projectKey,
        CONNECT_PROXY_REGION: credentials.region,
      },
      file
    );
  }
);
