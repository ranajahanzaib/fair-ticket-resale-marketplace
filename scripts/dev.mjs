import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, existsSync, copyFileSync } from "node:fs";
const root = process.cwd();
mkdirSync(".local/home", { recursive: true });
if (!existsSync(".dev.vars")) copyFileSync(".dev.vars.example", ".dev.vars");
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
const children = [
  spawn(
    process.execPath,
    ["node_modules/wrangler/bin/wrangler.js", "dev", "--port", "8787"],
    { env, stdio: "inherit" },
  ),
  spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "--host",
      "::",
      "--port",
      "3000",
      "--strictPort",
    ],
    { env: process.env, stdio: "inherit" },
  ),
];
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
for (const child of children)
  child.on("exit", (code) => {
    if (!stopping) stop(code ?? 1);
    if (children.every((c) => c.exitCode !== null || c.signalCode !== null))
      process.exit(exitCode);
  });
