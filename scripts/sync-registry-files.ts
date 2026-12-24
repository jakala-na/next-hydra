import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { format } from "oxfmt";

import oxfmtConfig from "../oxfmt.config.ts";

const workspaceRoot = path.resolve(import.meta.dirname, "..");
const checkOnly = process.argv.includes("--check");
const managedSourceDirectory = "registry";
const manifests = [
  {
    item: "cms-payload",
    manifest: "packages/cms-payload/registry.json",
    sourceRoot: "packages/cms-payload",
  },
  {
    item: "cms-payload-brands-runtime",
    manifest: "packages/cms-payload-brands/registry.json",
    sourceRoot: "packages/cms-payload-brands",
  },
  {
    item: "cs-admin",
    manifest: "apps/cs-admin/registry.json",
    sourceRoot: "apps/cs-admin",
  },
  {
    item: "cms-core",
    manifest: "packages/cms-core/registry.json",
    sourceRoot: "packages/cms-core",
  },
  {
    item: "commerce-commercetools-admin",
    manifest: "apps/ct-admin/registry.json",
    sourceRoot: "apps/ct-admin",
  },
  {
    item: "db",
    manifest: "packages/db/registry.json",
    sourceRoot: "packages/db",
  },
  {
    item: "commerce-shopify",
    manifest: "packages/commerce-shopify/registry.json",
    sourceRoot: "packages/commerce-shopify",
  },
  {
    item: "company-registration",
    manifest: "packages/company-registration/registry.json",
    sourceRoot: "packages/company-registration",
  },
  {
    item: "commerce-checkout",
    manifest: "packages/commerce-checkout/registry.json",
    sourceRoot: "packages/commerce-checkout",
  },
  {
    item: "commerce-b2c",
    manifest: "packages/commerce-b2c/registry.json",
    sourceRoot: "packages/commerce-b2c",
  },
  {
    item: "commerce-b2b",
    manifest: "packages/commerce-b2b/registry.json",
    sourceRoot: "packages/commerce-b2b",
  },
  {
    item: "commerce-core",
    manifest: "packages/commerce-core/registry.json",
    sourceRoot: "packages/commerce-core",
  },
  {
    item: "commerce-data",
    manifest: "packages/commerce-data/registry.json",
    sourceRoot: "packages/commerce-data",
  },
  {
    item: "application-lint",
    manifest: "tools/oxlint/registry.json",
    sourceRoot: "tools/oxlint",
  },
  {
    item: "email",
    manifest: "packages/email/registry.json",
    sourceRoot: "packages/email",
  },
  {
    item: "email-preview",
    manifest: "apps/email/registry.json",
    sourceRoot: "apps/email",
  },
  {
    item: "storybook",
    manifest: "apps/storybook/registry.json",
    sourceRoot: "apps/storybook",
  },
  {
    item: "workspace-e2e",
    manifest: "tests/e2e/registry.json",
    sourceRoot: "tests/e2e",
  },
  {
    item: "commerce-admin",
    manifest: "apps/admin/registry.json",
    sourceRoot: "apps/admin",
  },
  {
    item: "workspace-cli",
    manifest: "apps/cli/registry.json",
    sourceRoot: "apps/cli",
  },
  {
    item: "commerce-api-base",
    manifest: "apps/api/registry.json",
    sourceRoot: "apps/api",
  },
  {
    item: "auth-clerk",
    manifest: "packages/auth-clerk/registry.json",
    sourceRoot: "packages/auth-clerk",
  },
  {
    item: "auth-contract",
    manifest: "packages/auth-contract/registry.json",
    sourceRoot: "packages/auth-contract",
  },
  {
    item: "auth-workos",
    manifest: "packages/auth-workos/registry.json",
    sourceRoot: "packages/auth-workos",
  },
  {
    item: "cms-contentful",
    manifest: "packages/cms-contentful/registry.json",
    sourceRoot: "packages/cms-contentful",
  },
  {
    item: "cms-contentstack",
    manifest: "packages/cms-contentstack/registry.json",
    sourceRoot: "packages/cms-contentstack",
  },
  {
    item: "cms-drupal",
    manifest: "packages/cms-drupal/registry.json",
    sourceRoot: "packages/cms-drupal",
  },
  {
    item: "commerce-commercetools",
    manifest: "packages/commerce-commercetools/registry.json",
    sourceRoot: "packages/commerce-commercetools",
  },
  {
    item: "search-contract",
    manifest: "packages/search/registry.json",
    sourceRoot: "packages/search",
  },
  {
    item: "search-algolia",
    manifest: "packages/search-algolia/registry.json",
    sourceRoot: "packages/search-algolia",
  },
  {
    item: "drupal",
    manifest: "apps/drupal/registry.json",
    sourceRoot: "apps/drupal",
  },
];

