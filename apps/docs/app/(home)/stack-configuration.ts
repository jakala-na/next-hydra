import { createSelectionResolver } from "../../../../packages/create-next-hydra/src/selection.ts";
import catalog from "../../.generated/stack.json" with { type: "json" };

const resolve = createSelectionResolver({
  homepage: catalog.homepage,
  items: catalog.items.map(({ name, nextHydra, registryDependencies }) => ({
    meta: { nextHydra },
    name,
    registryDependencies,
    type: "registry:item",
  })),
  name: catalog.name,
});
const targets = new Map(catalog.items.map((item) => [item.name, item.targets]));

export const slots = {
  auth: { label: "Auth", options: ["clerk", "workos", "none"] },
  cms: { label: "CMS", options: ["drupal", "contentstack", "contentful"] },
  commerce: {
    label: "Commerce",
    options: ["shopify", "commercetools", "none"],
  },
  search: { label: "Search", options: ["algolia", "none"] },
} as const;
export const layers = ["cms", "search", "auth", "commerce"] as const;
export const projects = {
  b2b: "B2B store",
  b2c: "B2C store",
  site: "Content site",
};
export type Project = keyof typeof projects;
export type Slot = keyof typeof slots;
export type Stack = { [K in Slot]: (typeof slots)[K]["options"][number] };

export interface Configuration {
  stack: Stack;
  project: Project;
  addOns: string[];
  dryRun: boolean;
  showCommand: boolean;
  showAddOns: boolean;
}

// Marketing labels and the order in which we offer the choices.
const cards = [
  {
    hint: "Save products for later.",
    id: "commerce-shopping-lists",
    label: "Shopping lists",
  },
  {
    hint: "Import sample products and customers.",
    id: "commerce-data",
    label: "Demo catalog",
  },
  {
    hint: "Handle new orders and send emails.",
    id: "commerce-order-workflow",
    label: "Order workflows",
  },
  {
    hint: "Let support staff sign in as a customer.",
    id: "customer-impersonation",
    label: "Impersonation",
  },
  {
    hint: "Give staff a home for internal tools.",
    id: "admin-app",
    label: "Admin app",
  },
  {
    hint: "Record packed items and tracking numbers.",
    id: "commerce-fulfillment-admin",
    label: "Fulfillment in Admin",
  },
  {
    hint: "Give mobile apps access to products, carts and orders.",
    id: "commerce-storefront-api",
    label: "Storefront API",
  },
  {
    hint: "Read orders and record shipments over HTTP.",
    id: "commerce-fulfillment-api",
    label: "Fulfillment API",
  },
  {
    hint: "Relay events through commercetools Connect.",
    id: "commercetools-connect-proxy",
    label: "Connect events",
  },
  {
    hint: "Refresh cached pages when products change.",
    id: "commercetools-catalog-events",
    label: "Catalog updates",
  },
  {
    hint: "Develop components in isolation.",
    id: "storybook",
    label: "Storybook",
  },
  {
    hint: "Preview emails before sending.",
    id: "email-preview",
    label: "Email preview",
  },
];

function plan(stack: Stack, project: Project, addOns: string[]) {
  return resolve({
    addOns,
    providers: Object.fromEntries(
      layers
        .filter((key) => stack[key] !== "none")
        .map((key) => [key, stack[key]])
    ),
    recipes: {
      "administration.host": ["admin"],
      "commerce.purchasing": [project],
    },
  });
}

export function supportsSearch(
  stack: Stack,
  project: Project,
  search: Stack["search"]
) {
  return search === "none" || Boolean(plan({ ...stack, search }, project, []));
}

export function resolveStack({ stack, project, addOns }: Configuration) {
  const resolved = plan(stack, project, addOns);
  if (!resolved) {
    throw new Error("Invalid stack selection");
  }
  const files = new Set(
    resolved.items.flatMap((name) => targets.get(name) ?? [])
  );
  const folders = (root: string) =>
    [...files]
      .filter(
        (path) => path.startsWith(`${root}/`) && path.endsWith("/package.json")
      )
      .map((path) => path.split("/")[1])
      .toSorted();
  const appRoutes = (app: string) => {
    const root = `apps/${app}/app/`;
    const paths = new Set<string>();
    for (const file of files) {
      if (!file.startsWith(root)) {
        continue;
      }
      const segments = file.slice(root.length).split("/").slice(0, -1);
      if (segments[0] === "[locale]") {
        segments.shift();
      }
      if (app === "api" && segments.at(-1) === "[[...rest]]") {
        segments.pop();
      }
      const visible = segments.filter((part) => !part.startsWith("("));
      paths.add(`/${visible.join("/")}`);
    }
    return [...paths].toSorted();
  };
  return {
    ...resolved,
    apps: folders("apps"),
    packages: folders("packages"),
    routes: {
      admin: appRoutes("admin"),
      api: appRoutes("api"),
      web: appRoutes("web"),
    },
  };
}

