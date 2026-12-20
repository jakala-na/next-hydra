import { z } from "zod";

import { definition } from "../migrations/types";
import type { ContentType } from "../migrations/types";
import { contentfulModel } from "./content-model";
import { ledgerId } from "./ledger";
import type { Script } from "./scripts";

const request = z.object({
  data: definition.optional(),
  method: z.literal("PUT"),
  url: z.string().regex(/^\/content_types\/[A-Za-z0-9_-]+(?:\/published)?$/u),
});

export interface Change {
  id: string;
  previous?: ContentType;
  data: z.infer<typeof definition>;
}

type Field = ContentType["fields"][number];

const linkTargets = (field: Field) =>
  (field.items ?? field).validations?.find(
    (rule) => rule.linkContentType !== undefined
  )?.linkContentType;

function narrowsTargets(before: Field, after: Field) {
  const allowed = linkTargets(after);
  if (!allowed) {
    return false;
  }
  const previous = linkTargets(before);
  return !previous || previous.some((id) => !allowed.includes(id));
}

function checkFields(previous: ContentType, fields: Field[]) {
  for (const field of previous.fields) {
    const next = fields.find((candidate) => candidate.id === field.id);
    if (
      !next ||
      next.type !== field.type ||
      next.linkType !== field.linkType ||
      next.items?.type !== field.items?.type ||
      next.items?.linkType !== field.items?.linkType ||
      narrowsTargets(field, next) ||
      (field.localized && !next.localized) ||
      (!field.disabled && next.disabled) ||
      (!field.omitted && next.omitted) ||
      (!field.deleted && next.deleted)
    ) {
      throw new Error(
        `Incompatible change to ${previous.sys.id}.${field.id} requires a separate data migration.`
      );
    }
  }
}

export async function compile(
  script: Script,
  types: Map<string, ContentType>,
  locale: string
) {
  const { createMigrationParser } = await import("./migration-parser.js");
  const up = await script.load();
  const parse = createMigrationParser(
    ({ method, url }) => {
      const { pathname, searchParams } = new URL(
        url,
        "https://api.contentful.com"
      );
      if (
        method !== "GET" ||
        !["/content_types", "/locales"].includes(pathname)
      ) {
        throw new Error(
          "Only content type and field migrations are supported."
        );
      }
      const ids = searchParams.get("sys.id[in]")?.split(",");
      const items =
        pathname === "/locales"
          ? [{ code: locale }]
          : [...types.values()].filter(
              (type) => !ids || ids.includes(type.sys.id)
            );
      const offset = Number(searchParams.get("skip"));
      return {
        items: structuredClone(items.slice(offset, offset + 100)),
        total: items.length,
      };
    },
    { requestBatchSize: 100 }
  );
  const result = await parse(async (migration) => {
    await up(migration, structuredClone(types), contentfulModel());
  });
  const errors = [
    ...result.stepsValidationErrors,
    ...result.payloadValidationErrors,
    ...result.getValidationErrors(),
    ...result.getRuntimeErrors(),
  ];
  if (errors.length) {
    const reasons = errors.map(
      (error) =>
        z.object({ message: z.string() }).safeParse(error).data?.message ??
        "Invalid schema change"
    );
    throw new Error(`${script.key} failed validation. ${reasons.join(" ")}`);
  }
  const changes: Change[] = [];
  for (const batch of result.batches) {
    const requests = batch.requests.map((item) => request.parse(item));
    for (let index = 0; index < requests.length; index += 2) {
      const update = requests[index];
      const publish = requests[index + 1];
      const id = update?.url.split("/")[2];
      if (
        !update?.data ||
        !id ||
        id === ledgerId ||
        publish?.url !== `${update.url}/published`
      ) {
        throw new Error(`Unsupported schema operation in ${script.key}.`);
      }
      const previous = types.get(id);
      const { data } = update;
      if (previous) {
        checkFields(previous, data.fields);
      }
      changes.push({ data, id, previous });
      const version = (previous?.sys.version ?? 0) + 2;
      types.set(id, {
        ...data,
        sys: { id, publishedVersion: version - 1, version },
      });
    }
  }
  return {
    changes,
    preview: result.batches.map((batch) => batch.intent.toPlanMessage()),
  };
}
