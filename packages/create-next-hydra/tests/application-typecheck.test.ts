import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";

import {
  prepareApplicationTypes,
  prepareWorkspaceGraphqlTypes,
  typecheckApplication,
  typecheckApplications,
} from "../src/application-typecheck.ts";

describe("Application type generation", () => {
  it.live("checks provider exports at their individual workspace paths", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const reference = path.join(root, "reference");
      const config = path.join(root, "tsconfig.json");
      const queries: string[] = [];
      for (const [name, field] of [
        ["cms-contentstack", "title"],
        ["commerce-shopify", "storeName"],
      ] as const) {
        const provider = path.join(root, "packages", name);
        const query = path.join(provider, "graphql.ts");
        const schema = path.join(
          reference,
          "packages",
          name,
          "gql/schema.graphql"
        );
        const generator = path.join(provider, "node_modules/.bin/gql.tada");
        yield* fs.makeDirectory(path.dirname(schema), { recursive: true });
        yield* fs.makeDirectory(path.dirname(generator), { recursive: true });
        const sdl = `type Query { ${field}: String }\n`;
        yield* fs.writeFileString(schema, sdl);
        yield* fs.writeFileString(
          query,
          `import type { Schema } from "./gql/graphql-env.d.ts"; export const value: Schema["${field}"] = "text";`
        );
        yield* fs.writeFileString(
          generator,
          `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const [, , command, , config, , output] = process.argv;
const { schema: schemaPath } = JSON.parse(fs.readFileSync(config, "utf8")).compilerOptions.plugins[0];
const schema = fs.readFileSync(schemaPath, "utf8");
const marker = path.join(path.dirname(schemaPath), "checked");
if (schema !== ${JSON.stringify(sdl)} || fs.realpathSync(path.dirname(config)) !== process.cwd()) process.exit(1);
if (command === "check") {
  fs.writeFileSync(marker, "");
} else if (command === "generate-output" && fs.existsSync(marker)) {
  fs.writeFileSync(output, "export type Schema = { ${field}: string };");
} else {
  process.exit(1);
}
`
        );
        yield* fs.chmod(generator, 0o755);
        queries.push(query);
      }
      yield* fs.writeFileString(config, JSON.stringify({ files: queries }));
      const graphql = yield* prepareWorkspaceGraphqlTypes(root, reference);
      expect(
        (yield* typecheckApplication(config, queries, graphql)).status
      ).toBe("checked");
      expect(graphql.declarations.size).toBe(2);
      for (const file of graphql.declarations.keys()) {
        expect(yield* fs.exists(file)).toBe(false);
      }
    }).pipe(Effect.provide(NodeServices.layer))
  );

  for (const application of ["web", "api", "admin"]) {
    for (const { exitCode, existingEnvironment } of [
      { existingEnvironment: false, exitCode: 0 },
      { existingEnvironment: true, exitCode: 0 },
      { existingEnvironment: true, exitCode: 1 },
    ]) {
      it.live(
        `preserves ${application} authoring files during typegen with exit code ${exitCode} and existing environment ${existingEnvironment}`,
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const root = yield* fs.makeTempDirectoryScoped();
            const destination = path.join(root, "workspace");
            const web = path.join(destination, "apps", application);
            const config = path.join(web, "next.config.ts");
            const next = path.join(web, "node_modules/.bin/next");
            yield* fs.makeDirectory(path.dirname(next), { recursive: true });
            yield* fs.writeFileString(config, "// original config\n");
            yield* fs.writeFileString(path.join(web, "package.json"), "{}");
            yield* fs.writeFileString(path.join(web, "tsconfig.json"), "{}");
            if (existingEnvironment) {
              yield* fs.writeFileString(
                path.join(web, "next-env.d.ts"),
                "// existing environment\n"
              );
            }
            yield* fs.makeDirectory(path.join(web, "app"));
            yield* fs.writeFileString(
              path.join(web, "app/page.tsx"),
              "export default function Page() { return null; }"
            );
            const encodedConfig = yield* Schema.encodeEffect(
              Schema.fromJsonString(Schema.String)
            )(config);
            const edited = "// saved by editor during typegen\n";
            const encodedEdit = yield* Schema.encodeEffect(
              Schema.fromJsonString(Schema.String)
            )(edited);
            yield* fs.writeFileString(
              next,
              `#!${process.execPath}
const fs = require("node:fs");
fs.writeFileSync(${encodedConfig}, ${encodedEdit});
fs.writeFileSync("tsconfig.json", "// automatically updated by Next\\n");
fs.mkdirSync(".next/types", { recursive: true });
fs.writeFileSync(".next/types/routes.d.ts", "// generated routes\\n");
fs.writeFileSync("next-env.d.ts", "// generated environment\\n");
process.exit(${exitCode});
`
            );
            yield* fs.chmod(next, 0o755);
            if (exitCode === 0) {
              yield* prepareApplicationTypes(destination);
              expect(
                yield* fs.readFileString(
                  path.join(web, ".next/types/routes.d.ts")
                )
              ).toBe("// generated routes\n");
              expect(
                yield* fs.readFileString(path.join(web, "next-env.d.ts"))
              ).toBe(
                existingEnvironment
                  ? "// existing environment\n"
                  : "// generated environment\n"
              );
            } else {
              expect(
                yield* prepareApplicationTypes(destination).pipe(Effect.flip)
              ).toMatchObject({ _tag: "ApplicationTaskFailed" });
            }
            expect(yield* fs.readFileString(config)).toBe(edited);
            if (existingEnvironment) {
              expect(
                yield* fs.readFileString(path.join(web, "next-env.d.ts"))
              ).toBe("// existing environment\n");
            }
            expect(
              yield* fs.readFileString(path.join(web, "tsconfig.json"))
            ).toBe("{}");
            expect(yield* fs.readDirectory(root)).toEqual(["workspace"]);
          }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
      );
    }
  }
});

