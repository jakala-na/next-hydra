# Payload upstream refresh — December 23, 2026

## Requested outcome

Preserve the existing work in a commit, merge current upstream main, investigate the reasons behind Contentstack/Contentful/Drupal architecture changes, adapt the Payload integration (especially standalone CMS output), upgrade to the current published Payload 4 release, verify the result, and report findings and decisions in detail.

## Starting point

- Detached HEAD: `d883cbe87e57736da48e0df1a89c8484866dc582` (October baseline).
- Created branch: `codex/payload-v4-main-refresh`.
- Existing work: embedded Payload Local API + PostgreSQL, CMS-only and full Commerce/Search compositions, optional Brands add-on; Payload4.0.0-beta.6.
- Existing private environments, PostgreSQL state, generated workspace source and ignored research stay outside Git.
- The user previously chose fresh-only seeding and authorized resetting disposable test data. Preserve that seed contract while upgrading.

## Work record

1. Checkpoint: staging the complete existing implementation before upstream integration. Generated SQL indentation was normalized for Git whitespace checks; SQL behavior is unchanged.
2. Checkpoint hooks: normal hook attempt failed on existing lint errors and a snapshot Git-isolation bug under hook-inherited Git variables. The hook changed shared `core.bare` to true; restored it to false immediately. Keep the checkpoint separate from corrective work. Hook log is ignored local evidence; no private environments are staged.
3. Upstream merge: pending fetch and history inspection.
3. CMS architecture audit: pending; compare intent and contracts, not filenames alone.
4. Published Payload4 release audit: in progress against npm, official release notes and versioned guide. Stable4 is not assumed merely because time has passed.
5. Implementation, composed-workspace validation, final review: pending.

## Decisions

- D1: Give the detached work a named branch and checkpoint it before merging. This keeps the previous implementation recoverable independently of integration changes.
- D2: Use the fetched `origin/main` commit as the integration target; record its exact SHA after fetch. Do not merge the stale local main checkout.
- D3: Standalone CMS is the primary compatibility target; preserve the full storefront and optional Brands selection as additional coverage.
- D4: Adopt upstream interfaces and package/composition ownership where their recorded rationale applies. Keep provider-specific Payload/embedded-editor requirements where necessary, with an explicit reason.
- D5: Select the newest published Payload4 release after checking its channel and compatibility requirements; do not substitute a3.x stable package or unreleased source for the requested4.x upgrade.

## Verification and remaining questions

Pending. Record actual commands/workspaces and distinguish source checks, local PostgreSQL checks, browser checks and external-service verification.

- D6: Payload4 is still prerelease as of the audit: npm `latest=3.97.0`, `beta=4.0.0-beta.15`. Target beta.15, retaining the user-requested v4 line. Its minimum Node requirement increases to24.22.3 on the24.x line; validate exact package requirements before installation.