// The starter data add-on owns every data import source of a package. Listing
// folders, not files, keeps a new import file out of the always-installed item.
const sourceOwners = new Map<string, readonly string[]>([
  ["commerce-b2b-data", ["catalog/", "provisioning/"]],
  ["commerce-b2c-data", ["provisioning/"]],
  [
    "commerce-commercetools-data",
    ["catalog/", "provisioning/", "cli/commands/data.ts"],
  ],
  [
    "commerce-shopify-data",
    [
      "catalog/",
      "provisioning/",
      "cli/data.ts",
      // These tests check storefront reads against the starter catalogs.
      "product/attributes.test.ts",
      "product/model.test.ts",
      "product/product.test.ts",
      "testing/options.ts",
    ],
  ],
]);
const ownerOf = (relativePath: string, items: readonly string[]) =>
  items.find((item) =>
    sourceOwners
      .get(item)
      ?.some((source) =>
        source.endsWith("/")
          ? relativePath.startsWith(source)
          : relativePath === source
      )
  );

const binaryExtensions = new Set([
  ".avif",
  ".eot",
  ".gif",
  ".ico",
  ".jpeg",
  ".jpg",
  ".pdf",
  ".png",
  ".ttf",
  ".webp",
  ".woff",
  ".woff2",
  ".zip",
]);

type SourceRegistry = {
  include?: string[];
  items: {
    files?: { path: string; target?: string; type: string }[];
    meta?: {
      nextHydra?: {
        assets?: { source: string }[];
      };
      composition?: {
        messageDirectory?: string;
        templates?: { source: string; target: string }[];
      };
    };
    name: string;
  }[];
};

// eslint-disable-next-line arrow-body-style -- The block keeps the safety proof adjacent to the assertion.
const readSourceRegistry = (manifest: string): SourceRegistry => {
  // SAFETY: registry files are validated against source-registry.json in the
  // composition tests and registry build before this maintenance script runs.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return JSON.parse(
    readFileSync(path.join(workspaceRoot, manifest), "utf-8")
  ) as SourceRegistry;
};

const declaredAssetSources = new Set(
  manifests.flatMap(({ manifest }) => {
    const registry = readSourceRegistry(manifest);
    return registry.items.flatMap(
      (item) => item.meta?.nextHydra?.assets?.map((asset) => asset.source) ?? []
    );
  })
);

// Shared templates may be referenced by a recipe outside their source package.
const declaredTemplateSources = new Set(
  [
    ...manifests.map(({ manifest }) => manifest),
    "apps/web/registry.json",
  ].flatMap((manifest) =>
    readSourceRegistry(manifest).items.flatMap(
      (item) =>
        item.meta?.composition?.templates?.map((template) => template.source) ??
        []
    )
  )
);