describe("Application typechecking", () => {
  it.effect("defers only projects that import a CMS with pending types", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const adapter = path.join(root, "packages/cms-drupal/graphql.ts");
      const web = path.join(root, "web.json");
      const cli = path.join(root, "cli.json");
      const cliEntry = path.join(root, "cli.ts");
      yield* fs.makeDirectory(path.dirname(adapter), { recursive: true });
      yield* fs.writeFileString(
        adapter,
        'export type { introspection } from "./gql/graphql-env.d.ts";'
      );
      yield* fs.writeFileString(web, JSON.stringify({ files: [adapter] }));
      yield* fs.writeFileString(cli, JSON.stringify({ files: [cliEntry] }));
      yield* fs.writeFileString(cliEntry, "export const ready = true;");
      const cms = yield* prepareWorkspaceGraphqlTypes(root);
      expect(yield* typecheckApplications([web, cli], [adapter], cms)).toEqual(
        new Map([
          [web, "pending"],
          [cli, "checked"],
        ])
      );
      yield* fs.writeFileString(cliEntry, "export const ready: number = true;");
      const error = yield* typecheckApplications(
        [web, cli],
        [adapter],
        cms
      ).pipe(Effect.flip);
      expect(error.message).toContain("TS2322");
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "covers CLI-owned package templates and rejects uninspected files or semantic errors",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped();
        const installer = path.join(root, "packages/cms/installer.ts");
        const uninspected = path.join(root, "packages/cms/uninspected.ts");
        yield* fs.makeDirectory(path.dirname(installer), { recursive: true });
        yield* fs.writeFileString(
          installer,
          'export const installSearchApp: string = "installed";'
        );
        yield* fs.writeFileString(uninspected, "export const unused = true;");
        const config = yield* Schema.encodeEffect(
          Schema.fromJsonString(Schema.Unknown)
        )({
          compilerOptions: {
            module: "ESNext",
            moduleResolution: "Bundler",
            noCheck: true,
            strict: true,
            target: "ES2022",
            types: [],
          },
          files: ["index.ts"],
        });
        const projects: string[] = [];
        for (const directory of ["apps/web", "apps/cli"]) {
          const project = path.join(root, directory);
          yield* fs.makeDirectory(project, { recursive: true });
          const configFile = path.join(project, "tsconfig.json");
          yield* fs.writeFileString(configFile, config);
          yield* fs.writeFileString(
            path.join(project, "index.ts"),
            directory === "apps/cli"
              ? 'export { installSearchApp } from "../../packages/cms/installer";'
              : "export const web = true;"
          );
          projects.push(configFile);
        }
        yield* typecheckApplications(projects, [installer]);
        const coverageError = yield* typecheckApplications(projects, [
          installer,
          uninspected,
        ]).pipe(Effect.flip);
        expect(coverageError.message).toContain(
          `Typecheck did not inspect rendered template: ${uninspected}`
        );
        yield* fs.writeFileString(
          installer,
          "export const installSearchApp: string = 42;"
        );
        const semanticError = yield* typecheckApplications(projects, [
          installer,
        ]).pipe(Effect.flip);
        expect(semanticError.message).toContain("TS2322");
      }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("Next development route declarations", () => {
  it.live(
    "checks renamed routes with fresh types while preserving authored environment declarations",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped();
        const destination = path.join(root, "workspace");
        const web = path.join(destination, "apps/web");
        const next = path.join(web, "node_modules/.bin/next");
        const environment = path.join(web, "next-env.d.ts");
        const config = path.join(web, "tsconfig.json");
        const nextConfig = path.join(web, "next.config.ts");
        const page = path.join(web, "app/new/page.tsx");
        const devTypes = path.join(web, ".next/dev/types");
        yield* fs.makeDirectory(path.dirname(next), { recursive: true });
        yield* fs.makeDirectory(path.dirname(page), { recursive: true });
        yield* fs.makeDirectory(devTypes, { recursive: true });
        yield* fs.writeFileString(path.join(web, "package.json"), "{}");
        const originalNextConfig = "// authored Next configuration\n";
        yield* fs.writeFileString(nextConfig, originalNextConfig);
        const originalEnvironment =
          'import "./.next/dev/types/routes.d.ts";\nimport "./custom-env.d.ts";\n';
        yield* fs.writeFileString(environment, originalEnvironment);
        yield* fs.writeFileString(
          path.join(web, "custom-env.d.ts"),
          'export {}; declare global { type AuthoringToken = "preserved"; }'
        );
        const originalConfig = yield* Schema.encodeEffect(
          Schema.fromJsonString(Schema.Unknown)
        )({
          compilerOptions: {
            jsx: "preserve",
            module: "ESNext",
            moduleResolution: "Bundler",
            skipLibCheck: true,
            strict: true,
            target: "ES2022",
            types: [],
          },
          include: [
            "next-env.d.ts",
            "app/**/*.tsx",
            ".next/types/**/*.ts",
            ".next/dev/types/**/*.ts",
          ],
        });
        yield* fs.writeFileString(config, originalConfig);
        // The route constraints and validator imports mirror Next's generated
        // declarations. TypeScript enforces their real downstream contract.
        yield* fs.writeFileString(
          path.join(devTypes, "routes.d.ts"),
          'type AppRoutes = "/old"; export type { AppRoutes }; declare global { interface PageProps<AppRoute extends AppRoutes> { params: Promise<{}>; } }'
        );
        yield* fs.writeFileString(
          path.join(devTypes, "validator.ts"),
          'export type PreviousRoute = typeof import("../../../app/old/page.js");'
        );
        yield* fs.writeFileString(
          page,
          'export default function Page(props: PageProps<"/new">) { const token: AuthoringToken = "preserved"; return token; }'
        );
        const freshRoutes = yield* Schema.encodeEffect(
          Schema.fromJsonString(Schema.String)
        )(
          'type AppRoutes = "/new"; export type { AppRoutes }; declare global { interface PageProps<AppRoute extends AppRoutes> { params: Promise<{}>; } }'
        );
        yield* fs.writeFileString(
          next,
          `#!${process.execPath}
const fs = require("node:fs");
fs.mkdirSync(".next/types", { recursive: true });
fs.writeFileSync(".next/types/routes.d.ts", ${freshRoutes});
fs.writeFileSync("next-env.d.ts", 'import "./.next/types/routes.d.ts";');
`
        );
        yield* fs.chmod(next, 0o755);
        yield* prepareApplicationTypes(destination);
        yield* typecheckApplication(config, [page]);
        expect(yield* fs.readFileString(environment)).toBe(originalEnvironment);
        expect(yield* fs.readFileString(config)).toBe(originalConfig);
        expect(yield* fs.readFileString(nextConfig)).toBe(originalNextConfig);
        yield* fs.writeFileString(
          page,
          'export default function Page(props: PageProps<"/missing">) { return null; }'
        );
        const error = yield* typecheckApplication(config).pipe(Effect.flip);
        expect(error.message).toContain("TS2344");
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );
});
