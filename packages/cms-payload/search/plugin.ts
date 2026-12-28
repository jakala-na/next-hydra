/* oxlint-disable no-await-in-loop -- Resolve indexed media dependencies in keyset order before deletion. */
import { definePlugin } from "payload";
import type {
  CollectionAfterChangeHook,
  CollectionConfig,
  CollectionAfterDeleteHook,
  PayloadRequest,
  Endpoint,
  DashboardConfig,
  WidgetInstance,
} from "payload";
import { z } from "zod";

import { reindexContentSearch } from "../lib/search-maintenance";
import { searchEntries } from "./collection";
import { pluginSlug, searchOptions } from "./options";
import type { SearchOptions } from "./options";
import { searchStatus, searchSummary } from "./status";
import { indexTracked, markChanged } from "./tracker";

const identity = z.object({ id: z.number().int().positive() });
const pageChanged: CollectionAfterChangeHook &
  CollectionAfterDeleteHook = async (event) => {
  if ("draft" in event && event.draft) {
    return;
  }
  await markChanged(event.req, [identity.parse(event.doc).id]);
};

async function mediaChanged(req: PayloadRequest, id: number | string) {
  let last = 0;
  while (true) {
    const result = await req.payload.find({
      collection: "pages",
      where: {
        and: [{ image: { equals: id } }, { id: { greater_than: last } }],
      },
      sort: "id",
      select: {},
      limit: 100,
      depth: 0,
      draft: false,
      overrideAccess: true,
      req,
    });
    const ids = result.docs.map((doc) => doc.id);
    await markChanged(req, ids);
    const next = ids.at(-1);
    if (!result.hasNextPage || next === undefined) {
      break;
    }
    last = next;
  }
}

const command = z
  .object({
    action: z.enum(["index", "retry", "reindex"]),
    ids: z.array(z.number().int().positive()).min(1).max(100).optional(),
  })
  .strict();
const status: Endpoint = {
  path: "/search-index",
  method: "get",
  handler: async (req) => {
    if (req.user?.role !== "admin") {
      return new Response(null, { status: 403 });
    }
    const params = z
      .object({
        page: z.coerce.number().int().min(1).max(1_000_000).default(1),
        q: z.string().trim().max(256).default(""),
        state: z.enum(["all", "indexed", "pending", "failed"]).default("all"),
        summary: z.literal("1").optional(),
      })
      .safeParse(req.query);
    if (!params.success) {
      return new Response(null, { status: 400 });
    }
    const data = params.data.summary
      ? await searchSummary(req.payload)
      : await searchStatus(req.payload, params.data);
    return Response.json(data, {
      headers: { "Cache-Control": "no-store" },
    });
  },
};
const operate: Endpoint = {
  path: "/search-index",
  method: "post",
  handler: async (req) => {
    if (req.user?.role !== "admin") {
      return new Response(null, { status: 403 });
    }
    if (
      !req.headers.get("content-type")?.startsWith("application/json") ||
      req.headers.get("sec-fetch-site") === "cross-site"
    ) {
      return new Response(null, { status: 403 });
    }
    const parsed = command.safeParse(await req.json?.().catch(() => null));
    if (!parsed.success) {
      return new Response(null, { status: 400 });
    }
    const { action, ids } = parsed.data;
    try {
      const result =
        action === "reindex"
          ? await reindexContentSearch({ ids })
          : await indexTracked(req.payload, {
              mode: action === "index" ? "pending" : "failed",
              ids,
            });
      return Response.json(result);
    } catch {
      req.payload.logger.error(
        "Search maintenance failed. Check Search indexing in Payload."
      );
      return Response.json(
        { error: "Search maintenance failed" },
        { status: 503 }
      );
    }
  },
};

function searchDashboard(existing?: DashboardConfig): DashboardConfig {
  const layout = existing?.defaultLayout;
  return {
    widgets: [
      ...(existing?.widgets ?? []),
      {
        slug: "search-index",
        label: "Search indexing",
        Component: "./search/admin#SearchAdmin",
        minWidth: "medium",
      },
    ],
    defaultLayout: async ({ req }) => {
      const configured =
        layout && !Array.isArray(layout) ? await layout({ req }) : layout;
      const items: WidgetInstance[] = configured
        ? [...configured]
        : [
            { widgetSlug: "welcome", width: "full" },
            { widgetSlug: "activity", width: "full" },
            { widgetSlug: "collections", width: "full" },
          ];
      if (
        req.user?.role === "admin" &&
        !items.some((item) => item.widgetSlug === "search-index")
      ) {
        items.splice(configured ? items.length : 1, 0, {
          widgetSlug: "search-index",
          width: "full",
        });
      }
      return items;
    },
  };
}

function withSearchHooks(
  collection: CollectionConfig,
  pageKinds: SearchOptions["pageKinds"]
): CollectionConfig {
  const { hooks } = collection;
  if (collection.slug === "pages") {
    return {
      ...collection,
      fields: [
        ...collection.fields,
        {
          name: "includeInInternalSearch",
          label: "Include in internal search",
          type: "checkbox",
          defaultValue: true,
          localized: true,
          admin: {
            position: "sidebar",
            description:
              "Uncheck and publish to hide this translation from site search. The page stays public.",
            condition: (_data, siblingData) =>
              !pageKinds || pageKinds.some((kind) => kind === siblingData.kind),
          },
        },
      ],
      hooks: {
        ...hooks,
        afterChange: [...(hooks?.afterChange ?? []), pageChanged],
        afterDelete: [...(hooks?.afterDelete ?? []), pageChanged],
      },
    };
  }
  if (collection.slug === "media") {
    return {
      ...collection,
      hooks: {
        ...hooks,
        afterChange: [
          ...(hooks?.afterChange ?? []),
          async ({ req, doc }) => {
            await mediaChanged(req, identity.parse(doc).id);
          },
        ],
        beforeDelete: [
          ...(hooks?.beforeDelete ?? []),
          async ({ req, id }) => {
            await mediaChanged(req, id);
          },
        ],
      },
    };
  }
  return collection;
}

export const contentSearchPlugin = definePlugin<SearchOptions>({
  slug: pluginSlug,
  plugin: ({ config, options }) => {
    const { collections, pageKinds } = searchOptions.parse(options);
    const existing = config.collections ?? [];
    if (!collections.includes("pages")) {
      // Keep the schema stable while indexing is paused.
      return { ...config, collections: [...existing, searchEntries] };
    }
    return {
      ...config,
      admin: {
        ...config.admin,
        components: {
          ...config.admin?.components,
          afterNavLinks: [
            ...(config.admin?.components?.afterNavLinks ?? []),
            "./search/admin#SearchNav",
          ],
          views: {
            ...config.admin?.components?.views,
            searchIndex: {
              Component: "./search/view#SearchView",
              path: "/search-index",
              exact: true,
              meta: { title: "Search indexing" },
            },
          },
        },
        dashboard: searchDashboard(config.admin?.dashboard),
      },
      endpoints: [...(config.endpoints ?? []), status, operate],
      collections: [
        ...existing.map((collection) => withSearchHooks(collection, pageKinds)),
        searchEntries,
      ],
    };
  },
});

export const searchPlugin = contentSearchPlugin({
  collections: ["pages"],
});
