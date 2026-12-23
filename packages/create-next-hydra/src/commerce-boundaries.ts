import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import nodePath from "node:path";

import { Schema } from "effect";

import { isCompositionTemplate } from "./file-policy.ts";

const dependencyEntries = Schema.Record(Schema.String, Schema.String);
const PackageManifest = Schema.Struct({
  dependencies: Schema.optional(dependencyEntries),
  devDependencies: Schema.optional(dependencyEntries),
  exports: Schema.optional(Schema.Record(Schema.String, Schema.Json)),
  optionalDependencies: Schema.optional(dependencyEntries),
  peerDependencies: Schema.optional(dependencyEntries),
});
type PackageManifest = typeof PackageManifest.Type;
const decodeManifest = Schema.decodeUnknownSync(
  Schema.fromJsonString(PackageManifest)
);

const sourceExtensions = new Set([
  ".cjs",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".mts",
  ".ts",
  ".tsx",
]);
const sourceExtensionPattern = /(?:\.[cm]?[jt]sx?)$/u;
const providerTransportVocabularyPattern =
  /commercetools|gql\.tada|@urql|wonka/iu;
const providerFieldKindPattern =
  /["'](?:text|ltext|number|boolean|enum|lenum|money|date|time|datetime|reference|set)["']/u;
const providerPackage = "@repo/commerce-commercetools";
const providerCategoryVocabularyPattern = /\bcommercetoolsCategory\w*\b/iu;

const forbiddenCoreDependencies = new Set([
  "@commercetools/platform-sdk",
  "@commercetools/ts-client",
  "@gql.tada/cli-utils",
  "@repo/commerce-commercetools",
  "@repo/commerce-shopify",
  "@repo/versioned-store",
  "@t3-oss/env-core",
  "@t3-oss/env-nextjs",
  "@urql/core",
  "chalk",
  "commander",
  "dotenv",
  "gql.tada",
  "ora",
  "urql",
  "wonka",
]);

const forbiddenCorePathPrefixes = [
  "cli/",
  "gql/",
  "graphql.ts",
  "keys.ts",
  "lib/client/",
  "lib/custom-fields/",
  "lib/infra/commercetools/",
  "lib/product/",
  "lib/shared/",
  "migrations/",
  "schema/",
] as const;

/**
 * Composition roots that may depend on the Commercetools provider. ct-admin is a
 * Commercetools Merchant Center application, so it is provider-specific by design.
 */
const allowedProviderDependencies = new Set([
  "apps/api/package.json",
  "apps/cli/package.json",
  "apps/ct-admin/package.json",
  "apps/web/package.json",
]);

const posixPath = (path: string) => path.split(nodePath.sep).join("/");

const extension = (path: string) => {
  const match = sourceExtensionPattern.exec(path);
  return match?.[0] ?? "";
};

const readJson = (path: string): PackageManifest =>
  decodeManifest(readFileSync(path, "utf-8"));

const runtimeDirectories = new Set([
  "node_modules",
  "dist",
  "coverage",
  "playwright-report",
  "test-results",
]);

// Inspect the actual composition, including materialized files in ignored
// workspaces. Git's tracked-file inventory is empty for those workspaces.
export const repositoryFiles = (repoRoot: string): readonly string[] => {
  const walk = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      if (entry.name.startsWith(".") || runtimeDirectories.has(entry.name)) {
        return [];
      }
      const filename = nodePath.resolve(directory, entry.name);
      if (entry.isDirectory()) {
        return walk(filename);
      }
      return entry.isFile() ||
        (entry.isSymbolicLink() && statSync(filename).isFile())
        ? [filename]
        : [];
    });
  return ["apps", "packages"].flatMap((directory) =>
    walk(nodePath.resolve(repoRoot, directory))
  );
};

