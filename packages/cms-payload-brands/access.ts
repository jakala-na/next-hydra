import { relationshipId } from "@repo/cms-payload/lib/relationships";
import type { PayloadRequest, Where } from "payload";
import { z } from "zod";

import { brandId } from "./routing";

export const brandHeader = "x-cms-brand-id";
export const prefixHeader = "x-cms-brand-prefix";
const membership = z.object({
  role: z.string(),
  tenants: z.array(z.object({ tenant: relationshipId })).nullish(),
});

export function canEditBrand(user: PayloadRequest["user"], id: number) {
  const result = membership.safeParse(user);
  return (
    result.success &&
    (result.data.role === "admin" ||
      (result.data.tenants ?? []).some((row) => row.tenant === id))
  );
}

export function requestBrandId(req: PayloadRequest): number | null {
  const context = z.object({ brandScopeId: brandId }).safeParse(req.context);
  const header = z.coerce
    .number()
    .pipe(brandId)
    .safeParse(req.headers.get(brandHeader));
  if (context.success) {
    return context.data.brandScopeId;
  }
  return header.success ? header.data : null;
}

export function anonymousBrandAccess(
  req: PayloadRequest,
  published: boolean
): Where | false {
  const id = requestBrandId(req);
  return id === null
    ? false
    : {
        and: [
          { tenant: { equals: id } },
          ...(published ? [{ _status: { equals: "published" } }] : []),
        ],
      };
}

export const brandAdministrator = ({ req }: { req: PayloadRequest }) =>
  req.user?.role === "admin";

export function scopedBrandRead(
  req: PayloadRequest,
  accessResult: boolean | Where,
  published: boolean
): boolean | Where {
  if (!req.user) {
    return anonymousBrandAccess(req, published);
  }
  const scope = anonymousBrandAccess(req, false);
  if (scope === false || accessResult === false) {
    return accessResult;
  }
  return { and: [...(accessResult === true ? [] : [accessResult]), scope] };
}
