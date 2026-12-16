import { Schema } from "effect";

type JsonObject = Record<string, unknown>;

const isObject: (value: unknown) => value is JsonObject = Schema.is(
  Schema.Record(Schema.String, Schema.Unknown)
);
const isText = Schema.is(Schema.String);

export function parseJsonObject(source: string, file: string): JsonObject {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch (error) {
    throw new Error(`Invalid JSON in ${file}`, { cause: error });
  }
  if (!isObject(value)) {
    throw new Error(`Expected a JSON object in ${file}`);
  }
  return value;
}

export function mergeJsonObjects<
  Base extends JsonObject,
  Contribution extends JsonObject,
>(
  target: Base,
  contribution: Contribution,
  file: string,
  duplicateStrings: "reject" | "keep-first" = "reject",
  parent: readonly string[] = []
): asserts target is Base & Contribution {
  for (const [key, value] of Object.entries(contribution)) {
    const location = [...parent, key];
    if (Object.hasOwn(target, key)) {
      const current = target[key];
      if (
        duplicateStrings === "keep-first" &&
        isText(current) &&
        isText(value)
      ) {
        continue;
      }
      if (!isObject(current) || !isObject(value)) {
        throw new Error(`Duplicate JSON key ${location.join(".")} in ${file}`);
      }
      mergeJsonObjects(current, value, file, duplicateStrings, location);
    } else {
      Object.defineProperty(target, key, {
        configurable: true,
        enumerable: true,
        value: structuredClone(value),
        writable: true,
      });
    }
  }
}
