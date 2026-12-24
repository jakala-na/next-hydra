import { readFile } from "node:fs/promises";

import { toUserError } from "@repo/cli-core/user-error";
import { Config, Effect, Option, Redacted } from "effect";
import { Flag } from "effect/cli";

import { managementClient } from "./management";

export const tokenConfig = (name: string) =>
  Config.Redacted(name).pipe(Config.withDefault(Redacted.make("")));

export const targetFlags = {
  contentfulEnvironment: Flag.String("contentful-environment").pipe(
    Flag.optional,
    Flag.withDescription("Environment ID of the Contentful app installation")
  ),
  spaceId: Flag.String("space-id").pipe(
    Flag.optional,
    Flag.withDescription("Space ID of the Contentful app installation")
  ),
};

function targetId(
  key: string,
  configured: Option.Option<string>,
  flag: Option.Option<string>
) {
  const value = Option.getOrUndefined(configured);
  const supplied = Option.getOrUndefined(flag);
  if (value !== undefined && supplied !== undefined && value !== supplied) {
    throw new Error(`Target conflicts with the app installation's ${key}.`);
  }
  const id = value ?? supplied;
  if (!id || !/^[a-zA-Z0-9_-]+$/u.test(id)) {
    throw new Error(`Supply a valid ${key} for the app installation.`);
  }
  return id;
}

async function generateToken(
  space: string,
  environment: string,
  appId: string,
  keyFile: string
) {
  const privateKey = await readFile(keyFile, "utf-8").catch(() => {
    throw new Error(
      "Cannot read CONTENTFUL_APP_PRIVATE_KEY_FILE. Use the full path to your downloaded PEM file."
    );
  });
  const { getManagementToken } =
    await import("@contentful/node-apps-toolkit/keys");
  try {
    const token = await getManagementToken(privateKey, {
      appInstallationId: appId,
      environmentId: environment,
      host: "https://api.contentful.com",
      reuseToken: false,
      spaceId: space,
    });
    return Redacted.make(token);
  } catch {
    // Toolkit failures may carry the signed request, so never print the cause.
    throw new Error(
      `Could not generate a Contentful app token for ${space}/${environment}. Check the app definition ID, matching private key and installation in this environment.`
    );
  }
}

export const prepareInstallation = (options: {
  spaceId: Option.Option<string>;
  contentfulEnvironment: Option.Option<string>;
}) =>
  Effect.gen(function* () {
    const config = yield* Config.all({
      appId: Config.String("CONTENTFUL_APP_DEFINITION_ID").pipe(
        Config.withDefault("")
      ),
      keyFile: Config.String("CONTENTFUL_APP_PRIVATE_KEY_FILE").pipe(
        Config.withDefault("")
      ),
      appToken: tokenConfig("CONTENTFUL_APP_ACCESS_TOKEN"),
      environment: Config.option(
        Config.NonEmptyString("CONTENTFUL_ENVIRONMENT")
      ),
      space: Config.option(Config.NonEmptyString("CONTENTFUL_SPACE_ID")),
    });
    return yield* Effect.try({
      catch: toUserError,
      try: () => {
        const space = targetId(
          "CONTENTFUL_SPACE_ID",
          config.space,
          options.spaceId
        );
        const environment = targetId(
          "CONTENTFUL_ENVIRONMENT",
          config.environment,
          options.contentfulEnvironment
        );
        const supplied = Boolean(Redacted.value(config.appToken));
        if (supplied && (config.appId || config.keyFile)) {
          throw new Error(
            "Unset CONTENTFUL_APP_ACCESS_TOKEN before using the Contentful app definition and key file."
          );
        }
        if (
          !supplied &&
          (!/^[a-zA-Z0-9_-]+$/u.test(config.appId) || !config.keyFile.trim())
        ) {
          throw new Error(
            "Set CONTENTFUL_APP_DEFINITION_ID and CONTENTFUL_APP_PRIVATE_KEY_FILE for your Contentful app, or supply CONTENTFUL_APP_ACCESS_TOKEN."
          );
        }
        // Provisioning can wait for confirmation before starting the token lifetime.
        const connect = Effect.tryPromise({
          catch: toUserError,
          try: async () => {
            const appToken = supplied
              ? config.appToken
              : await generateToken(
                  space,
                  environment,
                  config.appId,
                  config.keyFile
                );
            return {
              appToken,
              client: managementClient(space, environment, appToken),
            };
          },
        });
        return { connect, environment, space };
      },
    });
  });
