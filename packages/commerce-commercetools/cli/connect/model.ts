import { Context, Effect, Schema } from "effect";
import type { Redacted } from "effect";

export class ConnectDeploymentError extends Schema.TaggedError<ConnectDeploymentError>()(
  "ConnectDeploymentError",
  { message: Schema.String, operation: Schema.String }
) {}

export const connectFailure = (operation: string, message: string) =>
  new ConnectDeploymentError({ message, operation });

export const ConnectKey = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9_-]{2,256}$/u)
);
export const Configuration = Schema.Struct({
  applicationName: Schema.String,
  standardConfiguration: Schema.Array(
    Schema.Struct({ key: Schema.String, value: Schema.String })
  ),
});
export const Deployment = Schema.Struct({
  applications: Schema.Array(Configuration).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  connector: Schema.Struct({ key: Schema.NonEmptyString, version: Schema.Int }),
  deployedRegion: Schema.NonEmptyString,
  id: Schema.NonEmptyString,
  key: ConnectKey,
  status: Schema.Literals([
    "Draft",
    "Queued",
    "Deploying",
    "Deployed",
    "Failed",
    "Undeploying",
    "UndeployFailed",
  ]),
  type: Schema.Literals(["sandbox", "production", "preview"]),
  version: Schema.Int,
});
export type Deployment = typeof Deployment.Type;

export interface ProxyCredentials {
  readonly projectKey: string;
  readonly region: string;
  readonly deploymentKey: string;
  readonly connectorKey: string;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted;
  readonly webhookSecret: Redacted.Redacted;
}
export interface ProxyConfiguration {
  readonly applicationName: string;
  readonly standardConfiguration: readonly {
    readonly key: string;
    readonly value: string;
  }[];
  readonly securedConfiguration: readonly {
    readonly key: string;
    readonly value: string;
  }[];
}
export interface DeploymentInput {
  readonly key: string;
  readonly connector: { readonly key: string; readonly version: number };
  readonly type: "sandbox" | "production";
  readonly region: string;
  readonly configurations: readonly ProxyConfiguration[];
}
export interface ConnectAdministrationValue {
  readonly getDeployment: (
    key: string
  ) => Effect.Effect<Deployment | null, ConnectDeploymentError>;
  readonly createDeployment: (
    input: DeploymentInput
  ) => Effect.Effect<Deployment, ConnectDeploymentError>;
  readonly redeploy: (
    deployment: Deployment,
    configurations: readonly ProxyConfiguration[]
  ) => Effect.Effect<Deployment, ConnectDeploymentError>;
  readonly findProxyClients: (
    name: string
  ) => Effect.Effect<readonly string[], ConnectDeploymentError>;
  readonly createProxyClient: (
    name: string
  ) => Effect.Effect<
    { readonly id: string; readonly secret: Redacted.Redacted },
    ConnectDeploymentError
  >;
  readonly deleteProxyClient: (
    id: string
  ) => Effect.Effect<void, ConnectDeploymentError>;
  readonly verifySubscription: (
    credentials: ProxyCredentials,
    suffix: string,
    subscription: Subscription
  ) => Effect.Effect<void, ConnectDeploymentError>;
}
export const Subscription = Schema.Struct({
  changes: Schema.Array(Schema.Struct({ resourceTypeId: Schema.String })),
  messages: Schema.Array(
    Schema.Struct({
      resourceTypeId: Schema.String,
      types: Schema.Array(Schema.String),
    })
  ),
});
export type Subscription = typeof Subscription.Type;

export class ConnectAdministration extends Context.Service<
  ConnectAdministration,
  ConnectAdministrationValue
>()("@repo/commerce-commercetools/ConnectAdministration") {}
