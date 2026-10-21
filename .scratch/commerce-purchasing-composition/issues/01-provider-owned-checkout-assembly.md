# Make the existing application checkout assembly explicit

Status: needs-triage
Type: task

## Purpose

Create the first internal recipe needed for future purchasing composition while preserving the existing B2B and anonymous purchase behavior. The application stays the composition root and may explicitly wire provider client Layers. See [the proposed design](../spec.md).

## Scope

1. Introduce an internal `commerce-commercetools-managed-checkout` Composition Recipe. Keep the existing public `commerce` root and named selections intact. The selected Commercetools Provider brings its integration recipe; the recipe must not depend back on that Provider registry root and create a dependency cycle.
2. Move Stripe-specific dependency/environment/template contributions out of the generic Commerce registry item into the concrete integration recipe. Cover both Web and API; find all current package/environment ownership rather than changing Web alone.
3. Keep concrete Layer wiring at the Web and API composition roots. A Commercetools-specific application assembly may explicitly supply `commercetoolsClientsLayer` to provider implementations. Remove the assumption that a shared provider-neutral assembly requires this particular export; do not force every capability into a self-contained Layer or introduce an opaque provider-owned application runtime. Preserve shared infrastructure lifecycle and request-scoped buyer context.
4. Compose the existing Stripe/Commercetools bridge at the application integration root using ordinary module references/templates. Keep it in `@repo/payments-stripe` or an integration-owned module: this package already depends on the commerce Provider, so importing it from `@repo/commerce-commercetools` would create a package cycle.
5. Preserve core domain programs, current payment/order semantics, Address Book behavior, invitation storage, auth callbacks and public routes. Do not add hosted checkout, personal customer semantics, a new public selection field or new Provider Slots in this slice.
6. Update registry inventory and ownership documentation for what actually moved. Keep current public composition guarantees unchanged.

Consult effect-solutions before writing any Effect implementation. Read package/application guidance and named-workspace instructions before edits and verification.

## Acceptance

- Existing Commercetools named workspaces resolve the same intended integrations and required Stripe configuration through recipe ownership.
- Web and API remain explicit composition roots. Concrete Commercetools/Stripe wiring is contributed by the selected integration recipe rather than imposed by generic Commerce; composing provider client Layers there is permitted.
- Removing Stripe contributions from generic Commerce does not remove the existing selected integration or change checkout behavior.
- There is no Commercetools-to-payments-stripe dependency cycle and no duplicated provider Layer provisioning introduced to hide unresolved dependencies.
- Focused existing commerce/provider/payment/runtime and registry/composition checks pass, with no assertion that Shopify is implemented or compatible yet.
- If application verification is needed, refresh the chosen named workspace and pass its freshness gate first; report that workspace and the checks actually exercised.

## Stop point

Stop after this ownership extraction. Do not continue into company Package relocation, authenticated retail shopping, generic checkout execution, B2E, contract allocations or Shopify implementation without a subsequent scoped task.
