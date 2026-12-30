"use client";

import { RefreshRouteOnSave } from "@payloadcms/live-preview-react";
import { useRouter } from "next/navigation";

export function LivePreview({ serverURL }: { serverURL: string }) {
  const router = useRouter();
  return (
    <RefreshRouteOnSave
      serverURL={serverURL}
      apiRoute="/api/cms"
      refresh={() => {
        router.refresh();
      }}
    />
  );
}
