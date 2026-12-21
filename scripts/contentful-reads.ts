// Preloaded only by the local production test. Observe actual HTTP responses
// without replacing fetch, logging variables or reading response bodies.
import { subscribe } from "node:diagnostics_channel";
import { appendFileSync } from "node:fs";

subscribe("undici:request:headers", (event) => {
  if (!(event instanceof Object && "request" in event && "response" in event)) {
    return;
  }
  const { request, response } = event;
  if (
    !(
      request instanceof Object &&
      "origin" in request &&
      request.origin === "https://graphql.contentful.com" &&
      "method" in request &&
      "path" in request &&
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- The channel supplies an untyped HTTP request path.
      typeof request.path === "string" &&
      response instanceof Object &&
      "statusCode" in response &&
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Only record numeric HTTP status codes.
      typeof response.statusCode === "number"
    )
  ) {
    return;
  }
  const params = new URL(request.path, request.origin).searchParams;
  let operation = "unexpected";
  if (request.method === "POST") {
    operation = "POST";
  } else if (
    request.method === "GET" &&
    params.has("extensions") &&
    !params.has("query")
  ) {
    operation = params.get("operationName") ?? "unknown";
  }
  appendFileSync(".contentful-reads", `${operation} ${response.statusCode}\n`);
});
