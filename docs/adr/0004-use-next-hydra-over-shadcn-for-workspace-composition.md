# Use Next Hydra over ShadCN for Workspace Composition

Status: Accepted; execution, environment and additive-installation refinements are recorded in [ADR-0011](0011-effect-workspace-execution.md).

Next Hydra uses ShadCN's registry protocol for distributing code, with `create-next-hydra` adding the Provider, Add-on, compatibility, and workspace composition rules specific to Next Hydra. This gives Next Hydra more governance than raw ShadCN without building and maintaining a complete custom generator.

## Considered Options

### Next Hydra composition on ShadCN — selected

Next Hydra owns stack selection, intact registry-graph preflight, compatibility and target-conflict validation, the maintainer-only removal of files belonging to inactive selections, and package-specific `package.json` entries. ShadCN remains the registry transport and installation engine: Next Hydra prepares the exact validated artifacts, then ShadCN installs every copied file, including Provider-specific Next.js routes, from the workspace root using explicit final targets. This provides one supported workflow for maintainer development, initial scaffolding, and compatible Add-ons.

### Better T Stack-style custom generator

Next Hydra could own templates, file copying, dependency changes, and every integration-specific mutation itself. This offers maximum control but duplicates capabilities already provided by ShadCN and creates a larger generator-specific template system to maintain.

### Raw ShadCN CLI

ShadCN can distribute files to multiple workspace locations when registry items declare explicit workspace-root targets, and it can traverse registry dependencies. It does not understand Next Hydra Provider Slots, cross-provider compatibility, which existing Provider files a maintainer switch should remove, package-specific dependencies, or the complete composition being requested. Raw `shadcn add` therefore remains an incomplete escape hatch for Next Hydra-aware items rather than the governing workflow.

## Explicit recipe choices

[ADR-0012](0012-select-required-recipe-choice-groups.md) requires one purchasing context and checkout choice for every commerce composition, including definitions that omit `recipes`.

## Limitations

- A Customer Workspace cannot be authoritatively upgraded, switched to another Provider, or restored to an earlier Next Hydra composition. The customer owns the copied code and may have changed or removed anything after scaffolding.
- Public add-ons can be selected at scaffold time. After handoff, the customer owns integration changes in their source. ShadCN can still install standalone registry items directly.
- Runtime Provider switching is out of scope. Composition happens while developing the Maintainer Workspace or creating a new Customer Workspace.
- The registry includes one shared web application. CMS is required. Auth, Search, and Commerce are optional. Commerce requires Auth and selects a single purchasing context and checkout implementation. Shopify Plus B2C and B2B each use the selected Clerk or WorkOS identity provider, Customer Account OAuth, and Shopify-hosted checkout. Company registration and its review host follow B2B. Commercetools B2C supports custom or hosted checkout. Catalog cache events, the event receiver, and hosted event transport are explicit feature selections. A separate API application is installed when a selected feature needs it, such as company registration, catalog cache events, or order workflows. The storefront HTTP add-ons mount on the web application.
- Named Development Workspaces keep version-controlled definitions under `workspaces/<name>/next-hydra.json`, while their materialized files, dependency graphs and applied fingerprints are ignored. `compose <name>` initializes or safely updates through the same registry planner and renderer; `--all` discovers Git-visible direct definitions. Implementation files and template output are physical copies with imports resolving inside the selected workspace. Refresh rejects conflicting local changes, reports and preserves unregistered files, and removes only unchanged owned files. Template refresh does not reinstall unchanged dependencies. The applied state is maintainer-only and never a Customer Workspace ownership contract. The root checkout is source-only: composed targets and duplicate provider routes exist only in materialized workspaces. Their canonical templates/sources remain in the root. Applied state retains origin paths, and file explanations and conflict reports point maintainers to the canonical edit location.
- Composition provisions local code and JavaScript dependencies only. Explicit provider-owned workspace administration commands may perform confirmed, one-off remote provisioning after scaffolding and publish their runtime manifest to a selected configuration store; those commands are separate from composition and are never arbitrary installation hooks. External setup without such a command remains manual.
- Named Development Workspaces commit their definitions, workspace-owned Git ignore rules, optional READMEs and app deployment settings. Materialized manifests and Portless application names derive from those definitions and their directory names. Customer creation acquires the requested source revision in a temporary checkout and uses the same physical-copy constructor as local composition. Only the development adapter retains ownership state for safe refresh and local snapshots for change inspection. Application tasks run directly inside named Development Workspaces after explicit composition. See [ADR-0010](0010-compose-named-workspaces-for-development-and-deployment.md) for the initialization, refresh and deployment lifecycle.
- Both outputs retain environment access for shell-supplied provider credentials and build gates for type checking and tests. Package-owned commands are preserved, including Portless development commands. Examples document configuration but do not seed runtime env files. Provisioning owns values; `--copy-env` explicitly copies missing local files only. Existing environment files are never merged, replaced or deleted by refresh. Neither values nor credential fingerprints are stored in applied workspace state.
- Providers, composition recipes and Add-ons are declarative. Recipes group files, dependencies and slot bindings and may depend on other recipes; a complete alternative workflow can replace a default assembly through an explicitly selected Add-on. Conditional dependencies can declare `excludeAddOns` using canonical Add-on IDs. Both registry acquisition and graph selection resolve explicit Add-on identities before evaluating those defaults. Provider adapters and UI remain in their owning packages, and application templates continue to select concrete Layers. Provisioning recipes describe provider-specific external setup and run only through explicit provisioning commands, never as composition hooks.

The composition contract is described by [ADR-0010](0010-compose-named-workspaces-for-development-and-deployment.md), the [Workspace Composition context](../../packages/create-next-hydra/CONTEXT.md), and the [CLI guide](../../packages/create-next-hydra/README.md).
