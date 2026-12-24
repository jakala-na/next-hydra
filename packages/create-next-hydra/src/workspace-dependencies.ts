import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { isDeepStrictEqual } from "node:util";

import {
  Array as EffectArray,
  Config,
  Context,
  Effect,
  FileSystem,
  Layer,
  Order,
  Option,
  Path,
  Schema,
  Stream,
} from "effect";
import type { PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { parseDocument } from "yaml";

import {
  DependencyInstallationFailed,
  WorkspaceConflict,
  WorkspaceRecoveryRequired,
} from "./errors.ts";
import { relativeFile } from "./files.ts";
import type { PreparedFile } from "./model.ts";
import { confirmStopped, groupExists } from "./process-group.ts";
import { sameFingerprint } from "./workspace-state.ts";
import type {
  Fingerprint,
  WorkspaceStateError,
  WorkspaceWriteAccess,
  WorkspaceObservation,
} from "./workspace-state.ts";

/** Whether a setting is one Check can compare without running pnpm. */
const isBoundedSetting = (name: string, value: string): boolean => {
  if (/[\r\n$]/u.test(value)) {
    return false;
  }
  if (["allow-scripts", "store-dir"].includes(name)) {
    return true;
  }
  if (!["registry", "-jsr-registry"].includes(name)) {
    return false;
  }
  const url = URL.parse(value);
  return (
    url !== null &&
    ["https:", "http:"].includes(url.protocol) &&
    [url.username, url.password, url.search, url.hash].every(
      (part) => part === ""
    )
  );
};

/**
 * The settings in an .npmrc, or nothing when a line has unknown INI syntax.
 * Login credentials do not change an installed graph, so their values are
 * never hashed or retained.
 */
const npmrcAssignments = (content: string) => {
  const assignments: (readonly [name: string, value: string])[] = [];
  for (const line of content.split(/\r?\n/u)) {
    const setting = line.trim();
    if (
      setting === "" ||
      /^[#;]/u.test(setting) ||
      /^(?:\/\/[^\s=]+:)?(?:_authToken|_auth|username|_password)\s*=/u.test(
        setting
      )
    ) {
      continue;
    }
    const assignment = /^(?<name>[\w-]+)\s*=\s*(?<value>.*)$/u.exec(
      setting
    )?.groups;
    if (!assignment) {
      return;
    }
    assignments.push([assignment.name ?? "", assignment.value ?? ""]);
  }
  return assignments;
};

export interface DependencyOptions {
  readonly install?: "install" | "skip" | "lockfile-only";
  readonly offline?: boolean;
}
export type DependencyError =
  | DependencyInstallationFailed
  | WorkspaceConflict
  | PlatformError.PlatformError
  | WorkspaceStateError;
export interface DependencyOutcome {
  readonly dependencies: "pending" | "current";
  readonly dependencyReasons: readonly string[];
}

const fingerprint = (content: Uint8Array, mode: number): Fingerprint => ({
  hash: createHash("sha256").update(content).digest("hex"),
  mode,
});
const installationInputs = (inputs: string, configuration: string): string =>
  configuration === ""
    ? inputs
    : createHash("sha256")
        .update(JSON.stringify([inputs, configuration]))
        .digest("hex");
// pnpm run projects its parent's project settings into npm_config_* variables.
// The installed workspace owns these settings; pnpm must read its local files.
const parentProjectSettings = new Set([
  "npm_config_catalog",
  "npm_config_catalogs",
  "npm_config_overrides",
  "npm_config_patched_dependencies",
  "npm_config_frozen_lockfile",
  "npm_config_node_gyp",
]);
const packageManagerEnvironment = (): Record<string, string | undefined> =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !parentProjectSettings.has(name.toLowerCase())
    )
  );
const ManifestDependencies = Schema.Struct({
  dependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  devDependencies: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.String)
  ),
  optionalDependencies: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.String)
  ),
});

