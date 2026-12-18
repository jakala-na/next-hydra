import { NodeServices } from "@effect/platform-node";
import { Effect, Exit, FileSystem, Layer, Path, Redacted, Stdio } from "effect";
import { Command } from "effect/cli";
import { TestConsole } from "effect/testing";
import { describe, expect, it } from "vitest";

import { makeAuthCommand } from "./cli";
import {
  AuthProvisioningOutcomeUnknown,
  AuthWebhookProvisioner,
  ProvisionedAuthWebhook,
  authWebhookRuntimeEnvironment,
} from "./provisioning";

const secret = "test-only-signing-secret";

describe("auth provision command output", () => {
  it.each([
    {
      action: "created",
      key: "CLERK_WEBHOOK_SECRET",
      label: "Clerk",
      provider: "clerk",
    },
    {
      action: "unchanged",
      key: "WORKOS_WEBHOOK_SECRET",
      label: "WorkOS",
      provider: "workos",
    },
  ] as const)(
    "shows a safe framed receipt for $provider ($action)",
    async ({ provider, label, key, action }) => {
      await Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const directory = yield* fs.makeTempDirectoryScoped({
            prefix: "auth-output-",
          });
          const outputFile = path.join(directory, "auth.env");
          const inputs: string[] = [];
          const layer = Layer.succeed(
            AuthWebhookProvisioner,
            AuthWebhookProvisioner.of({
              provision: ({ apiUrl }) =>
                Effect.sync(() => {
                  inputs.push(apiUrl);
                  return new ProvisionedAuthWebhook({
                    action,
                    endpointId: "endpoint-example",
                    endpointUrl: `${apiUrl}/api/webhooks/${provider}`,
                    events: ["user.created"],
                    provider,
                    signingSecret: Redacted.make(secret, {
                      label: "authWebhookSigningSecret",
                    }),
                    signingSecretEnvironmentVariable: key,
                  });
                }),
              runtimeEnvironment: authWebhookRuntimeEnvironment(key),
            })
          );
          const exit = yield* Command.runWith(makeAuthCommand(layer), {
            version: "0.0.0",
          })([
            "provision",
            "--api-url",
            "https://api.example.test",
            "--output",
            outputFile,
            "--yes",
          ]).pipe(Effect.exit);
          const stdout = (yield* TestConsole.logLines).join("\n");
          const stderr = (yield* TestConsole.errorLines).join("\n");
          if (Exit.isFailure(exit)) {
            return yield* Effect.failCause(exit.cause);
          }
          expect(Exit.isSuccess(exit)).toBeTruthy();
          for (const fragment of [
            `┌─ Identity · ${label}`,
            `Status: ${action}`,
            "Where: apps/api",
          ]) {
            expect(stdout).toContain(fragment);
          }
          expect(stdout + stderr).not.toContain(secret);
          expect(stderr).toContain("OK  Identity");
          expect({ inputs, saved: yield* fs.exists(outputFile) }).toEqual({
            inputs: ["https://api.example.test"],
            saved: true,
          });
        })
      ).pipe(
        Effect.provide([
          NodeServices.layer,
          TestConsole.layer,
          Stdio.layerTest({ stdoutIsTerminal: Effect.succeed(false) }),
        ]),
        Effect.runPromise
      );
    }
  );

  it("stops without a success report or credential file when the provider outcome is unknown", async () => {
    await Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const directory = yield* fs.makeTempDirectoryScoped({
          prefix: "auth-output-failed-",
        });
        const outputFile = path.join(directory, "auth.env");
        const layer = Layer.succeed(
          AuthWebhookProvisioner,
          AuthWebhookProvisioner.of({
            provision: () =>
              Effect.fail(
                new AuthProvisioningOutcomeUnknown({
                  cause: new Error("Connection closed"),
                  message: "Creation outcome unknown",
                  operation: "create webhook",
                  provider: "workos",
                })
              ),
            runtimeEnvironment: authWebhookRuntimeEnvironment(
              "WORKOS_WEBHOOK_SECRET"
            ),
          })
        );
        const exit = yield* Command.runWith(makeAuthCommand(layer), {
          version: "0.0.0",
        })([
          "provision",
          "--api-url",
          "https://api.example.test",
          "--output",
          outputFile,
          "--yes",
        ]).pipe(Effect.exit);
        expect(Exit.isFailure(exit)).toBeTruthy();
        expect((yield* TestConsole.logLines).join("\n")).not.toContain(
          "┌─ Identity"
        );
        const stderr = (yield* TestConsole.errorLines).join("\n");
        expect(stderr).toContain("FAIL  Identity");
        expect(stderr).toContain("STOPPED");
        expect(yield* fs.exists(outputFile)).toBeFalsy();
      })
    ).pipe(
      Effect.provide([
        NodeServices.layer,
        TestConsole.layer,
        Stdio.layerTest({ stdoutIsTerminal: Effect.succeed(false) }),
      ]),
      Effect.runPromise
    );
  });
});
