import { expect } from "@repo/e2e-testing";
import type { APIRequestContext } from "@repo/e2e-testing";
import { Schema } from "effect";

import { CreateRegistrationResponse } from "../../http/registration-api";
import type {
  RegistrationReference,
  RegistrationSubmission,
} from "../registration-scenario";

export class RegistrationApiDriver {
  readonly #request: APIRequestContext;
  readonly #recordAttempt: (
    submission: RegistrationSubmission
  ) => (id: string) => void;

  constructor(
    request: APIRequestContext,
    recordAttempt: (submission: RegistrationSubmission) => (id: string) => void
  ) {
    this.#request = request;
    this.#recordAttempt = recordAttempt;
  }

  async submit(input: RegistrationSubmission): Promise<RegistrationReference> {
    const recordId = this.#recordAttempt(input);
    const response = await this.#request.post("/api/storefront/registrations", {
      data: {
        address: {
          city: "New York",
          country: "US",
          postalCode: "10001",
          region: "NY",
          streetName: "1 E2E Way",
        },
        companyName: input.companyName,
        contactFirstName: "Ada",
        contactLastName: "Lovelace",
        email: input.email,
      },
      headers: { "x-context-locale": "en-US" },
    });

    const body: unknown = await response.json();
    expect(response.status(), JSON.stringify(body)).toBe(201);
    const created = Schema.decodeUnknownSync(CreateRegistrationResponse)(body);
    const registrationId = String(created.registrationId);
    recordId(registrationId);
    return { email: input.email, registrationId };
  }
}
