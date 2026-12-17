# Reuse-first authoring

## Language and examples

Read `CONTEXT-MAP.md` and the domain context it routes to before drafting. Those context docs own domain meanings, including preferred terms and wording to avoid; do not create a competing glossary in this skill. Ground the expected behavior in the user's request and relevant current spec or ADR. Historical feature files are coverage evidence, not automatically style authorities.

The catalog command includes two current teaching examples:

- **Company login**: concrete people and Companies vary through the same parameterized setup/login vocabulary; assertions describe which Company the member can act for.
- **Company Member Invitations**: a `Rule` groups distinct invitation and acceptance outcomes; a DataTable carries the coherent set of Company Roles. The shared Company Member and login steps are reused across domains.

These are selected patterns, not a requirement to copy every detail. Read the owning feature from the inventory when determining existing coverage. Do not infer requirements from step availability or production implementation.

## Choosing steps

1. Identify the requested business rule and observable outcome before choosing step wording.
2. Check existing coverage. If it already specifies the behavior accurately, keep it and use it for verification; no new feature proposal is needed.
3. Match existing expressions by meaning and applicable scope. Preserve their wording and vary meaningful data through parameters. Identical phrases in different tag scopes are separate candidates; source location identifies each definition.
4. Parameterize business values such as people, Companies, Company Roles, Products, quantities and currencies. Keep the domain action explicit. A new person's name or role is not a reason for a new binding.
5. Use a DataTable for one coherent input or collection; follow the existing step's table shape. Use a Scenario Outline when the same behavior should run independently with several value combinations. The catalog does not infer table schemas or custom parameter constraints: inspect the relevant feature usage first, then only the specific binding if needed.
6. If no expression fits, propose a new domain step and compare the closest existing candidates. Explain the difference in behavior, preconditions, or outcome. Do not force reuse when it changes meaning, and do not invent a generic click/fill/assert language to maximize reuse.

The initial proposal needs signatures and examples, not step bodies or production code. Any later focused inspection should answer a specific unresolved contract question rather than reverse-engineer requirements from current behavior.

## Proposal at the existing approval gate

In the final response, put the canonical feature path and the following review notes before the exact Gherkin or diff:

- **Behavioral source and coverage gap:** the request/spec rule, and what existing scenarios do not distinguish.
- **Reused steps:** the catalog source locations and any scope constraints that matter. Group related references to keep this short.
- **New or changed steps, only if needed:** proposed expression, parameter meanings or table shape, closest existing candidates, and why their semantics do not fit. Distinguish a missing binding from a missing business requirement.
- **Open behavioral questions:** surface unsupported assumptions instead of choosing expected outcomes from the implementation.

Ask the user to approve the feature changes and any vocabulary additions immediately below the complete inline proposal in that same message. Do not add a separate glossary/step permission round. A new binding may intentionally be absent before approval; declare it explicitly and require generation to pass after implementing it. If expected behavior later changes, return the semantic diff to approval.

The catalog is a discovery aid. These instructions and human review govern reuse for the pilot; the helper does not mechanically prove semantic equivalence or approve new vocabulary.
