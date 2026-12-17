import { CountryCode } from "@repo/commerce-core/domain/address";
import { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import {
  CompanyProfile,
  CompanyProfileRevision,
} from "@repo/commerce-core/domain/company-profile";
import { NextIntlClientProvider } from "@repo/i18n";
import { getMessageCatalog } from "@repo/i18n/catalog";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CompanyProfileAction } from "./company-profile-action-contract";
import { CompanyProfileForm } from "./company-profile-form";

const address = {
  addressLine1: "1 Main Street",
  city: "London",
  country: CountryCode.make("GB"),
  postalCode: "SW1A 1AA",
};
const profile = new CompanyProfile({
  billingAddress: address,
  businessUnitId: CommerceBusinessUnitId.make("company-1"),
  companyName: "Equipment",
  name: "Warehouse",
  revision: CompanyProfileRevision.make("revision-1"),
  shippingAddress: address,
});
const roots: ReturnType<typeof createRoot>[] = [];
const cleanup = () => {
  act(() => {
    for (const root of roots.splice(0)) {
      root.unmount();
    }
  });
  document.body.replaceChildren();
};

const render = (save: CompanyProfileAction, canEdit = true) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => {
    root.render(
      <NextIntlClientProvider
        locale="en-US"
        messages={getMessageCatalog("en-US")}
      >
        <CompanyProfileForm profile={profile} canEdit={canEdit} save={save} />
      </NextIntlClientProvider>
    );
  });
  return container;
};

describe("company profile editor", () => {
  afterEach(cleanup);

  it("shows native billing/shipping slots and prevents Buyer edits", () => {
    const container = render(
      async () => await Promise.resolve({ _tag: "Success", success: null }),
      false
    );
    expect(
      container
        .querySelector('select[name="shippingAddress[country]"]')
        ?.getAttribute("name")
    ).toBe("shippingAddress[country]");
    expect(container.querySelector("fieldset")?.disabled).toBeTruthy();
    expect(container.querySelector('button[type="submit"]')).toBeNull();
    expect(container.textContent).toContain("Only company administrators");
  });

  it("requires refresh after an uncertain write rather than offering another save", async () => {
    const save = vi.fn<CompanyProfileAction>(
      async () =>
        await Promise.resolve({
          _tag: "Failure",
          failure: {
            displayMessage: "Refresh before trying again.",
            error: {
              _tag: "CompanyProfileWriteOutcomeUnknown",
              category: "unavailable",
              code: "companyProfile.writeOutcomeUnknown",
              message: "Uncertain",
              recovery: "refresh",
            },
          },
        })
    );
    const container = render(save);
    const form = container.querySelector("form");
    if (!form) {
      throw new Error("Expected company profile form");
    }
    await act(async () => {
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
      await Promise.resolve();
    });
    expect(save).toHaveBeenCalledOnce();
    expect(container.querySelector("fieldset")?.disabled).toBeTruthy();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Refresh before trying again."
    );
    expect(container.textContent).toContain("Refresh details");
  });
});
