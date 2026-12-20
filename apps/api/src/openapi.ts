import {
  checkoutInput,
  eventInput,
  listingInput,
  venueInput,
} from "@facevalue/contracts";
import { z } from "zod";
const error = z.object({ error: z.string() });
const ok = z.object({ ok: z.boolean() });
const identifier = z.object({ id: z.union([z.string(), z.number()]) });
const routes = [
  [
    "get",
    "/events",
    null,
    z.array(
      z
        .object({
          id: z.number(),
          title: z.string(),
          category: z.string(),
          venue: z.string(),
          starts: z.string(),
          price: z.number(),
          fees: z.number(),
          available: z.number(),
        })
        .passthrough(),
    ),
  ],
  [
    "get",
    "/events/{id}",
    null,
    z.object({
      event: z.object({ id: z.number(), title: z.string() }).passthrough(),
      listings: z.array(
        z.object({ id: z.string(), price: z.number() }).passthrough(),
      ),
    }),
  ],
  ["post", "/listings", listingInput, identifier],
  ["post", "/checkout", checkoutInput, identifier],
  ["post", "/waitlists", z.object({ typeId: z.number().int() }), ok],
  [
    "post",
    "/orders/{id}/action",
    z.object({ action: z.enum(["transfer", "confirm", "dispute", "resolve"]) }),
    z.object({ status: z.string() }),
  ],
  ["post", "/admin/venues", venueInput, identifier],
  ["post", "/admin/events", eventInput, identifier],
  [
    "get",
    "/policies",
    null,
    z.array(
      z
        .object({ id: z.string(), effective: z.string(), status: z.string() })
        .passthrough(),
    ),
  ],
  [
    "get",
    "/dashboard",
    null,
    z
      .object({
        orders: z.array(z.unknown()),
        queue: z.array(z.unknown()),
        listings: z.array(z.unknown()),
      })
      .passthrough(),
  ],
] as const;
export function openapi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [method, path, body, response] of routes) {
    const operation: Record<string, unknown> = {
      responses: {
        "200": {
          description: "Success",
          content: { "application/json": { schema: z.toJSONSchema(response) } },
        },
        "400": {
          description: "Invalid request",
          content: { "application/json": { schema: z.toJSONSchema(error) } },
        },
        "403": {
          description: "Forbidden",
          content: { "application/json": { schema: z.toJSONSchema(error) } },
        },
      },
    };
    if (body)
      operation.requestBody = {
        required: true,
        content: { "application/json": { schema: z.toJSONSchema(body) } },
      };
    if (path.includes("{id}"))
      operation.parameters = [
        { name: "id", in: "path", required: true, schema: { type: "string" } },
      ];
    paths[path] ??= {};
    paths[path][method] = operation;
  }
  return {
    openapi: "3.1.0",
    info: { title: "FaceValue API", version: "1.0.0" },
    servers: [{ url: "/api/v1" }],
    paths,
  };
}
