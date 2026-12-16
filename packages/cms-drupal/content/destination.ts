import { execFile } from "node:child_process";
import {
  readFileSync,
  existsSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { resolve, join, basename } from "node:path";

import { ContentResource, installedContentModel } from "@repo/cms-core";
import type { ContentDestination } from "@repo/cms-core/migrations";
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
async function drush(
  appDirectory: string,
  transport: "ddev" | "drush",
  payload: unknown
): Promise<typeof ContentResource.Type> {
  const code = readFileSync(
    new URL("write.php", import.meta.url),
    "utf-8"
  ).replace(/^<\?php\s*/u, "");
  // DDEV's noninteractive exec does not reliably forward stdin to Drush.
  // The app directory is shared with its container; keep content out of argv.
  const temporary = mkdtempSync(join(resolve(appDirectory), ".cms-import-"));
  const script = join(temporary, "write.php");
  try {
    const input = Buffer.from(JSON.stringify(payload)).toString("base64");
    writeFileSync(
      script,
      `<?php\n${code.replace(
        "stream_get_contents(STDIN)",
        `base64_decode('${input}')`
      )}`,
      { mode: 0o600 }
    );
    return await new Promise<typeof ContentResource.Type>(
      (resolveResult, reject) => {
        const child = execFile(
          transport,
          [
            ...(transport === "ddev" ? ["exec", "--raw", "drush"] : []),
            "php:script",
            transport === "ddev" ? `${basename(temporary)}/write.php` : script,
          ],
          {
            cwd: resolve(appDirectory),
            maxBuffer: 2 * 1024 * 1024,
            timeout: 120_000,
          },
          (cause, stdout, stderr) => {
            if (cause) {
              reject(
                new Error(
                  `Drupal content command failed: ${stderr.trim().slice(0, 4000)}`
                )
              );
              return;
            }
            try {
              const output = stdout
                .trim()
                .split("\n")
                .reverse()
                .find((line) => line.startsWith('{"cmsContent":'));
              if (!output) {
                throw new Error("Drupal returned no content result.");
              }
              resolveResult(
                Schema.decodeUnknownSync(
                  Schema.Struct({ cmsContent: ContentResource })
                )(JSON.parse(output)).cmsContent
              );
            } catch (error) {
              reject(
                new Error("Invalid Drupal content result.", { cause: error })
              );
            }
          }
        );
        child.stdin?.end();
      }
    );
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}
export const prepareDrupalContent = (options: {
  appDirectory: string;
  transport: "ddev" | "drush";
  directory: string;
}) =>
  Effect.gen(function* () {
    const request = (payload: unknown) =>
      Effect.tryPromise({
        catch: (cause) =>
          new DestinationError({
            message:
              cause instanceof Error
                ? cause.message
                : "Drupal content write failed.",
          }),
        try: async () =>
          await drush(options.appDirectory, options.transport, payload),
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
      target: `drupal:${site.id}`,
      write: (
        task,
        profile,
        previous,
        dependencies = { assets: {}, categories: {} }
      ) =>
        Effect.gen(function* () {
          let upload: string | undefined;
          if (task.phase === "assets") {
            const { source } = profile.assets.find(
              (asset) => asset.key === task.sourceKey
            )!;
            if (!/^https?:\/\//u.test(source)) {
              upload = yield* Effect.try({
                catch: () =>
                  new DestinationError({
                    message: `Could not read content asset: ${source}`,
                  }),
                try: () =>
                  readFileSync(assetPath(options.directory, source)).toString(
                    "base64"
                  ),
              });
            }
          }
          const value = yield* request({
            dependencies,
            langcodes: drupalLangcodeByLocale,
            previous,
            profile,
            task,
            upload,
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