export const extractImportSpecifiers = (source: string): readonly string[] => {
  const specifiers = new Set<string>();
  const patterns = [
    /\bfrom\s*["'](?<specifier>[^"']+)["']/gu,
    /\bimport\s*["'](?<specifier>[^"']+)["']/gu,
    /\bimport\s*\(\s*["'](?<specifier>[^"']+)["']\s*\)/gu,
    /\brequire\s*\(\s*["'](?<specifier>[^"']+)["']\s*\)/gu,
  ];

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match.groups?.specifier;
      if (specifier !== undefined) {
        specifiers.add(specifier);
      }
    }
  }

  return [...specifiers];
};

const dependencyNames = (manifest: PackageManifest) =>
  new Set(
    [
      manifest.dependencies,
      manifest.devDependencies,
      manifest.optionalDependencies,
      manifest.peerDependencies,
    ].flatMap((dependencies) => Object.keys(dependencies ?? {}))
  );

const applicationDependencies = new Set([
  "@repo/commerce-provider",
  "@repo/auth",
  "@repo/auth-clerk",
  "@repo/auth-workos",
]);
const featureDependencies = new Set([
  "@repo/commerce-b2b",
  "@repo/commerce-b2c",
  "@repo/commerce-checkout",
]);
// Catalog and provisioning tooling depends on core, never the reverse.
const coreToolingDependencies = new Set([
  "@repo/cli-core",
  "@repo/commerce-data",
  "migrate-sdk",
]);
const forbiddenDependency = (dependency: string) =>
  forbiddenCoreDependencies.has(dependency) ||
  applicationDependencies.has(dependency);

export const checkCommerceCoreDependencies = (
  dependencies: Iterable<string>
): readonly string[] =>
  [...dependencies].flatMap((dependency) =>
    forbiddenDependency(dependency) ||
    featureDependencies.has(dependency) ||
    coreToolingDependencies.has(dependency)
      ? [`@repo/commerce-core must not depend on ${dependency}`]
      : []
  );

/** Shared models, capability definitions and pure programs must not pull in UI or Next.js. */
const isDomainEntry = (path: string): boolean => {
  const entry = path.replace(/\.[cm]?[jt]sx?$/u, "").replace(/\/index$/u, "");
  return (
    [
      "domain/",
      "services/",
      "lib/checkout/",
      "lib/current-cart/",
      "lib/orders/",
    ].some((prefix) => entry.startsWith(prefix)) ||
    [
      "store",
      "product",
      "product/attributes",
      "product/category",
      "product/cache-tags",
      "product/public-catalog-runtime",
      "product/field-path",
      "product/product-field-path",
      "search-indexing",
      "product/identity",
      "product/image",
      "product/model",
      "product/selection",
      "product/product-model",
      "product/product-model.json",
      "product/product-discovery",
      "product/generated/attributes",
      "e2e/checkout-expectations",
      "e2e/shipping-options-test-control",
      "fulfillment/model",
      "fulfillment/permissions",
      "fulfillment/service",
      "fulfillment/validation",
    ].includes(entry)
  );
};

export const checkCommerceDomainImports = (
  imports: Iterable<string>,
  sourcePath: string
): readonly string[] =>
  [...imports].flatMap((specifier) => {
    const [packageName] = specifier.split("/");
    if (
      ["next", "react", "react-dom", "server-only"].includes(
        packageName ?? ""
      ) ||
      specifier.startsWith("@repo/design-system")
    ) {
      return [
        `${sourcePath} must keep framework imports outside the commerce domain (${specifier})`,
      ];
    }
    let local: string | undefined;
    if (specifier.startsWith("@repo/commerce-core/")) {
      local = specifier.slice("@repo/commerce-core/".length);
    } else if (specifier.startsWith(".")) {
      local = nodePath.posix.normalize(
        nodePath.posix.join(nodePath.posix.dirname(sourcePath), specifier)
      );
    }
    return local !== undefined && !isDomainEntry(local)
      ? [`${sourcePath} must not import storefront implementation ${specifier}`]
      : [];
  });

