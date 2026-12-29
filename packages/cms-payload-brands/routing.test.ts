import { describe, expect, it } from "vitest";

import {
  publicMount,
  requestHostname,
  resolveBrandRoute,
  routeRecord,
  canonicalMount,
  sitemapBrands,
} from "./routing";

const routes = [
  { brand: 1, host: "example.test", pathPrefix: "/atlas" },
  { brand: 2, host: "example.test", pathPrefix: "/boreal" },
  { brand: 1, host: "atlas.example.test", pathPrefix: "" },
  { brand: 2, host: "boreal.test", pathPrefix: "" },
] as const;
describe("Brand routes", () => {
  it("resolves directories, subdomains and domains without matching a partial directory", () => {
    expect(
      resolveBrandRoute(routes, "example.test", "/atlas/guides/maintenance")
    ).toMatchObject({ brand: 1, pathname: "/guides/maintenance" });
    expect(resolveBrandRoute(routes, "example.test", "/boreal")).toMatchObject({
      brand: 2,
      pathname: "/",
    });
    expect(
      resolveBrandRoute(routes, "atlas.example.test", "/resources")
    ).toMatchObject({ brand: 1, pathname: "/resources" });
    expect(
      resolveBrandRoute(routes, "boreal.test", "/resources")
    ).toMatchObject({ brand: 2, pathname: "/resources" });
    expect(
      resolveBrandRoute(routes, "example.test", "/atlas-extra/resources")
    ).toBeNull();
  });

  it("rejects unknown hosts", () => {
    expect(resolveBrandRoute(routes, "unknown.test", "/atlas")).toBeNull();
  });

  it("selects the most specific registered mount", () => {
    expect(
      resolveBrandRoute(
        [
          ...routes,
          { brand: 2, host: "example.test", pathPrefix: "/atlas/services" },
        ],
        "example.test",
        "/atlas/services/guide"
      )
    ).toMatchObject({ brand: 2, pathname: "/guide" });
  });

  it("normalizes ports and rejects host/path injection", () => {
    expect(requestHostname("ATLAS.example.test:3058")).toBe(
      "atlas.example.test"
    );
    expect(requestHostname("evil.test/path")).toBeNull();
    expect(requestHostname("user@atlas.test")).toBeNull();
    expect(
      routeRecord.safeParse({
        brand: 1,
        host: "*.example.test",
        pathPrefix: "",
      }).success
    ).toBeFalsy();
    expect(
      routeRecord.safeParse({
        brand: 1,
        host: "example.test",
        pathPrefix: "/api",
      }).success
    ).toBeFalsy();
  });
});

describe("Public preview destinations", () => {
  it("finds the brand on the current host and honors a requested mount", () => {
    expect(publicMount(routes, "example.test", 1, "/guide", null)).toEqual(
      routes[0]
    );
    expect(publicMount(routes, "atlas.example.test", 1, "/", "")).toEqual(
      routes[2]
    );
    expect(publicMount(routes, "boreal.test", 2, "/guide", null)).toEqual(
      routes[3]
    );
    expect(
      publicMount(routes, "example.test", 1, "/guide", "/boreal")
    ).toBeUndefined();
    expect(
      publicMount(routes, "boreal.test", 1, "/guide", null)
    ).toBeUndefined();
  });

  it("avoids a nested route that would deliver another brand's page", () => {
    const nested = [
      ...routes,
      { brand: 2, host: "example.test", pathPrefix: "/atlas/services" },
    ];
    expect(
      publicMount(nested, "example.test", 1, "/services/guide", null)
    ).toBeUndefined();
    expect(
      publicMount(nested, "example.test", 1, "/services-guide", null)
    ).toEqual(routes[0]);
  });
});

describe("Public discovery", () => {
  it("lists only the brands mounted on the requested host or directory", () => {
    expect(sitemapBrands(routes, "example.test", "")).toEqual([1, 2]);
    expect(sitemapBrands(routes, "example.test", "/boreal")).toEqual([2]);
    expect(sitemapBrands(routes, "unknown.test", "")).toEqual([]);
    expect(sitemapBrands(routes, "atlas.example.test", "")).toEqual([1]);
  });

  it("prefers the dedicated root regardless of route order", () => {
    expect(canonicalMount(routes, 1)("/guide")).toEqual(routes[2]);
    expect(canonicalMount([routes[2], routes[0]], 1)("/guide")).toEqual(
      routes[2]
    );
  });

  it("falls back to a reachable alias when a different brand owns a nested path", () => {
    const root = { brand: 1, host: "example.test", pathPrefix: "" };
    const directory = { brand: 2, host: root.host, pathPrefix: "/resources" };
    const alias = { ...root, pathPrefix: "/atlas" };
    const mixed = [root, alias, directory];
    expect(sitemapBrands(mixed, root.host, "")).toEqual([1, 2]);
    const atlas = canonicalMount(mixed, root.brand);
    expect(atlas("/resources")).toEqual(alias);
    expect(atlas("/resources/guide")).toEqual(alias);
    expect(atlas("/resources-guide")).toEqual(root);
    expect(
      canonicalMount([root, directory], root.brand)("/resources")
    ).toBeUndefined();
  });
});
