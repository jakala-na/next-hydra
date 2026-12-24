import { Gutter, SetStepNav } from "@payloadcms/ui";
import { DefaultTemplate } from "@payloadcms/ui/rsc";
import type { AdminViewServerProps } from "payload";

import { IndexManager } from "./admin";

export function SearchView({ initPageResult, ...props }: AdminViewServerProps) {
  const { req, visibleEntities, permissions, locale } = initPageResult;
  if (req.user?.role !== "admin") {
    return props.server.notFound();
  }
  return (
    <DefaultTemplate
      {...props}
      req={req}
      permissions={permissions}
      locale={locale}
      visibleEntities={{ ...visibleEntities }}
    >
      <SetStepNav nav={[{ label: "Search indexing" }]} />
      <Gutter>
        <IndexManager />
      </Gutter>
    </DefaultTemplate>
  );
}
