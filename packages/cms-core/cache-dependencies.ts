import { isRevalidatableTag } from "@repo/next-config/cache-tag";

export type ContentKind = "entry" | "asset";
export type ContentDependency =
  | { kind: ContentKind; id: string }
  | { kind: "unresolved"; target?: ContentKind };

const maxTags = 128;
const validId = /^[\w.-]+$/u;

function tag(dependency: ContentDependency) {
  if (dependency.kind === "unresolved") {
    return dependency.target ? `unresolved:${dependency.target}` : "unresolved";
  }
  const value = `${dependency.kind}:${dependency.id}`;
  return validId.test(dependency.id) && isRevalidatableTag(value)
    ? value
    : undefined;
}

/** Entity invalidations also reach reads whose missing target had no usable ID.
 * Add query-specific membership and route invalidations separately. */
export function referenceChangeTags(kind: ContentKind, id: string) {
  const exact = tag({ id, kind });
  return exact ? [exact, `unresolved:${kind}`, "unresolved"] : ["cms"];
}

/** Walk every projection, including repeated appearances with different fields.
 * Returning undefined means this read must not persist with partial coverage. */
export function collectContentTags(
  scope: string,
  data: unknown,
  inspect: (node: unknown, add: (dependency: ContentDependency) => void) => void
) {
  const tags = new Set(["cms", scope]);
  let complete = isRevalidatableTag(scope);
  function add(dependency: ContentDependency) {
    const value = tag(dependency);
    if (value) {
      tags.add(value);
    } else {
      complete = false;
    }
  }
  const seen = new WeakSet();
  const pending = [data];
  while (pending.length && tags.size <= maxTags) {
    if (!complete) {
      return;
    }
    const node = pending.pop();
    if (!(node instanceof Object) || seen.has(node)) {
      continue;
    }
    seen.add(node);
    if (!Array.isArray(node)) {
      inspect(node, add);
    }
    for (const child of Object.values(node)) {
      if (child instanceof Object) {
        pending.push(child);
      }
    }
  }
  return complete && tags.size <= maxTags ? [...tags] : undefined;
}
