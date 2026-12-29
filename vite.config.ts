import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const raiz = fileURLToPath(new URL("./src/web", import.meta.url));
const API = "http://127.0.0.1:8790";

export default defineConfig({
  root: raiz,
  plugins: [react(), tailwindcss()],
  build: {
    outDir: path.resolve(raiz, "../../dist/web"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: API, changeOrigin: false },
      "/media": { target: API, changeOrigin: false },
    },
  },
});
