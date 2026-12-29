import type { ContentProfile } from "@repo/cms-core";
import type { Effect } from "effect";
import type { Command } from "effect/cli";
import type { Payload } from "payload";

export type CmsOperationRunner<E, R> = (
  script: string,
  args: readonly string[],
  appDirectory: string
) => Effect.Effect<void, E, R>;

/** Selected Search recipes provide typed commands; the provider owns environment loading. */
export type CmsSearchCommandFactory = <E, R>(
  run: CmsOperationRunner<E, R>
) => Command.Command<
  "search",
  Record<string, never>,
  Record<string, never>,
  E,
  R
>;

export interface TenantImports {
  starters: readonly string[];
  resolve: (
    cms: Payload,
    slug: string,
    install: boolean
  ) => Promise<number | null>;
  starter: (profile: ContentProfile, slug: string) => ContentProfile;
}
