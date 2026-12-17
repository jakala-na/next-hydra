import { Effect, FileSystem, Path, Ref } from "effect";

import { StagingRetained } from "./errors.ts";

const writer = Symbol("staging writer");

export interface Staging {
  readonly root: string;
  readonly inputs: string;
  readonly application: string;
  readonly registry: string;
  readonly control: string;
  readonly [writer]: Ref.Ref<boolean>;
}
// Only the adapter participates in this private lifetime protocol.
export const writing = (staging: Staging) => Ref.set(staging[writer], true);
export const stopped = (staging: Staging) => Ref.set(staging[writer], false);

export const withStaging = <A, E, R>(
  use: (staging: Staging) => Effect.Effect<A, E, R>
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* Effect.acquireUseRelease(
      Effect.gen(function* () {
        const root = yield* fs.makeTempDirectory({
          prefix: "hydra-preparation-",
        });
        return {
          application: path.join(root, "application"),
          control: path.join(root, "control"),
          inputs: path.join(root, "inputs"),
          registry: path.join(root, "registry"),
          root,
          [writer]: yield* Ref.make(false),
        };
      }),
      (staging) =>
        Effect.gen(function* () {
          for (const directory of [
            staging.application,
            staging.inputs,
            staging.registry,
            staging.control,
          ]) {
            yield* fs
              .makeDirectory(directory, { mode: 0o700 })
              .pipe(Effect.uninterruptible);
          }
          return yield* use(staging);
        }),
      (staging) =>
        Effect.gen(function* () {
          if (yield* Ref.get(staging[writer])) {
            return yield* new StagingRetained({ directory: staging.root });
          }
          yield* fs.remove(staging.root, { recursive: true });
        })
    );
  });
