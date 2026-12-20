import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { parseEnv } from "node:util";

export function ensureLocalEnvironment() {
  mkdirSync(".local", { recursive: true });
  const path = ".dev.vars";
  let content = readFileSync(
    existsSync(path) ? path : ".dev.vars.example",
    "utf8",
  );
  const values = parseEnv(content);
  for (const key of [
    "AUTH_SECRET",
    "SANDBOX_PASSWORD",
    "SYNTHETIC_WEBHOOK_SECRET",
  ]) {
    if (!values[key]) {
      values[key] = randomBytes(32).toString("hex");
      content += "\n" + key + "=" + values[key] + "\n";
    }
  }
  writeFileSync(path, content, { mode: 0o600 });
  chmodSync(path, 0o600);
  return values;
}
