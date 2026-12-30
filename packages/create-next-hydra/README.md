# create-next-hydra

`create-next-hydra` composes applications from selected Providers and compatible Add-ons. There is one shared web application: CMS is required, Auth is optional, and Commerce requires Auth plus buying-context and checkout choices. Catalog and cart come with the selected Commerce assembly. It uses [ShadCN registry items](https://ui.shadcn.com/docs/registry/registry-item-json) to copy code and adds stack validation and package-specific manifest changes.

## Discover the catalog and preview creation

Use the CLI from the same package version and source revision you will use to create the workspace:

```bash
pnpm dlx create-next-hydra@latest --help
pnpm dlx create-next-hydra@latest catalog > catalog.json
pnpm dlx create-next-hydra@latest catalog --details > catalog-details.json
pnpm dlx create-next-hydra@latest catalog --details --no-json
pnpm dlx create-next-hydra@latest catalog --graph > catalog-graph.json
```

`catalog` prints JSON by default. It lists providers, add-ons and recipe groups from the source and configured publishers. Use each provider or add-on’s `selectionName` as the CLI value. Each recipe group lists the owners that declare it.

Use `--details` to discover requirements, conflicts and capability choices. Each entry in `catalog.capabilities` names the flags that require it (`requiredBy`) and the alternatives that supply it (`options`). Each option gives the implementation ID (`recipe`) and readable name (`title`), flags to combine (`when`), and any additional required slots or exclusions. Automatically bundled internal implementations with no choice are omitted. Use `--graph` to see the full dependency graph, including capability nodes and `recipe-choice` edges from each owner to its implementations. Use `--no-json` for a terminal summary.

Use `--repo-url` and `--ref` on catalog discovery as well as creation when working from another repository or a local committed checkout. The JSON report includes the resolved source commit so subsequent commands can use that exact `--ref`.

Supply a partial selection to see what is already filled and what still needs a decision.

```bash
pnpm dlx create-next-hydra@latest catalog --details \
  --cms contentful --commerce shopify --auth clerk \
  --add-on commerce-shopping-lists
```

In this example, `context.capabilities` shows Shopify storage as `filled` and authorization as `missing`. Choose `--recipe commerce.purchasing=b2c` or `--recipe commerce.purchasing=b2b` according to the buying experience. The B2C selection automatically fills hosted checkout. The B2B selection also needs an administration host.

Read `context.selection` for the effective choices and `context.automaticChoices` for any inferred answers. Automatic selection pauses at the first unanswered question. A capability’s `providedBy` lists the selected implementation IDs. More than one supplier gives `conflict`. Before selecting an add-on, check `context.addOns` for the capabilities it would change and any `blockedBy` capability IDs. An add-on can be compatible while a capability is still missing. Its `pendingGroups` list shows only the additional required questions that selecting it would introduce. Check `context.recipeGroups` for available choices and `context.validation` for the complete selection. Empty capability sections are omitted.

Preview an actual creation request by adding `--dry-run` to the normal command:

```bash
pnpm dlx create-next-hydra@latest my-project --yes --dry-run --json \
  --cms drupal --commerce shopify --auth clerk --search algolia \
  --recipe commerce.purchasing=b2b \
  --recipe commerce.checkout=hosted \
  --recipe administration.host=admin
```

Dry run uses the same selection resolution and interactive questions as creation. `--yes` makes it noninteractive and requires all necessary choices. A successful preview reports the resolved selection, source revision, selected registry items, intended installation/Git actions and ordered setup groups before the project exists. `--json` gives a machine-readable preview; without it the CLI prints the selection and setup instructions. Invalid selections return the same diagnostics as creation. Remove `--dry-run --json` to create the project.

Setup groups describe the instructions available in acquired registry metadata. Remote items can provide `meta.setup` or `docs` when fetched, without installing the project. Further add-on guidance may become available only after materialization or package installation; an empty preview group list does not prove no setup is required. Read later command output and fetched/installed package documentation. Saved setup replay reads a snapshot and does not discover new instructions from installed packages.

Dry run may acquire source/registry metadata in temporary storage. It does not render application templates, write the destination, install project dependencies, initialize Git or provision external services. It validates selection compatibility and setup metadata, not filesystem readiness or application compilation. Commands in setup groups refer to files that creation will materialize. `--no-install` is different: it writes the actual project while skipping dependency installation.

For agents: discover the current source's catalog, map the user's intent, and ask when several valid choices materially change that intent. Select a Provider or use `--without` for every optional slot in noninteractive creation. Use a creation dry run to validate the complete request and inspect setup instructions before copying files. Fix technical selections from actual diagnostics without silently changing the requested capabilities. Named-workspace `compose` and its file-freshness `--check` retain their existing responsibilities.

## Diagnostics and recovery

Fresh creation accepts `--json-errors`; creation previews with `--json`, default JSON `catalog`, and `setup --json` also render failures as JSON on stderr. Failures return a nonzero exit status and contain `error.code`, `message`, `details` and `recovery`. Human diagnostics display the same stable code and explanation. Parser errors retain Effect CLI's native command help.

Examples include `PROVIDER_SLOT_UNANSWERED`, `PROVIDER_REQUIRED`, `PROVIDER_SELECTED_AND_EXCLUDED`, `UNKNOWN_PROVIDER`, `UNKNOWN_ADD_ON`, `INVALID_RECIPE_SYNTAX`, `UNKNOWN_RECIPE_GROUP`, `UNKNOWN_RECIPE_CHOICE`, `RECIPE_REQUIRED`, `RECIPE_CARDINALITY` and `INCOMPATIBLE_SELECTION`. Required/conflicting selection IDs, active groups, requested values and available values are included where applicable. Source-acquisition causes remain private; public phase/operation information guides recovery.

Selection validation occurs before publication. A later installation or write failure can leave application files in place: inspect the reported phase and destination before retrying. In particular, fix dependency installation in the existing workspace instead of rerunning fresh creation over it.

## Create a project

Interactive scaffolding asks for every required Provider:

```bash
pnpm dlx create-next-hydra@latest my-project
```

Search is an optional Provider Slot. Selecting Algolia installs desktop and mobile header autocomplete, search pages, the proxy runtime and the `search` CLI command. Search also works for CMS-only sites.

For a non-interactive scaffold, select a Provider for each required slot and use `--without` for optional services you’re skipping.

```bash
pnpm dlx create-next-hydra@latest my-project --yes \
  --auth workos \
  --cms drupal \
  --commerce commercetools \
  --search algolia \
  --recipe commerce.purchasing=b2c \
  --recipe commerce.checkout=custom

pnpm dlx create-next-hydra@latest content-site --yes \
  --cms contentstack --without auth --without commerce --without search
```

For an embedded Payload site, choose `--cms payload --without auth --without commerce --without search`. The generated project includes the editor and PostgreSQL migrations. Run `pnpm --filter cli cli cms provision --local` from its root with Docker running, then `pnpm --filter web dev:app --port 3018`. For other installation targets see `packages/cms-payload/README.md` in the generated project.

Repeat `--add-on <selection>` to include multiple Add-ons. The root registry's `name` supplies the default namespace. For example, `--cms contentful` selects `next-hydra/cms/contentful` and `--add-on commerce-data` selects `next-hydra/add-on/commerce-data`. Names can contain subpaths. The catalog reports the CLI value as `selectionName`, the registry item as `name` and the stable ID as `id`. Existing item names, full IDs, JSON files, URLs, GitHub references such as `owner/repository/item#ref` and ShadCN addresses remain supported.

### Select from another registry

Use `--cms acme:contentful` to request `acme/cms/contentful` or `--add-on acme:commerce/reports` to request `acme/add-on/commerce/reports`. The CLI checks the loaded catalog first. If the qualified ID is absent, it requests the exact path from the corresponding ShadCN registry. Bare names never search other registries.

For example, configure the publisher in the invoking directory's `components.json` for creation or catalog queries.

```json
{
  "registries": {
    "@acme": "https://registry.example.org/{name}.json"
  }
}
```

For discovery, publish a resolved ShadCN index at `https://registry.example.org/registry.json` with `meta.nextHydra` on its items. Include the recipe and dependency metadata needed to evaluate choices. The catalog reads configured indexes using their registry settings. Unavailable or invalid indexes are listed by namespace in `unavailableRegistries`. You can still request a known qualified item directly.

This maps `--cms acme:contentful` to `https://registry.example.org/cms/contentful.json`. The entry must declare the requested ID, provider kind, CMS slot and package binding. An item in `@acme` may reuse the local artifact name `cms-contentful`. Bare item dependencies, conditional items and recipe choice targets resolve within that publisher. Use explicit references for cross-registry dependencies. Target-file and package conflicts still fail composition.

Interactive prompts ask any additional required recipe questions introduced by selected Add-ons. Noninteractive commands must supply those choices with `--recipe` as well.

Use `--repo-url <repository>` to scaffold from another Git repository and `--ref <revision>` to select a revision. Local repository paths, including `--repo-url .`, resolve from the directory where you invoke the command. Scaffolding reads the committed revision, not uncommitted source edits.

After materialization, the CLI prints ordered setup instructions supplied by the selected registry items and saves them in `setup-steps.json` before the initial Git commit. The guide records the selection and source revision, CLI version, dependency status at creation, and exact setup commands. `next-hydra.json` defines named maintainer workspaces.

The `setup` command requires a materialized workspace, but no provisioned external services. To inspect instructions before materialization, use creation `--dry-run`; to replay the saved guide afterwards:

```bash
pnpm dlx create-next-hydra@latest setup my-project
pnpm dlx create-next-hydra@latest setup my-project --json
```

Use `--no-install` to write the project and its lockfile without installing dependencies. The CLI runs pnpm in lockfile-only mode with install scripts disabled. This step may need registry access. The saved guide records dependencies as `pending`. Run `pnpm install --frozen-lockfile` in the new project before following the setup steps.

For humans and agents, the discovery catalog answers what can be composed; the resulting setup steps explain what that particular composition needs next. Read every required group, resolve its placeholders from the actual project/region/origin, and follow its package-owned commands and documentation. Optional steps remain explicitly optional. Preserve the guide and record progress separately. Composition and setup replay do not execute external provisioning commands.

The project destination must be missing or empty. Named workspaces support safe initialization and updates instead. New applications retain the registry's existing `vercel.json` defaults and app-local skip-CI scripts. Maintainer composition commands and cache-location settings are not added to these files.

Projects include Portless. Run `pnpm dev` in the installed project for stable `<app>.<project>.localhost` origins and automatically allocated application ports. The package name is normalized from the destination name without renaming the folder: `My App` becomes `my-app`. The project hostname label also replaces dots/underscores with hyphens and is limited to 63 characters. Package-owned dev scripts, including API tunneling, remain intact. Local HTTPS may require Portless's one-time proxy/certificate setup; remote authentication callback allowlists must match the actual development origins. Drupal's `dev:web` command keeps Portless while pinning the internal frontend port for DDEV revalidation.

## Initialize and update named workspaces

The preferred maintainer workflow uses definitions in `workspaces/`. New definitions are visible to Git before being committed; no parent ignore exception is needed. Compose seeds a missing workspace-local `.gitignore` with defaults that expose settings and hide materialized output, then leaves that file under your control. An existing file, including an empty one, is never replaced. No `apps` field or app-profile flag is needed: the shared web application is implicit, and selected packages extend its templates.

```sh
pnpm --filter create-next-hydra compose cms-contentstack --copy-env
pnpm --filter create-next-hydra compose cms-contentstack
pnpm --filter create-next-hydra compose --all --copy-env
pnpm --filter create-next-hydra compose cms-contentstack --watch
pnpm --filter create-next-hydra compose --all --check
pnpm --filter create-next-hydra compose cms-contentstack --explain 'apps/web/app/[locale]/layout.tsx'
pnpm --dir workspaces/cms-contentstack typecheck
pnpm --dir workspaces/cms-contentstack dev
```

The same command initializes or updates the same folder. All files are physical copies, including ordinary source and template output. Refresh preserves caches and does not reinstall unchanged dependencies. Unowned local files remain untouched and do not block refresh or `--check`. Conflicting edits to managed files and unowned files occupying new output targets still block changes. `--diff` lists eligible unowned files for optional reconciliation without adopting them. `--no-install` materializes files only. Rerun `compose <name>` without that flag to install and record the workspace lockfile. Run pnpm directly if the named workspace preserves its pnpm inputs. `--offline` uses the local store, and `--copy-env` explicitly copies only missing local env files. Omit it for deployment. Watch uses the same synchronization and installation policy on every refresh; it does not run an application server. External provisioning is separate.

`--check` verifies that composed files match the current definition and source. It does not inspect `.npmrc` or installed dependencies, and it does not run pnpm. A files-only composition can pass Check before dependencies are installed. Install dependencies separately before running application commands.

See [Named workspaces](../../workspaces/README.md) for the definitions, stable Portless hostnames, deployment settings, interruption recovery, and reconciliation instructions. Definitions, workspace-owned `.gitignore` files, optional READMEs, app-local `vercel.json` settings are tracked; materialized runtime manifests, installed files and applied state are ignored. Compose preserves these ignore rules rather than regenerating them. The workspace name determines each Next app's `<app>.<workspace>.localhost` hostname (with Portless's branch prefix inside a Git worktree).

