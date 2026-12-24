import { setTimeout as delay } from "node:timers/promises";

import { Redacted } from "effect";
import { decodeJwt } from "jose";
import { z } from "zod";

const sys = z.object({
  contentType: z.object({ sys: z.object({ id: z.string() }) }).optional(),
  id: z.string(),
  publishedVersion: z.number().optional(),
  version: z.number(),
});
const resource = z.object({ fields: z.unknown().optional(), sys });
export type Resource = z.infer<typeof resource>;
export type Management = ReturnType<typeof managementClient>;

const version = (item: Resource) => ({
  "X-Contentful-Version": String(item.sys.version),
});

const renew =
  "Retry with a fresh app token. With a private key file, rerun the command to generate one.";

function appAuthorization(token: Redacted.Redacted) {
  // Expiry is only a local preflight. Contentful authenticates the bearer and
  // enforces the installation's space and environment on every request.
  let expiresAt: number | undefined;
  try {
    const value = Redacted.value(token);
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(value)) {
      throw new Error("Invalid JWT format.");
    }
    expiresAt = decodeJwt(value).exp;
  } catch {
    throw new Error(`Expected a Contentful app access JWT. ${renew}`);
  }
  const authorization = () => {
    if (expiresAt !== undefined && expiresAt * 1000 <= Date.now()) {
      throw new Error(`Contentful app access expired. ${renew}`);
    }
    return `Bearer ${Redacted.value(token)}`;
  };
  authorization();
  return authorization;
}

function requestError(method: string, path: string, status: number) {
  const failure = `Contentful ${method} ${path} failed (HTTP ${status}).`;
  if (status === 401) {
    return new Error(`${failure} ${renew}`);
  }
  if (status === 403) {
    return new Error(
      `${failure} Check the app installation and target environment permissions.`
    );
  }
  return new Error(failure);
}

export function managementClient(
  space: string,
  environment: string,
  appToken: Redacted.Redacted
) {
  const authorization = appAuthorization(appToken);
  const base = `https://api.contentful.com/spaces/${encodeURIComponent(
    space
  )}/environments/${encodeURIComponent(environment)}`;
  async function request(
    path: string,
    method = "GET",
    body?: unknown,
    headers: Record<string, string> = {},
    retry = true
  ): Promise<Response> {
    const response = await fetch(base + path, {
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      headers: {
        Authorization: authorization(),
        "Content-Type": "application/vnd.contentful.management.v1+json",
        ...headers,
      },
      method,
    });
    if (response.status === 429 && retry) {
      const reset = Number(
        response.headers.get("x-contentful-ratelimit-reset")
      );
      await delay(1000 * Math.max(1, reset || 1));
      return await request(path, method, body, headers, false);
    }

    if (!response.ok && !(response.status === 404 && method === "GET")) {
      throw requestError(method, path, response.status);
    }
    return response;
  }
  return {
    async create(
      collection: "entries" | "assets",
      body: { fields: object },
      contentType?: string
    ) {
      const response = await request(
        `/${collection}`,
        "POST",
        body,
        contentType ? { "X-Contentful-Content-Type": contentType } : {}
      );
      return resource.parse(await response.json());
    },
    async get(path: string) {
      const response = await request(path);
      return response.status === 404
        ? undefined
        : resource.parse(await response.json());
    },
    async list<T>(path: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>) {
      const response = await request(path);
      if (!response.ok) {
        throw new Error("Contentful environment not found.");
      }
      return schema.parse(await response.json());
    },
    async processFile(path: string, locale: string) {
      await request(
        `${path}/files/${encodeURIComponent(locale)}/process`,
        "PUT"
      );
    },
    async publish(path: string, item: Resource) {
      if (item.sys.publishedVersion === item.sys.version - 1) {
        return false;
      }
      await request(`${path}/published`, "PUT", undefined, version(item));
      return true;
    },
    async put(
      path: string,
      body: { fields: object; displayField?: string; name?: string },
      previous?: Resource,
      contentType?: string
    ) {
      const headers: Record<string, string> = {};
      if (previous) {
        Object.assign(headers, version(previous));
      } else if (contentType) {
        headers["X-Contentful-Content-Type"] = contentType;
      }
      const response = await request(path, "PUT", body, headers);
      return resource.parse(await response.json());
    },
    target: `contentful:${space}:${environment}`,
    async upload(bytes: Uint8Array<ArrayBuffer>) {
      const response = await fetch(
        `https://upload.contentful.com/spaces/${encodeURIComponent(space)}/uploads`,
        {
          body: bytes,
          headers: {
            Authorization: authorization(),
            "Content-Type": "application/octet-stream",
          },
          method: "POST",
        }
      );
      if (!response.ok) {
        throw requestError("POST", "/uploads", response.status);
      }
      return z
        .object({
          sys: z.object({
            expiresAt: z.string().datetime(),
            id: z.string().min(1),
          }),
        })
        .parse(await response.json()).sys;
    },
  };
}
