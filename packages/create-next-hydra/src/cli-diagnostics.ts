import { Console, Effect } from "effect";

export interface CliDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
  readonly recovery: readonly string[];
}

const defaultRecovery = [
  "Run create-next-hydra --help to discover commands and flags.",
  "Run create-next-hydra catalog --details with the same --repo-url and --ref to inspect the source's choices.",
  "Preserve existing files and reconcile the reported phase before retrying. Confirm the intended outcome before choosing a different valid composition.",
];

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};

/** Project only public diagnostic fields; never serialize acquisition causes. */
export function cliDiagnostic(error: unknown): CliDiagnostic {
  const value = record(error);
  if (
    value._tag === "ShowHelp" &&
    Array.isArray(value.errors) &&
    value.errors.length
  ) {
    const diagnostics = value.errors.map(cliDiagnostic);
    const first = diagnostics[0]!;
    return diagnostics.length === 1
      ? first
      : { ...first, details: { errors: diagnostics } };
  }
  if (value._tag === "UserError" && value.cause)
    return cliDiagnostic(value.cause);
  const tag = typeof value._tag === "string" ? value._tag : "CommandFailed";
  const code =
    typeof value.code === "string"
      ? value.code
      : tag.replace(/([a-z0-9])([A-Z])/gu, "$1_$2").toUpperCase();
  const details: Record<string, unknown> = {};
  for (const field of [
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
  ]) {
    const fieldValue = value[field];
    if (
      typeof fieldValue === "string" ||
      typeof fieldValue === "number" ||
      (Array.isArray(fieldValue) &&
        fieldValue.every((item) => typeof item === "string"))
    )
      details[field] = fieldValue;
  }
  if (typeof value.details === "object" && value.details !== null)
    Object.assign(details, value.details);
  const recovery =
    Array.isArray(value.recovery) &&
    value.recovery.every((item) => typeof item === "string")
      ? value.recovery
      : defaultRecovery;
  return {
    code,
    message:
      typeof value.message === "string" && value.message.trim()
        ? value.message
        : `${tag} prevented the command from completing. Inspect the reported operation and retry with the same source.`,
    details,
    recovery,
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
        const value = record(error);
        process.exitCode =
          typeof value.code === "number" && value.code > 0 ? value.code : 1;
      })
    )
  );
}