// Registry overlays own their materialized app and test files.
// Do not also claim their source-checkout counterparts as baseline files.
const managedSourceCopies = new Set(
  manifests.flatMap(({ manifest, sourceRoot }) =>
    readSourceRegistry(manifest).items.flatMap((item) => [
      ...(item.meta?.composition?.templates ?? []).flatMap((template) =>
        template.target.startsWith("apps/") ||
        template.target.startsWith("tests/")
          ? [template.target]
          : []
      ),
      ...(item.files ?? []).flatMap((file) => {
        const target = file.target?.replace(/^~\//u, "");
        return (target?.startsWith("apps/") || target?.startsWith("tests/")) &&
          target !== path.posix.join(sourceRoot, file.path)
          ? [target]
          : [];
      }),
    ])
  )
);

function sourceFiles(
  sourceRoot: string,
  registry: SourceRegistry,
  baseItemName: string
) {
  const renderedTargets = new Set(
    registry.items.flatMap(
      (item) =>
        item.meta?.composition?.templates?.map((template) => template.target) ??
        []
    )
  );
  const secondaryItemSources = new Set(
    registry.items
      .filter(
        (item) => item.name !== baseItemName && !sourceOwners.has(item.name)
      )
      .flatMap((item) =>
        (item.files ?? []).map((file) => path.posix.join(sourceRoot, file.path))
      )
  );
  const files = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", sourceRoot],
    {
      cwd: workspaceRoot,
      encoding: "utf-8",
    }
  )
    .split("\n")
    .filter(Boolean)
    .filter((file) => existsSync(path.join(workspaceRoot, file)))
    .filter((file) => path.posix.basename(file) !== "registry.json")
    .filter((file) => !managedSourceCopies.has(file))
    // Feature recipes own SQL copied into the shared execution directory.
    .filter((file) => !file.startsWith("packages/db/migrations/"))
    // An explicit registry overlay replaces its canonical package file.
    .filter(
      (file) =>
        !existsSync(
          path.join(workspaceRoot, sourceRoot, managedSourceDirectory, file)
        )
    )
    // Prototypes are maintainer references, not generated workspace source.
    .filter((file) => !file.startsWith(`${sourceRoot}/prototypes/`))
    // These cart and checkout contracts need both purchasing packages.
    .filter((file) => !file.startsWith("packages/commerce-b2c/testing/"))
    // The SDK runtime harness runs in the maintainer repository.
    .filter(
      (file) =>
        file !== "packages/commerce-core/vitest.workflow.config.ts" &&
        !file.startsWith("packages/commerce-core/orders/testing/")
    )
    // Composition authoring inputs produce ordinary targets; they are not
    // themselves installed into customer workspaces.
    .filter((file) => !file.startsWith(`${sourceRoot}/registry/messages/`))
    .filter((file) => !file.startsWith(`${sourceRoot}/registry/env/`))
    .filter((file) => !declaredTemplateSources.has(file))
    .filter((file) => !renderedTargets.has(file))
    // A colocated manifest may assign exact source files to secondary items.
    .filter((file) => !secondaryItemSources.has(file));

  for (const file of files) {
    if (
      binaryExtensions.has(path.posix.extname(file).toLowerCase()) &&
      !declaredAssetSources.has(file)
    ) {
      throw new Error(
        `${file} is binary and must be declared in meta.nextHydra.assets.`
      );
    }
  }

  const installableFiles = files.filter(
    (file) => !declaredAssetSources.has(file)
  );
  // eslint-disable-next-line unicorn/no-array-sort -- filter returns a fresh array.
  return installableFiles.sort((left, right) => left.localeCompare(right));
}

const formatSource = async (
  filename: string,
  source: string
): Promise<string> => {
  const result = await format(filename, source, oxfmtConfig);

  if (result.errors.length > 0) {
    throw new Error(
      `Could not format ${filename}: ${result.errors
        .map((error) => error.message)
        .join("; ")}`
    );
  }

  return result.code;
};

