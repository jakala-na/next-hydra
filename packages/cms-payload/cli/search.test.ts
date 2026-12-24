import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { Effect, Schema } from "effect";
import { Command } from "effect/unstable/cli";
import { describe, expect, it } from "vitest";

import { createCmsSearchCommand, SearchRequest } from "./search";

function fixture() {
  const calls: { script: string; request: SearchRequest; directory: string }[] =
    [];
  const search = createCmsSearchCommand((script, args, directory) =>
    Effect.gen(function* () {
      const request = yield* Schema.decodeEffect(
        Schema.fromJsonString(SearchRequest)
      )(args[0] ?? "");
      calls.push({
        directory,
        request,
        script,
      });
    })
  );
  const cms = Command.make("cms", {}, () => Effect.void).pipe(
    Command.withSubcommands([search])
  );
  const run = async (args: readonly string[]) => {
    await Command.runWith(cms, { renderErrors: false, version: "0.0.0" })(
      args
    ).pipe(Effect.provide(nodeServicesLayer), Effect.runPromise);
  };
  return { calls, run };
}

describe("Effect CMS Search commands", () => {
  it("parses complete and selected reindex requests below cms search", async () => {
    const { calls, run } = fixture();
    await run(["search", "reindex"]);
    await run([
      "search",
      "reindex",
      "--id",
      "9",
      "--id",
      "10",
      "--batch-size",
      "2",
    ]);
    expect(calls.map((call) => call.request)).toEqual([
      { batchSize: 100, dryRun: false, ids: [], operation: "reindex" },
      { batchSize: 2, dryRun: false, ids: [9, 10], operation: "reindex" },
    ]);
  });

  it("parses dry-run cleanup and pending processing", async () => {
    const { calls, run } = fixture();
    await run([
      "search",
      "clear",
      "--dry-run",
      "--id",
      "9",
      "--app-directory",
      "../site",
    ]);
    await run(["search", "prune", "--dry-run"]);
    await run(["search", "process"]);
    expect(calls[0]).toEqual({
      directory: "../site",
      request: { batchSize: 100, dryRun: true, ids: [9], operation: "clear" },
      script: "scripts/search.ts",
    });
    expect(calls.slice(1).map((call) => call.request.operation)).toEqual([
      "prune",
      "process",
    ]);
  });

  it("rejects invalid selection or batching before launching a worker", async () => {
    const { calls, run } = fixture();
    await expect(
      run(["search", "reindex", "--batch-size", "0"])
    ).rejects.toBeDefined();
    await expect(
      run(["search", "reindex", "--id", "-1"])
    ).rejects.toBeDefined();
    expect(calls).toEqual([]);
  });
});
