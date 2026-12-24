import {
  CompanyProfileForbidden,
  CompanyProfileChanged,
  CompanyProfileUnavailable,
  CompanyProfileWriteOutcomeUnknown,
} from "@repo/commerce-core/domain/company-profile";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
  CompanyProfileActionFailure,
  toCompanyProfileActionFailure,
} from "./company-profile-action-contract";

describe("company profile public failures", () => {
  it.each([
    [
      new CompanyProfileForbidden({ message: "Denied" }),
      "forbidden",
      "request_access",
    ],
    [new CompanyProfileChanged({ message: "Changed" }), "conflict", "refresh"],
    [
      new CompanyProfileUnavailable({ message: "Unavailable" }),
      "unavailable",
      "retry",
    ],
    [
      new CompanyProfileWriteOutcomeUnknown({ message: "Unknown" }),
      "unavailable",
      "refresh",
    ],
  ] as const)(
    "serializes %s with stable code, category and recovery",
    (error, category, recovery) => {
      const projected = toCompanyProfileActionFailure(error);
      const encoded = Schema.encodeSync(
        Schema.fromJsonString(CompanyProfileActionFailure)
      )(projected);
      expect(
        Schema.decodeSync(Schema.fromJsonString(CompanyProfileActionFailure))(
          encoded
        )
      ).toMatchObject({
        _tag: error._tag,
        category,
        message: error.message,
        recovery,
      });
      expect(projected.code).toMatch(/^companyProfile\./u);
      expect(projected).not.toHaveProperty("cause");
    }
  );
});
