# create-next-hydra

## 0.8.1

### Patch Changes

- dbdba59: The CLI now accepts `catalog:` for a patched dependency when the default pnpm catalog pins the exact version required by the patch.

  Workspace composition now skips generated `.canvas/` directories and excludes them from Turbo task inputs. New projects also ignore `.canvas/` and `next-env.d.ts` in Git.

- e13b356: Use TypeScript 7.1.2 when validating templates and transforming source during composition. The CLI now uses the native compiler for these steps and reports its diagnostics for invalid templates.

## 0.8.0

### Minor Changes

- 0f16d34: Create a Contentful site or storefront with `--cms contentful`. Provider and add-on names now come from the source registry. Select a configured publisher explicitly with `--cms acme:contentful` or `--add-on acme:commerce/reports`.

  The catalog discovers configured registry indexes and applies the same automatic recipe choices as creation. Use `catalog --details` to see which choices supply required capabilities and `catalog --graph` for the full dependency graph.

  Recipes can match a purchasing choice across providers and require exactly one implementation of each capability. Upgrade the CLI before using a source registry that declares these fields. If your integrations reference internal recipe or package IDs, check `catalog --graph` for their new `recipe/` and `package/` paths. Commerce workspaces must select `commerce.purchasing` and `commerce.checkout` through recipes. B2B also requires `administration.host`. This release removes the blended storefront and deprecated add-on aliases. Use `customer-impersonation` with a host choice and select a search provider for header search.

## 0.7.1

### Patch Changes

- e038272: Resolve each project's dependencies from its own manifests and selected patches. New projects created with `--no-install` support a frozen first install. Named workspaces keep their own lockfiles across refreshes.

## 0.7.0

### Minor Changes

- a590650: Remove the `--preset` flag, registry preset items and the catalog's `presets` field. Use the stack builder to share a selection or copy a command with explicit provider, recipe and add-on flags. Existing projects need no changes.

### Patch Changes

- 70d8460: Show the available provider flags when a choice is missing, explain when a service can be omitted, and finish project creation with a command to reopen the saved setup guide.

## 0.6.0

### Minor Changes

- 540ddad: Compose commerce from explicit choices and provision more of the stack from the generated CLI.

  - **Commerce choices:** pick purchasing and checkout with `--recipe <group>=<choice>`, for example `--recipe commerce.purchasing=b2b --recipe commerce.checkout=hosted`. Shopify is now a Commerce provider, and commercetools adds B2C purchasing, hosted checkout and a Merchant Center app.
  - **Discovery and previews:** `catalog` (with `--details`) lists providers, add-ons and recipe choices. `--dry-run --json` previews a creation without writing files, `--no-install` skips dependency installation, and `--json-errors` returns structured errors with recovery steps.
  - **Setup guide:** creation prints ordered setup steps and saves them to `setup-steps.json`; `setup <dir>` (with `--json`) shows them again.
  - **Provisioning commands** in the generated `cli` app:
    - `cms data` (`model`, `init`, `schema`, `validate`, `setup`) imports content from JSON. With the `commerce-data` add-on, `commerce data` (`schema`, `setup`) imports catalog and customer data.
    - `auth claims provision` and `payments provision`.
    - commercetools: `commerce connect deploy`, `commerce company-identities sync` and `commerce cleanup`.
    - Shopify: `commerce webhooks provision`, `commerce customer-accounts` and `commerce redirect-theme prepare`.
  - **Optional add-ons:** Storybook, the email preview, and `commerce-data`, which adds the demo catalogs and the `commerce data` commands. Leave `commerce-data` out when the project brings its own catalog. Generated applications include lint tooling and pass their own `pnpm lint`.
  - **Plain questions:** the interactive prompts use short labels, and recipe choices are asked as questions.
  - **Private registries:** registry settings in `components.json` or `package.json` are read from the folder where the command runs.
  - **Removed:** the `add` command (and its `--overwrite` flag). Choose add-ons when creating a project.

## 0.5.0

### Minor Changes

- 2bdda76: Support native TypeScript/TSX composition templates using LiquidJS comment directives, with diagnostics for invalid template references.

  Display grouped, selection-specific setup instructions after project creation, composition, and registry installation.

  Breaking: source composition templates must use the new comment-based syntax.

## 0.4.3

### Patch Changes

- 872863a: Support pnpm 12 when creating and refreshing workspaces. Preserve the package-manager lockfile document while selecting application dependencies, and recognize pnpm configuration environment variables when deciding whether to reinstall dependencies.

  New workspaces also deduplicate nested peer variants so application middleware shares the same Next.js runtime classes.

## 0.4.2

### Patch Changes

- 7f11f69: Pin the shared Node runtime to the matching Effect prerelease so fresh CLI installs start successfully instead of failing with a missing ChildProcess module. Validate packed CLI startup and composition with freshly resolved dependencies before release.

## 0.4.1

### Patch Changes

- 749064e: Fix Compose Watch missing package additions and removals when Linux reports only the directory change. Reconcile structural notifications against Git-visible inputs while continuing to ignore unselected source changes.

## 0.4.0

### Minor Changes

- e562eb2: Update the CLI for the current registry contract: Search providers, package/recipe kinds, conditional dependencies, and provider requirements. Scaffolding now materializes only selected applications and packages, including CMS-only compositions.

  Add named-workspace `compose` with safe refresh, watching, file checks, diffs, source explanations, and opt-in environment copying. Registry additions validate the complete dependency graph before installation.

  Breaking: `compose` replaces `use`; programmatic composition exports are replaced by the Effect-backed `cliProgram`/`runCli` entry points. See the CLI README for migration and command options.

## 0.3.0

### Minor Changes

- b6d86b2: Add stable Provider bindings and consumer-declared Provider dependencies to composition.

  Provider Selection Definitions declare one `binding.specifier`, while contributed consumers declare their package directory, dependency section, and Provider Slot through `providerDependencies`. Maintained workspace Providers can also declare `binding.sourcePath` so scaffold and maintainer composition reconcile direct-source TypeScript paths in every selected consumer.

  Providers without a source path use normal pnpm resolution, and customer `add` resolves contributed Provider dependencies from the stable aliases already installed in the workspace.

## 0.2.1

### Patch Changes

- ee9bdcf: Restore the Next Hydra Selection schema marker after ShadCN resolves registry artifacts.

## 0.2.0

### Minor Changes

- a2f46d2: Introduce composable project scaffolding and existing-workspace installation workflows.

  New projects can choose Auth, CMS, and Commerce providers individually, apply a preset, and add compatible add-ons through interactive or non-interactive flows. Maintainers can preview, apply, or check composition changes with `create-next-hydra use`, while customer-owned projects can inspect and install registry items with `create-next-hydra add`.
