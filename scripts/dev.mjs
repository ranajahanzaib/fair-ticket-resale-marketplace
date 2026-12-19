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
  spawn("pnpm", ["exec", "wrangler", "dev", "--port", "8787"], {
    env,
    stdio: "inherit",
  }),
  spawn("pnpm", ["exec", "vite", "--host", "0.0.0.0", "--port", "3000"], {
    env: process.env,
    stdio: "inherit",
  }),
];
function stop() {
  for (const child of children) child.kill();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const child of children)
  child.on("exit", (code) => {
    stop();
    process.exit(code ?? 0);
  });