Adding a definition or changing its selection requires no task-inventory synchronization. Compose it, then run Turbo inside its installed workspace. Deployments compose directly and use ordinary application-task caching. The source checkout's pnpm workspace declarations still supply canonical package discovery. A filtered tooling install can omit source application dependencies; see [application-root caching](../../workspaces/README.md#application-root-caching).

## Command boundaries

- `create-next-hydra <directory>` creates a project. It acquires the requested source revision in a temporary directory, constructs only selected files and hands over ordinary copied source. There is no ongoing composition step.
- `create-next-hydra compose <name>` initializes or refreshes a named workspace from canonical source. Application source is always copied. `compose --all` covers Git-visible definitions, including new untracked ones; `compose --all --check` checks their local state.

The source checkout contains canonical modules, templates and registry ownership; runnable applications live in named workspaces. `--explain <file>` shows the selected owner and edit location without updating. Compose explicitly before running application tasks inside the workspace's own Turbo graph. Root `pnpm test` runs package/provider suites and composition checks from source, with common app integration tests only in that WorkOS + Contentstack + commercetools reference; root build/typecheck target the composition CLI. Project creation and named composition share preparation for the baseline, selected files, dependency closure, registry transformations, templates, aliases and patches. Scaffolding owns source acquisition and Git initialization; named composition owns safe refresh and local change inspection.

