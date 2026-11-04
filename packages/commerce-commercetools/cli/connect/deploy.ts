import { randomBytes } from "node:crypto";

import {
  Config,
  ConfigProvider,
  Console,
  Effect,
  Redacted,
  Schema,
} from "effect";

import { commerceEventSubscription } from "../../webhooks/subscription";
import { BootstrapCommercetoolsConfig } from "../project-provisioning/bootstrap-config";
import { readProxyCredentials, saveProxyCredentials } from "./credentials";
import {
  ConnectAdministration,
  ConnectDeploymentError,
  ConnectKey,
  connectFailure,
} from "./model";
import type { Deployment, ProxyConfiguration } from "./model";

export interface DeployConnectOptions {
  readonly connectorKey: string;
  readonly connectorVersion: number;
  readonly deploymentKey: string;
  readonly endpoint: string;
  readonly type: "sandbox" | "production";
  readonly output: string;
  readonly dryRun: boolean;
  readonly redeploy: boolean;
  readonly timeoutSeconds: number;
}

const validateOptions = (options: DeployConnectOptions) =>
  Effect.gen(function* () {
    yield* Schema.decodeUnknownEffect(ConnectKey)(options.connectorKey);
    yield* Schema.decodeUnknownEffect(ConnectKey)(options.deploymentKey);
    const endpoint = URL.parse(options.endpoint);
    if (
      endpoint?.protocol !== "https:" ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash ||
      endpoint.pathname === "/"
    ) {
      return yield* connectFailure(
        "configuration",
        "--endpoint must be a full HTTPS receiver URL including its path, without credentials, query or fragment."
      );
    }
    if (
      !Number.isInteger(options.connectorVersion) ||
      options.connectorVersion < 1 ||
      !Number.isInteger(options.timeoutSeconds) ||
      options.timeoutSeconds < 1 ||
      options.timeoutSeconds > 3600
    ) {
      return yield* connectFailure(
        "configuration",
        "Connector version must be a positive integer; timeout must be between 1 and 3600 seconds."
      );
    }
    return endpoint.href;
  });

const standardMatches = (
  deployment: Deployment,
  desired: ProxyConfiguration
) => {
  const application = deployment.applications.find(
    ({ applicationName }) => applicationName === "event"
  );
  if (deployment.applications.length !== 1 || application === undefined) {
    return false;
  }
  const current = new Map(
    application.standardConfiguration.map(({ key, value }) => [key, value])
  );
  return desired.standardConfiguration.every(
    ({ key, value }) => current.get(key) === value
  );
};

const assertExistingDeployment = (
  existing: Deployment | null,
  hasCredentials: boolean,
  options: DeployConnectOptions,
  region: string,
  configured: boolean
) =>
  Effect.gen(function* () {
    if (existing === null) {
      return;
    }
    if (!hasCredentials) {
      return yield* connectFailure(
        "ownership",
        "This deployment already exists but its provisioning output file is missing. Restore that file or choose a new deployment key; existing deployments are never adopted by name."
      );
    }
    if (
      existing.connector.key !== options.connectorKey ||
      existing.connector.version !== options.connectorVersion ||
      existing.deployedRegion !== region ||
      existing.type !== options.type
    ) {
      return yield* connectFailure(
        "configuration",
        "The existing deployment has another connector version, type or region. Use a new deployment key; this command does not upgrade the pinned connector implicitly."
      );
    }
    const pending = ["Draft", "Queued", "Deploying"].includes(existing.status);
    if (
      !pending &&
      (!configured ||
        existing.status === "Failed" ||
        existing.status === "UndeployFailed") &&
      !options.redeploy
    ) {
      return yield* connectFailure(
        "configuration",
        "The deployment needs reconfiguration or a retry. Re-run with --redeploy and the same --output file."
      );
    }
    if (existing.status === "Undeploying") {
      return yield* connectFailure(
        "deployment",
        "The deployment is being removed; wait for that operation to finish."
      );
    }
    if (options.redeploy && ["Queued", "Deploying"].includes(existing.status)) {
      return yield* connectFailure(
        "deployment",
        "A deployment is already in progress. Resume without --redeploy or wait for it to finish."
      );
    }
  });

