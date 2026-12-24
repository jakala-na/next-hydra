import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { z } from "zod";

import { getCms } from "../client";

const cms = await getCms();
let committedId: number | undefined;
const origin = process.env.PAYLOAD_PUBLIC_URL;
const searchUnavailable = process.argv.includes("--search-unavailable");
assert.ok(origin && process.env.CMS_REVALIDATION_SECRET);
async function drain() {
  const response = await fetch(new URL("/api/cms/revalidate", origin), {
    headers: { authorization: `Bearer ${process.env.CMS_REVALIDATION_SECRET}` },
  });
  assert.equal(response.status, searchUnavailable ? 503 : 200);
  if (searchUnavailable) {
    const result = z
      .object({
        remaining: z.literal(true),
        search: z.array(z.object({ error: z.string().optional() })),
      })
      .parse(await response.json());
    assert.ok(result.search.some((delivery) => delivery.error));
  }
}
async function publicHTML(slug: string) {
  const response = await fetch(new URL(`/${slug}`, origin));
  assert.equal(response.status, 200);
  return await response.text();
}
try {
  const slug = `rollback-${randomBytes(6).toString("hex")}`;
  const before = await cms.count({
    collection: "cache-events",
    overrideAccess: true,
  });
  const transactionID = await cms.db.beginTransaction();
  assert.ok(transactionID !== null, "PostgreSQL transactions are enabled");
  try {
    await cms.create({
      collection: "pages",
      data: {
        _status: "published",
        kind: "landing",
        slug,
        title: "Uncommitted",
      },
      overrideAccess: true,
      req: { transactionID },
    });
    const visible = await cms.find({
      collection: "pages",
      limit: 1,
      overrideAccess: false,
      where: { slug: { equals: slug } },
    });
    assert.equal(
      visible.totalDocs,
      0,
      "Independent published reads cannot see the uncommitted document"
    );
    const during = await cms.count({
      collection: "cache-events",
      overrideAccess: true,
    });
    assert.equal(
      during.totalDocs,
      before.totalDocs,
      "The cache event is also invisible until commit"
    );
  } finally {
    await cms.db.rollbackTransaction(transactionID);
  }
  const after = await cms.count({
    collection: "cache-events",
    overrideAccess: true,
  });
  assert.equal(
    after.totalDocs,
    before.totalDocs,
    "Rollback discards the cache event with its content"
  );
  const originalTitle = "Published by an external SDK writer";
  const updatedTitle = "Published after durable delivery";
  const document = await cms.create({
    collection: "pages",
    data: {
      _status: "published",
      blocks: [{ blockType: "hero", title: originalTitle }],
      kind: "landing",
      slug,
      title: originalTitle,
    },
    overrideAccess: true,
  });
  committedId = document.id;
  await drain();
  const initialHTML = await publicHTML(slug);
  assert.ok(initialHTML.includes(originalTitle));
  await cms.update({
    collection: "pages",
    data: {
      _status: "published",
      blocks: [{ blockType: "hero", title: updatedTitle }],
      title: updatedTitle,
    },
    id: committedId,
    overrideAccess: true,
  });
  const committedEvents = await cms.count({
    collection: "cache-events",
    overrideAccess: true,
  });
  assert.ok(
    committedEvents.totalDocs > 0,
    "External SDK writes leave durable delivery work"
  );
  const staleHTML = await publicHTML(slug);
  assert.ok(
    staleHTML.includes(originalTitle),
    "A cached public page remains unchanged before delivery"
  );
  await drain();
  const deliveredHTML = await publicHTML(slug);
  assert.ok(
    deliveredHTML.includes(updatedTitle),
    "Protected delivery expires the stale page after commit"
  );
  const deliveredEvents = await cms.count({
    collection: "cache-events",
    overrideAccess: true,
  });
  assert.equal(
    deliveredEvents.totalDocs,
    0,
    "Successful expiration acknowledges committed events"
  );
  console.log(
    "Passed: PostgreSQL content/outbox atomicity, isolation, rollback, and durable delivery of external SDK writes to cached public pages."
  );
} catch (error) {
  console.error("Transaction verification failed", error);
  process.exitCode = 1;
} finally {
  if (committedId !== undefined) {
    await cms.delete({
      collection: "pages",
      id: committedId,
      overrideAccess: true,
    });
    await drain();
  }
  await cms.destroy();
  process.exit(process.exitCode ?? 0);
}
