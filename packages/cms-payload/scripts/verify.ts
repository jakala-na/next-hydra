/* oxlint-disable unicorn/no-await-expression-member -- This sequential integration check inspects complete HTTP responses at each step. */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import sharp from "sharp";
import { z } from "zod";

const origin = z.string().url().parse(process.env.PAYLOAD_PUBLIC_URL);
const credentials = {
  email: process.env.PAYLOAD_ADMIN_EMAIL,
  password: process.env.PAYLOAD_ADMIN_PASSWORD,
};
assert.ok(
  credentials.email && credentials.password,
  "Load the private editorial credentials before verification"
);
const cookie = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";", 1)[0])
    .join("; ");

async function request(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  if (!headers.has("origin")) {
    headers.set("origin", origin);
  }
  return await fetch(new URL(path, origin), {
    ...options,
    headers,
    redirect: "manual",
  });
}
async function json(path: string, options: RequestInit = {}) {
  const response = await request(path, options);
  assert.ok(
    response.ok,
    `${path}: HTTP ${response.status}: ${await response.clone().text()}`
  );
  return z
    .object({
      doc: z.object({
        id: z.number(),
        title: z.string().optional(),
        url: z.string().optional(),
      }),
    })
    .parse(await response.json());
}
async function missingRoute(path: string) {
  const response = await request(path);
  const html = await response.text();
  // A notFound() inside streamed PPR content returns HTTP 200 plus noindex.
  assert.ok(
    [200, 404].includes(response.status) && html.includes("noindex"),
    "The route renders Next.js not-found content"
  );
}

