import { z } from "zod/v4";

import { canvasPreviewKeys } from "../canvas-keys";

export const scanComponents = async () => {
  const { buildComponentMetadataPayload } =
    await import("@drupal-canvas/headless/components-endpoint");

  return await buildComponentMetadataPayload({
    projectRoot: canvasPreviewKeys().CANVAS_PROJECT_ROOT ?? process.cwd(),
  });
};

const previewManifest = z.object({
  components: z.array(
    z.object({
      machineName: z.string(),
      props: z.record(z.string(), z.json()),
      required: z.array(z.string()),
    })
  ),
});

// withCanvas inlines the production manifest. Development only generates
// the component registry and must pick up edits to component.yml on demand.
export async function getPreviewComponents() {
  const env = canvasPreviewKeys();
  const manifest = previewManifest.parse(
    env.NODE_ENV === "development"
      ? await scanComponents()
      : JSON.parse(env.CANVAS_COMPONENT_MANIFEST_JSON ?? "{}")
  );
  return new Map(
    manifest.components.map((component) => [component.machineName, component])
  );
}
