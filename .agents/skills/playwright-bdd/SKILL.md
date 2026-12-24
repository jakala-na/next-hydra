---
name: playwright-bdd
description: "Use Behavior Driven Development only for changes explicitly targeting a customer or end-user journey. Do not use for maintainer tooling, monorepo composition, scaffolding, developer workflows, internal architecture, or refactors."
---

# Playwright BDD

## Phase 0: BDD Necessity Check

For every user-requested task, first decide whether its direct purpose is to change a journey experienced by a customer or end user of the deployed product. Only those journeys belong in BDD scenarios. Base this decision on the user's stated outcome, not on code size or possible downstream consequences.

Never create or modify a feature file, show proposed Gherkin, or request Gherkin approval for maintainer- or developer-facing work. This exclusion includes:

- monorepo package and application composition;
- registry authoring and materialization;
- scaffolding, code generation, and workspace management;
- provider-selection plumbing and maintainer CLI behavior;
- build, development, test, release, and CI workflows; and
- internal architecture, refactoring, and implementation seams.

Do not reclassify such work as customer-facing merely because it changes which files, packages, routes, or controls may eventually appear in a generated application. If the task is mixed, apply BDD only to the explicitly requested customer journey and do not block the internal work on feature-file approval.

BDD feature-file changes are needed when the task:

- Explicitly requests adding, updating or removing BDD scenarios.
- Directly adds, removes, or changes behavior experienced by a customer or end user of the deployed product.
- Directly changes a customer or end-user flow, acceptance criterion, validation rule, permission, or visible error behavior.
- Fixes a bug whose expected behavior is missing from, or inaccurately described by, the existing scenarios.

BDD feature-file changes are not needed when the task:

- Changes maintainer tooling, developer tooling, monorepo composition, registries, scaffolding, or generated workspace structure.
- Refactors or reorganizes implementation while preserving existing observable behavior.
- Changes documentation, comments, formatting, tooling, or other development infrastructure without changing product behavior.
- Makes presentation-only visual or geometric adjustments without changing user interaction or meaning.
- Implements or fixes behavior that is already accurately specified by existing scenarios and does not require their wording or coverage to change.
- Changes only step definitions or test infrastructure while leaving the specified product behavior unchanged.

After making this assessment:

- If BDD feature-file changes are needed, continue directly to Phase 1 without asking for confirmation.
- If BDD feature-file changes are not needed, continue with the user's task immediately without creating or modifying any `.feature` files and without stopping for confirmation.
- If the assessment is genuinely unclear, ask only: **"Is BDD scenarios update needed for this change?"** Then wait for the user's answer. Do not explain why the question is being asked or provide any details, reasoning, or recommendation with it.
- If the user answers yes, continue to Phase 1. If the user answers no, continue with the user's task without changing `.feature` files.

## Phase 1: Planning

1. **Read the authoring packet before exploring implementation.** From the repository root, run:

   ```sh
   node .agents/skills/playwright-bdd/scripts/catalog.mjs
   ```

   This single command reads the configured canonical step files and prints their expressions, parameter placeholders, source locations and declared tag scopes, the feature inventory, reuse guidance, and two current teaching examples. It needs the repository's installed TypeScript tooling, but does not execute the Playwright config, step modules, applications, or provider setup. Use `--json` for structured output. It is source discovery and requires no composed application.

   Read the entire packet, then `CONTEXT-MAP.md`, the relevant domain context and current requirements. Inspect relevant feature files from the inventory to establish coverage. Follow [the authoring guidance](references/authoring.md); its examples are selected for specific strengths, not a blanket endorsement of every existing scenario. Avoid broad production-code or step-body exploration while deciding intended behavior.

   The helper is a static pilot for this repo's literal `defineBddConfig` and step declarations. It fails on unsupported declarations rather than silently dropping them. If it fails, resolve that limitation or use the selected runner's `bddgen export` plus focused inspection of the reported declarations. Do not treat a failed or partial inventory as evidence that no reusable step exists. Runtime matching, imported binding defaults, table contracts and selected-composition availability still require the actual runner or focused feature/binding inspection.

