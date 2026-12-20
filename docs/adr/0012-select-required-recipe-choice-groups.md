# Select required recipe choice groups

Status: Accepted

Refines [ADR-0004](0004-use-next-hydra-over-shadcn-for-workspace-composition.md) and [ADR-0011](0011-effect-workspace-execution.md).

## Decision

Provider and package registries can declare ordered `recipeGroups`, including their recipe references, labels and minimum/maximum cardinality. Explicit selections use the group-keyed `recipes` object. The composer validates those selections and expands them through the same registry graph as other package-owned recipes.

Commerce declares `commerce.purchasing` and `commerce.checkout`. Both require exactly one selection in the current providers. B2C and B2B remain separate domain packages. Their standalone integrations currently compete for shared application targets, so new selections cannot enable both. The group model supports multiple choices when implementations become compatible; selection is never resolved by overwriting another recipe's files.

Shopify offers hosted checkout. Commercetools offers application-managed custom checkout for B2C or B2B, and hosted Checkout for B2C. Checkout is required independently of optional HTTP API exposure. B2B purchasing includes company registration and approval, with their API and Admin applications, as required recipe dependencies. The independent commerce HTTP APIs remain optional Add-ons.

Buying-context and checkout choices select provider-owned integration recipes with one owner for each generated runtime, account and checkout target. Domain implementations, provider implementations, permission definitions and UI stay in their owning packages. Applications retain thin routes and composition bindings. This introduces no new package or runtime plugin mechanism.

## Interaction and validation

Effect `Prompt.Select` handles exclusive choices. `Prompt.MultiSelect` handles compatible multiple choices and optional Add-ons, using the declared selection limits. A group may declare `autoSelectSingle` to resolve its sole supported choice and disclose it; Commerce checkout uses that behavior. Buying context is explicitly selected. Required groups have no None option.

Optional Add-ons are inspected with unanswered groups permitted. After selecting Add-ons, the CLI asks the required groups they introduce, then validates the complete selection before materialization. Inspection acquires their external recipe choices within the same source lifetime.

The CLI acquires the requested source revision and inspects its registry before asking registry-driven questions. Source lifetime belongs to the workspace operation, and inspected artifacts are retained for composition. Menus and materialization use the same graph and compatibility rules. Flags and named definitions share those rules. Invalid selections fail before application files are published.

Explicit flags use repeatable `--recipe <group>=<choice>` arguments. Noninteractive creation reports missing required choices rather than inferring a buying context. Provider-owned unavailable choices carry explanations; unsupported checkout implementations cannot become implicit fallbacks.

## Required selections

Omitting `recipes` is equivalent to passing an empty object. Every active required group must be satisfied. Commerce workspaces select a single purchasing context and checkout. The CLI can infer a sole compatible choice only for groups that opt into automatic selection. The catalog reports those choices, including when a candidate add-on introduces a group.

## Verification

Selection tests use explicit registry fixtures to cover cardinality, incompatible choices, dependency expansion and automatic choices. Prompt tests exercise keyboard selection and checkbox minimums. Verify feature compositions by materializing real workspaces and running each application's typecheck and build commands with its installed dependencies and TypeScript configuration. Refresh and check workspace freshness first. These checks do not provision external commerce services; application builds still require their documented environment configuration.
