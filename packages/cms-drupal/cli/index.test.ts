import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";

import { NodeServices } from "@effect/platform-node";
import { Cause, Effect, Exit, Sink, Stdio, Stream } from "effect";
import { Command } from "effect/cli";
import { ChildProcessSpawner } from "effect/process";
import { TestConsole } from "effect/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { generateDrupalGraphql } from "../scripts/gql-sync";
import { createCmsCommand } from "./index";

// oxlint-disable-next-line anti-slop/no-module-mocking -- The command calls the GraphQL generator directly, which needs a live site.
vi.mock(import("../scripts/gql-sync"), () => ({
  generateDrupalGraphql: vi.fn<() => Promise<void>>(),
}));

const installedRuntime = {
  DRUPAL_BASE_URL: "https://drupal.example.test",
  DRUPAL_PREVIEWER_CLIENT_ID: "previewer",
  DRUPAL_PREVIEWER_CLIENT_SECRET: "previewer-fixture",
  DRUPAL_VIEWER_CLIENT_ID: "viewer",
  DRUPAL_VIEWER_CLIENT_SECRET: "viewer-fixture",
  REVALIDATION_SECRET: "revalidation-fixture",
};

const failureMessage = (exit: Exit.Exit<unknown, unknown>) => {
  const failure = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
  return failure instanceof Error ? failure.message : "";
};

describe("Drupal provision command", () => {
  let directory: string;
  let runtimeDirectory: string | undefined;

  beforeEach(async () => {
    vi.mocked(generateDrupalGraphql).mockReset().mockResolvedValue(undefined);
    directory = await mkdtemp(path.join(tmpdir(), "drupal-cli-"));
    runtimeDirectory = undefined;
  });

  afterEach(async () => {
    await rm(directory, { force: true, recursive: true });
    if (runtimeDirectory) {
      await rm(runtimeDirectory, { force: true, recursive: true });
    }
  });

  const provision = async (args: readonly string[], installerExitCode = 0) => {
    const commands: string[] = [];
    const processes = ChildProcessSpawner.make((command) => {
      if (command._tag !== "StandardCommand") {
        return Effect.die("Expected one installer command");
      }
      commands.push(`${command.command} ${command.args.map(String).join(" ")}`);
      const [, runtimeFile] = command.args.map(String);
      if (!runtimeFile) {
        return Effect.die("Expected the private runtime file path");
      }
      runtimeDirectory = path.dirname(runtimeFile);
      return Effect.promise(async () => {
        await writeFile(
          runtimeFile,
          Object.entries(installedRuntime)
            .map(([key, value]) => `${key}=${value}`)
            .join("\n"),
          { mode: 0o600 }
        );
        return ChildProcessSpawner.makeHandle({
          all: Stream.empty,
          exitCode: Effect.succeed(
            ChildProcessSpawner.ExitCode(installerExitCode)
          ),
          exitStatus: Effect.succeed({
            _tag: "Exited",
            code: ChildProcessSpawner.ExitCode(installerExitCode),
          }),
          getInputFd: () => Sink.drain,
          getOutputFd: () => Stream.empty,
          isRunning: Effect.succeed(false),
          kill: () => Effect.void,
          pid: ChildProcessSpawner.ProcessId(1),
          stderr: Stream.empty,
          stdin: Sink.drain,
          stdout: Stream.empty,
          unref: Effect.succeed(Effect.void),
        });
      });
    });
    const output = await Effect.gen(function* () {
      const exit = yield* Command.runWith(
        createCmsCommand(Effect.die("No CMS configuration reads expected")),
        { version: "0.0.0" }
      )(["provision", "--app-directory", directory, ...args]).pipe(Effect.exit);
      return {
        exit,
        stderr: (yield* TestConsole.errorLines).join("\n"),
        stdout: (yield* TestConsole.logLines).join("\n"),
      };
    }).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, processes),
      Effect.provide([
        NodeServices.layer,
        TestConsole.layer,
        Stdio.layerTest({ stdoutIsTerminal: Effect.succeed(false) }),
      ]),
      Effect.runPromise
    );
    return { ...output, commands };
  };

  it("publishes the installer's credentials to a new private file", async () => {
    const destination = path.join(directory, "cms.env");
    const output = await provision(["--output", destination, "--yes"]);
    const published = await readFile(destination, "utf-8");
    const { mode } = await stat(destination);

    expect(output.commands).toEqual([
      `ddev install ${runtimeDirectory}/runtime.env`,
    ]);
    expect({
      published: output.stderr.includes(
        "OK  CMS · Publish runtime credentials"
      ),
      receipt: output.stdout.includes("┌─ CMS · Drupal"),
      reportsDestination: output.stdout.includes(destination),
      runtimeFileRemoved: !existsSync(runtimeDirectory ?? directory),
      succeeded: Exit.isSuccess(output.exit),
    }).toEqual({
      published: true,
      receipt: true,
      reportsDestination: true,
      runtimeFileRemoved: true,
      succeeded: true,
    });
    expect(generateDrupalGraphql).toHaveBeenCalledExactlyOnceWith({
      authUri: "https://drupal.example.test/oauth/token",
      clientId: "viewer",
      clientSecret: "viewer-fixture",
      graphqlUri: "https://drupal.example.test/graphql",
    });
    expect({
      mode: mode.toString(8).slice(-3),
      values: parseEnv(published),
    }).toEqual({ mode: "600", values: installedRuntime });
    expect(output.stdout).not.toContain("viewer-fixture");
  });

  it("publishes nothing when the installer fails", async () => {
    const destination = path.join(directory, "cms.env");
    const output = await provision(["--output", destination, "--yes"], 1);

    expect(output.commands).toHaveLength(1);
    expect({
      installerFailed: output.stderr.includes(
        "FAIL  CMS · Run the Drupal installer"
      ),
      published: existsSync(destination),
      receipt: output.stdout.includes("┌─ CMS · Drupal"),
      runtimeFileRemoved: !existsSync(runtimeDirectory ?? directory),
      stopped: output.stderr.includes("STOPPED"),
    }).toEqual({
      installerFailed: true,
      published: false,
      receipt: false,
      runtimeFileRemoved: true,
      stopped: true,
    });
    expect(generateDrupalGraphql).not.toHaveBeenCalled();
  });

  it("requires a public base URL before installing for Vercel", async () => {
    const output = await provision(["--store", "vercel", "--yes"]);

    expect(output.commands).toEqual([]);
    expect(failureMessage(output.exit)).toContain("--base-url");
  });

  it("rejects a local DDEV base URL for Vercel before installing", async () => {
    const output = await provision([
      "--store",
      "vercel",
      "--base-url",
      "https://drupal.ddev.site",
      "--yes",
    ]);

    expect(output.commands).toEqual([]);
    expect(failureMessage(output.exit)).toContain("public HTTPS");
  });
});