## Deploy a named workspace

Deploy the same named folder used for development:

```sh
pnpm --filter create-next-hydra compose commercetools-b2b
pnpm --dir workspaces/commercetools-b2b exec turbo run build --filter=web
```

Named composition uses the same application task configuration as project creation. Source, dependency and environment changes invalidate caches; unchanged inputs can restore prior outputs. Host-specific cache placement belongs in the build invocation, not a different generated Turbo configuration. Portless remains installed; named workspaces retain optional `development.port`; source credentials are copied only with explicit `--copy-env`. Existing destination environment files are preserved, not scrubbed.

Put selections in `next-hydra.json`. Compose updates that named folder and preserves caches automatically. Use the root creation command for a new application. See [Vercel configuration and installation order](../../workspaces/README.md#deploy-a-composed-application).

## Local source authoring and environment files

Use a named definition and `compose <name>` for local development. Add `--copy-env` when you want to initialize missing environment files from your checkout.

Each workspace has its own manifests, lockfile, dependencies and physical application files. Canonical modules, template output and third-party registry content use the same materialization as scaffolded projects. Provider aliases and application runtime aliases resolve inside that workspace; no maintainer-only resolution layer is installed.

With `--copy-env`, ignored local environment files named `.env` or `.env.*` are copied into matching materialized paths. The primary checkout supplies defaults; the current worktree takes precedence. Copies have owner-only permissions (`0600`). Existing destination files are preserved; occupied non-file destinations are rejected before copying; dependency/build directories and example files are excluded. Contents are never printed or recorded in ownership state or Git snapshots. Composition does not seed values from examples: provisioning owns that. These are local credentials, not distribution assets, and unused capability credentials inside a selected env file are not filtered out.

Provider-owned application files are copied from their canonical registry sources. Use `--explain <file>` when the edit location is unclear, edit that source, then refresh. Selection changes never rewrite tracked source applications or manifests.

Authoring constraints:

- New files and edits to physical copies are **work to preserve**. Named workspaces provide `compose --check`, but adoption remains manual. Reconcile changes into canonical source and registry ownership, run `pnpm registry:sync` and `pnpm registry:check`, then refresh and verify the same workspace. Preserve unreconciled output until this is done; applied state is not a backup.
- Refresh the same workspace after changing selections, templates, or dependency manifests. Failed updates preserve before/after fingerprints and can be retried after resolving the reported issue.

Named workspaces maintain `.workspace-composition.json` ownership fingerprints for safe refresh and save a private Git snapshot outside the application: `compose <name> --diff` shows local edits, deletions and unregistered files, while `--explain` without a filename lists selected files and their canonical edit locations. See [Inspect workspace changes](../../workspaces/README.md#inspect-workspace-changes) for the authoring workflow and exclusions. This is not application runtime input. Project creation retains no receipt, private snapshot or source-root metadata and requires no ongoing generation step.

## Verification

The implementation uses one shared planner and module-reference renderer. Composition recipes bind normal modules into shared templates; materialized modules have ordinary filenames. The CLI builds with its own pinned TypeScript compiler rather than depending on a root-level executable.

Templates can use `string-array` slots to materialize feature-owned constant data into core-owned configuration without importing the feature at runtime. For these bindings, `module` names the workspace target of a selected registry file and `export` names a directly exported constant string array. Composition uses the selected file's content, including published artifact content, and never falls back to unrelated checkout files for published bindings. Canonical bindings can also reference source-only definition files, tracked as source inputs. Literal strings and local constant references/spreads are supported; executable and imported values are rejected. See [permission manifest composition](../auth-contract/README.md#recipe-composition) for an example.

Run the bounded local suite before accepting composition changes:

```sh
pnpm --filter create-next-hydra build
pnpm --filter create-next-hydra test --maxWorkers 2 --testTimeout 30000
pnpm registry:check
node packages/create-next-hydra/dist/cli.js compose --all --check
```

The suite checks materialization, template ownership and path collisions, working-tree deletions, environment isolation, overwrite refusal, installation recovery, observation and package closure through the workspace and CLI boundaries. Install-heavy E2E tests use the executable to create independent applications and need sufficient local disk/store capacity. Filesystem paths are trusted; ownership checks are not a sandbox for hostile package lifecycle scripts or concurrent directory mutation. See the [implementation guide](src/README.md) for services, state, packaging exercises and platform limits.

Live watcher fixtures resolve their temporary root with `FileSystem.realPath` before deriving source and application paths. Preserve this when adding fixtures: on macOS, `/var/folders/...` can refer to the same directory as `/private/var/folders/...`, while native watcher events use the physical path. Comparing these different path strings can discard valid events and cause timeouts. If watcher tests time out, check the fixture root and reported event paths before increasing timeouts or attributing the failure to a code change. The normal test command requires no `TMPDIR` override.

Whole-package and exact-route materialization are covered by local tests. Named-workspace tests also cover template refresh, dependency retry, local-edit protection, unregistered files and interruption recovery. Fresh external provisioning, hosted authentication, payment journeys and production builds remain separate integration gates. `compose --check` reports reconciliation work; automatic adoption is not implemented.

## Add features after scaffolding

Select Hydra add-ons when creating the project or when composing a named maintainer workspace. Once the project is yours, integrate additional features in your source code. You can use shadcn directly for standalone registry items designed for existing projects.

## Author a Provider, Recipe or Add-on

Commerce Providers declare required buying-context and checkout recipe groups. Their integration recipes wire the selected domain and provider packages into the shared application. B2B purchasing includes company registration/approval and its API and Admin applications automatically. Independent HTTP APIs remain optional Add-ons. Auth owns its provider routes and Commerce identity/webhook recipes. The planner includes `app-web` automatically; the shared constructor includes only selected applications and their package dependency closure. Unselected source never enters the destination.

Use `<namespace>/recipe/<path>` for assembly recipes and `<namespace>/package/<path>` for packages. Preserve the whole path. For example, `next-hydra/recipe/commerce/shopping-lists/b2b` installs the company authorization policy. Recipes combine registry items through `registryDependencies`, install files and bind exports to template slots. Expose a user choice through `recipeGroups` only when a user has a decision to make. Internal items can remain private dependencies. Provider-specific provisioning recipes configure external systems in a separate step.

Use `conditionalDependencies[].recipeChoices` to match group values across providers. For example, `{"commerce.purchasing":"b2b"}` selects the company shopping-list policy for any provider offering that choice. Use `recipeIds` when an integration depends on a specific implementation. The `addOnIds` condition matches add-ons selected directly or included by a bundle.

The shopping-list Add-on declares two `compatibility.requiresCapabilities` entries for storage and authorization. Provider-owned storage and buyer-specific policy items declare `compatibility.provides`. Validation checks for exactly one selected implementation of each required capability after dependency expansion. Capability names use `<namespace>/capability/<path>` and never select items.

Capabilities describe what the selected graph must supply. Template slots describe where code goes. For example, the B2B recipe provides `next-hydra/capability/commerce/shopping-lists/authorization` and fills three slots for permissions, runtime services and role policies. Other features may fill the same slots. Adding another compatible provider uses the existing metadata and requires no new CLI flag or provider list.

Keep source in its normal package or application directory and place a `registry.json` beside it. Add that registry file to the root `registry.json` `include` list. A registry containing Selection Definitions uses [`source-registry.json`](./schema/source-registry.json), which applies the complete [`selection-definition.json`](./schema/selection-definition.json) registry-item schema whenever an item contains `meta.nextHydra`. Ordinary registry items continue to use ShadCN's schema.

A Selection Definition declares:

- its stable ID and whether it is a Provider, Package, Recipe or Add-on;
- a Provider Slot and one package `binding` when it is a Provider;
- an optional `binding.sourcePath` for resolving a Provider to its package inside the materialized workspace;
- `providerDependencies` for packages installed by the selection that consume a Provider Slot;
- standard ShadCN `registryDependencies` for any other registry items it needs;
- conditional dependencies for recipes activated by occupied Provider Slots;
- `providerSlots` requirements on a Package or Recipe, such as Commerce requiring Auth;
- required and conflicting selection IDs;
- ordinary exact package entries;
- exact pnpm patch entries and their patch-file assets;
- composition templates, named insertion slots, and ordered slot bindings;
- selection-owned TypeScript aliases needed for composed modules to resolve inside the workspace;
- short setup steps through `meta.setup`, with the registry item's standard `docs` field as a fallback.

Every copied registry file must have an explicit workspace-root target such as `~/packages/cms-drupal/src/index.ts`. The source `path` remains relative to the colocated registry, so maintainers edit and test canonical Provider code in its normal package or application.

When a Provider or Add-on needs to place a file outside its own source directory, keep that source under a colocated `registry/` directory using its final workspace path. For example, `packages/cms-drupal/registry/apps/web/app/api/draft/route.ts` is installed as `~/apps/web/app/api/draft/route.ts`. These files are ordinary ShadCN registry files: ShadCN installs them during scaffolding, while named `compose` copies their canonical sources and may remove or replace unchanged owned targets when the selected stack changes.

A composition recipe may instead reference ordinary files already authored in the destination app, as `commerce-web` does for Checkout. Its colocated app registry declares those files, and the owning package depends on that item. This preserves direct source authoring without making duplicate route templates or using unsupported parent-directory registry paths.

Run these commands after adding, moving, or removing registry-owned files:

```bash
pnpm registry:sync
pnpm registry:check
```

`registry:sync` regenerates only each registry item's `files` list and its final workspace-root targets. Provider-owned metadata stays in the colocated registry file. Next Hydra first walks the intact `registryDependencies` graph to retain metadata and detect target conflicts, then prepares those exact artifacts and asks ShadCN to install them once from the workspace root.

Standard ShadCN `dependencies` and `devDependencies` apply to the workspace root. Use `meta.nextHydra.packages` only when an ordinary dependency must be added to a specific workspace package. Stable Provider aliases are derived from the slot and cannot be declared in `packages`.

Project creation and named `compose` record those standard dependency fields through the same manifest logic before the final package install, including with `--no-install`. Only selected registry items and their transitive dependencies participate. Bare package names preserve existing requirements; a new bare name uses `latest` until installation resolves it. Explicit versions, tags, and named aliases are preserved, and conflicting explicit requirements fail during preparation. URL or local-path requirements must include a package name (`name@specifier`); unnamed sources cannot be resolved in an install-free plan.

Use `meta.composition.templates` for shared-file structure and `meta.composition.slotBindings` for references to ordinary module exports. This renderer is shared by `compose` and initial scaffolding. Modules remain normal TypeScript/TSX source, and targets have ordinary filenames with no ongoing generation step in scaffolded projects. A selection may declare `typeScriptAliases` for application-level module overrides that must persist in both named and scaffolded workspaces. Both target and alias are catalog-governed.

Author composition templates as `name.template.ts` or `name.template.tsx`. Editors and GitHub recognize the native language. LiquidJS parses ordinary block-comment directives; use JSX comments for inserted JSX and `echo` for inserted JavaScript:

```tsx
/*{% echo imports %}*/
export const content = <main>{/*{{ slots.account }}*/}</main>;
```

The renderer supplies `imports`, `enabled.<slot>` booleans, and `slots.<slot>` source. Wrapper/call slots expose `.open` and `.close`; GraphQL slots expose `.spreads` and `.documents`. Use `/*{% if enabled.account %}*/` and `/*{% endif %}*/` around statements or object properties. Optional JSX attributes belong in a literal object spread so the authored file remains valid TSX. Keep each optional array element's comma inside its conditional block, on a line before `endif`. Keep inserted JavaScript expressions in `echo` comments; `prepend` and `append` can emit the surrounding statement or property syntax without a placeholder that formatting might split. For a call wrapper, place its closing directive before the inner call's final `)` so formatters cannot move it past the statement's semicolon.

Composition validates native syntax, every template variable (including inactive branches), and exactly one output for each declared slot. Only the primary output path counts toward that requirement; referencing a slot in a filter argument does not emit it. Paths preserve property boundaries: `slots["commerce.open"]` differs from `slots.commerce.open`. The supported Liquid tags are `if`, `unless`, and `echo`; locals, partials, loops and dynamic paths are rejected so static validation remains complete. Rendering moves imports to the top, so a template can keep an import beside the code in the same condition. Formatting must preserve rendering; tests cover each production template with inputs of its declared type and every optional layout combination. GraphQL directives inside template strings remain opaque to TypeScript until rendered.

Raw templates are linted as TypeScript, but excluded from type checks and package copying. Normal code completion and formatting work for the visible source, but comment contents have no TypeScript completion or diagnostics. CI composes each affected workspace and runs the application's own `typecheck` and `test` tasks before linting it. To typecheck and test one locally:

```sh
pnpm --filter create-next-hydra compose commercetools-hosted
pnpm --dir workspaces/commercetools-hosted exec turbo run typecheck test
```

Neither task needs environment variables or a connected service.

Payload and Contentful each select an editorial or Commerce recipe to install the matching starter files and component mappings. Both use `cms provision` for first installation and `cms data setup` for later imports. Both accept `--directory` for custom files. The `commerce-data` add-on supplies the separate product catalog importer.

The Payload provider supplies the editor and request handlers. Its templates assemble the installed blocks, renderers, migrations, import map and extension hooks. `cms-payload-search` contributes the Search plugin, which registers its own tracker collection. The optional `--add-on payload-brands` selects `cms-payload-brands-runtime` for the tenant plugin, routing, preview and tenant-specific installation. It supports CMS-only sites and Store assignments for commercetools or Shopify. Search and the separate Storefront HTTP API are excluded.

**Use a dedicated domain or subdomain per Commerce brand and leave the route prefix empty.** Directory mounts are supported for CMS-only sites. In Commerce, sign-in, checkout and account links can drop a directory prefix and open the wrong Store or a missing page.

Contentstack uses `conditionalDependencies` with `providerIds` to select `cms-contentstack-shopify` or `cms-contentstack-commercetools`. Both install the shared `cms-contentstack-commerce` renderer. The Shopify model and GraphQL fragment omit `product_category` and render an unfiltered collection. The commercetools recipe includes the optional JSON category field. Drupal selects `cms-drupal-commerce` when a Commerce provider is present. Without one, `excludeProviders` selects `cms-drupal-editorial` or `cms-contentstack-editorial`, which supply the GraphQL schema of the model without product collections. These recipes are installed automatically. During Contentstack provisioning, the CLI applies the installed `recipe/recipes/product-collection.json` to the base content type and starter entry before import.

A Provider declares its installable package once:

```json
{
  "kind": "provider",
  "slot": "cms",
  "binding": {
    "specifier": "npm:@vendor/cms-provider@^1.0.0"
  }
}
```

An Add-on that installs a package which imports the selected CMS declares the consumer, not a concrete CMS package:

```json
{
  "kind": "add-on",
  "providerDependencies": [
    {
      "cwd": "packages/vendor-search",
      "section": "dependencies",
      "slot": "cms"
    }
  ]
}
```

Scaffold and `compose` resolve that dependency to `@repo/cms` using the selected Provider's `binding.specifier`. If the Provider also declares `binding.sourcePath`, they write the exact alias and its `/*` wildcard into every selected consumer's `tsconfig.json`, resolving source inside the materialized project. These aliases are identical in named and scaffolded workspaces. Without `sourcePath`, pnpm's installed alias is the only resolution path and Next Hydra writes no TypeScript path override. Catalog-governed overrides are removed when they are no longer selected; named `compose --check` reports changed or stale physical configuration.

### Publish add-ons and recipes in another repository

Expose an add-on with `meta.nextHydra.kind: "add-on"` as the scaffold entry point. Its `registryDependencies` can include recipe items from the same repository or other registries. Fully qualify external dependencies and pin each GitHub reference independently. Select the entry point with `--add-on owner/repo/add-on#ref` or an HTTP URL to the add-on item JSON.

An external recipe can contribute to an existing slot with `slotBindings`, or own a template by declaring it in `meta.composition.templates`. For an owned template, use the repository-relative path in `source` and list that file in the same item's `files` as `"type": "registry:item"` **without a `target`**. Use the same form for message catalogs in `messageDirectory` and other literal slot inputs. A `messageDirectory` must bundle a JSON object for each starter catalog (`de-DE`, `en-GB`, `en-US`, `es-ES`, `fr-FR`, `it-IT`, `nl-NL`, and `pt-PT`), even when the project serves fewer locales. Use explicit `slotBindings` with `slot: "messages"`, `export: "default"` and the desired catalog targets to contribute only to selected catalogs. For example:

```json
{
  "files": [
    { "path": "campaign/navigation.template.ts", "type": "registry:item" }
  ],
  "meta": {
    "nextHydra": { "id": "acme/recipe/campaign-navigation", "kind": "recipe" },
    "composition": {
      "templates": [
        {
          "source": "campaign/navigation.template.ts",
          "target": "apps/web/campaign-navigation.ts",
          "slots": { "links": "members" }
        }
      ]
    }
  }
}
```

GitHub's source loader hydrates each file from the repository. HTTP item JSON must include its file contents. The composer reads these inputs from the artifact that declares them. The rendered template, merged catalogs, and runtime files with explicit targets are copied to the project.

ShadCN reads registry source files as text. For a binary file that must survive byte-for-byte, or a root patch file referenced by `pnpmPatches`, an official or locally included source-registry selection may declare a typed `assets` source and target instead. Separately fetched external selections cannot contribute assets in v1.

Declare a patch with an exact selector such as `@drupal-canvas/headless-react@0.7.1`. Pin direct dependencies to that version in the owning package’s `package.json` or use `catalog:` with the same exact version in the default pnpm catalog. The selected item also supplies a pnpm override for nested dependencies. This keeps the patch applicable when someone regenerates the project lockfile.

ShadCN registry mappings, including private registry URLs and environment-backed headers, are read from the invoking workspace's `components.json` or `package.json`, used for both graph preflight and installation, and are not copied into a new scaffold. Secrets are never requested or generated by Next Hydra; registry `envVars` remain suitable only for safe placeholders or development defaults.

## Current limits

- The official registry requires CMS. Auth is optional; Commerce requires Auth. A source catalog must include the shared `app-web` item.
- A scaffolded project has no composition receipt and cannot be automatically upgraded or switched later.
- Composition installs local code and JavaScript dependencies. External service setup runs separately through explicit provider administration commands or manual setup; composition never provisions remote systems.
- Selection Definitions are declarative and cannot run arbitrary hooks.

## Author setup instructions

Registry items can declare `meta.setup` for concise terminal instructions. Each package owns its steps; the CLI owns frames, colors and spacing. This is CLI metadata, separate from CMS content schemas and command inputs.

```json
{
  "meta": {
    "setup": {
      "group": "search",
      "title": "Search · Algolia",
      "order": 40,
      "steps": [
        {
          "id": "search.provision",
          "title": "Provision search",
          "order": 20,
          "detail": "Pass every deployment locale explicitly.",
          "commands": [
            "pnpm --filter cli cli search provision --locale <locale>"
          ]
        }
      ]
    }
  }
}
```

Selected recipes can add steps to the same `group`. Use the same group title and distinct step IDs. Groups and steps sort by `order`, then ID. Order only controls presentation; it does not execute commands or check whether earlier steps have been completed. CMS, Identity and Commerce preparation appear before Search in the supplied packages.

Keep terminal details short and link to a materialized package README for credentials, optional flags and technical background. Author multiline shell commands with explicit continuation characters when needed; the renderer preserves command lines. Detailed ShadCN `docs` remain available, but `meta.setup` replaces them in this CLI's output. Third-party items that only supply `docs` still render inside a frame as setup notes. Creation, named composition, watch and addition use the same renderer, after successful materialization or installation.

Set `optional: true` on a group or individual step to label it **Optional** and render it in yellow. The label remains visible in piped and no-color output. Optional groups follow required groups; optional steps follow required steps within their group, then use the normal order/ID sorting.

An optional recipe contributing to a required group keeps its own steps optional. A merged group is optional only when all contributing groups are optional. This is presentation metadata: it does not change environment validation, enable/disable a runtime integration, or execute optional work.

The web baseline includes package-owned setup guidance from `packages/analytics/registry.json` and `packages/observability/registry.json`. PostHog setup remains required by the existing analytics configuration. Sentry setup is optional.

## Required recipe choices

Provider registries declare `recipeGroups`; the selected registry revision supplies the menus and constraints. New Commerce applications choose exactly one buying context and one supported checkout implementation:

| Provider      | Buying context | Checkout         |
| ------------- | -------------- | ---------------- |
| Shopify       | B2C or B2B     | Hosted           |
| commercetools | B2C            | Custom or hosted |
| commercetools | B2B            | Custom           |

Use the interactive Effect Select prompts, or supply explicit values:

```sh
create-next-hydra shop \
  --cms contentstack --auth clerk --commerce commercetools --without search \
  --recipe commerce.purchasing=b2c \
  --recipe commerce.checkout=hosted
```

`--recipe` is repeatable. Missing required choices fail in noninteractive mode; `--yes` does not choose a buying context. A sole supported checkout is selected and reported automatically. Optional capabilities use Effect MultiSelect checkboxes; API exposure and company registration/approval remain optional. Registration/approval installs its API and Admin applications explicitly.

Named workspaces use a `recipes` map:

```json
"recipes": {
  "commerce.purchasing": ["b2c"],
  "commerce.checkout": ["hosted"]
}
```

A group declares `min`, `max`, ordered choices and optional `autoSelectSingle`. One choice uses Select; compatible multiple choices use MultiSelect with the declared limits. Current B2C/B2B integrations have competing application targets and therefore require a single context. CMS-only compositions have no Commerce groups.

Supply every required group in a workspace definition. Omitting `recipes` has the same meaning as `recipes: {}`. The CLI can fill a required group with a single compatible choice when its owner enables `autoSelectSingle`. See [ADR-0012](../../docs/adr/0012-select-required-recipe-choice-groups.md).
