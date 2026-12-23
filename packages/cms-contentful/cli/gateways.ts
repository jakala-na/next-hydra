import { readFileSync } from "node:fs";

import { toUserError } from "@repo/cli-core/user-error";
import { ConfigProvider, Console, Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";

const identifier = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9_]{0,23}$/u)
);
const definition = Schema.Struct({
  gateways: Schema.Array(
    Schema.Struct({
      enabled: Schema.optional(Schema.Boolean),
      environment: Schema.NonEmptyString,
      id: identifier,
      origin: Schema.NonEmptyString,
    })
  ),
  project: identifier,
});

export type Gateway = (typeof definition.Type)["gateways"][number];
export const marker = "x-cms-gateway";

export function parseGateways(input: string) {
  let config: typeof definition.Type;
  try {
    config = Schema.decodeUnknownSync(definition)(JSON.parse(input), {
      onExcessProperty: "error",
    });
  } catch {
    throw new Error(
      "Expected a JSON project and gateways array. Use lowercase IDs of up to 24 letters, numbers or underscores. Keep secrets in the environment file."
    );
  }
  const ids = new Set<string>();
  const targets = new Set<string>();
  for (const row of config.gateways) {
    if (
      !URL.canParse(row.origin) ||
      new URL(row.origin).origin !== row.origin ||
      !row.origin.startsWith("https://")
    ) {
      throw new Error(
        `Use an HTTPS origin without a path or trailing slash for ${row.id}.`
      );
    }
    const key = JSON.stringify([row.origin, row.environment]);
    if (ids.has(row.id) || targets.has(key)) {
      throw new Error(`Duplicate gateway ID or destination for ${row.id}.`);
    }
    ids.add(row.id);
    targets.add(key);
  }
  return config;
}

export interface RemoteHook {
  uid: string;
  name: string;
  owner?: string | undefined;
  url: string;
  active: boolean;
  topics: string[];
  scope: string;
  valid: boolean;
  version?: number | undefined;
}

export interface DesiredHook {
  scope: string;
  topics: string[];
  body: unknown;
}

export interface HookAdapter {
  list: () => Promise<RemoteHook[]>;
  signing: () => Promise<Change>;
  prepare: (row: Gateway, name: string, url: string) => Promise<DesiredHook>;
  save: (body: unknown, current?: RemoteHook) => Promise<void>;
  remove: (current: RemoteHook) => Promise<void>;
}

interface Options {
  prune: boolean;
  refresh: boolean;
}
interface Change {
  action: "create" | "update" | "remove" | "retain" | "unchanged";
  name: string;
  url: string;
  scope: string;
  write?: () => Promise<void>;
}

export async function planWebhooks(
  config: typeof definition.Type,
  adapter: HookAdapter,
  options: Options
) {
  const prefix = `cms.${config.project}.`;
  const current = await adapter.list();
  const changes: Change[] = [];
  const wanted = new Set<string>();
  for (const row of config.gateways) {
    const name = prefix + row.id;
    const url = `${row.origin}/api/cms/invalidate`;
    const matches = current.filter((h) => h.name === name || h.owner === name);
    const [old] = matches;
    if (
      matches.length > 1 ||
      (old && (old.owner !== name || old.name !== name))
    ) {
      throw new Error(
        `Conflicting ownership for ${name}. Review existing hooks in the CMS.`
      );
    }
    wanted.add(name);
    // oxlint-disable-next-line no-await-in-loop -- Preflight provider scopes serially to respect management API limits.
    const desired = await adapter.prepare(row, name, url);
    const unchanged =
      old?.valid &&
      old.scope === desired.scope &&
      old.url === url &&
      old.active === (row.enabled ?? true) &&
      old.topics.length === desired.topics.length &&
      desired.topics.every((topic) => old.topics.includes(topic));
    const writeAction = old ? "update" : "create";
    const action = unchanged && !options.refresh ? "unchanged" : writeAction;
    changes.push({
      action,
      name,
      scope: desired.scope,
      url,
      ...(action === "unchanged"
        ? {}
        : {
            write: async () => {
              await adapter.save(desired.body, old);
            },
          }),
    });
  }
  for (const old of current) {
    if (
      !old.name.startsWith(prefix) ||
      old.owner !== old.name ||
      wanted.has(old.name)
    ) {
      continue;
    }
    if (
      current.filter((h) => h.owner === old.owner || h.name === old.name)
        .length !== 1
    ) {
      throw new Error("Ambiguous managed webhook. Review the CMS inventory.");
    }
    changes.push({
      action: options.prune ? "remove" : "retain",
      name: old.name,
      scope: old.scope,
      url: URL.canParse(old.url) ? new URL(old.url).origin : "unknown",
      ...(options.prune
        ? {
            write: async () => {
              await adapter.remove(old);
            },
          }
        : {}),
    });
  }
  if (config.gateways.some((row) => row.enabled !== false)) {
    changes.unshift(await adapter.signing());
  }
  return changes;
}

export function webhookCommand<E, R, F>(
  provider: Effect.Effect<ConfigProvider.ConfigProvider, E, R>,
  connect: (gateways: readonly Gateway[]) => Effect.Effect<HookAdapter, F>
) {
  return Command.make(
    "webhooks",
    {
      apply: Flag.Boolean("apply").pipe(
        Flag.withDefault(false),
        Flag.withDescription("Apply the displayed plan. Defaults to read-only.")
      ),
      config: Flag.String("config").pipe(
        Flag.withDescription("Path to the project gateway JSON file")
      ),
      prune: Flag.Boolean("prune").pipe(
        Flag.withDefault(false),
        Flag.withDescription("Remove absent managed gateways in this project.")
      ),
      refresh: Flag.Boolean("refresh").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Rewrite managed hooks without changing the space signing key."
        )
      ),
    },
    (options) =>
      Effect.gen(function* () {
        const config = yield* Effect.try({
          catch: toUserError,
          try: () => parseGateways(readFileSync(options.config, "utf-8")),
        });
        const adapter = yield* connect(config.gateways);
        const changes = yield* Effect.tryPromise({
          catch: toUserError,
          try: async () => await planWebhooks(config, adapter, options),
        });
        yield* Console.log(
          options.apply ? "Applying webhook plan" : "Webhook plan (read only)"
        );
        for (const change of changes) {
          const { action, name, url, scope } = change;
          yield* Console.log(`${action} ${name} ${scope} ${url}`);
        }
        if (options.apply) {
          for (const { write, name } of changes) {
            if (write) {
              yield* Effect.tryPromise({
                catch: (cause) =>
                  toUserError(
                    new Error(
                      `Failed to apply ${name}. Re-run the plan to inspect partial changes.`,
                      { cause }
                    )
                  ),
                try: write,
              });
              yield* Console.log(`Applied ${name}`);
            }
          }
          if (config.gateways.some((gateway) => gateway.enabled !== false)) {
            yield* Console.log(
              "Publish a change for each enabled frontend. Check HTTP 200, a positive invalidated count and the updated page. Webhooks invalidate immediately in both modes. To extend the fallback from 15 minutes to 24 hours, set CMS_CACHE_MODE=webhook on the verified frontend and redeploy. Publish again and confirm cacheMode is webhook in the response."
            );
          }
        }
      }).pipe(
        Effect.provide(ConfigProvider.layer(provider)),
        Effect.mapError(toUserError)
      )
  ).pipe(
    Command.withDescription(
      "Plan or apply direct CMS webhooks for all configured frontends"
    )
  );
}
