import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let ts;
try {
  ts = require("typescript");
} catch {
  throw new Error(
    "The BDD catalog needs the repository's TypeScript tooling. Install the declared tooling dependencies with pnpm install."
  );
}

const skillRoot = fileURLToPath(new URL("../", import.meta.url));
const repositoryRoot = path.resolve(skillRoot, "../../..");
const keywords = new Set(["Given", "When", "Then", "Step"]);
const exemplars = [
  {
    file: "packages/commerce-b2b/e2e/@commerce/company-login.feature",
    purpose:
      "Reuse parameterized Company Member setup and login across concrete people, Companies, and roles; assert the Company visible to the member.",
  },
  {
    file: "packages/company-registration/e2e/@registration/company-member-invitation.feature",
    purpose:
      "Group examples under a business Rule and pass the coherent Company Role collection as a DataTable. Preserve the invitation/acceptance distinction.",
  },
];

function parseSource(file) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true
  );
  if (source.parseDiagnostics.length > 0) {
    throw new Error(
      `Cannot parse ${file}; repair its TypeScript syntax first.`
    );
  }
  return source;
}

function location(node, source, root) {
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return `${path.relative(root, source.fileName).split(path.sep).join("/")}:${line + 1}`;
}

function unsupported(node, source, root, detail) {
  throw new Error(
    `${location(node, source, root)}: ${detail}. The static catalog cannot resolve this safely; use the configured runner's bddgen export and inspect the reported declaration.`
  );
}

function unwrap(node) {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    node = node.expression;
  }
  return node;
}

function stringValue(node, source, root) {
  node = unwrap(node);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  return unsupported(node, source, root, "Expected a literal string");
}

function properties(node, source, root) {
  node = unwrap(node);
  if (!ts.isObjectLiteralExpression(node)) {
    return unsupported(node, source, root, "Expected literal options");
  }
  const result = new Map();
  for (const property of node.properties) {
    if (
      !ts.isPropertyAssignment(property) ||
      ts.isComputedPropertyName(property.name)
    ) {
      return unsupported(property, source, root, "Computed or spread options");
    }
    result.set(property.name.text, property.initializer);
  }
  return result;
}

function stringList(node, source, root) {
  node = unwrap(node);
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.map((item) => stringValue(item, source, root));
  }
  return [stringValue(node, source, root)];
}

// Read declarations and registrations, never callbacks or function bodies.
function visitDeclarations(node, visit) {
  if (ts.isFunctionLike(node)) {
    return;
  }
  visit(node);
  ts.forEachChild(node, (child) => visitDeclarations(child, visit));
}

function configuredFiles(source, root) {
  const configs = [];
  visitDeclarations(source, (node) => {
    if (
      !ts.isCallExpression(node) ||
      node.expression.getText(source) !== "defineBddConfig"
    ) {
      return;
    }
    const options = properties(node.arguments[0], source, root);
    const steps = options.get("steps");
    const features = options.get("features");
    if (!steps || !features) {
      unsupported(
        node,
        source,
        root,
        "Explicit steps and features globs are required"
      );
    }
    const cwd = path.dirname(source.fileName);
    const expand = (value) =>
      globSync(stringList(value, source, root), { cwd })
        .map((file) => path.resolve(cwd, file))
        .sort();
    configs.push({ steps: expand(steps), features: expand(features) });
  });
  if (configs.length !== 1) {
    throw new Error(
      "Choose a config with exactly one literal defineBddConfig call for this pilot."
    );
  }
  if (configs[0].steps.length === 0) {
    throw new Error(
      "No configured step files found; refusing to report an empty vocabulary."
    );
  }
  return configs[0];
}

function tagsInOptions(node, source, root) {
  if (!node) {
    return null;
  }
  const tags = properties(node, source, root).get("tags");
  return tags ? stringValue(tags, source, root) : null;
}

function pathTags(file, root) {
  return path
    .relative(root, file)
    .split(path.sep)
    .filter((part) => part.startsWith("@"))
    .map((part) => part.split(".")[0]);
}