export const checkDesignSystemCommerceDependencies = (
  dependencies: Iterable<string>
): readonly string[] =>
  [...dependencies]
    .filter((dependency) => dependency.startsWith("@repo/commerce-core"))
    .map(
      (dependency) =>
        `@repo/design-system must use presentation props and slots instead of ${dependency}`
    );

export const checkProviderCoreImports = (
  imports: Iterable<string>,
  sourcePath = ""
): readonly string[] =>
  [...imports]
    .filter(
      (specifier) =>
        !(
          (sourcePath === "orders/workflow.ts" &&
            specifier === "@repo/commerce-core/orders/workflow") ||
          ([
            "orders/workflow-operations.ts",
            "orders/workflow-steps.ts",
          ].includes(sourcePath) &&
            specifier === "@repo/commerce-core/orders/workflow-steps") ||
          (sourcePath === "orders/workflow-dispatch.ts" &&
            specifier === "@repo/commerce-core/orders/workflow-events")
        ) &&
        !(
          sourcePath === "fulfillment/http.ts" &&
          [
            "@repo/commerce-core/fulfillment/authentication",
            "@repo/commerce-core/fulfillment/http",
          ].includes(specifier)
        ) &&
        !(
          sourcePath.startsWith("cli/") &&
          specifier === "@repo/commerce-core/product/generate"
        ) &&
        !(
          sourcePath.startsWith("checkout/") &&
          [
            "@repo/commerce-core/runtime/bindings",
            "@repo/commerce-core/runtime/make-commerce-base-app",
            "@repo/commerce-core/cart/action-result",
          ].includes(specifier)
        ) &&
        !(
          sourcePath === "product/product-discovery.ts" &&
          specifier === "@repo/commerce-core/product/variant-cards"
        ) &&
        !(
          sourcePath.startsWith("http/") &&
          [
            "@repo/commerce-core/cart/public-state",
            "@repo/commerce-core/http/address-book-api",
            "@repo/commerce-core/http/cart-api",
            "@repo/commerce-core/http/commerce-request",
            "@repo/commerce-core/http/product-api",
            "@repo/commerce-core/http/order-api",
            "@repo/commerce-core/lib/cart/utils/anonymous-cart-cookies",
            "@repo/commerce-core/runtime/commerce-request",
            "@repo/commerce-core/runtime/make-commerce-base-app",
          ].includes(specifier)
        )
    )
    .filter(
      (specifier) =>
        specifier === "@repo/commerce-core" ||
        (specifier.startsWith("@repo/commerce-core/") &&
          !isDomainEntry(specifier.slice("@repo/commerce-core/".length)))
    )
    .map(
      (specifier) =>
        `${providerPackage} must use domain entry points instead of ${specifier}`
    );

const dataPackage = "@repo/commerce-data";
const dataToolingOwners = [
  "apps/cli/",
  "packages/commerce-data/",
  "packages/create-next-hydra/",
];
const dataToolingDirectories = [
  "catalog/",
  "cli/",
  "e2e/",
  "provisioning/",
  "testing/",
];

/** Catalog and provisioning tooling runs from the CLI and tests; application code must not load it. */
export const checkCommerceDataImports = (
  imports: Iterable<string>,
  repoPath: string
): readonly string[] => {
  const packagePath = repoPath.split("/").slice(2).join("/");
  if (
    dataToolingOwners.some((owner) => repoPath.startsWith(owner)) ||
    dataToolingDirectories.some((directory) =>
      packagePath.startsWith(directory)
    ) ||
    repoPath.includes(".test.")
  ) {
    return [];
  }
  return [...imports]
    .filter(
      (specifier) =>
        specifier === dataPackage || specifier.startsWith(`${dataPackage}/`)
    )
    .map(
      (specifier) =>
        `${repoPath} must keep catalog and provisioning tooling out of application code (${specifier})`
    );
};

