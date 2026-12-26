import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// L'interface est servie par le moteur Drah Work (http://localhost:7777) ; `npm run dev` relaie l'API vers lui.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  define: { __VERSION__: JSON.stringify(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version) },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 900, license: { fileName: "licenses.md" } },
  server: { proxy: { "/api": "http://localhost:7777" } },
});
