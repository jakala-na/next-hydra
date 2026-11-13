# create-next-hydra

`create-next-hydra` composes applications from selected Providers and compatible Add-ons. There is one shared web application: CMS is required, Auth is optional, and Commerce requires Auth plus buying-context and checkout choices. Catalog and cart come with the selected Commerce assembly. It uses [ShadCN registry items](https://ui.shadcn.com/docs/registry/registry-item-json) to copy code and adds stack validation and package-specific manifest changes.

## Discover the catalog and preview creation

Use the CLI from the same package version and source revision you will use to create the workspace:

```bash
pnpm dlx create-next-hydra@latest --help
pnpm dlx create-next-hydra@latest catalog > catalog.json
pnpm dlx create-next-hydra@latest catalog --details > catalog-details.json
pnpm dlx create-next-hydra@latest catalog --details --no-json
```

`catalog` prints JSON by default. It describes the registry's Providers, Presets, Add-ons and Composition Recipe groups without needing a destination or a complete selection. `--details` includes declared requirements, conflicts, conditional dependencies and graph edges; `--no-json` renders a terminal summary. Provider-specific recipe group variants retain their declaring owners rather than becoming a universal compatibility matrix.

Use `--repo-url` and `--ref` on catalog discovery as well as creation when working from another repository or a local committed checkout. The JSON report includes the resolved source commit so subsequent commands can use that exact `--ref`.

Supply a partial selection to inspect contextual recipe and Add-on availability through the composition resolver:

```bash
pnpm dlx create-next-hydra@latest catalog \
  --cms drupal --commerce shopify --auth clerk --search algolia \
  --recipe commerce.purchasing=b2b
```

The `context` section shows active recipe groups, their cardinality, available choices and reasons for unavailable choices. Complete-selection validation is reported separately, so unanswered required choices remain visible. Availability describes the supplied context; the catalog is useful before a full selection exists.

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

Examples include `PROVIDER_SLOT_UNANSWERED`, `PROVIDER_REQUIRED`, `PROVIDER_SELECTED_AND_EXCLUDED`, `PRESET_PROVIDER_CONFLICT`, `UNKNOWN_PROVIDER`, `UNKNOWN_ADD_ON`, `INVALID_RECIPE_SYNTAX`, `UNKNOWN_RECIPE_GROUP`, `UNKNOWN_RECIPE_CHOICE`, `RECIPE_REQUIRED`, `RECIPE_CARDINALITY` and `INCOMPATIBLE_SELECTION`. Required/conflicting selection IDs, active groups, requested values and available values are included where applicable. Source-acquisition causes remain private; public phase/operation information guides recovery.

Selection validation occurs before publication. A later installation or write failure can leave application files in place: inspect the reported phase and destination before retrying. In particular, fix dependency installation in the existing workspace instead of rerunning fresh creation over it.

## Create a project

Interactive scaffolding asks for every required Provider:

```bash
pnpm dlx create-next-hydra@latest my-project
```

Search is an optional Provider Slot. Selecting Algolia installs desktop and mobile header autocomplete, search pages, the proxy runtime, and the `search` CLI command together through registry recipes. Search also works for CMS-only sites. No additional header-search checkbox is needed. The legacy `app-web-navigation-search` Add-on only filters CMS navigation links; existing explicit selections remain supported, but new prompts omit it.

For a non-interactive scaffold, select a Provider or explicitly omit each optional slot, or use a Preset:

```bash
pnpm dlx create-next-hydra@latest my-project --yes \
  --auth workos \
  --cms drupal \
  --commerce commercetools \
  --search algolia \
  --recipe commerce.purchasing=b2c \
  --recipe commerce.checkout=custom

pnpm dlx create-next-hydra@latest my-project --yes --preset standard

pnpm dlx create-next-hydra@latest content-site --yes \
  --cms contentstack --without auth --without commerce --without search
```

Use `--add-on <selection>` more than once to include compatible Add-ons. A selection can be an official shorthand, a local registry-item JSON file, a URL, a public GitHub address such as `owner/repository/item#ref`, or a configured ShadCN registry name.

Interactive prompts ask any additional required recipe questions introduced by selected Add-ons. Noninteractive commands must supply those choices with `--recipe` as well.

Use `--repo-url <repository>` to scaffold from another Git repository and `--ref <revision>` to select a revision. Local repository paths, including `--repo-url .`, resolve from the directory where you invoke the command. Scaffolding reads the committed revision, not uncommitted source edits.

After materialization, the CLI prints ordered setup instructions supplied by the selected registry items. It also writes the canonical resolved selection to `next-hydra.json` and saves a derived `setup-steps.json` guide before the initial Git commit. The guide records the source commit, CLI version, dependency status at creation and the ordered groups/steps, including optionality, details and exact command strings. It is a setup snapshot, not a live installation or provisioning ledger. Replay reports `SETUP_GUIDE_STALE` if its selection snapshot disagrees with canonical `next-hydra.json`; preserve the workspace and refresh guidance from the intended selection.

The `setup` command requires a materialized workspace, but no provisioned external services. To inspect instructions before materialization, use creation `--dry-run`; to replay the saved guide afterwards:

```bash
pnpm dlx create-next-hydra@latest setup my-project
pnpm dlx create-next-hydra@latest setup my-project --json
```

Use `--no-install` to compose and validate actual files without installing project dependencies. The saved guide then records dependencies as `pending`; run `pnpm install` in the created workspace before its application/provisioning commands. The default still installs dependencies.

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

The same command initializes or updates the same folder. All files are physical copies, including ordinary source and template output. Refresh preserves caches and does not reinstall unchanged dependencies. Unowned local files remain untouched and do not block refresh or `--check`. Conflicting edits to managed files and unowned files occupying new output targets still block changes. `--diff` lists eligible unowned files for optional reconciliation without adopting them. `--no-install` materializes files only. Rerun `compose <name>` without that flag to install and record the normalized lockfile. Run pnpm directly if the named workspace preserves its pnpm inputs. `--offline` uses the local store, and `--copy-env` explicitly copies only missing local env files. Omit it for deployment. Watch uses the same synchronization and installation policy on every refresh; it does not run an application server. External provisioning is separate.

`--check` verifies that composed files match the current definition and source. It does not inspect `.npmrc` or installed dependencies, and it does not run pnpm. A files-only composition can pass Check before dependencies are installed. Install dependencies separately before running application commands.

See [Named workspaces](../../workspaces/README.md) for the four definitions, stable Portless hostnames, deployment settings, interruption recovery, and reconciliation instructions. Definitions, workspace-owned `.gitignore` files, optional READMEs, app-local `vercel.json` settings are tracked; materialized runtime manifests, installed files and applied state are ignored. Compose preserves these ignore rules rather than regenerating them. The workspace name determines each Next app's `<app>.<workspace>.localhost` hostname (with Portless's branch prefix inside a Git worktree).

