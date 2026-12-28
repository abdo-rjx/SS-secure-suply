// Vite config for DEMO MODE only (used by scripts/demo-mode.sh with --config).
// Separate dependency cache so it never fights with the normal dev server on 5173.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  cacheDir: ".vite-demo-cache",
  optimizeDeps: {
    include: ["viem/accounts"],
  },
});
