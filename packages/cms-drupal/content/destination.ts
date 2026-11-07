import { execFile } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

import { ContentResource, installedContentModel } from "@repo/cms-core";
import type { CommerceReferences } from "@repo/cms-core";
import type {
  ContentDestination,
  ContentTask,
} from "@repo/cms-core/migrations";
import { assetPath } from "@repo/cms-core/profile";
import { Effect, Schema } from "effect";
import { DestinationError } from "migrate-sdk";

import { drupalLangcodeByLocale } from "../lib/locale";

export const drupalContentModel = () =>
  installedContentModel(
    existsSync(
      new URL(
        "../canvas-components/product-collection/component.yml",
        import.meta.url
      )
    )
  );
function drush(
  appDirectory: string,
  transport: "ddev" | "drush",
  payload: unknown
): Promise<unknown> {
  const code = readFileSync(
    new URL("./write.php", import.meta.url),
    "utf8"
  ).replace(/^<\?php\s*/u, "");
  return new Promise((accept, reject) => {
    const child = execFile(
      transport,
      [
        ...(transport === "ddev" ? ["exec", "--raw", "drush"] : []),
        "php:eval",
        code,
      ],
      {
        cwd: resolve(appDirectory),
        timeout: 120_000,
        maxBuffer: 2 * 1024 * 1024,
      },
      (cause, stdout, stderr) => {
        if (cause)
          return reject(
            new Error(
              "Drupal content command failed: " + stderr.trim().slice(-4000)
            )
          );
        try {
          const output = stdout
            .trim()
            .split("\n")
            .reverse()
            .find((line) => line.startsWith('{"cmsContent":'));
          if (!output) throw new Error("Drupal returned no content result.");
          accept(JSON.parse(output).cmsContent);
        } catch (cause) {
          reject(cause);
        }
      }
    );
    child.stdin!.on("error", reject).end(JSON.stringify(payload));
  });
}
export const prepareDrupalContent = (options: {
  appDirectory: string;
  transport: "ddev" | "drush";
  directory: string;
  references: CommerceReferences;
}) =>
  Effect.gen(function* () {
    const request = (payload: unknown) =>
      Effect.tryPromise({
        try: () => drush(options.appDirectory, options.transport, payload),
        catch: (cause) =>
          new DestinationError({
            message:
              cause instanceof Error
                ? cause.message
                : "Drupal content write failed.",
          }),
      });
    const identity = yield* request({ task: { phase: "identity" } });
    const site = yield* Schema.decodeUnknownEffect(
      Schema.Struct({ id: Schema.NonEmptyString })
    )(identity).pipe(
      Effect.mapError(
        () =>
          new DestinationError({ message: "Drupal returned no site identity." })
      )
    );
    const destination: ContentDestination = {
      target: "drupal:" + site.id,
      write: (task, profile, previous) =>
        Effect.gen(function* () {
          let upload: string | undefined;
          if (task.phase === "assets") {
            const source = profile.assets.find(
              (asset) => asset.key === task.sourceKey
            )!.source;
            if (!/^https?:\/\//u.test(source))
              upload = yield* Effect.try({
                try: () =>
                  readFileSync(assetPath(options.directory, source)).toString(
                    "base64"
                  ),
                catch: () =>
                  new DestinationError({
                    message: "Could not read content asset: " + source,
                  }),
              });
          }
          const value = yield* request({
            task,
            profile,
            previous,
            references: options.references,
            upload,
            langcodes: drupalLangcodeByLocale,
          });
          return yield* Schema.decodeUnknownEffect(ContentResource)(value).pipe(
            Effect.mapError(
              () =>
                new DestinationError({
                  message: "Drupal returned an invalid content identity.",
                })
            )
          );
        }),
    };
    return destination;
  });
