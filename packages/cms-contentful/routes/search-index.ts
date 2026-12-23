import { verifiedBody } from "@repo/cms-core/invalidation";
import { createContentWriter } from "@repo/search-algolia/content-indexer";
import { localization } from "@repo/site-config";
import { z } from "zod";

import { webhookKeys } from "../keys";
import { resourceId } from "../lib/fields";
import { withSignedDelivery } from "../lib/signed-webhook";
import { indexContent } from "../search/indexer";
import { searchKeys } from "../search/keys";
import { contentTypes } from "../search/mappings";
import { searchIndexWebhook } from "../search/webhook";

const link = z.object({ sys: z.object({ id: z.string() }) });
const event = z.object({
  sys: z.object({
    contentType: link.optional(),
    deletedAt: z.string().optional(),
    environment: link,
    fieldStatus: z
      .object({
        "*": z.record(z.enum(["published", "changed", "draft"])),
      })
      .optional(),
    id: resourceId,
    publishedAt: z.string().optional(),
    space: link,
    updatedAt: z.string().optional(),
  }),
});

export async function POST(request: Request) {
  const cms = webhookKeys();
  const environment = cms.CONTENTFUL_ENVIRONMENT ?? "master";
  return await withSignedDelivery(
    cms.CONTENTFUL_WEBHOOK_SIGNING_SECRET,
    async (verify) => {
      const body = await verifiedBody(request, () => verify).catch(
        () => undefined
      );
      if (!Buffer.isBuffer(body)) {
        return new Response(null, { status: 401 });
      }
      const topic = request.headers.get("x-contentful-topic");
      if (
        !searchIndexWebhook.topics.some(
          (eventName) => topic === `ContentManagement.${eventName}`
        )
      ) {
        return new Response(null, { status: 204 });
      }
      let sys;
      try {
        ({ sys } = event.parse(JSON.parse(body.toString("utf-8"))));
      } catch {
        return new Response(null, { status: 400 });
      }
      if (
        !cms.CONTENTFUL_SPACE_ID ||
        sys.space.sys.id !== cms.CONTENTFUL_SPACE_ID ||
        sys.environment.sys.id !== environment
      ) {
        return new Response(null, { status: 403 });
      }
      const publish = topic === "ContentManagement.Entry.publish";
      if (
        (publish || sys.contentType) &&
        !contentTypes.some((type) => type === sys.contentType?.sys.id)
      ) {
        return new Response(null, { status: 204 });
      }
      try {
        if (!cms.CONTENTFUL_DELIVERY_TOKEN) {
          throw new Error("Missing delivery token");
        }
        const config = searchKeys();
        const report = await indexContent(
          {
            environment,
            homepage: config.CMS_HOMEPAGE_SLUG,
            locales: localization.locales,
            maxRecordBytes: config.ALGOLIA_MAX_RECORD_BYTES,
            space: cms.CONTENTFUL_SPACE_ID,
            token: cms.CONTENTFUL_DELIVERY_TOKEN,
          },
          {
            entry: sys.id,
            event: publish ? "publish" : "unpublish",
            statuses: sys.fieldStatus?.["*"],
            // Unpublish payloads describe the removal of the published version.
            timestamp: publish
              ? sys.publishedAt
              : (sys.deletedAt ?? sys.updatedAt),
          },
          createContentWriter(
            config.ALGOLIA_APPLICATION_ID,
            config.ALGOLIA_CONTENT_WRITE_API_KEY,
            config.ALGOLIA_CONTENT_INDEX_NAME,
            false
          )
        );
        return Response.json(report);
      } catch {
        return new Response("Search indexing failed. Retry this delivery.", {
          status: 503,
        });
      }
    }
  );
}
