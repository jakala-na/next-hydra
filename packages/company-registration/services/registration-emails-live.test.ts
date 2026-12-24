import { describe, expect, it } from "vitest";

import { registrationApprovalUrl } from "./registration-emails-live";

describe(registrationApprovalUrl, () => {
  it("links approvers to the standalone admin application", () => {
    expect(
      registrationApprovalUrl(
        "https://admin.example.com/registration-approvals",
        "registration-1"
      )
    ).toBe(
      "https://admin.example.com/registration-approvals?registrationId=registration-1"
    );
  });

  it("links to the configured Merchant Center route and preserves its query", () => {
    expect(
      registrationApprovalUrl(
        "https://mc.us-central1.gcp.commercetools.com/demo-project/admin/approvals?tab=waiting",
        "registration-1"
      )
    ).toBe(
      "https://mc.us-central1.gcp.commercetools.com/demo-project/admin/approvals?tab=waiting&registrationId=registration-1"
    );
  });
});