2. **Draft BDD scenarios using the existing vocabulary.** Identify the business rule first; then reuse semantically matching expressions in the applicable scope, varying business data through parameters or tables. If current scenarios already specify the behavior accurately, continue the task without a feature change or approval request. A new phrase needs the closest existing candidates and a concrete semantic reason they cannot express the requirement. Do not invent a synonym or a new binding for different data values.
3. **Present the exact proposal and ask for approval in the same final response.** The user must be able to read everything they are approving and reply directly to that message:
   - When presenting changes to existing scenarios, use unified diff format (```diff) to clearly show additions and removals. For entirely new scenarios, show them in plain Gherkin format.
   - Always show the target feature file path, so it's clear where the scenario will be added or modified.
   - Include the behavioral source/coverage gap and catalog locations of reused steps. For each proposed new or changed expression, include its meaning, parameters/table shape, closest existing alternatives and why they do not fit. Present vocabulary additions with the feature diff in this same approval round; do not introduce another permission gate.
   - Put the target path, rationale, and any vocabulary changes before the Gherkin. Immediately after the complete proposal, ask **"Approve the proposed feature-file changes?"** and let the user reply in chat.
   - If the user asks for a plan, do not finalize the plan until these feature-file changes have been shown and explicitly approved.
   - Keep the full proposal visible inline in the final response, even if it appeared earlier. A summary, link, or standalone approval widget cannot replace it. The user should never need to expand progress messages, tool output, or reasoning to see what they are approving.
   - If the user requests changes, show the complete revised proposal and ask for approval again in the same final response.
   - Iterate until the user explicitly approves the scenarios. Do not proceed to implementation planning or implementation until the user confirms the scenarios are correct.
4. **Only after scenario approval, plan implementation** — Once the user approves the Gherkin, produce or execute the implementation plan as requested. The plan should reference the approved scenarios as the source of truth.

## Phase 2: Implementation

1. **Implement the feature** — Write the actual feature implementation code, follow project guidelines, not this skill.
2. **Implement step definitions** — Write or update step definitions for the steps used in the scenarios. Follow the existing steps writing patterns. Suggest the most appropriate file to add new steps to, inferred from existing file naming.

## Phase 3: Verification

Follow [the repository E2E guide](../../../docs/agents/e2e.md). Before application verification, select the named Development Workspace, materialize canonical changes, and require `compose <name> --check` to pass. Use that workspace's server and runner. Its `test:e2e` script generates the feature tests and runs Playwright; target relevant scenarios, for example:

```shell
pnpm --dir workspaces/<name> test:e2e -- --grep '<relevant scenario>' --workers=1
```

Generation must pass after implementing any approved new bindings. The authoring packet is not a runner validation, browser test, or proof of application freshness.

## Scenario Writing Rules

- **Give each scenario a meaningful observable outcome.** Focus on a business rule or coherent user journey. Establish unrelated prerequisites through domain setup steps; do not replay an entire journey solely to exercise one rule. Keep representative end-to-end journeys where the sequence itself matters.

- **Avoid redundant coverage without hiding distinct rules.** Separate materially different outcomes; do not combine them into a long script just to reduce the scenario count.

- **Reuse the catalog by meaning and scope.** Source locations identify candidates; identical wording in different scopes is not interchangeable. Existing coverage and vocabulary constrain phrasing, but do not replace the user's requirements or justify forcing an unsuitable step.

- **Parameterize business data while keeping domain actions explicit.** Reuse expressions such as `{string} is a Company Member of {string} with the {string} role`. Prefer typed captures or constrained domain parameter types when useful. Avoid generic click/fill/assert expressions over arbitrary controls, selectors or routes.

- **Use tables for coherent data.** Follow the existing step's DataTable shape for one input or collection, such as Company Roles or Delivery Details. Use Scenario Outline/Examples for separate executions of the same rule with different values. Do not use a table to conceal unrelated actions.

- **Add a short description to every feature.** Immediately below each `Feature:` line, add an indented one- or two-sentence description of the feature's main user-facing purpose. Use simple, concrete statements and the project's existing domain terms. Describe the feature as a whole; do not list scenarios, edge cases, or implementation details. Leave a blank line before and after the description.

- **Append new scenarios.** When adding a scenario to an existing feature file, place it after all existing scenarios. Do not insert it at the beginning or between existing scenarios unless the user explicitly requests a specific location.

## Scoped Step Definitions

Prefer `@`-prefixed directories to scope step definitions to specific feature domains. This avoids conflicts when common step names (e.g. `I should see {string} text`) need different implementations depending on context. More details on scoped steps: https://vitalets.github.io/playwright-bdd/#/writing-steps/scoped?id=tags-from-path

**Example structure with scoped steps**

```
features/
├── fixtures.ts
├── @homepage/
│   ├── homepage.feature
│   └── steps.ts
├── @profile/
│   ├── profile.feature
│   └── steps.ts
└── shared-steps.ts
```

Steps defined inside `features/@homepage/steps.ts` are automatically scoped to features in the same directory — no explicit `{ tags: '@homepage' }` needed.

## Teaching Examples

The authoring packet embeds the current Company login and Company Member Invitations feature files directly from canonical source. Use the explanations in [references/authoring.md](references/authoring.md) to learn their reusable patterns without copying implementation bodies or maintaining duplicate example scenarios in this skill.
