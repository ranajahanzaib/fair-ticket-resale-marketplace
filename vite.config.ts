import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
export default defineConfig({
  root: "apps/web",
  plugins: [react(), tailwind()],
  server: {
    strictPort: true,
    watch: {
      ignored: [
        "**/.local/**",
        "**/.wrangler/**",
        "**/dist/**",
        "**/test-results/**",
        "**/node_modules/**",
      ],
    },
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
  build: { outDir: "../../dist", emptyOutDir: true },
});
