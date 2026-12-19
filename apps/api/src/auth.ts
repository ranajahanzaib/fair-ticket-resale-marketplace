import { betterAuth } from "better-auth/minimal";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "@facevalue/database";
export function createAuth(db: D1Database, origin: string, secret: string) {
  return betterAuth({
    baseURL: origin,
    basePath: "/api/v1/auth",
    secret,
    database: drizzleAdapter(drizzle(db, { schema }), {
      provider: "sqlite",
      schema: {
        user: schema.users,
        session: schema.sessions,
        account: schema.accounts,
        verification: schema.verifications,
      },
    }),
    emailAndPassword: { enabled: true, disableSignUp: true },
    user: {
      additionalFields: {
        role: { type: "string", input: false, defaultValue: "buyer" },
      },
    },
    trustedOrigins: [origin],
  });
}
