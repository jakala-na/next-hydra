import { createRequire } from "node:module";

import ts from "typescript";

/** Check emitted application modules against their selected aliases and permission manifests. */
export const composedWebTypeErrors = (
  root: string,
  rendered: ReadonlyMap<string, string>,
  auth: string,
  commerce = "commercetools",
  application: "web" | "admin" = "web"
): readonly string[] => {
  const require = createRequire(import.meta.url);
  const sources = new Map(
    [...rendered].map(([target, source]) => [`${root}${target}`, source])
  );
  const runtime = `${root}apps/web/lib/commerce-runtime.ts`;
  const options: ts.CompilerOptions = {
    esModuleInterop: true,
    jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    noUncheckedIndexedAccess: true,
    paths: {
      "@/*": [`${root}apps/${application}/*`],
      "@repo/*": [`${root}packages/*`],
      "@repo/auth": [`${root}packages/auth-${auth}`],
      "@repo/auth/*": [`${root}packages/auth-${auth}/*`],
      "@repo/commerce-b2b/bindings": [runtime],
      "@repo/commerce-b2b/invitation-bindings": [runtime],
      "@repo/commerce-b2c/bindings": [runtime],
      "@repo/commerce-checkout/bindings": [runtime],
      "@repo/commerce-core/bindings": [runtime],
      "@repo/commerce-provider": [`${root}packages/commerce-${commerce}`],
      "@repo/commerce-provider/*": [`${root}packages/commerce-${commerce}/*`],
      "@repo/commerce-shopify/customer-account/bindings": [runtime],
      "@repo/company-registration/member-invitation-runtime": [
        `${root}apps/web/lib/app-runtime.ts`,
      ],
    },
    resolveJsonModule: true,
    skipLibCheck: true,
    strict: true,
    target: ts.ScriptTarget.ES2022,
  };
  const host = ts.createCompilerHost(options);
  const getSourceFile = host.getSourceFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  const readFile = host.readFile.bind(host);
  const directoryExists = host.directoryExists?.bind(host);
  const sourceDirectories = new Set<string>();
  for (const file of sources.keys()) {
    let directory = file.slice(0, file.lastIndexOf("/"));
    while (directory) {
      sourceDirectories.add(directory);
      directory = directory.slice(0, directory.lastIndexOf("/"));
    }
  }
  host.directoryExists = (directory) =>
    sourceDirectories.has(directory) || (directoryExists?.(directory) ?? false);
  const isOwnedSource = (file: string) =>
    !file.includes("/node_modules/") &&
    (file.startsWith(`${root}apps/`) || file.startsWith(`${root}packages/`));
  host.fileExists = (file) =>
    sources.has(file) || (!isOwnedSource(file) && fileExists(file));
  host.readFile = (file) =>
    sources.get(file) ?? (isOwnedSource(file) ? undefined : readFile(file));
  host.getSourceFile = (
    file,
    languageVersion,
    onError,
    shouldCreateNewSourceFile
  ) => {
    const source = sources.get(file);
    if (source === undefined && isOwnedSource(file)) {
      return undefined;
    }
    return source === undefined
      ? getSourceFile(file, languageVersion, onError, shouldCreateNewSourceFile)
      : ts.createSourceFile(
          file,
          source,
          options.target ?? ts.ScriptTarget.ES2022,
          true
        );
  };
  const targets =
    application === "admin"
      ? [
          "apps/admin/app/(workspace)/layout.tsx",
          "apps/admin/app/(workspace)/page.tsx",
          "apps/admin/app/(workspace)/registration-approvals/page.tsx",
          "apps/admin/app/(workspace)/fulfillment/page.tsx",
          "apps/admin/app/(workspace)/impersonation/page.tsx",
          "apps/admin/lib/admin-registration-actions.ts",
          "apps/admin/next.config.ts",
        ]
      : [
          "apps/web/next.config.ts",
          "apps/web/lib/app-runtime.ts",
          "apps/web/lib/commerce-runtime.ts",
          "apps/web/app/[locale]/account/page.tsx",
          "apps/web/app/[locale]/account/orders/page.tsx",
          "apps/web/app/[locale]/account/orders/[id]/page.tsx",
          "apps/web/app/[locale]/orders/[id]/page.tsx",
          "apps/web/app/[locale]/orders/[id]/access/route.ts",
          "apps/web/app/[locale]/checkout/page.tsx",
          "apps/web/app/api/commerce/[[...rest]]/route.ts",
          "apps/web/app/api/commerce/order-events/route.ts",
          "apps/web/app/api/commerce/fulfillment/[[...rest]]/route.ts",
          "apps/web/app/api/auth/impersonation/[[...rest]]/route.ts",
          "apps/web/app/api/checkout/[[...rest]]/route.ts",
          `apps/web/app/api/webhooks/${auth}/route.ts`,
          "apps/api/env.ts",
          "apps/api/lib/openapi.ts",
        ];
  const program = ts.createProgram(
    [
      require.resolve("next/types/global.d.ts", {
        paths: [`${root}apps/${application}`],
      }),
      ...targets
        .filter((target) => rendered.has(target))
        .map((target) => `${root}${target}`),
    ],
    options,
    host
  );
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    const position =
      diagnostic.file && diagnostic.start !== undefined
        ? diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start)
        : undefined;
    return `${diagnostic.file?.fileName.replace(root, "") ?? "configuration"}:${position ? position.line + 1 : "?"}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`;
  });
};
