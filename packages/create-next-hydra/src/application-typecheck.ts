import { randomUUID } from "node:crypto";

import { Effect, FileSystem, Path } from "effect";
import ts from "typescript";

import { InvalidComposition } from "./errors.ts";
import { workspaceGraphqlPackages } from "./initialization.ts";
import { executeLintCommand } from "./workspace-command.ts";

interface WorkspaceGraphqlTypes {
  readonly declarations: ReadonlyMap<string, string>;
  readonly pending: readonly string[];
}

/** Generate offline declarations from the named workspace's provider exports. */
export const prepareWorkspaceGraphqlTypes = Effect.fn(
  "Composition.prepareWorkspaceGraphqlTypes"
)(function* (destination: string, reference = destination) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const declarations = new Map<string, string>();
  const pending: string[] = [];
  for (const provider of workspaceGraphqlPackages) {
    const directory = path.join(destination, "packages", provider);
    const schema = path.join(
      reference,
      "packages",
      provider,
      "gql/schema.graphql"
    );
    const adapter = path.join(directory, "graphql.ts");
    const output = path.join(directory, "gql/graphql-env.d.ts");
    if (!(yield* fs.exists(adapter))) {
      continue;
    }
    if (!(yield* fs.exists(schema))) {
      if (!(yield* fs.exists(output))) {
        pending.push(adapter);
      }
      continue;
    }
    const declaration = yield* Effect.scoped(
      Effect.gen(function* () {
        const temporary = yield* fs.makeTempDirectoryScoped();
        const schemaCopy = path.join(temporary, "schema.graphql");
        const generated = path.join(temporary, "graphql-env.d.ts");
        yield* fs.copyFile(schema, schemaCopy);
        // gql.tada only checks files under the directory containing its config.
        const config = path.join(
          directory,
          `tsconfig.graphql-${randomUUID()}.json`
        );
        yield* Effect.acquireRelease(
          fs.writeFileString(
            config,
            JSON.stringify({
              extends: "./tsconfig.json",
              compilerOptions: {
                plugins: [{ name: "gql.tada/ts-plugin", schema: schemaCopy }],
              },
            }),
            { flag: "wx" }
          ),
          () => fs.remove(config, { force: true }).pipe(Effect.orDie)
        );
        const gql = path.join(directory, "node_modules/.bin/gql.tada");
        yield* executeLintCommand(
          directory,
          gql,
          ["check", "--tsconfig", config],
          [0],
          true
        );
        yield* executeLintCommand(directory, gql, [
          "generate-output",
          "--tsconfig",
          config,
          "--output",
          generated,
        ]);
        return yield* fs.readFileString(generated);
      })
    );
    declarations.set(output, declaration);
  }
  return { declarations, pending } satisfies WorkspaceGraphqlTypes;
});

/** Generate local provider and route declarations without contacting provider services. */
export const prepareApplicationTypes = Effect.fn(
  "Composition.prepareApplicationTypes"
)(function* (destination: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const canvas = path.join(
    destination,
    "packages/cms-drupal/scripts/generate-canvas-component-registry.mjs"
  );
  if (yield* fs.exists(canvas)) {
    yield* executeLintCommand(
      path.dirname(path.dirname(canvas)),
      process.execPath,
      [canvas]
    );
  }
  const apps = path.join(destination, "apps");
  const applications = (yield* fs.exists(apps))
    ? yield* fs.readDirectory(apps)
    : [];
  for (const application of applications) {
    const applicationRoot = path.join(destination, "apps", application);
    const config = path.join(applicationRoot, "next.config.ts");
    if (yield* fs.exists(config)) {
      yield* Effect.gen(function* () {
        // Next loads its config from the project directory. Isolate typegen so
        // its service-free config and automatic config edits never touch source.
        const temporary = yield* fs.makeTempDirectoryScoped({
          directory: path.dirname(destination),
          prefix: ".typegen-",
        });
        const project = path.join(temporary, "apps", application);
        yield* fs.makeDirectory(project, { recursive: true });
        for (const input of [
          "package.json",
          "tsconfig.json",
          "next-env.d.ts",
          "app",
          "pages",
          "src",
        ]) {
          const source = path.join(applicationRoot, input);
          if (yield* fs.exists(source)) {
            yield* fs.copy(source, path.join(project, input));
          }
        }
        yield* fs.symlink(
          path.join(applicationRoot, "node_modules"),
          path.join(project, "node_modules")
        );
        const packages = path.join(destination, "packages");
        if (yield* fs.exists(packages)) {
          yield* fs.symlink(packages, path.join(temporary, "packages"));
        }
        const nextConfig = path.join(project, "next.config.ts");
        if (
          yield* fs.exists(
            path.join(applicationRoot, "node_modules/@repo/next-config")
          )
        ) {
          yield* fs.writeFileString(
            nextConfig,
            'export { baseConfig as default } from "@repo/next-config";\n'
          );
        } else {
          // A self-contained application such as Merchant Center owns its
          // compiler and route settings.
          yield* fs.copyFile(config, nextConfig);
        }
        yield* executeLintCommand(
          project,
          path.join(applicationRoot, "node_modules/.bin/next"),
          ["typegen"]
        );
        yield* fs.makeDirectory(path.join(applicationRoot, ".next"), {
          recursive: true,
        });
        yield* fs.copy(
          path.join(project, ".next/types"),
          path.join(applicationRoot, ".next/types"),
          { overwrite: true }
        );
        const environment = path.join(applicationRoot, "next-env.d.ts");
        if (!(yield* fs.exists(environment))) {
          yield* fs.writeFile(
            environment,
            yield* fs.readFile(path.join(project, "next-env.d.ts")),
            { flag: "wx" }
          );
        }
      }).pipe(Effect.scoped);
    }
  }
});

