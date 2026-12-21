/** Resource changes cover direct and inherited membership changes. Removal messages also retain the removed Customer ID. */
export const companyIdentitySubscription = {
  changes: [
    { resourceTypeId: "business-unit" },
    { resourceTypeId: "customer" },
  ],
  messages: [
    {
      resourceTypeId: "business-unit",
      types: ["BusinessUnitAssociateRemoved"],
    },
  ],
} as const;
