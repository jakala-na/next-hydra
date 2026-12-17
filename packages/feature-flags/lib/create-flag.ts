import { analytics } from "@repo/analytics/posthog/server";
import { withAuth } from "@repo/auth/server";
import { flag } from "flags/next";

export const createFlag = (key: string) =>
  flag({
    async decide() {
      const user = await withAuth();

      if (!user.user) {
        return false;
      }

      const isEnabled = await analytics?.isFeatureEnabled(key, user.user.id);

      return isEnabled ?? false;
    },
    defaultValue: false,
    key,
  });
