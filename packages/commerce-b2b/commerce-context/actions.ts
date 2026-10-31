"use server";

import { NextCommerce } from "@repo/commerce-b2b/bindings";

import { selectCompanyProgram } from "./programs";

export async function selectCompany(businessUnitId: string): Promise<void> {
  await NextCommerce.runPromise(selectCompanyProgram(businessUnitId));
}