export const typecheckApplication = Effect.fn(
  "Composition.typecheckApplication"
)(function* (
  configFile: string,
  expectedFiles: readonly string[] = [],
  graphql?: WorkspaceGraphqlTypes
) {
  const path = yield* Path.Path;
  const { diagnostics, inspected, status } = yield* Effect.try({
    catch: (error) => new InvalidComposition({ message: String(error) }),
    try: () => {
      const config = ts.readConfigFile(configFile, (file) =>
        ts.sys.readFile(file)
      );
      const parsed = ts.parseJsonConfigFileContent(
        config.config ?? {},
        ts.sys,
        path.dirname(configFile),
        { incremental: false, noCheck: false, noEmit: true },
        configFile
      );
      const errors = [
        ...(config.error ? [config.error] : []),
        ...parsed.errors,
      ];
      const project = path.resolve(path.dirname(configFile));
      const host = ts.createCompilerHost(parsed.options);
      const generatedRoutes = path.join(project, ".next/types/routes.d.ts");
      const hasGeneratedRoutes = host.fileExists(generatedRoutes);
      const devTypes = path.join(project, ".next/dev/types") + path.sep;
      const environment = path.join(project, "next-env.d.ts");
      const readFile = host.readFile.bind(host);
      const fileExists = host.fileExists.bind(host);
      const directoryExists = host.directoryExists?.bind(host);
      const generatedDirectories = new Set(
        [...(graphql?.declarations.keys() ?? [])].map(path.dirname)
      );
      const staleCache = (file: string) =>
        path.basename(file) === "graphql-cache.d.ts" &&
        generatedDirectories.has(path.dirname(path.resolve(file)));
      host.directoryExists = (directory) =>
        generatedDirectories.has(path.resolve(directory)) ||
        Boolean(directoryExists?.(directory));
      host.fileExists = (file) =>
        !staleCache(file) &&
        (Boolean(graphql?.declarations.has(path.resolve(file))) ||
          fileExists(file));
      // Use the reference schema's declarations instead of local query caches.
      host.readFile = (file) => {
        const absolute = path.resolve(file);
        const content = graphql?.declarations.get(absolute) ?? readFile(file);
        return hasGeneratedRoutes && absolute === environment
          ? content?.replaceAll("./.next/dev/types/", "./.next/types/")
          : content;
      };
      const program = ts.createProgram({
        host,
        options: parsed.options,
        projectReferences: parsed.projectReferences,
        rootNames: parsed.fileNames.filter(
          (file) =>
            !staleCache(file) &&
            (!hasGeneratedRoutes || !path.resolve(file).startsWith(devTypes))
        ),
      });
      const inspected = new Set(
        program.getSourceFiles().map((file) => path.resolve(file.fileName))
      );
      for (const file of expectedFiles) {
        if (!inspected.has(path.resolve(file))) {
          throw new Error(
            `Typecheck did not inspect rendered template: ${file}`
          );
        }
      }
      const pending = graphql?.pending.some((adapter) =>
        inspected.has(adapter)
      );
      errors.push(
        ...(pending
          ? [
              ...program.getOptionsDiagnostics(),
              ...program.getGlobalDiagnostics(),
              ...program.getSyntacticDiagnostics(),
            ]
          : ts.getPreEmitDiagnostics(program))
      );
      return {
        diagnostics: ts.formatDiagnostics(errors, {
          getCanonicalFileName: (file) => file,
          getCurrentDirectory: () => path.dirname(configFile),
          getNewLine: () => "\n",
        }),
        inspected,
        status: pending ? ("pending" as const) : ("checked" as const),
      };
    },
  });
  if (diagnostics.length > 0) {
    return yield* new InvalidComposition({
      message: `${configFile}\n${diagnostics}`,
    });
  }
  return { inspected, status };
});

/** Require every rendered template to be checked by at least one application. */
export const typecheckApplications = Effect.fn(
  "Composition.typecheckApplications"
)(function* (
  configFiles: readonly string[],
  expectedFiles: readonly string[],
  graphql?: WorkspaceGraphqlTypes
) {
  const path = yield* Path.Path;
  const inspected = new Set<string>();
  const statuses = new Map<string, "checked" | "pending">();
  for (const configFile of configFiles) {
    const result = yield* typecheckApplication(configFile, [], graphql);
    statuses.set(configFile, result.status);
    for (const file of result.inspected) {
      inspected.add(file);
    }
  }
  for (const file of expectedFiles) {
    if (!inspected.has(path.resolve(file))) {
      return yield* new InvalidComposition({
        message: `Typecheck did not inspect rendered template: ${file}`,
      });
    }
  }
  return statuses;
});
