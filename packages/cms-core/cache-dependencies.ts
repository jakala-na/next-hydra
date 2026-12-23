import { createHash } from "node:crypto";

export function lookupTag(provider: string, path: string) {
  const key = createHash("sha256")
    .update(`/${path.replace(/^\/+/u, "")}`)
    .digest("hex");
  return `${provider}:lookup:${key}`;
}

export type ContentKind = "entry" | "asset";
export type ContentDependency =
  | { kind: ContentKind; id: string }
  | { kind: "unresolved"; target?: ContentKind };

const maxTags = 128;
const validId = /^[\w.-]+$/u;

function tag(source: string, dependency: ContentDependency) {
  if (dependency.kind === "unresolved") {
    return dependency.target
      ? `${source}:unresolved:${dependency.target}`
      : `${source}:unresolved`;
  }
  const value = `${source}:${dependency.kind}:${dependency.id}`;
  return validId.test(dependency.id) && value.length <= 255 ? value : undefined;
}

/** Entity invalidations also reach reads whose missing target had no usable ID.
 * Add query-specific membership and route invalidations separately. */
export function referenceChangeTags(
  source: string,
  kind: ContentKind,
  id: string
) {
  const exact = tag(source, { id, kind });
  return exact
    ? [exact, `${source}:unresolved:${kind}`, `${source}:unresolved`]
    : [source];
}

/** Walk every projection, including repeated appearances with different fields.
 * Returning undefined means this read must not persist with partial coverage. */
export function collectContentTags(
  source: string,
  selectors: readonly string[],
  data: unknown,
  inspect: (node: unknown, add: (dependency: ContentDependency) => void) => void
) {
  const tags = new Set([source, ...selectors]);
  let complete = true;
  function add(dependency: ContentDependency) {
    const value = tag(source, dependency);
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