Adding a definition or changing its selection requires no task-inventory synchronization. Compose it, then run Turbo inside its installed workspace. Deployments compose directly and use ordinary application-task caching. The source checkout's pnpm workspace declarations still supply canonical package discovery. A filtered tooling install can omit source application dependencies; see [application-root caching](../../workspaces/README.md#application-root-caching).

## Command boundaries

- `create-next-hydra <directory>` creates a project. It acquires the requested source revision in a temporary directory, constructs only selected files and hands over ordinary copied source. There is no ongoing composition step.
- `create-next-hydra compose <name>` initializes or refreshes a named workspace from canonical source. Application source is always copied. `compose --all` covers Git-visible definitions, including new untracked ones; `compose --all --check` checks their local state.
- `create-next-hydra add <item>` adds registry items to an existing project.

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

Composition lint runs optional package `lint:prepare` scripts in its disposable workspace before checking types. Use these for local generated modules, such as the Drupal Canvas component registry; they must not require credentials or provision external services.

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

## Add code to your project

Run `add` from an existing project:

```bash
pnpm dlx create-next-hydra@latest add owner/repository/drupal-dam
```

The command inspects the complete registry graph, checks known Provider requirements against installed aliases, and discloses compatibility assumptions it cannot prove without selection state. Inspection and execution retain the same artifacts and recheck project preconditions. ShadCN performs native installation in the existing project; Hydra then reconciles package-local requirements. Configuration-dependent changes need an explicitly configured ShadCN context: the CLI does not invent a workspace-root `components.json` or CSS configuration. Like ShadCN, `--yes` skips confirmation prompts and `--overwrite` authorizes replacing changed targets. `--yes` alone never approves replacing code or dependency versions. Dependency-bearing additions install on every explicit invocation, including retries. Addition has no project lock, receipt or composition snapshot. A native operation or installation failure may leave changes; inspect them before retrying rather than assuming rollback.

`add` accepts ordinary registry items and Next Hydra Add-ons. It does not switch Providers or apply Presets. In v1, an Add-on that declares separate binary assets or pnpm patches must be selected in a named workspace or during a new scaffold.

