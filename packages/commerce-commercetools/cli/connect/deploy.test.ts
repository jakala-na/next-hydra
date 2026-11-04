import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { privateDotEnvFileLayer } from "@repo/cli-core/private-dotenv";
import {
  ConfigProvider,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Redacted,
  Schema,
} from "effect";
import { TestClock } from "effect/testing";

import { BootstrapCommercetoolsConfig } from "../project-provisioning/bootstrap-config";
import {
  ApiClientId,
  CommercetoolsRegion,
  ProjectKey,
} from "../project-provisioning/model";
import { connectAdministrationLayer, connectHttpClientLayer } from "./client";
import { deployConnectProxy, waitForConnectDeployment } from "./deploy";
import type { DeployConnectOptions } from "./deploy";
import { Subscription } from "./model";
import type { Deployment } from "./model";

const Values = Schema.Array(
  Schema.Struct({ key: Schema.String, value: Schema.String })
);
const Configurations = Schema.Array(
  Schema.Struct({
    applicationName: Schema.String,
    securedConfiguration: Values,
    standardConfiguration: Values,
  })
);
const Draft = Schema.Struct({
  configurations: Configurations,
  connector: Schema.Struct({ key: Schema.String, version: Schema.Int }),
  key: Schema.String,
  region: Schema.String,
  type: Schema.Literals(["sandbox", "production"]),
});
const Redeploy = Schema.Struct({
  actions: Schema.Array(
    Schema.Struct({
      configurationValues: Configurations,
      skipScripts: Schema.Boolean,
      updateConnector: Schema.Boolean,
    })
  ),
});
const bootstrap = BootstrapCommercetoolsConfig.of({
  apiUrl: "https://api.us-central1.gcp.commercetools.com",
  authUrl: "https://auth.us-central1.gcp.commercetools.com",
  clientId: ApiClientId.make("bootstrap-client"),
  clientSecret: Redacted.make("bootstrap-secret"),
  projectKey: ProjectKey.make("test-project"),
  region: CommercetoolsRegion.make("us-central1.gcp"),
  scopes: [
    "manage_connectors_deployments:test-project",
    "manage_api_clients:test-project",
  ],
});

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped();
  const requests: {
    readonly method: string;
    readonly path: string;
    readonly body: string;
  }[] = [];
  let deployment: Deployment | null = null;
  let configurations: typeof Configurations.Type = [];
  let subscriptionMissing = false;
  let loseCreateResponse = false;
  let tokenRequests = 0;
  const fetchApi: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const body = await request.text();
    requests.push({ body, method: request.method, path: url.pathname });
    if (url.pathname === "/oauth/token") {
      tokenRequests += 1;
      return Response.json({ access_token: "test-token", expires_in: 3600 });
    }
    if (url.pathname.endsWith("/api-clients")) {
      return request.method === "GET"
        ? Response.json({ results: [] })
        : Response.json({ id: "proxy-client", secret: "proxy-secret" });
    }
    if (url.pathname.includes("/subscriptions/")) {
      if (subscriptionMissing) {
        return Response.json({}, { status: 404 });
      }
      const encoded =
        configurations[0]?.standardConfiguration.find(
          ({ key }) => key === "SUBSCRIPTION_CONFIG"
        )?.value ?? "{}";
      const decoded = Schema.decodeSync(Schema.fromJsonString(Subscription))(
        encoded
      );
      return Response.json({
        changes: decoded.changes.length > 0 ? decoded.changes : undefined,
        messages: decoded.messages.length > 0 ? decoded.messages : undefined,
      });
    }
    if (request.method === "POST" && url.pathname.endsWith("/deployments")) {
      const draft = Schema.decodeSync(Schema.fromJsonString(Draft))(body);
      const { configurations: nextConfigurations } = draft;
      configurations = nextConfigurations;
      deployment = {
        applications: draft.configurations,
        connector: draft.connector,
        deployedRegion: draft.region,
        id: "deployment-1",
        key: draft.key,
        status: "Deployed",
        type: draft.type,
        version: 1,
      };
      return loseCreateResponse
        ? Response.json({ message: "private-provider-secret" }, { status: 500 })
        : Response.json(deployment);
    }
    if (request.method === "POST" && deployment !== null) {
      const update = Schema.decodeSync(Schema.fromJsonString(Redeploy))(body);
      const [action] = update.actions;
      if (action === undefined) {
        throw new Error("Expected a redeploy action");
      }
      configurations = action.configurationValues;
      deployment = {
        ...deployment,
        applications: configurations,
        status: "Deployed",
        version: deployment.version + 1,
      };
      return Response.json(deployment);
    }
    return deployment === null
      ? Response.json({}, { status: 404 })
      : Response.json(deployment);
  };
  const options: DeployConnectOptions = {
    connectorKey: "event-proxy",
    connectorVersion: 7,
    deploymentKey: "catalog-events",
    dryRun: false,
    endpoint: "https://api.example.com/webhooks/commercetools",
    output: `${directory}/proxy.env`,
    redeploy: false,
    timeoutSeconds: 10,
    type: "sandbox",
  };
  const administration = connectAdministrationLayer.pipe(
    Layer.provide(connectHttpClientLayer(fetchApi)),
    Layer.provideMerge(Layer.succeed(BootstrapCommercetoolsConfig, bootstrap))
  );
  const layer = Layer.mergeAll(administration, privateDotEnvFileLayer);
  return {
    counts: () => ({
      tokenRequests,
      clientCreates: requests.filter(
        ({ method, path }) => method === "POST" && path.endsWith("/api-clients")
      ).length,
      deploymentCreates: requests.filter(
        ({ method, path }) => method === "POST" && path.endsWith("/deployments")
      ).length,
    }),
    credentialMode: fs
      .stat(options.output)
      .pipe(Effect.map((stat) => stat.mode % 0o1000)),
    credentialsExist: fs.exists(options.output),
    encodedConfigurations: () => JSON.stringify(configurations),
    loseCreateResponse: () => {
      loseCreateResponse = true;
    },
    options,
    requests,
    run: (override: Partial<DeployConnectOptions> = {}) =>
      deployConnectProxy(
        { ...options, ...override },
        ConfigProvider.fromUnknown({})
      ).pipe(Effect.provide(layer)),
    setDeployment: (value: Deployment) => {
      deployment = value;
    },
    subscriptionMissing: () => {
      subscriptionMissing = true;
    },
    wait: (initial: Deployment, timeout: number) =>
      waitForConnectDeployment(initial, timeout).pipe(Effect.provide(layer)),
  };
});

