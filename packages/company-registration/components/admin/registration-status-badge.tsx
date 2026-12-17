import { Badge } from "@repo/design-system/components/ui/badge";

import { registrationStatusLabels } from "./registration-lifecycle";
import type { RegistrationDetailStatus } from "./registration-view-models";

const statusVariantMap = {
  approval_processing: "secondary",
  approved: "default",
  awaiting_approval: "secondary",
  rejected: "destructive",
} as const satisfies Record<RegistrationDetailStatus, string>;

export function RegistrationStatusBadge({
  status,
}: {
  status: RegistrationDetailStatus;
}) {
  return (
    <Badge variant={statusVariantMap[status]}>
      {registrationStatusLabels[status]}
    </Badge>
  );
}