// An add-on that only groups recipes can already be present through another selection.
const dependencyOnly = new Set(
  catalog.items.filter((item) => item.dependencyOnly).map((item) => item.name)
);
function alreadyIncluded(current: string[], candidate: string[], name: string) {
  return candidate.every(
    (item) =>
      current.includes(item) || (item === name && dependencyOnly.has(name))
  );
}

export function addOnChoices({ stack, project, addOns }: Configuration) {
  const current = plan(stack, project, addOns);
  if (!current) {
    return [];
  }
  return cards.flatMap((card) => {
    if (addOns.includes(card.id)) {
      return [{ ...card, included: false }];
    }
    const candidate = plan(stack, project, [...addOns, card.id]);
    if (!candidate) {
      return [];
    }
    const included = alreadyIncluded(
      current.items,
      candidate.items,
      candidate.selection.addOns[addOns.length]
    );
    return [{ ...card, included }];
  });
}

// Only names from the picker can reach the shell command, even for pasted links.
export function configure(input: Configuration): Configuration {
  const stack = { ...input.stack };
  if (input.project === "site") {
    stack.commerce = "none";
  } else {
    if (stack.commerce === "none") {
      stack.commerce = input.project === "b2b" ? "commercetools" : "shopify";
    }
    if (stack.auth === "none") {
      stack.auth = input.project === "b2b" ? "workos" : "clerk";
    }
  }
  if (!supportsSearch(stack, input.project, stack.search)) {
    stack.search = "none";
  }
  let addOns: string[] = [];
  for (const { id } of cards) {
    if (!input.addOns.includes(id)) {
      continue;
    }
    const next = [...addOns, id];
    if (plan(stack, input.project, next)) {
      addOns = next;
    }
  }
  // Keep only flags that contribute something to this composition.
  let full = plan(stack, input.project, addOns);
  for (const id of addOns) {
    const name = full?.selection.addOns[addOns.indexOf(id)];
    if (!name || !full || !dependencyOnly.has(name)) {
      continue;
    }
    const other = addOns.filter((item) => item !== id);
    const reduced = plan(stack, input.project, other);
    if (reduced && alreadyIncluded(reduced.items, full.items, name)) {
      addOns = other;
      full = reduced;
    }
  }
  return { ...input, addOns, stack };
}

function provider<T extends string>(
  choices: readonly T[],
  value: string | null,
  fallback: T
): T {
  return choices.find((item) => item === value) ?? fallback;
}

export function readConfiguration(
  params: Pick<URLSearchParams, "get" | "getAll">
) {
  const project = params.get("project");
  return configure({
    addOns: params
      .getAll("add-on")
      .map((id) =>
        id === "commerce-api" || id === "commerce-commercetools-checkout-api"
          ? "commerce-storefront-api"
          : id.replace(/^commerce-commercetools-/u, "commercetools-")
      ),
    dryRun: params.get("dry-run") === "1",
    project: project === "b2b" || project === "b2c" ? project : "site",
    showAddOns: params.get("edit") === "addons",
    showCommand: params.get("view") === "command",
    stack: {
      auth: provider(
        slots.auth.options,
        params.get("auth"),
        project === "b2b" ? "workos" : "clerk"
      ),
      cms: provider(slots.cms.options, params.get("cms"), "drupal"),
      commerce: provider(
        slots.commerce.options,
        params.get("commerce"),
        "none"
      ),
      search: provider(slots.search.options, params.get("search"), "algolia"),
    },
  });
}

export function stackUrl(config: Configuration, href: string, share = false) {
  const url = new URL(href);
  if (share) {
    url.search = "";
  }
  const params = url.searchParams;
  params.set("project", config.project);
  for (const slot of layers) {
    params.set(slot, config.stack[slot]);
  }
  params.delete("add-on");
  for (const id of config.addOns) {
    params.append("add-on", id);
  }
  for (const key of ["dry-run", "edit", "view"]) {
    params.delete(key);
  }
  if (config.dryRun) {
    params.set("dry-run", "1");
  }
  if (config.showAddOns && !share) {
    params.set("edit", "addons");
  }
  if (config.showCommand) {
    params.set("view", "command");
  }
  url.hash = "compose";
  return url.href;
}

export function createCommand(config: Configuration) {
  const { stack, dryRun } = config;
  const { selection } = resolveStack(config);
  const args = layers.map((slot) =>
    stack[slot] === "none" ? `--without ${slot}` : `--${slot} ${stack[slot]}`
  );
  for (const [group, values] of Object.entries(selection.recipes)) {
    for (const value of values) {
      args.push(`--recipe ${group}=${value}`);
    }
  }
  for (const name of selection.addOns) {
    args.push(`--add-on ${name}`);
  }
  return [
    "pnpm create next-hydra@latest my-app",
    ...args,
    dryRun ? "--yes --dry-run" : "--yes",
  ].join(" \\\n  ");
}
