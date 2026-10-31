# Business Unit setup inputs

These independent JSON files use schemas from Auth Contract, Commerce Core and Commerce B2B. [The shared provisioning guide](../../commerce-core/provisioning/README.md) describes entity/input ownership and current command coverage.

The example contains Earthworks and its Service division, an unrelated Warehouse Business Unit, two Earthworks customers and an isolated Warehouse customer. The manager has application management grants in both Earthworks scopes; purchasing memberships are separate from those grants. The Store keys match the existing equipment selling catalog. No country or currency is inferred from locale or membership.

`loadBusinessUnitProvisioningInputs` validates the full file set against explicitly supplied Store keys and permission vocabulary and orders parents before children. Names and email addresses are sample data. Every street address is stored in one primary line, including its number.

Selecting the B2B recipe contributes these three additional CLI input schemas:

```sh
pnpm --filter cli cli commerce data schema business-units
pnpm --filter cli cli commerce data schema business-unit-memberships
pnpm --filter cli cli commerce data schema business-unit-catalog-assignments
```

The customer-only command imports `customers.json`. The complete setup command also imports auth users, companies, memberships, identity links, scoped permission grants and the catalog. The existing `catalog/assignments.json` remains the company-catalog assignment source, including the Service division's explicit assignment.

The complete selected-provider setup is available through `commerce data setup --directory <this-folder>`; B2B also requires explicit provider catalog bindings. See [the shared provisioning guide](../../commerce-core/provisioning/README.md).
