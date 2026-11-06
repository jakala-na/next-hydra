# Business Unit setup inputs

These independent JSON files use schemas from Auth Contract, Commerce Core and Commerce B2B. [The shared provisioning guide](../../commerce-core/provisioning/README.md) describes entity/input ownership and current command coverage.

The example contains Earthworks and its Service and Parts divisions, Warehouse Supply, and Manutention France. The Earthworks manager has the application `admin` role in all three Earthworks scopes and can compare Gold and Standard prices in the same Store. Warehouse and France have their own buyers. The France buyer shops the French EUR Store. See the [selling profile and example prices](../catalog/README.md).

`loadBusinessUnitProvisioningInputs` validates the full file set against explicitly supplied Store keys and orders parents before children. Names and email addresses are sample data. Every street address is stored in one primary line, including its number.

Selecting the B2B recipe contributes these three additional CLI input schemas:

```sh
pnpm --filter cli cli commerce data schema business-units
pnpm --filter cli cli commerce data schema business-unit-memberships
pnpm --filter cli cli commerce data schema business-unit-catalog-assignments
```

The customer-only command imports `customers.json`. The complete setup command also imports auth users, companies, memberships, identity links, scoped roles for linked users and the catalog. The `catalog/assignments.json` file assigns each Business Unit to its Store and pricing group.

The complete selected-provider setup is available through `commerce data setup --directory <this-folder>`; B2B also requires explicit provider catalog bindings. See [the shared provisioning guide](../../commerce-core/provisioning/README.md).
