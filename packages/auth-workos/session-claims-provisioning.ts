import { makeSessionClaimsHttp } from "@repo/auth-contract/session-claims-http";
import {
  planSessionClaims,
  SessionClaimsProvisioner,
  SessionClaimsProvisioningError,
} from "@repo/auth-contract/session-claims-provisioning";
import { Config, ConfigProvider, Effect, Layer, Schema } from "effect";
import type { Redacted } from "effect";

const Template = Schema.Struct({ content: Schema.String });
const invalidTemplate = () =>
  new SessionClaimsProvisioningError({
    message:
      "WorkOS JWT template must be a JSON object with optional {{ expressions }}. No template was changed.",
  });

/** Split only top-level entries; preserve native expressions and nested values verbatim. */
export const workosTemplateClaims = (content: string) =>
  // oxlint-disable-next-line complexity -- Native template splitting tracks JSON nesting, escaped strings, and WorkOS expressions together.
  Effect.gen(function* () {
    const text = content.trim() || "{}";
    if (!text.startsWith("{") || !text.endsWith("}") || text.includes("{%")) {
      return yield* invalidTemplate();
    }
    const entries: string[] = [];
    let start = 1;
    let depth = 0;
    let quoted = false;
    let escaped = false;
    let expression = false;
    let expressionQuote = "";
    for (let index = 1; index < text.length - 1; index += 1) {
      const char = text[index];
      if (expression) {
        if (escaped) {
          escaped = false;
        } else if (char === "\\") {
          escaped = true;
        } else if (expressionQuote) {
          if (char === expressionQuote) {
            expressionQuote = "";
          }
        } else if (char === "'" || char === '"') {
          expressionQuote = char;
        } else if (char === "}" && text[index + 1] === "}") {
          expression = false;
          index += 1;
        }
        continue;
      }
      if (quoted) {
        if (escaped) {
          escaped = false;
        } else if (char === "\\") {
          escaped = true;
        } else if (char === '"') {
          quoted = false;
        }
        continue;
      }
      if (char === '"') {
        quoted = true;
      } else if (char === "{" && text[index + 1] === "{") {
        expression = true;
        index += 1;
      } else if (char === "{" || char === "[") {
        depth += 1;
      } else if (char === "}" || char === "]") {
        depth -= 1;
      } else if (char === "," && depth === 0) {
        entries.push(text.slice(start, index));
        start = index + 1;
      }
      if (depth < 0) {
        return yield* invalidTemplate();
      }
    }
    if (depth !== 0 || quoted || expression) {
      return yield* invalidTemplate();
    }
    const last = text.slice(start, -1);
    if (last.trim()) {
      entries.push(last);
    } else if (entries.length) {
      return yield* invalidTemplate();
    }
    const claims: Record<string, string> = {};
    for (const entry of entries) {
      const match =
        /^\s*(?<key>"(?:[^"\\]|\\.)*")\s*:\s*(?<value>[\s\S]+)$/u.exec(entry);
      if (!match?.groups?.key || !match.groups.value?.trim()) {
        return yield* invalidTemplate();
      }
      const key = yield* Schema.decodeEffect(
        Schema.fromJsonString(Schema.String)
      )(match.groups.key).pipe(Effect.mapError(invalidTemplate));
      if (Object.hasOwn(claims, key)) {
        return yield* invalidTemplate();
      }
      Object.defineProperty(claims, key, {
        configurable: true,
        enumerable: true,
        value: match.groups.value.trim(),
        writable: true,
      });
    }
    return claims;
  });

export const makeWorkosSessionClaimsProvisioner = (
  secret: Redacted.Redacted,
  fetchApi: typeof fetch = globalThis.fetch
): SessionClaimsProvisioner["Service"] => {
  const request = makeSessionClaimsHttp(
    "https://api.workos.com",
    secret,
    fetchApi
  );
  const read = Effect.fn("WorkosSessionClaims.read")(function* () {
    const value = yield* request(
      "GET",
      "/user_management/jwt_template",
      undefined,
      true
    );
    if (value === undefined) {
      return "{}";
    }
    const template = yield* Schema.decodeUnknownEffect(Template)(value).pipe(
      Effect.mapError(
        () =>
          new SessionClaimsProvisioningError({
            message: "WorkOS returned an invalid JWT template response.",
          })
      )
    );
    return template.content;
  });
  return SessionClaimsProvisioner.of({
    provision: Effect.fn("WorkosSessionClaims.provision")(function* ({
      definitions,
      dryRun,
    }) {
      const content = yield* read();
      const current = yield* workosTemplateClaims(content);
      const plan = yield* planSessionClaims(
        current,
        definitions,
        (key) => `{{ user.metadata.${key} }}`
      );
      const receipt = {
        claims: plan.claims,
        removed: plan.removed,
        target: "WorkOS customer environment",
      };
      if (!plan.changed) {
        return { ...receipt, action: "unchanged" as const };
      }
      if (dryRun) {
        return { ...receipt, action: "planned" as const };
      }
      const next = `{\n${Object.entries(plan.next)
        .map(([name, value]) => `  ${JSON.stringify(name)}: ${value}`)
        .join(",\n")}\n}`;
      yield* request("PUT", "/user_management/jwt_template", { content: next });
      const saved = yield* workosTemplateClaims(yield* read());
      if (
        Object.keys(saved).length !== Object.keys(plan.next).length ||
        Object.entries(plan.next).some(([key, value]) => saved[key] !== value)
      ) {
        return yield* new SessionClaimsProvisioningError({
          message:
            "WorkOS did not retain the requested session claims. Read the current JWT template before retrying.",
        });
      }
      return { ...receipt, action: "updated" as const };
    }),
  });
};

export const createWorkosSessionClaimsLayer = <E, R>(
  provider: Effect.Effect<ConfigProvider.ConfigProvider, E, R>
) =>
  Layer.effect(
    SessionClaimsProvisioner,
    Config.schema(
      Schema.RedactedFromValue(Schema.NonEmptyString),
      "WORKOS_API_KEY"
    ).pipe(Effect.map(makeWorkosSessionClaimsProvisioner))
  ).pipe(Layer.provide(ConfigProvider.layer(provider)));
