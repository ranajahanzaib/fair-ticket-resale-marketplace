import { hashPassword } from "better-auth/crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { ensureLocalEnvironment } from "./local-env.mjs";

const local = ensureLocalEnvironment();
if (local.SANDBOX !== "true") {
  console.error("Local demo seeding requires SANDBOX=true in .dev.vars.");
  process.exit(1);
}
const hash = await hashPassword(local.SANDBOX_PASSWORD);
mkdirSync(".local", { recursive: true });
const authFile = ".local/auth-seed.sql";
writeFileSync(
  authFile,
  ["buyer", "seller", "admin"]
    .map(
      (id) =>
        "INSERT INTO auth_accounts(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(" +
        "'auth-" +
        id +
        "','" +
        id +
        "','credential','" +
        id +
        "','" +
        hash +
        "',0,0) " +
        "ON CONFLICT(providerId,accountId) DO UPDATE SET password=excluded.password;",
    )
    .join("\n"),
  { mode: 0o600 },
);
try {
  for (const file of ["scripts/seed.sql", authFile]) {
    const result = spawnSync(
      process.execPath,
      [
        "node_modules/wrangler/bin/wrangler.js",
        "d1",
        "execute",
        "facevalue",
        "--local",
        "--file",
        file,
      ],
      { stdio: "inherit", env: process.env },
    );
    if (result.status !== 0) process.exitCode = result.status ?? 1;
    if (process.exitCode) break;
  }
} finally {
  rmSync(authFile, { force: true });
}
