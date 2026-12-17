import { Effect } from "effect";

import { InvalidComposition } from "./errors.ts";
import type { FileExplanation } from "./model.ts";
import { Workspaces } from "./workspaces.ts";

/** Any change to these can affect every workspace. */
const sharedInputs = new Set([
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "registry.json",
  "components.json",
  "tsconfig.json",
  ".node-version",
  ".npmrc",
  ".github/workflows/registry-integrity.yml",
]);

function sourcePath(file: FileExplanation): string | undefined {
  const { origin } = file;
  if (origin.kind === "template" && origin.external) {
    return undefined;
  }
  return "source" in origin ? origin.source : undefined;
}

export const affectedWorkspaces = Effect.fn("Workspaces.affected")(function* (
  sourceRoot: string,
  changedFiles?: readonly string[]
) {
  const workspaces = yield* Workspaces;
  const references = yield* workspaces.discover(sourceRoot);
  if (references.length === 0) {
    return yield* new InvalidComposition({
      message: "No named workspace definition exists.",
    });
  }
  if (
    changedFiles === undefined ||
    changedFiles.some(
      (file) =>
        sharedInputs.has(file) ||
        (file.startsWith("tools/oxlint/") && !file.endsWith(".md")) ||
        file.startsWith("packages/create-next-hydra/src/") ||
        file === "packages/create-next-hydra/package.json"
    )
  ) {
    return references.map((reference) => reference.name);
  }
  const changes = changedFiles.filter((file) => !file.endsWith(".md"));
  if (changes.length === 0) {
    return [];
  }
  const selected: string[] = [];
  for (const reference of references) {
    if (
      changes.some((file) => file.startsWith(`workspaces/${reference.name}/`))
    ) {
      selected.push(reference.name);
      continue;
    }
    const workspace = yield* workspaces.named(reference);
    const origins = (yield* workspace.explain()).files;
    const sources = origins.flatMap((file) => {
      const source = sourcePath(file);
      return source === undefined ? [] : [source];
    });
    // Package ownership also covers additions and deletions that are absent
    // from the current exact-file explanation. Dependencies are included.
    const directories = new Set(
      sources
        .filter((file) => /^(?:apps|packages)\//u.test(file))
        .map((file) => `${file.split("/").slice(0, 2).join("/")}/`)
    );
    if (
      changes.some(
        (file) =>
          sources.includes(file) ||
          [...directories].some((directory) => file.startsWith(directory))
      )
    ) {
      selected.push(reference.name);
    }
  }
  return selected;
});