const dryRunAction = (existing: Deployment | null, redeploy: boolean) => {
  if (existing === null) {
    return "would-create";
  }
  return redeploy ? "would-redeploy" : "would-reuse";
};

export const waitForConnectDeployment = Effect.fn("Connect.waitForDeployment")(
  (initial: Deployment, timeoutSeconds: number) =>
    Effect.gen(function* () {
      const api = yield* ConnectAdministration;
      let deployment = initial;
      while (deployment.status !== "Deployed") {
        if (
          ["Failed", "UndeployFailed", "Undeploying"].includes(
            deployment.status
          )
        ) {
          return yield* connectFailure(
            "deployment",
            `Deployment ${initial.key} is ${deployment.status}. Inspect Connect build logs; saved credentials can be reused with --redeploy.`
          );
        }
        yield* Effect.sleep("3 seconds");
        const current = yield* api.getDeployment(initial.key);
        if (current === null || current.id !== initial.id) {
          return yield* connectFailure(
            "deployment",
            "The deployment disappeared or was replaced while waiting. Inspect Connect before retrying."
          );
        }
        deployment = current;
      }
      return deployment;
    }).pipe(
      Effect.timeout(`${timeoutSeconds} seconds`),
      Effect.catchTag("TimeoutError", () =>
        connectFailure(
          "timeout",
          `Timed out waiting for ${initial.key}. Deployment may continue; rerun with the same --output file to resume.`
        )
      )
    )
);

