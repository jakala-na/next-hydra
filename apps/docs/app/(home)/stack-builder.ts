import type { Selection } from "../../../../packages/create-next-hydra/src/model.ts";

export const layers = ["cms", "search", "auth", "commerce"] as const;
export const projects = {
  b2b: "B2B store",
  b2c: "B2C store",
  site: "Content site",
};
export type Project = keyof typeof projects;
export type Slot = (typeof layers)[number];
type Picker = Record<Slot, { options: readonly string[] }>;
type Stack<P extends Picker = Picker> = {
  [K in Slot]: P[K]["options"][number] | "none";
};

interface Configuration<P extends Picker = Picker> {
  stack: Stack<P>;
  project: Project;
  addOns: string[];
  dryRun: boolean;
  showCommand: boolean;
  showAddOns: boolean;
}

function provider<T extends string>(
  choices: readonly T[],
  value: string | null,
  fallback: T
): T {
  return choices.find((item) => item === value) ?? fallback;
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

interface BuilderOptions<P extends Picker> {
  slots: P;
  defaults: Record<Project, Stack<P>>;
  cards: readonly { id: string; label: string; hint: string }[];
  items: readonly {
    name: string;
    targets: readonly string[];
    dependencyOnly: boolean;
  }[];
  normalizeAddOn?: (id: string) => string;
  resolve: (
    request: Pick<Selection, "providers" | "addOns"> & { project: Project }
  ) => { items: string[]; selection: Required<Selection> } | undefined;
}

export function createStackBuilder<const P extends Picker>({
  slots,
  defaults,
  cards,
  items,
  resolve,
  normalizeAddOn = (id) => id,
}: BuilderOptions<P>) {
  const targets = new Map(items.map((item) => [item.name, item.targets]));
  const dependencyOnly = new Set(
    items.filter((item) => item.dependencyOnly).map((item) => item.name)
  );

  function alreadyIncluded(
    current: string[],
    candidate: string[],
    name: string
  ) {
    return candidate.every(
      (item) =>
        current.includes(item) || (item === name && dependencyOnly.has(name))
    );
  }

  function plan(stack: Stack<P>, project: Project, addOns: string[]) {
    return resolve({
      addOns,
      providers: Object.fromEntries(
        layers
          .filter((key) => stack[key] !== "none")
          .map((key) => [key, stack[key]])
      ),
      project,
    });
  }

  function supportsSearch(
    stack: Stack<P>,
    project: Project,
    search: Stack<P>["search"]
  ) {
    return (
      search === "none" || Boolean(plan({ ...stack, search }, project, []))
    );
  }

  function resolveStack({ stack, project, addOns }: Configuration<P>) {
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
          (path) =>
            path.startsWith(`${root}/`) && path.endsWith("/package.json")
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

  function addOnChoices({ stack, project, addOns }: Configuration<P>) {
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
  function configure(input: Configuration<P>): Configuration<P> {
    const stack = { ...input.stack };
    if (input.project === "site") {
      stack.commerce = "none";
    } else {
      if (stack.commerce === "none") {
        stack.commerce = defaults[input.project].commerce;
      }
      if (stack.auth === "none") {
        stack.auth = defaults[input.project].auth;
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

  function readConfiguration(params: Pick<URLSearchParams, "get" | "getAll">) {
    const requested = params.get("project");
    const project =
      requested === "b2b" || requested === "b2c" ? requested : "site";
    const fallback = defaults[project];
    return configure({
      addOns: params.getAll("add-on").map(normalizeAddOn),
      dryRun: params.get("dry-run") === "1",
      project,
      showAddOns: params.get("edit") === "addons",
      showCommand: params.get("view") === "command",
      stack: {
        auth: provider(slots.auth.options, params.get("auth"), fallback.auth),
        cms: provider(slots.cms.options, params.get("cms"), fallback.cms),
        commerce: provider(
          slots.commerce.options,
          params.get("commerce"),
          fallback.commerce
        ),
        search: provider(
          slots.search.options,
          params.get("search"),
          fallback.search
        ),
      },
    });
  }

  function createCommand(config: Configuration<P>) {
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

  return {
    addOnChoices,
    configure,
    createCommand,
    readConfiguration,
    resolveStack,
    supportsSearch,
  };
}
