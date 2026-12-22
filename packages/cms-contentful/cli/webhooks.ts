import { readAll } from "@repo/cms-core/invalidation";
import { Config, Effect, Redacted } from "effect";
import { z } from "zod";

import { marker } from "./gateways";
import type { Gateway, HookAdapter } from "./gateways";

const topics = [
  "Entry.publish",
  "Entry.unpublish",
  "Entry.delete",
  "Asset.publish",
  "Asset.unpublish",
  "Asset.delete",
];
const filter = z.tuple([
  z.object({
    equals: z.tuple([
      z.object({ doc: z.literal("sys.environment.sys.id") }),
      z.string(),
    ]),
  }),
]);
const inventory = z.object({
  items: z.array(
    z.object({
      active: z.boolean(),
      filters: z.unknown(),
      headers: z
        .array(
          z.object({
            key: z.string(),
            secret: z.boolean().optional(),
            value: z.string().optional(),
          })
        )
        .nullish(),
      name: z.string(),
      sys: z.object({ id: z.string().min(1), version: z.number().int() }),
      topics: z.array(z.string()),
      transformation: z.unknown(),
      url: z.string(),
    })
  ),
  total: z.number().int().nonnegative(),
});

function managementRequest(base: string, headers: Record<string, string>) {
  return async (
    path: string,
    method = "GET",
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ): Promise<Response> => {
    const response = await fetch(base + path, {
      headers: {
        ...headers,
        ...extraHeaders,
      },
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    }).catch(() => {
      throw new Error(
        `CMS management ${method} request failed. Check connectivity and region.`
      );
    });
    if (!response.ok) {
      throw new Error(
        `CMS management ${method} returned HTTP ${response.status}. Check the target, token permissions and webhook settings.`
      );
    }
    return response;
  };
}

export function contentfulHooks(
  space: string,
  token: string,
  secrets: Map<string, string>
): HookAdapter {
  const base = `https://api.contentful.com/spaces/${encodeURIComponent(space)}`;
  const api = managementRequest(base, {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/vnd.contentful.management.v1+json",
  });
  const path = "/webhook_definitions";
  return {
    list: async () =>
      await readAll(async (skip) => {
        const response = await api(`${path}?limit=100&skip=${skip}`);
        const page = inventory.parse(await response.json());
        return {
          items: page.items.map((h) => ({
            active: h.active,
            name: h.name,
            owner: h.headers?.find((x) => x.key.toLowerCase() === marker)
              ?.value,
            scope: filter.safeParse(h.filters).data?.[0].equals[1] ?? "unknown",
            topics: h.topics,
            uid: h.sys.id,
            url: h.url,
            valid:
              (h.transformation === undefined || h.transformation === null) &&
              h.headers?.length === 2 &&
              h.headers.some(
                (x) =>
                  x.key.toLowerCase() === "x-cms-webhook-secret" && x.secret
              ),
            version: h.sys.version,
          })),
          total: page.total,
        };
      }),
    async prepare(row, name, url) {
      const secret = secrets.get(row.id);
      if (!secret || !/^[-A-Za-z0-9_]{32,}$/u.test(secret)) {
        throw new Error(
          `Set CMS_WEBHOOK_SECRET_${row.id.toUpperCase()} to a random base64url or hex value of at least 32 characters.`
        );
      }
      if (!/^[-\w]{1,64}$/u.test(row.environment)) {
        throw new Error(`Use a valid environment ID for ${name}.`);
      }
      const response = await api(
        `/environments/${encodeURIComponent(row.environment)}`
      );
      const env = z
        .object({ sys: z.object({ id: z.string() }) })
        .parse(await response.json());
      if (env.sys.id !== row.environment) {
        throw new Error(
          `Select the physical Contentful environment ID for ${name}.`
        );
      }
      return {
        body: {
          active: row.enabled ?? true,
          filters: [
            { equals: [{ doc: "sys.environment.sys.id" }, row.environment] },
          ],
          headers: [
            { key: marker, value: name },
            { key: "x-cms-webhook-secret", secret: true, value: secret },
          ],
          name,
          topics,
          url,
        },
        scope: row.environment,
        topics,
      };
    },
    async remove(old) {
      await api(`${path}/${encodeURIComponent(old.uid)}`, "DELETE", undefined, {
        "X-Contentful-Version": String(old.version),
      });
    },
    async save(body, old) {
      if (old) {
        await api(`${path}/${encodeURIComponent(old.uid)}`, "PUT", body, {
          "X-Contentful-Version": String(old.version),
        });
        return;
      }
      await api(path, "POST", body);
    },
  };
}

export const connectWebhooks = (rows: readonly Gateway[]) =>
  Effect.gen(function* () {
    const space = yield* Config.NonEmptyString("CONTENTFUL_SPACE_ID");
    const token = yield* Config.Redacted("CONTENTFUL_MANAGEMENT_TOKEN");
    const secrets = new Map<string, string>();
    for (const row of rows) {
      const secret = yield* Config.Redacted(
        `CMS_WEBHOOK_SECRET_${row.id.toUpperCase()}`
      );
      secrets.set(row.id, Redacted.value(secret));
    }
    return contentfulHooks(space, Redacted.value(token), secrets);
  });