// Hooks and local packages can read inputs outside the prepared manifest set.
// Delegate their reconciliation to pnpm instead of inventing a second resolver.
const hasUnboundedInputs = (value: Schema.Json): boolean => {
  if (Schema.is(Schema.String)(value)) {
    return /^(?:file|link|portal):/u.test(value);
  }
  if (Array.isArray(value)) {
    return value.some(hasUnboundedInputs);
  }
  if (Schema.is(Schema.JsonObject)(value)) {
    return Object.entries(value).some(
      ([key, entry]) =>
        ([
          "preinstall",
          "install",
          "postinstall",
          "prepare",
          "pnpm:devPreinstall",
          "pnpmfile",
          "globalPnpmfile",
        ].includes(key) &&
          Boolean(entry)) ||
        (["injected", "injectWorkspacePackages"].includes(key) &&
          entry === true) ||
        hasUnboundedInputs(entry)
    );
  }
  return false;
};

// Structured pnpm environment settings affect installation even when they
// match an ancestor's configuration.
const structuredPnpmSettings = {
  pnpm_config_catalog: "catalog",
  pnpm_config_catalogs: "catalogs",
  pnpm_config_overrides: "overrides",
  pnpm_config_patched_dependencies: "patchedDependencies",
};

const inputsFor = (
  directory: string,
  files: readonly PreparedFile[],
  fs: FileSystem.FileSystem,
  path: Path.Path
) =>
  Effect.gen(function* () {
    const settings = files.find(
      (file) => file.target === "pnpm-workspace.yaml"
    );
    const document = yield* Effect.try(() =>
      parseDocument(new TextDecoder().decode(settings?.content))
    );
    if (document.errors.length) {
      return yield* Effect.fail(document.errors[0]);
    }
    const decode = yield* Effect.try(() =>
      Schema.decodeUnknownEffect(Schema.JsonObject)(document.toJS())
    );
    const config = yield* decode;
    const patches = yield* Schema.decodeEffect(
      Schema.Struct({
        patchedDependencies: Schema.optionalKey(
          Schema.Record(Schema.String, Schema.String)
        ),
      })
    )(config);
    const targets = new Set(["pnpm-workspace.yaml"]);
    const outputs: string[] = [];
    let unbounded = hasUnboundedInputs(config);
    for (const file of files) {
      if (
        file.target === "package.json" ||
        file.target.endsWith("/package.json")
      ) {
        targets.add(file.target);
        const manifest = yield* Schema.decodeEffect(
          Schema.fromJsonString(Schema.JsonObject)
        )(new TextDecoder().decode(file.content));
        unbounded ||= hasUnboundedInputs(manifest);
        const dependencies =
          yield* Schema.decodeEffect(ManifestDependencies)(manifest);
        const parent = file.target.slice(0, -"package.json".length);
        for (const name of Object.keys({
          ...dependencies.dependencies,
          ...dependencies.devDependencies,
        })) {
          if (!Object.hasOwn(dependencies.optionalDependencies ?? {}, name)) {
            outputs.push(
              `${parent}node_modules/${yield* relativeFile(name)}/package.json`
            );
          }
        }
      }
    }
    for (const target of Object.values(patches.patchedDependencies ?? {})) {
      targets.add(yield* relativeFile(target));
    }
    const ordered = EffectArray.sort([...targets], Order.String);
    const selected: PreparedFile[] = [];
    for (const target of ordered) {
      const file = files.find((candidate) => candidate.target === target);
      if (!file) {
        return yield* new DependencyInstallationFailed({
          directory,
          phase: "inputs",
        });
      }
      selected.push(file);
    }
    const hash = createHash("sha256");
    for (const file of selected) {
      hash
        .update(file.target)
        .update("\0")
        .update(String(file.mode))
        .update("\0")
        .update(String(file.content.length))
        .update("\0")
        .update(file.content);
    }
    hash.update("pnpm-environment\0");
    for (const name of EffectArray.sort(
      Object.keys(process.env),
      Order.String
    )) {
      if (Object.hasOwn(structuredPnpmSettings, name.toLowerCase())) {
        hash
          .update(name.toLowerCase())
          .update("\0")
          .update(process.env[name] ?? "")
          .update("\0");
        const decoded = Schema.decodeUnknownOption(
          Schema.fromJsonString(Schema.Json)
        )(process.env[name]);
        if (Option.isNone(decoded)) {
          unbounded = true;
          continue;
        }
        unbounded ||= hasUnboundedInputs(decoded.value);
        if (name.toLowerCase() === "pnpm_config_patched_dependencies") {
          const environmentPatches = Schema.decodeUnknownOption(
            Schema.Record(Schema.String, Schema.String)
          )(decoded.value);
          if (Option.isNone(environmentPatches)) {
            unbounded = true;
            continue;
          }
          for (const patch of EffectArray.sort(
            Object.values(environmentPatches.value),
            Order.String
          )) {
            const patchPath = path.resolve(directory, patch);
            if (
              !(yield* fs.exists(patchPath)) ||
              (yield* fs.stat(patchPath)).type !== "File"
            ) {
              unbounded = true;
              continue;
            }
            const content = yield* fs.readFile(patchPath);
            hash
              .update(patchPath)
              .update("\0")
              .update(String(content.length))
              .update("\0")
              .update(content);
          }
        }
      }
    }
    return { files: selected, key: hash.digest("hex"), outputs, unbounded };
  });