const scoped = <A, E, R>(program: Effect.Effect<A, E, R>) =>
  Effect.scoped(program).pipe(Effect.provide(NodeServices.layer));

const queuedDeployment: Deployment = {
  applications: [],
  connector: { key: "event-proxy", version: 7 },
  deployedRegion: "us-central1.gcp",
  id: "deployment-1",
  key: "catalog-events",
  status: "Queued",
  type: "sandbox",
  version: 1,
};

describe("Connect deployment", () => {
  it.effect("polls an asynchronous deployment until it is ready", () =>
    scoped(
      Effect.gen(function* () {
        const f = yield* fixture;
        f.setDeployment({ ...queuedDeployment, status: "Deployed" });
        const fiber = yield* f
          .wait(queuedDeployment, 10)
          .pipe(Effect.forkChild);
        yield* TestClock.adjust("3 seconds");
        expect((yield* Fiber.join(fiber)).status).toBe("Deployed");
      })
    )
  );

  it.effect("bounds the wait without deleting the running deployment", () =>
    scoped(
      Effect.gen(function* () {
        const f = yield* fixture;
        const fiber = yield* f.wait(queuedDeployment, 1).pipe(Effect.forkChild);
        yield* TestClock.adjust("1 second");
        const error = yield* Fiber.join(fiber).pipe(Effect.flip);
        expect(error.operation).toBe("timeout");
        expect(f.requests).toHaveLength(0);
      })
    )
  );

  it.effect(
    "dry run reads state without creating clients, files or deployments",
    () =>
      scoped(
        Effect.gen(function* () {
          const f = yield* fixture;
          const receipt = yield* f.run({ dryRun: true });
          expect(receipt.action).toBe("would-create");
          expect(yield* f.credentialsExist).toBeFalsy();
          expect(f.counts()).toMatchObject({
            clientCreates: 0,
            deploymentCreates: 0,
          });
        })
      )
  );

  it.effect(
    "creates a least-privilege client, private credentials and signed catalog deployment, then reuses them",
    () =>
      scoped(
        Effect.gen(function* () {
          const f = yield* fixture;
          const first = yield* f.run();
          const second = yield* f.run();
          expect([
            first.action,
            second.action,
            second.subscriptionVerified,
          ]).toEqual(["created", "reused", true]);
          expect(f.counts()).toMatchObject({
            clientCreates: 1,
            deploymentCreates: 1,
          });
          expect(yield* f.credentialMode).toBe(0o600);
          expect(f.encodedConfigurations()).toContain(
            "manage_subscriptions:test-project"
          );
          expect(f.encodedConfigurations()).not.toContain("bootstrap-secret");
        })
      )
  );

  it.effect(
    "requires explicit redeploy to change endpoint and retains the pinned Connector",
    () =>
      scoped(
        Effect.gen(function* () {
          const f = yield* fixture;
          yield* f.run();
          const error = yield* f
            .run({
              endpoint: "https://other.example.com/webhooks/commercetools",
            })
            .pipe(Effect.flip);
          expect(error.message).toContain("--redeploy");
          const receipt = yield* f.run({
            endpoint: "https://other.example.com/webhooks/commercetools",
            redeploy: true,
          });
          expect(receipt).toMatchObject({
            action: "redeployed",
            endpoint: "https://other.example.com/webhooks/commercetools",
          });
          expect(f.counts()).toMatchObject({
            clientCreates: 1,
            deploymentCreates: 1,
          });
          const update = f.requests.find(
            ({ method, path }) => method === "POST" && path.includes("/key=")
          );
          expect(update?.body).toContain('"updateConnector":false');
        })
      )
  );

  it.effect(
    "resumes after a lost creation response without creating another client or deployment",
    () =>
      scoped(
        Effect.gen(function* () {
          const f = yield* fixture;
          f.loseCreateResponse();
          const error = yield* f.run().pipe(Effect.flip);
          expect(error.message).not.toContain("private-provider-secret");
          expect(yield* f.credentialsExist).toBeTruthy();
          const receipt = yield* f.run();
          expect(receipt.action).toBe("reused");
          expect(f.counts()).toMatchObject({
            clientCreates: 1,
            deploymentCreates: 1,
          });
        })
      )
  );

  it.effect(
    "requires the real native Subscription before reporting success",
    () =>
      scoped(
        Effect.gen(function* () {
          const f = yield* fixture;
          f.subscriptionMissing();
          const error = yield* f.run().pipe(Effect.flip);
          expect(error.operation).toBe("verifySubscription");
          expect(error.message).toContain("postDeploy");
          expect(yield* f.credentialsExist).toBeTruthy();
        })
      )
  );

  it.effect(
    "does not take over a deployment without its matching credential file",
    () =>
      scoped(
        Effect.gen(function* () {
          const f = yield* fixture;
          f.setDeployment({ ...queuedDeployment, status: "Deployed" });
          const error = yield* f.run().pipe(Effect.flip);
          expect(error.operation).toBe("ownership");
          expect(yield* f.credentialsExist).toBeFalsy();
          expect(f.counts()).toMatchObject({
            clientCreates: 0,
            deploymentCreates: 0,
          });
        })
      )
  );

  it.effect("rejects invalid targets before sending requests", () =>
    scoped(
      Effect.gen(function* () {
        const f = yield* fixture;
        const error = yield* f
          .run({ endpoint: "https://store.example.com" })
          .pipe(Effect.flip);
        expect(error.message).toContain("HTTPS receiver URL");
        expect(f.requests).toHaveLength(0);
      })
    )
  );
});