async function graphql(slug: string, draft = false) {
  const response = await request("/api/cms/graphql", {
    body: JSON.stringify({
      query:
        "query PublishedPages($slug: String!, $draft: Boolean!) { Pages(where: {slug: {equals: $slug}}, draft: $draft) { docs { id title slug } } }",
      variables: { draft, slug },
    }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
  assert.equal(response.status, 200);
  return z
    .object({
      data: z.object({
        Pages: z.object({ docs: z.array(z.object({ title: z.string() })) }),
      }),
    })
    .parse(await response.json()).data.Pages.docs;
}

const frenchStarter = await request(
  "/fr-FR/resources/choosing-the-right-excavator"
);
assert.equal(frenchStarter.status, 200);
const frenchHTML = await frenchStarter.text();
assert.ok(
  frenchHTML.includes("Choisir la bonne pelle pour le chantier") &&
    frenchHTML.includes("Adaptez le poids, la portée et les dimensions") &&
    frenchHTML.includes("Commencer par le travail à réaliser"),
  "Fresh default and demo seeds render the curated French title, summary and body"
);

const unauthorizedPreview = await request("/api/draft?id=1&locale=en-US");
assert.equal(unauthorizedPreview.status, 401);
const anonymousVersions = await request("/api/cms/pages/versions");
assert.ok(
  [401, 403].includes(anonymousVersions.status),
  "Version history is never public"
);
assert.equal(
  (
    await request("/api/cms/revalidate", {
      headers: { authorization: "Bearer invalid" },
    })
  ).status,
  401
);
assert.equal(
  (
    await request("/api/cms/revalidate", {
      headers: { authorization: `Bearer ${"é".repeat(32)}` },
    })
  ).status,
  401
);
const login = await request("/api/cms/users/login", {
  body: JSON.stringify(credentials),
  headers: { "content-type": "application/json" },
  method: "POST",
});
assert.equal(login.status, 200, "Editorial login succeeds");
const auth = cookie(login);
assert.ok(auth, "Payload issues its authentication cookie");
const editorHeaders = { "content-type": "application/json", cookie: auth };
assert.equal(
  (
    await request("/api/draft?id=1&locale=en-US", {
      headers: { cookie: auth, origin: "https://untrusted.example" },
    })
  ).status,
  401,
  "Payload rejects cross-origin editorial cookies"
);
const slug = `verification-${randomBytes(6).toString("hex")}`;
const publishedTitle = "Published verification content";
const draftTitle = "Private draft verification content";
const publishedAgain = "Published after cache invalidation";
const blocks = (title: string) => [{ blockType: "hero", links: [], title }];
let id: number | undefined;
let mediaId: number | undefined;
let currentSlug = slug;
try {
  const image = await sharp({
    create: { background: "#24755e", channels: 3, height: 800, width: 1200 },
  })
    .png()
    .toBuffer();
  const upload = new FormData();
  upload.set("_payload", JSON.stringify({ alt: "Verification image" }));
  upload.set(
    "file",
    new Blob([new Uint8Array(image)], { type: "image/png" }),
    `${slug}.png`
  );
  const uploaded = await json("/api/cms/media", {
    body: upload,
    headers: { cookie: auth },
    method: "POST",
  });
  mediaId = uploaded.doc.id;
  assert.ok(uploaded.doc.url);
  const metadata = z
    .object({
      original: z.object({ width: z.literal(1200), height: z.literal(800) }),
      variants: z.object({
        card: z.object({ width: z.literal(800), url: z.string() }),
      }),
    })
    .parse(await (await request(`/api/cms/media/${mediaId}`)).json());
  assert.equal(
    (await request(new URL(metadata.variants.card.url, origin).pathname))
      .status,
    200,
    "Payload v4 generates and serves the configured card variant"
  );
  const mediaURL = new URL(uploaded.doc.url, origin);
  assert.equal(
    (await request(mediaURL.pathname)).status,
    200,
    "Uploaded images can be served publicly"
  );
  const optimized = await request(
    `/_next/image?url=${encodeURIComponent(mediaURL.pathname)}&w=640&q=75`
  );
  assert.equal(
    optimized.status,
    200,
    "Next.js optimizes the locally uploaded image"
  );
  assert.ok(optimized.headers.get("content-type")?.startsWith("image/"));
  await missingRoute(`/${slug}`);
  const created = await json("/api/cms/pages", {
    body: JSON.stringify({
      _status: "published",
      blocks: [{ ...blocks(publishedTitle)[0], image: mediaId }],
      kind: "landing",
      seo: {
        description: "Verification description",
        title: "Verification SEO title",
      },
      slug,
      title: publishedTitle,
    }),
    headers: editorHeaders,
    method: "POST",
  });
  ({ id } = created.doc);
  assert.ok(id !== undefined);
  assert.ok(
    (await (await request(`/${slug}`)).text()).includes(publishedTitle),
    "Creation expires the cached missing route"
  );
  assert.equal((await graphql(slug))[0]?.title, publishedTitle);
  await json(`/api/cms/pages/${id}?draft=true`, {
    body: JSON.stringify({
      _status: "draft",
      blocks: blocks(draftTitle),
      title: draftTitle,
    }),
    headers: editorHeaders,
    method: "PATCH",
  });
  const publicResponse = await request(`/${slug}`);
  const publicHTML = await publicResponse.text();
  assert.ok(
    publicHTML.includes(publishedTitle) && !publicHTML.includes(draftTitle),
    "Public HTML retains the published version"
  );
  const publicAPI = await (
    await request(`/api/cms/pages?where[slug][equals]=${slug}&draft=true`)
  ).text();
  assert.ok(
    !publicAPI.includes(draftTitle),
    "Anonymous API callers cannot read drafts"
  );
  assert.equal(
    (await graphql(slug))[0]?.title,
    publishedTitle,
    "Ordinary anonymous GraphQL reads return published content"
  );
  assert.ok(
    (await graphql(slug, true)).every((doc) => doc.title !== draftTitle),
    "Anonymous GraphQL cannot read private versions with draft: true"
  );
  const preview = await request(`/api/draft?id=${id}&locale=en-US`, {
    headers: { cookie: auth },
  });
  assert.equal(preview.status, 307);
  assert.equal(
    new URL(z.string().parse(preview.headers.get("location"))).pathname,
    `/${slug}`
  );
  const previewCookies = cookie(preview);
  assert.ok(previewCookies.includes("NEXT_LOCALE=en-US"));
  const previewHTML = await (
    await request(`/${slug}`, {
      headers: { cookie: `${auth}; ${previewCookies}` },
    })
  ).text();
  assert.ok(
    previewHTML.includes(draftTitle),
    "An authenticated preview sees the draft outside the shared cache"
  );
  const negotiatedPreview = await request(`/${slug}`, {
    headers: {
      "accept-language": "en-GB,en;q=0.9",
      cookie: `${auth}; ${previewCookies}`,
    },
  });
  assert.equal(
    negotiatedPreview.status,
    200,
    "The selected editorial locale wins over browser language"
  );
  const noAuthHTML = await (
    await request(`/${slug}`, { headers: { cookie: previewCookies } })
  ).text();
  assert.ok(
    !noAuthHTML.includes(draftTitle),
    "A draft cookie without an editorial session grants no access"
  );
  const localized = await json(`/api/cms/pages/${id}?locale=fr-FR&draft=true`, {
    body: JSON.stringify({
      _status: "draft",
      blocks: blocks("Brouillon français"),
      title: "Brouillon français",
    }),
    headers: editorHeaders,
    method: "PATCH",
  });
  assert.equal(localized.doc.title, "Brouillon français");
  const localizedPreview = await request(`/api/draft?id=${id}&locale=fr-FR`, {
    headers: { cookie: auth },
  });
  const localizedHTML = await (
    await request(`/fr-FR/${slug}`, {
      headers: { cookie: `${auth}; ${cookie(localizedPreview)}` },
    })
  ).text();
  assert.ok(
    localizedHTML.includes("Brouillon français"),
    "Preview respects the regional locale"
  );
  await json(`/api/cms/pages/${id}?locale=en-US`, {
    body: JSON.stringify({
      _status: "published",
      blocks: blocks(publishedAgain),
      title: publishedAgain,
    }),
    headers: editorHeaders,
    method: "PATCH",
  });
  const republished = await (await request(`/${slug}`)).text();
  assert.ok(
    republished.includes(publishedAgain) && !republished.includes(draftTitle),
    "The first public request sees committed publication after cache expiration"
  );
  assert.ok(
    republished.includes("<title>Verification SEO title</title>"),
    "Editorial SEO reaches the document head"
  );
  currentSlug = `${slug}-renamed`;
  await json(`/api/cms/pages/${id}`, {
    body: JSON.stringify({ _status: "published", slug: currentSlug }),
    headers: editorHeaders,
    method: "PATCH",
  });
  await missingRoute(`/${slug}`);
  assert.ok(
    (await (await request(`/${currentSlug}`)).text()).includes(publishedAgain),
    "Renaming expires both the old and missing new routes"
  );
  await json(`/api/cms/pages/${id}`, {
    body: JSON.stringify({ _status: "draft" }),
    headers: editorHeaders,
    method: "PATCH",
  });
  await missingRoute(`/${currentSlug}`);
  assert.deepEqual(
    await graphql(currentSlug),
    [],
    "Unpublished content is removed from GraphQL"
  );
  await json(`/api/cms/pages/${id}`, {
    body: JSON.stringify({ _status: "published" }),
    headers: editorHeaders,
    method: "PATCH",
  });
  const disabled = await request("/api/disable-draft", {
    headers: { cookie: `${auth}; ${previewCookies}` },
  });
  assert.equal(disabled.status, 307);
  assert.ok(
    disabled.headers
      .getSetCookie()
      .some(
        (value) =>
          value.includes("__prerender_bypass=") &&
          /Expires=Thu, 01 Jan 1970|Max-Age=0/iu.test(value)
      ),
    "Disable preview removes the draft cookie"
  );
  const deniedWrite = await request(`/api/cms/pages/${id}`, {
    body: JSON.stringify({ title: "Unauthorized" }),
    headers: { "content-type": "application/json" },
    method: "PATCH",
  });
  assert.equal(deniedWrite.status, 403);
  const revalidated = await request("/api/cms/revalidate", {
    headers: { authorization: `Bearer ${process.env.CMS_REVALIDATION_SECRET}` },
  });
  assert.equal(
    revalidated.status,
    200,
    "The protected retry runner accepts its configured bearer secret"
  );
  console.log(
    "Passed: authentication, media upload/serving/image optimization, REST/GraphQL draft isolation, cached misses, SEO, regional preview, locale negotiation, publication/rename/unpublish invalidation, protected retries, and preview exit."
  );
} finally {
  if (id !== undefined) {
    await json(`/api/cms/pages/${id}`, {
      headers: editorHeaders,
      method: "DELETE",
    });
    await missingRoute(`/${currentSlug}`);
  }
  if (mediaId !== undefined) {
    await json(`/api/cms/media/${mediaId}`, {
      headers: editorHeaders,
      method: "DELETE",
    });
  }
}