After a successful addition, the CLI prints setup instructions from the installed item and its registry dependencies. An imperative addition may come from outside the original composition graph. Before native Add writes begin, existing `setup-steps.json` guidance is marked `stale: true`; replay reports `SETUP_GUIDE_STALE` instead of asserting that the old guide is current. This marker remains after a failed or retried Add until the workspace is reconciled. `next-hydra.json` remains the declared composition, not an inventory of arbitrary application customizations. Review the actual installed item and its instructions before treating the workspace as a verified composition.

## Author a Provider, Recipe or Add-on

Commerce Providers declare required buying-context and checkout recipe groups. Their integration recipes wire the selected domain and provider packages into the shared application. B2B purchasing includes company registration/approval and its API and Admin applications automatically. Independent HTTP APIs remain optional Add-ons. Auth owns its provider routes and Commerce identity/webhook recipes. The planner includes `app-web` automatically; the shared constructor includes only selected applications and their package dependency closure. Unselected source never enters the destination.

Recipe describes an assembly unit, not its size: recipes can depend on smaller recipes through `registryDependencies`. A recipe may install files and dependencies, bind module exports into template slots, or combine these. The individual placements are **slot bindings**, not separate recipes. Provider-specific **provisioning recipes**, such as Drupal configuration or Contentstack content blocks, configure external systems in a separate provisioning step. Composition can include their files but never executes them.

Keep source in its normal package or application directory and place a `registry.json` beside it. Add that registry file to the root `registry.json` `include` list. A registry containing Selection Definitions uses [`source-registry.json`](./schema/source-registry.json), which applies the complete [`selection-definition.json`](./schema/selection-definition.json) registry-item schema whenever an item contains `meta.nextHydra`. Ordinary registry items continue to use ShadCN's schema.

A Selection Definition declares:

- its stable ID and whether it is a Provider, Package, Recipe, Add-on, or Preset;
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

When a Provider or Add-on needs to place a file outside its own source directory, keep that source under a colocated `registry/` directory using its final workspace path. For example, `packages/cms-drupal/registry/apps/web/app/api/draft/route.ts` is installed as `~/apps/web/app/api/draft/route.ts`. These files are ordinary ShadCN registry files: ShadCN installs them during scaffolding and `add`, while named `compose` copies their canonical sources and may remove or replace unchanged owned targets when the selected stack changes.

A composition recipe may instead reference ordinary files already authored in the destination app, as `commerce-web` does for Checkout. Its colocated app registry declares those files, and the owning package depends on that item. This preserves direct source authoring without making duplicate route templates or using unsupported parent-directory registry paths.

Run these commands after adding, moving, or removing registry-owned files:

```bash
pnpm registry:sync
pnpm registry:check
```

`registry:sync` regenerates only each registry item's `files` list and its final workspace-root targets. Provider-owned metadata stays in the colocated registry file. Next Hydra first walks the intact `registryDependencies` graph to retain metadata and detect target conflicts, then prepares those exact artifacts and asks ShadCN to install them once from the workspace root.

Standard ShadCN `dependencies` and `devDependencies` apply to the workspace root. Use `meta.nextHydra.packages` only when an ordinary dependency must be added to a specific workspace package. Stable Provider aliases are derived from the slot and cannot be declared in `packages`.

Project creation and named `compose` record those standard dependency fields through the same manifest logic before the final package install, including with `--no-install`. Only selected registry items and their transitive dependencies participate. Bare package names preserve existing requirements; a new bare name uses `latest` until installation resolves it. Explicit versions, tags, and named aliases are preserved, and conflicting explicit requirements fail during preparation. URL or local-path requirements must include a package name (`name@specifier`); unnamed sources cannot be resolved in an install-free plan. `add` continues to use ShadCN's dependency installer.

Use `meta.composition.templates` for shared-file structure and `meta.composition.slotBindings` for references to ordinary module exports. This renderer is shared by `compose` and initial scaffolding. Modules remain normal TypeScript/TSX source, and targets have ordinary filenames with no ongoing generation step in scaffolded projects. A selection may declare `typeScriptAliases` for application-level module overrides that must persist in both named and scaffolded workspaces. Both target and alias are catalog-governed. `add` rejects composition recipes and template recomposition because it cannot safely regenerate files you may have edited.

Author composition templates as `name.template.ts` or `name.template.tsx`. Editors and GitHub recognize the native language. LiquidJS parses ordinary block-comment directives; use JSX comments for inserted JSX and `echo` for inserted JavaScript:

```tsx
/*{% echo imports %}*/
export const content = <main>{/*{{ slots.account }}*/}</main>;
```

