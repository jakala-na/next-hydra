# Context Map

This repo uses a multi-context domain documentation layout. Use this map to find the domain context that applies to the task.

Shared agent operating guidance belongs in `AGENTS.md`, not in this map.

## Contexts

| Context | Context doc | ADRs | Notes |
| --- | --- | --- | --- |
| Company Registration | `CONTEXT.md` | `docs/adr/` | Current domain context for company access requests. Split into a context-specific directory when additional bounded contexts are introduced. |
| Application Authorization | `packages/auth-contract/CONTEXT.md` | `docs/adr/` | User- and resource-scoped application permissions, independently of auth Organizations and native commerce roles. |
| B2C Purchasing | `packages/commerce-b2c/CONTEXT.md` | `docs/adr/` | Customer registration and B2C purchasing, independently of company membership. |
| Checkout | `packages/commerce-core/CONTEXT.md` | `docs/adr/` | Current domain context for turning a cart into an order-ready purchase. |
| Order History | `packages/commerce-core/CONTEXT.md` | `docs/adr/` | Customer and selected-company order listing and detail across Stores. |
| Order Fulfillment | `packages/commerce-core/CONTEXT.md` | `docs/adr/` | Merchant packing and shipment of purchased Order quantities. |
| Workspace Composition | `packages/create-next-hydra/CONTEXT.md` | `docs/adr/` | Selects and materializes the baseline, providers, and add-ons in scaffolded and maintainer workspaces. |
