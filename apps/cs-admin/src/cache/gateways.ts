import { z } from "zod";

const id = z.string().regex(/^[\w-]+$/u);
const item = z.object({ uid: id });
const environment = item.extend({ name: z.string() });
const origin = z
  .string()
  .trim()
  .refine((value) => {
    const url = URL.parse(value);
    return (
      url?.protocol === "https:" &&
      (url.origin === value || `${url.origin}/` === value)
    );
  })
  .transform((value) => new URL(value).origin);
const route = z.object({
  branch: id,
  enabled: z.boolean(),
  environment: id,
  key: id,
  origin,
});
export type Gateway = z.input<typeof route>;
const endpoint = "/api/cms/invalidate";
const marker = "x-cms-gateway";
const hook = item.extend({ name: z.string() }).passthrough();
const owned = hook.extend({
  branches: z.tuple([id]),
  channels: z.array(z.string()),
  concise_payload: z.literal(false),
  destinations: z.tuple([
    z.object({
      authentication_type: z.literal("None"),
      custom_header: z.tuple([
        z.object({ header_name: z.literal(marker), value: z.string() }),
      ]),
      signing_method: z.literal("default"),
      target_url: z.string().endsWith(endpoint),
    }),
  ]),
  disabled: z.boolean(),
  retry_policy: z.literal("automatic"),
});
type Saved = Gateway & { uid: string };
export interface Stack {
  branches: string[];
  environments: z.infer<typeof environment>[];
  saved: Saved[];
  skipped: number;
}
export type Request = (path: string, init: RequestInit) => Promise<Response>;

function channels(uid: string) {
  return ["content_types.entries", "assets"].flatMap((kind) =>
    ["publish", "unpublish"].map(
      (event) => `${kind}.environments.${uid}.${event}.success`
    )
  );
}

function decode(raw: z.infer<typeof hook>, prefix: string): Saved | undefined {
  const parsed = owned.safeParse(raw);
  if (!parsed.success) {
    return;
  }
  const h = parsed.data;
  const [destination] = h.destinations;
  const env = h.channels[0]?.split(".").at(-3);
  if (
    !env ||
    destination.custom_header[0].value !== h.name ||
    h.channels.length !== 4 ||
    !channels(env).every((channel) => h.channels.includes(channel))
  ) {
    return;
  }
  const result = route.safeParse({
    branch: h.branches[0],
    enabled: !h.disabled,
    environment: env,
    key: h.name.slice(prefix.length),
    origin: destination.target_url.slice(0, -endpoint.length),
  });
  if (result.success) {
    return { ...result.data, uid: h.uid };
  }
}

async function list<T>(
  request: Request,
  path: string,
  key: string,
  schema: z.ZodType<T>
): Promise<T[]> {
  const items: T[] = [];
  const page = z
    .object({ count: z.number().int().nonnegative().optional() })
    .passthrough();
  const seen = new Set<string>();
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- The next offset depends on the actual page size.
    const res = await request(
      `${path}?include_count=true&limit=100&skip=${items.length}`,
      { method: "GET" }
    );
    // oxlint-disable-next-line no-await-in-loop -- Read this page before computing the next offset.
    const data = page.parse(await res.json());
    const rows = z.array(schema).parse(data[key]);
    for (const row of rows) {
      const { uid } = item.parse(row);
      if (seen.has(uid)) {
        throw new Error(
          "The stack changed during loading. Reload destinations."
        );
      }
      seen.add(uid);
      items.push(row);
    }
    if (
      data.count === undefined ? rows.length < 100 : items.length === data.count
    ) {
      return items;
    }
    if (!rows.length || items.length > (data.count ?? Infinity)) {
      throw new Error("Incomplete stack response. Reload destinations.");
    }
  }
}

function compare(a: Gateway, b: Gateway) {
  return (
    a.branch === b.branch &&
    a.environment === b.environment &&
    a.origin === b.origin &&
    a.enabled === b.enabled
  );
}