function collectMessageDirectories(manifest: string): string[] {
  const registry = readSourceRegistry(manifest);
  const directories = registry.items.flatMap((item) => {
    const directory = item.meta?.composition?.messageDirectory;
    return directory ? [directory.replace(/^~\//u, "")] : [];
  });
  const included = (registry.include ?? []).flatMap((file) =>
    collectMessageDirectories(
      path.posix.join(path.posix.dirname(manifest), file)
    )
  );
  return [...directories, ...included];
}

function renderSourceMessageCatalog() {
  const locales = readdirSync(
    path.join(workspaceRoot, "packages/i18n/messages")
  )
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -5));
  // oxlint-disable-next-line unicorn/no-array-sort -- This new list can be sorted in place.
  locales.sort();
  const directories = [...new Set(collectMessageDirectories("registry.json"))];
  // oxlint-disable-next-line unicorn/no-array-sort -- This new list can be sorted in place.
  directories.sort();
  const imports: string[] = [];
  const maps: string[] = [];
  const types = ['(typeof messagesByLocale)["en-US"]'];
  const merges: string[] = [];
  for (const [index, directory] of directories.entries()) {
    const relative = path.posix.relative("packages/i18n", directory);
    const entries: string[] = [];
    const map = `contribution${index}`;
    for (const locale of locales) {
      const name = `${map}_${locale.replaceAll("-", "_")}`;
      const filename = `${directory}/${locale}.json`;
      if (!existsSync(path.join(workspaceRoot, filename))) {
        throw new Error(`Missing message contribution ${filename}`);
      }
      imports.push(
        `import ${name} from ${JSON.stringify(`${relative}/${locale}.json`)} with { type: "json" };`
      );
      entries.push(`${JSON.stringify(locale)}: ${name},`);
    }
    maps.push(
      `const ${map}: LocalizedContribution<typeof ${map}_en_US> = { ${entries.join("\n")} };`
    );
    types.push(`typeof ${map}_en_US`);
    merges.push(
      `mergeJsonObjects(messages, ${map}[locale], ${JSON.stringify(directory)}, "keep-first");`
    );
  }
  return `// Generated by pnpm registry:sync for tests that run from canonical source.
import { mergeJsonObjects } from "../create-next-hydra/src/json-template";
import { catalogLocale, messagesByLocale } from "./messages-by-locale";
${imports.join("\n")}

interface LocalizedContribution<Messages> {
  ${locales.map((locale) => `readonly ${JSON.stringify(locale)}: Messages;`).join("\n")}
}

${maps.join("\n\n")}

type MessageCatalog = ${types.join(" & ")};

export function getMessageCatalog(requestedLocale?: string): MessageCatalog {
  const locale = catalogLocale(requestedLocale);
  const messages = structuredClone(messagesByLocale[locale]);
  // Source tests can see multiple checkout choices. Each workspace composes its own.
  ${merges.join("\n")}
  return messages;
}`;
}

let hasDrift = false;

const generatedManifests = await Promise.all(
  manifests.map(async (definition) => {
    const manifestPath = path.join(workspaceRoot, definition.manifest);
    const registry = readSourceRegistry(definition.manifest);
    const item = registry.items.find(
      (candidate) => candidate.name === definition.item
    );
    if (item === undefined) {
      throw new Error(
        `${definition.manifest} does not define ${definition.item}.`
      );
    }

    const entries = sourceFiles(
      definition.sourceRoot,
      registry,
      definition.item
    ).map((repoPath) => {
      const relativePath = path.posix.relative(definition.sourceRoot, repoPath);
      const managedPrefix = `${managedSourceDirectory}/`;
      const target = relativePath.startsWith(managedPrefix)
        ? relativePath.slice(managedPrefix.length)
        : repoPath;
      return {
        path: relativePath,
        target: `~/${target}`,
        type: "registry:file",
      };
    });
    const owners = registry.items.filter((candidate) =>
      sourceOwners.has(candidate.name)
    );
    const ownerNames = owners.map((owner) => owner.name);
    for (const owner of owners) {
      owner.files = entries.filter(
        (file) => ownerOf(file.path, ownerNames) === owner.name
      );
    }
    item.files = entries.filter(
      (file) => ownerOf(file.path, ownerNames) === undefined
    );

    return {
      current: readFileSync(manifestPath, "utf-8"),
      definition,
      expected: await formatSource(
        definition.manifest,
        JSON.stringify(registry)
      ),
      manifestPath,
    };
  })
);

for (const {
  current,
  definition,
  expected,
  manifestPath,
} of generatedManifests) {
  if (current === expected) {
    continue;
  }

  if (checkOnly) {
    hasDrift = true;
    process.stderr.write(
      `${definition.manifest} does not list the current tracked files. Run pnpm registry:sync.\n`
    );
  } else {
    writeFileSync(manifestPath, expected, "utf-8");
    process.stdout.write(`Updated ${definition.manifest}.\n`);
  }
}

const catalogPath = "packages/i18n/catalog.ts";
const sourceCatalog = await formatSource(
  catalogPath,
  renderSourceMessageCatalog()
);
const catalogDestination = path.join(workspaceRoot, catalogPath);
if (
  !existsSync(catalogDestination) ||
  readFileSync(catalogDestination, "utf-8") !== sourceCatalog
) {
  if (checkOnly) {
    hasDrift = true;
    process.stderr.write(
      `${catalogPath} is out of sync. Run pnpm registry:sync.\n`
    );
  } else {
    writeFileSync(catalogDestination, sourceCatalog, "utf-8");
    process.stdout.write(`Updated ${catalogPath}.\n`);
  }
}

if (hasDrift) {
  process.exitCode = 1;
}
