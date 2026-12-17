import { execFile } from "node:child_process";
import {
  readFileSync,
  existsSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import { ContentResource, installedContentModel } from "@repo/cms-core";
import type { ContentDestination } from "@repo/cms-core/migrations";
import { assetPath, requiredItem } from "@repo/cms-core/profile";
import { Effect, Schema } from "effect";
import { DestinationError } from "migrate-sdk";

import { drupalLangcodeByLocale } from "../lib/locale";

// oxlint-disable-next-line typescript/strict-void-return -- Node gives execFile its own promisified form, which keeps the child process.
const execute = promisify(execFile);
const decodeCommandFailure = Schema.decodeUnknownSync(
  Schema.Struct({ stderr: Schema.String })
);
const decodeContentResult = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ cmsContent: ContentResource }))
);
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
  const temporary = mkdtempSync(
    path.join(path.resolve(appDirectory), ".cms-import-")
  );
  const script = path.join(temporary, "write.php");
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
    const command = execute(
      transport,
      [
        ...(transport === "ddev" ? ["exec", "--raw", "drush"] : []),
        "php:script",
        transport === "ddev" ? `${path.basename(temporary)}/write.php` : script,
      ],
      {
        cwd: path.resolve(appDirectory),
        maxBuffer: 2 * 1024 * 1024,
        timeout: 120_000,
      }
    );
    command.child.stdin?.end();
    const { stdout } = await command.catch((error: unknown) => {
      const { stderr } = decodeCommandFailure(error);
      throw new Error(
        `Drupal content command failed: ${stderr.trim().slice(0, 4000)}`
      );
    });
    // Drush may print notices around the result line.
    const [output] = stdout
      .slice(stdout.lastIndexOf('{"cmsContent":'))
      .split("\n");
    try {
      return decodeContentResult(output).cmsContent;
    } catch (error) {
      throw new Error("Invalid Drupal content result.", { cause: error });
    }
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
      write: (task, profile, previous, dependencies) =>
        Effect.gen(function* () {
          let upload: string | undefined;
          if (task.phase === "assets") {
            const { source } = requiredItem(
              profile.assets,
              (asset) => asset.key === task.sourceKey,
              `content asset ${task.sourceKey}`
            );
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
            dependencies: dependencies ?? { assets: {}, categories: {} },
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
