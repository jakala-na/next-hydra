import { NodeServices } from "@effect/platform-node";
import type { ContentModel } from "@repo/cms-core";
import { loadContentProfile } from "@repo/cms-core/profile";
import { ConfigProvider, Effect } from "effect";
import { Command } from "effect/cli";
import { vi } from "vitest";
import { z } from "zod";

import { starterDirectory } from "./content-model";
import type { GenerateGraphql } from "./generate";
import { createCmsCommand } from "./index";
import type { Resource } from "./management";

export const starterContent = (model: ContentModel) =>
  loadContentProfile(starterDirectory, model, starterDirectory);

export function runWith(
  values: Record<string, string>,
  generate: GenerateGraphql = vi
    .fn<GenerateGraphql>()
    .mockResolvedValue(undefined)
) {
  const command = Command.runWith(
    createCmsCommand(
      Effect.succeed(ConfigProvider.fromUnknown(values)),
      generate
    ),
    { version: "test" }
  );
  return async (...args: string[]) => {
    await Effect.runPromise(
      command(args).pipe(Effect.provide(NodeServices.layer))
    );
  };
}

export function mockAppToken(exp = Math.floor(Date.now() / 1000) + 600) {
  const claims = Buffer.from(JSON.stringify({ exp })).toString("base64url");
  return `eyJ0eXAiOiJKV1QifQ.${claims}.fixture`;
}

const payload = z.object({ fields: z.unknown() }).passthrough();

export function mockEnvironment(environment = "editorial") {
  const resources = new Map<string, Resource>();
  const writes: string[] = [];
  let serial = 0;
  const api = (url: string, init: RequestInit) => {
    const [, endpoint] = new URL(url).pathname.split(
      `/environments/${environment}`
    );
    if (!endpoint) {
      throw new Error("Unexpected environment");
    }
    if (endpoint === "/locales") {
      return Response.json({ items: [{ code: "en-US", default: true }] });
    }
    if (endpoint === "/content_types") {
      const items = [...resources]
        .filter(([name]) => name.startsWith("/content_types/"))
        .map(([, item]) => item);
      return Response.json({ items, total: items.length });
    }
    if (endpoint === "/entries" && init.method === "GET") {
      const items = [...resources.values()].filter(
        (item) => item.sys.contentType?.sys.id === "schemaMigration"
      );
      return Response.json({ items, total: items.length });
    }
    const create =
      init.method === "POST" &&
      (endpoint === "/entries" || endpoint === "/assets");
    if (create) {
      serial += 1;
    }
    const key = create
      ? `${endpoint}/cf${serial}`
      : endpoint.replace(/\/published$/u, "");
    const current = resources.get(key);
    if (init.method === "GET") {
      return current
        ? Response.json(current)
        : new Response(null, { status: 404 });
    }
    const headers = new Headers(init.headers);
    if (
      !create &&
      !current &&
      (endpoint.startsWith("/assets/") ||
        (endpoint.startsWith("/entries/") &&
          !endpoint.startsWith("/entries/schema-")))
    ) {
      throw new Error("Create demo content by POSTing to the collection");
    }
    if (
      current &&
      headers.get("X-Contentful-Version") !== String(current.sys.version)
    ) {
      return new Response(null, { status: 409 });
    }
    if (!create && init.method !== "PUT") {
      return new Response(null, { status: 405 });
    }
    writes.push(create ? key : endpoint);
    const id = key.slice(key.lastIndexOf("/") + 1);
    const type = headers.get("X-Contentful-Content-Type");
    const sys = {
      ...current?.sys,
      id,
      version: (current?.sys.version ?? 0) + 1,
      ...(type ? { contentType: { sys: { id: type } } } : {}),
    };
    const item = endpoint.endsWith("/published")
      ? {
          ...current,
          sys: {
            ...sys,
            publishedVersion: current?.sys.version,
          },
        }
      : { ...payload.parse(JSON.parse(z.string().parse(init.body))), sys };
    resources.set(key, item);
    return Response.json(item);
  };
  vi.stubGlobal("fetch", api);
  return { api, resources, writes };
}

export function simulateSpace(appToken: string, environment = "master") {
  const { api, writes } = mockEnvironment(environment);
  const queries = {
    delivery: new Array<string | null>(),
    preview: new Array<string | null>(),
  };
  const request = (url: string, init: RequestInit) => {
    const { hostname, pathname, searchParams } = new URL(url);
    const headers = new Headers(init.headers);
    if (hostname === "graphql.contentful.com") {
      const variables = z.object({
        path: z.literal("/"),
        preview: z.boolean(),
      });
      const parsed =
        init.method === "GET"
          ? variables.parse(
              JSON.parse(z.string().parse(searchParams.get("variables")))
            )
          : z
              .object({ variables })
              .parse(JSON.parse(z.string().parse(init.body))).variables;
      queries[parsed.preview ? "preview" : "delivery"].push(
        headers.get("authorization")
      );
      return Response.json({
        data: {
          articleCollection: { items: [] },
          landingPageCollection: {
            items: [
              {
                __typename: "LandingPage",
                path: "/",
                sys: { id: "home" },
                title: "Home",
              },
            ],
          },
        },
      });
    }
    if (
      hostname !== "api.contentful.com" ||
      !pathname.startsWith(`/spaces/space/environments/${environment}/`) ||
      headers.get("authorization") !== `Bearer ${appToken}`
    ) {
      throw new Error("Expected installation-scoped management access");
    }
    return api(url, init);
  };
  vi.stubGlobal("fetch", request);
  return { queries, writes };
}
