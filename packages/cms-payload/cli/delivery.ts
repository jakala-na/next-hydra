import { Effect, Schema } from "effect";
import { CliError } from "effect/cli";

import { databaseConnection } from "../keys";
import { contentTag } from "../lib/paths";

type Environment = Record<string, string | undefined>;
type Target = { url: URL; secret: string };

export function revalidationTarget(
  explicit: Environment,
  local: Environment
): Target | undefined {
  // A database override must never silently expire a different storefront or
  // send the local site's bearer token to an overridden URL.
  const source =
    databaseConnection(explicit) ||
    explicit.PAYLOAD_PUBLIC_URL ||
    explicit.REVALIDATION_SECRET
      ? explicit
      : local;
  const { PAYLOAD_PUBLIC_URL: origin, REVALIDATION_SECRET: secret } = source;
  if (!databaseConnection(source) || !origin || !secret || secret.length < 32) {
    return;
  }
  const url = URL.parse("/api/revalidate", origin);
  if (!url || url.username || url.password) {
    return;
  }
  const development =
    url.protocol === "http:" &&
    (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.hostname.endsWith(".localhost"));
  if (url.protocol !== "https:" && !development) {
    return;
  }
  return { url, secret };
}

const confirmation = Schema.decodeUnknownSync(
  Schema.Struct({
    revalidated: Schema.Literal(true),
    tags: Schema.Array(Schema.String),
  })
);

async function expireContent({ url, secret }: Target) {
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ tags: [contentTag] }),
  });
  if (
    !response.ok ||
    !confirmation(await response.json()).tags.includes(contentTag)
  ) {
    throw new Error("Web did not confirm revalidation");
  }
}

export const deliverImport = <A>(
  target: Target | undefined,
  deliveries: readonly (() => Promise<A>)[]
) =>
  Effect.gen(function* () {
    const [cache, ...search] = yield* Effect.promise(
      async () =>
        await Promise.allSettled([
          target && expireContent(target),
          ...deliveries.map(async (deliver) => await deliver()),
        ])
    );
    const errors: string[] = [];
    if (cache.status === "rejected") {
      errors.push(
        "Web did not confirm cache expiration. Check the deployment and revalidation secret, then rerun setup with --revalidate."
      );
    }
    if (search.some((result) => result.status === "rejected")) {
      errors.push("Check cms search status and retry with cms search index.");
    }
    if (errors.length) {
      return yield* new CliError.UserError({
        cause: undefined,
        userMessage: errors.join(" "),
      });
    }
  });
