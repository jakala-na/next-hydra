import type { Selection } from "./model.ts";

interface SelectionIndex {
  readonly namespace: string;
  readonly metadataFor: (
    reference: string
  ) => { readonly id: string } | undefined;
  readonly references: ReadonlyMap<string, string>;
}

// Only selection roots have an implicit namespace and slot. A registry
// dependency named "drupal" must still address the Drupal application.
const qualifiedName =
  /^(?<namespace>[a-z][a-z0-9_-]*):(?<name>[a-z0-9_-]+(?:\/[a-z0-9_-]+)*)$/u;

export function qualifiedSelection(slot: string, input: string) {
  const parts = qualifiedName.exec(input)?.groups;
  if (parts) {
    return {
      id: `${parts.namespace}/${slot}/${parts.name}`,
      namespace: parts.namespace,
    };
  }
}

export function selectionReference(
  index: SelectionIndex,
  slot: string,
  input: string
) {
  const qualified = qualifiedSelection(slot, input);
  if (qualified) {
    return qualified.id;
  }
  if (index.metadataFor(input)?.id === input) {
    return input;
  }
  const id = `${index.namespace}/${slot}/${input}`;
  if (index.references.has(id)) {
    return id;
  }
  // Preserve raw registry addresses and artifact names.
  return input;
}

export function resolveSelection(
  index: SelectionIndex,
  request: Selection
): Selection {
  return {
    ...request,
    addOns: request.addOns.map((value) =>
      selectionReference(index, "add-on", value)
    ),
    providers: Object.fromEntries(
      Object.entries(request.providers).map(([slot, value]) => [
        slot,
        selectionReference(index, slot, value),
      ])
    ),
  };
}

export function selectionName(index: SelectionIndex, slot: string, id: string) {
  const [owner, category, ...path] = id.split("/");
  if (!owner || category !== slot || !path.length) {
    return id;
  }
  const name = path.join("/");
  // A nested public name may itself be another item's canonical ID.
  if (owner === index.namespace && index.metadataFor(name)?.id !== name) {
    return name;
  }
  const qualified = `${owner}:${name}`;
  return qualifiedName.test(qualified) ? qualified : id;
}
