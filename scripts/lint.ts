// Lints the source once, templates included. Errors listed in
// lint-baseline.json are known; any other error fails. `--update` records the
// current errors after some have been fixed.
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Repository scripts use the Node API directly.
import { spawnSync } from "node:child_process";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Repository scripts use the Node API directly.
import { readFileSync, writeFileSync } from "node:fs";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Repository scripts use the Node API directly.
import path from "node:path";

interface Diagnostic {
  readonly code?: string;
  readonly filename: string;
  readonly labels?: readonly {
    readonly span: { readonly column?: number; readonly line?: number };
  }[];
  readonly message: string;
  readonly severity: string;
}

interface LintReport {
  readonly diagnostics: readonly Diagnostic[];
  readonly number_of_files: number;
}

/** Number of known errors for each file and rule. */
type Baseline = Record<string, Record<string, number>>;

const root = path.resolve(import.meta.dirname, "..");
const baselineFile = path.join(root, "lint-baseline.json");

function lint(config: string): LintReport {
  const result = spawnSync(
    path.join(root, "node_modules/.bin/oxlint"),
    ["--config", config, "--format", "json"],
    { cwd: root, encoding: "utf-8", maxBuffer: 256 * 1024 * 1024 }
  );
  // Oxlint exits with 1 both for lint errors and for a broken configuration.
  // Only the former prints a report.
  if (!result.stdout.trimStart().startsWith("{")) {
    throw new Error(
      `oxlint --config ${config} failed:\n${result.stdout}${result.stderr}`
    );
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: Oxlint's JSON format has this shape.
  const report = JSON.parse(result.stdout) as LintReport;
  if (report.number_of_files === 0) {
    throw new Error(`oxlint --config ${config} inspected no files.`);
  }
  return report;
}

function byName<Value>(
  entries: ReadonlyMap<string, Value>
): (readonly [string, Value])[] {
  // oxlint-disable-next-line unicorn/no-array-sort -- This sorts a fresh copy.
  return [...entries].sort(([left], [right]) => left.localeCompare(right));
}

const reports = ["oxlint.config.ts", "oxlint.templates.config.ts"].map(lint);
const errors = reports
  .flatMap((report) => report.diagnostics)
  .filter((diagnostic) => diagnostic.severity === "error");

const found = new Map<string, Map<string, Diagnostic[]>>();
for (const error of errors) {
  const rules = found.get(error.filename) ?? new Map<string, Diagnostic[]>();
  const rule = error.code ?? "unknown";
  rules.set(rule, [...(rules.get(rule) ?? []), error]);
  found.set(error.filename, rules);
}

if (process.argv.includes("--update")) {
  const baseline: Baseline = {};
  for (const [file, rules] of byName(found)) {
    baseline[file] = Object.fromEntries(
      byName(rules).map(([rule, diagnostics]) => [rule, diagnostics.length])
    );
  }
  writeFileSync(baselineFile, `${JSON.stringify(baseline, null, 2)}\n`);
  process.stdout.write(`Recorded ${errors.length} known lint errors.\n`);
} else {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: `--update` writes this file.
  const baseline = JSON.parse(readFileSync(baselineFile, "utf-8")) as Baseline;
  let unexpected = 0;
  for (const [file, rules] of found) {
    for (const [rule, diagnostics] of rules) {
      const known = baseline[file]?.[rule] ?? 0;
      if (diagnostics.length > known) {
        unexpected += diagnostics.length - known;
        const recorded = known > 0 ? ` (${known} already known)` : "";
        process.stderr.write(`${file}: ${rule}${recorded}\n`);
        for (const { labels, message } of diagnostics) {
          const span = labels?.[0]?.span;
          process.stderr.write(
            `  ${span?.line ?? 1}:${span?.column ?? 1} ${message}\n`
          );
        }
      }
    }
  }
  const files = reports.reduce(
    (total, report) => total + report.number_of_files,
    0
  );
  if (unexpected > 0) {
    process.stderr.write(`\n${unexpected} new lint errors.\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(
      `No new lint errors in ${files} files; ${errors.length} known errors remain.\n`
    );
  }
}
