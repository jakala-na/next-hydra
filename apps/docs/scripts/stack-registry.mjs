import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { loadRegistry } from "shadcn/registry";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const registry = await loadRegistry({
  cwd: root,
  registryFile: "registry.json",
});

// Ship selection metadata and preview paths, never source files or setup instructions.
const items = registry.items.map((item) => {
  /** @type {{composition?: {templates?: {target: string}[]}, nextHydra?: {assets?: {target: string}[]}} | undefined} */
  const metadata = item.meta;
  const targets = [
    ...(item.files ?? []),
    ...(metadata?.composition?.templates ?? []),
    ...(metadata?.nextHydra?.assets ?? []),
  ].flatMap(({ target }) => {
    const path = target?.replace(/^~\//u, "");
    if (!path) {
      return [];
    }
    const folder = /^(?:apps|packages)\/[^/]+\/package\.json$/u.test(path);
    const page = /^apps\/(?:web|admin)\/app\/(?:.+\/)?page\.tsx$/u.test(path);
    const handler = /^apps\/api\/app\/(?:.+\/)?route\.ts$/u.test(path);
    return folder || page || handler ? [path] : [];
  });
  return {
    dependencyOnly:
      (item.files?.length ?? 0) === 0 &&
      !metadata?.composition &&
      Object.keys(metadata?.nextHydra ?? {}).every((key) =>
        ["id", "kind", "compatibility"].includes(key)
      ),
    name: item.name,
    nextHydra: metadata?.nextHydra,
    registryDependencies: item.registryDependencies,
    targets,
  };
});

const output = new URL("../.generated/", import.meta.url);
await mkdir(output, { recursive: true });
await writeFile(
  new URL("stack.json", output),
  JSON.stringify({ homepage: registry.homepage, items, name: registry.name })
);