/** Provider tooling may use feature-owned entity schemas and provisioning assemblies, never feature UI. */
export const checkProviderFeatureImports = (
  imports: Iterable<string>,
  sourcePath: string
): readonly string[] =>
  [...imports]
    .filter(
      (specifier) =>
        specifier === "@repo/commerce-b2b" ||
        (specifier.startsWith("@repo/commerce-b2b/") &&
          !specifier.startsWith("@repo/commerce-b2b/domain/") &&
          !(
            (sourcePath.startsWith("provisioning/") ||
              sourcePath.startsWith("cli/")) &&
            [
              "@repo/commerce-b2b/provisioning/pipeline",
              "@repo/commerce-b2b/provisioning/input-models",
              "@repo/commerce-b2b/provisioning/inputs",
              "@repo/commerce-b2b/provisioning/source-inputs",
            ].includes(specifier)
          ))
    )
    .map(
      (specifier) =>
        `${providerPackage} must not import feature implementation ${specifier}`
    );

/** Feature packages own their framework adapters while providers remain application-selected. */
export const checkCommerceB2BDependencies = (
  dependencies: Iterable<string>
): readonly string[] =>
  [...dependencies].flatMap((dependency) =>
    forbiddenDependency(dependency) ||
    ["@repo/commerce-b2c", "@repo/commerce-checkout"].includes(dependency)
      ? [`@repo/commerce-b2b must not depend on ${dependency}`]
      : []
  );

const packageSubpath = (specifier: string, packageName: string) =>
  specifier === packageName ? "." : `.${specifier.slice(packageName.length)}`;

const checkExplicitExports = (
  manifest: PackageManifest,
  packageName: string
): readonly string[] => {
  const { exports } = manifest;
  if (exports === undefined) {
    return [`${packageName} must declare explicit package exports`];
  }

  return Object.entries(exports).flatMap(([subpath, target]) => {
    if (!Schema.is(Schema.String)(target)) {
      return [
        `${packageName} export ${subpath} must declare an explicit file path`,
      ];
    }
    const violations: string[] = [];
    if (subpath.includes("*") || target.includes("*")) {
      violations.push(
        `${packageName} export ${subpath} must not use a wildcard`
      );
    }
    if (!(subpath === "." || subpath.startsWith("./"))) {
      violations.push(
        `${packageName} export ${subpath} is not a package subpath`
      );
    }
    if (!target.startsWith("./")) {
      violations.push(`${packageName} export ${subpath} leaves its package`);
    }
    return violations;
  });
};

const checkImportedSubpaths = (
  files: readonly string[],
  manifest: PackageManifest,
  packageName: string,
  repoRoot: string
): readonly string[] => {
  const exports = new Set(Object.keys(manifest.exports ?? {}));
  const violations: string[] = [];

  for (const file of files) {
    const imports = extractImportSpecifiers(readFileSync(file, "utf-8"));
    for (const specifier of imports) {
      if (
        (specifier === packageName ||
          specifier.startsWith(`${packageName}/`)) &&
        !exports.has(packageSubpath(specifier, packageName))
      ) {
        violations.push(
          `${posixPath(nodePath.relative(repoRoot, file))} imports unsupported ${specifier}`
        );
      }
    }
  }

  return violations;
};

export const checkGeneratedProductAttributesSource = (
  source: string,
  artifactPath: string,
  commerceRoot: string
): readonly string[] => {
  const violations: string[] = [];

  for (const specifier of extractImportSpecifiers(source)) {
    if (specifier === "effect") {
      continue;
    }

    if (specifier.startsWith(".")) {
      const importedPath = nodePath.resolve(
        nodePath.dirname(artifactPath),
        specifier
      );
      if (
        importedPath === commerceRoot ||
        importedPath.startsWith(`${commerceRoot}${nodePath.sep}`)
      ) {
        continue;
      }
    }

    violations.push(
      `product/generated/attributes.ts imports non-core module ${specifier}`
    );
  }

  if (providerTransportVocabularyPattern.test(source)) {
    violations.push(
      "product/generated/attributes.ts contains provider transport vocabulary"
    );
  }

  if (providerFieldKindPattern.test(source)) {
    violations.push(
      "product/generated/attributes.ts contains raw provider field-kind vocabulary"
    );
  }

  return violations;
};

