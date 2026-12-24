import { constants, createPublicKey, verify } from "node:crypto";

import { getContentstackEndpoint } from "@contentstack/utils";
import {
  invalidationRoute,
  readAll,
  readDeliveryPage,
} from "@repo/cms-core/invalidation";
import type {
  RevalidationOperations,
  VerifyEvent,
} from "@repo/cms-core/invalidation";
import { internalPaths } from "@repo/i18n/routing";
import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";

import { webhookKeys } from "../keys";
import type { WebhookKeys } from "../keys";

const id = z.string().regex(/^[\w-]+$/u);
const item = z.object({ uid: id });
const publication = z.object({
  data: z.object({
    asset: item.optional(),
    branch: z.union([item.transform((x) => x.uid), id]),
    content_type: item.optional(),
    entry: item
      .extend({ locale: z.string().optional(), url: z.unknown() })
      .optional(),
    environment: z.object({ name: z.string() }),
    locale: z.string().optional(),
    status: z.literal("success"),
  }),
  event: z.enum(["publish", "unpublish"]),
  module: z.enum(["asset", "entry"]),
});

function contentstackVerifier(pem: Buffer, stack: string): VerifyEvent {
  const key = createPublicKey(pem);
  return (request, body) => {
    const signature = request.headers.get("x-contentstack-request-signature");
    if (!signature) {
      return false;
    }
    const valid = signature
      .split(",")
      .some(
        (part) =>
          part.trim().startsWith("v1=") &&
          verify(
            "sha256",
            body,
            { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 },
            Buffer.from(part.trim().slice(3), "base64")
          )
      );
    return (
      valid &&
      z
        .object({ api_key: z.literal(stack) })
        .safeParse(JSON.parse(body.toString("utf-8"))).success
    );
  };
}

const field = z.object({
  blocks: z.array(z.unknown()).optional(),
  data_type: z.string().optional(),
  reference_to: z.union([z.string(), z.array(z.string())]).optional(),
  schema: z.array(z.unknown()).optional(),
  uid: id,
});
const count = z.number().int().nonnegative();
const typesPage = z.object({
  content_types: z.array(item.extend({ schema: z.array(z.unknown()) })),
  count,
});
const entriesPage = z.object({ count, entries: z.array(item) });

// A missing file or entry is absent from GraphQL. Query the stored field in
// each possible owner type, grouping paths into one delivery filter per type.
// Rich text already carries the exact target IDs in the rendered JSON.
function paths(
  fields: unknown[],
  target: string | undefined,
  prefix = ""
): string[] {
  return fields.flatMap((value) => {
    const f = field.parse(value);
    const path = prefix + f.uid;
    if (f.data_type === "file" && !target) {
      return [path];
    }
    if (
      f.data_type === "reference" &&
      target &&
      [f.reference_to].flat().includes(target)
    ) {
      return [`${path}.uid`];
    }
    return paths(f.schema ?? f.blocks ?? [], target, `${path}.`);
  });
}

export async function deliveryParents(
  env: WebhookKeys,
  uid: string,
  locale: string | undefined,
  target?: string
) {
  const {
    CONTENTSTACK_API_KEY: api_key,
    CONTENTSTACK_DELIVERY_TOKEN: access_token,
    CONTENTSTACK_BRANCH: branch = "main",
    CONTENTSTACK_ENVIRONMENT: environment,
  } = env;
  if (!api_key || !access_token || !environment) {
    throw new Error("Missing Contentstack delivery credentials.");
  }
  const endpoint = z
    .string()
    .url()
    .parse(
      getContentstackEndpoint(
        env.CONTENTSTACK_REGION ?? "NA",
        "contentDelivery"
      )
    );
  const headers = { access_token, api_key, branch };
  const url = (path: string, skip: number, params: Record<string, string>) => {
    const result = new URL(`/v3/content_types${path}`, endpoint);
    result.search = new URLSearchParams({
      environment,
      include_count: "true",
      limit: "100",
      skip: String(skip),
      ...params,
    }).toString();
    return result;
  };
  const types = await readAll(async (skip) => {
    const page = await readDeliveryPage(
      url("", skip, { include_global_field_schema: "true" }),
      headers,
      typesPage
    );
    return { items: page.content_types, total: page.count };
  });
  const owners = await Promise.all(
    types.map(async (type) => {
      const filters = paths(type.schema, target).map((path) => ({
        [path]: uid,
      }));
      if (!filters.length) {
        return [];
      }
      const query = JSON.stringify(
        filters.length === 1 ? filters[0] : { $or: filters }
      );
      return await readAll(async (skip) => {
        const path = url(`/${type.uid}/entries`, skip, {
          "only[BASE][]": "uid",
          query,
          ...(locale ? { locale } : {}),
        });
        const page = await readDeliveryPage(path, headers, entriesPage);
        return { items: page.entries.map((e) => e.uid), total: page.count };
      });
    })
  );
  return owners.flat();
}

function queryChanges(type: string | undefined, url: unknown) {
  if (type === "landing_page" || type === "article") {
    return { paths: [url], selectors: ["sitemap"] };
  }
  if (type === "navigation") {
    return { selectors: ["menu"] };
  }
  return { selectors: type === "announcement" ? ["announcement"] : [] };
}

export function contentstackInvalidation(
  env: WebhookKeys,
  operations: RevalidationOperations
) {
  return invalidationRoute({
    internalPaths,
    operations,
    publication: (payload) => {
      const { event, module, data } = publication.parse(payload);
      const { branch } = data;
      if (
        branch !== (env.CONTENTSTACK_BRANCH ?? "main") ||
        data.environment.name !== env.CONTENTSTACK_ENVIRONMENT
      ) {
        // App subscriptions can cover more environments than this frontend.
        return "ignored";
      }
      const type = module === "entry" ? data.content_type?.uid : undefined;
      const entity = data[module];
      if (!entity || (module === "entry" && !type)) {
        return;
      }
      return {
        id: entity.uid,
        kind: module,
        parents: async () =>
          event === "publish"
            ? await deliveryParents(
                env,
                entity.uid,
                data.locale ?? data.entry?.locale,
                type
              )
            : [],
        ...queryChanges(type, data.entry?.url),
      };
    },
    verify: () => {
      const key = env.CONTENTSTACK_SIGNING_PUBLIC_KEY;
      const stack = env.CONTENTSTACK_API_KEY;
      return key && stack
        ? contentstackVerifier(Buffer.from(key.replaceAll("\\n", "\n")), stack)
        : undefined;
    },
  });
}
export async function POST(request: Request) {
  const handle = contentstackInvalidation(webhookKeys(), {
    revalidatePath,
    revalidateTag,
  });
  return await handle(request);
}
