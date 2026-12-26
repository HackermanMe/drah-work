// Fabrique la page de présentation dans docs/, le dossier servi par GitHub Pages : node site/build.mjs (depuis ui/)
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { TEXTS, page } from "./page.mjs";

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), out = at("../../docs");
// site.js est enveloppé et chargé sans « module » : la page marche aussi ouverte par un double-clic, sans serveur.
await build({
  configFile: false, root: at("."), base: "./", logLevel: "warn", publicDir: false,
  resolve: { alias: [{ find: "@/lib/i18n", replacement: at("i18n.ts") }, { find: "@", replacement: at("../src") }] },
  build: { outDir: out, emptyOutDir: false, assetsInlineLimit: 0, rollupOptions: { input: at("site.ts"), output: { banner: "(() => {", footer: "})()", entryFileNames: "site.js", assetFileNames: "[name][extname]" } } },
});
mkdirSync(`${out}/fr`, { recursive: true });
writeFileSync(`${out}/index.html`, page(TEXTS.en, ""));
writeFileSync(`${out}/fr/index.html`, page(TEXTS.fr, "../"));
writeFileSync(`${out}/.nojekyll`, "");
copyFileSync(at("../public/favicon.svg"), `${out}/favicon.svg`);
