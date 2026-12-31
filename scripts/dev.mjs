import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { ensureLocalEnvironment } from "./local-env.mjs";
const root = process.cwd();
mkdirSync(".local/home", { recursive: true });
ensureLocalEnvironment();
const env = {
  ...process.env,
  HOME: root + "/.local/home",
  XDG_CONFIG_HOME: root + "/.local/home",
  CI: "true",
  WRANGLER_LOG_PATH: root + "/.local/wrangler.log",
};
for (const args of [["db:migrate"], ["db:seed"]]) {
  const r = spawnSync("pnpm", args, { env, stdio: "ignore" });
  if (r.status !== 0) {
    console.error("Database setup failed:", args[0]);
    process.exit(1);
  }
}
const children = [];
let stopping = false,
  exitCode = 0;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  exitCode = code;
  for (const child of children)
    if (child.exitCode === null) child.kill("SIGTERM");
}
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
function monitor(child) {
  child.on("exit", (code) => {
    if (!stopping) stop(code ?? 1);
    if (children.every((c) => c.exitCode !== null || c.signalCode !== null))
      process.exit(exitCode);
  });
}

const worker = spawn(
  process.execPath,
  ["node_modules/wrangler/bin/wrangler.js", "dev", "--port", "8787"],
  { env, stdio: "inherit" },
);
children.push(worker);
monitor(worker);

const deadline = Date.now() + 120000;
let apiReady = false;
while (!stopping && worker.exitCode === null && Date.now() < deadline) {
  try {
    const response = await fetch("http://127.0.0.1:8787/api/v1/openapi.json");
    if (response.ok) {
      apiReady = true;
      break;
    }
  } catch {
    // Keep waiting while Wrangler starts its local API server.
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
}

if (!apiReady) {
  stop(worker.exitCode ?? 1);
} else {
  const web = spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "--host",
      "localhost",
      "--port",
      "3000",
      "--strictPort",
    ],
    { env: process.env, stdio: "inherit" },
  );
  children.push(web);
  monitor(web);
}
