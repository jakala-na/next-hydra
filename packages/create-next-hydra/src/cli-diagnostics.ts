import { Console, Effect, Option, Schema } from "effect";

const Details = Schema.Record(Schema.String, Schema.Unknown);

export interface CliDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly details: typeof Details.Type;
  readonly recovery: readonly string[];
}

const defaultRecovery = [
  "Run create-next-hydra --help to discover commands and flags.",
  "Run create-next-hydra catalog --details with the same --repo-url and --ref to inspect the source's choices.",
  "Preserve existing files and reconcile the reported phase before retrying. Confirm the intended outcome before choosing a different valid composition.",
];

const DetailValue = Schema.Union([
  Schema.String,
  Schema.Number,
  Schema.Array(Schema.String),
]);

/** Reads one field of a caught error, or nothing when its type differs. */
const readField = <Value>(
  error: unknown,
  name: string,
  schema: Schema.Codec<Value, unknown>
): Value | undefined =>
  Schema.decodeUnknownOption(Schema.Struct({ [name]: schema }))(error).pipe(
    Option.map((fields) => fields[name]),
    Option.getOrUndefined
  );

/** Project only public diagnostic fields; never serialize acquisition causes. */
export function cliDiagnostic(error: unknown): CliDiagnostic {
  const tag = readField(error, "_tag", Schema.String) ?? "CommandFailed";
  if (tag === "ShowHelp") {
    const [first, ...others] = (
      readField(error, "errors", Schema.Array(Schema.Unknown)) ?? []
    ).map(cliDiagnostic);
    if (first) {
      return others.length === 0
        ? first
        : { ...first, details: { errors: [first, ...others] } };
    }
  }
  if (tag === "UserError") {
    const cause = readField(error, "cause", Schema.Unknown);
    if (cause !== undefined && cause !== null) {
      return cliDiagnostic(cause);
    }
  }
  const code =
    readField(error, "code", Schema.String) ??
    tag.replaceAll(/(?<=[a-z0-9])(?=[A-Z])/gu, "_").toUpperCase();
  const message = readField(error, "message", Schema.String);
  const fields = [
    "operation",
    "selection",
    "missing",
    "conflicts",
    "option",
    "argument",
    "value",
    "command",
    "suggestions",
    "directory",
    "phase",
    "failedFile",
    "completedFiles",
    "paths",
    "names",
  ].flatMap((field) => {
    const value = readField(error, field, DetailValue);
    return value === undefined ? [] : [[field, value] as const];
  });
  return {
    code,
    message: message?.trim()
      ? message
      : `${tag} prevented the command from completing. Inspect the reported operation and retry with the same source.`,
    details: {
      ...Object.fromEntries(fields),
      ...readField(error, "details", Details),
    },
    recovery:
      readField(error, "recovery", Schema.Array(Schema.String)) ??
      defaultRecovery,
  };
}

export function reportCliFailure(error: unknown, json: boolean) {
  const diagnostic = cliDiagnostic(error);
  const rendered = json
    ? JSON.stringify({ error: diagnostic })
    : [
        `[${diagnostic.code}] ${diagnostic.message}`,
        ...Object.entries(diagnostic.details).map(
          ([key, value]) => `  ${key}: ${JSON.stringify(value)}`
        ),
        "Recovery:",
        ...diagnostic.recovery.map((step) => `  - ${step}`),
      ].join("\n");
  return Console.error(rendered).pipe(
    Effect.andThen(
      Effect.sync(() => {
        const exitCode = readField(error, "code", Schema.Number) ?? 1;
        process.exitCode = exitCode > 0 ? exitCode : 1;
      })
    )
  );
}
