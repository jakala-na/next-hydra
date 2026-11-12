import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Sink, Stream } from "effect";
import { ChildProcessSpawner } from "effect/process";

import { ContentstackCli } from "./contentstack-cli";
import { contentstackCliLayer } from "./contentstack-cli-live";

describe("Contentstack CLI diagnostics", () => {
  it.effect(
    "reports the subprocess exit status without including its raw diagnostics",
    () => {
      const encoder = new TextEncoder();
      const spawnerLayer = Layer.succeed(
        ChildProcessSpawner.ChildProcessSpawner,
        ChildProcessSpawner.make(() =>
          Effect.succeed(
            ChildProcessSpawner.makeHandle({
              all: Stream.empty,
              exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(1)),
              getInputFd: () => Sink.drain,
              getOutputFd: () => Stream.empty,
              isRunning: Effect.succeed(false),
              kill: () => Effect.void,
              pid: ChildProcessSpawner.ProcessId(1),
              stderr: Stream.make(encoder.encode("migration stderr\n")),
              stdin: Sink.drain,
              stdout: Stream.make(encoder.encode("migration stdout\n")),
              unref: Effect.succeed(Effect.void),
            })
          )
        )
      );
      const layer = contentstackCliLayer.pipe(
        Layer.provide(
          Layer.mergeAll(NodePath.layer, NodeFileSystem.layer, spawnerLayer)
        )
      );

      return Effect.gen(function* () {
        const cli = yield* ContentstackCli;

        const error = yield* Effect.flip(
          cli.runMigration({
            file: "migration.js",
            managementTokenAlias: "management-token",
          })
        );
        expect(error.operation).toBe("migrate");
        expect(error.cause).toEqual(
          new Error("Contentstack CLI exited with code 1")
        );
      }).pipe(Effect.provide(layer));
    }
  );
});