export class WorkspaceDependencies extends Context.Service<
  WorkspaceDependencies,
  {
    readonly recover: (
      access: WorkspaceWriteAccess
    ) => Effect.Effect<void, DependencyError>;
    readonly inspect: (
      observation: Pick<
        WorkspaceObservation,
        "directory" | "entries" | "installation"
      >,
      files: readonly PreparedFile[],
      options: Pick<DependencyOptions, "offline">
    ) => Effect.Effect<DependencyOutcome, DependencyError>;
    readonly reconcile: (
      directory: string,
      files: readonly PreparedFile[],
      options: DependencyOptions,
      access?: WorkspaceWriteAccess
    ) => Effect.Effect<DependencyOutcome, DependencyError>;
  }
>()("create-next-hydra/WorkspaceDependencies") {
  static readonly layer = Layer.effect(
    WorkspaceDependencies,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const runInstall = <E = never>(
        directory: string,
        options: DependencyOptions,
        lifecycle?: {
          readonly starting: Effect.Effect<void, E>;
          readonly stopped: Effect.Effect<void, E>;
        }
      ) =>
        Effect.scoped(
          Effect.uninterruptibleMask((restore) =>
            Effect.gen(function* () {
              const failure = (phase: "launch" | "exit" | "stop") =>
                new DependencyInstallationFailed({ directory, phase });
              yield* lifecycle?.starting ?? Effect.void;
              const handle = yield* spawner
                .spawn(
                  ChildProcess.make(
                    "pnpm",
                    [
                      "install",
                      ...(options.offline ? ["--offline"] : []),
                      ...(options.install === "lockfile-only"
                        ? ["--lockfile-only", "--ignore-scripts"]
                        : []),
                      "--no-frozen-lockfile",
                    ],
                    {
                      cwd: directory,
                      env: packageManagerEnvironment(),
                      forceKillAfter: "100 millis",
                      stderr: "inherit",
                      stdin: "ignore",
                      stdout: "inherit",
                    }
                  )
                )
                .pipe(
                  Effect.mapError(() => failure("launch")),
                  Effect.tapError(() => lifecycle?.stopped ?? Effect.void)
                );
              return yield* restore(
                handle.exitCode.pipe(Effect.mapError(() => failure("exit")))
              ).pipe(
                Effect.tap(() =>
                  groupExists(handle.pid).pipe(
                    Effect.mapError(() => failure("stop")),
                    Effect.flatMap((exists) =>
                      exists ? Effect.fail(failure("stop")) : Effect.void
                    )
                  )
                ),
                Effect.onExit(() =>
                  confirmStopped(handle).pipe(
                    Effect.mapError(() => failure("stop")),
                    Effect.andThen(lifecycle?.stopped ?? Effect.void),
                    Effect.onExit(() =>
                      handle.unref.pipe(
                        Effect.mapError(() => failure("stop")),
                        Effect.asVoid
                      )
                    )
                  )
                )
              );
            })
          )
        );
      const observe = (file: string) =>
        Effect.gen(function* () {
          const stat = yield* fs.stat(file);
          return fingerprint(yield* fs.readFile(file), stat.mode % 0o1000);
        });
      const optionalObservation = (file: string) =>
        observe(file).pipe(Effect.orElseSucceed(() => null));
      const manifestPresent = (file: string) =>
        fs.stat(file).pipe(
          Effect.map((stat) => stat.type === "File"),
          Effect.orElseSucceed(() => false)
        );
      const recover = Effect.fn("WorkspaceDependencies.recover")(function* (
        access: WorkspaceWriteAccess
      ) {
        const observation = yield* access.observation;
        if (observation.pending?.kind !== "installation") {
          return;
        }
        if (!observation.pending.stopped) {
          return yield* new WorkspaceRecoveryRequired({
            directory: access.directory,
          });
        }
        const conflicts: string[] = [];
        if (
          !sameFingerprint(
            yield* optionalObservation(
              path.join(access.directory, "pnpm-lock.yaml")
            ),
            observation.pending.lockfile ?? null
          )
        ) {
          conflicts.push("pnpm-lock.yaml");
        }
        for (const entry of observation.entries) {
          if (
            !sameFingerprint(
              yield* optionalObservation(
                path.join(access.directory, entry.target)
              ),
              entry.applied
            )
          ) {
            conflicts.push(entry.target);
          }
        }
        if (conflicts.length > 0) {
          return yield* new WorkspaceConflict({ paths: conflicts });
        }
        // An interrupted lockfile rewrite is not proven pnpm normalization.
        // Preserve all source and installed output; a later reconcile may retry.
        yield* access.recoverInstall(observation.revision);
      });
      const externalConfiguration = (directory: string) =>
        Effect.gen(function* () {
          const settings: string[] = [];
          // Only these literal, non-credential settings have bounded inputs.
          // Hooks, unknown settings and environment substitutions still require pnpm.
          const track = (source: string, name: string, value: string) => {
            const bounded = isBoundedSetting(name, value);
            if (bounded) {
              settings.push(JSON.stringify([source, name, value]));
            }
            return bounded;
          };
          const roots = new Set([homedir()]);
          let parent = directory;
          while (!roots.has(parent)) {
            roots.add(parent);
            const next = path.dirname(parent);
            if (next === parent) {
              break;
            }
            parent = next;
          }
          const mirrored = new Map<string, unknown[]>();
          for (const root of roots) {
            const settingsPath = path.join(root, "pnpm-workspace.yaml");
            if (yield* fs.exists(settingsPath)) {
              const document = parseDocument(
                yield* fs.readFileString(settingsPath)
              );
              if (document.errors.length) {
                return { key: "", unbounded: true };
              }
              const decodedSettings = Schema.decodeUnknownOption(
                Schema.JsonObject
              )(document.toJS());
              if (Option.isNone(decodedSettings)) {
                return { key: "", unbounded: true };
              }
              const settings = decodedSettings.value;
              for (const [name, key] of Object.entries(
                structuredPnpmSettings
              )) {
                const values = mirrored.get(name) ?? [];
                values.push(settings[key]);
                const patches = Schema.decodeUnknownOption(
                  Schema.Record(Schema.String, Schema.String)
                )(settings[key]);
                if (key === "patchedDependencies" && Option.isSome(patches)) {
                  values.push(
                    Object.fromEntries(
                      Object.entries(patches.value).map(([name, file]) => [
                        name,
                        path.resolve(root, file),
                      ])
                    )
                  );
                }
                mirrored.set(name, values);
              }
            }
            if (yield* fs.exists(path.join(root, ".pnpmfile.cjs"))) {
              return { key: "", unbounded: true };
            }
            const npmrc = path.join(root, ".npmrc");
            if (yield* fs.exists(npmrc)) {
              const assignments = npmrcAssignments(
                yield* fs.readFileString(npmrc)
              );
              if (
                !assignments?.every(([name, value]) =>
                  track(npmrc, name, value)
                )
              ) {
                return { key: "", unbounded: true };
              }
            }
          }
          // Invocation metadata does not affect installation. Other npm configuration
          // and PNPM_* settings may. Track only the same bounded settings above.
          const metadata = new Set([
            "npm_config_user_agent",
            "npm_config_recursive",
            "npm_config_manage_package_manager_versions",
            "npm_config_verify_deps_before_run",
            "pnpm_config_verify_deps_before_run",
            ...parentProjectSettings,
          ]);
          for (const name of EffectArray.sort(
            Object.keys(process.env),
            Order.String
          )) {
            const key = name.toLowerCase();
            const value = process.env[name];
            const candidates = mirrored.get(key);
            if (candidates) {
              const decoded = Schema.decodeUnknownOption(
                Schema.fromJsonString(Schema.Json)
              )(value);
              if (
                Option.isSome(decoded) &&
                candidates.some((candidate) =>
                  isDeepStrictEqual(candidate, decoded.value)
                )
              ) {
                continue;
              }
            }
            if (
              (key === "pnpm_config_registry" &&
                value === "https://registry.npmjs.org/") ||
              (key === "pnpm_config__jsr_registry" &&
                value === "https://npm.jsr.io/") ||
              (key === "pnpm_config_frozen_lockfile" && value === "")
            ) {
              continue;
            }
            const prefix = /^p?npm_config_/u.exec(key)?.[0];
            if (prefix && !metadata.has(key)) {
              if (
                !track(
                  "environment",
                  name.toLowerCase().slice(prefix.length).replaceAll("_", "-"),
                  process.env[name] ?? ""
                )
              ) {
                return { key: "", unbounded: true };
              }
            } else if (
              key.startsWith("pnpm_") &&
              !metadata.has(key) &&
              ![
                "pnpm_home",
                "pnpm_package_name",
                "pnpm_script_src_dir",
              ].includes(key)
            ) {
              return { key: "", unbounded: true };
            }
          }
          return {
            key: settings.length
              ? createHash("sha256")
                  .update(JSON.stringify(settings))
                  .digest("hex")
              : "",
            unbounded: false,
          };
        });
      const inspect = Effect.fn("WorkspaceDependencies.inspect")(function* (
        observation: Pick<
          WorkspaceObservation,
          "directory" | "entries" | "installation"
        >,
        files: readonly PreparedFile[],
        options: Pick<DependencyOptions, "offline">
      ): Effect.fn.Return<DependencyOutcome, DependencyError> {
        const { directory, installation: previous } = observation;
        if (!previous) {
          return {
            dependencies: "pending",
            dependencyReasons: ["No successful installation recorded"],
          };
        }
        const failure = () =>
          new DependencyInstallationFailed({ directory, phase: "inputs" });
        const inputs = yield* inputsFor(directory, files, fs, path).pipe(
          Effect.mapError(failure)
        );
        const configuration = yield* externalConfiguration(directory);
        const reasons: string[] = [];
        if (
          installationInputs(inputs.key, configuration.key) !== previous.inputs
        ) {
          reasons.push("Installation inputs changed");
        }
        const applied = new Map(
          observation.entries.map((entry) => [entry.target, entry.applied])
        );
        for (const file of inputs.files) {
          const expected = applied.get(file.target);
          if (
            !expected ||
            !sameFingerprint(
              yield* optionalObservation(path.join(directory, file.target)),
              expected
            )
          ) {
            reasons.push(`Applied installation input changed: ${file.target}`);
          }
        }
        const environment = yield* Config.String("NODE_ENV").pipe(
          Config.withDefault("development"),
          Effect.mapError(failure)
        );
        // Inspection verifies recorded installation, not the executable a future install
        // might select. Never bootstrap a package manager during read-only inspection.
        if (
          !previous.toolchain.startsWith(
            `${process.version}/${process.platform}/${process.arch}/pnpm-`
          ) ||
          !previous.toolchain.endsWith(
            `/offline-${options.offline === true}/production-${environment === "production"}`
          )
        ) {
          reasons.push("Runtime or installation options changed");
        }
        if (inputs.unbounded || configuration.unbounded) {
          reasons.push("External installation inputs require reconciliation");
        }
        for (const [target, expected] of [
          ["pnpm-lock.yaml", previous.lockfile],
          ["node_modules/.modules.yaml", previous.modules],
          ["node_modules/.pnpm/lock.yaml", previous.virtualLock],
        ] as const) {
          if (
            !sameFingerprint(
              yield* optionalObservation(path.join(directory, target)),
              expected
            )
          ) {
            reasons.push(`Installation output missing or changed: ${target}`);
          }
        }
        for (const target of inputs.outputs) {
          if (!(yield* manifestPresent(path.join(directory, target)))) {
            reasons.push(`Installed dependency missing: ${target}`);
          }
        }
        return {
          dependencies: reasons.length ? "pending" : "current",
          dependencyReasons: reasons,
        };
      });
      const reconcile = Effect.fn("WorkspaceDependencies.reconcile")(function* (
        directory: string,
        files: readonly PreparedFile[],
        options: DependencyOptions,
        access?: WorkspaceWriteAccess
      ): Effect.fn.Return<DependencyOutcome, DependencyError> {
        if (options.install === "skip") {
          return {
            dependencies: "pending",
            dependencyReasons: ["Installation skipped"],
          };
        }
        const failure = (phase: DependencyInstallationFailed["phase"]) =>
          new DependencyInstallationFailed({ directory, phase });
        if (process.platform === "win32") {
          return yield* failure("launch");
        }
        if (options.install === "lockfile-only") {
          const code = yield* runInstall(directory, options);
          if (code !== 0) {
            return yield* failure("exit");
          }
          return {
            dependencies: "pending",
            dependencyReasons: [
              "Lockfile resolved without installing dependencies",
            ],
          };
        }
        const inputs = yield* inputsFor(directory, files, fs, path).pipe(
          Effect.mapError(() => failure("inputs"))
        );
        const preserved = access ? (yield* access.observation).preserved : [];
        const workspaceOwnedInputs = inputs.files.filter((file) =>
          preserved.includes(file.target)
        );
        if (workspaceOwnedInputs.length > 0) {
          return {
            dependencies: "pending",
            dependencyReasons: [
              `Installation skipped for preserved pnpm inputs: ${workspaceOwnedInputs.map((file) => file.target).join(", ")}. Run pnpm install in the workspace`,
            ],
          };
        }
        const configuration = yield* externalConfiguration(directory);
        const inputKey = installationInputs(inputs.key, configuration.key);
        const expected = access
          ? new Map(
              (yield* access.appliedEntries).map((entry) => [
                entry.target,
                entry.applied,
              ])
            )
          : new Map(
              files.map((file) => [
                file.target,
                fingerprint(file.content, file.mode),
              ])
            );
        const verifyInputs = () =>
          Effect.gen(function* () {
            for (const file of inputs.files) {
              const actual = yield* optionalObservation(
                path.join(directory, file.target)
              );
              if (!sameFingerprint(actual, expected.get(file.target) ?? null)) {
                return yield* failure("inputs");
              }
            }
            const current = yield* inputsFor(directory, files, fs, path).pipe(
              Effect.mapError(() => failure("inputs"))
            );
            if (current.key !== inputs.key) {
              return yield* failure("inputs");
            }
          });
        yield* verifyInputs();
        // Version discovery uses the same executable and working directory as install.
        const version = yield* Effect.scoped(
          Effect.gen(function* () {
            const handle = yield* spawner.spawn(
              ChildProcess.make("pnpm", ["--version"], {
                cwd: directory,
                env: packageManagerEnvironment(),
                stderr: "ignore",
                stdin: "ignore",
              })
            );
            const [output, code] = yield* Effect.all(
              [
                Stream.mkString(Stream.decodeText(handle.stdout)),
                handle.exitCode,
              ],
              { concurrency: "unbounded" }
            );
            if (
              code !== 0 ||
              !/^\d+\.\d+\.\d+(?:-[\w.-]+)?\s*$/u.test(output)
            ) {
              return yield* failure("version");
            }
            return output.trim();
          })
        ).pipe(Effect.mapError(() => failure("version")));
        yield* verifyInputs();
        const environment = yield* Config.String("NODE_ENV").pipe(
          Config.withDefault("development"),
          Effect.mapError(() => failure("inputs"))
        );
        const toolchain = `${process.version}/${process.platform}/${process.arch}/pnpm-${version}/offline-${options.offline === true}/production-${environment === "production"}`;
        const previous = access ? yield* access.installation : null;
        const modulesPath = path.join(directory, "node_modules/.modules.yaml");
        const virtualLockPath = path.join(
          directory,
          "node_modules/.pnpm/lock.yaml"
        );
        const lockPath = path.join(directory, "pnpm-lock.yaml");
        const outputsPresent = Effect.gen(function* () {
          for (const output of inputs.outputs) {
            if (!(yield* manifestPresent(path.join(directory, output)))) {
              return false;
            }
          }
          return true;
        });
        if (access && previous?.toolchain === toolchain) {
          const observed = yield* inspect(
            {
              directory,
              entries: yield* access.appliedEntries,
              installation: previous,
            },
            files,
            options
          );
          if (observed.dependencies === "current") {
            return observed;
          }
        }
        const beforeLock = yield* optionalObservation(lockPath);
        const code = yield* runInstall(
          directory,
          options,
          access
            ? {
                starting: access.beginInstall(inputKey, beforeLock),
                stopped: access.installStopped,
              }
            : undefined
        ).pipe(
          Effect.tapErrorTag("DependencyInstallationFailed", (error) =>
            Effect.gen(function* () {
              if (error.phase === "launch" && access) {
                yield* verifyInputs();
                yield* access.finishInstall(null);
              }
            })
          )
        );
        yield* verifyInputs();
        if (
          (yield* externalConfiguration(directory)).key !== configuration.key
        ) {
          return yield* failure("inputs");
        }
        if (code !== 0) {
          if (
            access &&
            sameFingerprint(yield* optionalObservation(lockPath), beforeLock)
          ) {
            yield* access.finishInstall(null);
          }
          return yield* failure("exit");
        }
        const lockfile = yield* observe(lockPath).pipe(
          Effect.mapError(() => failure("outputs"))
        );
        const modules = yield* observe(modulesPath).pipe(
          Effect.mapError(() => failure("outputs"))
        );
        const virtualLock = yield* observe(virtualLockPath).pipe(
          Effect.mapError(() => failure("outputs"))
        );
        if (!(yield* outputsPresent)) {
          return yield* failure("outputs");
        }
        if (access) {
          yield* access.finishInstall({
            inputs: inputKey,
            lockfile,
            modules,
            toolchain,
            virtualLock,
          });
        }
        return { dependencies: "current", dependencyReasons: [] };
      });
      return WorkspaceDependencies.of({ inspect, reconcile, recover });
    })
  );
}
