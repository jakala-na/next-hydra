import type { CompanyMemberInvitationsDriver } from "./drivers/company-member-invitations.driver";
import type { RegistrationApiDriver } from "./drivers/registration-api.driver";
import type { RegistrationContext } from "./registration-context";
import type { RegistrationScenario } from "./registration-scenario";

export interface RegistrationTestData {
  readonly uniqueEmail: (localPart: string) => string;
  readonly uniqueId: (prefix: string) => string;
}

declare module "@repo/e2e-testing" {
  interface E2EFixtures {
    readonly companyMemberInvitations: CompanyMemberInvitationsDriver;
    readonly registration: RegistrationContext;
    readonly registrationApi: RegistrationApiDriver;
    readonly registrationScenario: RegistrationScenario;
    readonly registrationTestData: RegistrationTestData;
  }
}
