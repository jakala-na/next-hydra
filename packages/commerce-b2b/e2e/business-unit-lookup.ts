// oxlint-disable-next-line import/no-empty-named-blocks, unicorn/require-module-specifiers -- Adds these fixtures to the step types.
import type {} from "@repo/e2e-testing";

export interface BusinessUnitLookup {
  readonly idForCompany: (companyName: string) => string;
}

declare module "@repo/e2e-testing" {
  interface E2EFixtures {
    readonly businessUnits: BusinessUnitLookup;
  }
}