The renderer supplies `imports`, `enabled.<slot>` booleans, and `slots.<slot>` source. Wrapper/call slots expose `.open` and `.close`; GraphQL slots expose `.spreads` and `.documents`. Use `/*{% if enabled.account %}*/` and `/*{% endif %}*/` around statements or object properties. Optional JSX attributes belong in a literal object spread so the authored file remains valid TSX. Keep each optional array element's comma inside its conditional block, on a line before `endif`. Keep inserted JavaScript expressions in `echo` comments; `prepend` and `append` can emit the surrounding statement or property syntax without a placeholder that formatting might split. For a call wrapper, place its closing directive before the inner call's final `)` so formatters cannot move it past the statement's semicolon.

Composition validates native syntax, every template variable (including inactive branches), and exactly one output for each declared slot. Only the primary output path counts toward that requirement; referencing a slot in a filter argument does not emit it. Paths preserve property boundaries: `slots["commerce.open"]` differs from `slots.commerce.open`. The supported Liquid tags are `if`, `unless`, and `echo`; locals, partials, loops and dynamic paths are rejected so static validation remains complete. Formatting must preserve rendering; tests cover every production template with empty and selected bindings and all 128 layout combinations. GraphQL directives inside template strings remain opaque to TypeScript until rendered.

Raw templates are excluded from semantic TypeScript/lint checks and package copying. Normal code completion and formatting work for the visible source, but comment contents have no TypeScript completion or diagnostics. After composition, run the same preflight used by CI:

```sh
pnpm --filter create-next-hydra compose commercetools-hosted
pnpm --filter create-next-hydra workspace:check commercetools-hosted
```

This requires fresh files and installed dependencies, generates local Canvas and Next route declarations, and typechecks the installed web, CLI, API and Admin applications, the E2E project, and the owning package projects for public generated modules. Route generation uses the shared base Next configuration in a temporary project, then copies its generated route declarations back. The workspace's Next and TypeScript configurations and existing `next-env.d.ts` stay untouched, including editor saves during generation. Preflight uses fresh route declarations even when an earlier development session left stale types behind. It does not validate remote provider services or replace a production build. Type checking reads selected provider modules through the application graph, and the gate verifies that every rendered template is covered by an installed application or its owning package TypeScript program, including CLI-only templates and public permission manifests that an application has not imported.

Contentstack declares `conditionalDependencies: [{ providers: ["commerce"], items: ["cms-contentstack-commerce"] }]`; Drupal uses `cms-drupal-commerce` in the same way. These `kind: "recipe"` items connect the selected CMS to Commerce core, not to a specific Commerce provider. They install the CMS mapping and `@repo/commerce-core` dependency automatically when both capabilities are selected, rather than exposing product collection as a selectable Add-on. Registry discovery fetches possible recipes, while planning installs only applicable ones. Contentstack's `recipe/recipes/product-collection.json` remains a feature-specific provisioning recipe: the provisioning command applies it to the base content type and seed entry before importing the stack.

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

Scaffold and `compose` resolve that dependency to `@repo/cms` using the selected Provider's `binding.specifier`. If the Provider also declares `binding.sourcePath`, they write the exact alias and its `/*` wildcard into every selected consumer's `tsconfig.json`, resolving source inside the materialized project. These aliases are identical in named and scaffolded workspaces. Without `sourcePath`, pnpm's installed alias is the only resolution path and Next Hydra writes no TypeScript path override. Catalog-governed overrides are removed when they are no longer selected; named `compose --check` reports changed or stale physical configuration. `add`, which has no retained selection receipt, copies the exact Provider alias already present in `apps/web/package.json` into each installed consumer.

ShadCN reads registry source files as text. For a binary file that must survive byte-for-byte, or a root patch file referenced by `pnpmPatches`, an official or locally included source-registry selection may declare a typed `assets` source and target instead. Separately fetched external selections cannot contribute assets in v1.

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

Named definitions and presets use the same `recipes` map:

```json
"recipes": {
  "commerce.purchasing": ["b2c"],
  "commerce.checkout": ["hosted"]
}
```

A group declares `min`, `max`, ordered choices and optional `autoSelectSingle`. One choice uses Select; compatible multiple choices use MultiSelect with the declared limits. Current B2C/B2B integrations have competing application targets and therefore require a single context. CMS-only compositions have no Commerce groups.

Omitting `recipes` preserves legacy expansion, including the existing combined commercetools assembly, with migration guidance. An empty `recipes` object enables required-group validation. Existing replacement Add-on references remain supported and are hidden from new optional-capability menus. Do not silently migrate a blended definition to a single context. See [ADR-0012](../../docs/adr/0012-select-required-recipe-choice-groups.md).