const checkGeneratedProductAttributes = (
  commerceRoot: string
): readonly string[] => {
  const artifactPath = nodePath.resolve(
    commerceRoot,
    "product/generated/attributes.ts"
  );
  return checkGeneratedProductAttributesSource(
    readFileSync(artifactPath, "utf-8"),
    artifactPath,
    commerceRoot
  );
};

export const checkCommerceBoundaries = (
  repoRoot: string
): readonly string[] => {
  const commerceRoot = nodePath.resolve(repoRoot, "packages/commerce-core");
  const providerRoot = nodePath.resolve(
    repoRoot,
    "packages/commerce-commercetools"
  );
  const cmsRoots = [
    nodePath.resolve(repoRoot, "packages/cms-contentful"),
    nodePath.resolve(repoRoot, "packages/cms-contentstack"),
    nodePath.resolve(repoRoot, "packages/cms-drupal"),
  ];
  const commerceManifest = readJson(
    nodePath.resolve(commerceRoot, "package.json")
  );
  const providerManifest = readJson(
    nodePath.resolve(providerRoot, "package.json")
  );
  const allRepositoryFiles = repositoryFiles(repoRoot);
  const commerceFiles = allRepositoryFiles.filter((file) =>
    file.startsWith(`${commerceRoot}${nodePath.sep}`)
  );
  const cmsSourceFiles = allRepositoryFiles.filter(
    (file) =>
      cmsRoots.some((cmsRoot) =>
        file.startsWith(`${cmsRoot}${nodePath.sep}`)
      ) &&
      sourceExtensions.has(extension(file)) &&
      !isCompositionTemplate(file)
  );
  const allSourceFiles = allRepositoryFiles.filter(
    (path) =>
      sourceExtensions.has(extension(path)) && !isCompositionTemplate(path)
  );
  const violations: string[] = [];

  const packages = [
    ["commerce-core", checkCommerceCoreDependencies],
    ["commerce-b2b", checkCommerceB2BDependencies],
    [
      "commerce-b2c",
      (dependencies: Iterable<string>) =>
        checkCommerceCoreDependencies(dependencies).map((message) =>
          message.replace("commerce-core", "commerce-b2c")
        ),
    ],
    [
      "commerce-checkout",
      (dependencies: Iterable<string>) =>
        [...dependencies]
          .filter(forbiddenDependency)
          .map(
            (dependency) =>
              `@repo/commerce-checkout must not depend on ${dependency}`
          ),
    ],
  ] as const;
  for (const [name, checkDependencies] of packages) {
    const manifest = readJson(
      nodePath.resolve(repoRoot, "packages", name, "package.json")
    );
    violations.push(
      ...checkDependencies(Object.keys(manifest.dependencies ?? {})),
      ...checkExplicitExports(manifest, `@repo/${name}`),
      ...checkImportedSubpaths(
        allSourceFiles,
        manifest,
        `@repo/${name}`,
        repoRoot
      )
    );
    for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
      if (
        Schema.is(Schema.String)(target) &&
        !existsSync(nodePath.resolve(repoRoot, "packages", name, target))
      ) {
        violations.push(
          `@repo/${name} export ${subpath} points to missing ${target}`
        );
      }
    }
    if (
      !["commerce-core", "commerce-b2b"].includes(name) &&
      dependencyNames(providerManifest).has(`@repo/${name}`)
    ) {
      violations.push(
        `${providerPackage} must depend on commerce-core without feature implementations (${name})`
      );
    }
  }
  for (const retired of ["commerce", "commerce-contract"]) {
    if (
      existsSync(
        nodePath.resolve(repoRoot, "packages", retired, "package.json")
      )
    ) {
      violations.push(
        `@repo/${retired} is retired; shared commerce belongs in commerce-core`
      );
    }
    for (const file of allSourceFiles) {
      for (const specifier of extractImportSpecifiers(
        readFileSync(file, "utf-8")
      )) {
        if (
          specifier === `@repo/${retired}` ||
          specifier.startsWith(`@repo/${retired}/`)
        ) {
          violations.push(
            `${posixPath(nodePath.relative(repoRoot, file))} imports retired ${specifier}`
          );
        }
      }
    }
  }
  const designSystemRoot = nodePath.resolve(repoRoot, "packages/design-system");
  const designSystem = readJson(
    nodePath.resolve(designSystemRoot, "package.json")
  );
  violations.push(
    ...checkDesignSystemCommerceDependencies(dependencyNames(designSystem))
  );
  for (const file of allSourceFiles) {
    violations.push(
      ...checkCommerceDataImports(
        extractImportSpecifiers(readFileSync(file, "utf-8")),
        posixPath(nodePath.relative(repoRoot, file))
      )
    );
    if (file.startsWith(`${designSystemRoot}${nodePath.sep}`)) {
      violations.push(
        ...checkDesignSystemCommerceDependencies(
          extractImportSpecifiers(readFileSync(file, "utf-8"))
        )
      );
    }
    if (file.startsWith(`${providerRoot}${nodePath.sep}`)) {
      violations.push(
        ...checkProviderCoreImports(
          extractImportSpecifiers(readFileSync(file, "utf-8")),
          posixPath(nodePath.relative(providerRoot, file))
        ),
        ...checkProviderFeatureImports(
          extractImportSpecifiers(readFileSync(file, "utf-8")),
          posixPath(nodePath.relative(providerRoot, file))
        )
      );
    }
    if (
      file.startsWith(`${commerceRoot}${nodePath.sep}`) &&
      !file.includes(".test.")
    ) {
      const relativeFile = posixPath(nodePath.relative(commerceRoot, file));
      if (isDomainEntry(relativeFile)) {
        violations.push(
          ...checkCommerceDomainImports(
            extractImportSpecifiers(readFileSync(file, "utf-8")),
            relativeFile
          )
        );
      }
    }
  }

  for (const dependency of dependencyNames(commerceManifest)) {
    if (forbiddenCoreDependencies.has(dependency)) {
      violations.push(
        `@repo/commerce-core declares forbidden dependency ${dependency}`
      );
    }
  }

  for (const file of commerceFiles) {
    const corePath = posixPath(nodePath.relative(commerceRoot, file));
    if (
      forbiddenCorePathPrefixes.some(
        (prefix) => corePath === prefix || corePath.startsWith(prefix)
      )
    ) {
      violations.push(
        `@repo/commerce-core contains provider-owned path ${corePath}`
      );
    }
  }

  for (const file of cmsSourceFiles) {
    const source = readFileSync(file, "utf-8");
    if (providerCategoryVocabularyPattern.test(source)) {
      violations.push(
        `${posixPath(nodePath.relative(repoRoot, file))} names a provider Category representation`
      );
    }
  }

  for (const directory of ["apps", "packages"] as const) {
    const root = nodePath.resolve(repoRoot, directory);
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue;
      }
      const manifestPath = nodePath.resolve(root, entry.name, "package.json");
      if (!existsSync(manifestPath)) {
        continue;
      }
      const manifest = readJson(manifestPath);
      const manifestRepoPath = posixPath(
        nodePath.relative(repoRoot, manifestPath)
      );
      if (
        dependencyNames(manifest).has(providerPackage) &&
        !allowedProviderDependencies.has(manifestRepoPath) &&
        manifestRepoPath !== "packages/commerce-commercetools/package.json"
      ) {
        violations.push(
          `${manifestRepoPath} must not depend on ${providerPackage}`
        );
      }
    }
  }

  violations.push(
    ...checkExplicitExports(providerManifest, providerPackage),
    ...checkImportedSubpaths(
      allSourceFiles,
      providerManifest,
      providerPackage,
      repoRoot
    ),
    ...checkGeneratedProductAttributes(
      nodePath.resolve(repoRoot, "packages/commerce-core")
    )
  );
  return violations;
};