export function plan(stack: Stack, rows: Gateway[]) {
  const changes = [];
  const seen = new Set<string>();
  const keys = new Set<string>();
  for (const row of rows) {
    const result = route.safeParse(row);
    if (!result.success) {
      throw new Error(
        "Choose a branch, an environment and an HTTPS origin without a path."
      );
    }
    const next = result.data;
    const existing = stack.saved.find((s) => s.key === next.key);
    const pair = JSON.stringify([next.branch, next.environment, next.origin]);
    if (seen.has(pair) || keys.has(next.key)) {
      throw new Error(
        "Each destination must be unique within a branch and environment."
      );
    }
    seen.add(pair);
    keys.add(next.key);
    if (existing && compare(existing, next)) {
      continue;
    }
    if (
      !stack.branches.includes(next.branch) ||
      !stack.environments.some((e) => e.uid === next.environment)
    ) {
      throw new Error("Select an available branch and publishing environment.");
    }
    changes.push({
      method: existing ? ("PUT" as const) : ("POST" as const),
      row: next,
      uid: existing?.uid,
    });
  }
  for (const saved of stack.saved) {
    if (!keys.has(saved.key)) {
      changes.push({ method: "DELETE" as const, row: saved, uid: saved.uid });
    }
  }
  return changes;
}

export function stackClient(installation: string, api: Request) {
  const prefix = `cms.${id.parse(installation)}.`;
  const request: Request = async (path, init) => {
    const res = await api(`/v3${path}`, {
      ...init,
      headers: { "Content-Type": "application/json" },
    });
    if (!res.ok) {
      throw new Error(
        `${init.method} ${path.split("?")[0]} failed (${res.status}).${[401, 403].includes(res.status) ? " Check App Permissions and stack access." : ""}`
      );
    }
    return res;
  };
  async function load() {
    const [branches, environments, hooks] = await Promise.all([
      list(request, "/stacks/branches", "branches", item),
      list(request, "/environments", "environments", environment),
      list(request, "/webhooks", "webhooks", hook),
    ]);
    const scoped = hooks.filter((h) => h.name.startsWith(prefix));
    const saved = scoped.flatMap((h) => {
      const record = decode(h, prefix);
      return record &&
        scoped.filter((other) => other.name === h.name).length === 1
        ? [record]
        : [];
    });
    saved.sort((a, b) => a.uid.localeCompare(b.uid));
    return {
      branches: branches.map((b) => b.uid),
      environments,
      saved,
      skipped: scoped.length - saved.length,
    };
  }
  async function apply(snapshot: Stack, rows: Gateway[]) {
    const current = await load();
    if (
      JSON.stringify(current.saved) !== JSON.stringify(snapshot.saved) ||
      current.skipped !== snapshot.skipped
    ) {
      throw new Error(
        "Stack webhooks changed since this screen loaded. Reload and review the changes."
      );
    }
    for (const { method, row, uid } of plan(current, rows)) {
      const name = prefix + row.key;
      const webhook = {
        branches: [row.branch],
        channels: channels(row.environment),
        concise_payload: false,
        destinations: [
          {
            authentication_type: "None",
            custom_header: [{ header_name: marker, value: name }],
            signing_method: "default",
            target_url: row.origin + endpoint,
          },
        ],
        disabled: !row.enabled,
        name,
        retry_policy: "automatic",
      };
      // oxlint-disable-next-line no-await-in-loop -- Stop at the first failed write and remove old routes last.
      await request(uid ? `/webhooks/${uid}` : "/webhooks", {
        body: method === "DELETE" ? undefined : JSON.stringify({ webhook }),
        method,
      });
    }
    const updated = await load();
    if (plan(updated, rows).length) {
      throw new Error(
        "The stack has not confirmed all changes. Reload and check the saved destinations."
      );
    }
    return updated;
  }
  return { apply, load };
}