export const deployConnectProxy = Effect.fn("Connect.deployProxy")(
  function* (
    options: DeployConnectOptions,
    environment: ConfigProvider.ConfigProvider
  ) {
    const endpoint = yield* validateOptions(options);
    const config = yield* BootstrapCommercetoolsConfig;
    const api = yield* ConnectAdministration;
    const scope = `manage_connectors_deployments:${config.projectKey}`;
    if (
      !config.scopes.includes(scope) &&
      !config.scopes.includes(`manage_project:${config.projectKey}`)
    ) {
      return yield* connectFailure(
        "permissions",
        `The bootstrap API Client requires ${scope}.`
      );
    }
    const target = {
      connectorKey: options.connectorKey,
      deploymentKey: options.deploymentKey,
      projectKey: config.projectKey,
      region: config.region,
    };
    let credentials = yield* readProxyCredentials(options.output, target);
    const existing = yield* api.getDeployment(options.deploymentKey);
    const subscription = commerceEventSubscription;
    const standardConfiguration = [
      { key: "CTP_REGION", value: config.region },
      { key: "API_ENDPOINT", value: endpoint },
      { key: "SUBSCRIPTION_SUFFIX", value: options.deploymentKey },
      { key: "SUBSCRIPTION_CONFIG", value: JSON.stringify(subscription) },
    ];
    const configured =
      existing !== null &&
      standardMatches(existing, {
        applicationName: "event",
        securedConfiguration: [],
        standardConfiguration,
      });
    yield* assertExistingDeployment(
      existing,
      credentials !== null,
      options,
      config.region,
      configured
    );
    if (
      credentials === null &&
      !config.scopes.includes(`manage_api_clients:${config.projectKey}`)
    ) {
      return yield* connectFailure(
        "permissions",
        `Creating the dedicated proxy client requires manage_api_clients:${config.projectKey}.`
      );
    }
    if (options.dryRun) {
      return {
        action: dryRunAction(existing, options.redeploy),
        deploymentKey: options.deploymentKey,
        endpoint,
        status: existing?.status ?? "NotCreated",
        subscriptionVerified: false,
      };
    }
    const configuredSecret = yield* Config.option(
      Config.schema(
        Schema.RedactedFromValue(Schema.NonEmptyString),
        "COMMERCETOOLS_WEBHOOK_SECRET"
      )
    ).pipe(Effect.provideService(ConfigProvider.ConfigProvider, environment));
    const secret =
      configuredSecret._tag === "Some" ? configuredSecret.value : undefined;
    if (
      credentials !== null &&
      secret !== undefined &&
      Redacted.value(secret) !== Redacted.value(credentials.webhookSecret)
    ) {
      return yield* connectFailure(
        "credentials",
        "COMMERCETOOLS_WEBHOOK_SECRET differs from the saved deployment secret. Reuse the saved value; automatic secret rotation is not supported."
      );
    }
    const webhookSecret =
      credentials?.webhookSecret ??
      secret ??
      Redacted.make(
        yield* Effect.sync(() => randomBytes(32).toString("base64url"))
      );
    if (credentials === null) {
      const name = `Commerce event proxy (${config.projectKey}/${options.deploymentKey})`;
      if ((yield* api.findProxyClients(name)).length > 0) {
        return yield* connectFailure(
          "credentials",
          `A proxy API Client named "${name}" already exists. Restore its provisioning output file or inspect it before retrying; clients are not adopted or rotated by name.`
        );
      }
      const created = yield* api.createProxyClient(name);
      const next = {
        ...target,
        clientId: created.id,
        clientSecret: created.secret,
        webhookSecret,
      };
      yield* saveProxyCredentials(options.output, next).pipe(
        Effect.onError(() =>
          api
            .deleteProxyClient(created.id)
            .pipe(
              Effect.catch(() =>
                Console.warn(
                  `Could not remove newly created proxy API Client ${created.id}; inspect API Clients before retrying.`
                )
              )
            )
        )
      );
      credentials = next;
    }
    const configurations = [
      {
        applicationName: "event",
        securedConfiguration: [
          { key: "CTP_PROJECT_KEY", value: credentials.projectKey },
          { key: "CTP_CLIENT_ID", value: credentials.clientId },
          {
            key: "CTP_CLIENT_SECRET",
            value: Redacted.value(credentials.clientSecret),
          },
          {
            key: "CTP_SCOPE",
            value: `manage_subscriptions:${credentials.projectKey}`,
          },
          {
            key: "WEBHOOK_SECRET",
            value: Redacted.value(credentials.webhookSecret),
          },
        ],
        standardConfiguration,
      },
    ] satisfies readonly [ProxyConfiguration];
    let deployment = existing;
    let action = "reused";
    if (deployment === null) {
      deployment = yield* api.createDeployment({
        configurations,
        connector: {
          key: options.connectorKey,
          version: options.connectorVersion,
        },
        key: options.deploymentKey,
        region: config.region,
        type: options.type,
      });
      action = "created";
    } else if (options.redeploy) {
      deployment = yield* api.redeploy(deployment, configurations);
      action = "redeployed";
    }
    yield* Console.log(
      `Connect deployment ${options.deploymentKey}: ${deployment.status}`
    );
    deployment = yield* waitForConnectDeployment(
      deployment,
      options.timeoutSeconds
    );
    yield* assertExistingDeployment(
      deployment,
      true,
      { ...options, redeploy: false },
      config.region,
      deployment !== null && standardMatches(deployment, configurations[0])
    );
    yield* api.verifySubscription(
      credentials,
      options.deploymentKey,
      subscription
    );
    return {
      action,
      deploymentKey: options.deploymentKey,
      endpoint,
      status: "Deployed",
      subscriptionVerified: true,
    };
  },
  Effect.mapError((error) =>
    Schema.is(ConnectDeploymentError)(error)
      ? error
      : connectFailure(
          "deployment",
          "Connect setup failed. Check bootstrap credentials, private-file permissions and output configuration. Provider secrets are not printed."
        )
  )
);
