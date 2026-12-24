import { Effect, Schema } from "effect";
import type { Document } from "yaml";
import { parseDocument } from "yaml";

import { InvalidComposition } from "./errors.ts";
import { applicationPackagePatterns } from "./package-catalog.ts";

export const applicationIgnoreRules = `node_modules/
.next/
next-env.d.ts
.canvas/
.turbo/
.env
.env.*
!.env.example
*.tsbuildinfo
next-env.d.ts
.canvas/
packages/cms-*/gql/graphql-cache.d.ts
`;

// The registry item that brings an application its lint and format
// configuration, rule plugins and tool dependencies.
export const applicationLintItem = "application-lint";

export function normalizeApplicationName(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replaceAll(/[^a-z0-9._-]+/gu, "-")
      .replaceAll(/-+/gu, "-")
      .replace(/^[._-]+/u, "")
      .slice(0, 214)
      .replace(/[._-]+$/u, "") || "application"
  );
}

const RootManifest = Schema.fromJsonString(
  Schema.Struct({
    devDependencies: Schema.Record(Schema.String, Schema.String),
    engines: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    packageManager: Schema.optionalKey(Schema.String),
  })
);
const encodeJson = Schema.encodeEffect(
  Schema.fromJsonString(Schema.Unknown, { space: 2 })
);
const WorkspaceSettings = Schema.Struct({
  catalog: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  overrides: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  packages: Schema.Array(Schema.String),
  patchedDependencies: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.String)
  ),
});

const decodeDocument = Effect.fn("Composition.decodeDocument")(function* <A>(
  document: Document,
  target: string,
  schema: Schema.Decoder<A>
) {
  if (document.errors.length > 0) {
    return yield* new InvalidComposition({
      message: `Invalid YAML: ${target}`,
    });
  }
  const decode = yield* Effect.try({
    catch: () => new InvalidComposition({ message: `Invalid YAML: ${target}` }),
    try: () => Schema.decodeUnknownEffect(schema)(document.toJS()),
  });
  const data = yield* decode;
  return { data, document };
});

export const yamlDocument = Effect.fn("Composition.yamlDocument")(function* <A>(
  bytes: Uint8Array,
  target: string,
  schema: Schema.Decoder<A>
) {
  const document = yield* Effect.try({
    catch: () => new InvalidComposition({ message: `Invalid YAML: ${target}` }),
    try: () => parseDocument(new TextDecoder().decode(bytes)),
  });
  return yield* decodeDocument(document, target, schema);
});

export function applicationWorkspace(
  settings: Effect.Success<ReturnType<typeof readWorkspaceSettings>>,
  targets: ReadonlySet<string>,
  patches: ReadonlyMap<string, string>,
  patchVersions: ReadonlyMap<string, string>
) {
  settings.document.set(
    "packages",
    applicationPackagePatterns(settings.data.packages, targets)
  );
  // Source-only patch constraints must not reach unrelated selections.
  const overrides = new Map(Object.entries(settings.data.overrides ?? {}));
  for (const selector of Object.keys(settings.data.patchedDependencies ?? {})) {
    const at = selector.lastIndexOf("@");
    overrides.delete(at > 0 ? selector.slice(0, at) : selector);
  }
  for (const [name, version] of patchVersions) {
    overrides.set(name, version);
  }
  if (settings.data.overrides || overrides.size > 0) {
    settings.document.set("overrides", Object.fromEntries(overrides));
  }
  settings.document.set("patchedDependencies", Object.fromEntries(patches));
  return new TextEncoder().encode(settings.document.toString());
}

export const readWorkspaceSettings = (source: Uint8Array) =>
  yamlDocument(source, "pnpm-workspace.yaml", WorkspaceSettings);

export const applicationManifest = Effect.fn("Composition.applicationManifest")(
  function* (
    source: Uint8Array,
    name: string,
    browserTests: boolean,
    lint: boolean
  ) {
    const manifest = yield* Schema.decodeEffect(RootManifest)(
      new TextDecoder().decode(source)
    );
    if (!manifest.devDependencies.portless) {
      return yield* new InvalidComposition({
        message:
          "The source workspace must declare Portless in devDependencies",
      });
    }
    const devDependencies = {
      // A pinned --ref may supply its root tsc through this alias. Current
      // sources omit it and JSON serialization leaves the key out.
      "@typescript/native": manifest.devDependencies["@typescript/native"],
      portless: manifest.devDependencies.portless,
      turbo: manifest.devDependencies.turbo,
      typescript: "catalog:",
    };
    // The lint item declares the tools. Effect's type-aware rules need its
    // TypeScript and tsgolint builds; the patch is idempotent and runs with
    // each check instead of on install, because an install lifecycle script
    // would make every refresh reinstall.
    // Those rules also read files that packages and Next.js generate.
    const prepareLint =
      "effect-tsgo patch --typescript --oxlint && pnpm --recursive --if-present run typegen";
    const scripts = {
      build: "turbo run build",
      dev: "turbo run dev",
      format: lint ? `${prepareLint} && ultracite fix` : undefined,
      lint: lint ? `${prepareLint} && ultracite check` : undefined,
      test: "turbo run test",
      "test:e2e": browserTests ? "turbo run e2e" : undefined,
      "test:e2e:list": browserTests ? "turbo run e2e:list" : undefined,
      typecheck: "turbo run typecheck",
    };
    return new TextEncoder().encode(
      `${yield* encodeJson({
        devDependencies,
        engines: manifest.engines,
        name,
        packageManager: manifest.packageManager,
        private: true,
        scripts,
        // The lint and format configurations are ES modules.
        type: lint ? "module" : undefined,
      })}\n`
    );
  }
);
