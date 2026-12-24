import { Effect, Layer, Option, Queue, Terminal } from "effect";
import type { Cause } from "effect";

const terminalSize = (columns: number, rows: number) =>
  Effect.gen(function* () {
    const sizes = yield* Effect.acquireRelease(
      Queue.make<Terminal.Size, Cause.Done>(),
      Queue.shutdown
    );
    yield* Queue.offer(sizes, { columns, rows });
    return Queue.asDequeue(sizes);
  });

export const terminalInput = (
  answer: "yes" | "no" | "cancel",
  onPrompt = Effect.void
) =>
  Layer.effect(
    Terminal.Terminal,
    Effect.gen(function* () {
      const input = yield* Effect.acquireRelease(
        Queue.make<Terminal.UserInput, Cause.Done>(),
        Queue.shutdown
      );
      return Terminal.make({
        columns: Effect.succeed(80),
        display: () => Effect.void,
        readInput: Effect.gen(function* () {
          yield* onPrompt;
          const key = answer === "yes" ? "y" : "n";
          yield* answer === "cancel"
            ? Queue.end(input)
            : Queue.offer(input, {
                input: Option.some(key),
                key: {
                  ctrl: false,
                  meta: false,
                  name: key,
                  shift: false,
                },
              });
          return Queue.asDequeue(input);
        }),
        readLine: Effect.die("Unexpected line input"),
        rows: Effect.succeed(24),
        size: terminalSize(80, 24),
      });
    })
  );

export const keyboard = (
  answers: readonly (readonly string[])[],
  frames?: string[]
) => {
  const remaining = [...answers];
  return Layer.succeed(
    Terminal.Terminal,
    Terminal.make({
      columns: Effect.succeed(100),
      display: (text) =>
        Effect.sync(() => {
          frames?.push(text);
        }),
      readInput: Effect.gen(function* () {
        const queue = yield* Effect.acquireRelease(
          Queue.unbounded<Terminal.UserInput>(),
          Queue.shutdown
        );
        const answer = remaining.shift();
        if (answer === undefined) {
          return yield* Effect.die("Unexpected extra prompt");
        }
        yield* Queue.offerAll(
          queue,
          answer.map((name) => ({
            input: Option.none(),
            key: { name, ctrl: false, meta: false, shift: false },
          }))
        );
        return Queue.asDequeue(queue);
      }),
      readLine: Effect.die("Prompts must use keyboard input"),
      rows: Effect.succeed(30),
      size: terminalSize(100, 30),
    })
  );
};
