import { createHash } from "node:crypto";
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import { Console, Effect, Schema } from "effect";
import { CliError, Command, Flag } from "effect/cli";

export class RedirectThemeError extends Schema.TaggedError<RedirectThemeError>()(
  "RedirectThemeError",
  { message: Schema.String }
) {}

const directories = [
  "assets",
  "config",
  "layout",
  "locales",
  "sections",
  "snippets",
  "templates",
];
const receiptName = ".redirect-theme-receipt.json";
const isMissingFile = Schema.is(
  Schema.Struct({ code: Schema.Literal("ENOENT") })
);
const exists = async (file: string) =>
  await lstat(file).then(
    () => true,
    (error: unknown) => {
      if (isMissingFile(error)) {
        return false;
      }
      throw error;
    }
  );
const isThemeSettings = Schema.is(
  Schema.Struct({ current: Schema.Record(Schema.String, Schema.Unknown) })
);
const inside = (parent: string, child: string) =>
  child === parent || child.startsWith(parent + path.sep);

const ThemeReceipt = Schema.Struct({
  origin: Schema.String,
  output: Schema.String,
  outputDigest: Schema.String,
  source: Schema.String,
  sourceDigest: Schema.String,
});
const hasSettings = Schema.is(
  Schema.Struct({
    settings: Schema.Array(
      Schema.Struct({ id: Schema.optionalKey(Schema.Unknown) })
    ),
  })
);

async function themeDirectories(theme: string): Promise<string[]> {
  const present = await Promise.all(
    directories.map(async (name) => await exists(path.join(theme, name)))
  );
  return directories.filter((_, index) => present[index]);
}

async function listFiles(theme: string, directory: string): Promise<string[]> {
  const entries = await readdir(path.join(theme, directory), {
    withFileTypes: true,
  });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const file = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error("Theme sources must not contain symbolic links.");
      }
      if (entry.isDirectory()) {
        return await listFiles(theme, file);
      }
      return entry.isFile() ? [file] : [];
    })
  );
  return files.flat();
}

async function digest(theme: string): Promise<string> {
  const names = await themeDirectories(theme);
  const files = await Promise.all(
    names.map(async (name) => await listFiles(theme, name))
  );
  const contents = await Promise.all(
    files
      .flat()
      // eslint-disable-next-line unicorn/no-array-sort -- This sorts a fresh copy, and packages target ES2022.
      .sort()
      .map(
        async (file) => [file, await readFile(path.join(theme, file))] as const
      )
  );
  const hash = createHash("sha256");
  for (const [file, content] of contents) {
    hash.update(file).update("\0").update(content).update("\0");
  }
  return hash.digest("hex");
}

/** Prepare a separate theme copy. Publishing remains Shopify CLI's operation. */
export const prepareRedirectTheme = (options: {
  readonly source: string;
  readonly output: string;
  readonly origin: string;
  readonly dryRun: boolean;
}) =>
  Effect.tryPromise({
    catch: (error) =>
      new RedirectThemeError({
        message:
          error instanceof Error && !("code" in error)
            ? error.message
            : "Could not prepare the redirect theme. Check source files and output permissions.",
      }),
    try: async () => {
      const origin = new URL(options.origin);
      if (
        origin.protocol !== "https:" ||
        origin.username ||
        origin.password ||
        origin.port ||
        origin.pathname !== "/" ||
        origin.search ||
        origin.hash
      ) {
        throw new Error(
          "Use the storefront HTTPS origin without a path, credentials or non-default port."
        );
      }
      const source = path.resolve(options.source);
      const output = path.resolve(options.output);
      if (inside(source, output) || inside(output, source)) {
        throw new Error("Use separate source and output theme directories.");
      }
      const schema: unknown = JSON.parse(
        await readFile(
          path.join(source, "config/settings_schema.json"),
          "utf-8"
        )
      );
      if (
        !Array.isArray(schema) ||
        !schema.some(
          (group: unknown) =>
            hasSettings(group) &&
            group.settings.some(({ id }) => id === "storefront_hostname")
        )
      ) {
        throw new Error(
          "The redirect theme must expose the storefront_hostname setting."
        );
      }
      await readFile(path.join(source, "layout/theme.liquid"));
      const sourceDigest = await digest(source);
      const identity = { origin: origin.origin, output, source, sourceDigest };
      if (await exists(output)) {
        const saved = await Schema.decodePromise(
          Schema.fromJsonString(ThemeReceipt)
        )(await readFile(path.join(output, receiptName), "utf-8"));
        if (
          saved.source !== source ||
          saved.sourceDigest !== sourceDigest ||
          saved.origin !== origin.origin ||
          saved.output !== output ||
          saved.outputDigest !== (await digest(output))
        ) {
          throw new Error(
            "The output belongs to another theme revision or was changed. Reconcile it or choose a new output directory."
          );
        }
        return { ...saved, dryRun: options.dryRun, idempotent: true };
      }
      if (options.dryRun) {
        return { ...identity, dryRun: true };
      }
      await mkdir(path.dirname(output), { recursive: true });
      const staging = await mkdtemp(
        path.join(path.dirname(output), ".redirect-theme-")
      );
      try {
        const names = await themeDirectories(source);
        await Promise.all(
          names.map(async (name) => {
            await cp(path.join(source, name), path.join(staging, name), {
              errorOnExist: true,
              force: false,
              recursive: true,
            });
          })
        );
        const settingsFile = path.join(staging, "config/settings_data.json");
        const settings: unknown = (await exists(settingsFile))
          ? JSON.parse(await readFile(settingsFile, "utf-8"))
          : { current: {} };
        if (!isThemeSettings(settings)) {
          throw new Error("Theme current settings must be an object.");
        }
        const updated = {
          ...settings,
          current: {
            ...settings.current,
            storefront_hostname: origin.hostname,
          },
        };
        await writeFile(settingsFile, `${JSON.stringify(updated, null, 2)}\n`);
        const receipt = { ...identity, outputDigest: await digest(staging) };
        await writeFile(
          path.join(staging, receiptName),
          `${JSON.stringify(receipt, null, 2)}\n`
        );
        await rename(staging, output);
        return { ...receipt, dryRun: false };
      } finally {
        await rm(staging, { force: true, recursive: true });
      }
    },
  });

export const createRedirectThemeCommand = () =>
  Command.make("redirect-theme").pipe(
    Command.withDescription(
      "Prepare a redirect theme for publishing with Shopify CLI"
    ),
    Command.withSubcommands([
      Command.make(
        "prepare",
        {
          dryRun: Flag.Boolean("dry-run").pipe(Flag.withDefault(false)),
          origin: Flag.String("origin").pipe(
            Flag.withDescription("Public HTTPS frontend origin")
          ),
          output: Flag.String("output").pipe(
            Flag.withDescription("New directory for the configured theme copy")
          ),
          source: Flag.String("source").pipe(
            Flag.withDescription(
              "Local checkout of the redirect theme; pin its Git revision before use"
            )
          ),
        },
        (options) =>
          prepareRedirectTheme(options).pipe(
            Effect.flatMap((receipt) => Console.log(JSON.stringify(receipt))),
            Effect.mapError(
              (error) =>
                new CliError.UserError({
                  cause: undefined,
                  userMessage: error.message,
                })
            )
          )
      ),
    ])
  );
