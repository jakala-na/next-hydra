import { NodeTerminal } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import {
  Deferred,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  PlatformError,
  Ref,
  Schema,
  Stdio,
} from "effect";
import { Command } from "effect/cli";
import { ChildProcessSpawner } from "effect/process";
import { TestConsole } from "effect/testing";
import { afterEach, beforeEach, describe, vi } from "vitest";

import { command } from "../src/commands.ts";
import { Workspaces } from "../src/workspaces.ts";
import {
  memoryWorkspace,
  memoryWorkspaceServices,
} from "./fixtures/memory-workspace.ts";
import {
  installedApplication,
  packageManager,
} from "./fixtures/package-manager.ts";

describe("dependency synchronization", () => {
  const root = "/source/workspaces/configured-site";
  // Keep real user/npm-run configuration out of controlled process tests.
  beforeEach(() => {
    for (const name of Object.keys(process.env)) {
      if (
        name.toLowerCase().startsWith("npm_config_") ||
        name.toLowerCase().startsWith("pnpm_")
      ) {
        vi.stubEnv(name, undefined);
      }
    }
  });
  afterEach(() => vi.unstubAllEnvs());
  const named = Workspaces.pipe(
    Effect.flatMap((api) =>
      api.named({ name: "configured-site", sourceRoot: "/source" })
    )
  );
  const installed = installedApplication(root);
  const processes = Layer.effect(
    ChildProcessSpawner.ChildProcessSpawner,
    packageManager(() => installed)
  );

  for (const protocol of ["file", "link", "portal"]) {
    it.effect(
      `reconciles ${protocol} dependencies referenced by inherited settings`,
      () =>
        Effect.gen(function* () {
          let installs = 0;
          const trackedProcesses = Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(() =>
              Effect.sync(() => {
                installs += 1;
              }).pipe(Effect.andThen(installed))
            )
          );
          const layer = yield* memoryWorkspace("application", {
            processes: trackedProcesses,
          });
          yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            yield* fs.makeDirectory("/external/next", { recursive: true });
            yield* fs.writeFileString("/external/next/index.js", "original");
            const override = `${protocol}:/external/next`;
            yield* fs.writeFileString(
              "/pnpm-workspace.yaml",
              `overrides:\n  next: ${override}\n`
            );
            vi.stubEnv(
              "pnpm_config_overrides",
              JSON.stringify({ next: override })
            );
            const workspace = yield* named;
            yield* workspace.sync({});
            expect(installs).toBe(1);
            yield* fs.writeFileString("/external/next/index.js", "changed");
            expect((yield* workspace.check).ready).toBeTruthy();
            yield* workspace.sync({});
            expect(installs).toBe(2);
          }).pipe(Effect.provide(layer));
        })
    );
  }

  for (const patch of [
    { path: "/external/next.patch", reference: "/external/next.patch" },
    { path: "/source/workspaces/shared.patch", reference: "../shared.patch" },
  ]) {
    it.effect(`tracks patch contents behind inherited ${patch.reference}`, () =>
      Effect.gen(function* () {
        const install = vi.fn<() => typeof installed>(() => installed);
        const layer = yield* memoryWorkspace("application", {
          processes: Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(install)
          ),
        });
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* fs.makeDirectory("/external", { recursive: true });
          yield* fs.writeFileString(patch.path, "original patch");
          yield* fs.writeFileString(
            "/pnpm-workspace.yaml",
            `patchedDependencies:\n  next@16.3.1: ${patch.reference}\n`
          );
          vi.stubEnv(
            "pnpm_config_patched_dependencies",
            JSON.stringify({ "next@16.3.1": patch.reference })
          );
          const workspace = yield* named;
          yield* workspace.sync({});
          yield* workspace.sync({});
          expect(install).toHaveBeenCalledOnce();
          yield* fs.writeFileString(patch.path, "changed patch");
          expect((yield* workspace.check).ready).toBeTruthy();
          yield* workspace.sync({});
          expect(install).toHaveBeenCalledTimes(2);
          yield* workspace.sync({});
          expect(install).toHaveBeenCalledTimes(2);
          yield* fs.remove(patch.path);
          yield* workspace.sync({});
          expect(install).toHaveBeenCalledTimes(3);
        }).pipe(Effect.provide(layer));
      })
    );
  }

  it.effect(
    "reconciles changed settings even when they match an ancestor",
    () =>
      Effect.gen(function* () {
        const install = vi.fn<() => typeof installed>(() => installed);
        const layer = yield* memoryWorkspace("application", {
          processes: Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(install)
          ),
        });
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const workspace = yield* named;
          yield* workspace.sync({});
          yield* workspace.sync({});
          expect(install).toHaveBeenCalledOnce();
          yield* fs.writeFileString(
            "/pnpm-workspace.yaml",
            "overrides:\n  next: 99.0.0\n"
          );
          vi.stubEnv(
            "pnpm_config_overrides",
            JSON.stringify({ next: "99.0.0" })
          );
          expect((yield* workspace.check).ready).toBeTruthy();
          yield* workspace.sync({});
          expect(install).toHaveBeenCalledTimes(2);
          const receipt = yield* fs.readFileString(
            `${root}/.workspace-composition.json`
          );
          expect(receipt).not.toContain("99.0.0");
          vi.stubEnv("pnpm_config_overrides", undefined);
          yield* workspace.sync({});
          expect(install).toHaveBeenCalledTimes(3);
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect(
    "recognizes inherited pnpm configuration but rejects overrides",
    () =>
      Effect.gen(function* () {
        const install = vi.fn<() => typeof installed>(() => installed);
        const layer = yield* memoryWorkspace("application", {
          processes: Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(install)
          ),
        });
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          vi.stubEnv("PNPM_SCRIPT_SRC_DIR", "/source/packages/cli");
          vi.stubEnv(
            "npm_config_user_agent",
            "pnpm/12.16.1 npm/? node/? darwin arm64"
          );
          vi.stubEnv(
            "npm_config_node_gyp",
            "/pnpm/dist/node_modules/node-gyp/bin/node-gyp.js"
          );
          vi.stubEnv("pnpm_config_verify_deps_before_run", "false");
          yield* fs.makeDirectory("/source/patches", { recursive: true });
          yield* fs.writeFileString(
            "/source/patches/unselected.patch",
            "original patch"
          );
          vi.stubEnv("pnpm_config_registry", "https://registry.npmjs.org/");
          vi.stubEnv("pnpm_config__jsr_registry", "https://npm.jsr.io/");
          vi.stubEnv("pnpm_config_frozen_lockfile", "");
          vi.stubEnv(
            "pnpm_config_catalog",
            JSON.stringify({
              next: "16.3.1",
              typescript: "npm:@typescript/typescript6@6.0.2",
            })
          );
          vi.stubEnv(
            "pnpm_config_patched_dependencies",
            JSON.stringify({
              "unselected@1.0.0": "/source/patches/unselected.patch",
            })
          );
          yield* (yield* named).sync({});
          yield* (yield* named).sync({});
          expect(install).toHaveBeenCalledOnce();
          vi.stubEnv("pnpm_config_catalog", JSON.stringify({ next: "99.0.0" }));
          expect(yield* (yield* named).check).toMatchObject({ ready: true });
          yield* (yield* named).sync({});
          expect(install).toHaveBeenCalledTimes(2);
          vi.stubEnv("pnpm_config_catalog", undefined);
          vi.stubEnv("pnpm_config_registry", "https://registry.example.test/");
          yield* (yield* named).sync({});
          expect(install).toHaveBeenCalledTimes(3);
          const receipt = yield* fs.readFileString(
            `${root}/.workspace-composition.json`
          );
          expect(receipt).not.toContain("registry.example.test");
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect("rejects an inherited patch changed during installation", () =>
    Effect.gen(function* () {
      const patch = "/external/next.patch";
      const layer = yield* memoryWorkspace("application", {
        processes: Layer.effect(
          ChildProcessSpawner.ChildProcessSpawner,
          packageManager(() =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              yield* fs.writeFileString(patch, "changed during install");
              return yield* installed;
            }).pipe(Effect.orDie)
          )
        ),
      });
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.makeDirectory("/external", { recursive: true });
        yield* fs.writeFileString(patch, "original patch");
        yield* fs.writeFileString(
          "/pnpm-workspace.yaml",
          `patchedDependencies:\n  next@16.3.1: ${patch}\n`
        );
        vi.stubEnv(
          "pnpm_config_patched_dependencies",
          JSON.stringify({ "next@16.3.1": patch })
        );
        expect(yield* (yield* named).sync({}).pipe(Effect.flip)).toMatchObject({
          _tag: "DependencyInstallationFailed",
          phase: "inputs",
        });
        const receipt = yield* Schema.decodeEffect(
          Schema.fromJsonString(Schema.JsonObject)
        )(yield* fs.readFileString(`${root}/.workspace-composition.json`));
        expect(receipt.installation).toBeNull();
      }).pipe(Effect.provide(layer));
    })
  );

  it.effect(
    "installs with workspace settings instead of parent pnpm lifecycle settings",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("npm_config_catalog", '{"parent":"1.0.0"}');
        vi.stubEnv("npm_config_overrides", '{"parent":"2.0.0"}');
        vi.stubEnv(
          "npm_config_patched_dependencies",
          '{"parent":"../parent.patch"}'
        );
        vi.stubEnv("npm_config_frozen_lockfile", "true");
        vi.stubEnv("npm_config_node_gyp", "/parent/node-gyp.js");
        vi.stubEnv("npm_config_registry", "https://registry.npmjs.org/");
        let launches = 0;
        const isolated = Layer.effect(
          ChildProcessSpawner.ChildProcessSpawner,
          Effect.gen(function* () {
            const delegate = yield* packageManager(() => installed);
            return ChildProcessSpawner.make((operation) => {
              if (operation._tag === "StandardCommand") {
                launches += 1;
                for (const name of [
                  "catalog",
                  "overrides",
                  "patched_dependencies",
                  "frozen_lockfile",
                  "node_gyp",
                ]) {
                  expect(operation.options.env).not.toHaveProperty(
                    `npm_config_${name}`
                  );
                }
                expect(operation.options.env?.npm_config_registry).toBe(
                  "https://registry.npmjs.org/"
                );
              }
              return delegate.spawn(operation);
            });
          })
        );
        const layer = yield* memoryWorkspace("application", {
          processes: isolated,
        });
        yield* Effect.gen(function* () {
          yield* (yield* named).sync({});
          expect(yield* (yield* named).check).toMatchObject({ ready: true });
          expect(launches).toBeGreaterThan(0);
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect(
    "records bounded pnpm settings and reinstalls only when they change",
    () =>
      Effect.gen(function* () {
        const install = vi.fn<() => typeof installed>(() => installed);
        const layer = yield* memoryWorkspace("application", {
          processes: Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(install)
          ),
        });
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* fs.writeFileString(
            "/source/.npmrc",
            "//registry.npmjs.org/:_authToken=bounded-first-token\nallow-scripts=esbuild,sharp\n"
          );
          vi.stubEnv("npm_config_store_dir", "/local/pnpm-store");
          vi.stubEnv("PNPM_SCRIPT_SRC_DIR", "/source/packages/cli");
          yield* (yield* named).sync({});
          const installationCounts = [install.mock.calls.length];
          vi.stubEnv("PNPM_SCRIPT_SRC_DIR", "/source");
          yield* (yield* named).sync({});
          installationCounts.push(install.mock.calls.length);
          const receipt = yield* fs.readFileString(
            `${root}/.workspace-composition.json`
          );
          expect(receipt).not.toContain("bounded-first-token");
          yield* fs.writeFileString(
            "/source/.npmrc",
            "//registry.npmjs.org/:_authToken=bounded-rotated-token\nallow-scripts=esbuild,sharp\n"
          );
          yield* (yield* named).sync({});
          installationCounts.push(install.mock.calls.length);
          yield* fs.writeFileString("/source/.npmrc", "allow-scripts=sharp\n");
          yield* (yield* named).sync({});
          installationCounts.push(install.mock.calls.length);
          vi.stubEnv("npm_config_store_dir", "/local/another-store");
          yield* (yield* named).sync({});
          installationCounts.push(install.mock.calls.length);
          expect(installationCounts).toEqual([1, 1, 1, 2, 3]);
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect(
    "keeps installed dependencies current across credential rotation but reconciles registry configuration",
    () =>
      Effect.gen(function* () {
        const layer = yield* memoryWorkspace("application", { processes });
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const configuration = "/source/.npmrc";
          yield* fs.writeFileString(
            configuration,
            "# Registry login\n//registry.npmjs.org/:_authToken=first-test-token\n"
          );
          yield* (yield* named).sync({});
          const receipt = yield* fs.readFileString(
            `${root}/.workspace-composition.json`
          );
          expect(receipt).not.toContain("first-test-token");
          yield* fs.writeFileString(
            configuration,
            "//registry.npmjs.org/:_authToken=rotated-test-token\n"
          );
          expect(yield* (yield* named).check).toMatchObject({
            ready: true,
          });
          expect(
            yield* fs.readFileString(`${root}/.workspace-composition.json`)
          ).toBe(receipt);

          yield* fs.writeFileString(
            configuration,
            "//registry.npmjs.org/:_authToken=rotated-test-token\nregistry=https://registry.example.test\n"
          );
          expect(yield* (yield* named).check).toMatchObject({
            ready: true,
          });
          const failedInstaller = Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(() => Effect.succeed(9))
          );
          expect(
            yield* named.pipe(
              Effect.flatMap((workspace) => workspace.sync({})),
              Effect.provide(memoryWorkspaceServices([], failedInstaller)),
              Effect.flip
            )
          ).toMatchObject({
            _tag: "DependencyInstallationFailed",
            phase: "exit",
          });
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect(
    "keeps CLI Check current with unrelated local files and missing dependencies",
    () =>
      Effect.gen(function* () {
        const layer = yield* memoryWorkspace("application", { processes });
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* (yield* named).sync({});
          yield* fs.writeFileString(`${root}/notes.md`, "Local scratch notes");
          yield* fs.makeDirectory(`${root}/apps/web/local-build`, {
            recursive: true,
          });
          yield* fs.writeFileString(
            `${root}/apps/web/local-build/output.data`,
            "Generated by a local tool"
          );
          const check = Command.runWith(command("/source"), {
            version: "0.3.0",
          })(["compose", "configured-site", "--check"]).pipe(
            Effect.provide([
              memoryWorkspaceServices(),
              NodeTerminal.layer,
              Stdio.layerTest({}),
            ]),
            Effect.provideService(
              ChildProcessSpawner.ChildProcessSpawner,
              ChildProcessSpawner.make(() =>
                Effect.die(new Error("Unexpected process during Check"))
              )
            )
          );
          yield* check;
          expect((yield* TestConsole.logLines).join("\n")).toContain(
            "configured-site: current."
          );
          const manifest = `${root}/apps/web/node_modules/next/package.json`;
          yield* fs.remove(manifest);
          yield* fs.makeDirectory(manifest);
          yield* check;
          expect((yield* fs.stat(manifest)).type).toBe("Directory");
        }).pipe(Effect.provide([layer, TestConsole.layer]));
      })
  );

  it.effect(
    "recognizes pnpm normalization but reports a new dependency declaration as a file update",
    () =>
      Effect.gen(function* () {
        const layer = yield* memoryWorkspace("application", {
          processes: Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(() =>
              Effect.gen(function* () {
                const fs = yield* FileSystem.FileSystem;
                const lock = yield* fs.readFileString(`${root}/pnpm-lock.yaml`);
                yield* fs.writeFileString(
                  `${root}/pnpm-lock.yaml`,
                  `${lock}\n# normalized by installer\n`
                );
                return yield* installed;
              }).pipe(Effect.orDie)
            )
          ),
        });
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* (yield* named).sync({});
          const check = named.pipe(
            Effect.flatMap((workspace) => workspace.check),
            Effect.provide(memoryWorkspaceServices())
          );
          const lock = yield* fs.readFile(`${root}/pnpm-lock.yaml`);
          expect(yield* check).toMatchObject({
            changes: [],
            ready: true,
          });
          const manifest = yield* fs.readFileString(
            "/source/apps/web/package.json"
          );
          yield* fs.writeFileString(
            "/source/apps/web/package.json",
            manifest.replace('"next": "catalog:"', '"next": "16.3.2"')
          );
          const changed = yield* check;
          expect(changed.ready).toBeFalsy();
          expect(changed.changes).toContainEqual({
            kind: "update",
            target: "apps/web/package.json",
          });
          expect(yield* fs.readFile(`${root}/pnpm-lock.yaml`)).toEqual(lock);
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect(
    "checks component freshness independently of installed dependencies",
    () =>
      Effect.gen(function* () {
        const layer = yield* memoryWorkspace("application", { processes });
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* (yield* named).sync({});
          const check = named.pipe(
            Effect.flatMap((workspace) => workspace.check),
            Effect.provide(memoryWorkspaceServices())
          );
          expect(yield* check).toMatchObject({
            changes: [],
            ready: true,
          });
          const template = yield* fs.readFileString(
            "/source/layout.template.tsx"
          );
          yield* fs.writeFileString(
            "/source/layout.template.tsx",
            template.replace("Hello", "Welcome")
          );
          expect(yield* check).toMatchObject({
            changes: [{ kind: "update", target: "apps/web/layout.tsx" }],
            ready: false,
          });
          yield* fs.remove(`${root}/apps/web/node_modules/next/package.json`);
          const missing = yield* check;
          expect(missing.changes).toEqual([
            { kind: "update", target: "apps/web/layout.tsx" },
          ]);
          expect(missing.ready).toBeFalsy();
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect(
    "installs fresh applications without creating maintainer state",
    () =>
      Effect.gen(function* () {
        const layer = yield* memoryWorkspace("application", {
          processes: Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(() => installedApplication("/application"))
          ),
        });
        yield* Effect.gen(function* () {
          const workspace = yield* (yield* Workspaces).fresh({
            destination: "/application",
            name: "garden",
            selection: { addOns: [], providers: {} },
            source: { kind: "working-tree", root: "/source" },
          });
          const result = yield* workspace.materialize({});
          const fs = yield* FileSystem.FileSystem;
          expect(result.dependencies).toBe("current");
          expect(
            yield* fs.exists("/application/node_modules/.modules.yaml")
          ).toBeTruthy();
          expect(
            yield* fs.exists("/application/.workspace-composition.json")
          ).toBeFalsy();
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect(
    "allows an explicit retry when the installer could not launch",
    () =>
      Effect.gen(function* () {
        const unavailable = Layer.effect(
          ChildProcessSpawner.ChildProcessSpawner,
          packageManager(() => installed).pipe(
            Effect.map((normal) =>
              ChildProcessSpawner.make((execution) =>
                execution._tag === "StandardCommand" &&
                execution.args.includes("install")
                  ? Effect.fail(
                      PlatformError.systemError({
                        _tag: "NotFound",
                        method: "spawn",
                        module: "ChildProcess",
                      })
                    )
                  : normal.spawn(execution)
              )
            )
          )
        );
        const layer = yield* memoryWorkspace("application", {
          processes: unavailable,
        });
        yield* Effect.gen(function* () {
          expect(
            yield* (yield* named).sync({}).pipe(Effect.flip)
          ).toMatchObject({
            _tag: "DependencyInstallationFailed",
            phase: "launch",
          });
          const retried = yield* named.pipe(
            Effect.flatMap((workspace) => workspace.sync({})),
            Effect.provide(memoryWorkspaceServices([], processes))
          );
          expect(retried.dependencies).toBe("current");
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect(
    "checks files after a stopped installation and leaves dependency retry to synchronization",
    () =>
      Effect.gen(function* () {
        const entered = yield* Deferred.make<undefined>();
        const held = Deferred.succeed(entered, undefined).pipe(
          Effect.andThen(Effect.never)
        );
        const layer = yield* memoryWorkspace("application", {
          processes: Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(() => held)
          ),
        });
        yield* Effect.gen(function* () {
          yield* named.pipe(
            Effect.flatMap((workspace) => workspace.sync({})),
            Effect.provide(memoryWorkspaceServices([], processes))
          );
          const workspace = yield* named;
          // Different installation options require a new attempt even though
          // the earlier successful installation still exists on disk.
          const running = yield* workspace
            .sync({ offline: true })
            .pipe(Effect.forkChild);
          yield* Deferred.await(entered);
          expect(yield* workspace.check.pipe(Effect.flip)).toMatchObject({
            _tag: "WorkspaceBusy",
          });
          yield* Fiber.interrupt(running);
          expect(yield* workspace.check).toMatchObject({
            changes: [],
            ready: true,
          });
          const next = named.pipe(
            Effect.provide(memoryWorkspaceServices([], processes))
          );
          const skipped = yield* (yield* next).sync({ install: "skip" });
          expect(skipped.dependencies).toBe("pending");
          expect(yield* (yield* next).check).toMatchObject({
            ready: true,
          });
          expect(yield* (yield* next).sync({})).toMatchObject({
            dependencies: "current",
          });
        }).pipe(Effect.provide(layer));
      })
  );

  for (const target of ["pnpm-lock.yaml", "apps/web/layout.tsx"]) {
    it.effect(
      `preserves ${target} changed during an interrupted installation`,
      () =>
        Effect.gen(function* () {
          const entered = yield* Deferred.make<undefined>();
          const held = Deferred.succeed(entered, undefined).pipe(
            Effect.andThen(Effect.never)
          );
          const layer = yield* memoryWorkspace("application", {
            processes: Layer.effect(
              ChildProcessSpawner.ChildProcessSpawner,
              packageManager(() => held)
            ),
          });
          yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const workspace = yield* named;
            const running = yield* workspace.sync({}).pipe(Effect.forkChild);
            yield* Deferred.await(entered);
            yield* fs.writeFileString(
              `${root}/${target}`,
              "unfinished changes\n"
            );
            yield* Fiber.interrupt(running);
            expect(yield* workspace.check).toMatchObject({
              changes: [{ kind: "conflict", target }],
              ready: false,
            });
            const retry = named.pipe(
              Effect.flatMap((next) => next.sync({})),
              Effect.provide(memoryWorkspaceServices([], processes))
            );
            expect(yield* retry.pipe(Effect.flip)).toMatchObject({
              _tag: "WorkspaceConflict",
              paths: [target],
            });
            expect(yield* fs.readFileString(`${root}/${target}`)).toBe(
              "unfinished changes\n"
            );
            expect(
              yield* fs.exists(`${root}/node_modules/.modules.yaml`)
            ).toBeFalsy();
          }).pipe(Effect.provide(layer));
        })
    );
  }

  it.effect(
    "does not publish readiness when recording a successful installation fails",
    () =>
      Effect.gen(function* () {
        const installationFinished = yield* Ref.make(false);
        const layer = yield* memoryWorkspace("application", {
          fileSystem: (fs) => ({
            ...fs,
            rename: (source, destination) =>
              Effect.gen(function* () {
                if (
                  destination === `${root}/.workspace-composition.json` &&
                  (yield* Ref.get(installationFinished))
                ) {
                  return yield* PlatformError.systemError({
                    _tag: "PermissionDenied",
                    method: "rename",
                    module: "FileSystem",
                    pathOrDescriptor: destination,
                  });
                }
                return yield* fs.rename(source, destination);
              }),
          }),
          processes: Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(() =>
              installed.pipe(
                Effect.tap(() => Ref.set(installationFinished, true))
              )
            )
          ),
        });
        yield* Effect.gen(function* () {
          yield* (yield* named).sync({}).pipe(Effect.exit);
          const fs = yield* FileSystem.FileSystem;
          expect(
            yield* fs.exists(`${root}/node_modules/.modules.yaml`)
          ).toBeTruthy();
          expect(
            yield* fs.exists(`${root}/.workspace-composition.lock/receipt.json`)
          ).toBeTruthy();
          expect(
            yield* (yield* named).sync({}).pipe(Effect.flip)
          ).toMatchObject({ _tag: "WorkspaceLockAuthorizationRequired" });
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect(
    "reconciles executable install hooks instead of reusing manifest-only evidence",
    () =>
      Effect.gen(function* () {
        const layer = yield* memoryWorkspace("application", { processes });
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const file = "/source/apps/web/package.json";
          const json = Schema.fromJsonString(
            Schema.Record(Schema.String, Schema.Unknown)
          );
          const manifest = yield* Schema.decodeEffect(json)(
            yield* fs.readFileString(file)
          );
          const scripts = yield* Schema.decodeUnknownEffect(
            Schema.Record(Schema.String, Schema.String)
          )(manifest.scripts);
          yield* fs.writeFileString(
            file,
            yield* Schema.encodeEffect(json)({
              ...manifest,
              scripts: { ...scripts, postinstall: "node setup.mjs" },
            })
          );
          yield* (yield* named).sync({});
          const failedInstaller = Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(() => Effect.succeed(9))
          );
          const error = yield* named.pipe(
            Effect.flatMap((workspace) => workspace.sync({})),
            Effect.provide(memoryWorkspaceServices([], failedInstaller)),
            Effect.flip
          );
          expect(error).toMatchObject({
            _tag: "DependencyInstallationFailed",
            phase: "exit",
          });
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect(
    "installs after a files-only sync even when another invocation has no source changes",
    () =>
      Effect.gen(function* () {
        const layer = yield* memoryWorkspace("application", { processes });
        yield* Effect.gen(function* () {
          const first = yield* (yield* named).sync({ install: "skip" });
          expect(first.dependencies).toBe("pending");
          const second = yield* named.pipe(
            Effect.flatMap((workspace) => workspace.sync({})),
            Effect.provide(memoryWorkspaceServices([], processes))
          );
          expect(second.dependencies).toBe("current");
          expect(
            yield* (yield* FileSystem.FileSystem).exists(
              `${root}/node_modules/.pnpm/lock.yaml`
            )
          ).toBeTruthy();
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect(
    "reinstalls complete changed manifests after files-only synchronization",
    () =>
      Effect.gen(function* () {
        const layer = yield* memoryWorkspace("application", { processes });
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* (yield* named).sync({});
          const file = "/source/apps/web/package.json";
          const json = Schema.fromJsonString(
            Schema.Record(Schema.String, Schema.Unknown)
          );
          const manifest = yield* Schema.decodeEffect(json)(
            yield* fs.readFileString(file)
          );
          yield* fs.writeFileString(
            file,
            yield* Schema.encodeEffect(json)({ ...manifest, version: "2.0.0" })
          );
          yield* (yield* named).sync({ install: "skip" });
          const failedInstaller = Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(() => Effect.succeed(7))
          );
          const error = yield* named.pipe(
            Effect.flatMap((workspace) => workspace.sync({})),
            Effect.provide(memoryWorkspaceServices([], failedInstaller)),
            Effect.flip
          );
          expect(error).toMatchObject({
            _tag: "DependencyInstallationFailed",
            phase: "exit",
          });
          const retried = yield* named.pipe(
            Effect.flatMap((workspace) => workspace.sync({})),
            Effect.provide(memoryWorkspaceServices([], processes))
          );
          expect(retried.dependencies).toBe("current");
          expect(
            yield* fs.readFileString(`${root}/apps/web/package.json`)
          ).toContain('"2.0.0"');
          expect(yield* fs.exists(`${root}/apps/web/layout.tsx`)).toBeTruthy();
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect(
    "does not certify a manifest edited while installation holds the workspace lease",
    () =>
      Effect.gen(function* () {
        const entered = yield* Deferred.make<undefined>();
        const release = yield* Deferred.make<undefined>();
        const held = Deferred.succeed(entered, undefined).pipe(
          Effect.andThen(Deferred.await(release)),
          Effect.andThen(installed)
        );
        const layer = yield* memoryWorkspace("application", {
          processes: Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(() => held)
          ),
        });
        yield* Effect.gen(function* () {
          const workspace = yield* named;
          const running = yield* workspace.sync({}).pipe(Effect.forkChild);
          yield* Deferred.await(entered);
          expect(yield* workspace.sync({}).pipe(Effect.flip)).toMatchObject({
            _tag: "WorkspaceLockAuthorizationRequired",
          });
          const fs = yield* FileSystem.FileSystem;
          yield* fs.writeFileString(
            `${root}/apps/web/package.json`,
            '{"name":"edited-during-install"}'
          );
          yield* Deferred.succeed(release, undefined);
          expect(yield* Fiber.join(running).pipe(Effect.flip)).toMatchObject({
            _tag: "DependencyInstallationFailed",
            phase: "inputs",
          });
          expect(yield* workspace.sync({}).pipe(Effect.flip)).toMatchObject({
            _tag: "WorkspaceConflict",
            paths: ["apps/web/package.json"],
          });
          expect(
            yield* fs.readFileString(`${root}/apps/web/package.json`)
          ).toBe('{"name":"edited-during-install"}');
        }).pipe(Effect.provide(layer));
      })
  );

  it.effect("reinstalls when installed output evidence was removed", () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application", { processes });
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* (yield* named).sync({});
        yield* fs.remove(`${root}/node_modules/.modules.yaml`);
        const result = yield* (yield* named).sync({});
        expect(result.dependencies).toBe("current");
        expect(
          yield* fs.readFileString(`${root}/node_modules/.modules.yaml`)
        ).toBe("layoutVersion: 5\n");
      }).pipe(Effect.provide(layer));
    })
  );

  it.effect(
    "preserves pnpm normalization and reuses installation after a component-only edit",
    () =>
      Effect.gen(function* () {
        const normalize = Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* fs.writeFileString(
            `${root}/pnpm-lock.yaml`,
            `${yield* fs.readFileString(`${root}/pnpm-lock.yaml`)}\n# normalized by installer\n`
          );
          return yield* installed;
        }).pipe(Effect.orDie);
        const layer = yield* memoryWorkspace("application", {
          processes: Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(() => normalize)
          ),
        });
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* (yield* named).sync({});
          const lockfile = yield* fs.readFileString(`${root}/pnpm-lock.yaml`);
          yield* fs.writeFileString(
            "/source/layout.template.tsx",
            (yield* fs.readFileString("/source/layout.template.tsx")).replace(
              "Hello",
              "Welcome"
            )
          );
          const noInstall = Layer.effect(
            ChildProcessSpawner.ChildProcessSpawner,
            packageManager(() =>
              Effect.die(new Error("Component edit must not reinstall"))
            )
          );
          const result = yield* named.pipe(
            Effect.flatMap((workspace) => workspace.sync({})),
            Effect.provide(memoryWorkspaceServices([], noInstall))
          );
          expect(result.dependencies).toBe("current");
          expect(yield* fs.readFileString(`${root}/pnpm-lock.yaml`)).toBe(
            lockfile
          );
          expect(
            yield* fs.readFileString(`${root}/apps/web/layout.tsx`)
          ).toContain("Welcome");
        }).pipe(Effect.provide(layer));
      })
  );
});