function extractSteps(file, root) {
  const source = parseSource(file);
  const bindings = new Map();
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const imports = statement.importClause?.namedBindings;
      if (imports && ts.isNamedImports(imports)) {
        for (const item of imports.elements) {
          const keyword = item.propertyName?.text ?? item.name.text;
          if (keywords.has(keyword)) {
            bindings.set(item.name.text, {
              keyword,
              binding: statement.moduleSpecifier.text,
              defaultTags: null,
            });
          }
        }
      }
    }
  }
  visitDeclarations(source, (node) => {
    if (
      !ts.isVariableDeclaration(node) ||
      !ts.isObjectBindingPattern(node.name) ||
      !node.initializer ||
      !ts.isCallExpression(node.initializer) ||
      node.initializer.expression.getText(source) !== "createBdd"
    ) {
      return;
    }
    const defaultTags = tagsInOptions(
      node.initializer.arguments[1],
      source,
      root
    );
    for (const item of node.name.elements) {
      const keyword = item.propertyName?.text ?? item.name.getText(source);
      if (keywords.has(keyword)) {
        bindings.set(item.name.getText(source), {
          keyword,
          binding: "createBdd",
          defaultTags,
        });
      }
    }
  });
  const steps = [];
  visitDeclarations(source, (node) => {
    if (!ts.isCallExpression(node)) {
      return;
    }
    const name = node.expression.getText(source);
    const binding = bindings.get(name);
    if (!binding) {
      if (
        keywords.has(name) ||
        (ts.isPropertyAccessExpression(node.expression) &&
          keywords.has(node.expression.name.text))
      ) {
        unsupported(node, source, root, "Unrecognized step binding");
      }
      return;
    }
    const pattern = unwrap(node.arguments[0]);
    const regexp = ts.isRegularExpressionLiteral(pattern);
    const expression = regexp
      ? pattern.text
      : stringValue(pattern, source, root);
    steps.push({
      ...binding,
      expression,
      patternType: regexp ? "regexp" : "cucumber-expression",
      parameters: regexp
        ? []
        : [...expression.matchAll(/(?<!\\)\{([^{}]*)\}/gu)].map(
            (match) => match[1]
          ),
      location: location(node, source, root),
      pathTags: pathTags(file, root),
      stepTags:
        node.arguments.length > 2
          ? tagsInOptions(node.arguments[1], source, root)
          : null,
    });
  });
  if (steps.length === 0) {
    throw new Error(
      `${path.relative(root, file)}: no supported step registrations found.`
    );
  }
  return steps;
}

export function collectCatalog(
  root,
  config = "tests/e2e/playwright.config.ts"
) {
  const source = parseSource(path.resolve(root, config));
  const files = configuredFiles(source, root);
  return {
    config: path.relative(root, source.fileName),
    stepFiles: files.steps.map((file) => path.relative(root, file)),
    featureFiles: files.features.map((file) => path.relative(root, file)),
    steps: files.steps.flatMap((file) => extractSteps(file, root)),
  };
}

export function authoringPacket(root, catalog) {
  return {
    ...catalog,
    guidance: readFileSync(
      path.join(skillRoot, "references/authoring.md"),
      "utf8"
    ),
    examples: exemplars.map((example) => {
      if (!catalog.featureFiles.includes(example.file)) {
        throw new Error(
          `Teaching example ${example.file} is absent from the configured features; select a current teaching example before continuing.`
        );
      }
      return {
        ...example,
        gherkin: readFileSync(path.join(root, example.file), "utf8"),
      };
    }),
  };
}

export function renderPacket(packet) {
  const lines = [
    "# BDD authoring packet",
    `Config: ${packet.config}`,
    `Inventory: ${packet.steps.length} definitions in ${packet.stepFiles.length} step files; ${packet.featureFiles.length} feature files.`,
    "Static declaration inventory only: no app/config/step modules executed. Includes all canonical definitions, not just one installed composition.",
    "Path, createBdd-default and per-step tags are reported separately. Imported binding defaults, custom parameter transformers, table schemas and runtime conditions are not evaluated; bddgen remains authoritative for matching.",
    "",
    packet.guidance,
    "## Current step vocabulary",
  ];
  for (const step of packet.steps) {
    const scopes = [`path=${step.pathTags.join(" and ") || "none"}`];
    if (step.defaultTags) scopes.push(`default=${step.defaultTags}`);
    if (step.stepTags) scopes.push(`step=${step.stepTags}`);
    lines.push(
      `- ${step.location} [${scopes.join("; ")}; binding=${step.binding}] ${step.keyword} ${JSON.stringify(step.expression)}`
    );
  }
  lines.push(
    "",
    "## Feature inventory",
    ...packet.featureFiles.map((file) => `- ${file}`)
  );
  for (const example of packet.examples) {
    lines.push(
      "",
      `## Teaching example: ${example.file}`,
      example.purpose,
      "```gherkin",
      example.gherkin.trimEnd(),
      "```"
    );
  }
  return `${lines.join("\n")}\n`;
}

function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--json")) {
    throw new Error(
      "Usage: node .agents/skills/playwright-bdd/scripts/catalog.mjs [--json]"
    );
  }
  const packet = authoringPacket(
    repositoryRoot,
    collectCatalog(repositoryRoot)
  );
  process.stdout.write(
    args.includes("--json")
      ? `${JSON.stringify(packet, null, 2)}\n`
      : renderPacket(packet)
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`BDD catalog: ${error.message}\n`);
    process.exitCode = 1;
  }
}
