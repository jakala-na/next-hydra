import { readAll } from "@repo/cms-core/invalidation";
import { Config, Effect, Redacted } from "effect";
import { z } from "zod";

import { marker } from "./gateways";
import type { Gateway, HookAdapter } from "./gateways";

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

const signingPath = "/webhook_settings/signing_secret";
const signingMetadata = z.object({
  redactedValue: z.string().length(4),
  sys: z.object({
    space: z.object({ sys: z.object({ id: z.string() }) }),
    type: z.literal("WebhookSigningSecret"),
  }),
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
    if (path === signingPath && method === "GET" && response.status === 404) {
      return response;
    }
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
  signingSecret?: string
): HookAdapter {
  const base = `https://api.contentful.com/spaces/${encodeURIComponent(space)}`;
  const api = managementRequest(base, {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/vnd.contentful.management.v1+json",
  });
  const path = "/webhook_definitions";
  const checked = new Set<string>();
  async function checkEnvironment(row: Gateway, name: string) {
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
  }
  async function checkKey(response: Response, secret: string) {
    const { sys, redactedValue } = signingMetadata.parse(await response.json());
    if (sys.space.sys.id !== space || !secret.endsWith(redactedValue)) {
      throw new Error(
        "The configured signing secret does not match the Contentful space. Retrieve the existing key from your secret store. This command never rotates it."
      );
    }
  }
  async function signingEnabled(secret: string) {
    const response = await api(signingPath);
    if (response.status === 404) {
      return false;
    }
    await checkKey(response, secret);
    return true;
  }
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
              h.headers?.length === 1 &&
              h.headers[0]?.key.toLowerCase() === marker,
            version: h.sys.version,
          })),
          total: page.total,
        };
      }),
    async prepare(row, name, url, topics) {
      if (!checked.has(row.environment)) {
        await checkEnvironment(row, name);
        checked.add(row.environment);
      }
      return {
        body: {
          active: row.enabled ?? true,
          filters: [
            { equals: [{ doc: "sys.environment.sys.id" }, row.environment] },
          ],
          headers: [{ key: marker, value: name }],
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
    async signing() {
      if (!signingSecret || !/^[0-9a-zA-Z+/=_-]{64}$/u.test(signingSecret)) {
        throw new Error(
          "Set CONTENTFUL_WEBHOOK_SIGNING_SECRET to the 64-character signing secret for this space."
        );
      }
      const target = {
        name: "space-wide webhook signing",
        scope: space,
        url: base + signingPath,
      };
      if (await signingEnabled(signingSecret)) {
        return { ...target, action: "retain" };
      }
      return {
        ...target,
        action: "create",
        async write() {
          // PUT is an upsert. Recheck after planning, even for --refresh.
          if (await signingEnabled(signingSecret)) {
            return;
          }
          const response = await api(
            signingPath,
            "PUT",
            { value: signingSecret },
            { "If-None-Match": "*" }
          );
          await checkKey(response, signingSecret);
        },
      };
    },
  };
}

export const connectWebhooks = (rows: readonly Gateway[]) =>
  Effect.gen(function* () {
    const space = yield* Config.NonEmptyString("CONTENTFUL_SPACE_ID");
    const token = yield* Config.Redacted("CONTENTFUL_MANAGEMENT_TOKEN");
    const signingSecret = rows.some((row) => row.enabled !== false)
      ? yield* Config.Redacted("CONTENTFUL_WEBHOOK_SIGNING_SECRET")
      : undefined;
    return contentfulHooks(
      space,
      Redacted.value(token),
      signingSecret && Redacted.value(signingSecret)
    );
  });
