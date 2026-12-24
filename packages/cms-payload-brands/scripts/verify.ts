/* oxlint-disable no-await-in-loop -- Keep fixture writes and cleanup ordered. */
/* oxlint-disable no-console -- This verification command reports named checks without credentials. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";

import { z } from "zod";

import { relationshipId } from "../routing";

const environment = z
  .object({
    CMS_REVALIDATION_SECRET: z.string().min(1),
    PAYLOAD_ADMIN_EMAIL: z.string().email(),
    PAYLOAD_ADMIN_PASSWORD: z.string().min(1),
    PAYLOAD_PUBLIC_URL: z.string().url(),
  })
  .parse(process.env);
const { origin } = new URL(environment.PAYLOAD_PUBLIC_URL);
assert.equal(
  new URL(origin).hostname,
  "localhost",
  "Run this destructive fixture check only against the local demonstration"
);
const id = z.number().int().positive();
const page = z.object({
  id,
  kind: z.string(),
  slug: z.string(),
  tenant: relationshipId,
  title: z.string(),
});
const image = z.object({ filename: z.string(), id, tenant: relationshipId });
const brand = z.object({ id, slug: z.string() });
const fixtures: { collection: string; id: number }[] = [];
const marker = randomUUID();
const checks: string[] = [];
let admin = "";

type VerificationWrite = {
  _status?: "draft" | "published";
  body?: {
    root: {
      children: {
        relationTo: string;
        type: string;
        value: number;
        version: number;
      }[];
      type: string;
      version: number;
    };
  };
  blocks?: { articles: number[]; blockType: string; title: string }[];
  brand?: number;
  email?: string;
  host?: string;
  image?: number;
  kind?: "article";
  password?: string;
  role?: "editor";
  slug?: string;
  tenant?: number;
  tenants?: { tenant: number }[];
  title?: string;
};
async function request(
  path: string,
  options: Omit<RequestInit, "headers"> & {
    headers?: Record<string, string>;
  } = {}
) {
  return await fetch(`${origin}${path}`, {
    ...options,
    headers: { Origin: origin, ...options.headers },
    redirect: "manual",
  });
}
async function write(
  collection: string,
  data: VerificationWrite,
  token: string,
  documentId?: number,
  query = ""
) {
  return await request(
    `/api/cms/${collection}${documentId === undefined ? "" : `/${documentId}`}${query}`,
    {
      body: JSON.stringify(data),
      headers: {
        Authorization: `JWT ${token}`,
        "Content-Type": "application/json",
      },
      method: documentId === undefined ? "POST" : "PATCH",
    }
  );
}
async function fixture(collection: string, data: VerificationWrite) {
  const result = await write(collection, data, admin);
  assert.equal(result.status, 201, `create ${collection} fixture`);
  const document = z
    .object({ doc: z.object({ id }) })
    .parse(await result.json()).doc;
  fixtures.push({ collection, id: document.id });
  return document;
}
async function login(email: string, password: string) {
  const result = await request("/api/cms/users/login", {
    body: JSON.stringify({ email, password }),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  assert.equal(result.status, 200, "editor login");
  const cookie = result.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  return {
    cookie,
    token: z.object({ token: z.string() }).parse(await result.json()).token,
  };
}
async function check(name: string, operation: () => Promise<void>) {
  await operation();
  checks.push(name);
  console.log(`PASS ${name}`);
}
async function publicPage(
  path: string,
  own: string,
  other: string,
  headers: Record<string, string> = {}
) {
  const result = await request(path, { headers });
  assert.equal(result.status, 200, path);
  const html = await result.text();
  assert.ok(html.includes(own), `${path}: missing ${own}`);
  assert.ok(!html.includes(other), `${path}: leaked ${other}`);
  return html;
}
async function hosted(host: string) {
  // oxlint-disable-next-line promise/avoid-new -- Bridge Node's callback HTTP API so the probe can set an exact Host header.
  return await new Promise<{ status: number | undefined; body: string }>(
    (resolve, reject) => {
      const outgoing = httpRequest(
        origin,
        { headers: { Host: `${host}:${new URL(origin).port}` } },
        (response) => {
          let body = "";
          response.setEncoding("utf-8");
          response.on("data", (chunk) => {
            body += chunk;
          });
          response.on("end", () => {
            resolve({ body, status: response.statusCode });
          });
        }
      );
      outgoing.on("error", reject);
      outgoing.end();
    }
  );
}
async function status(response: Promise<Response>) {
  const result = await response;
  return result.status;
}

async function rejected(response: Promise<Response>) {
  assert.ok(
    [400, 401, 403, 404, 422].includes(await status(response)),
    "operation must reject access or invalid data"
  );
}

try {
  const administrator = await login(
    environment.PAYLOAD_ADMIN_EMAIL,
    environment.PAYLOAD_ADMIN_PASSWORD
  );
  admin = administrator.token;
  const administratorHeaders = { Authorization: `JWT ${admin}` };
  const brandResult = await request("/api/cms/brands?depth=0", {
    headers: administratorHeaders,
  });
  const brands = z
    .object({ docs: z.array(brand) })
    .parse(await brandResult.json()).docs;
  const atlas = brands.find((entry) => entry.slug === "atlas");
  const boreal = brands.find((entry) => entry.slug === "boreal");
  assert.ok(atlas && boreal, "Seed the local two-brand demonstration first");
  const pageResult = await request("/api/cms/pages?depth=0&limit=100", {
    headers: administratorHeaders,
  });
  const pages = z
    .object({ docs: z.array(page) })
    .parse(await pageResult.json()).docs;
  const otherArticle = pages.find(
    (entry) => entry.tenant === boreal.id && entry.kind === "article"
  );
  const mediaResult = await request("/api/cms/media?depth=0", {
    headers: administratorHeaders,
  });
  const media = z
    .object({ docs: z.array(image) })
    .parse(await mediaResult.json()).docs;
  const ownMedia = media.find((entry) => entry.tenant === atlas.id);
  const otherMedia = media.find((entry) => entry.tenant === boreal.id);
  assert.ok(otherArticle && ownMedia && otherMedia);
  const password = randomUUID();
  const email = `${marker}@example.test`;
  await fixture("users", {
    email,
    password,
    role: "editor",
    tenants: [{ tenant: atlas.id }],
  });
  const editor = await login(email, password);
  const draft = await fixture("pages", {
    _status: "draft",
    slug: `checks/${marker}`,
    tenant: atlas.id,
    title: "Atlas private verification draft",
  });

  await check(
    "directory, locale and repeated warm cache isolation",
    async () => {
      for (let index = 0; index < 3; index += 1) {
        await publicPage("/atlas", "Atlas field notes", "Boreal");
        await publicPage("/boreal", "Boreal service journal", "Atlas");
      }
      const html = await publicPage(
        "/atlas/resources",
        "Atlas maintenance guide",
        "Boreal"
      );
      assert.ok(html.includes("/atlas/guides/maintenance"));
      await publicPage(
        "/fr-FR/atlas/resources",
        "Atlas maintenance guide",
        "Boreal"
      );
    }
  );
  await check("subdomain, custom domain and unknown host", async () => {
    const a = await hosted("atlas.localhost");
    const b = await hosted("boreal.example.test");
    assert.equal(a.status, 200);
    assert.ok(
      a.body.includes("Atlas field notes") && !a.body.includes("Boreal")
    );
    assert.equal(b.status, 200);
    assert.ok(
      b.body.includes("Boreal service journal") && !b.body.includes("Atlas")
    );
    const unknown = await hosted("unknown.example.test");
    assert.equal(unknown.status, 404);
  });
  await check(
    "forged scope and forwarded host cannot select a brand",
    async () => {
      await publicPage("/atlas", "Atlas field notes", "Boreal", {
        "x-cms-brand-id": String(boreal.id),
        "x-forwarded-host": "boreal.example.test",
      });
      const api = await request("/atlas/api/cms/pages?depth=0", {
        headers: { "x-cms-brand-id": String(boreal.id) },
      });
      assert.equal(api.status, 200);
      const graphql = await request("/atlas/api/cms/graphql", {
        body: JSON.stringify({
          query:
            "{ Pages { docs { title } totalDocs } Brands { docs { slug } } }",
        }),
        headers: {
          "Content-Type": "application/json",
          "x-cms-brand-id": String(boreal.id),
        },
        method: "POST",
      });
      const graph = z
        .object({
          data: z.object({
            Pages: z.object({
              docs: z.array(z.object({ title: z.string() })),
              totalDocs: z.number(),
            }),
            Brands: z.object({ docs: z.array(z.object({ slug: z.string() })) }),
          }),
        })
        .parse(await graphql.json()).data;
      assert.ok(graph.Pages.docs.every((doc) => doc.title.startsWith("Atlas")));
      assert.equal(graph.Pages.totalDocs, 3);
      assert.deepEqual(
        graph.Brands.docs.map((doc) => doc.slug),
        ["atlas"]
      );
      assert.ok(
        z
          .object({ docs: z.array(page) })
          .parse(await api.json())
          .docs.every((doc) => doc.tenant === atlas.id)
      );
      assert.equal(
        await status(
          request("/api/cms/pages", {
            headers: { "x-cms-brand-id": String(atlas.id) },
          })
        ),
        403
      );
      assert.equal(
        await status(
          request("/", {
            headers: { "x-forwarded-host": "atlas.localhost" },
          })
        ),
        404
      );
    }
  );
  await check(
    "editor membership, foreign reads and writes, autosave",
    async () => {
      const own = await request("/api/cms/pages?depth=0&draft=true", {
        headers: { Authorization: `JWT ${editor.token}` },
      });
      const foreignMount = await request("/boreal/api/cms/pages?depth=0", {
        headers: { Authorization: `JWT ${editor.token}` },
      });
      assert.equal(
        z.object({ totalDocs: z.number() }).parse(await foreignMount.json())
          .totalDocs,
        0
      );
      assert.ok(
        z
          .object({ docs: z.array(page) })
          .parse(await own.json())
          .docs.every((doc) => doc.tenant === atlas.id)
      );
      await rejected(
        request(`/api/cms/pages/${otherArticle.id}`, {
          headers: { Authorization: `JWT ${editor.token}` },
        })
      );
      await rejected(
        write(
          "pages",
          {
            slug: `checks/${marker}-foreign`,
            tenant: boreal.id,
            title: "Forbidden",
          },
          editor.token
        )
      );
      await rejected(
        write("pages", { title: "Forbidden" }, editor.token, otherArticle.id)
      );
      await rejected(
        write(
          "pages",
          { tenant: boreal.id },
          editor.token,
          draft.id,
          "?draft=true&autosave=true"
        )
      );
    }
  );
  await check("database uniqueness and foreign relationships", async () => {
    assert.equal(pages.filter((doc) => doc.slug === "home").length, 2);
    await rejected(
      write(
        "pages",
        { slug: "home", tenant: atlas.id, title: "Duplicate" },
        admin
      )
    );
    await rejected(
      write(
        "pages",
        {
          image: otherMedia.id,
          slug: `checks/${marker}-image`,
          tenant: atlas.id,
          title: "Foreign image",
        },
        admin
      )
    );
    await rejected(
      write(
        "pages",
        {
          blocks: [
            {
              blockType: "featuredArticles",
              title: "Forbidden",
              articles: [otherArticle.id],
            },
          ],
          slug: `checks/${marker}-feature`,
          tenant: atlas.id,
          title: "Foreign feature",
        },
        admin
      )
    );
    await rejected(
      write(
        "pages",
        {
          body: {
            root: {
              children: [
                {
                  type: "upload",
                  version: 3,
                  relationTo: "media",
                  value: otherMedia.id,
                },
              ],
              type: "root",
              version: 1,
            },
          },
          slug: `checks/${marker}-upload`,
          tenant: atlas.id,
          title: "Foreign upload",
        },
        admin
      )
    );
    await rejected(
      write(
        "brand-routes",
        { brand: boreal.id, host: "atlas.localhost" },
        admin
      )
    );
  });
  await check("public media stays in its brand", async () => {
    assert.equal(
      await status(request(`/atlas/api/cms/media/file/${ownMedia.filename}`)),
      200
    );
    await rejected(request(`/atlas/api/cms/media/file/${otherMedia.filename}`));
  });
  await check("authenticated draft preview and saved refresh", async () => {
    const publicDraft = await request(`/atlas/checks/${marker}`);
    const missing = await publicDraft.text();
    assert.ok(!missing.includes("Atlas private verification draft"));
    assert.equal(
      await status(request(`/_brand-preview/${atlas.id}/checks/${marker}`)),
      401
    );
    assert.equal(
      await status(
        request(`/api/draft?id=${otherArticle.id}`, {
          headers: { Cookie: editor.cookie },
        })
      ),
      404
    );
    const start = await request(`/api/draft?id=${draft.id}`, {
      headers: { Cookie: editor.cookie },
    });
    assert.equal(start.status, 307);
    const target = new URL(z.string().parse(start.headers.get("location")))
      .pathname;
    assert.ok(target.startsWith(`/_brand-preview/${atlas.id}/`));
    const bypass = start.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const cookie = `${editor.cookie}; ${bypass}`;
    await publicPage(target, "Atlas private verification draft", "Boreal", {
      Cookie: cookie,
    });
    assert.equal(
      await status(
        request(`/_brand-preview/${boreal.id}/guides/maintenance`, {
          headers: { Cookie: cookie },
        })
      ),
      401
    );
    assert.equal(
      await status(
        write(
          "pages",
          { title: "Atlas saved verification draft" },
          editor.token,
          draft.id,
          "?draft=true"
        )
      ),
      200
    );
    await publicPage(target, "Atlas saved verification draft", "Boreal", {
      Cookie: cookie,
    });
  });
  await check(
    "published cache invalidation preserves the other brand",
    async () => {
      assert.equal(
        await status(
          write(
            "pages",
            {
              _status: "published",
              kind: "article",
              title: "Atlas published verification article",
            },
            admin,
            draft.id
          )
        ),
        200
      );
      const invalidate = await request("/api/cms/revalidate", {
        headers: {
          Authorization: `Bearer ${environment.CMS_REVALIDATION_SECRET}`,
        },
      });
      assert.equal(invalidate.status, 200);
      await publicPage(
        "/atlas/resources",
        "Atlas published verification article",
        "Boreal"
      );
      await publicPage(
        "/boreal/resources",
        "Boreal maintenance guide",
        "Atlas"
      );
    }
  );
  console.log(
    `Verified ${checks.length} live isolation groups against the production application.`
  );
} finally {
  while (fixtures.length > 0) {
    const doc = fixtures.pop();
    assert.ok(doc);
    const removed = await request(`/api/cms/${doc.collection}/${doc.id}`, {
      headers: { Authorization: `JWT ${admin}` },
      method: "DELETE",
    });
    assert.equal(removed.status, 200, "remove verification fixture");
  }
}
